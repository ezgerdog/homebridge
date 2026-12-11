import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { CheckInAnswerInput } from '@homebridge/shared';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.decorators.js';
import { ProblemException } from '../common/problem.js';
import { DB_POOL } from '../database/database.module.js';
import { withTransaction } from '../database/transaction.js';

const notFound = () =>
  new ProblemException(HttpStatus.NOT_FOUND, 'CHECK_IN_NOT_FOUND', 'Check-in not found');

interface DueRow {
  id: string;
  milestone: string;
  due_on: string;
  stay_id: string;
  move_in_date: string;
  listing_title: string;
  other_name: string;
}

/**
 * "How is it going?" (RESEARCH_HOMESHARE D6, ADR-0014). The schedule is created by the
 * database with each stay; people answer the ones that are due. "There is a problem" opens a
 * support report in the coordinator's queue.
 */
@Injectable()
export class CheckInsService {
  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    private readonly audit: AuditService,
  ) {}

  /** Check-ins that are due and still unanswered for the account (host or student). */
  async due(auth: AuthContext) {
    const { rows } = await this.pool.query<DueRow>(
      `SELECT c.id, c.milestone::text AS milestone, c.due_on::text AS due_on, s.id AS stay_id,
              s.move_in_date::text AS move_in_date, l.title AS listing_title,
              CASE WHEN c.user_id = s.host_id THEN sp.display_name ELSE hp.display_name END AS other_name
       FROM check_in c
       JOIN stay s ON s.id = c.stay_id
       JOIN listing l ON l.id = s.listing_id
       JOIN student_profile sp ON sp.user_id = s.student_id
       JOIN host_profile hp ON hp.user_id = s.host_id
       WHERE c.user_id = $1 AND c.answer IS NULL AND c.due_on <= current_date
         AND s.status IN ('CONFIRMED', 'ACTIVE', 'ENDING')
       ORDER BY c.due_on`,
      [auth.userId],
    );
    return rows.map((r) => ({
      id: r.id,
      milestone: r.milestone,
      dueOn: r.due_on,
      stayId: r.stay_id,
      moveInDate: r.move_in_date,
      listingTitle: r.listing_title,
      otherName: r.other_name,
    }));
  }

  async answer(auth: AuthContext, id: string, input: CheckInAnswerInput) {
    return withTransaction(this.pool, async (db) => {
      const { rows } = await db.query<{
        user_id: string;
        stay_id: string;
        milestone: string;
        answered: boolean;
        due: boolean;
      }>(
        `SELECT c.user_id, c.stay_id, c.milestone::text AS milestone, c.answer IS NOT NULL AS answered,
                c.due_on <= current_date AS due
         FROM check_in c WHERE c.id = $1 FOR UPDATE`,
        [id],
      );
      const c = rows[0];
      if (!c || c.user_id !== auth.userId) throw notFound();
      if (c.answered) {
        throw new ProblemException(
          HttpStatus.CONFLICT,
          'CHECK_IN_ANSWERED',
          'This check-in already has an answer',
        );
      }
      if (!c.due) {
        throw new ProblemException(
          HttpStatus.CONFLICT,
          'CHECK_IN_NOT_DUE',
          'This check-in is not due yet',
        );
      }
      const note = input.note && input.note.length > 0 ? input.note : null;
      let reportId: string | null = null;
      if (input.answer === 'PROBLEM') {
        const report = await db.query<{ id: string }>(
          `INSERT INTO report (reporter_id, subject_type, stay_id, category, severity, description)
           VALUES ($1, 'STAY', $2, 'SUPPORT', 'NORMAL', $3) RETURNING id`,
          [
            auth.userId,
            c.stay_id,
            note ?? `Check-in ${c.milestone}: there is a problem (no note).`,
          ],
        );
        reportId = report.rows[0]?.id ?? null;
        await db.query(
          `INSERT INTO status_transition (entity_type, entity_id, from_status, to_status, actor_id, reason)
           VALUES ('REPORT', $1, NULL, 'SUBMITTED', $2, 'CHECK_IN_PROBLEM')`,
          [reportId, auth.actorId],
        );
      }
      await db.query(
        `UPDATE check_in SET answer = $2, note = $3, answered_at = now(), answered_by = $4, report_id = $5
         WHERE id = $1`,
        [id, input.answer, note, auth.actorId, reportId],
      );
      await this.audit.record(
        {
          action: 'CHECK_IN_ANSWERED',
          actorId: auth.actorId,
          targetType: 'CHECK_IN',
          targetId: id,
          metadata: { answer: input.answer, ...(reportId ? { reportId } : {}) },
        },
        db,
      );
      return { reportId };
    });
  }
}
