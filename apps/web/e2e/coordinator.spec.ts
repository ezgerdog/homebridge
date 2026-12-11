import { expect, test, type Page } from '@playwright/test';
import {
  call,
  coordinatorLink,
  expectNoA11yViolations,
  mailLink,
  metEachOther,
  open,
  signUpAndSignIn,
  sql,
  uniqueEmail,
} from './helpers';

const COORDINATOR_PASSWORD = 'Koordinator-sifresi-2026!';

/** The coordinator chooses their password from the one-time link and signs in. */
async function signInCoordinator(page: Page, axe = false): Promise<void> {
  const email = uniqueEmail('coordinator');
  await open(page, await coordinatorLink(email));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Porchlight.a hoş geldiniz/);
  if (axe) await expectNoA11yViolations(page);
  await page.getByLabel('Yeni şifre').fill(COORDINATOR_PASSWORD);
  await page.getByRole('button', { name: 'Şifremi kaydet' }).click();
  await expect(page.getByText(/Şifreniz kaydedildi/)).toBeVisible();
  await open(page, '/tr/login');
  await page.locator('#f-email').fill(email);
  await page.locator('#f-password').fill(COORDINATOR_PASSWORD);
  await page.locator('button[type=submit]').click();
  // Coordinators land on their console, not the person dashboard.
  await expect(page).toHaveURL(/\/tr\/coordinator$/);
}

test('assisted onboarding: the coordinator opens a host account and the host chooses their own password', async ({
  page: coordinator,
  browser,
  baseURL,
}) => {
  await signInCoordinator(coordinator, true);
  await expect(coordinator.getByRole('heading', { level: 1 })).toHaveText('Koordinatör paneli');
  await expectNoA11yViolations(coordinator);

  await coordinator.getByRole('button', { name: /Hesap menüsü/ }).click();
  await coordinator.locator('.account-panel').getByRole('link', { name: 'Ev sahibi ekle' }).click();
  await expect(coordinator.getByRole('heading', { level: 1 })).toHaveText('Ev sahibi ekle');
  await expectNoA11yViolations(coordinator);
  // No password field anywhere on the form.
  await expect(coordinator.locator('input[type=password]')).toHaveCount(0);

  const email = uniqueEmail('gulten');
  await coordinator.getByLabel('Adı soyadı').fill('Gülten Aydın');
  await coordinator.getByLabel('E-posta adresi').fill(email);
  await coordinator.locator('#g-gender').getByText('Kadın', { exact: true }).click();
  await coordinator.getByLabel('Semt').fill('Moda');
  await coordinator.getByRole('button', { name: 'Hesabı aç ve bağlantıyı gönder' }).click();
  // Consent must be confirmed first.
  await expect(coordinator.getByText('Ev sahibinin onayını aldığınızı işaretleyin.')).toBeVisible();
  await coordinator.getByLabel('Metni okudum ve ev sahibi açıkça onay verdi.').check();
  await coordinator.getByRole('button', { name: 'Hesabı aç ve bağlantıyı gönder' }).click();
  await expect(
    coordinator.getByText(`Gülten Aydın için hesap açıldı.`, { exact: false }),
  ).toBeVisible();
  await expect(coordinator.locator('.assisted-list')).toContainText('Şifre bekleniyor');

  // The host opens the emailed link in their own browser.
  const host = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  const link = await mailLink(email, 'reset-password');
  await open(host, `/tr${link}&welcome=1`);
  await expect(
    host.getByText(/Hesabınızı, sizinle konuştuktan sonra bir koordinatör açtı/),
  ).toBeVisible();
  await host.getByLabel('Yeni şifre').fill('Gulten-kendi-sifresi-2026');
  await host.getByRole('button', { name: 'Şifremi kaydet' }).click();
  await expect(host.getByText(/Şifreniz kaydedildi/)).toBeVisible();
  await open(host, '/tr/login');
  await host.locator('#f-email').fill(email);
  await host.locator('#f-password').fill('Gulten-kendi-sifresi-2026');
  await host.locator('button[type=submit]').click();
  await expect(host).toHaveURL(/\/tr\/dashboard$/);
  await expect(host.getByRole('heading', { level: 1 })).toContainText('Gülten Aydın');

  await open(coordinator, '/tr/coordinator/hosts');
  await expect(coordinator.locator('.assisted-list')).toContainText('Hesap etkin');
});

