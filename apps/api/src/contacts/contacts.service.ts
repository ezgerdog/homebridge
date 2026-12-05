import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CONTACT_INVITE_DAYS,
  MAX_CONTACTS_PER_HOST,
  type ContactInvite,
  type ContactPermission,
  type ContactRegister,
} from '@homebridge/shared';
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.decorators.js';
import { AuthRepository } from '../auth/auth.repository.js';
import { VERIFY_TOKEN_TTL_MINUTES } from '../auth/auth.service.js';
import { generateToken, hashPassword, sha256 } from '../auth/crypto.js';
import { ProblemException } from '../common/problem.js';
import { APP_CONFIG, type AppConfig } from '../config/env.js';
import { DB_POOL } from '../database/database.module.js';
import { MAILER, type Mailer } from '../mail/mailer.js';
import { PG_UNIQUE_VIOLATION, withTransaction, type Queryable } from '../database/transaction.js';

const notFound = () =>
  new ProblemException(HttpStatus.NOT_FOUND, 'CONTACT_NOT_FOUND', 'Contact not found');
const invitationGone = () =>
  new ProblemException(
    HttpStatus.GONE,
    'INVITATION_INVALID',
    'This invitation link is no longer valid',
  );

interface ContactRow {
  id: string;
  host_id: string;
  contact_user_id: string | null;
  contact_name: string;
  relationship: string;
  permissions: ContactPermission[];
  status: 'INVITED' | 'ACTIVE' | 'REVOKED';
  invite_expires_at: Date | null;
  invited_at: Date;
  accepted_at: Date | null;
}

const SELECT = `SELECT id, host_id, contact_user_id, contact_name, relationship::text AS relationship,
  permissions::text[] AS permissions, status, invite_expires_at, invited_at, accepted_at FROM trusted_contact`;

/**
 * Trusted contacts (ADR-0013). The host invites with a single-use link (only its hash is
 * stored); the contact opens it, creates a CONTACT account or signs in, and from then on acts
 * for the host within the permissions given. The host can change or revoke them at any time.
 */
