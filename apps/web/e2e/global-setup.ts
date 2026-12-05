import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, openSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { applyMigrations } from '@homebridge/db';
import { config } from 'dotenv';
import pg from 'pg';
import { API_PORT, WEB_PORT } from '../playwright.config';

const DEFAULT_URL = 'postgresql://homebridge:homebridge@localhost:5432/homebridge';
const ROOT = resolve(import.meta.dirname, '../../..');

async function waitFor(url: string, child: ChildProcess, label: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`${label} exited early (code ${child.exitCode})`);
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${label} did not become ready at ${url}`);
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  config({ path: join(ROOT, '.env'), quiet: true });
  const adminUrl = process.env['TEST_DATABASE_URL'] ?? DEFAULT_URL;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  const dbName = `hb_e2e_${process.pid}_${Date.now()}`;
  await admin.query(`CREATE DATABASE "${dbName}"`);
  const dbUrl = new URL(adminUrl);
  dbUrl.pathname = `/${dbName}`;
  const client = new pg.Client({ connectionString: dbUrl.toString() });
  await client.connect();
  await applyMigrations(client);
  await client.query(
    `INSERT INTO university (name_en, name_tr, city, lat, lng, is_demo)
     VALUES ('Demo University of Istanbul', 'İstanbul Demo Üniversitesi', 'Istanbul', 41.0, 29.0, true)`,
  );
  // Tests that need to move time forward (a meeting that already took place) use this.
  process.env['E2E_DATABASE_URL'] = dbUrl.toString();
  // The same fictional, labelled listings as the public demo.
  await client.query(readFileSync(join(ROOT, 'packages/db/seed/demo-listings.sql'), 'utf8'));
  await client.end();

  // The API's LogMailer writes email links to its log; tests read them from this file.
  const logDir = mkdtempSync(join(tmpdir(), 'hb-e2e-'));
  const apiLog = join(logDir, 'api.log');
  process.env['HB_E2E_API_LOG'] = apiLog;

  const api = spawn(process.execPath, ['dist/main.js'], {
    cwd: join(ROOT, 'apps/api'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: dbUrl.toString(),
      PORT: String(API_PORT),
      CORS_ORIGINS: `http://localhost:${WEB_PORT}`,
      WEB_BASE_URL: `http://localhost:${WEB_PORT}`,
      AUTH_RATE_LIMIT_PER_MINUTE: '200',
      DEMO_AUTO_APPROVE_LISTINGS: 'true',
      LOG_LEVEL: 'info',
    },
    stdio: ['ignore', openSync(apiLog, 'a'), openSync(apiLog, 'a')],
  });
  const web = spawn(
    process.execPath,
    [join(ROOT, 'apps/web/node_modules/next/dist/bin/next'), 'start', '--port', String(WEB_PORT)],
    {
      cwd: join(ROOT, 'apps/web'),
      env: { ...process.env, API_URL: `http://localhost:${API_PORT}` },
      stdio: [
        'ignore',
        openSync(join(logDir, 'web.log'), 'a'),
        openSync(join(logDir, 'web.log'), 'a'),
      ],
    },
  );

  const teardown = async () => {
    web.kill('SIGTERM');
    api.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 500));
    await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await admin.end();
  };
  try {
    await waitFor(`http://localhost:${API_PORT}/api/v1/health`, api, 'API');
    await waitFor(`http://localhost:${WEB_PORT}/en`, web, 'Web');
  } catch (error) {
    await teardown();
    throw new Error(`${(error as Error).message}. Logs: ${logDir}`, { cause: error });
  }
  return teardown;
}
