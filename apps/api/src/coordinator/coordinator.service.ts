import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ASSISTED_CONSENT_VERSION,
  CHECK_IN_OVERDUE_DAYS,
  REPORT_TRANSITIONS,
  SET_PASSWORD_LINK_DAYS,
  type AssistedHost,
  type ReportNoteInput,
  type ReportSeverity,
  type ReportStatus,
  type ReportTransition,
} from '@homebridge/shared';
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.decorators.js';
import { AuthRepository } from '../auth/auth.repository.js';
import { generateToken, hashPassword } from '../auth/crypto.js';
import { ProblemException } from '../common/problem.js';
import { APP_CONFIG, type AppConfig } from '../config/env.js';
import { DB_POOL } from '../database/database.module.js';
import {
  pgErrorCode,
  PG_UNIQUE_VIOLATION,
  withTransaction,
  type Queryable,
} from '../database/transaction.js';
import { MAILER, type Mailer } from '../mail/mailer.js';

const reportNotFound = () =>
  new ProblemException(HttpStatus.NOT_FOUND, 'REPORT_NOT_FOUND', 'Report not found');
const hostNotFound = () =>
  new ProblemException(HttpStatus.NOT_FOUND, 'HOST_NOT_FOUND', 'Host not found');

export type ReportView = 'open' | 'mine' | 'closed';
export type CheckInView = 'problems' | 'overdue' | 'upcoming' | 'answered';

const OPEN = `('SUBMITTED', 'ASSIGNED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'ACTION_TAKEN')`;
const SEVERITY_ORDER = `CASE r.severity WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END`;

interface QueueRow {
  id: string;
  category: string;
  severity: string;
  status: string;
  subject_type: string;
  created_at: Date;
  updated_at: Date;
  reporter_name: string | null;
  reporter_role: string;
  assignee_id: string | null;
  assignee_email: string | null;
  from_check_in: boolean;
}

/**
 * Coordinator console (R11, ADR-0014): the report queue, check-in alerts and assisted
 * onboarding. Every action is audited with the coordinator as actor.
 */
