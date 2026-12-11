import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.decorators.js';
import { ProblemException } from '../common/problem.js';
import { DB_POOL } from '../database/database.module.js';
import { withTransaction } from '../database/transaction.js';

const notFound = () =>
  new ProblemException(HttpStatus.NOT_FOUND, 'REPORT_NOT_FOUND', 'Report not found');

interface ReportRow {
  id: string;
  category: string;
  status: string;
  subject_type: string;
  created_at: Date;
  updated_at: Date;
  resolution_code: string | null;
  description: string;
}

/**
 * The reporter's side of a report (STATE_MACHINES §7): they see the status and the notes a
 * coordinator chose to share, and can answer a question. Internal notes stay hidden.
 */
@Injectable()
export class ReportsService {
  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    private readonly audit: AuditService,
  ) {}

  async mine(auth: AuthContext) {
    const { rows } = await this.pool.query<ReportRow>(
      `SELECT id, category::text AS category, status::text AS status, subject_type::text AS subject_type,
              created_at, updated_at, resolution_code, description
       FROM report WHERE reporter_id = $1 ORDER BY updated_at DESC LIMIT 50`,
      [auth.userId],
    );
    return rows.map((r) => this.view(r));
  }

  async get(auth: AuthContext, id: string) {
    const { rows } = await this.pool.query<ReportRow>(
      `SELECT id, category::text AS category, status::text AS status, subject_type::text AS subject_type,
              created_at, updated_at, resolution_code, description
       FROM report WHERE id = $1 AND reporter_id = $2`,
      [id, auth.userId],
    );
    const r = rows[0];
    if (!r) throw notFound();
    const notes = await this.pool.query<{
      id: string;
      body: string;
      created_at: Date;
      from_reporter: boolean;
    }>(
      `SELECT n.id, n.body, n.created_at, (n.author_id IS NOT DISTINCT FROM $2
              OR n.author_id IN (SELECT contact_user_id FROM trusted_contact WHERE host_id = $2)) AS from_reporter
       FROM report_note n WHERE n.report_id = $1 AND n.visible_to_reporter ORDER BY n.created_at`,
      [id, auth.userId],
    );
    return {
      ...this.view(r),
      description: r.description,
      notes: notes.rows.map((n) => ({
        id: n.id,
        body: n.body,
        createdAt: n.created_at.toISOString(),
        fromReporter: n.from_reporter,
      })),
    };
  }

  /** Answers a coordinator's question; the report goes back to review. */
  async reply(auth: AuthContext, id: string, body: string) {
    await withTransaction(this.pool, async (db) => {
      const { rows } = await db.query<{ status: string }>(
        `SELECT status::text AS status FROM report WHERE id = $1 AND reporter_id = $2 FOR UPDATE`,
        [id, auth.userId],
      );
      const r = rows[0];
      if (!r) throw notFound();
      if (r.status !== 'INFO_REQUESTED') {
        throw new ProblemException(
          HttpStatus.CONFLICT,
          'REPORT_NOT_WAITING',
          'This report is not waiting for your answer',
        );
      }
      await db.query(
        `INSERT INTO report_note (report_id, author_id, body, visible_to_reporter) VALUES ($1, $2, $3, true)`,
        [id, auth.actorId, body],
      );
      await db.query(
        `UPDATE report SET status = 'UNDER_REVIEW', updated_at = now() WHERE id = $1`,
        [id],
      );
      await db.query(
        `INSERT INTO status_transition (entity_type, entity_id, from_status, to_status, actor_id, reason)
         VALUES ('REPORT', $1, 'INFO_REQUESTED', 'UNDER_REVIEW', $2, 'REPORTER_REPLIED')`,
        [id, auth.actorId],
      );
      await this.audit.record(
        { action: 'REPORT_REPLIED', actorId: auth.actorId, targetType: 'REPORT', targetId: id },
        db,
      );
    });
  }

  private view(r: ReportRow) {
    return {
      id: r.id,
      category: r.category,
      status: r.status,
      subjectType: r.subject_type,
      resolutionCode: r.resolution_code,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
    };
  }
}
