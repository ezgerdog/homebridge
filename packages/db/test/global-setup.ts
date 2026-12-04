import { config } from 'dotenv';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { applyMigrations } from '../src/migrate.js';

/** Matches infrastructure/docker-compose.yml. Override with TEST_DATABASE_URL. */
const DEFAULT_URL = 'postgresql://homebridge:homebridge@localhost:5432/homebridge';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    migrations: string[];
  }
}

function redact(url: string): string {
  const u = new URL(url);
  if (u.password) u.password = '***';
  return u.toString();
}

/**
 * Creates a throwaway database, applies all migrations, and drops it after the run.
 * Each test run is therefore isolated from development data.
 */
export default async function setup({ provide }: TestProject): Promise<() => Promise<void>> {
  config({ path: '../../.env', quiet: true }); // repo-root .env, if present
  const adminUrl = process.env['TEST_DATABASE_URL'] ?? DEFAULT_URL;
  const admin = new pg.Client({ connectionString: adminUrl });
  try {
    await admin.connect();
  } catch (error) {
    throw new Error(
      `Cannot reach PostgreSQL at ${redact(adminUrl)}. Start it with ` +
        '"docker compose -f infrastructure/docker-compose.yml up -d" or set TEST_DATABASE_URL.',
      { cause: error },
    );
  }

  const dbName = `hb_test_${process.pid}_${Date.now()}`;
  await admin.query(`CREATE DATABASE "${dbName}"`);
  const testUrl = new URL(adminUrl);
  testUrl.pathname = `/${dbName}`;

  const client = new pg.Client({ connectionString: testUrl.toString() });
  await client.connect();
  try {
    provide('migrations', await applyMigrations(client));
  } finally {
    await client.end();
  }
  provide('databaseUrl', testUrl.toString());

  return async () => {
    await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await admin.end();
  };
}