@Injectable()
export class CoordinatorService {
  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    private readonly authRepo: AuthRepository,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MAILER) private readonly mailer: Mailer,
  ) {}

  // --- Overview --------------------------------------------------------------------

  async overview(auth: AuthContext) {
    const { rows } = await this.pool.query<Record<string, string>>(
      `SELECT
         (SELECT count(*) FROM report r WHERE r.status IN ${OPEN} AND r.severity = 'URGENT') AS urgent,
         (SELECT count(*) FROM report r WHERE r.status IN ${OPEN} AND r.severity = 'HIGH') AS high,
         (SELECT count(*) FROM report r WHERE r.status IN ${OPEN} AND r.severity = 'NORMAL') AS normal,
         (SELECT count(*) FROM report r WHERE r.status = 'SUBMITTED') AS unassigned,
         (SELECT count(*) FROM report r WHERE r.status IN ${OPEN} AND r.assignee_id = $1) AS mine,
         (SELECT count(*) FROM check_in c JOIN report r ON r.id = c.report_id
            WHERE r.status IN ${OPEN}) AS problems,
         (SELECT count(*) FROM check_in c JOIN stay s ON s.id = c.stay_id
            WHERE c.answer IS NULL AND s.status IN ('CONFIRMED', 'ACTIVE', 'ENDING')
              AND c.due_on < current_date - $2::int) AS overdue,
         (SELECT count(*) FROM check_in c JOIN stay s ON s.id = c.stay_id
            WHERE c.answer IS NULL AND s.status IN ('CONFIRMED', 'ACTIVE', 'ENDING')
              AND c.due_on BETWEEN current_date AND current_date + 7) AS upcoming,
         (SELECT count(*) FROM stay WHERE status IN ('CONFIRMED', 'ACTIVE', 'ENDING')) AS stays,
         (SELECT count(*) FROM assisted_onboarding) AS assisted`,
      [auth.actorId, CHECK_IN_OVERDUE_DAYS],
    );
    const r = rows[0] ?? {};
    const n = (k: string) => Number(r[k] ?? 0);
    return {
      openReports: { URGENT: n('urgent'), HIGH: n('high'), NORMAL: n('normal') },
      unassignedReports: n('unassigned'),
      myReports: n('mine'),
      checkIns: { problems: n('problems'), overdue: n('overdue'), upcoming: n('upcoming') },
      activeStays: n('stays'),
      assistedHosts: n('assisted'),
    };
  }

  // --- Report queue ------------------------------------------------------------------

  async reports(auth: AuthContext, view: ReportView) {
    const where =
      view === 'closed'
        ? `r.status IN ('RESOLVED', 'CLOSED')`
        : view === 'mine'
          ? `r.status IN ${OPEN} AND r.assignee_id = $1`
          : `r.status IN ${OPEN}`;
    const order = view === 'closed' ? 'r.updated_at DESC' : `${SEVERITY_ORDER}, r.created_at`;
    const { rows } = await this.pool.query<QueueRow>(
      `SELECT r.id, r.category::text AS category, r.severity::text AS severity,
              r.status::text AS status, r.subject_type::text AS subject_type,
              r.created_at, r.updated_at, ${this.nameSql('r.reporter_id')} AS reporter_name,
              ru.role::text AS reporter_role, r.assignee_id, au.email AS assignee_email,
              EXISTS (SELECT 1 FROM check_in c WHERE c.report_id = r.id) AS from_check_in
       FROM report r
       JOIN app_user ru ON ru.id = r.reporter_id
       LEFT JOIN app_user au ON au.id = r.assignee_id
       WHERE ${where}
       ORDER BY ${order} LIMIT 200`,
      view === 'mine' ? [auth.actorId] : [],
    );
    return rows.map((r) => ({
      id: r.id,
      category: r.category,
      severity: r.severity,
      status: r.status,
      subjectType: r.subject_type,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
      reporterName: r.reporter_name,
      reporterRole: r.reporter_role,
      assignedToMe: r.assignee_id === auth.actorId,
      assigneeEmail: r.assignee_email,
      fromCheckIn: r.from_check_in,
    }));
  }

  async report(auth: AuthContext, id: string) {
    const { rows } = await this.pool.query<
      QueueRow & {
        description: string;
        resolution_code: string | null;
        reporter_email: string;
        subject_user_id: string | null;
        message_id: string | null;
        stay_id: string | null;
        listing_id: string | null;
        reporter_id: string;
      }
    >(
      `SELECT r.id, r.category::text AS category, r.severity::text AS severity,
              r.status::text AS status, r.subject_type::text AS subject_type, r.description,
              r.resolution_code, r.created_at, r.updated_at, r.subject_user_id, r.message_id,
              r.stay_id, r.listing_id, r.reporter_id, ${this.nameSql('r.reporter_id')} AS reporter_name,
              ru.role::text AS reporter_role, ru.email AS reporter_email,
              r.assignee_id, au.email AS assignee_email,
              EXISTS (SELECT 1 FROM check_in c WHERE c.report_id = r.id) AS from_check_in
       FROM report r
       JOIN app_user ru ON ru.id = r.reporter_id
       LEFT JOIN app_user au ON au.id = r.assignee_id
       WHERE r.id = $1`,
      [id],
    );
    const r = rows[0];
    if (!r) throw reportNotFound();

    const subject: Record<string, unknown> = {};
    if (r.subject_user_id) {
      const u = await this.pool.query<{ name: string | null; role: string }>(
        `SELECT ${this.nameSql('u.id')} AS name, u.role::text AS role FROM app_user u WHERE u.id = $1`,
        [r.subject_user_id],
      );
      subject['user'] = u.rows[0] ?? null;
    }
    if (r.message_id) {
      const m = await this.pool.query<{ body: string; created_at: Date; sender: string | null }>(
        `SELECT m.body, m.created_at, ${this.nameSql('m.sender_id')} AS sender FROM message m WHERE m.id = $1`,
        [r.message_id],
      );
      const msg = m.rows[0];
      subject['message'] = msg
        ? { body: msg.body, sender: msg.sender, createdAt: msg.created_at.toISOString() }
        : null;
    }
    if (r.stay_id) {
      const s = await this.pool.query<{
        status: string;
        move_in_date: string;
        planned_end_date: string;
        listing_title: string;
        host_name: string;
        student_name: string;
      }>(
        `SELECT s.status::text AS status, s.move_in_date::text AS move_in_date,
                s.planned_end_date::text AS planned_end_date, l.title AS listing_title,
                hp.display_name AS host_name, sp.display_name AS student_name
         FROM stay s JOIN listing l ON l.id = s.listing_id
         JOIN host_profile hp ON hp.user_id = s.host_id
         JOIN student_profile sp ON sp.user_id = s.student_id
         WHERE s.id = $1`,
        [r.stay_id],
      );
      const st = s.rows[0];
      subject['stay'] = st
        ? {
            status: st.status,
            moveInDate: st.move_in_date,
            plannedEndDate: st.planned_end_date,
            listingTitle: st.listing_title,
            hostName: st.host_name,
            studentName: st.student_name,
          }
        : null;
    }

    const notes = await this.pool.query<{
      id: string;
      body: string;
      visible_to_reporter: boolean;
      created_at: Date;
      author: string | null;
      by_reporter: boolean;
    }>(
      `SELECT n.id, n.body, n.visible_to_reporter, n.created_at,
              COALESCE(${this.nameSql('n.author_id')}, au.email) AS author,
              n.author_id IS NOT DISTINCT FROM $2 OR n.author_id IN (
                SELECT contact_user_id FROM trusted_contact WHERE host_id = $2) AS by_reporter
       FROM report_note n LEFT JOIN app_user au ON au.id = n.author_id
       WHERE n.report_id = $1 ORDER BY n.created_at`,
      [id, r.reporter_id],
    );
    const history = await this.pool.query<{
      from_status: string | null;
      to_status: string;
      reason: string | null;
      created_at: Date;
      actor: string | null;
    }>(
      `SELECT t.from_status, t.to_status, t.reason, t.created_at,
              COALESCE(${this.nameSql('t.actor_id')}, au.email) AS actor
       FROM status_transition t LEFT JOIN app_user au ON au.id = t.actor_id
       WHERE t.entity_type = 'REPORT' AND t.entity_id = $1 ORDER BY t.created_at, t.id`,
      [id],
    );

    return {
      id: r.id,
      category: r.category,
      severity: r.severity,
      status: r.status,
      subjectType: r.subject_type,
      description: r.description,
      resolutionCode: r.resolution_code,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
      reporter: { name: r.reporter_name, role: r.reporter_role, email: r.reporter_email },
      assignedToMe: r.assignee_id === auth.actorId,
      assigneeEmail: r.assignee_email,
      fromCheckIn: r.from_check_in,
      allowedTransitions:
        r.assignee_id === auth.actorId ? REPORT_TRANSITIONS[r.status as ReportStatus] : [],
      subject,
      notes: notes.rows.map((n) => ({
        id: n.id,
        body: n.body,
        visibleToReporter: n.visible_to_reporter,
        byReporter: n.by_reporter,
        author: n.author,
        createdAt: n.created_at.toISOString(),
      })),
      history: history.rows.map((h) => ({
        from: h.from_status,
        to: h.to_status,
        reason: h.reason,
        actor: h.actor,
        at: h.created_at.toISOString(),
      })),
    };
  }

  /** Takes the report: a new one moves to ASSIGNED; an open one changes hands. */
  async assign(auth: AuthContext, id: string) {
    await withTransaction(this.pool, async (db) => {
      const r = await this.lock(db, id);
      if (
        !['SUBMITTED', 'ASSIGNED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'ACTION_TAKEN'].includes(
          r.status,
        )
      ) {
        throw this.badMove(r.status, 'ASSIGNED');
      }
      if (r.assignee_id === auth.actorId) return;
      const to = r.status === 'SUBMITTED' ? 'ASSIGNED' : r.status;
      await db.query(
        `UPDATE report SET assignee_id = $2, status = $3, updated_at = now() WHERE id = $1`,
        [id, auth.actorId, to],
      );
      await this.transitionRow(
        db,
        id,
        r.status,
        to,
        auth.actorId,
        r.assignee_id ? 'REASSIGNED' : 'ASSIGNED',
      );
      await this.audit.record(
        { action: 'REPORT_ASSIGNED', actorId: auth.actorId, targetType: 'REPORT', targetId: id },
        db,
      );
    });
  }

  async transition(auth: AuthContext, id: string, input: ReportTransition) {
    await withTransaction(this.pool, async (db) => {
      const r = await this.lock(db, id);
      if (r.assignee_id !== auth.actorId) {
        throw new ProblemException(
          HttpStatus.FORBIDDEN,
          'REPORT_NOT_ASSIGNED_TO_YOU',
          'Take the report before changing its status',
        );
      }
      const from = r.status as ReportStatus;
      if (!REPORT_TRANSITIONS[from].includes(input.to)) throw this.badMove(from, input.to);

      const resolving = input.to === 'RESOLVED';
      const reopening = from === 'RESOLVED' && input.to === 'UNDER_REVIEW';
      await db.query(
        `UPDATE report SET status = $2, updated_at = now(),
           resolution_code = CASE WHEN $3 THEN $4 WHEN $5 THEN NULL ELSE resolution_code END,
           resolved_at = CASE WHEN $3 THEN now() WHEN $5 THEN NULL ELSE resolved_at END
         WHERE id = $1`,
        [id, input.to, resolving, input.resolutionCode ?? null, reopening],
      );
      if (input.note) {
        // Questions and the closing explanation are shared with the reporter; the rest is internal.
        const shared = input.to === 'INFO_REQUESTED' || input.to === 'RESOLVED';
        await db.query(
          `INSERT INTO report_note (report_id, author_id, body, visible_to_reporter) VALUES ($1, $2, $3, $4)`,
          [id, auth.actorId, input.note, shared],
        );
      }
      await this.transitionRow(
        db,
        id,
        from,
        input.to,
        auth.actorId,
        resolving ? (input.resolutionCode ?? null) : reopening ? 'REOPENED' : null,
      );
      await this.audit.record(
        {
          action: 'REPORT_STATUS_CHANGED',
          actorId: auth.actorId,
          targetType: 'REPORT',
          targetId: id,
          metadata: {
            from,
            to: input.to,
            ...(input.resolutionCode ? { resolution: input.resolutionCode } : {}),
          },
        },
        db,
      );
    });
  }

  async addNote(auth: AuthContext, id: string, input: ReportNoteInput) {
    await withTransaction(this.pool, async (db) => {
      const r = await this.lock(db, id);
      if (r.status === 'CLOSED') throw this.badMove(r.status, 'NOTE');
      await db.query(
        `INSERT INTO report_note (report_id, author_id, body, visible_to_reporter) VALUES ($1, $2, $3, $4)`,
        [id, auth.actorId, input.body, input.visibleToReporter],
      );
      await db.query(`UPDATE report SET updated_at = now() WHERE id = $1`, [id]);
      await this.audit.record(
        {
          action: 'REPORT_NOTE_ADDED',
          actorId: auth.actorId,
          targetType: 'REPORT',
          targetId: id,
          metadata: { visibleToReporter: input.visibleToReporter },
        },
        db,
      );
    });
  }

  async setSeverity(auth: AuthContext, id: string, severity: ReportSeverity) {
    await withTransaction(this.pool, async (db) => {
      const r = await this.lock(db, id);
      if (r.severity === severity) return;
      await db.query(`UPDATE report SET severity = $2, updated_at = now() WHERE id = $1`, [
        id,
        severity,
      ]);
      await this.audit.record(
        {
          action: 'REPORT_SEVERITY_CHANGED',
          actorId: auth.actorId,
          targetType: 'REPORT',
          targetId: id,
          metadata: { from: r.severity, to: severity },
        },
        db,
      );
    });
  }

  // --- Check-ins ---------------------------------------------------------------------

  async checkIns(view: CheckInView) {
    const filters: Record<CheckInView, string> = {
      problems: `c.answer = 'PROBLEM'`,
      overdue: `c.answer IS NULL AND c.due_on < current_date - ${CHECK_IN_OVERDUE_DAYS}`,
      upcoming: `c.answer IS NULL AND c.due_on BETWEEN current_date - ${CHECK_IN_OVERDUE_DAYS} AND current_date + 14`,
      answered: `c.answer IS NOT NULL`,
    };
    const order = view === 'upcoming' || view === 'overdue' ? 'c.due_on' : 'c.answered_at DESC';
    const { rows } = await this.pool.query<{
      id: string;
      milestone: string;
      due_on: string;
      answer: string | null;
      note: string | null;
      answered_at: Date | null;
      report_id: string | null;
      report_status: string | null;
      who: string;
      person: string | null;
      listing_title: string;
      host_name: string;
      student_name: string;
      by_contact: boolean;
    }>(
      `SELECT c.id, c.milestone::text AS milestone, c.due_on::text AS due_on, c.answer::text AS answer,
              c.note, c.answered_at, c.report_id, r.status::text AS report_status,
              CASE WHEN c.user_id = s.host_id THEN 'HOST' ELSE 'STUDENT' END AS who,
              CASE WHEN c.user_id = s.host_id THEN hp.display_name ELSE sp.display_name END AS person,
              l.title AS listing_title, hp.display_name AS host_name, sp.display_name AS student_name,
              c.answered_by IS NOT NULL AND c.answered_by <> c.user_id AS by_contact
       FROM check_in c
       JOIN stay s ON s.id = c.stay_id
       JOIN listing l ON l.id = s.listing_id
       JOIN host_profile hp ON hp.user_id = s.host_id
       JOIN student_profile sp ON sp.user_id = s.student_id
       LEFT JOIN report r ON r.id = c.report_id
       WHERE ${filters[view]}
         AND (c.answer IS NOT NULL OR s.status IN ('CONFIRMED', 'ACTIVE', 'ENDING'))
       ORDER BY ${order} LIMIT 200`,
    );
    return rows.map((r) => ({
      id: r.id,
      milestone: r.milestone,
      dueOn: r.due_on,
      answer: r.answer,
      note: r.note,
      answeredAt: r.answered_at?.toISOString() ?? null,
      reportId: r.report_id,
      reportStatus: r.report_status,
      who: r.who,
      person: r.person,
      listingTitle: r.listing_title,
      hostName: r.host_name,
      studentName: r.student_name,
      answeredByContact: r.by_contact,
    }));
  }

  // --- Assisted onboarding -------------------------------------------------------------

  async hosts() {
    const { rows } = await this.pool.query<{
      id: string;
      name: string;
      email: string;
      status: string;
      consent_method: string;
      recorded_at: Date;
      coordinator_email: string | null;
      onboarded: boolean;
    }>(
      `SELECT u.id, hp.display_name AS name, u.email, u.status::text AS status,
              a.consent_method::text AS consent_method, a.recorded_at, cu.email AS coordinator_email,
              hp.onboarding_completed_at IS NOT NULL AS onboarded
       FROM assisted_onboarding a
       JOIN host_profile hp ON hp.user_id = a.host_id
       JOIN app_user u ON u.id = a.host_id
       LEFT JOIN app_user cu ON cu.id = a.coordinator_id
       ORDER BY a.recorded_at DESC LIMIT 200`,
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      waitingForPassword: r.status === 'PENDING_EMAIL',
      onboardingCompleted: r.onboarded,
      consentMethod: r.consent_method,
      recordedAt: r.recorded_at.toISOString(),
      coordinatorEmail: r.coordinator_email,
    }));
  }

  /**
   * Opens a host account during a call or visit, with the host's recorded consent. The
   * coordinator never sets or sees a password: the host chooses it from an emailed link.
   */
  async createHost(auth: AuthContext, input: AssistedHost) {
    // An unusable placeholder until the host chooses a password (nobody knows this value).
    const placeholder = await hashPassword(randomBytes(32).toString('base64url'));
    const { token, hash } = generateToken();
    let hostId: string;
    try {
      hostId = await withTransaction(this.pool, async (db) => {
        const user = await this.authRepo.insertUser(db, {
          email: input.email,
          passwordHash: placeholder,
          role: 'HOST',
          locale: input.locale,
        });
        await db.query(
          `INSERT INTO host_profile (user_id, display_name, gender, housemate_gender_preference,
                                     general_area, household_description)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            user.id,
            input.displayName,
            input.gender,
            input.housemateGenderPreference,
            input.generalArea || null,
            input.householdDescription || null,
          ],
        );
        await db.query(
          `INSERT INTO assisted_onboarding (host_id, coordinator_id, consent_method, consent_version, note)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            user.id,
            auth.actorId,
            input.consentMethod,
            ASSISTED_CONSENT_VERSION,
            input.note || null,
          ],
        );
        await this.authRepo.insertEmailToken(
          db,
          user.id,
          'SET_PASSWORD',
          hash,
          SET_PASSWORD_LINK_DAYS * 24 * 60,
        );
        await this.audit.record(
          {
            action: 'HOST_ASSISTED_CREATED',
            actorId: auth.actorId,
            targetType: 'USER',
            targetId: user.id,
            metadata: {
              onBehalfOf: user.id,
              consentMethod: input.consentMethod,
              consentVersion: ASSISTED_CONSENT_VERSION,
            },
          },
          db,
        );
        return user.id;
      });
    } catch (err) {
      if (pgErrorCode(err) === PG_UNIQUE_VIOLATION) {
        throw new ProblemException(
          HttpStatus.CONFLICT,
          'EMAIL_TAKEN',
          'An account with this email address already exists',
        );
      }
      throw err;
    }
    const link = await this.sendLink(auth, input.email, input.displayName, input.locale, token);
    return { hostId, ...(link ? { demoLink: link } : {}) };
  }

  /** A fresh link for an assisted host who has not chosen a password yet. */
  async resend(auth: AuthContext, hostId: string) {
    const { rows } = await this.pool.query<{
      email: string;
      name: string;
      locale: 'en' | 'tr';
      status: string;
    }>(
      `SELECT u.email, hp.display_name AS name, u.locale::text AS locale, u.status::text AS status
       FROM assisted_onboarding a JOIN app_user u ON u.id = a.host_id
       JOIN host_profile hp ON hp.user_id = a.host_id WHERE a.host_id = $1`,
      [hostId],
    );
    const h = rows[0];
    if (!h) throw hostNotFound();
    if (h.status !== 'PENDING_EMAIL') {
      throw new ProblemException(
        HttpStatus.CONFLICT,
        'PASSWORD_ALREADY_SET',
        'This host has already chosen a password',
      );
    }
    const { token, hash } = generateToken();
    await withTransaction(this.pool, async (db) => {
      // Older links stop working so only the newest one is valid.
      await db.query(
        `UPDATE email_token SET used_at = now()
         WHERE user_id = $1 AND purpose = 'SET_PASSWORD' AND used_at IS NULL`,
        [hostId],
      );
      await this.authRepo.insertEmailToken(
        db,
        hostId,
        'SET_PASSWORD',
        hash,
        SET_PASSWORD_LINK_DAYS * 24 * 60,
      );
      await this.audit.record(
        {
          action: 'HOST_ASSISTED_LINK_RESENT',
          actorId: auth.actorId,
          targetType: 'USER',
          targetId: hostId,
        },
        db,
      );
    });
    const link = await this.sendLink(auth, h.email, h.name, h.locale, token);
    return link ? { demoLink: link } : {};
  }

  // --- Internals -----------------------------------------------------------------------

  /** Mails the first-password link. In demo deployments (no real email) it is also returned. */
  private async sendLink(
    auth: AuthContext,
    email: string,
    name: string,
    locale: 'en' | 'tr',
    token: string,
  ): Promise<string | undefined> {
    const link = `${this.config.webBaseUrl}/${locale}/reset-password?token=${token}&welcome=1`;
    const opener = (await this.authRepo.findUserById(auth.actorId))?.email ?? 'Porchlight';
    await this.mailer.send({
      to: email,
      template: 'SET_PASSWORD',
      locale,
      params: { link, name, opener },
    });
    return this.config.demoAutoVerifyEmail ? link : undefined;
  }

  private nameSql(col: string): string {
    return `COALESCE((SELECT display_name FROM host_profile WHERE user_id = ${col}),
                     (SELECT display_name FROM student_profile WHERE user_id = ${col}),
                     (SELECT contact_name FROM trusted_contact WHERE contact_user_id = ${col}
                        ORDER BY invited_at DESC LIMIT 1))`;
  }

  private async lock(db: Queryable, id: string) {
    const { rows } = await db.query<{
      status: string;
      severity: string;
      assignee_id: string | null;
    }>(
      `SELECT status::text AS status, severity::text AS severity, assignee_id FROM report WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const r = rows[0];
    if (!r) throw reportNotFound();
    return r;
  }

  private async transitionRow(
    db: Queryable,
    id: string,
    from: string,
    to: string,
    actor: string,
    reason: string | null,
  ) {
    await db.query(
      `INSERT INTO status_transition (entity_type, entity_id, from_status, to_status, actor_id, reason)
       VALUES ('REPORT', $1, $2, $3, $4, $5)`,
      [id, from, to, actor, reason],
    );
  }

  private badMove(from: string, to: string) {
    return new ProblemException(
      HttpStatus.CONFLICT,
      'REPORT_TRANSITION_NOT_ALLOWED',
      `A report cannot go from ${from} to ${to}`,
    );
  }
}