test('check-in: a problem reaches the coordinator, who asks a question, gets an answer and resolves it', async ({
  page: host,
  browser,
  baseURL,
}) => {
  const context = () => browser.newContext(baseURL ? { baseURL } : {});
  const student = await (await context()).newPage();
  const coordinator = await (await context()).newPage();
  await signUpAndSignIn(host, { name: 'Sevim', role: 'HOST', locale: 'tr' });
  await signUpAndSignIn(student, { name: 'Elif', role: 'STUDENT', locale: 'tr' });
  const applicationId = await metEachOther(host, student);

  // Agreement in force (the agreement screens are covered in agreements.spec.ts).
  const offer = await call(host, 'POST', `/api/v1/applications/${applicationId}/offer`, {});
  const agreementId = offer.body.agreementId as string;
  const draft = await call(host, 'GET', `/api/v1/agreements/${agreementId}`);
  const version = await call(
    host,
    'POST',
    `/api/v1/agreements/${agreementId}/versions`,
    draft.body.draftTerms,
  );
  expect(
    (await call(student, 'POST', `/api/v1/agreements/${agreementId}/accept`, version.body)).status,
  ).toBe(204);

  // A week after move-in the student is asked "How is it going?".
  await sql(
    `UPDATE check_in c SET due_on = current_date FROM stay s
     WHERE s.id = c.stay_id AND s.agreement_id = $1 AND c.user_id = s.student_id AND c.milestone = 'WEEK_1'`,
    [agreementId],
  );
  await open(student, '/tr/dashboard');
  const card = student.locator('.check-in');
  await expect(card.getByRole('heading', { name: 'Nasıl gidiyor?' })).toBeVisible();
  await expect(card).toContainText('İlk hafta: Sevim ile birlikte yaşamanız nasıl gidiyor?');
  await expectNoA11yViolations(student);
  await card.getByText('Bir sorun var', { exact: true }).click();
  await card
    .getByLabel('Ne oluyor?')
    .fill('Akşamları televizyonun sesi çok yüksek, ders çalışamıyorum.');
  await card.getByRole('button', { name: 'Gönder' }).click();
  await expect(student.getByText(/Koordinatörünüz bildirimi aldı/)).toBeVisible();

  // The coordinator picks it up from the queue.
  await signInCoordinator(coordinator);
  await open(coordinator, '/tr/coordinator/reports');
  const item = coordinator
    .locator('.queue-item')
    .filter({ hasText: 'Elif' })
    .filter({ hasText: /Check-in.den/ })
    .first();
  await expect(item).toContainText(/Check-in.den/);
  await expectNoA11yViolations(coordinator);
  await item.getByRole('link', { name: 'Destek isteği' }).click();
  await expect(
    coordinator.getByText('Akşamları televizyonun sesi çok yüksek, ders çalışamıyorum.'),
  ).toBeVisible();
  await expect(coordinator.getByText(/Sevim ve Elif/)).toBeVisible();
  await coordinator.getByRole('button', { name: 'Bildirimi üstlen' }).click();
  await expect(coordinator.getByText('İncelemeye başla', { exact: true })).toBeVisible();
  await coordinator.getByRole('button', { name: 'Kaydet', exact: true }).click();
  await coordinator.getByText('Bildirene soru sor', { exact: true }).click();
  await coordinator
    .getByLabel('Bildirene sorunuz')
    .fill('Hangi saatlerde oluyor? Sevim Hanım ile konuştunuz mu?');
  await coordinator.getByRole('button', { name: 'Kaydet', exact: true }).click();
  await expect(coordinator.locator('.badge[data-report-status]')).toHaveText(
    'Bildirenden yanıt bekleniyor',
  );
  await expectNoA11yViolations(coordinator);

  // The student sees the question under "My reports" and answers.
  await open(student, '/tr/dashboard');
  await student.getByRole('button', { name: /Hesap menüsü/ }).click();
  await student
    .locator('.account-panel')
    .getByRole('link', { name: /Bildirimlerim/ })
    .click();
  await expect(student.locator('.badge[data-report-status]')).toHaveText('Yanıtınız bekleniyor');
  await student.getByRole('link', { name: 'Destek isteği' }).click();
  await expect(
    student.getByText('Hangi saatlerde oluyor? Sevim Hanım ile konuştunuz mu?'),
  ).toBeVisible();
  await expectNoA11yViolations(student);
  await student.getByLabel('Yanıtınız').fill('Genelde 22:00’den sonra. Henüz konuşmadım.');
  await student.getByRole('button', { name: 'Yanıtı gönder' }).click();
  await expect(student.locator('.badge[data-report-status]')).toHaveText('İnceleniyor');

  // The coordinator resolves it; the student sees the outcome.
  await coordinator.reload();
  await coordinator.waitForLoadState('networkidle');
  await expect(coordinator.getByText('Genelde 22:00’den sonra. Henüz konuşmadım.')).toBeVisible();
  await coordinator.getByText('Çözüldü olarak işaretle', { exact: true }).click();
  await coordinator.getByLabel('Sonuç').selectOption('RESOLVED_BY_TALKING');
  await coordinator
    .getByLabel('Bildirene açıklama (isteğe bağlı)')
    .fill('Üçünüzle konuştuk; 22:00’den sonra ses kısılacak.');
  await coordinator.getByRole('button', { name: 'Kaydet', exact: true }).click();
  await expect(coordinator.locator('.badge[data-report-status]')).toHaveText('Çözüldü');

  await student.reload();
  await expect(student.getByText('Sonuç: Konuşarak çözüldü')).toBeVisible();
  await expect(
    student.getByText('Üçünüzle konuştuk; 22:00’den sonra ses kısılacak.'),
  ).toBeVisible();
});
