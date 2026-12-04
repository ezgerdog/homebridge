import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, expect, inject } from 'vitest';
import type { Mailer, MailMessage, MailTemplate } from '../../src/mail/mailer.js';

/** Captures emails instead of sending them, so tests can follow links like a user would. */
export class InMemoryMailer implements Mailer {
  readonly sent: MailMessage[] = [];

  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }

  to(email: string, template?: MailTemplate): MailMessage[] {
    return this.sent.filter(
      (m) => m.to === email.toLowerCase() && (!template || m.template === template),
    );
  }

  /** The token from the most recent email of this kind to this address. */
  tokenFor(email: string, template: MailTemplate): string {
    const last = this.to(email, template).at(-1);
    expect(last, `expected a ${template} email to ${email}`).toBeDefined();
    const token = new URL(last?.params['link'] ?? 'http://x').searchParams.get('token');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    return token as string;
  }
}

export function useDb(): pg.Pool {
  const pool = new pg.Pool({ connectionString: inject('databaseUrl'), max: 2 });
  afterAll(() => pool.end());
  return pool;
}

export const uniqueEmail = (prefix = 'user') => `${prefix}-${randomUUID()}@example.test`;
export const PASSWORD = 'correct-horse-battery-staple';

export function newUser(role: 'STUDENT' | 'HOST', overrides: Record<string, unknown> = {}) {
  return {
    email: uniqueEmail(role.toLowerCase()),
    password: PASSWORD,
    role,
    displayName: role === 'STUDENT' ? 'Deniz' : 'Ayşe',
    locale: 'tr',
    ageConfirmed: true,
    ...overrides,
  };
}

/** Registers, verifies the email through the captured link, and signs in. Returns a cookie-keeping agent. */
export async function signedInAgent(
  app: NestExpressApplication,
  mailer: InMemoryMailer,
  role: 'STUDENT' | 'HOST',
): Promise<{ agent: ReturnType<typeof request.agent>; email: string; userId: string }> {
  const user = newUser(role);
  const agent = request.agent(app.getHttpServer());
  await agent.post('/api/v1/auth/register').send(user).expect(202);
  await agent
    .post('/api/v1/auth/verify-email')
    .send({ token: mailer.tokenFor(user.email, 'VERIFY_EMAIL') })
    .expect(200);
  const res = await agent
    .post('/api/v1/auth/login')
    .send({ email: user.email, password: user.password })
    .expect(200);
  return { agent, email: user.email, userId: res.body.user.id as string };
}
