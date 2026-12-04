import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { InMemoryMailer, newUser, PASSWORD, useDb } from './fixtures/auth.js';
import { bootApp } from './helpers.js';

// Public demo deployments send no email, so DEMO_AUTO_VERIFY_EMAIL marks new accounts verified.
const mailer = new InMemoryMailer();
const app = await bootApp({ demoAutoVerifyEmail: true }, { mailer });
const db = useDb();
const http = () => request(app.getHttpServer());

describe('demo mode (DEMO_AUTO_VERIFY_EMAIL)', () => {
  it('lets a new account sign in straight away, records the check as demo, and sends no email', async () => {
    const user = newUser('HOST');
    const reg = await http().post('/api/v1/auth/register').send(user).expect(202);
    expect(reg.body).toEqual({ status: 'ACCEPTED' });
    expect(mailer.to(user.email, 'VERIFY_EMAIL')).toHaveLength(0);

    const login = await http()
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: PASSWORD })
      .expect(200);
    expect(login.body.user).toMatchObject({ status: 'ACTIVE', emailVerified: true });

    const { rows } = await db.query(
      `SELECT v.status, v.is_demo, v.reference_code,
              (SELECT count(*) FROM audit_log a WHERE a.target_id = u.id::text AND a.action = 'USER_REGISTERED')::int AS audits,
              (SELECT count(*) FROM email_token t WHERE t.user_id = u.id)::int AS tokens
       FROM app_user u JOIN verification_request v ON v.user_id = u.id WHERE u.email = $1`,
      [user.email],
    );
    expect(rows[0]).toMatchObject({ status: 'VERIFIED', is_demo: true, audits: 1, tokens: 0 });
    expect(rows[0].reference_code).toMatch(/^DEMO-/);
  });

  it('keeps the duplicate-email response identical (no enumeration)', async () => {
    const user = newUser('STUDENT');
    await http().post('/api/v1/auth/register').send(user).expect(202);
    const again = await http().post('/api/v1/auth/register').send(user).expect(202);
    expect(again.body).toEqual({ status: 'ACCEPTED' });
  });
});
