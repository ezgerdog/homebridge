import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { detectSafetyFlags, type ReportCreate } from '@homebridge/shared';
import type pg from 'pg';
import { ProblemException } from '../common/problem.js';
import { DB_POOL } from '../database/database.module.js';

const notFound = () =>
  new ProblemException(HttpStatus.NOT_FOUND, 'CONVERSATION_NOT_FOUND', 'Conversation not found');
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** Messages per sender per 10 minutes; generous for real chats, a brake on spam. */
const RATE_LIMIT = 40;

interface ConversationRow {
  id: string;
  application_id: string;
  closed_at: Date | null;
  student_id: string;
  host_id: string;
  listing_title: string;
  student_name: string;
  host_name: string;
}

export interface MessageView {
  id: string;
  mine: boolean;
  body: string;
  safetyFlags: string[];
  createdAt: string;
}

/**
 * Conversations open when a host invites a student to meet (ApplicationsService). Only the
 * two participants can read or write; the database trigger enforces this again, plus
 * closed conversations and blocks.
 */
@Injectable()
export class ConversationsService {
  constructor(@Inject(DB_POOL) private readonly pool: pg.Pool) {}

  async inbox(userId: string) {
    const { rows } = await this.pool.query<
      ConversationRow & { last_body: string | null; last_at: Date | null; unread: string }
    >(
      `${this.select()},
         (SELECT body FROM message WHERE conversation_id = c.id ORDER BY created_at DESC, id DESC LIMIT 1) AS last_body,
         (SELECT max(created_at) FROM message WHERE conversation_id = c.id) AS last_at,
         (SELECT count(*) FROM message m WHERE m.conversation_id = c.id AND m.sender_id <> $1
            AND (me.last_read_at IS NULL OR m.created_at > me.last_read_at)) AS unread
       ${this.from()}
       WHERE me.user_id = $1
       ORDER BY COALESCE((SELECT max(created_at) FROM message WHERE conversation_id = c.id), c.created_at) DESC`,
      [userId],
    );
    return rows.map((r) => ({
      ...this.view(r, userId),
      lastMessage: r.last_body ? r.last_body.slice(0, 140) : null,
      lastMessageAt: r.last_at ? r.last_at.toISOString() : null,
      unread: Number(r.unread),
    }));
  }

  async get(userId: string, id: string) {
    const c = await this.fetch(userId, id);
    return this.view(c, userId);
  }

  /** Messages after an optional cursor (oldest first); reading marks the conversation read. */
  async messages(userId: string, id: string, after?: string): Promise<MessageView[]> {
    await this.fetch(userId, id);
    const params: unknown[] = [id];
    let where = 'conversation_id = $1';
    if (after) {
      params.push(after);
      where += ` AND created_at > $2::timestamptz`;
    }
    const { rows } = await this.pool.query<{
      id: string;
      sender_id: string;
      body: string;
      safety_flags: string[];
      created_at: Date;
    }>(
      `SELECT * FROM (SELECT id, sender_id, body, safety_flags, created_at FROM message WHERE ${where}
         ORDER BY created_at DESC, id DESC LIMIT 200) recent ORDER BY created_at, id`,
      params,
    );
    await this.pool.query(
      `UPDATE conversation_participant SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2`,
      [id, userId],
    );
    return rows.map((m) => ({
      id: m.id,
      mine: m.sender_id === userId,
      body: m.body,
      safetyFlags: m.safety_flags,
      createdAt: m.created_at.toISOString(),
    }));
  }

