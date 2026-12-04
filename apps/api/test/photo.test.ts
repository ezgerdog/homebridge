import sharp from 'sharp';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { InMemoryMailer, signedInAgent } from './fixtures/auth.js';
import { bootApp } from './helpers.js';

const mailer = new InMemoryMailer();
const app = await bootApp({}, { mailer });

/** A landscape PNG carrying EXIF metadata, to prove re-encoding strips it. */
async function samplePng(): Promise<Buffer> {
  return sharp({ create: { width: 900, height: 600, channels: 3, background: '#f4a94e' } })
    .withExif({ IFD0: { Artist: 'should-not-survive', Copyright: 'secret' } })
    .png()
    .toBuffer();
}

describe('profile photo', () => {
  it('re-encodes uploads to a 320×320 JPEG without metadata and exposes a versioned URL', async () => {
    const { agent } = await signedInAgent(app, mailer, 'STUDENT');
    await agent
      .put('/api/v1/profiles/me/photo')
      .set('Content-Type', 'image/png')
      .send(await samplePng())
      .expect(204);

    const profile = await agent.get('/api/v1/profiles/me').expect(200);
    expect(profile.body.photoUrl).toMatch(/^\/api\/v1\/profiles\/me\/photo\?v=[0-9a-f]{12}$/);

    const res = await agent.get('/api/v1/profiles/me/photo').buffer(true).expect(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['cache-control']).toBe('private, max-age=300');
    const meta = await sharp(res.body as Buffer).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 320, height: 320 });
    expect(meta.exif).toBeUndefined();
  });

  it('rejects other content types, files that are not images, and oversized uploads', async () => {
    const { agent } = await signedInAgent(app, mailer, 'HOST');
    const wrongType = await agent
      .put('/api/v1/profiles/me/photo')
      .set('Content-Type', 'text/plain')
      .send('hello')
      .expect(415);
    expect(wrongType.body.code).toBe('UNSUPPORTED_MEDIA_TYPE');

    const fake = await agent
      .put('/api/v1/profiles/me/photo')
      .set('Content-Type', 'image/jpeg')
      .send(Buffer.from('<?php echo "not an image"; ?>'))
      .expect(400);
    expect(fake.body.code).toBe('UNSUPPORTED_IMAGE');

    const huge = await agent
      .put('/api/v1/profiles/me/photo')
      .set('Content-Type', 'image/jpeg')
      .send(Buffer.alloc(7 * 1024 * 1024, 1))
      .expect(413);
    expect(huge.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('can be removed, and requires a session', async () => {
    const { agent } = await signedInAgent(app, mailer, 'HOST');
    await agent
      .put('/api/v1/profiles/me/photo')
      .set('Content-Type', 'image/png')
      .send(await samplePng())
      .expect(204);
    await agent.delete('/api/v1/profiles/me/photo').expect(204);
    await agent.get('/api/v1/profiles/me/photo').expect(404);
    expect((await agent.get('/api/v1/profiles/me').expect(200)).body.photoUrl).toBeNull();
    await request(app.getHttpServer()).get('/api/v1/profiles/me/photo').expect(401);
  });
});
