import { beforeAll, describe, expect, it } from 'vitest';
import { InMemoryMailer, signedInAgent, useDb } from './fixtures/auth.js';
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
  'Merhaba, ben Elif. Boğaziçi’nde psikoloji okuyorum, sessiz ve düzenli biriyim. Market alışverişinde seve seve yardım ederim.';
const application = {
  moveIn: '2027-02-01',
  desiredMonths: 9,
  offeredHours: 3,
  introMessage: INTRO,
};
const inTwoDays = () => new Date(Date.now() + 2 * 86_400_000).toISOString();

async function setup() {
  const host = await readyHost(app, mailer);
  const listingId = await publishedListing(host.agent);
  const student = await readyStudent(app, mailer, universityId);
  const applied = await student.agent
    .post(`/api/v1/listings/${listingId}/applications`)
    .send(application)
    .expect(201);
  return { host, student, listingId, applicationId: applied.body.id as string };
}

async function meetAndComplete(host: Agent, student: Agent, applicationId: string) {
  const proposed = await host
    .post(`/api/v1/applications/${applicationId}/meetings`)
    .send({ startsAt: inTwoDays(), format: 'IN_PERSON', locationText: 'Moda Çay Bahçesi' })
    .expect(201);
  const meetingId = proposed.body.meetingId as string;
  await student.post(`/api/v1/meetings/${meetingId}/confirm`).expect(204);
  // Time passes: move the meeting into the past.
  await db.query(`UPDATE meeting SET starts_at = now() - interval '1 hour' WHERE id = $1`, [
    meetingId,
  ]);
  await host.post(`/api/v1/meetings/${meetingId}/held`).send({ held: true }).expect(204);
  await student.post(`/api/v1/meetings/${meetingId}/held`).send({ held: true }).expect(204);
  return meetingId;
}

describe('applications: the happy path', () => {
  it('apply → host reviews → meeting → messages → completed meeting → offer', async () => {
    const { host, student, applicationId } = await setup();

    // The host sees it in their list; opening it marks it as under review.
    const hostList = await host.agent.get('/api/v1/applications').expect(200);
    expect(hostList.body[0]).toMatchObject({
      id: applicationId,
      status: 'SUBMITTED',
      otherName: 'Deniz',
    });
    const opened = await host.agent.get(`/api/v1/applications/${applicationId}`).expect(200);
    expect(opened.body).toMatchObject({
      status: 'UNDER_REVIEW',
      role: 'HOST',
      introMessage: INTRO,
      student: { firstName: 'Deniz', university: { nameTr: 'İstanbul Demo Üniversitesi' } },
      match: { eligible: true },
      actions: { inviteToMeet: true, reject: true, offer: false },
    });
    expect(JSON.stringify(opened.body)).not.toMatch(/gender|FEMALE|email/i);

    // No conversation until the host invites the student to meet.
    expect(opened.body.conversationId).toBeNull();
    const meetingId = await meetAndComplete(host.agent, student.agent, applicationId);

    const studentView = await student.agent
      .get(`/api/v1/applications/${applicationId}`)
      .expect(200);
    expect(studentView.body).toMatchObject({
      status: 'INTERVIEW_REQUESTED',
      role: 'STUDENT',
      host: { firstName: 'Ayşe' },
      student: null,
      conversationOpen: true,
    });
    expect(studentView.body.pastMeetings[0]).toMatchObject({ id: meetingId, status: 'COMPLETED' });
    const conversationId = studentView.body.conversationId as string;

    // Messages, with a safety notice on a request for money.
    await host.agent
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .send({ body: 'Odayı ayırmak için kapora gönderebilir misin?' })
      .expect(201);
    const activity = await student.agent.get('/api/v1/me/activity').expect(200);
    expect(activity.body.unreadMessages).toBe(1);
    const thread = await student.agent
      .get(`/api/v1/conversations/${conversationId}/messages`)
      .expect(200);
    expect(thread.body[0]).toMatchObject({ mine: false, safetyFlags: ['PAYMENT_REQUEST'] });
    expect((await student.agent.get('/api/v1/me/activity').expect(200)).body.unreadMessages).toBe(
      0,
    );

    const report = await student.agent
      .post(`/api/v1/conversations/${conversationId}/reports`)
      .send({
        category: 'PAYMENT_ISSUE',
        description: 'Asked for a deposit before we signed anything.',
        messageId: thread.body[0].id,
      })
      .expect(201);
    const stored = await db.query(`SELECT subject_type, severity FROM report WHERE id = $1`, [
      report.body.id,
    ]);
    expect(stored.rows[0]).toEqual({ subject_type: 'MESSAGE', severity: 'HIGH' });

    await host.agent.post(`/api/v1/applications/${applicationId}/offer`).expect(200);
    const offered = await student.agent.get(`/api/v1/applications/${applicationId}`).expect(200);
    expect(offered.body.status).toBe('CONDITIONALLY_ACCEPTED');

    const history = await db.query(
      `SELECT to_status FROM status_transition WHERE entity_type = 'APPLICATION' AND entity_id = $1 ORDER BY id`,
      [applicationId],
    );
    expect(history.rows.map((r) => r.to_status)).toEqual([
      'SUBMITTED',
      'UNDER_REVIEW',
      'INTERVIEW_REQUESTED',
      'CONDITIONALLY_ACCEPTED',
    ]);
  });
});

