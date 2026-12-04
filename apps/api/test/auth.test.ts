import { createHash } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { InMemoryMailer, newUser, PASSWORD, signedInAgent, useDb } from './fixtures/auth.js';
import { TestModule } from './fixtures/test.module.js';
import { bootApp } from './helpers.js';

const mailer = new InMemoryMailer();
const app = await bootApp({}, { mailer, extraImports: [TestModule] });
const db = useDb();
const http = () => request(app.getHttpServer());
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

describe('registration and email verification', () => {
  it('registers a student, verifies the email and signs in', async () => {
    const user = newUser('STUDENT');
    const reg = await http().post('/api/v1/auth/register').send(user).expect(202);
    expect(reg.body).toEqual({ status: 'ACCEPTED' });

    // The verification email is in the user's chosen language.
    const [email] = mailer.to(user.email, 'VERIFY_EMAIL');
    expect(email?.locale).toBe('tr');

    const blocked = await http()
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: PASSWORD })
      .expect(403);
    expect(blocked.body.code).toBe('EMAIL_NOT_VERIFIED');

    await http()
      .post('/api/v1/auth/verify-email')
      .send({ token: mailer.tokenFor(user.email, 'VERIFY_EMAIL') })
      .expect(200, { status: 'EMAIL_VERIFIED' });

    const login = await http()
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: PASSWORD })
      .expect(200);
    expect(login.body.user).toMatchObject({
      email: user.email,
      role: 'STUDENT',
      status: 'ACTIVE',
      emailVerified: true,
    });
    expect(login.headers['cache-control']).toBe('no-store');
  });

  it('stores only an argon2id hash of the password and creates the profile and an email verification record', async () => {
    const user = newUser('HOST');
    await http().post('/api/v1/auth/register').send(user).expect(202);
    await http()
      .post('/api/v1/auth/verify-email')
      .send({ token: mailer.tokenFor(user.email, 'VERIFY_EMAIL') })
      .expect(200);
    const { rows } = await db.query(
      `SELECT u.password_hash, h.display_name, v.type, v.status, v.is_demo
       FROM app_user u JOIN host_profile h ON h.user_id = u.id
       JOIN verification_request v ON v.user_id = u.id WHERE u.email = $1`,
      [user.email],
    );
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(rows[0].password_hash).not.toContain(PASSWORD);
    expect(rows[0]).toMatchObject({
      display_name: 'Ayşe',
      type: 'EMAIL',
      status: 'VERIFIED',
      is_demo: false,
    });
  });

  it('answers identically for an existing email and notifies the owner instead (no enumeration)', async () => {
    const user = newUser('STUDENT');
    await http().post('/api/v1/auth/register').send(user).expect(202);
    const again = await http()
      .post('/api/v1/auth/register')
      .send({ ...user, email: user.email.toUpperCase(), role: 'HOST' })
      .expect(202);
    expect(again.body).toEqual({ status: 'ACCEPTED' });
    expect(mailer.to(user.email, 'ACCOUNT_ALREADY_EXISTS')).toHaveLength(1);
    const { rows } = await db.query(`SELECT count(*)::int AS n FROM app_user WHERE email = $1`, [
      user.email,
    ]);
    expect(rows[0].n).toBe(1);
  });

  it('rejects weak passwords, missing 18+ confirmation and admin self-registration', async () => {
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ ...newUser('STUDENT'), password: 'short', ageConfirmed: false, role: 'ADMIN' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    const byPath = Object.fromEntries(
      (res.body.errors as { path: string; message: string }[]).map((e) => [e.path, e.message]),
    );
    expect(byPath['password']).toBe('PASSWORD_TOO_SHORT');
    expect(byPath['ageConfirmed']).toBe('AGE_CONFIRMATION_REQUIRED');
    expect(byPath['role']).toBeDefined();
  });

  it('rejects a password that contains the email name or is on the common list', async () => {
    const user = newUser('STUDENT', { email: 'deniz.yilmaz@example.test' });
    const a = await http()
      .post('/api/v1/auth/register')
      .send({ ...user, password: 'deniz.yilmaz-2027!' })
      .expect(400);
    expect(a.body.errors[0]).toMatchObject({
      path: 'password',
      message: 'PASSWORD_CONTAINS_EMAIL',
    });
    const b = await http()
      .post('/api/v1/auth/register')
      .send({ ...newUser('STUDENT'), password: 'password1234' })
      .expect(400);
    expect(b.body.errors[0]).toMatchObject({ path: 'password', message: 'PASSWORD_TOO_COMMON' });
  });

  it('verification links work once and expire', async () => {
    const user = newUser('STUDENT');
    await http().post('/api/v1/auth/register').send(user).expect(202);
    const token = mailer.tokenFor(user.email, 'VERIFY_EMAIL');
    await http().post('/api/v1/auth/verify-email').send({ token }).expect(200);
    const reused = await http().post('/api/v1/auth/verify-email').send({ token }).expect(400);
    expect(reused.body.code).toBe('TOKEN_INVALID');

    const other = newUser('STUDENT');
    await http().post('/api/v1/auth/register').send(other).expect(202);
    const expired = mailer.tokenFor(other.email, 'VERIFY_EMAIL');
    await db.query(
      `UPDATE email_token SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE token_hash = $1`,
      [sha256(expired)],
    );
    await http().post('/api/v1/auth/verify-email').send({ token: expired }).expect(400);
  });

  it('limits verification resends to three per hour, silently', async () => {
    const user = newUser('STUDENT');
    await http().post('/api/v1/auth/register').send(user).expect(202);
    for (let i = 0; i < 4; i++) {
      await http().post('/api/v1/auth/resend-verification').send({ email: user.email }).expect(202);
    }
    expect(mailer.to(user.email, 'VERIFY_EMAIL')).toHaveLength(3); // 1 at registration + 2 resends
    await http()
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'nobody@example.test' })
      .expect(202);
  });
});

