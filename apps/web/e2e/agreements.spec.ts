import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, metEachOther, open, signUpAndSignIn } from './helpers';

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
