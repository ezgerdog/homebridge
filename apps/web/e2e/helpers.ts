import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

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
