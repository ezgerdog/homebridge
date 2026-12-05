import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AGREEMENT_SCHEMA_VERSION,
  CLAUSES_VERSION,
  FIXED_CLAUSES,
  NOTICE_DAYS_AFTER,
  NOTICE_DAYS_TRIAL,
  addMonths,
  changedTerms,
  type AgreementContent,
  type AgreementStatus,
  type AgreementTerms,
} from '@homebridge/shared';
import type pg from 'pg';
import { cancelOpenApplications } from '../applications/cancel.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.decorators.js';
import { ProblemException } from '../common/problem.js';
import { DB_POOL } from '../database/database.module.js';
import { withTransaction, type Queryable } from '../database/transaction.js';
import { ListingsRepository, type ListingRecord } from '../listings/listings.repository.js';

const PG_EXCLUSION_VIOLATION = '23P01';
const PG_FOREIGN_KEY_VIOLATION = '23503';

const notFound = () =>
  new ProblemException(HttpStatus.NOT_FOUND, 'AGREEMENT_NOT_FOUND', 'Agreement not found');
const conflict = (code: string, detail: string) =>
  new ProblemException(HttpStatus.CONFLICT, code, detail);
const invalid = (path: string, code: string) =>
  new ProblemException(
    HttpStatus.BAD_REQUEST,
    'VALIDATION_FAILED',
    'Invalid agreement',
    undefined,
    [{ path, code, message: code }],
  );

interface AgreementRow {
  id: string;
  application_id: string;
  listing_id: string;
  student_id: string;
  host_id: string;
  status: AgreementStatus;
  in_force_version_id: string | null;
  draft_terms: AgreementTerms | null;
  listing_title: string;
  student_name: string;
  host_name: string;
  conversation_id: string | null;
}

interface VersionRow {
  id: string;
  version_number: number;
  content: AgreementContent;
  content_hash: string;
  proposed_by: string;
  created_at: Date;
  acceptances: { user_id: string; accepted_at: string }[];
}

/**
 * Shared Living Agreement (STATE_MACHINES §4, ADR-0012). Versions are immutable and hashed by
 * the database; an acceptance is bound to a version's hash, so nobody can accept text they
 * did not see. Only the student and the host can accept (also enforced by a trigger).
 */
