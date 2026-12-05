import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { completeProfile, expectNoA11yViolations, open, signUpAndSignIn } from './helpers';

const call = (page: Page, method: string, url: string, body?: unknown) =>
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
async function metEachOther(host: Page, student: Page): Promise<string> {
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

test('host offers the room, prepares the agreement; student accepts; both see it in force and can print it', async ({
  page: host,
  browser,
  baseURL,
}) => {
  const student = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  await signUpAndSignIn(host, { name: 'Sevim', role: 'HOST', locale: 'tr' });
  await signUpAndSignIn(student, { name: 'Elif', role: 'STUDENT', locale: 'tr' });
  const applicationId = await metEachOther(host, student);

  // Host offers the room: a prefilled draft opens.
  await open(host, `/tr/applications/${applicationId}`);
  await host.getByRole('button', { name: 'Odayı bu öğrenciye teklif et' }).click();
  await expect(host).toHaveURL(/\/tr\/agreements\/[0-9a-f-]+$/);
  await expect(host.getByRole('heading', { name: 'Anlaşmayı hazırlayın' })).toBeVisible();
  await expect(host.getByLabel('Aylık kira (TL)')).toHaveValue('6000');
  await expectNoA11yViolations(host);
  await host.getByLabel('Ödeme günü').selectOption('10');
  await host
    .getByLabel('Genelde hangi gün ve saatlerde?')
    .fill('Cumartesi sabahları market alışverişi');
  await host.getByRole('button', { name: 'Taslağı kaydet' }).click();
  await expect(host.getByText('Taslak kaydedildi.')).toBeVisible();
  await host.getByRole('button', { name: 'Öğrenciye gönder' }).click();
  await expect(host.getByText('Onay bekliyor')).toBeVisible();
  const agreementUrl = new URL(host.url()).pathname;

  // Student reads it from the application and accepts.
  await open(student, `/tr/applications/${applicationId}`);
  await student.getByRole('link', { name: 'Anlaşmaya git' }).click();
  await expect(student.getByText('Her ayın 10. günü')).toBeVisible();
  await expect(student.getByText('Cumartesi sabahları market alışverişi')).toBeVisible();
  await expect(student.getByText(/vasiyetinde mirasçı ya da lehtar olamaz/)).toBeVisible();
  await expectNoA11yViolations(student);
  const accept = student.getByRole('button', { name: 'Anlaşmayı kabul ediyorum' });
  await expect(accept).toBeDisabled();
  await student.getByLabel('Anlaşmanın tamamını okudum ve kabul ediyorum.').check();
  await accept.click();
  await expect(student.getByText('Yürürlükte', { exact: true })).toBeVisible();
  await expect(student.getByText(/Sevim kabul etti/)).toBeVisible();
  await expect(student.getByText(/Elif kabul etti/)).toBeVisible();

  // The print view carries the same fingerprint.
  const hash = await student.locator('.hash').textContent();
  await student.getByRole('link', { name: 'Yazdırılabilir hâli' }).click();
  await expect(student.getByRole('heading', { level: 1 })).toHaveText('Ortak yaşam anlaşması');
  await expect(student.locator('.hash')).toHaveText(hash ?? 'missing');
  await expectNoA11yViolations(student);

  // A later change needs the other person's acceptance and is highlighted for them.
  await open(host, agreementUrl);
  await host.getByRole('button', { name: 'Değişiklik öner' }).click();
  await host.getByLabel('Aylık kira (TL)').fill('6500');
  await host.getByRole('button', { name: 'Değişikliği öner' }).click();
  await expect(host.getByText('Değişiklik önerildi', { exact: true })).toBeVisible();
  await open(student, agreementUrl);
  await expect(student.locator('[data-changed]')).toContainText('6.500');
  await student.getByRole('button', { name: 'Değişikliği kabul ediyorum' }).click();
  await expect(student.getByText('Yürürlükte', { exact: true })).toBeVisible();
  await expect(student.getByText('Kabuller · Sürüm 2')).toBeVisible();
});
