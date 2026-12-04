import { Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import { DB_POOL } from '../database/database.module.js';
import type { Queryable } from '../database/transaction.js';

export interface AuditEntry {
  action: string;
  actorId?: string | null;
  targetType?: string;
  targetId?: string;
  reason?: string;
  metadata?: Record<string, unknown>;
  requestId?: string;
}

/** Writes to the append-only audit_log table. Pass `db` to write inside a transaction. */
@Injectable()
export class AuditService {
  constructor(@Inject(DB_POOL) private readonly pool: pg.Pool) {}

  async record(entry: AuditEntry, db: Queryable = this.pool): Promise<void> {
    await db.query(
      `INSERT INTO audit_log (actor_id, action, target_type, target_id, reason, metadata, request_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        entry.actorId ?? null,
        entry.action,
        entry.targetType ?? null,
        entry.targetId ?? null,
        entry.reason ?? null,
        JSON.stringify(entry.metadata ?? {}),
        entry.requestId ?? null,
      ],
    );
  }
}
