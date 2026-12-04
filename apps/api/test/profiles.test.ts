import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { InMemoryMailer, signedInAgent, useDb } from './fixtures/auth.js';
import { bootApp } from './helpers.js';

const mailer = new InMemoryMailer();
const app = await bootApp({}, { mailer });
const db = useDb();
let universityId: string;

beforeAll(async () => {
  const { rows } = await db.query(
    `INSERT INTO university (name_en, name_tr, city, lat, lng, is_demo)
     VALUES ('Demo University of Istanbul', 'İstanbul Demo Üniversitesi', 'Istanbul', 41.0, 29.0, true)
     ON CONFLICT (name_en, city) DO UPDATE SET name_tr = EXCLUDED.name_tr
     RETURNING id`,
  );
  universityId = rows[0].id;
});

const COMPLETE_STUDENT = () => ({
  universityId,
  budget: { max: 8000, mandatory: false },
  dates: { moveIn: '2027-02-01', desiredMonths: 9 },
  lifestyle: { sleepSchedule: 3, noiseLevel: 2, tidiness: 4 },
  assistance: { maxWeeklyHours: 4, categories: ['GROCERY_SHOPPING', 'TECH_HELP'] },
  gender: 'FEMALE',
  housemateGenderPreference: 'ANY',
});

