import type { NestExpressApplication } from '@nestjs/platform-express';
import type request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { InMemoryMailer, signedInAgent, useDb } from './fixtures/auth.js';
import { bootApp } from './helpers.js';

type Agent = ReturnType<typeof request.agent>;

const mailer = new InMemoryMailer();
const app = await bootApp({ demoAutoApproveListings: true }, { mailer });
const reviewApp = await bootApp({}, { mailer });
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

const FULL_LISTING = {
  description: 'Bright single room ten minutes from the ferry, on a quiet street.',
  rentMonthly: 6000,
  utilitiesIncluded: false,
  utilitiesEstimate: 800,
  otherMonthlyCharges: 0,
  depositAmount: 6000,
  availableFrom: '2027-01-15',
  minMonths: 3,
  maxMonths: 12,
  householdLifestyle: { sleepSchedule: 3, noiseLevel: 2, tidiness: 4 },
  householdSocial: { interactionLevel: 3 },
  assistance: { weeklyHours: 3, categories: ['GROCERY_SHOPPING'] },
  rules: [{ rule: 'QUIET_AFTER_22', mandatory: false }],
  smokingInHousehold: 'NONE',
  petsInHousehold: false,
};

async function readyHost(
  target: NestExpressApplication,
  profile: Record<string, unknown> = {},
): Promise<Agent> {
  const { agent } = await signedInAgent(target, mailer, 'HOST');
  await agent
    .patch('/api/v1/profiles/me/host')
    .send({
      gender: 'FEMALE',
      housemateGenderPreference: 'ANY',
      generalArea: 'Kadıköy',
      householdDescription: 'I live alone with lots of books.',
      ...profile,
    })
    .expect(200);
  await agent.post('/api/v1/profiles/me/complete-onboarding').expect(200);
  return agent;
}

async function readyStudent(profile: Record<string, unknown> = {}): Promise<Agent> {
  const { agent } = await signedInAgent(app, mailer, 'STUDENT');
  await agent
    .patch('/api/v1/profiles/me/student')
    .send({
      universityId,
      budget: { max: 8000, mandatory: false },
      dates: { moveIn: '2027-02-01', desiredMonths: 9 },
      lifestyle: { sleepSchedule: 3, noiseLevel: 2, tidiness: 4 },
      social: { interactionLevel: 3 },
      assistance: { maxWeeklyHours: 4, categories: ['GROCERY_SHOPPING', 'TECH_HELP'] },
      ruleAnswers: { QUIET_AFTER_22: true },
      gender: 'FEMALE',
      housemateGenderPreference: 'ANY',
      ...profile,
    })
    .expect(200);
  await agent.post('/api/v1/profiles/me/complete-onboarding').expect(200);
  return agent;
}

async function publishedListing(host: Agent, extra: Record<string, unknown> = {}): Promise<string> {
  const created = await host
    .post('/api/v1/listings')
    .send({ title: 'Quiet room near the ferry', district: 'Kadıköy', ...FULL_LISTING, ...extra })
    .expect(201);
  const submitted = await host.post(`/api/v1/listings/${created.body.id}/submit`).expect(200);
  expect(submitted.body.status).toBe('PUBLISHED');
  return created.body.id as string;
}