@Injectable()
export class ContactsService {
  constructor(
    @Inject(DB_POOL) private readonly pool: pg.Pool,
    private readonly auth: AuthRepository,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MAILER) private readonly mailer: Mailer,
  ) {}

  // --- Host -------------------------------------------------------------------

  async list(hostId: string) {
    const { rows } = await this.pool.query<ContactRow>(
      `${SELECT} WHERE host_id = $1 AND status <> 'REVOKED' ORDER BY invited_at`,
      [hostId],
    );
    // What contacts did for this host recently: every write is audited with onBehalfOf.
    const activity = await this.pool.query<{
      action: string;
      created_at: Date;
      contact_name: string;
      metadata: Record<string, unknown>;
    }>(
      `SELECT a.action, a.created_at, tc.contact_name, a.metadata
       FROM audit_log a JOIN trusted_contact tc ON tc.contact_user_id = a.actor_id AND tc.host_id = $1
       WHERE a.metadata->>'onBehalfOf' = $1::text AND a.action = 'CONTACT_ACTION'
       ORDER BY a.created_at DESC LIMIT 20`,
      [hostId],
    );
    return {
      contacts: rows.map((r) => this.view(r)),
      activity: activity.rows.map((a) => ({
        contactName: a.contact_name,
        action: String(a.metadata['label'] ?? a.action),
        at: a.created_at.toISOString(),
      })),
      limit: MAX_CONTACTS_PER_HOST,
    };
  }

  async invite(hostId: string, input: ContactInvite) {
    const { token, hash } = generateToken();
    return withTransaction(this.pool, async (db) => {
      await db.query(`SELECT 1 FROM host_profile WHERE user_id = $1 FOR UPDATE`, [hostId]);
      const { rows } = await db.query<{ n: string }>(
        `SELECT count(*) AS n FROM trusted_contact WHERE host_id = $1 AND status <> 'REVOKED'`,
        [hostId],
      );
      if (Number(rows[0]?.n) >= MAX_CONTACTS_PER_HOST) {
        throw new ProblemException(
          HttpStatus.CONFLICT,
          'TOO_MANY_CONTACTS',
          `At most ${MAX_CONTACTS_PER_HOST} trusted contacts`,
        );
      }
      const inserted = await db.query<{ id: string; invite_expires_at: Date }>(
        `INSERT INTO trusted_contact (host_id, contact_name, relationship, permissions, invite_token_hash, invite_expires_at)
         VALUES ($1, $2, $3, $4::contact_permission[], $5, now() + make_interval(days => $6))
         RETURNING id, invite_expires_at`,
        [
          hostId,
          input.contactName,
          input.relationship,
          input.permissions,
          hash,
          CONTACT_INVITE_DAYS,
        ],
      );
      const row = inserted.rows[0] as { id: string; invite_expires_at: Date };
      await this.audit.record(
        {
          action: 'CONTACT_INVITED',
          actorId: hostId,
          targetType: 'TRUSTED_CONTACT',
          targetId: row.id,
          metadata: { permissions: input.permissions },
        },
        db,
      );
      // The token is returned once, for the host to share; only its hash is stored.
      return { id: row.id, token, expiresAt: row.invite_expires_at.toISOString() };
    });
  }

  /** A fresh link for an invitation that was not used (the old link stops working). */
  async renew(hostId: string, id: string) {
    const { token, hash } = generateToken();
    const { rows } = await this.pool.query<{ invite_expires_at: Date }>(
      `UPDATE trusted_contact SET invite_token_hash = $3, invite_expires_at = now() + make_interval(days => $4), updated_at = now()
       WHERE id = $1 AND host_id = $2 AND status = 'INVITED' RETURNING invite_expires_at`,
      [id, hostId, hash, CONTACT_INVITE_DAYS],
    );
    if (!rows[0]) throw notFound();
    return { id, token, expiresAt: rows[0].invite_expires_at.toISOString() };
  }

  async setPermissions(hostId: string, id: string, permissions: ContactPermission[]) {
    const { rowCount } = await this.pool.query(
      `UPDATE trusted_contact SET permissions = $3::contact_permission[], updated_at = now()
       WHERE id = $1 AND host_id = $2 AND status <> 'REVOKED'`,
      [id, hostId, permissions],
    );
    if (!rowCount) throw notFound();
    if (permissions.includes('MESSAGE')) await this.joinConversations(this.pool, id);
    await this.audit.record({
      action: 'CONTACT_PERMISSIONS_CHANGED',
      actorId: hostId,
      targetType: 'TRUSTED_CONTACT',
      targetId: id,
      metadata: { permissions },
    });
  }

  async revoke(hostId: string, id: string) {
    await withTransaction(this.pool, async (db) => {
      const { rows } = await db.query<{ contact_user_id: string | null }>(
        `UPDATE trusted_contact SET status = 'REVOKED', revoked_at = now(), invite_token_hash = NULL, updated_at = now()
         WHERE id = $1 AND host_id = $2 AND status <> 'REVOKED' RETURNING contact_user_id`,
        [id, hostId],
      );
      if (!rows[0]) throw notFound();
      const contactUser = rows[0].contact_user_id;
      if (contactUser) {
        // They stop seeing the host's conversations straight away.
        await db.query(
          `DELETE FROM conversation_participant p USING conversation c, application a, listing l
           WHERE p.conversation_id = c.id AND c.application_id = a.id AND a.listing_id = l.id
             AND l.host_id = $1 AND p.user_id = $2`,
          [hostId, contactUser],
        );
      }
      await this.audit.record(
        { action: 'CONTACT_REVOKED', actorId: hostId, targetType: 'TRUSTED_CONTACT', targetId: id },
        db,
      );
    });
  }

  // --- Invitation (public / contact) ------------------------------------------

  async invitation(token: string) {
    const row = await this.byToken(this.pool, token);
    const { rows } = await this.pool.query<{ display_name: string }>(
      `SELECT display_name FROM host_profile WHERE user_id = $1`,
      [row.host_id],
    );
    return {
      hostName: firstName(rows[0]?.display_name ?? ''),
      contactName: row.contact_name,
      relationship: row.relationship,
      permissions: row.permissions,
      expiresAt: row.invite_expires_at?.toISOString() ?? null,
    };
  }

  /** New CONTACT account from an invitation. In the demo the person is signed in straight away. */
  async register(
    token: string,
    input: ContactRegister,
  ): Promise<{ userId: string; signedIn: boolean }> {
    const passwordHash = await hashPassword(input.password);
    const verify = generateToken();
    try {
      const result = await withTransaction(this.pool, async (db) => {
        const row = await this.byToken(db, token, true);
        const user = await this.auth.insertUser(db, {
          email: input.email,
          passwordHash,
          role: 'CONTACT',
          locale: input.locale,
        });
        if (this.config.demoAutoVerifyEmail) {
          await this.auth.markEmailVerified(
            db,
            user.id,
            `DEMO-${randomBytes(9).toString('base64url')}`,
            true,
          );
        } else {
          await this.auth.insertEmailToken(
            db,
            user.id,
            'VERIFY_EMAIL',
            verify.hash,
            VERIFY_TOKEN_TTL_MINUTES,
          );
        }
        await this.activate(db, row, user.id, input.displayName);
        await this.audit.record(
          {
            action: 'USER_REGISTERED',
            actorId: user.id,
            targetType: 'USER',
            targetId: user.id,
            metadata: { via: 'CONTACT_INVITATION' },
          },
          db,
        );
        return { userId: user.id, signedIn: this.config.demoAutoVerifyEmail };
      });
      if (!result.signedIn) {
        await this.mailer.send({
          to: input.email,
          template: 'VERIFY_EMAIL',
          locale: input.locale,
          params: { link: `${this.config.webBaseUrl}/verify-email?token=${verify.token}` },
        });
      }
      return result;
    } catch (error) {
      if ((error as { code?: string }).code === PG_UNIQUE_VIOLATION) {
        throw new ProblemException(
          HttpStatus.CONFLICT,
          'EMAIL_TAKEN',
          'An account with this email already exists; sign in to accept',
        );
      }
      throw error;
    }
  }

  /** An existing CONTACT account accepts (e.g. to help a different host after a revoke). */
  async accept(auth: AuthContext, token: string) {
    if (auth.contact || auth.role !== 'CONTACT') {
      throw new ProblemException(
        HttpStatus.CONFLICT,
        'CONTACT_ACCOUNT_REQUIRED',
        'Use a separate trusted-contact account that is not already helping someone',
      );
    }
    await withTransaction(this.pool, async (db) => {
      const row = await this.byToken(db, token, true);
      await this.activate(db, row, auth.actorId, row.contact_name);
    });
  }

  /** Called when a conversation opens: contacts with MESSAGE join it. */
  async addContactsToConversation(db: Queryable, conversationId: string, hostId: string) {
    await db.query(
      `INSERT INTO conversation_participant (conversation_id, user_id)
       SELECT $1, contact_user_id FROM trusted_contact
       WHERE host_id = $2 AND status = 'ACTIVE' AND 'MESSAGE' = ANY (permissions)
       ON CONFLICT DO NOTHING`,
      [conversationId, hostId],
    );
  }

  // ---------------------------------------------------------------------------

  private async activate(db: Queryable, row: ContactRow, userId: string, name: string) {
    if (row.host_id === userId) throw invitationGone();
    await db.query(
      `UPDATE trusted_contact SET status = 'ACTIVE', contact_user_id = $2, contact_name = $3, accepted_at = now(),
         invite_token_hash = NULL, invite_expires_at = NULL, updated_at = now()
       WHERE id = $1`,
      [row.id, userId, name],
    );
    if (row.permissions.includes('MESSAGE')) await this.joinConversations(db, row.id);
    await this.audit.record(
      {
        action: 'CONTACT_ACCEPTED',
        actorId: userId,
        targetType: 'TRUSTED_CONTACT',
        targetId: row.id,
        metadata: { hostId: row.host_id },
      },
      db,
    );
  }

  /** Adds an active MESSAGE contact to the host's open conversations. */
  private async joinConversations(db: Queryable, contactId: string) {
    await db.query(
      `INSERT INTO conversation_participant (conversation_id, user_id)
       SELECT c.id, tc.contact_user_id
       FROM trusted_contact tc
       JOIN listing l ON l.host_id = tc.host_id
       JOIN application a ON a.listing_id = l.id
       JOIN conversation c ON c.application_id = a.id
       WHERE tc.id = $1 AND tc.status = 'ACTIVE' AND tc.contact_user_id IS NOT NULL
       ON CONFLICT DO NOTHING`,
      [contactId],
    );
  }

  private async byToken(db: Queryable, token: string, forUpdate = false): Promise<ContactRow> {
    const { rows } = await db.query<ContactRow>(
      `${SELECT} WHERE invite_token_hash = $1 AND status = 'INVITED' AND invite_expires_at > now()${forUpdate ? ' FOR UPDATE' : ''}`,
      [sha256(token)],
    );
    if (!rows[0]) throw invitationGone();
    return rows[0];
  }

  private view(r: ContactRow) {
    return {
      id: r.id,
      name: r.contact_name,
      relationship: r.relationship,
      permissions: r.permissions,
      status: r.status,
      invitedAt: r.invited_at.toISOString(),
      acceptedAt: r.accepted_at?.toISOString() ?? null,
      inviteExpiresAt: r.status === 'INVITED' ? (r.invite_expires_at?.toISOString() ?? null) : null,
    };
  }
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