@Injectable()
export class AgreementsService {
  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    private readonly listings: ListingsRepository,
    private readonly audit: AuditService,
  ) {}

  /** Called inside the offer transaction: prefill a draft from the application and listing. */
  async createForOffer(
    db: Queryable,
    app: {
      id: string;
      listing_id: string;
      student_id: string;
      host_id: string;
      move_in: string;
      desired_months: number;
      offered_hours: number;
    },
  ): Promise<string> {
    const listing = (await this.listings.get(app.listing_id, db)) as ListingRecord;
    const terms: AgreementTerms = {
      dates: { moveIn: app.move_in, months: app.desired_months, trialDays: 28 },
      money: {
        monthlyRent: listing.rentMonthly ?? 0,
        billsIncluded: listing.utilitiesIncluded,
        monthlyBills: listing.utilitiesIncluded ? 0 : listing.utilitiesEstimate,
        otherCharges: listing.otherMonthlyCharges,
        deposit: listing.depositAmount,
        paymentDay: 5,
      },
      help: {
        hoursPerWeek: Math.min(app.offered_hours, listing.assistance.weeklyHours),
        categories: listing.assistance.categories as AgreementTerms['help']['categories'],
        usualTimes: '',
      },
      house: {
        rules: listing.rules.map((r) => r.rule) as AgreementTerms['house']['rules'],
        smoking: listing.smokingInHousehold,
        sharedSpaces: listing.privateBathroom ? ['KITCHEN'] : ['KITCHEN', 'BATHROOM'],
        guests: '',
      },
      notes: '',
    };
    if (terms.help.hoursPerWeek === 0) terms.help.categories = [];
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO agreement (application_id, listing_id, student_id, host_id, draft_terms)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (application_id) DO UPDATE SET draft_terms = COALESCE(agreement.draft_terms, EXCLUDED.draft_terms)
       RETURNING id`,
      [app.id, app.listing_id, app.student_id, app.host_id, terms],
    );
    const id = (rows[0] as { id: string }).id;
    await this.transition(db, id, null, 'DRAFT', app.host_id);
    return id;
  }

  async idForApplication(applicationId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ id: string }>(
      `SELECT id FROM agreement WHERE application_id = $1`,
      [applicationId],
    );
    return rows[0]?.id ?? null;
  }

  async get(auth: AuthContext, id: string) {
    const a = await this.fetch(this.pool, id);
    if (!a || (a.host_id !== auth.userId && a.student_id !== auth.userId)) throw notFound();
    const isHost = a.host_id === auth.userId;
    const versions = await this.versions(this.pool, id);
    const latest = versions.at(-1) ?? null;
    const inForce = versions.find((v) => v.id === a.in_force_version_id) ?? null;
    const listing = (await this.listings.get(a.listing_id)) as ListingRecord;
    const pending = a.status === 'PROPOSED' || a.status === 'CHANGE_PROPOSED';
    const proposedByMe = latest?.proposed_by === auth.userId;
    const other = isHost ? a.student_id : a.host_id;

    const view = (v: VersionRow) => ({
      id: v.id,
      number: v.version_number,
      contentHash: v.content_hash,
      content: v.content,
      createdAt: v.created_at.toISOString(),
      proposedByMe: v.proposed_by === auth.userId,
      acceptedByMe: v.acceptances.find((x) => x.user_id === auth.userId)?.accepted_at ?? null,
      acceptedByOther: v.acceptances.find((x) => x.user_id === other)?.accepted_at ?? null,
    });

    return {
      id: a.id,
      status: a.status,
      role: isHost ? ('HOST' as const) : ('STUDENT' as const),
      applicationId: a.application_id,
      conversationId: a.conversation_id,
      listingTitle: a.listing_title,
      otherName: firstName(isHost ? a.student_name : a.host_name),
      hostName: a.host_name,
      studentName: a.student_name,
      limits: { maxHours: listing.assistance.weeklyHours },
      draftTerms: isHost && a.status === 'DRAFT' ? a.draft_terms : null,
      latest: latest ? view(latest) : null,
      inForce: inForce ? view(inForce) : null,
      changed:
        latest && inForce && latest.id !== inForce.id
          ? changedTerms(inForce.content.terms, latest.content.terms)
          : [],
      versions: versions.map((v) => ({
        id: v.id,
        number: v.version_number,
        createdAt: v.created_at.toISOString(),
        proposedByMe: v.proposed_by === auth.userId,
      })),
      actions: {
        editDraft: isHost && a.status === 'DRAFT',
        accept: pending && !proposedByMe,
        requestChanges: !isHost && a.status === 'PROPOSED',
        decline: !isHost && a.status === 'PROPOSED',
        withdraw: isHost && (a.status === 'DRAFT' || a.status === 'PROPOSED'),
        proposeChange: a.status === 'ACCEPTED',
        withdrawChange: a.status === 'CHANGE_PROPOSED' && proposedByMe,
        rejectChange: a.status === 'CHANGE_PROPOSED' && !proposedByMe,
      },
    };
  }

  async saveDraft(auth: AuthContext, id: string, terms: AgreementTerms) {
    await withTransaction(this.pool, async (db) => {
      const a = await this.lock(db, id, auth.userId);
      if (a.host_id !== auth.userId || a.status !== 'DRAFT')
        throw conflict('INVALID_TRANSITION', 'Only the host can edit a draft');
      await this.checkTerms(db, a, terms, true);
      await db.query(`UPDATE agreement SET draft_terms = $2, updated_at = now() WHERE id = $1`, [
        id,
        terms,
      ]);
    });
  }

  /** Host proposes the first version; after acceptance either party can propose a change. */
  async propose(auth: AuthContext, id: string, terms: AgreementTerms) {
    return withTransaction(this.pool, async (db) => {
      const a = await this.lock(db, id, auth.userId);
      const first = a.status === 'DRAFT';
      if (first && a.host_id !== auth.userId)
        throw conflict('INVALID_TRANSITION', 'The host proposes the first version');
      if (!first && a.status !== 'ACCEPTED')
        throw conflict('INVALID_TRANSITION', `Cannot propose while ${a.status}`);
      await this.checkTerms(db, a, terms, first);
      if (!first) {
        const current = (await this.versions(db, id)).find((v) => v.id === a.in_force_version_id);
        if (current && changedTerms(current.content.terms, terms).length === 0) {
          throw conflict('NO_CHANGES', 'The proposal is the same as the agreement in force');
        }
      }
      const listing = (await this.listings.get(a.listing_id, db)) as ListingRecord;
      const content: AgreementContent = {
        schemaVersion: AGREEMENT_SCHEMA_VERSION,
        clausesVersion: CLAUSES_VERSION,
        clauses: FIXED_CLAUSES,
        parties: { host: a.host_name, student: a.student_name },
        home: {
          city: listing.city,
          district: listing.district,
          roomType: listing.roomType,
          privateBathroom: listing.privateBathroom,
        },
        plannedEnd: addMonths(terms.dates.moveIn, terms.dates.months),
        noticeDaysTrial: NOTICE_DAYS_TRIAL,
        noticeDaysAfter: NOTICE_DAYS_AFTER,
        agreedAssistanceHours: terms.help.hoursPerWeek,
        terms,
      };
      const { rows } = await db.query<{ id: string; content_hash: string }>(
        `INSERT INTO agreement_version (agreement_id, version_number, content, content_hash, proposed_by)
         VALUES ($1, (SELECT COALESCE(max(version_number), 0) + 1 FROM agreement_version WHERE agreement_id = $1),
                 $2, '', $3)
         RETURNING id, content_hash`,
        [id, content, auth.userId],
      );
      const version = rows[0] as { id: string; content_hash: string };
      // Proposing a version is the proposer's acceptance of it (STATE_MACHINES §4).
      await db.query(
        `INSERT INTO agreement_acceptance (version_id, content_hash, user_id) VALUES ($1, $2, $3)`,
        [version.id, version.content_hash, auth.userId],
      );
      const to: AgreementStatus = first ? 'PROPOSED' : 'CHANGE_PROPOSED';
      await db.query(
        `UPDATE agreement SET status = $2, draft_terms = CASE WHEN $3 THEN $4::jsonb ELSE draft_terms END, updated_at = now() WHERE id = $1`,
        [id, to, first, terms],
      );
      await this.transition(db, id, a.status, to, auth.userId);
      await this.notify(
        db,
        auth.userId === a.host_id ? a.student_id : a.host_id,
        first ? 'AGREEMENT_PROPOSED' : 'AGREEMENT_CHANGE_PROPOSED',
        id,
      );
      return { versionId: version.id, contentHash: version.content_hash };
    });
  }

  /**
   * The counterparty accepts the latest version, naming the hash they read. The first
   * acceptance confirms the stay, reserves the listing and closes the other applications.
   */
  async accept(auth: AuthContext, id: string, versionId: string, contentHash: string) {
    try {
      await withTransaction(this.pool, async (db) => {
        const a = await this.lock(db, id, auth.userId);
        if (a.status !== 'PROPOSED' && a.status !== 'CHANGE_PROPOSED')
          throw conflict('INVALID_TRANSITION', `Nothing to accept while ${a.status}`);
        const latest = (await this.versions(db, id)).at(-1);
        if (!latest || latest.id !== versionId || latest.content_hash !== contentHash) {
          throw conflict('VERSION_CHANGED', 'The agreement changed; read the latest version first');
        }
        if (latest.proposed_by === auth.userId)
          throw conflict('INVALID_TRANSITION', 'The other person has to accept your proposal');
        if (a.status === 'PROPOSED' && auth.userId !== a.student_id)
          throw conflict('INVALID_TRANSITION', 'The student accepts the first version');

        await db.query(
          `INSERT INTO agreement_acceptance (version_id, content_hash, user_id) VALUES ($1, $2, $3)`,
          [versionId, contentHash, auth.userId],
        );
        await db.query(
          `UPDATE agreement SET in_force_version_id = $2, status = 'ACCEPTED', draft_terms = NULL, updated_at = now() WHERE id = $1`,
          [id, versionId],
        );
        await this.transition(
          db,
          id,
          a.status,
          'ACCEPTED',
          auth.userId,
          `v${latest.version_number}`,
        );
        const { moveIn } = latest.content.terms.dates;
        const end = latest.content.plannedEnd;

        if (a.status === 'PROPOSED') {
          await db.query(
            `UPDATE application SET status = 'ACCEPTED', decided_at = now(), updated_at = now() WHERE id = $1`,
            [a.application_id],
          );
          await db.query(
            `INSERT INTO status_transition (entity_type, entity_id, from_status, to_status, actor_id, reason)
             VALUES ('APPLICATION', $1, 'CONDITIONALLY_ACCEPTED', 'ACCEPTED', $2, 'AGREEMENT_ACCEPTED')`,
            [a.application_id, auth.userId],
          );
          const listing = (await this.listings.get(a.listing_id, db, true)) as ListingRecord;
          if (listing.status === 'PUBLISHED' || listing.status === 'PAUSED') {
            await this.listings.setStatus(
              db as pg.PoolClient,
              a.listing_id,
              listing.status,
              'RESERVED',
              auth.userId,
              'AGREEMENT_ACCEPTED',
            );
          }
          await db.query(
            `INSERT INTO stay (agreement_id, listing_id, student_id, host_id, move_in_date, planned_end_date)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [id, a.listing_id, a.student_id, a.host_id, moveIn, end],
          );
          await cancelOpenApplications(db, a.listing_id, null, 'ROOM_RESERVED', a.application_id);
        } else {
          await db.query(
            `UPDATE stay SET move_in_date = $2, planned_end_date = $3, updated_at = now()
             WHERE agreement_id = $1 AND status = 'CONFIRMED'`,
            [id, moveIn, end],
          );
        }
        await this.notify(
          db,
          auth.userId === a.host_id ? a.student_id : a.host_id,
          'AGREEMENT_ACCEPTED',
          id,
        );
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === PG_EXCLUSION_VIOLATION) {
        throw conflict('STAY_OVERLAP', 'These dates overlap another confirmed stay');
      }
      if (code === PG_FOREIGN_KEY_VIOLATION)
        throw conflict('VERSION_CHANGED', 'The agreement changed');
      throw error;
    }
  }

  /** Student sends the first version back; the note also goes to the conversation. */
  async requestChanges(auth: AuthContext, id: string, note: string) {
    await withTransaction(this.pool, async (db) => {
      const a = await this.lock(db, id, auth.userId);
      if (a.student_id !== auth.userId || a.status !== 'PROPOSED')
        throw conflict('INVALID_TRANSITION', 'Cannot request changes now');
      await db.query(`UPDATE agreement SET status = 'DRAFT', updated_at = now() WHERE id = $1`, [
        id,
      ]);
      await this.transition(db, id, 'PROPOSED', 'DRAFT', auth.userId, note.slice(0, 500));
      if (a.conversation_id) {
        await db.query(
          `INSERT INTO message (conversation_id, sender_id, body) VALUES ($1, $2, $3)`,
          [a.conversation_id, auth.userId, note],
        );
      }
      await this.notify(db, a.host_id, 'AGREEMENT_CHANGES_REQUESTED', id);
    });
  }

  /** decline (student) or withdraw (host) the first version; change rejections keep vN in force. */
  async end(
    auth: AuthContext,
    id: string,
    action: 'decline' | 'withdraw' | 'rejectChange' | 'withdrawChange',
  ) {
    await withTransaction(this.pool, async (db) => {
      const a = await this.lock(db, id, auth.userId);
      const isHost = a.host_id === auth.userId;
      if (action === 'decline' || action === 'withdraw') {
        const allowed =
          (action === 'decline' && !isHost && a.status === 'PROPOSED') ||
          (action === 'withdraw' && isHost && (a.status === 'DRAFT' || a.status === 'PROPOSED'));
        if (!allowed) throw conflict('INVALID_TRANSITION', `Cannot ${action} now`);
        const to: AgreementStatus = action === 'decline' ? 'DECLINED' : 'WITHDRAWN';
        await db.query(`UPDATE agreement SET status = $2, updated_at = now() WHERE id = $1`, [
          id,
          to,
        ]);
        await this.transition(db, id, a.status, to, auth.userId);
        // The person who walks away decides the application's outcome (ADR-0012).
        const appStatus = action === 'decline' ? 'WITHDRAWN' : 'REJECTED';
        await db.query(
          `UPDATE application SET status = $2, decided_at = now(), updated_at = now() WHERE id = $1`,
          [a.application_id, appStatus],
        );
        await db.query(
          `INSERT INTO status_transition (entity_type, entity_id, from_status, to_status, actor_id, reason)
           VALUES ('APPLICATION', $1, 'CONDITIONALLY_ACCEPTED', $2, $3, $4)`,
          [a.application_id, appStatus, auth.userId, `AGREEMENT_${to}`],
        );
        await db.query(
          `UPDATE conversation SET closed_at = now() WHERE application_id = $1 AND closed_at IS NULL`,
          [a.application_id],
        );
        await this.notify(db, isHost ? a.student_id : a.host_id, `AGREEMENT_${to}`, id);
        return;
      }
      const latest = (await this.versions(db, id)).at(-1);
      const mine = latest?.proposed_by === auth.userId;
      if (a.status !== 'CHANGE_PROPOSED' || (action === 'withdrawChange') !== mine) {
        throw conflict('INVALID_TRANSITION', `Cannot ${action} now`);
      }
      await db.query(`UPDATE agreement SET status = 'ACCEPTED', updated_at = now() WHERE id = $1`, [
        id,
      ]);
      await this.transition(
        db,
        id,
        'CHANGE_PROPOSED',
        'ACCEPTED',
        auth.userId,
        action === 'rejectChange' ? 'CHANGE_REJECTED' : 'CHANGE_WITHDRAWN',
      );
    });
  }

  // ---------------------------------------------------------------------------

  /** Rules the schema can't see: help within the listing's request, a future move-in. */
  private async checkTerms(
    db: Queryable,
    a: AgreementRow,
    terms: AgreementTerms,
    firstVersion: boolean,
  ) {
    const listing = (await this.listings.get(a.listing_id, db)) as ListingRecord;
    if (terms.help.hoursPerWeek > listing.assistance.weeklyHours)
      throw invalid('help.hoursPerWeek', 'HOURS_ABOVE_LISTING');
    const today = new Date().toISOString().slice(0, 10);
    if (firstVersion && terms.dates.moveIn < today) throw invalid('dates.moveIn', 'DATE_IN_PAST');
  }

  private async fetch(db: Queryable, id: string): Promise<AgreementRow | undefined> {
    const { rows } = await db.query<AgreementRow>(
      `SELECT ag.*, l.title AS listing_title, s.display_name AS student_name, h.display_name AS host_name,
              c.id AS conversation_id
       FROM agreement ag
       JOIN listing l ON l.id = ag.listing_id
       JOIN student_profile s ON s.user_id = ag.student_id
       JOIN host_profile h ON h.user_id = ag.host_id
       LEFT JOIN conversation c ON c.application_id = ag.application_id AND c.closed_at IS NULL
       WHERE ag.id = $1`,
      [id],
    );
    return rows[0];
  }

  private async lock(db: Queryable, id: string, userId: string): Promise<AgreementRow> {
    await db.query(`SELECT 1 FROM agreement WHERE id = $1 FOR UPDATE`, [id]);
    const a = await this.fetch(db, id);
    if (!a || (a.host_id !== userId && a.student_id !== userId)) throw notFound();
    return a;
  }

  private async versions(db: Queryable, id: string): Promise<VersionRow[]> {
    const { rows } = await db.query<VersionRow>(
      `SELECT v.id, v.version_number, v.content, v.content_hash, v.proposed_by, v.created_at,
              COALESCE((SELECT jsonb_agg(jsonb_build_object('user_id', acc.user_id, 'accepted_at', acc.accepted_at))
                        FROM agreement_acceptance acc WHERE acc.version_id = v.id), '[]') AS acceptances
       FROM agreement_version v WHERE v.agreement_id = $1 ORDER BY v.version_number`,
      [id],
    );
    return rows;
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
       VALUES ('AGREEMENT', $1, $2, $3, $4, $5)`,
      [id, from, to, actor, reason ?? null],
    );
    await this.audit.record(
      { action: `AGREEMENT_${to}`, actorId: actor, targetType: 'AGREEMENT', targetId: id },
      db,
    );
  }

  private async notify(db: Queryable, userId: string, type: string, id: string) {
    await db.query(
      `INSERT INTO notification (user_id, type, params, link) VALUES ($1, $2, '{}', $3)`,
      [userId, type, `/agreements/${id}`],
    );
  }
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
