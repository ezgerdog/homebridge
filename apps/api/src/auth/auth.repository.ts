import type { ContactLink } from './auth.decorators.js';
import { Inject, Injectable } from '@nestjs/common';
import type { Locale, PublicUser } from '@homebridge/shared';
import type pg from 'pg';
import { DB_POOL } from '../database/database.module.js';
import type { Queryable } from '../database/transaction.js';

export interface UserRow {
  id: string;
  email: string;
  password_hash: string | null;
  role: 'STUDENT' | 'HOST' | 'ADMIN' | 'CONTACT';
  status: 'PENDING_EMAIL' | 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  locale: Locale;
  email_verified_at: Date | null;
  is_demo: boolean;
}

export interface SessionRow {
  session_id: string;
  last_seen_at: Date;
  user_id: string;
  role: UserRow['role'];
}

export type TokenPurpose = 'VERIFY_EMAIL' | 'RESET_PASSWORD' | 'SET_PASSWORD';

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    status: row.status,
    locale: row.locale,
    emailVerified: row.email_verified_at !== null,
    isDemo: row.is_demo,
  };
}

const USER_COLUMNS = 'id, email, password_hash, role, status, locale, email_verified_at, is_demo';

/** All SQL for authentication. Every query is parameterized. */
@Injectable()
export class AuthRepository {
  constructor(@Inject(DB_POOL) readonly pool: pg.Pool) {}

