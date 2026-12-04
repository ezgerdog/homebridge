import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { TestModule } from './fixtures/test.module.js';
import { bootApp, UUID } from './helpers.js';

const PROBLEM = /^application\/problem\+json/;

describe('RFC 9457 problem responses', async () => {
  const app = await bootApp({}, { extraImports: [TestModule] });
  const http = () => request(app.getHttpServer());

  it('unknown routes return 404 NOT_FOUND with instance and request id', async () => {
    const res = await http().get('/api/v1/nope').expect(404);
    expect(res.headers['content-type']).toMatch(PROBLEM);
    expect(res.body).toEqual({
      type: 'urn:homebridge:problem:not-found',
      title: 'Not found',
      status: 404,
      code: 'NOT_FOUND',
      instance: '/api/v1/nope',
      requestId: res.headers['x-request-id'],
    });
    expect(res.body.requestId).toMatch(UUID);
  });

  it('validation errors list every invalid field with a stable code', async () => {
    const res = await http()
      .post('/api/v1/test/echo')
      .send({ displayName: '  ', budget: { max: -5, mandatory: 'yes' }, assistanceHours: 9 })
      .expect(400);
    expect(res.headers['content-type']).toMatch(PROBLEM);
    expect(res.body).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    const paths = (res.body.errors as { path: string }[]).map((e) => e.path).sort();
    expect(paths).toEqual(['assistanceHours', 'budget.mandatory', 'budget.max', 'displayName']);
  });

  it('valid bodies are parsed (and trimmed) by the schema', async () => {
    const res = await http()
      .post('/api/v1/test/echo')
      .send({
        displayName: '  Deniz ',
        budget: { max: 8000, mandatory: false },
        assistanceHours: 4,
        extra: 'dropped',
      })
      .expect(201);
    expect(res.body).toEqual({
      displayName: 'Deniz',
      budget: { max: 8000, mandatory: false },
      assistanceHours: 4,
    });
  });

  it('malformed JSON returns 400 MALFORMED_JSON', async () => {
    const res = await http()
      .post('/api/v1/test/echo')
      .set('Content-Type', 'application/json')
      .send('{"displayName":')
      .expect(400);
    expect(res.headers['content-type']).toMatch(PROBLEM);
    expect(res.body).toMatchObject({ status: 400, code: 'MALFORMED_JSON' });
  });

  it('bodies over 100 kB return 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await http()
      .post('/api/v1/test/echo')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ displayName: 'x'.repeat(110_000) }))
      .expect(413);
    expect(res.body).toMatchObject({ status: 413, code: 'PAYLOAD_TOO_LARGE' });
  });

  it('domain errors keep their own code', async () => {
    const res = await http().get('/api/v1/test/conflict').expect(409);
    expect(res.body).toMatchObject({
      type: 'urn:homebridge:problem:listing-already-reserved',
      status: 409,
      code: 'LISTING_ALREADY_RESERVED',
      title: 'This room is already reserved',
    });
  });

  it('unexpected errors return a generic 500 that leaks nothing', async () => {
    const res = await http().get('/api/v1/test/boom').expect(500);
    expect(res.body).toMatchObject({
      status: 500,
      code: 'INTERNAL_ERROR',
      title: 'Something went wrong on our side',
    });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('hunter2');
    expect(text).not.toMatch(/stack|at .*\.ts:/);
  });
});
