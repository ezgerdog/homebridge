import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, inject } from 'vitest';
import { createApp } from '../src/app.factory.js';
import type { AppModuleOptions } from '../src/app.module.js';
import type { AppConfig } from '../src/config/env.js';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    nodeEnv: 'test',
    port: 0,
    databaseUrl: inject('databaseUrl'),
    corsOrigins: ['http://localhost:3000'],
    logLevel: 'silent',
    rateLimitPerMinute: 1_000,
    authRateLimitPerMinute: 1_000,
    webBaseUrl: 'http://localhost:3000',
    sessionTtlDays: 14,
    trustProxy: 'loopback',
    demoAutoVerifyEmail: false,
    demoAutoApproveListings: false,
    secureCookies: false,
    apiDocsEnabled: true,
    ...overrides,
  };
}

/** Boots the real application (same middleware, filters and guards as production). */
export async function bootApp(
  overrides: Partial<AppConfig> = {},
  options: AppModuleOptions = {},
): Promise<NestExpressApplication> {
  const app = await createApp(testConfig(overrides), options);
  await app.init();
  afterAll(() => app.close());
  return app;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
