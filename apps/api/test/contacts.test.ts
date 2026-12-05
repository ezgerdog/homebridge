import request from 'supertest';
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

let seq = 0;
/** Invites a contact and signs them up through the link (verifying the email like a real user). */
async function contactFor(
  host: Agent,
  permissions: string[],
): Promise<{ agent: Agent; id: string; email: string }> {
  const invite = await host
    .post('/api/v1/contacts')
    .send({ contactName: 'Zeynep', relationship: 'GRANDCHILD', permissions })
    .expect(201);
  const email = `contact.${Date.now()}.${(seq += 1)}@example.com`;
  const agent = request.agent(app.getHttpServer());
  const registered = await agent
    .post(`/api/v1/contacts/invitations/${invite.body.token}/register`)
    .send({
      displayName: 'Zeynep Kaya',
      email,
      password: 'Torun-hesabi-2026!',
      locale: 'tr',
      ageConfirmed: true,
    })
    .expect(202);
  expect(registered.body.status).toBe('VERIFY_EMAIL');
  await agent
    .post('/api/v1/auth/verify-email')
    .send({ token: mailer.tokenFor(email, 'VERIFY_EMAIL') })
    .expect(200);
  await agent
    .post('/api/v1/auth/login')
    .send({ email, password: 'Torun-hesabi-2026!' })
    .expect(200);
  return { agent, id: invite.body.id, email };
}

const INTRO =
  'Merhaba, ben Deniz. Sessiz ve düzenli biriyim; market alışverişinde seve seve yardım ederim. Teşekkürler!';

