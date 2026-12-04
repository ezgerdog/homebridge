import { applyMigrations } from '@homebridge/db';
import { config } from 'dotenv';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

const DEFAULT_URL = 'postgresql://homebridge:homebridge@localhost:5432/homebridge';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    adminDatabaseUrl: string;
  }
}

/** Creates a throwaway, fully migrated database for the API tests and drops it afterwards. */
export default async function setup({ provide }: TestProject): Promise<() => Promise<void>> {
  config({ path: '../../.env', quiet: true });
  const adminUrl = process.env['TEST_DATABASE_URL'] ?? DEFAULT_URL;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();

  const dbName = `hb_api_test_${process.pid}_${Date.now()}`;
  await admin.query(`CREATE DATABASE "${dbName}"`);
  const url = new URL(adminUrl);
  url.pathname = `/${dbName}`;

  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await applyMigrations(client);
  } finally {
    await client.end();
  }
  provide('databaseUrl', url.toString());
  provide('adminDatabaseUrl', adminUrl);

  return async () => {
    await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await admin.end();
  };
}
