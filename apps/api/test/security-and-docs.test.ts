import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { TestModule } from './fixtures/test.module.js';
import { bootApp } from './helpers.js';

describe('CORS', async () => {
  const app = await bootApp();

  it('allows configured origins and exposes the request id header', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:3000');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-expose-headers']).toContain('X-Request-Id');
  });

  it('does not allow other origins', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('rate limiting', async () => {
  const app = await bootApp({ rateLimitPerMinute: 3 }, { extraImports: [TestModule] });

  it('returns 429 RATE_LIMITED after the per-minute limit', async () => {
    const http = request(app.getHttpServer());
    for (let i = 0; i < 3; i++) await http.get('/api/v1/test/ping').expect(200);
    const res = await http.get('/api/v1/test/ping').expect(429);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
  });

  it('counts clients separately behind the trusted local proxy (X-Forwarded-For)', async () => {
    const http = request(app.getHttpServer());
    for (let i = 0; i < 3; i++) {
      await http.get('/api/v1/test/ping').set('X-Forwarded-For', '203.0.113.10').expect(200);
    }
    await http.get('/api/v1/test/ping').set('X-Forwarded-For', '203.0.113.10').expect(429);
    // A different visitor behind the same proxy is not affected.
    await http.get('/api/v1/test/ping').set('X-Forwarded-For', '198.51.100.7').expect(200);
  });

  it('never rate-limits health checks (used by orchestrators)', async () => {
    const http = request(app.getHttpServer());
    for (let i = 0; i < 10; i++) await http.get('/api/v1/health').expect(200);
  });
});

describe('OpenAPI', () => {
  it('serves an OpenAPI 3 document that includes the versioned routes', async () => {
    const app = await bootApp();
    const res = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(res.body.openapi).toMatch(/^3\./);
    expect(res.body.info).toMatchObject({ title: 'HomeBridge API', version: '0.1.0' });
    expect(Object.keys(res.body.paths)).toEqual(
      expect.arrayContaining(['/api/v1/health', '/api/v1/health/ready']),
    );
  });

  it('does not serve docs when disabled', async () => {
    const app = await bootApp({ apiDocsEnabled: false });
    await request(app.getHttpServer()).get('/api/docs-json').expect(404);
  });
});
