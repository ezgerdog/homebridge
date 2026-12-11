import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { generateToken } from '../src/auth/crypto.js';
import { InMemoryMailer, signedInAgent, uniqueEmail, useDb } from './fixtures/auth.js';
import { readyStudent, type Agent } from './fixtures/people.js';
import { confirmedStay } from './fixtures/stays.js';
import { bootApp } from './helpers.js';

const mailer = new InMemoryMailer();
const app = await bootApp({ demoAutoApproveListings: true }, { mailer });
const db = useDb();
let universityId: string;

beforeAll(async () => {
  const { rows } = await db.query(
    `INSERT INTO university (name_en, name_tr, city, lat, lng, is_demo)
     VALUES ('Demo University of Istanbul', 'İstanbul Demo Üniversitesi', 'Istanbul', 41.0, 29.0, true)
     ON CONFLICT (name_en, city) DO UPDATE SET name_tr = EXCLUDED.name_tr RETURNING id`,
  );
  universityId = rows[0].id;
});

const COORDINATOR_PASSWORD = 'Koordinator-sifresi-2026!';

/**
 * An ADMIN account, optionally with the COORDINATOR role, that chose its password from a
 * first-password link (the same path as the create-coordinator script).
 */
async function admin(withRole = true): Promise<{ agent: Agent; userId: string }> {
  const email = uniqueEmail('coordinator');
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO app_user (email, password_hash, role, locale, status, age_confirmed_at)
     VALUES ($1, 'unusable', 'ADMIN', 'tr', 'PENDING_EMAIL', now()) RETURNING id`,
    [email],
  );
  const userId = rows[0]?.id as string;
  if (withRole) {
    await db.query(`INSERT INTO user_admin_role (user_id, role_key) VALUES ($1, 'COORDINATOR')`, [
      userId,
    ]);
  }
  const { token, hash } = generateToken();
  await db.query(
    `INSERT INTO email_token (user_id, purpose, token_hash, expires_at)
     VALUES ($1, 'SET_PASSWORD', $2, now() + interval '7 days')`,
    [userId, hash],
  );
  const agent = request.agent(app.getHttpServer());
  await agent
    .post('/api/v1/auth/password-reset/confirm')
    .send({ token, newPassword: COORDINATOR_PASSWORD })
    .expect(200);
  await agent
    .post('/api/v1/auth/login')
    .send({ email, password: COORDINATOR_PASSWORD })
    .expect(200);
  return { agent, userId };
}

describe('coordinator console', () => {
  it('is only for ADMIN accounts with the COORDINATOR role', async () => {
    const student = await signedInAgent(app, mailer, 'STUDENT');
    const plainAdmin = await admin(false);
    const coordinator = await admin();
    for (const agent of [student.agent, plainAdmin.agent]) {
      const res = await agent.get('/api/v1/coordinator/overview').expect(403);
      expect(res.body.code).toBe('FORBIDDEN_ROLE');
    }
    await coordinator.agent.get('/api/v1/coordinator/overview').expect(200);
    const me = await coordinator.agent.get('/api/v1/auth/me').expect(200);
    expect(me.body).toMatchObject({ user: { role: 'ADMIN' }, adminRoles: ['COORDINATOR'] });
    // The first-password link also confirmed the email address.
    expect(me.body.user.emailVerified).toBe(true);
  });

  it('check-ins: a "problem" answer opens a report the coordinator handles with the reporter', async () => {
    const { host, student, stayId } = await confirmedStay(app, mailer, db, universityId);
    const coordinator = await admin();

    // The schedule exists from the start but nothing is due before move-in.
    const { rows: schedule } = await db.query<{ id: string; user_id: string; milestone: string }>(
      `SELECT id, user_id, milestone::text AS milestone FROM check_in WHERE stay_id = $1 ORDER BY due_on`,
      [stayId],
    );
    expect(schedule.map((r) => r.milestone)).toEqual([
      'WEEK_1',
      'WEEK_1',
      'MONTH_1',
      'MONTH_1',
      'MONTH_3',
      'MONTH_3',
      'MONTH_6',
      'MONTH_6',
    ]);
    expect((await student.agent.get('/api/v1/check-ins').expect(200)).body).toEqual([]);
    const studentWeek1 = schedule.find(
      (r) => r.user_id === student.userId && r.milestone === 'WEEK_1',
    )?.id;
    const hostWeek1 = schedule.find(
      (r) => r.user_id === host.userId && r.milestone === 'WEEK_1',
    )?.id;
    const early = await student.agent
      .post(`/api/v1/check-ins/${studentWeek1}`)
      .send({ answer: 'GOOD' })
      .expect(409);
    expect(early.body.code).toBe('CHECK_IN_NOT_DUE');

    // A week after move-in: the student's is due today, the host's is long overdue.
    await db.query(`UPDATE check_in SET due_on = current_date WHERE id = $1`, [studentWeek1]);
    await db.query(`UPDATE check_in SET due_on = current_date - 10 WHERE id = $1`, [hostWeek1]);
    const due = await student.agent.get('/api/v1/check-ins').expect(200);
    expect(due.body).toMatchObject([{ id: studentWeek1, milestone: 'WEEK_1', otherName: 'Ayşe' }]);
    expect((await student.agent.get('/api/v1/me/activity').expect(200)).body.checkInsDue).toBe(1);
    // Someone else's check-in is not theirs to answer.
    await host.agent.post(`/api/v1/check-ins/${studentWeek1}`).send({ answer: 'GOOD' }).expect(404);

    const answered = await student.agent
      .post(`/api/v1/check-ins/${studentWeek1}`)
      .send({
        answer: 'PROBLEM',
        note: 'Akşamları televizyon çok yüksek, konuşmakta zorlanıyorum.',
      })
      .expect(200);
    const reportId = answered.body.reportId as string;
    expect(reportId).toMatch(/^[0-9a-f-]{36}$/);
    const again = await student.agent
      .post(`/api/v1/check-ins/${studentWeek1}`)
      .send({ answer: 'GOOD' })
      .expect(409);
    expect(again.body.code).toBe('CHECK_IN_ANSWERED');

    // The coordinator sees it in the queue, the alerts and the check-in lists.
    const overview = (await coordinator.agent.get('/api/v1/coordinator/overview').expect(200)).body;
    expect(overview.checkIns.problems).toBeGreaterThanOrEqual(1);
    expect(overview.checkIns.overdue).toBeGreaterThanOrEqual(1);
    const queue = (await coordinator.agent.get('/api/v1/coordinator/reports').expect(200)).body;
    expect(queue.find((r: { id: string }) => r.id === reportId)).toMatchObject({
      status: 'SUBMITTED',
      category: 'SUPPORT',
      subjectType: 'STAY',
      fromCheckIn: true,
      reporterName: 'Deniz',
    });
    const problems = (
      await coordinator.agent.get('/api/v1/coordinator/check-ins?view=problems').expect(200)
    ).body;
    expect(problems.find((c: { id: string }) => c.id === studentWeek1)).toMatchObject({
      who: 'STUDENT',
      answer: 'PROBLEM',
      reportId,
    });
    const overdue = (
      await coordinator.agent.get('/api/v1/coordinator/check-ins?view=overdue').expect(200)
    ).body;
    expect(overdue.map((c: { id: string }) => c.id)).toContain(hostWeek1);

    // Taking the report comes first; the state machine is enforced.
    const notMine = await coordinator.agent
      .post(`/api/v1/coordinator/reports/${reportId}/transition`)
      .send({ to: 'UNDER_REVIEW' })
      .expect(403);
    expect(notMine.body.code).toBe('REPORT_NOT_ASSIGNED_TO_YOU');
    await coordinator.agent.post(`/api/v1/coordinator/reports/${reportId}/assign`).expect(204);
    const skip = await coordinator.agent
      .post(`/api/v1/coordinator/reports/${reportId}/transition`)
      .send({ to: 'RESOLVED', resolutionCode: 'NO_ACTION_NEEDED' })
      .expect(409);
    expect(skip.body.code).toBe('REPORT_TRANSITION_NOT_ALLOWED');
    await coordinator.agent
      .post(`/api/v1/coordinator/reports/${reportId}/transition`)
      .send({ to: 'UNDER_REVIEW' })
      .expect(204);
    await coordinator.agent
      .post(`/api/v1/coordinator/reports/${reportId}/notes`)
      .send({ body: 'Internal: call the host first.' })
      .expect(204);
    await coordinator.agent
      .post(`/api/v1/coordinator/reports/${reportId}/transition`)
      .send({ to: 'INFO_REQUESTED', note: 'Hangi saatlerde oluyor? Ev sahibiyle konuştunuz mu?' })
      .expect(204);

    // The reporter sees the question, not the internal note, and answers it.
    const waiting = (await student.agent.get(`/api/v1/reports/${reportId}`).expect(200)).body;
    expect(waiting.status).toBe('INFO_REQUESTED');
    expect(waiting.notes.map((n: { body: string }) => n.body)).toEqual([
      'Hangi saatlerde oluyor? Ev sahibiyle konuştunuz mu?',
    ]);
    expect((await student.agent.get('/api/v1/me/activity').expect(200)).body).toMatchObject({
      reportsWaiting: 1,
      hasReports: true,
    });
    await student.agent
      .post(`/api/v1/reports/${reportId}/reply`)
      .send({ body: 'Genelde 22:00 sonrası. Henüz konuşmadım.' })
      .expect(204);
    const late = await student.agent
      .post(`/api/v1/reports/${reportId}/reply`)
      .send({ body: 'Bir şey daha.' })
      .expect(409);
    expect(late.body.code).toBe('REPORT_NOT_WAITING');

    await coordinator.agent
      .post(`/api/v1/coordinator/reports/${reportId}/transition`)
      .send({
        to: 'RESOLVED',
        resolutionCode: 'RESOLVED_BY_TALKING',
        note: 'Üçünüzle telefonda konuştuk; 22:00 sonrası ses kısılacak.',
      })
      .expect(204);
    const detail = (
      await coordinator.agent.get(`/api/v1/coordinator/reports/${reportId}`).expect(200)
    ).body;
    expect(detail).toMatchObject({
      status: 'RESOLVED',
      resolutionCode: 'RESOLVED_BY_TALKING',
      assignedToMe: true,
      allowedTransitions: ['CLOSED', 'UNDER_REVIEW'],
      subject: { stay: { hostName: 'Ayşe', studentName: 'Deniz', moveInDate: '2027-02-01' } },
    });
    expect(detail.history.map((h: { to: string }) => h.to)).toEqual([
      'SUBMITTED',
      'ASSIGNED',
      'UNDER_REVIEW',
      'INFO_REQUESTED',
      'UNDER_REVIEW',
      'RESOLVED',
    ]);
    expect(
      detail.notes.map((n: { byReporter: boolean; visibleToReporter: boolean }) => [
        n.byReporter,
        n.visibleToReporter,
      ]),
    ).toEqual([
      [false, false],
      [false, true],
      [true, true],
      [false, true],
    ]);
    const done = (await student.agent.get(`/api/v1/reports/${reportId}`).expect(200)).body;
    expect(done).toMatchObject({ status: 'RESOLVED', resolutionCode: 'RESOLVED_BY_TALKING' });
    expect(done.notes).toHaveLength(3);

    // Nobody else can read it.
    const other = await readyStudent(app, mailer, universityId);
    await other.agent.get(`/api/v1/reports/${reportId}`).expect(404);
    await host.agent.get(`/api/v1/reports/${reportId}`).expect(404);

    const audit = await db.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE target_id = $1 AND actor_id = $2 ORDER BY id`,
      [reportId, coordinator.userId],
    );
    expect(audit.rows.map((r) => r.action)).toEqual([
      'REPORT_ASSIGNED',
      'REPORT_STATUS_CHANGED',
      'REPORT_NOTE_ADDED',
      'REPORT_STATUS_CHANGED',
      'REPORT_STATUS_CHANGED',
    ]);
  });

  it('assisted onboarding: the host gets their own password link; the coordinator never sees a password', async () => {
    const coordinator = await admin();
    const email = uniqueEmail('gulten');
    const body = {
      displayName: 'Gülten Aydın',
      email,
      gender: 'FEMALE',
      generalArea: 'Moda',
      householdDescription: 'Emekli öğretmen, kitap dolu bir evde yalnız yaşıyor.',
      consentMethod: 'PHONE',
      consentConfirmed: true,
      note: 'Kızı da telefondaydı.',
    };
    const noConsent = await coordinator.agent
      .post('/api/v1/coordinator/hosts')
      .send({ ...body, consentConfirmed: false })
      .expect(400);
    expect(noConsent.body.errors[0].message).toBe('CONSENT_REQUIRED');
    await coordinator.agent
      .post('/api/v1/coordinator/hosts')
      .send({ ...body, password: 'Bir-sifre-2026!' })
      .expect(400);

    const created = await coordinator.agent
      .post('/api/v1/coordinator/hosts')
      .send(body)
      .expect(201);
    expect(created.body.demoLink).toBeUndefined();
    const hostId = created.body.hostId as string;
    const mail = mailer.to(email, 'SET_PASSWORD').at(-1);
    expect(mail?.locale).toBe('tr');
    expect(mail?.params['link']).toMatch(
      /\/tr\/reset-password\?token=[A-Za-z0-9_-]{43}&welcome=1$/,
    );
    const firstToken = mailer.tokenFor(email, 'SET_PASSWORD');

    // Not usable until the host chooses a password.
    const blocked = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'anything-at-all-2026' })
      .expect(401);
    expect(blocked.body.code).toBe('INVALID_CREDENTIALS');
    const taken = await coordinator.agent.post('/api/v1/coordinator/hosts').send(body).expect(409);
    expect(taken.body.code).toBe('EMAIL_TAKEN');

    // A new link replaces the old one.
    await coordinator.agent.post(`/api/v1/coordinator/hosts/${hostId}/resend`).expect(200);
    const secondToken = mailer.tokenFor(email, 'SET_PASSWORD');
    expect(secondToken).not.toBe(firstToken);
    const host = request.agent(app.getHttpServer());
    await host
      .post('/api/v1/auth/password-reset/confirm')
      .send({ token: firstToken, newPassword: 'Gulten-kendi-sifresi-2026' })
      .expect(400);
    await host
      .post('/api/v1/auth/password-reset/confirm')
      .send({ token: secondToken, newPassword: 'Gulten-kendi-sifresi-2026' })
      .expect(200);
    await host
      .post('/api/v1/auth/login')
      .send({ email, password: 'Gulten-kendi-sifresi-2026' })
      .expect(200);
    const profile = (await host.get('/api/v1/profiles/me').expect(200)).body;
    expect(JSON.stringify(profile)).toContain('Gülten Aydın');
    expect(JSON.stringify(profile)).toContain('Moda');

    const list = (await coordinator.agent.get('/api/v1/coordinator/hosts').expect(200)).body;
    expect(list.find((h: { id: string }) => h.id === hostId)).toMatchObject({
      name: 'Gülten Aydın',
      waitingForPassword: false,
      consentMethod: 'PHONE',
    });
    const resent = await coordinator.agent
      .post(`/api/v1/coordinator/hosts/${hostId}/resend`)
      .expect(409);
    expect(resent.body.code).toBe('PASSWORD_ALREADY_SET');

    const record = await db.query(
      `SELECT a.consent_method, a.consent_version, a.coordinator_id, a.note,
              (SELECT metadata FROM audit_log WHERE action = 'HOST_ASSISTED_CREATED' AND target_id = $2) AS audit
       FROM assisted_onboarding a WHERE a.host_id = $1`,
      [hostId, hostId],
    );
    expect(record.rows[0]).toMatchObject({
      consent_method: 'PHONE',
      consent_version: '2026-12',
      coordinator_id: coordinator.userId,
      note: 'Kızı da telefondaydı.',
      audit: { onBehalfOf: hostId, consentMethod: 'PHONE', consentVersion: '2026-12' },
    });
  });
});
