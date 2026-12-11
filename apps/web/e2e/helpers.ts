import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import pg from 'pg';

/** Latest email link of the given kind that the API's LogMailer wrote for `email`. */
export async function mailLink(
  email: string,
  kind: 'verify-email' | 'reset-password',
): Promise<string> {
  const file = process.env['HB_E2E_API_LOG'];
  if (!file) throw new Error('HB_E2E_API_LOG not set (global setup did not run)');
  const pattern = new RegExp(`/${kind}\\?token=([A-Za-z0-9_-]{43})`, 'g');
  let token: string | undefined;
  await expect
    .poll(() => {
      const lines = readFileSync(file, 'utf8')
        .split('\n')
        .filter((l) => l.includes(email));
      const matches = lines.flatMap((l) => [...l.matchAll(pattern)].map((m) => m[1]));
      token = matches.at(-1);
      return token;
    })
    .toBeTruthy();
  return `/${kind}?token=${token}`;
}

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
}

/** Navigate and wait until client components have hydrated (no pending requests). */
export async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState('networkidle');
}

export const PASSWORD = 'quiet-garden-tea-2027';

export async function register(
  page: Page,
  opts: { email: string; name: string; role?: 'STUDENT' | 'HOST'; locale?: 'en' | 'tr' },
) {
  await open(page, `/${opts.locale ?? 'en'}/register?role=${opts.role ?? 'STUDENT'}`);
  await page.locator('#f-displayName').fill(opts.name);
  await page.locator('#f-email').fill(opts.email);
  await page.locator('#f-password').fill(PASSWORD);
  await page.locator('input[name=ageConfirmed]').check();
  await page.locator('button[type=submit]').click();
}

export async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}

/** Registers, follows the verification link and signs in; ends on the dashboard. */
export async function signUpAndSignIn(
  page: Page,
  opts: { name: string; role: 'STUDENT' | 'HOST'; locale: 'en' | 'tr' },
): Promise<string> {
  const email = uniqueEmail(opts.name.toLowerCase());
  await register(page, { email, name: opts.name, role: opts.role, locale: opts.locale });
  await expect(page.getByRole('status')).toBeVisible();
  await open(page, await mailLink(email, 'verify-email'));
  await expect(page.locator('h1')).toBeVisible();
  await open(page, `/${opts.locale}/login`);
  await page.locator('#f-email').fill(email);
  await page.locator('#f-password').fill(PASSWORD);
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(new RegExp(`/${opts.locale}/dashboard$`));
  return email;
}

/** Fills a profile through the API from inside the signed-in page (the UI is covered elsewhere). */
export async function completeProfile(
  page: Page,
  role: 'STUDENT' | 'HOST',
  profile: Record<string, unknown>,
): Promise<void> {
  const statuses = await page.evaluate(
    async ({ role, profile }) => {
      const universities = (await (await fetch('/api/v1/universities')).json()) as { id: string }[];
      const body = role === 'STUDENT' ? { universityId: universities[0]?.id, ...profile } : profile;
      const patch = await fetch(`/api/v1/profiles/me/${role === 'HOST' ? 'host' : 'student'}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const done = await fetch('/api/v1/profiles/me/complete-onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      return [patch.status, done.status];
    },
    { role, profile },
  );
  expect(statuses).toEqual([200, 200]);
}

/** Calls the API from inside the signed-in page, so the session cookie is used. */
export const call = (page: Page, method: string, url: string, body?: unknown) =>
  page.evaluate(
    async ({ method, url, body }) => {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    },
    { method, url, body },
  );

/** Host and student who have met; returns the application id, ready for an offer. */
export async function metEachOther(host: Page, student: Page): Promise<string> {
  await completeProfile(host, 'HOST', {
    gender: 'FEMALE',
    housemateGenderPreference: 'ANY',
    generalArea: 'Moda',
    householdDescription: 'Kitapları seven emekli bir öğretmenim.',
  });
  const listing = await call(host, 'POST', '/api/v1/listings', {
    title: 'Moda’da bahçeli oda',
    district: 'Kadıköy',
    description: 'Bahçeye bakan, sessiz ve aydınlık bir oda.',
    rentMonthly: 6000,
    utilitiesEstimate: 800,
    depositAmount: 6000,
    availableFrom: '2030-01-15',
    minMonths: 3,
    householdLifestyle: { sleepSchedule: 2, tidiness: 4 },
    assistance: { weeklyHours: 3, categories: ['GROCERY_SHOPPING'] },
  });
  await call(host, 'POST', `/api/v1/listings/${listing.body.id}/submit`, {});

  await completeProfile(student, 'STUDENT', {
    budget: { max: 9000, mandatory: false },
    dates: { moveIn: '2030-02-01', desiredMonths: 9 },
    lifestyle: { sleepSchedule: 2, tidiness: 4 },
    assistance: { maxWeeklyHours: 4, categories: ['GROCERY_SHOPPING'] },
    gender: 'FEMALE',
    housemateGenderPreference: 'ANY',
  });
  const application = await call(
    student,
    'POST',
    `/api/v1/listings/${listing.body.id}/applications`,
    {
      moveIn: '2030-02-01',
      desiredMonths: 9,
      offeredHours: 3,
      introMessage:
        'Merhaba, ben Elif. Sessiz ve düzenli biriyim, market alışverişinde seve seve yardım ederim.',
    },
  );
  const id = application.body.id as string;
  const meeting = await call(host, 'POST', `/api/v1/applications/${id}/meetings`, {
    startsAt: new Date(Date.now() + 86_400_000).toISOString(),
    format: 'VIDEO',
  });
  await call(student, 'POST', `/api/v1/meetings/${meeting.body.meetingId}/confirm`, {});
  const db = new pg.Client({ connectionString: process.env['E2E_DATABASE_URL'] });
  await db.connect();
  await db.query(`UPDATE meeting SET starts_at = now() - interval '1 hour' WHERE id = $1`, [
    meeting.body.meetingId,
  ]);
  await db.end();
  for (const p of [host, student]) {
    expect(
      (await call(p, 'POST', `/api/v1/meetings/${meeting.body.meetingId}/held`, { held: true }))
        .status,
    ).toBe(204);
  }
  return id;
}

/**
 * Opens a coordinator account the way the create-coordinator script does and returns the
 * one-time link for choosing a password (ADR-0014).
 */
export async function coordinatorLink(email: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const db = new pg.Client({ connectionString: process.env['E2E_DATABASE_URL'] });
  await db.connect();
  try {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO app_user (email, password_hash, role, locale, status, age_confirmed_at)
       VALUES ($1, 'unusable', 'ADMIN', 'tr', 'PENDING_EMAIL', now()) RETURNING id`,
      [email],
    );
    await db.query(`INSERT INTO user_admin_role (user_id, role_key) VALUES ($1, 'COORDINATOR')`, [
      rows[0]?.id,
    ]);
    await db.query(
      `INSERT INTO email_token (user_id, purpose, token_hash, expires_at)
       VALUES ($1, 'SET_PASSWORD', $2, now() + interval '7 days')`,
      [rows[0]?.id, createHash('sha256').update(token).digest('hex')],
    );
  } finally {
    await db.end();
  }
  return `/tr/reset-password?token=${token}&welcome=1`;
}

/** Runs one SQL statement against the e2e database (to move a date into the past, say). */
export async function sql(text: string, params: unknown[] = []): Promise<void> {
  const db = new pg.Client({ connectionString: process.env['E2E_DATABASE_URL'] });
  await db.connect();
  try {
    await db.query(text, params);
  } finally {
    await db.end();
  }
}
