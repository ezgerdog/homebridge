import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config/env.js';

const DB = 'postgresql://homebridge:s3cret-pass@localhost:5432/homebridge';

describe('loadConfig', () => {
  it('applies safe defaults', () => {
    expect(loadConfig({ DATABASE_URL: DB })).toEqual({
      nodeEnv: 'development',
      port: 3001,
      databaseUrl: DB,
      corsOrigins: [],
      logLevel: 'info',
      rateLimitPerMinute: 120,
      authRateLimitPerMinute: 10,
      webBaseUrl: 'http://localhost:3000',
      sessionTtlDays: 14,
      trustProxy: 'loopback',
      demoAutoVerifyEmail: false,
      demoAutoApproveListings: false,
      secureCookies: false,
      apiDocsEnabled: true,
    });
  });

  it('reads a numeric TRUST_PROXY as a hop count and parses the demo flag', () => {
    const config = loadConfig({
      DATABASE_URL: DB,
      TRUST_PROXY: '2',
      DEMO_AUTO_VERIFY_EMAIL: 'true',
    });
    expect(config.trustProxy).toBe(2);
    expect(config.demoAutoVerifyEmail).toBe(true);
    expect(loadConfig({ DATABASE_URL: DB, TRUST_PROXY: '10.0.0.0/8' }).trustProxy).toBe(
      '10.0.0.0/8',
    );
  });

  it('parses CORS origins and turns docs off by default in production', () => {
    const config = loadConfig({
      DATABASE_URL: DB,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://homebridge.example, http://localhost:3000',
    });
    expect(config.corsOrigins).toEqual(['https://homebridge.example', 'http://localhost:3000']);
    expect(config.apiDocsEnabled).toBe(false);
  });

  it('reports every invalid variable at once', () => {
    let error: unknown;
    try {
      loadConfig({
        DATABASE_URL: 'mysql://x',
        PORT: '99999',
        CORS_ORIGINS: 'not a url',
        LOG_LEVEL: 'loud',
      });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    const vars = (error as ConfigError).issues.map((i) => i.split(':')[0]).sort();
    expect(vars).toEqual(['CORS_ORIGINS.0', 'DATABASE_URL', 'LOG_LEVEL', 'PORT']);
  });

  it('never includes secret values in error messages', () => {
    try {
      loadConfig({ DATABASE_URL: DB, PORT: 'abc' });
    } catch (e) {
      expect((e as Error).message).not.toContain('s3cret-pass');
      return;
    }
    throw new Error('expected loadConfig to throw');
  });

  it('requires DATABASE_URL', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
  });
});