describe('login, sessions and logout', () => {
  it('sets an HttpOnly, SameSite=Lax session cookie and stores only its hash', async () => {
    const user = newUser('STUDENT');
    await http().post('/api/v1/auth/register').send(user).expect(202);
    await http()
      .post('/api/v1/auth/verify-email')
      .send({ token: mailer.tokenFor(user.email, 'VERIFY_EMAIL') })
      .expect(200);
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: PASSWORD })
      .expect(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(
      /^hb_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=1209600$/,
    );

    const token = /hb_session=([^;]+)/.exec(cookie)?.[1] as string;
    const { rows } = await db.query(
      `SELECT token_hash FROM session s JOIN app_user u ON u.id = s.user_id WHERE u.email = $1`,
      [user.email],
    );
    expect(rows).toEqual([{ token_hash: sha256(token) }]);
  });

  it('returns the same 401 for a wrong password and an unknown email', async () => {
    const { email } = await signedInAgent(app, mailer, 'STUDENT');
    const wrong = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: 'not-the-password!' })
      .expect(401);
    const unknown = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'ghost@example.test', password: 'whatever-123' })
      .expect(401);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    const strip = (b: Record<string, unknown>) => ({
      ...b,
      requestId: undefined,
      instance: undefined,
    });
    expect(strip(unknown.body)).toEqual(strip(wrong.body));
  });

  it('locks the account for 15 minutes after five failed attempts, even for the right password', async () => {
    const { email } = await signedInAgent(app, mailer, 'HOST');
    for (let i = 0; i < 5; i++) {
      await http()
        .post('/api/v1/auth/login')
        .send({ email, password: `wrong-password-${i}` })
        .expect(401);
    }
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(429);
    expect(res.body.code).toBe('LOGIN_THROTTLED');
  });

  it('GET /auth/me needs a session; logout ends it', async () => {
    const { agent, email } = await signedInAgent(app, mailer, 'STUDENT');
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body.user).toMatchObject({ email, role: 'STUDENT' });
    expect(JSON.stringify(me.body)).not.toMatch(/password|hash/i);

    const out = await agent.post('/api/v1/auth/logout').expect(204);
    expect(String(out.headers['set-cookie'])).toMatch(/Max-Age=0/);
    await agent.get('/api/v1/auth/me').expect(401);
  });

  it('rejects expired sessions and sessions of suspended accounts', async () => {
    const a = await signedInAgent(app, mailer, 'STUDENT');
    await db.query(
      `UPDATE session SET created_at = now() - interval '20 days', expires_at = now() - interval '1 day' WHERE user_id = $1`,
      [a.userId],
    );
    await a.agent.get('/api/v1/auth/me').expect(401);

    const b = await signedInAgent(app, mailer, 'HOST');
    await db.query(`UPDATE app_user SET status = 'SUSPENDED' WHERE id = $1`, [b.userId]);
    await b.agent.get('/api/v1/auth/me').expect(401);
    const login = await http()
      .post('/api/v1/auth/login')
      .send({ email: b.email, password: PASSWORD })
      .expect(403);
    expect(login.body.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('routes are protected unless explicitly marked public', async () => {
    const res = await http().get('/api/v1/test-private').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    const { agent } = await signedInAgent(app, mailer, 'STUDENT');
    await agent.get('/api/v1/test-private').expect(200, { secret: true });
  });

  it('a forged or random session cookie is rejected', async () => {
    await http()
      .get('/api/v1/auth/me')
      .set('Cookie', 'hb_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')
      .expect(401);
  });
});

describe('password reset', () => {
  it('resets the password via the emailed link and signs out every session', async () => {
    const { agent, email } = await signedInAgent(app, mailer, 'STUDENT');
    await http().post('/api/v1/auth/password-reset/request').send({ email }).expect(202);
    const token = mailer.tokenFor(email, 'PASSWORD_RESET');

    await http()
      .post('/api/v1/auth/password-reset/confirm')
      .send({ token, newPassword: 'short' })
      .expect(400);
    await http()
      .post('/api/v1/auth/password-reset/confirm')
      .send({ token, newPassword: 'a-brand-new-passphrase' })
      .expect(200, { status: 'PASSWORD_UPDATED' });

    await agent.get('/api/v1/auth/me').expect(401); // old session is gone
    await http().post('/api/v1/auth/login').send({ email, password: PASSWORD }).expect(401);
    await http()
      .post('/api/v1/auth/login')
      .send({ email, password: 'a-brand-new-passphrase' })
      .expect(200);
    const reuse = await http()
      .post('/api/v1/auth/password-reset/confirm')
      .send({ token, newPassword: 'another-passphrase-1' })
      .expect(400);
    expect(reuse.body.code).toBe('TOKEN_INVALID');
  });

  it('answers 202 for unknown emails without sending anything', async () => {
    const before = mailer.sent.length;
    await http()
      .post('/api/v1/auth/password-reset/request')
      .send({ email: 'nobody-here@example.test' })
      .expect(202);
    expect(mailer.sent.length).toBe(before);
  });

  it('a successful reset clears the failed-login lock', async () => {
    const { email } = await signedInAgent(app, mailer, 'HOST');
    for (let i = 0; i < 5; i++)
      await http()
        .post('/api/v1/auth/login')
        .send({ email, password: `nope-nope-${i}` });
    await http().post('/api/v1/auth/password-reset/request').send({ email }).expect(202);
    const token = mailer.tokenFor(email, 'PASSWORD_RESET');
    await http()
      .post('/api/v1/auth/password-reset/confirm')
      .send({ token, newPassword: 'fresh-start-passphrase' })
      .expect(200);
    await http()
      .post('/api/v1/auth/login')
      .send({ email, password: 'fresh-start-passphrase' })
      .expect(200);
  });
});

describe('CSRF origin check', () => {
  it('rejects state-changing requests from foreign origins, allows the web app and non-browser clients', async () => {
    const user = newUser('STUDENT');
    const evil = await http()
      .post('/api/v1/auth/register')
      .set('Origin', 'https://evil.example')
      .send(user)
      .expect(403);
    expect(evil.body.code).toBe('ORIGIN_NOT_ALLOWED');
    await http()
      .post('/api/v1/auth/register')
      .set('Origin', 'http://localhost:3000')
      .send(user)
      .expect(202);
    await http().post('/api/v1/auth/resend-verification').send({ email: user.email }).expect(202); // no Origin header
  });
});

describe('audit trail', () => {
  it('records registration, verification, login and logout', async () => {
    const { agent, userId } = await signedInAgent(app, mailer, 'HOST');
    await agent.post('/api/v1/auth/logout').expect(204);
    const { rows } = await db.query(
      `SELECT action FROM audit_log WHERE target_id = $1 ORDER BY id`,
      [userId],
    );
    expect(rows.map((r) => r.action)).toEqual([
      'USER_REGISTERED',
      'EMAIL_VERIFIED',
      'LOGIN_SUCCEEDED',
      'LOGOUT',
    ]);
  });
});
