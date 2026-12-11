import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import type { InMemoryMailer } from './auth.js';
import { publishedListing, readyHost, readyStudent, type Agent } from './people.js';

export const INTRO =
  'Merhaba, ben Deniz. Sessiz ve düzenli biriyim; market alışverişinde seve seve yardım ederim. Teşekkürler!';
const inTwoDays = () => new Date(Date.now() + 2 * 86_400_000).toISOString();

export async function apply(student: Agent, listingId: string): Promise<string> {
  const res = await student
    .post(`/api/v1/listings/${listingId}/applications`)
    .send({ moveIn: '2027-02-01', desiredMonths: 9, offeredHours: 3, introMessage: INTRO })
    .expect(201);
  return res.body.id;
}

/** Host suggests a meeting, the student confirms, and both say it took place. */
export async function meet(db: pg.Pool, host: Agent, student: Agent, applicationId: string) {
  const proposed = await host
    .post(`/api/v1/applications/${applicationId}/meetings`)
    .send({ startsAt: inTwoDays(), format: 'VIDEO' })
    .expect(201);
  await student.post(`/api/v1/meetings/${proposed.body.meetingId}/confirm`).expect(204);
  await db.query(`UPDATE meeting SET starts_at = now() - interval '1 hour' WHERE id = $1`, [
    proposed.body.meetingId,
  ]);
  await host
    .post(`/api/v1/meetings/${proposed.body.meetingId}/held`)
    .send({ held: true })
    .expect(204);
  await student
    .post(`/api/v1/meetings/${proposed.body.meetingId}/held`)
    .send({ held: true })
    .expect(204);
}

/** Host + student who met; the host has offered the room, so a draft agreement exists. */
export async function offered(
  app: NestExpressApplication,
  mailer: InMemoryMailer,
  db: pg.Pool,
  universityId: string,
) {
  const host = await readyHost(app, mailer);
  const listingId = await publishedListing(host.agent);
  const student = await readyStudent(app, mailer, universityId);
  const applicationId = await apply(student.agent, listingId);
  await meet(db, host.agent, student.agent, applicationId);
  const offer = await host.agent.post(`/api/v1/applications/${applicationId}/offer`).expect(200);
  return { host, student, listingId, applicationId, agreementId: offer.body.agreementId as string };
}

/** A confirmed stay: the host proposes the prefilled agreement and the student accepts it. */
export async function confirmedStay(
  app: NestExpressApplication,
  mailer: InMemoryMailer,
  db: pg.Pool,
  universityId: string,
) {
  const o = await offered(app, mailer, db, universityId);
  const view = await o.host.agent.get(`/api/v1/agreements/${o.agreementId}`).expect(200);
  const proposed = await o.host.agent
    .post(`/api/v1/agreements/${o.agreementId}/versions`)
    .send(view.body.draftTerms)
    .expect(201);
  await o.student.agent
    .post(`/api/v1/agreements/${o.agreementId}/accept`)
    .send(proposed.body)
    .expect(204);
  const { rows } = await db.query<{ id: string }>(`SELECT id FROM stay WHERE agreement_id = $1`, [
    o.agreementId,
  ]);
  return { ...o, stayId: rows[0]?.id as string };
}
