import type { NestExpressApplication } from '@nestjs/platform-express';
import type request from 'supertest';
import { expect } from 'vitest';
import { type InMemoryMailer, signedInAgent } from './auth.js';

export type Agent = ReturnType<typeof request.agent>;

export const FULL_LISTING = {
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

/** A signed-in host with a completed profile. */
export async function readyHost(
  app: NestExpressApplication,
  mailer: InMemoryMailer,
  profile: Record<string, unknown> = {},
): Promise<{ agent: Agent; userId: string }> {
  const { agent } = await signedInAgent(app, mailer, 'HOST');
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
  const me = await agent.get('/api/v1/auth/me').expect(200);
  return { agent, userId: me.body.user.id };
}

/** A signed-in student with a completed profile that fits FULL_LISTING. */
export async function readyStudent(
  app: NestExpressApplication,
  mailer: InMemoryMailer,
  universityId: string,
  profile: Record<string, unknown> = {},
): Promise<{ agent: Agent; userId: string }> {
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
  const me = await agent.get('/api/v1/auth/me').expect(200);
  return { agent, userId: me.body.user.id };
}

export async function publishedListing(
  host: Agent,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const created = await host
    .post('/api/v1/listings')
    .send({ title: 'Quiet room near the ferry', district: 'Kadıköy', ...FULL_LISTING, ...extra })
    .expect(201);
  const submitted = await host.post(`/api/v1/listings/${created.body.id}/submit`).expect(200);
  expect(submitted.body.status).toBe('PUBLISHED');
  return created.body.id as string;
}
