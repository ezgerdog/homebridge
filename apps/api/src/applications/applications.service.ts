import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { evaluate, type MatchResult } from '@homebridge/matching';
import {
  ACTIVE_APPLICATION_STATUSES,
  MAX_ACTIVE_APPLICATIONS,
  MEETING_MAX_DAYS_AHEAD,
  type ApplicationCreate,
  type ApplicationStatus,
  type MeetingProposal,
  type MeetingStatus,
} from '@homebridge/shared';
import type pg from 'pg';
import { AgreementsService } from '../agreements/agreements.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ContactsService } from '../contacts/contacts.service.js';
import type { AuthContext } from '../auth/auth.decorators.js';
import { ProblemException } from '../common/problem.js';
import { DB_POOL } from '../database/database.module.js';
import { PG_UNIQUE_VIOLATION, withTransaction, type Queryable } from '../database/transaction.js';
import { ListingsRepository, type ListingRecord } from '../listings/listings.repository.js';
import {
  distanceKm,
  housematePreferencesAllow,
  listingMatchInput,
  studentMatchInput,
} from '../listings/match-input.js';
import { ProfilesRepository } from '../profiles/profiles.repository.js';

const ACTIVE: readonly string[] = ACTIVE_APPLICATION_STATUSES;
const notFound = () =>
  new ProblemException(HttpStatus.NOT_FOUND, 'APPLICATION_NOT_FOUND', 'Application not found');
const conflict = (code: string, detail: string) =>
  new ProblemException(HttpStatus.CONFLICT, code, detail);
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

interface AppRow {
  id: string;
  listing_id: string;
  student_id: string;
  host_id: string;
  status: ApplicationStatus;
  move_in: string;
  desired_months: number;
  offered_hours: number;
  intro_message: string;
  submitted_at: Date;
  decided_at: Date | null;
  conversation_id: string | null;
  conversation_closed: boolean;
  listing_title: string;
  listing_district: string | null;
}

export interface MeetingView {
  id: string;
  status: MeetingStatus;
  startsAt: string;
  format: 'IN_PERSON' | 'VIDEO' | 'PHONE';
  locationText: string | null;
  proposedByMe: boolean;
  myHeldAnswer: boolean | null;
  otherHeldAnswer: boolean | null;
}

const APP_SELECT = `
  SELECT a.id, a.listing_id, a.student_id, l.host_id, a.status, a.move_in::text AS move_in,
         a.desired_months, a.offered_hours, a.intro_message, a.submitted_at, a.decided_at,
         c.id AS conversation_id, (c.closed_at IS NOT NULL) AS conversation_closed,
         l.title AS listing_title, l.district AS listing_district
  FROM application a
  JOIN listing l ON l.id = a.listing_id
  LEFT JOIN conversation c ON c.application_id = a.id`;

/**
 * Applications, intro meetings and the decisions around them (STATE_MACHINES §2–3).
 * Every status change writes a status_transition row in the same transaction.
 */