describe('listings: host side', () => {
  it('saves a draft step by step and lists what is missing before it can be submitted', async () => {
    const { agent } = await signedInAgent(reviewApp, mailer, 'HOST');
    const draft = await agent
      .post('/api/v1/listings')
      .send({ title: 'Room in Üsküdar', district: 'Üsküdar' })
      .expect(201);
    expect(draft.body).toMatchObject({
      status: 'DRAFT',
      city: 'İstanbul',
      district: 'Üsküdar',
      rentMonthly: null,
      totalMonthlyCost: null,
      missing: ['rentMonthly', 'availableFrom', 'description', 'householdLifestyle'],
    });
    expect(draft.body).not.toHaveProperty('host');

    const patched = await agent
      .patch(`/api/v1/listings/${draft.body.id}`)
      .send({ rentMonthly: 5000, utilitiesEstimate: 700, formStep: 2 })
      .expect(200);
    expect(patched.body).toMatchObject({ totalMonthlyCost: 5700, formStep: 2, version: 2 });

    // The host profile must be complete first, then the listing itself.
    expect(
      (await agent.post(`/api/v1/listings/${draft.body.id}/submit`).expect(422)).body.code,
    ).toBe('PROFILE_INCOMPLETE');
  });

  it('without the demo flag, a submitted listing waits for review and stays out of search', async () => {
    const host = await readyHost(reviewApp);
    const created = await host
      .post('/api/v1/listings')
      .send({ title: 'Room waiting for review', district: 'Beşiktaş', rentMonthly: 4000 })
      .expect(201);
    const incomplete = await host.post(`/api/v1/listings/${created.body.id}/submit`).expect(422);
    expect(incomplete.body.code).toBe('LISTING_INCOMPLETE');
    expect(incomplete.body.errors.map((e: { path: string }) => e.path)).toEqual([
      'availableFrom',
      'description',
      'householdLifestyle',
    ]);

    await host.patch(`/api/v1/listings/${created.body.id}`).send(FULL_LISTING).expect(200);
    const submitted = await host.post(`/api/v1/listings/${created.body.id}/submit`).expect(200);
    expect(submitted.body.status).toBe('PENDING_REVIEW');

    const transitions = await db.query(
      `SELECT from_status, to_status FROM status_transition WHERE entity_id = $1 ORDER BY id`,
      [created.body.id],
    );
    expect(transitions.rows).toEqual([{ from_status: 'DRAFT', to_status: 'PENDING_REVIEW' }]);
  });

  it('rejects unsafe or inconsistent values', async () => {
    const host = await readyHost(app);
    const deposit = await host
      .post('/api/v1/listings')
      .send({
        title: 'Too much deposit',
        district: 'Fatih',
        rentMonthly: 5000,
        depositAmount: 20000,
      })
      .expect(400);
    expect(deposit.body.errors[0]).toMatchObject({
      path: 'depositAmount',
      message: 'DEPOSIT_TOO_HIGH',
    });

    const hours = await host
      .post('/api/v1/listings')
      .send({
        title: 'Help without a task',
        district: 'Fatih',
        assistance: { weeklyHours: 2, categories: [] },
      })
      .expect(400);
    expect(hours.body.errors[0]).toMatchObject({
      path: 'assistance.categories',
      message: 'CATEGORY_REQUIRED',
    });

    await host
      .post('/api/v1/listings')
      .send({
        title: 'Care work',
        district: 'Fatih',
        assistance: { weeklyHours: 10, categories: ['ERRANDS'] },
      })
      .expect(400);

    // Deposit is also checked against the stored rent when only one value changes.
    const id = await publishedListing(host);
    const merged = await host
      .patch(`/api/v1/listings/${id}`)
      .send({ depositAmount: 30000 })
      .expect(400);
    expect(merged.body.errors[0].code).toBe('DEPOSIT_TOO_HIGH');
  });

  it('only the owner can change a listing; students cannot create one', async () => {
    const owner = await readyHost(app);
    const other = await readyHost(app);
    const id = await publishedListing(owner);
    await other.patch(`/api/v1/listings/${id}`).send({ title: 'Hijacked title' }).expect(404);
    await other.post(`/api/v1/listings/${id}/pause`).expect(404);
    const student = await readyStudent();
    await student
      .post('/api/v1/listings')
      .send({ title: 'Nope nope', district: 'Fatih' })
      .expect(403);
  });
});

