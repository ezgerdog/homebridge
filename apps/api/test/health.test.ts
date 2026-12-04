import pg from 'pg';
import request from 'supertest';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { bootApp, UUID } from './helpers.js';

describe('GET /api/v1/health (liveness)', async () => {
  const app = await bootApp();

  it('reports the process as alive without touching the database', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'homebridge-api' });
    expect(typeof res.body.uptimeSeconds).toBe('number');
  });

  it('generates a request id when none is sent', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health');
    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  it('echoes a well-formed incoming request id and replaces a malformed one', async () => {
    const good = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('X-Request-Id', 'trace-abc-12345');
    expect(good.headers['x-request-id']).toBe('trace-abc-12345');
    const bad = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('X-Request-Id', '<script>alert(1)</script>');
    expect(bad.headers['x-request-id']).toMatch(UUID);
  });

  it('sends security headers and hides the framework', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('GET /api/v1/health/ready (readiness)', async () => {
  it('is ready when the database is reachable and migrated', async () => {
    const app = await bootApp();
    const res = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);
    expect(res.body).toEqual({ status: 'ok', checks: { database: 'ok' } });
  });

  it('returns 503 DATABASE_UNAVAILABLE when the database cannot be reached', async () => {
    const app = await bootApp({ databaseUrl: 'postgresql://nobody:x@127.0.0.1:1/none' });
    const res = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({ status: 503, code: 'DATABASE_UNAVAILABLE' });
    // Connection details must not leak.
    expect(JSON.stringify(res.body)).not.toMatch(/127\.0\.0\.1|nobody|ECONNREFUSED/);
  });

  it('returns 503 DATABASE_NOT_MIGRATED for an empty database', async () => {
    const admin = new pg.Client({ connectionString: inject('adminDatabaseUrl') });
    await admin.connect();
    const name = `hb_api_empty_${process.pid}_${Date.now()}`;
    await admin.query(`CREATE DATABASE "${name}"`);
    afterAll(async () => {
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.end();
    });
    const url = new URL(inject('adminDatabaseUrl'));
    url.pathname = `/${name}`;

    const app = await bootApp({ databaseUrl: url.toString() });
    const res = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
    expect(res.body).toMatchObject({ code: 'DATABASE_NOT_MIGRATED' });
  });
});