@Injectable()
export class ApplicationsService {
  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    private readonly listings: ListingsRepository,
    private readonly profiles: ProfilesRepository,
    private readonly audit: AuditService,
    private readonly agreements: AgreementsService,
    private readonly contacts: ContactsService,
  ) {}

  // --- Student ---------------------------------------------------------------

  async apply(studentId: string, listingId: string, input: ApplicationCreate) {
    const student = await this.profiles.getStudent(studentId);
    if (!student?.onboardingCompletedAt) {
      throw new ProblemException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'PROFILE_INCOMPLETE',
        'Complete your profile first',
      );
    }
    try {
      return await withTransaction(this.pool, async (db) => {
        const listing = await this.listings.get(listingId, db);
        if (!listing || listing.status !== 'PUBLISHED' || listing.suspended) {
          throw new ProblemException(
            HttpStatus.NOT_FOUND,
            'LISTING_NOT_FOUND',
            'Listing not found',
          );
        }
        const prefs = {
          gender: student.gender,
          housematePreference: student.housemateGenderPreference,
        };
        if (!housematePreferencesAllow(prefs, listing.host)) {
          throw new ProblemException(
            HttpStatus.NOT_FOUND,
            'LISTING_NOT_FOUND',
            'Listing not found',
          );
        }
        const result = evaluate(studentMatchInput(student, null), listingMatchInput(listing));
        if (!result.eligible) {
          throw new ProblemException(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'NOT_ELIGIBLE',
            'This listing conflicts with one of your must-haves',
            undefined,
            result.ineligibleReasons.map((r) => ({
              path: 'listing',
              code: r.code,
              message: r.code,
            })),
          );
        }
        // Serialise a student's own applications so the limit can't be raced.
        await db.query(`SELECT 1 FROM student_profile WHERE user_id = $1 FOR UPDATE`, [studentId]);
        const { rows } = await db.query<{ n: string }>(
          `SELECT count(*) AS n FROM application WHERE student_id = $1 AND status = ANY($2::application_status[])`,
          [studentId, ACTIVE],
        );
        if (Number(rows[0]?.n) >= MAX_ACTIVE_APPLICATIONS) {
          throw conflict(
            'TOO_MANY_APPLICATIONS',
            `At most ${MAX_ACTIVE_APPLICATIONS} active applications`,
          );
        }
        const inserted = await db.query<{ id: string }>(
          `INSERT INTO application (listing_id, student_id, status, move_in, desired_months, offered_hours,
                                    intro_message, submitted_at)
           VALUES ($1, $2, 'SUBMITTED', $3, $4, $5, $6, now()) RETURNING id`,
          [
            listingId,
            studentId,
            input.moveIn,
            input.desiredMonths,
            input.offeredHours,
            input.introMessage,
          ],
        );
        const id = (inserted.rows[0] as { id: string }).id;
        await this.transition(db, id, null, 'SUBMITTED', studentId);
        await this.notify(
          db,
          listing.hostId,
          'APPLICATION_SUBMITTED',
          { listingTitle: listing.title },
          `/applications/${id}`,
        );
        return { id, status: 'SUBMITTED' as const };
      });
    } catch (error) {
      if ((error as { code?: string }).code === PG_UNIQUE_VIOLATION) {
        throw conflict('ALREADY_APPLIED', 'You already have an open application for this listing');
      }
      throw error;
    }
  }

  async withdraw(studentId: string, id: string) {
    await withTransaction(this.pool, async (db) => {
      const app = await this.lock(db, id);
      if (!app || app.student_id !== studentId) throw notFound();
      if (!ACTIVE.includes(app.status))
        throw conflict('INVALID_TRANSITION', `A ${app.status} application cannot be withdrawn`);
      await this.close(db, app, 'WITHDRAWN', studentId);
      await this.notify(
        db,
        app.host_id,
        'APPLICATION_WITHDRAWN',
        { listingTitle: app.listing_title },
        `/applications/${id}`,
      );
    });
  }

  // --- Host ------------------------------------------------------------------

  async reject(hostId: string, id: string, note?: string) {
    await withTransaction(this.pool, async (db) => {
      const app = await this.lock(db, id);
      if (!app || app.host_id !== hostId) throw notFound();
      if (!ACTIVE.includes(app.status))
        throw conflict('INVALID_TRANSITION', `A ${app.status} application cannot be declined`);
      await this.close(db, app, 'REJECTED', hostId, note);
      await this.notify(
        db,
        app.student_id,
        'APPLICATION_REJECTED',
        { listingTitle: app.listing_title },
        `/applications/${id}`,
      );
    });
  }

  /** After an intro meeting that both confirmed, the host offers the room (agreement: R10). */
  async offer(hostId: string, id: string): Promise<{ agreementId: string }> {
    try {
      return await withTransaction(this.pool, async (db) => {
        const app = await this.lock(db, id);
        if (!app || app.host_id !== hostId) throw notFound();
        await db.query(`SELECT 1 FROM listing WHERE id = $1 FOR UPDATE`, [app.listing_id]);
        if (app.status !== 'INTERVIEW_REQUESTED') {
          throw conflict(
            'INVALID_TRANSITION',
            `A ${app.status} application cannot receive an offer`,
          );
        }
        const held = await db.query(
          `SELECT 1 FROM meeting WHERE application_id = $1 AND status = 'COMPLETED'`,
          [id],
        );
        if (held.rows.length === 0)
          throw conflict('MEETING_REQUIRED', 'Meet first: a completed intro meeting is required');
        await this.setStatus(db, app, 'CONDITIONALLY_ACCEPTED', hostId);
        // STATE_MACHINES §4: the agreement starts as a draft prefilled from the offer.
        const agreementId = await this.agreements.createForOffer(db, app);
        await this.notify(
          db,
          app.student_id,
          'APPLICATION_OFFERED',
          { listingTitle: app.listing_title },
          `/applications/${id}`,
        );
        return { agreementId };
      });
    } catch (error) {
      if ((error as { code?: string }).code === PG_UNIQUE_VIOLATION) {
        throw conflict('ANOTHER_OFFER_PENDING', 'You already offered this room to another student');
      }
      throw error;
    }
  }

  // --- Meetings (both parties) ------------------------------------------------

  /**
   * Host's first proposal moves the application to INTERVIEW_REQUESTED and opens the
   * conversation. Later proposals (either party) replace the active meeting.
   */
  async proposeMeeting(auth: AuthContext, id: string, input: MeetingProposal) {
    const startsAt = new Date(input.startsAt);
    const now = Date.now();
    if (
      startsAt.getTime() <= now + 30 * 60_000 ||
      startsAt.getTime() > now + MEETING_MAX_DAYS_AHEAD * 86_400_000
    ) {
      throw new ProblemException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'Invalid meeting',
        undefined,
        [{ path: 'startsAt', code: 'MEETING_TIME_RANGE', message: 'MEETING_TIME_RANGE' }],
      );
    }
    return withTransaction(this.pool, async (db) => {
      const app = await this.lock(db, id);
      const isHost = app?.host_id === auth.userId;
      const isStudent = app?.student_id === auth.userId;
      if (!app || (!isHost && !isStudent)) throw notFound();

      if (app.status === 'SUBMITTED' || app.status === 'UNDER_REVIEW') {
        if (!isHost)
          throw conflict('INVALID_TRANSITION', 'Only the host can invite to a first meeting');
        await this.setStatus(db, app, 'INTERVIEW_REQUESTED', auth.userId);
        await this.openConversation(db, app);
      } else if (app.status !== 'INTERVIEW_REQUESTED') {
        throw conflict(
          'INVALID_TRANSITION',
          `No meetings can be arranged for a ${app.status} application`,
        );
      }

      const meetingId = randomUUID();
      // The deferred FK lets the old meeting point at the new one before it exists.
      await db.query(
        `UPDATE meeting SET status = 'SUPERSEDED', superseded_by = $2, updated_at = now()
         WHERE application_id = $1 AND status IN ('PROPOSED', 'CONFIRMED')`,
        [id, meetingId],
      );
      await db.query(
        `INSERT INTO meeting (id, application_id, proposed_by, starts_at, format, location_text)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [meetingId, id, auth.userId, startsAt, input.format, input.locationText ?? null],
      );
      await this.meetingTransition(db, meetingId, null, 'PROPOSED', auth.userId);
      await db.query(
        `UPDATE application SET last_host_action_at = CASE WHEN $2 THEN now() ELSE last_host_action_at END, updated_at = now() WHERE id = $1`,
        [id, isHost],
      );
      await this.notify(
        db,
        isHost ? app.student_id : app.host_id,
        'MEETING_PROPOSED',
        { listingTitle: app.listing_title },
        `/applications/${id}`,
      );
      return { meetingId };
    });
  }

  async respondMeeting(
    auth: AuthContext,
    meetingId: string,
    answer: 'confirm' | 'decline' | 'cancel',
  ) {
    await withTransaction(this.pool, async (db) => {
      const m = await this.lockMeeting(db, meetingId, auth.userId);
      const mine = m.proposed_by === auth.userId;
      let to: MeetingStatus;
      if (answer === 'cancel') {
        if (!(m.status === 'CONFIRMED' || (m.status === 'PROPOSED' && mine)))
          throw conflict('INVALID_TRANSITION', 'Cannot cancel this meeting');
        to = 'CANCELLED';
      } else {
        if (m.status !== 'PROPOSED' || mine)
          throw conflict('INVALID_TRANSITION', 'Only the other person can answer a proposal');
        to = answer === 'confirm' ? 'CONFIRMED' : 'DECLINED';
      }
      await db.query(`UPDATE meeting SET status = $2, updated_at = now() WHERE id = $1`, [
        meetingId,
        to,
      ]);
      await this.meetingTransition(db, meetingId, m.status, to, auth.userId);
      const other = auth.userId === m.host_id ? m.student_id : m.host_id;
      await this.notify(db, other, `MEETING_${to}`, {}, `/applications/${m.application_id}`);
    });
  }

  /** After the start time, each side says whether the meeting happened. Both "yes" → COMPLETED. */
  async confirmHeld(auth: AuthContext, meetingId: string, held: boolean) {
    await withTransaction(this.pool, async (db) => {
      const m = await this.lockMeeting(db, meetingId, auth.userId);
      if (m.status !== 'CONFIRMED')
        throw conflict('INVALID_TRANSITION', 'Only a confirmed meeting can be marked');
      if (m.starts_at.getTime() > Date.now())
        throw conflict('MEETING_NOT_STARTED', 'The meeting has not started yet');
      const column = auth.userId === m.host_id ? 'host_confirmed_held' : 'student_confirmed_held';
      const { rows } = await db.query<{ s: boolean | null; h: boolean | null }>(
        `UPDATE meeting SET ${column} = $2, updated_at = now() WHERE id = $1
         RETURNING student_confirmed_held AS s, host_confirmed_held AS h`,
        [meetingId, held],
      );
      const r = rows[0] as { s: boolean | null; h: boolean | null };
      const to: MeetingStatus | null = !held ? 'NOT_HELD' : r.s && r.h ? 'COMPLETED' : null;
      if (to) {
        await db.query(`UPDATE meeting SET status = $2 WHERE id = $1`, [meetingId, to]);
        await this.meetingTransition(db, meetingId, 'CONFIRMED', to, auth.userId);
      }
    });
  }

  // --- Reading -----------------------------------------------------------------

  async listForStudent(studentId: string) {
    const { rows } = await this.pool.query<AppRow & { host_name: string; unread: string }>(
      `${APP_SELECT.replace('FROM application a', `, h.display_name AS host_name, ${this.unreadSql('$1')} AS unread FROM application a`)}
       JOIN host_profile h ON h.user_id = l.host_id
       WHERE a.student_id = $1 ORDER BY a.submitted_at DESC`,
      [studentId],
    );
    return rows.map((r) => ({
      ...this.summary(r),
      otherName: firstName(r.host_name),
      unread: Number(r.unread),
    }));
  }

  async listForHost(hostId: string, viewerId: string = hostId) {
    const { rows } = await this.pool.query<
      AppRow & { student_name: string; university: string | null; unread: string }
    >(
      `${APP_SELECT.replace('FROM application a', `, s.display_name AS student_name, u.name_tr AS university, ${this.unreadSql('$2')} AS unread FROM application a`)}
       JOIN student_profile s ON s.user_id = a.student_id
       LEFT JOIN university u ON u.id = s.university_id
       WHERE l.host_id = $1 ORDER BY (a.status IN ('SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_REQUESTED', 'CONDITIONALLY_ACCEPTED')) DESC, a.submitted_at DESC`,
      [hostId, viewerId],
    );
    return rows.map((r) => ({
      ...this.summary(r),
      otherName: firstName(r.student_name),
      university: r.university,
      unread: Number(r.unread),
    }));
  }

  /** Full view for either party. The host opening a new application marks it UNDER_REVIEW. */
  async get(auth: AuthContext, id: string) {
    const app = await this.fetch(this.pool, id);
    const isHost = app?.host_id === auth.userId;
    if (!app || (!isHost && app.student_id !== auth.userId)) throw notFound();
    if (isHost && app.status === 'SUBMITTED') {
      await withTransaction(this.pool, async (db) => {
        const locked = await this.lock(db, id);
        if (locked?.status === 'SUBMITTED')
          await this.setStatus(db, locked, 'UNDER_REVIEW', auth.userId);
      });
      app.status = 'UNDER_REVIEW';
    }
    const listing = (await this.listings.get(app.listing_id)) as ListingRecord;
    const student = await this.profiles.getStudent(app.student_id);
    const meetings = await this.meetings(app.id, auth.userId, app.host_id);
    const active =
      meetings.find((m) => m.status === 'PROPOSED' || m.status === 'CONFIRMED') ?? null;
    const completed = meetings.some((m) => m.status === 'COMPLETED');
    const met = app.status !== 'SUBMITTED' && app.status !== 'UNDER_REVIEW';

    let match: MatchResult | null = null;
    let university: { nameTr: string; nameEn: string } | null = null;
    if (student) {
      const uni = student.universityId
        ? (
            await this.pool.query<{ name_tr: string; name_en: string; lat: string; lng: string }>(
              `SELECT name_tr, name_en, lat, lng FROM university WHERE id = $1`,
              [student.universityId],
            )
          ).rows[0]
        : undefined;
      if (uni) university = { nameTr: uni.name_tr, nameEn: uni.name_en };
      const km =
        uni && listing.publicLocation
          ? distanceKm({ lat: Number(uni.lat), lng: Number(uni.lng) }, listing.publicLocation)
          : null;
      if (listing.totalMonthlyCost !== null && listing.availableFrom !== null) {
        match = evaluate(
          studentMatchInput(student, km),
          listingMatchInput({ ...listing, status: 'PUBLISHED' }),
        );
      }
    }

    const active_ = ACTIVE.includes(app.status);
    return {
      ...this.summary(app),
      role: isHost ? ('HOST' as const) : ('STUDENT' as const),
      moveIn: app.move_in,
      desiredMonths: app.desired_months,
      offeredHours: app.offered_hours,
      introMessage: app.intro_message,
      listing: {
        id: listing.id,
        title: listing.title,
        district: listing.district,
        totalMonthlyCost: listing.totalMonthlyCost,
        requestedHours: listing.assistance.weeklyHours,
      },
      // The host sees who applied; the student sees the host's first name once invited to meet.
      student:
        isHost && student
          ? {
              firstName: firstName(student.displayName),
              bio: student.bio,
              fieldOfStudy: student.fieldOfStudy,
              languages: student.languages,
              university,
              hasPhoto: student.photoUrl !== null,
            }
          : null,
      host: !isHost
        ? {
            firstName: firstName(listing.host.displayName),
            hasPhoto: met && (await this.hasPhoto(app.host_id)),
          }
        : null,
      match: match
        ? {
            eligible: match.eligible,
            band: match.band,
            reasons: match.reasons,
            differences: match.differences,
            ineligibleReasons: match.ineligibleReasons,
          }
        : null,
      agreementId: await this.agreements.idForApplication(app.id),
      meeting: active,
      pastMeetings: meetings.filter((m) => m !== active),
      actions: {
        withdraw: !isHost && active_,
        reject: isHost && active_,
        inviteToMeet: isHost && (app.status === 'SUBMITTED' || app.status === 'UNDER_REVIEW'),
        proposeNewTime: app.status === 'INTERVIEW_REQUESTED',
        offer: isHost && app.status === 'INTERVIEW_REQUESTED' && completed,
      },
    };
  }

  /** Profile photos are shared only between the two people in an application. */
  async photoOwner(auth: AuthContext, id: string): Promise<string> {
    const app = await this.fetch(this.pool, id);
    if (!app) throw notFound();
    if (app.host_id === auth.userId) return app.student_id;
    const met = !['SUBMITTED', 'UNDER_REVIEW'].includes(app.status);
    if (app.student_id === auth.userId && met) return app.host_id;
    throw notFound();
  }

  async activity(auth: AuthContext) {
    const { rows } = await this.pool.query<Record<string, string>>(
      `SELECT
         (SELECT count(*) FROM message m
            JOIN conversation_participant p ON p.conversation_id = m.conversation_id AND p.user_id = $2
            WHERE m.sender_id <> $2 AND (p.last_read_at IS NULL OR m.created_at > p.last_read_at)) AS unread,
         (SELECT count(*) FROM application a JOIN listing l ON l.id = a.listing_id
            WHERE l.host_id = $1 AND a.status = 'SUBMITTED') AS to_review,
         (SELECT count(*) FROM meeting mt JOIN application a ON a.id = mt.application_id
            JOIN listing l ON l.id = a.listing_id
            WHERE mt.status = 'PROPOSED' AND mt.proposed_by NOT IN ($1, $2) AND ($1 IN (a.student_id, l.host_id))) AS meetings,
         (SELECT count(*) FROM check_in c JOIN stay s ON s.id = c.stay_id
            WHERE c.user_id = $1 AND c.answer IS NULL AND c.due_on <= current_date
              AND s.status IN ('CONFIRMED', 'ACTIVE', 'ENDING')) AS check_ins,
         (SELECT count(*) FROM report WHERE reporter_id = $1 AND status = 'INFO_REQUESTED') AS reports_waiting,
         (SELECT count(*) FROM report WHERE reporter_id = $1) AS reports`,
      [auth.userId, auth.actorId],
    );
    const r = rows[0] as Record<string, string>;
    return {
      unreadMessages: Number(r['unread']),
      applicationsToReview: Number(r['to_review']),
      meetingsToAnswer: Number(r['meetings']),
      checkInsDue: Number(r['check_ins']),
      reportsWaiting: Number(r['reports_waiting']),
      hasReports: Number(r['reports']) > 0,
    };
  }

  // --- Internals -----------------------------------------------------------------

  private unreadSql(user: string): string {
    return `(SELECT count(*) FROM message m JOIN conversation_participant p
               ON p.conversation_id = m.conversation_id AND p.user_id = ${user}
             WHERE m.conversation_id = c.id AND m.sender_id <> ${user}
               AND (p.last_read_at IS NULL OR m.created_at > p.last_read_at))`;
  }

  private summary(r: AppRow) {
    return {
      id: r.id,
      status: r.status,
      submittedAt: r.submitted_at.toISOString(),
      listingId: r.listing_id,
      listingTitle: r.listing_title,
      listingDistrict: r.listing_district,
      conversationId: r.conversation_id,
      conversationOpen: r.conversation_id !== null && !r.conversation_closed,
    };
  }

  private async fetch(db: Queryable, id: string): Promise<AppRow | undefined> {
    const { rows } = await db.query<AppRow>(`${APP_SELECT} WHERE a.id = $1`, [id]);
    return rows[0];
  }

  private async lock(db: Queryable, id: string): Promise<AppRow | undefined> {
    await db.query(`SELECT 1 FROM application WHERE id = $1 FOR UPDATE`, [id]);
    return this.fetch(db, id);
  }

  private async hasPhoto(userId: string): Promise<boolean> {
    const { rows } = await this.pool.query(`SELECT 1 FROM profile_photo WHERE user_id = $1`, [
      userId,
    ]);
    return rows.length > 0;
  }

  private async meetings(
    applicationId: string,
    viewer: string,
    hostId: string,
  ): Promise<MeetingView[]> {
    const { rows } = await this.pool.query<{
      id: string;
      status: MeetingStatus;
      starts_at: Date;
      format: MeetingView['format'];
      location_text: string | null;
      proposed_by: string;
      student_confirmed_held: boolean | null;
      host_confirmed_held: boolean | null;
    }>(`SELECT * FROM meeting WHERE application_id = $1 ORDER BY created_at DESC`, [applicationId]);
    const isHost = viewer === hostId;
    return rows.map((m) => ({
      id: m.id,
      status: m.status,
      startsAt: m.starts_at.toISOString(),
      format: m.format,
      locationText: m.location_text,
      proposedByMe: m.proposed_by === viewer,
      myHeldAnswer: isHost ? m.host_confirmed_held : m.student_confirmed_held,
      otherHeldAnswer: isHost ? m.student_confirmed_held : m.host_confirmed_held,
    }));
  }

  private async lockMeeting(db: Queryable, meetingId: string, userId: string) {
    const { rows } = await db.query<{
      id: string;
      application_id: string;
      status: MeetingStatus;
      proposed_by: string;
      starts_at: Date;
      student_id: string;
      host_id: string;
      app_status: ApplicationStatus;
    }>(
      `SELECT m.id, m.application_id, m.status, m.proposed_by, m.starts_at, a.student_id, l.host_id,
              a.status AS app_status
       FROM meeting m JOIN application a ON a.id = m.application_id JOIN listing l ON l.id = a.listing_id
       WHERE m.id = $1 FOR UPDATE OF m`,
      [meetingId],
    );
    const m = rows[0];
    if (!m || (m.student_id !== userId && m.host_id !== userId)) {
      throw new ProblemException(HttpStatus.NOT_FOUND, 'MEETING_NOT_FOUND', 'Meeting not found');
    }
    if (m.app_status !== 'INTERVIEW_REQUESTED' && m.app_status !== 'CONDITIONALLY_ACCEPTED') {
      throw conflict('INVALID_TRANSITION', 'This application is closed');
    }
    return m;
  }

  private async setStatus(
    db: Queryable,
    app: AppRow,
    to: ApplicationStatus,
    actor: string,
    reason?: string,
  ) {
    const terminal = !ACTIVE.includes(to);
    await db.query(
      `UPDATE application SET status = $2,
         decided_at = CASE WHEN $3 THEN now() ELSE decided_at END,
         last_host_action_at = CASE WHEN $4 THEN now() ELSE last_host_action_at END,
         updated_at = now()
       WHERE id = $1`,
      [app.id, to, terminal, actor === app.host_id],
    );
    await this.transition(db, app.id, app.status, to, actor, reason);
    app.status = to;
  }

  /** Ends an application: cancels any active meeting and makes the conversation read-only. */
  private async close(
    db: Queryable,
    app: AppRow,
    to: ApplicationStatus,
    actor: string,
    reason?: string,
  ) {
    await this.setStatus(db, app, to, actor, reason);
    const { rows } = await db.query<{ id: string; status: string }>(
      `WITH old AS (
         SELECT id, status FROM meeting
         WHERE application_id = $1 AND status IN ('PROPOSED', 'CONFIRMED') FOR UPDATE
       )
       UPDATE meeting m SET status = 'CANCELLED', updated_at = now() FROM old
       WHERE m.id = old.id RETURNING m.id, old.status::text AS status`,
      [app.id],
    );
    for (const m of rows)
      await this.meetingTransition(db, m.id, m.status, 'CANCELLED', actor, `APPLICATION_${to}`);
    await db.query(
      `UPDATE conversation SET closed_at = now() WHERE application_id = $1 AND closed_at IS NULL`,
      [app.id],
    );
  }

  private async openConversation(db: Queryable, app: AppRow) {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO conversation (application_id) VALUES ($1)
       ON CONFLICT (application_id) DO UPDATE SET closed_at = NULL RETURNING id`,
      [app.id],
    );
    const conversationId = (rows[0] as { id: string }).id;
    await db.query(
      `INSERT INTO conversation_participant (conversation_id, user_id) VALUES ($1, $2), ($1, $3)
       ON CONFLICT DO NOTHING`,
      [conversationId, app.host_id, app.student_id],
    );
    await this.contacts.addContactsToConversation(db, conversationId, app.host_id);
  }

  private async transition(
    db: Queryable,
    id: string,
    from: string | null,
    to: string,
    actor: string,
    reason?: string,
  ) {
    await db.query(
      `INSERT INTO status_transition (entity_type, entity_id, from_status, to_status, actor_id, reason)
       VALUES ('APPLICATION', $1, $2, $3, $4, $5)`,
      [id, from, to, actor, reason ?? null],
    );
    await this.audit.record(
      { action: `APPLICATION_${to}`, actorId: actor, targetType: 'APPLICATION', targetId: id },
      db,
    );
  }

  private async meetingTransition(
    db: Queryable,
    id: string,
    from: string | null,
    to: string,
    actor: string,
    reason?: string,
  ) {
    await db.query(
      `INSERT INTO status_transition (entity_type, entity_id, from_status, to_status, actor_id, reason)
       VALUES ('MEETING', $1, $2, $3, $4, $5)`,
      [id, from, to, actor, reason ?? null],
    );
  }

  private async notify(
    db: Queryable,
    userId: string,
    type: string,
    params: Record<string, string>,
    link: string,
  ) {
    await db.query(
      `INSERT INTO notification (user_id, type, params, link) VALUES ($1, $2, $3, $4)`,
      [userId, type, params, link],
    );
  }
}
