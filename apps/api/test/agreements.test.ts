import { beforeAll, describe, expect, it } from 'vitest';
import { InMemoryMailer, useDb } from './fixtures/auth.js';
import { publishedListing, readyHost, readyStudent, type Agent } from './fixtures/people.js';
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

const INTRO =
  'Merhaba, ben Deniz. Sessiz ve düzenli biriyim; market alışverişinde seve seve yardım ederim. Teşekkürler!';
const inTwoDays = () => new Date(Date.now() + 2 * 86_400_000).toISOString();

async function apply(student: Agent, listingId: string): Promise<string> {
  const res = await student
    .post(`/api/v1/listings/${listingId}/applications`)
    .send({ moveIn: '2027-02-01', desiredMonths: 9, offeredHours: 3, introMessage: INTRO })
    .expect(201);
  return res.body.id;
}

async function meet(host: Agent, student: Agent, applicationId: string) {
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
async function offered() {
  const host = await readyHost(app, mailer);
  const listingId = await publishedListing(host.agent);
  const student = await readyStudent(app, mailer, universityId);
  const applicationId = await apply(student.agent, listingId);
  await meet(host.agent, student.agent, applicationId);
  const offer = await host.agent.post(`/api/v1/applications/${applicationId}/offer`).expect(200);
  return { host, student, listingId, applicationId, agreementId: offer.body.agreementId as string };
}

async function draftOf(host: Agent, agreementId: string) {
  return (await host.get(`/api/v1/agreements/${agreementId}`).expect(200)).body.draftTerms;
}

describe('agreements', () => {
  it('draft → proposal → acceptance confirms the stay, reserves the room and closes other applications', async () => {
    const { host, student, listingId, applicationId, agreementId } = await offered();
    const other = await readyStudent(app, mailer, universityId);
    const otherApplication = await apply(other.agent, listingId);

    const view = await host.agent.get(`/api/v1/agreements/${agreementId}`).expect(200);
    expect(view.body).toMatchObject({
      status: 'DRAFT',
      role: 'HOST',
      limits: { maxHours: 3 },
      actions: { editDraft: true, withdraw: true, accept: false },
      draftTerms: {
        dates: { moveIn: '2027-02-01', months: 9, trialDays: 28 },
        money: { monthlyRent: 6000, billsIncluded: false, monthlyBills: 800, deposit: 6000 },
        help: { hoursPerWeek: 3, categories: ['GROCERY_SHOPPING'] },
        house: { rules: ['QUIET_AFTER_22'], smoking: 'NONE' },
      },
    });
    // The student can't see the host's unfinished draft.
    expect(
      (await student.agent.get(`/api/v1/agreements/${agreementId}`).expect(200)).body.draftTerms,
    ).toBeNull();

    const terms = {
      ...view.body.draftTerms,
      help: { ...view.body.draftTerms.help, usualTimes: 'Cumartesi 10:00–13:00' },
    };
    await host.agent.put(`/api/v1/agreements/${agreementId}/draft`).send(terms).expect(204);
    const proposed = await host.agent
      .post(`/api/v1/agreements/${agreementId}/versions`)
      .send(terms)
      .expect(201);
    expect(proposed.body.contentHash).toMatch(/^[0-9a-f]{64}$/);

    const seen = await student.agent.get(`/api/v1/agreements/${agreementId}`).expect(200);
    expect(seen.body).toMatchObject({
      status: 'PROPOSED',
      actions: { accept: true, requestChanges: true, decline: true },
      latest: {
        number: 1,
        acceptedByMe: null,
        content: {
          schemaVersion: 2,
          plannedEnd: '2027-11-01',
          agreedAssistanceHours: 3,
          parties: { host: 'Ayşe', student: 'Deniz' },
          home: { district: 'Kadıköy', city: 'İstanbul' },
        },
      },
    });
    expect(seen.body.latest.acceptedByOther).not.toBeNull();

    // Accepting must name the exact text that was read.
    const stale = await student.agent
      .post(`/api/v1/agreements/${agreementId}/accept`)
      .send({ versionId: proposed.body.versionId, contentHash: '0'.repeat(64) })
      .expect(409);
    expect(stale.body.code).toBe('VERSION_CHANGED');
    await host.agent
      .post(`/api/v1/agreements/${agreementId}/accept`)
      .send(proposed.body)
      .expect(409);
    await student.agent
      .post(`/api/v1/agreements/${agreementId}/accept`)
      .send(proposed.body)
      .expect(204);

    const done = await student.agent.get(`/api/v1/agreements/${agreementId}`).expect(200);
    expect(done.body).toMatchObject({
      status: 'ACCEPTED',
      inForce: { number: 1 },
      actions: { proposeChange: true },
    });
    const state = await db.query(
      `SELECT (SELECT status FROM application WHERE id = $1) AS app,
              (SELECT status FROM application WHERE id = $2) AS other,
              (SELECT status FROM listing WHERE id = $3) AS listing,
              (SELECT row_to_json(s) FROM (SELECT status, move_in_date::text, planned_end_date::text FROM stay WHERE agreement_id = $4) s) AS stay,
              (SELECT count(*)::int FROM agreement_acceptance acc JOIN agreement_version v ON v.id = acc.version_id WHERE v.agreement_id = $4) AS acceptances`,
      [applicationId, otherApplication, listingId, agreementId],
    );
    expect(state.rows[0]).toEqual({
      app: 'ACCEPTED',
      other: 'CANCELLED',
      listing: 'RESERVED',
      stay: { status: 'CONFIRMED', move_in_date: '2027-02-01', planned_end_date: '2027-11-01' },
      acceptances: 2,
    });
  });

  it('student can ask for changes (the note goes to messages) or decline', async () => {
    const { host, student, applicationId, agreementId } = await offered();
    const terms = await draftOf(host.agent, agreementId);
    await host.agent.post(`/api/v1/agreements/${agreementId}/versions`).send(terms).expect(201);
    await student.agent
      .post(`/api/v1/agreements/${agreementId}/request-changes`)
      .send({ note: 'Ödeme gününü ayın 10’u yapabilir miyiz?' })
      .expect(204);
    const back = await host.agent.get(`/api/v1/agreements/${agreementId}`).expect(200);
    expect(back.body).toMatchObject({ status: 'DRAFT', actions: { editDraft: true } });
    const messages = await db.query(
      `SELECT m.body FROM message m JOIN conversation c ON c.id = m.conversation_id WHERE c.application_id = $1`,
      [applicationId],
    );
    expect(messages.rows.map((r) => r.body)).toContain('Ödeme gününü ayın 10’u yapabilir miyiz?');

    const v2 = await host.agent
      .post(`/api/v1/agreements/${agreementId}/versions`)
      .send({ ...terms, money: { ...terms.money, paymentDay: 10 } })
      .expect(201);
    expect(
      (await student.agent.get(`/api/v1/agreements/${agreementId}`).expect(200)).body.latest,
    ).toMatchObject({
      id: v2.body.versionId,
      number: 2,
    });
    await student.agent.post(`/api/v1/agreements/${agreementId}/decline`).expect(204);
    const app2 = await student.agent.get(`/api/v1/applications/${applicationId}`).expect(200);
    expect(app2.body).toMatchObject({ status: 'WITHDRAWN', conversationOpen: false });
  });

  it('enforces the listing’s help hours, the deposit cap and who may do what', async () => {
    const { host, student, agreementId } = await offered();
    const terms = await draftOf(host.agent, agreementId);
    const hours = await host.agent
      .post(`/api/v1/agreements/${agreementId}/versions`)
      .send({ ...terms, help: { ...terms.help, hoursPerWeek: 5 } })
      .expect(400);
    expect(hours.body.errors[0]).toMatchObject({
      path: 'help.hoursPerWeek',
      code: 'HOURS_ABOVE_LISTING',
    });
    const deposit = await host.agent
      .put(`/api/v1/agreements/${agreementId}/draft`)
      .send({ ...terms, money: { ...terms.money, deposit: 50000 } })
      .expect(400);
    expect(deposit.body.errors[0].message).toBe('DEPOSIT_TOO_HIGH');
    await student.agent.post(`/api/v1/agreements/${agreementId}/versions`).send(terms).expect(409);
    const outsider = await readyHost(app, mailer);
    await outsider.agent.get(`/api/v1/agreements/${agreementId}`).expect(404);
    await host.agent.post(`/api/v1/agreements/${agreementId}/withdraw`).expect(204);
    expect(
      (await student.agent.get(`/api/v1/agreements/${agreementId}`).expect(200)).body.status,
    ).toBe('WITHDRAWN');
  });

  it('changes after acceptance need the other party; rejecting keeps the version in force', async () => {
    const { host, student, agreementId } = await offered();
    const terms = await draftOf(host.agent, agreementId);
    const v1 = await host.agent
      .post(`/api/v1/agreements/${agreementId}/versions`)
      .send(terms)
      .expect(201);
    await student.agent.post(`/api/v1/agreements/${agreementId}/accept`).send(v1.body).expect(204);

    const same = await student.agent
      .post(`/api/v1/agreements/${agreementId}/versions`)
      .send(terms)
      .expect(409);
    expect(same.body.code).toBe('NO_CHANGES');

    const longer = {
      ...terms,
      dates: { ...terms.dates, months: 12 },
      notes: 'Sınav haftalarında yardım saatleri esner.',
    };
    const v2 = await student.agent
      .post(`/api/v1/agreements/${agreementId}/versions`)
      .send(longer)
      .expect(201);
    const pending = await host.agent.get(`/api/v1/agreements/${agreementId}`).expect(200);
    expect(pending.body).toMatchObject({
      status: 'CHANGE_PROPOSED',
      inForce: { number: 1 },
      latest: { number: 2 },
      changed: ['dates.months', 'notes'],
      actions: { accept: true, rejectChange: true, withdrawChange: false },
    });
    await host.agent.post(`/api/v1/agreements/${agreementId}/accept`).send(v2.body).expect(204);
    const stay = await db.query(
      `SELECT planned_end_date::text AS end FROM stay WHERE agreement_id = $1`,
      [agreementId],
    );
    expect(stay.rows[0].end).toBe('2028-02-01');

    const v3 = { ...longer, money: { ...longer.money, monthlyRent: 7000 } };
    await host.agent.post(`/api/v1/agreements/${agreementId}/versions`).send(v3).expect(201);
    await student.agent.post(`/api/v1/agreements/${agreementId}/reject-change`).expect(204);
    const after = await host.agent.get(`/api/v1/agreements/${agreementId}`).expect(200);
    expect(after.body).toMatchObject({
      status: 'ACCEPTED',
      inForce: { number: 2 },
      latest: { number: 3 },
    });
  });
});