describe('applications: guards', () => {
  it('rejects duplicates, short introductions, incomplete profiles and conflicting listings', async () => {
    const { student, listingId } = await setup();
    const dup = await student.agent
      .post(`/api/v1/listings/${listingId}/applications`)
      .send(application)
      .expect(409);
    expect(dup.body.code).toBe('ALREADY_APPLIED');
    await student.agent
      .post(`/api/v1/listings/${listingId}/applications`)
      .send({ ...application, introMessage: 'Merhaba' })
      .expect(400);

    const { agent: fresh } = await signedInAgent(app, mailer, 'STUDENT');
    const incomplete = await fresh
      .post(`/api/v1/listings/${listingId}/applications`)
      .send(application)
      .expect(422);
    expect(incomplete.body.code).toBe('PROFILE_INCOMPLETE');

    const host = await readyHost(app, mailer);
    const smoky = await publishedListing(host.agent, { smokingInHousehold: 'INSIDE' });
    const nonSmoker = await readyStudent(app, mailer, universityId, { smokingPreference: 'NEVER' });
    const conflict = await nonSmoker.agent
      .post(`/api/v1/listings/${smoky}/applications`)
      .send(application)
      .expect(422);
    expect(conflict.body).toMatchObject({
      code: 'NOT_ELIGIBLE',
      errors: [{ code: 'SMOKING_CONFLICT' }],
    });
  });

  it('limits a student to five active applications', async () => {
    const host = await readyHost(app, mailer);
    const student = await readyStudent(app, mailer, universityId);
    const ids: string[] = [];
    for (let i = 0; i < 6; i += 1) ids.push(await publishedListing(host.agent));
    for (const id of ids.slice(0, 5)) {
      await student.agent.post(`/api/v1/listings/${id}/applications`).send(application).expect(201);
    }
    const sixth = await student.agent
      .post(`/api/v1/listings/${ids[5]}/applications`)
      .send(application)
      .expect(409);
    expect(sixth.body.code).toBe('TOO_MANY_APPLICATIONS');
  });

  it('keeps applications, photos and conversations between the two people', async () => {
    const { host, student, applicationId } = await setup();
    const outsider = await readyStudent(app, mailer, universityId);
    const otherHost = await readyHost(app, mailer);
    await outsider.agent.get(`/api/v1/applications/${applicationId}`).expect(404);
    await otherHost.agent.get(`/api/v1/applications/${applicationId}`).expect(404);
    // Before being invited to meet, the student cannot fetch the host's photo.
    await student.agent.get(`/api/v1/applications/${applicationId}/photo`).expect(404);

    const proposed = await host.agent
      .post(`/api/v1/applications/${applicationId}/meetings`)
      .send({ startsAt: inTwoDays(), format: 'VIDEO' })
      .expect(201);
    const view = await student.agent.get(`/api/v1/applications/${applicationId}`).expect(200);
    const conversationId = view.body.conversationId as string;
    await outsider.agent.get(`/api/v1/conversations/${conversationId}/messages`).expect(404);
    await outsider.agent
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .send({ body: 'hi' })
      .expect(404);
    // Only the other party answers a proposal.
    await host.agent.post(`/api/v1/meetings/${proposed.body.meetingId}/confirm`).expect(409);
    await outsider.agent.post(`/api/v1/meetings/${proposed.body.meetingId}/confirm`).expect(404);
  });

  it('only the host starts the first meeting; meetings must be in the future', async () => {
    const { host, student, applicationId } = await setup();
    const first = await student.agent
      .post(`/api/v1/applications/${applicationId}/meetings`)
      .send({ startsAt: inTwoDays(), format: 'PHONE' })
      .expect(409);
    expect(first.body.code).toBe('INVALID_TRANSITION');
    const past = await host.agent
      .post(`/api/v1/applications/${applicationId}/meetings`)
      .send({ startsAt: new Date(Date.now() - 3_600_000).toISOString(), format: 'PHONE' })
      .expect(400);
    expect(past.body.errors[0].code).toBe('MEETING_TIME_RANGE');
    const noPlace = await host.agent
      .post(`/api/v1/applications/${applicationId}/meetings`)
      .send({ startsAt: inTwoDays(), format: 'IN_PERSON' })
      .expect(400);
    expect(noPlace.body.errors[0].message).toBe('LOCATION_REQUIRED');
    // The host can't offer before meeting.
    expect(
      (await host.agent.post(`/api/v1/applications/${applicationId}/offer`).expect(409)).body.code,
    ).toBe('INVALID_TRANSITION');
  });

  it('a new time replaces the active meeting; held cannot be marked before it starts', async () => {
    const { host, student, applicationId } = await setup();
    const first = await host.agent
      .post(`/api/v1/applications/${applicationId}/meetings`)
      .send({ startsAt: inTwoDays(), format: 'VIDEO' })
      .expect(201);
    const second = await student.agent
      .post(`/api/v1/applications/${applicationId}/meetings`)
      .send({ startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(), format: 'PHONE' })
      .expect(201);
    const rows = await db.query(
      `SELECT id, status, superseded_by FROM meeting WHERE application_id = $1`,
      [applicationId],
    );
    const byId = Object.fromEntries(rows.rows.map((r) => [r.id, r]));
    expect(byId[first.body.meetingId]).toMatchObject({
      status: 'SUPERSEDED',
      superseded_by: second.body.meetingId,
    });
    await host.agent.post(`/api/v1/meetings/${second.body.meetingId}/confirm`).expect(204);
    const early = await host.agent
      .post(`/api/v1/meetings/${second.body.meetingId}/held`)
      .send({ held: true })
      .expect(409);
    expect(early.body.code).toBe('MEETING_NOT_STARTED');
  });

  it('declining or withdrawing ends the meeting and makes the conversation read-only', async () => {
    const { host, student, applicationId } = await setup();
    await host.agent
      .post(`/api/v1/applications/${applicationId}/meetings`)
      .send({ startsAt: inTwoDays(), format: 'VIDEO' })
      .expect(201);
    const view = await student.agent.get(`/api/v1/applications/${applicationId}`).expect(200);
    await student.agent.post(`/api/v1/applications/${applicationId}/withdraw`).expect(204);
    const closed = await host.agent
      .post(`/api/v1/conversations/${view.body.conversationId}/messages`)
      .send({ body: 'Hâlâ orada mısın?' })
      .expect(409);
    expect(closed.body.code).toBe('CONVERSATION_CLOSED');
    const meeting = await db.query(`SELECT status FROM meeting WHERE application_id = $1`, [
      applicationId,
    ]);
    expect(meeting.rows[0].status).toBe('CANCELLED');
    await host.agent.post(`/api/v1/applications/${applicationId}/reject`).send({}).expect(409);

    const second = await setup();
    await second.host.agent
      .post(`/api/v1/applications/${second.applicationId}/reject`)
      .send({ note: 'Odayı başka biriyle paylaşacağım.' })
      .expect(204);
    const seen = await second.student.agent
      .get(`/api/v1/applications/${second.applicationId}`)
      .expect(200);
    expect(seen.body).toMatchObject({ status: 'REJECTED', actions: { withdraw: false } });
  });

  it('allows only one conditional offer per listing at a time', async () => {
    const { host, student, listingId, applicationId } = await setup();
    const other = await readyStudent(app, mailer, universityId);
    const second = await other.agent
      .post(`/api/v1/listings/${listingId}/applications`)
      .send(application)
      .expect(201);
    await meetAndComplete(host.agent, student.agent, applicationId);
    await meetAndComplete(host.agent, other.agent, second.body.id);
    await host.agent.post(`/api/v1/applications/${applicationId}/offer`).expect(200);
    const again = await host.agent.post(`/api/v1/applications/${second.body.id}/offer`).expect(409);
    expect(again.body.code).toBe('ANOTHER_OFFER_PENDING');
  });

  it('removing the listing cancels open applications and closes their conversations', async () => {
    const { host, student, listingId, applicationId } = await setup();
    await host.agent
      .post(`/api/v1/applications/${applicationId}/meetings`)
      .send({ startsAt: inTwoDays(), format: 'VIDEO' })
      .expect(201);
    await host.agent.post(`/api/v1/listings/${listingId}/archive`).expect(200);
    const view = await student.agent.get(`/api/v1/applications/${applicationId}`).expect(200);
    expect(view.body).toMatchObject({
      status: 'CANCELLED',
      conversationOpen: false,
      meeting: null,
    });
    const meeting = await db.query(`SELECT status FROM meeting WHERE application_id = $1`, [
      applicationId,
    ]);
    expect(meeting.rows[0].status).toBe('CANCELLED');
  });
});