describe('trusted contacts', () => {
  it('invitation link: public preview, single use, contact acts for the host', async () => {
    const host = await readyHost(app, mailer);
    const invite = await host.agent
      .post('/api/v1/contacts')
      .send({ contactName: 'Zeynep', relationship: 'GRANDCHILD', permissions: ['EDIT'] })
      .expect(201);
    expect(invite.body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = await db.query(`SELECT invite_token_hash FROM trusted_contact WHERE id = $1`, [
      invite.body.id,
    ]);
    expect(stored.rows[0].invite_token_hash).not.toBe(invite.body.token);

    const preview = await request(app.getHttpServer())
      .get(`/api/v1/contacts/invitations/${invite.body.token}`)
      .expect(200);
    expect(preview.body).toMatchObject({
      hostName: 'Ayşe',
      contactName: 'Zeynep',
      relationship: 'GRANDCHILD',
      permissions: ['EDIT'],
    });

    const agent = request.agent(app.getHttpServer());
    const email = `contact.single.${Date.now()}@example.com`;
    await agent
      .post(`/api/v1/contacts/invitations/${invite.body.token}/register`)
      .send({
        displayName: 'Zeynep Kaya',
        email,
        password: 'Torun-hesabi-2026!',
        locale: 'tr',
        ageConfirmed: true,
      })
      .expect(202);
    // The link works once.
    await request(app.getHttpServer())
      .get(`/api/v1/contacts/invitations/${invite.body.token}`)
      .expect(410);
    await agent
      .post('/api/v1/auth/verify-email')
      .send({ token: mailer.tokenFor(email, 'VERIFY_EMAIL') })
      .expect(200);
    await agent
      .post('/api/v1/auth/login')
      .send({ email, password: 'Torun-hesabi-2026!' })
      .expect(200);

    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body).toMatchObject({
      user: { role: 'CONTACT', email },
      actingFor: { hostName: 'Ayşe', contactName: 'Zeynep Kaya', permissions: ['EDIT'] },
    });
    const list = await host.agent.get('/api/v1/contacts').expect(200);
    expect(list.body.contacts[0]).toMatchObject({
      name: 'Zeynep Kaya',
      status: 'ACTIVE',
      permissions: ['EDIT'],
    });
  });

  it('a contact with EDIT can prepare and publish a listing; it is the host’s, and the audit log says who did it', async () => {
    const host = await readyHost(app, mailer);
    const contact = await contactFor(host.agent, ['EDIT']);
    const id = await publishedListing(contact.agent);
    const mine = await host.agent.get('/api/v1/listings/mine').expect(200);
    expect(mine.body.map((l: { id: string }) => l.id)).toContain(id);

    const audit = await db.query(
      `SELECT a.action, a.actor_id, a.metadata->>'onBehalfOf' AS on_behalf_of
       FROM audit_log a WHERE a.target_id = $1 AND a.action = 'LISTING_CREATED'`,
      [id],
    );
    const contactUser = await db.query(
      `SELECT contact_user_id FROM trusted_contact WHERE id = $1`,
      [contact.id],
    );
    expect(audit.rows[0]).toEqual({
      action: 'LISTING_CREATED',
      actor_id: contactUser.rows[0].contact_user_id,
      on_behalf_of: host.userId,
    });

    // Signing out is about the contact's own account, not a change for the host.
    await contact.agent.post('/api/v1/auth/logout').expect(204);
    const list = await host.agent.get('/api/v1/contacts').expect(200);
    const actions = list.body.activity.map((a: { action: string }) => a.action);
    expect(actions).toContain('POST /api/v1/listings');
    expect(actions).not.toContain('POST /api/v1/auth/logout');
  });

  it('decisions stay with the host; managing contacts too', async () => {
    const host = await readyHost(app, mailer);
    const contact = await contactFor(host.agent, ['EDIT', 'MESSAGE']);
    const listingId = await publishedListing(host.agent);
    const student = await readyStudent(app, mailer, universityId);
    const applied = await student.agent
      .post(`/api/v1/listings/${listingId}/applications`)
      .send({ moveIn: '2027-02-01', desiredMonths: 9, offeredHours: 3, introMessage: INTRO })
      .expect(201);
    const appId = applied.body.id as string;

    // Viewing is fine; deciding is not.
    await contact.agent.get(`/api/v1/applications/${appId}`).expect(200);
    for (const [method, url] of [
      ['post', `/api/v1/applications/${appId}/reject`],
      ['post', `/api/v1/applications/${appId}/offer`],
      ['post', `/api/v1/listings/${listingId}/archive`],
      ['post', '/api/v1/contacts'],
      ['get', '/api/v1/contacts'],
      ['delete', '/api/v1/profiles/me/photo'],
    ] as const) {
      const res = await contact.agent[method](url).send({});
      expect(res.status, `${method} ${url}`).toBe(403);
      expect(res.body.code).toBe('HOST_ONLY');
    }
    // Suggesting a meeting is help, not a decision.
    await contact.agent
      .post(`/api/v1/applications/${appId}/meetings`)
      .send({ startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), format: 'VIDEO' })
      .expect(201);
  });

  it('permissions are enforced and can be changed or revoked', async () => {
    const host = await readyHost(app, mailer);
    const contact = await contactFor(host.agent, []);
    const listingId = await publishedListing(host.agent);
    await contact.agent.get(`/api/v1/listings/${listingId}`).expect(200);
    const edit = await contact.agent
      .patch(`/api/v1/listings/${listingId}`)
      .send({ title: 'Changed by contact' })
      .expect(403);
    expect(edit.body.code).toBe('CONTACT_PERMISSION');
    await contact.agent.get('/api/v1/conversations').expect(403);

    await host.agent
      .patch(`/api/v1/contacts/${contact.id}`)
      .send({ permissions: ['EDIT'] })
      .expect(204);
    await contact.agent
      .patch(`/api/v1/listings/${listingId}`)
      .send({ title: 'Changed by contact' })
      .expect(200);

    await host.agent.post(`/api/v1/contacts/${contact.id}/revoke`).expect(204);
    const me = await contact.agent.get('/api/v1/auth/me').expect(200);
    expect(me.body.actingFor).toBeUndefined();
    expect((await contact.agent.get(`/api/v1/listings/${listingId}`)).status).toBe(403);
  });

  it('messages from a contact are labelled for the student; reading them does not mark the host’s as read', async () => {
    const host = await readyHost(app, mailer);
    const contact = await contactFor(host.agent, ['MESSAGE']);
    const listingId = await publishedListing(host.agent);
    const student = await readyStudent(app, mailer, universityId);
    const applied = await student.agent
      .post(`/api/v1/listings/${listingId}/applications`)
      .send({ moveIn: '2027-02-01', desiredMonths: 9, offeredHours: 3, introMessage: INTRO })
      .expect(201);
    await host.agent
      .post(`/api/v1/applications/${applied.body.id}/meetings`)
      .send({ startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), format: 'VIDEO' })
      .expect(201);

    const inbox = await contact.agent.get('/api/v1/conversations').expect(200);
    expect(inbox.body[0]).toMatchObject({
      viewerRole: 'CONTACT',
      otherName: 'Deniz',
      hostName: 'Ayşe',
    });
    const conversationId = inbox.body[0].id as string;
    await contact.agent
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .send({ body: 'Merhaba Deniz, ben Zeynep, Ayşe Hanım’ın torunuyum.' })
      .expect(201);
    await student.agent
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .send({ body: 'Memnun oldum!' })
      .expect(201);

    const seen = await student.agent
      .get(`/api/v1/conversations/${conversationId}/messages`)
      .expect(200);
    expect(seen.body[0]).toMatchObject({
      mine: false,
      senderRole: 'CONTACT',
      contactName: 'Zeynep Kaya',
    });

    await contact.agent.get(`/api/v1/conversations/${conversationId}/messages`).expect(200);
    expect((await host.agent.get('/api/v1/me/activity').expect(200)).body.unreadMessages).toBe(2);
  });

  it('limits invitations and keeps them away from other account types', async () => {
    const host = await readyHost(app, mailer);
    for (let i = 0; i < 3; i += 1) {
      await host.agent
        .post('/api/v1/contacts')
        .send({ contactName: `K${i}`, relationship: 'FRIEND', permissions: [] })
        .expect(201);
    }
    const fourth = await host.agent
      .post('/api/v1/contacts')
      .send({ contactName: 'K4', relationship: 'FRIEND', permissions: [] })
      .expect(409);
    expect(fourth.body.code).toBe('TOO_MANY_CONTACTS');

    const other = await readyHost(app, mailer);
    const invite = await other.agent
      .post('/api/v1/contacts')
      .send({ contactName: 'Ali', relationship: 'CHILD', permissions: [] })
      .expect(201);
    const student = await readyStudent(app, mailer, universityId);
    await student.agent
      .post(`/api/v1/contacts/invitations/${invite.body.token}/accept`)
      .expect(403);
    await request(app.getHttpServer()).get('/api/v1/contacts/invitations/not-a-token').expect(400);
  });
});