  async send(userId: string, id: string, body: string): Promise<MessageView> {
    const c = await this.fetch(userId, id);
    if (c.closed_at)
      throw new ProblemException(
        HttpStatus.CONFLICT,
        'CONVERSATION_CLOSED',
        'This conversation is closed',
      );
    const recent = await this.pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM message WHERE sender_id = $1 AND created_at > now() - interval '10 minutes'`,
      [userId],
    );
    if (Number(recent.rows[0]?.n) >= RATE_LIMIT) {
      throw new ProblemException(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'Too many messages, wait a little',
      );
    }
    const flags = detectSafetyFlags(body);
    try {
      const { rows } = await this.pool.query<{ id: string; created_at: Date }>(
        `INSERT INTO message (conversation_id, sender_id, body, safety_flags) VALUES ($1, $2, $3, $4)
         RETURNING id, created_at`,
        [id, userId, body, flags],
      );
      await this.pool.query(
        `UPDATE conversation_participant SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2`,
        [id, userId],
      );
      const other = userId === c.host_id ? c.student_id : c.host_id;
      await this.pool.query(
        `INSERT INTO notification (user_id, type, params, link) VALUES ($1, 'MESSAGE_RECEIVED', '{}', $2)`,
        [other, `/messages/${id}`],
      );
      const r = rows[0] as { id: string; created_at: Date };
      return {
        id: r.id,
        mine: true,
        body,
        safetyFlags: flags,
        createdAt: r.created_at.toISOString(),
      };
    } catch (error) {
      const message = (error as Error).message ?? '';
      if (message.includes('hb_conversation_closed')) {
        throw new ProblemException(
          HttpStatus.CONFLICT,
          'CONVERSATION_CLOSED',
          'This conversation is closed',
        );
      }
      if (message.includes('hb_blocked') || message.includes('hb_not_participant'))
        throw notFound();
      throw error;
    }
  }

  /** A report goes to the safety queue (handled in the coordinator console, R11). */
  async report(userId: string, id: string, input: ReportCreate): Promise<{ id: string }> {
    const c = await this.fetch(userId, id);
    const other = userId === c.host_id ? c.student_id : c.host_id;
    if (input.messageId) {
      const own = await this.pool.query(
        `SELECT 1 FROM message WHERE id = $1 AND conversation_id = $2`,
        [input.messageId, id],
      );
      if (own.rows.length === 0)
        throw new ProblemException(HttpStatus.NOT_FOUND, 'MESSAGE_NOT_FOUND', 'Message not found');
    }
    const severity =
      input.category === 'HARASSMENT' || input.category === 'PAYMENT_ISSUE' ? 'HIGH' : 'NORMAL';
    const { rows } = await this.pool.query<{ id: string }>(
      `INSERT INTO report (reporter_id, subject_type, subject_user_id, message_id, category, severity, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        userId,
        input.messageId ? 'MESSAGE' : 'USER',
        other,
        input.messageId ?? null,
        input.category,
        severity,
        input.description,
      ],
    );
    return { id: (rows[0] as { id: string }).id };
  }

  private select() {
    return `SELECT c.id, c.application_id, c.closed_at, a.student_id, l.host_id, l.title AS listing_title,
                   s.display_name AS student_name, h.display_name AS host_name`;
  }

  private from() {
    return `FROM conversation c
       JOIN conversation_participant me ON me.conversation_id = c.id
       JOIN application a ON a.id = c.application_id
       JOIN listing l ON l.id = a.listing_id
       JOIN student_profile s ON s.user_id = a.student_id
       JOIN host_profile h ON h.user_id = l.host_id`;
  }

  private async fetch(userId: string, id: string): Promise<ConversationRow> {
    const { rows } = await this.pool.query<ConversationRow>(
      `${this.select()} ${this.from()} WHERE c.id = $1 AND me.user_id = $2`,
      [id, userId],
    );
    const c = rows[0];
    if (!c) throw notFound();
    return c;
  }

  private view(c: ConversationRow, userId: string) {
    const isHost = c.host_id === userId;
    return {
      id: c.id,
      applicationId: c.application_id,
      listingTitle: c.listing_title,
      otherName: firstName(isHost ? c.student_name : c.host_name),
      otherRole: isHost ? ('STUDENT' as const) : ('HOST' as const),
      closed: c.closed_at !== null,
    };
  }
}