  async findUserByEmail(email: string, db: Queryable = this.pool): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM app_user WHERE email = $1`,
      [email],
    );
    return rows[0];
  }

  async findUserById(id: string, db: Queryable = this.pool): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(`SELECT ${USER_COLUMNS} FROM app_user WHERE id = $1`, [
      id,
    ]);
    return rows[0];
  }

  async insertUser(
    db: Queryable,
    user: {
      email: string;
      passwordHash: string;
      role: 'STUDENT' | 'HOST' | 'CONTACT';
      locale: Locale;
    },
  ): Promise<UserRow> {
    const { rows } = await db.query<UserRow>(
      `INSERT INTO app_user (email, password_hash, role, locale, status, age_confirmed_at)
       VALUES ($1, $2, $3, $4, 'PENDING_EMAIL', now())
       RETURNING ${USER_COLUMNS}`,
      [user.email, user.passwordHash, user.role, user.locale],
    );
    return rows[0] as UserRow;
  }

  async insertProfile(
    db: Queryable,
    userId: string,
    role: 'STUDENT' | 'HOST',
    displayName: string,
  ): Promise<void> {
    const table = role === 'STUDENT' ? 'student_profile' : 'host_profile';
    await db.query(`INSERT INTO ${table} (user_id, display_name) VALUES ($1, $2)`, [
      userId,
      displayName,
    ]);
  }

  async insertEmailToken(
    db: Queryable,
    userId: string,
    purpose: TokenPurpose,
    tokenHash: string,
    ttlMinutes: number,
  ): Promise<void> {
    await db.query(
      `INSERT INTO email_token (user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
      [userId, purpose, tokenHash, ttlMinutes],
    );
  }

  async countRecentTokens(userId: string, purpose: TokenPurpose, minutes: number): Promise<number> {
    const { rows } = await this.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM email_token
       WHERE user_id = $1 AND purpose = $2 AND created_at > now() - make_interval(mins => $3)`,
      [userId, purpose, minutes],
    );
    return rows[0]?.n ?? 0;
  }

  /**
   * Locks and consumes a single-use token. Returns the user id only if the token exists,
   * has the right purpose, is unused and unexpired; marks it used in the same transaction.
   */
  async consumeEmailToken(
    db: Queryable,
    tokenHash: string,
    purpose: TokenPurpose,
  ): Promise<string | undefined> {
    const { rows } = await db.query<{ user_id: string }>(
      `UPDATE email_token SET used_at = now()
       WHERE id = (
         SELECT id FROM email_token
         WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
         FOR UPDATE
       )
       RETURNING user_id`,
      [tokenHash, purpose],
    );
    return rows[0]?.user_id;
  }

  async markEmailVerified(
    db: Queryable,
    userId: string,
    referenceCode: string,
    isDemo = false,
  ): Promise<void> {
    await db.query(
      `UPDATE app_user
       SET email_verified_at = COALESCE(email_verified_at, now()),
           status = CASE WHEN status = 'PENDING_EMAIL' THEN 'ACTIVE'::user_status ELSE status END,
           updated_at = now()
       WHERE id = $1`,
      [userId],
    );
    await db.query(
      `INSERT INTO verification_request (user_id, type, status, reference_code, decided_at, is_demo)
       VALUES ($1, 'EMAIL', 'VERIFIED', $2, now(), $3)`,
      [userId, referenceCode, isDemo],
    );
  }

  async updatePassword(db: Queryable, userId: string, passwordHash: string): Promise<void> {
    await db.query(`UPDATE app_user SET password_hash = $2, updated_at = now() WHERE id = $1`, [
      userId,
      passwordHash,
    ]);
  }

  async countRecentFailedLogins(userId: string, minutes: number): Promise<number> {
    const { rows } = await this.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log
       WHERE action = 'LOGIN_FAILED' AND target_type = 'USER' AND target_id = $1
         AND created_at > now() - make_interval(mins => $2)
         AND created_at > COALESCE(
           (SELECT max(created_at) FROM audit_log
            WHERE action IN ('LOGIN_SUCCEEDED', 'PASSWORD_RESET_COMPLETED') AND target_type = 'USER' AND target_id = $1),
           '-infinity')`,
      [userId, minutes],
    );
    return rows[0]?.n ?? 0;
  }

  async insertSession(
    userId: string,
    tokenHash: string,
    ttlDays: number,
    userAgent: string | undefined,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO session (user_id, token_hash, user_agent, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
      [userId, tokenHash, userAgent?.slice(0, 256) ?? null, ttlDays],
    );
  }

  /** Returns the session only if it is unexpired and its user is ACTIVE. */
  async findActiveSession(tokenHash: string): Promise<SessionRow | undefined> {
    const { rows } = await this.pool.query<SessionRow>(
      `SELECT s.id AS session_id, s.last_seen_at, u.id AS user_id, u.role
       FROM session s JOIN app_user u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now() AND u.status = 'ACTIVE'`,
      [tokenHash],
    );
    return rows[0];
  }

  async findAdminRoles(userId: string): Promise<string[]> {
    const { rows } = await this.pool.query<{ role_key: string }>(
      `SELECT role_key FROM user_admin_role WHERE user_id = $1 ORDER BY role_key`,
      [userId],
    );
    return rows.map((r) => r.role_key);
  }

  /** The host a trusted contact currently helps, with the permissions they were given. */
  async findActiveContactLink(contactUserId: string): Promise<ContactLink | undefined> {
    const { rows } = await this.pool.query<{
      id: string;
      host_id: string;
      host_name: string;
      contact_name: string;
      permissions: string[];
    }>(
      `SELECT tc.id, tc.host_id, h.display_name AS host_name, tc.contact_name,
              tc.permissions::text[] AS permissions
       FROM trusted_contact tc
       JOIN host_profile h ON h.user_id = tc.host_id
       JOIN app_user u ON u.id = tc.host_id AND u.status = 'ACTIVE'
       WHERE tc.contact_user_id = $1 AND tc.status = 'ACTIVE'`,
      [contactUserId],
    );
    const r = rows[0];
    return r
      ? {
          id: r.id,
          hostId: r.host_id,
          hostName: r.host_name,
          name: r.contact_name,
          permissions: r.permissions as ContactLink['permissions'],
        }
      : undefined;
  }

  async touchSession(sessionId: string): Promise<void> {
    await this.pool.query(`UPDATE session SET last_seen_at = now() WHERE id = $1`, [sessionId]);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.pool.query(`DELETE FROM session WHERE id = $1`, [sessionId]);
  }

  async deleteAllSessions(db: Queryable, userId: string): Promise<void> {
    await db.query(`DELETE FROM session WHERE user_id = $1`, [userId]);
  }
}