describe('listings: search and matching', () => {
  it('shows a published listing with its match band, reasons and distance, never the host gender', async () => {
    const host = await readyHost(app);
    const id = await publishedListing(host, { district: 'Kadıköy' });
    const student = await readyStudent();

    const search = await student
      .get('/api/v1/listings/search?district=Kad%C4%B1k%C3%B6y')
      .expect(200);
    expect(search.body.profileComplete).toBe(true);
    const card = search.body.results.find((r: { id: string }) => r.id === id);
    expect(card).toMatchObject({
      district: 'Kadıköy',
      totalMonthlyCost: 6800,
      hostFirstName: 'Ayşe',
      match: { eligible: true },
    });
    expect(['STRONG', 'GOOD', 'MODERATE', 'LIMITED']).toContain(card.match.band);
    expect(card.match.reasons.length).toBeGreaterThan(0);
    expect(card.distanceKm).toBeGreaterThan(0);
    expect(card.distanceKm).toBeLessThan(5);

    const detail = await student.get(`/api/v1/listings/${id}`).expect(200);
    expect(detail.body.host).toEqual({
      firstName: 'Ayşe',
      languages: [],
      bio: null,
      householdDescription: 'I live alone with lots of books.',
    });
    expect(JSON.stringify(detail.body)).not.toMatch(/FEMALE|gender/i);
    expect(detail.body).not.toHaveProperty('hostId');
  });

  it('hides listings that conflict with a must-have and says why, in counts only', async () => {
    const host = await readyHost(app);
    const smoky = await publishedListing(host, { district: 'Tuzla', smokingInHousehold: 'INSIDE' });
    const student = await readyStudent({ smokingPreference: 'NEVER' });
    const res = await student.get('/api/v1/listings/search?district=Tuzla').expect(200);
    expect(res.body.results.map((r: { id: string }) => r.id)).not.toContain(smoky);
    expect(res.body.hidden.reasons.SMOKING_CONFLICT).toBeGreaterThanOrEqual(1);
  });

  it('applies housemate gender preferences in both directions without revealing them', async () => {
    const host = await readyHost(app, { housemateGenderPreference: 'FEMALE' });
    const id = await publishedListing(host, { district: 'Adalar' });
    const male = await readyStudent({ gender: 'MALE' });
    const res = await male.get('/api/v1/listings/search?district=Adalar').expect(200);
    expect(res.body.results.map((r: { id: string }) => r.id)).not.toContain(id);
    expect(res.body.hidden.reasons.HOUSEMATE_PREFERENCE).toBeGreaterThanOrEqual(1);
    await male.get(`/api/v1/listings/${id}`).expect(404);

    const female = await readyStudent({ gender: 'FEMALE' });
    const ok = await female.get('/api/v1/listings/search?district=Adalar').expect(200);
    expect(ok.body.results.map((r: { id: string }) => r.id)).toContain(id);
  });

  it('filters by price and help hours, sorts by price, and drops paused listings', async () => {
    const host = await readyHost(app);
    const cheap = await publishedListing(host, {
      district: 'Silivri',
      rentMonthly: 3000,
      depositAmount: 3000,
    });
    const pricey = await publishedListing(host, {
      district: 'Silivri',
      rentMonthly: 7000,
      depositAmount: 7000,
    });
    const student = await readyStudent({ budget: { max: 20000, mandatory: false } });

    const byPrice = await student
      .get('/api/v1/listings/search?district=Silivri&sort=price')
      .expect(200);
    expect(byPrice.body.results.map((r: { id: string }) => r.id)).toEqual([cheap, pricey]);

    const capped = await student
      .get('/api/v1/listings/search?district=Silivri&maxPrice=5000')
      .expect(200);
    expect(capped.body.results.map((r: { id: string }) => r.id)).toEqual([cheap]);

    const noHelp = await student
      .get('/api/v1/listings/search?district=Silivri&maxHours=2')
      .expect(200);
    expect(noHelp.body.results).toEqual([]);

    await host.post(`/api/v1/listings/${pricey}/pause`).expect(200);
    const afterPause = await student.get('/api/v1/listings/search?district=Silivri').expect(200);
    expect(afterPause.body.results.map((r: { id: string }) => r.id)).toEqual([cheap]);
    await student.get(`/api/v1/listings/${pricey}`).expect(404);
    await host.post(`/api/v1/listings/${pricey}/resume`).expect(200);
  });

  it('editing a published listing sends it back through review (approved at once in the demo)', async () => {
    const host = await readyHost(app);
    const id = await publishedListing(host);
    const edited = await host
      .patch(`/api/v1/listings/${id}`)
      .send({ rentMonthly: 6500 })
      .expect(200);
    expect(edited.body).toMatchObject({ status: 'PUBLISHED', totalMonthlyCost: 7300 });
    const transitions = await db.query(
      `SELECT to_status, reason FROM status_transition WHERE entity_id = $1 ORDER BY id`,
      [id],
    );
    expect(transitions.rows.map((r) => r.to_status)).toEqual([
      'PENDING_REVIEW',
      'PUBLISHED',
      'PENDING_REVIEW',
      'PUBLISHED',
    ]);
    expect(transitions.rows[3].reason).toBe('DEMO_AUTO_APPROVED');
  });

  it('rejects bad filters and keeps search to students', async () => {
    const student = await readyStudent();
    const bad = await student.get('/api/v1/listings/search?district=Narnia').expect(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
    const host = await readyHost(app);
    await host.get('/api/v1/listings/search').expect(403);
    await host.get('/api/v1/listings/not-a-uuid').expect(404);
  });
});