describe('student profile', () => {
  it('starts with the display name from registration and lists what onboarding still needs', async () => {
    const { agent } = await signedInAgent(app, mailer, 'STUDENT');
    const res = await agent.get('/api/v1/profiles/me').expect(200);
    expect(res.body).toMatchObject({
      role: 'STUDENT',
      displayName: 'Deniz',
      version: 1,
      onboardingCompletedAt: null,
    });
    expect(res.body.missingForOnboarding).toEqual([
      'gender',
      'universityId',
      'budget',
      'dates',
      'lifestyle',
      'assistance',
    ]);
  });

  it('applies a partial update and returns dates as plain calendar dates', async () => {
    const { agent } = await signedInAgent(app, mailer, 'STUDENT');
    const res = await agent
      .patch('/api/v1/profiles/me/student')
      .send({
        ...COMPLETE_STUDENT(),
        bio: 'Computer engineering, 3rd year.',
        ruleAnswers: { QUIET_AFTER_22: true },
      })
      .expect(200);
    expect(res.body).toMatchObject({
      universityId,
      bio: 'Computer engineering, 3rd year.',
      dates: { moveIn: '2027-02-01', desiredMonths: 9 },
      lifestyle: { sleepSchedule: 3, noiseLevel: 2, tidiness: 4 },
      assistance: { maxWeeklyHours: 4, categories: ['GROCERY_SHOPPING', 'TECH_HELP'] },
      ruleAnswers: { QUIET_AFTER_22: true },
      missingForOnboarding: [],
    });
  });

  it('bumps the matching version only when matching inputs change', async () => {
    const { agent } = await signedInAgent(app, mailer, 'STUDENT');
    const v1 = (await agent.get('/api/v1/profiles/me')).body.version as number;
    const afterBio = await agent
      .patch('/api/v1/profiles/me/student')
      .send({ bio: 'Hello' })
      .expect(200);
    expect(afterBio.body.version).toBe(v1);
    const afterBudget = await agent
      .patch('/api/v1/profiles/me/student')
      .send({ budget: { max: 9000, mandatory: true } })
      .expect(200);
    expect(afterBudget.body.version).toBe(v1 + 1);
  });

  it('enforces the 6-hour cap, Likert range and the no-care-tasks catalog', async () => {
    const { agent } = await signedInAgent(app, mailer, 'STUDENT');
    const res = await agent
      .patch('/api/v1/profiles/me/student')
      .send({
        assistance: { maxWeeklyHours: 8, categories: ['MEDICATION'] },
        lifestyle: { tidiness: 7 },
      })
      .expect(400);
    const paths = (res.body.errors as { path: string }[]).map((e) => e.path).sort();
    expect(paths).toEqual([
      'assistance.categories.0',
      'assistance.maxWeeklyHours',
      'lifestyle.tidiness',
    ]);
  });

  it('rejects unknown fields, empty patches and unknown universities', async () => {
    const { agent } = await signedInAgent(app, mailer, 'STUDENT');
    await agent.patch('/api/v1/profiles/me/student').send({ role: 'ADMIN' }).expect(400);
    await agent.patch('/api/v1/profiles/me/student').send({}).expect(400);
    const res = await agent
      .patch('/api/v1/profiles/me/student')
      .send({ universityId: '00000000-0000-4000-8000-000000000000' })
      .expect(400);
    expect(res.body.errors).toEqual([
      { path: 'universityId', code: 'UNKNOWN_UNIVERSITY', message: 'No university with this id' },
    ]);
  });

  it('cannot use the host endpoint', async () => {
    const { agent } = await signedInAgent(app, mailer, 'STUDENT');
    const res = await agent
      .patch('/api/v1/profiles/me/host')
      .send({ generalArea: 'Kadıköy' })
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN_ROLE');
  });

  it('completes onboarding only when required fields are present', async () => {
    const { agent } = await signedInAgent(app, mailer, 'STUDENT');
    const early = await agent.post('/api/v1/profiles/me/complete-onboarding').expect(422);
    expect(early.body.code).toBe('PROFILE_INCOMPLETE');
    expect(early.body.errors.map((e: { path: string }) => e.path)).toEqual([
      'gender',
      'universityId',
      'budget',
      'dates',
      'lifestyle',
      'assistance',
    ]);

    await agent.patch('/api/v1/profiles/me/student').send(COMPLETE_STUDENT()).expect(200);
    const done = await agent.post('/api/v1/profiles/me/complete-onboarding').expect(200);
    expect(done.body.onboardingCompletedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('changes the account language', async () => {
    const { agent } = await signedInAgent(app, mailer, 'STUDENT');
    await agent.patch('/api/v1/profiles/me/student').send({ locale: 'en' }).expect(200);
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body.user.locale).toBe('en');
  });
});

describe('host profile', () => {
  it('updates and completes onboarding', async () => {
    const { agent } = await signedInAgent(app, mailer, 'HOST');
    await agent.post('/api/v1/profiles/me/complete-onboarding').expect(422);
    const res = await agent
      .patch('/api/v1/profiles/me/host')
      .send({
        generalArea: 'Kadıköy, Istanbul',
        householdDescription: 'A quiet flat with a garden.',
        languages: ['tr', 'en'],
        gender: 'FEMALE',
        housemateGenderPreference: 'FEMALE',
      })
      .expect(200);
    expect(res.body).toMatchObject({
      role: 'HOST',
      generalArea: 'Kadıköy, Istanbul',
      gender: 'FEMALE',
      housemateGenderPreference: 'FEMALE',
      missingForOnboarding: [],
    });
    await agent.post('/api/v1/profiles/me/complete-onboarding').expect(200);
  });

  it('cannot use the student endpoint', async () => {
    const { agent } = await signedInAgent(app, mailer, 'HOST');
    await agent.patch('/api/v1/profiles/me/student').send({ bio: 'x' }).expect(403);
  });
});

describe('universities', () => {
  it('lists universities publicly for the onboarding picker', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/universities').expect(200);
    expect(res.body).toContainEqual({
      id: universityId,
      nameEn: 'Demo University of Istanbul',
      nameTr: 'İstanbul Demo Üniversitesi',
      city: 'Istanbul',
      isDemo: true,
    });
  });
});

describe('gender and housemate preference', () => {
  it('is required for onboarding, bumps the matching version and rejects unknown values', async () => {
    const { agent } = await signedInAgent(app, mailer, 'STUDENT');
    const before = (await agent.get('/api/v1/profiles/me').expect(200)).body;
    expect(before).toMatchObject({ gender: null, housemateGenderPreference: 'ANY' });

    const res = await agent
      .patch('/api/v1/profiles/me/student')
      .send({ gender: 'UNDISCLOSED', housemateGenderPreference: 'FEMALE' })
      .expect(200);
    expect(res.body).toMatchObject({
      gender: 'UNDISCLOSED',
      housemateGenderPreference: 'FEMALE',
      version: before.version + 1,
    });
    expect(res.body.missingForOnboarding).not.toContain('gender');

    const bad = await agent
      .patch('/api/v1/profiles/me/student')
      .send({ gender: 'WOMAN' })
      .expect(400);
    expect(bad.body.errors[0]).toMatchObject({ path: 'gender' });
  });
});

describe('profiles require a session', () => {
  it('returns 401 without one', async () => {
    await request(app.getHttpServer()).get('/api/v1/profiles/me').expect(401);
  });
});
