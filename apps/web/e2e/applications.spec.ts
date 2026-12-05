import { expect, test, type Browser, type Page } from '@playwright/test';
import { completeProfile, expectNoA11yViolations, open, signUpAndSignIn } from './helpers';

async function newPage(browser: Browser, baseURL: string | undefined): Promise<Page> {
  return (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
}

/** Creates and publishes a listing through the API from the host's signed-in page. */
async function publishListing(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const post = (url: string, body: unknown) =>
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const created = await post('/api/v1/listings', {
      title: 'Cihangir’de ferah oda',
      district: 'Beyoğlu',
      description: 'Sessiz bir sokakta, bol ışık alan, çalışma masalı bir oda.',
      rentMonthly: 6000,
      utilitiesEstimate: 700,
      depositAmount: 6000,
      availableFrom: '2030-01-15',
      minMonths: 3,
      householdLifestyle: { sleepSchedule: 2, tidiness: 4 },
      assistance: { weeklyHours: 2, categories: ['TECH_HELP'] },
    });
    const { id } = (await created.json()) as { id: string };
    await post(`/api/v1/listings/${id}/submit`, {});
    return id;
  });
}

test('student applies, host invites to meet, both message with safety notices', async ({
  page: host,
  browser,
  baseURL,
}) => {
  await signUpAndSignIn(host, { name: 'Sevim', role: 'HOST', locale: 'tr' });
  await completeProfile(host, 'HOST', {
    gender: 'FEMALE',
    housemateGenderPreference: 'ANY',
    generalArea: 'Cihangir',
    householdDescription: 'Emekli bir öğretmenim, kedim yok.',
  });
  const listingId = await publishListing(host);

  const student = await newPage(browser, baseURL);
  await signUpAndSignIn(student, { name: 'Elif', role: 'STUDENT', locale: 'tr' });
  await completeProfile(student, 'STUDENT', {
    budget: { max: 9000, mandatory: false },
    dates: { moveIn: '2030-02-01', desiredMonths: 6 },
    lifestyle: { sleepSchedule: 2, tidiness: 4 },
    assistance: { maxWeeklyHours: 3, categories: ['TECH_HELP'] },
    gender: 'FEMALE',
    housemateGenderPreference: 'ANY',
  });

  // Student applies from the listing page.
  await open(student, `/tr/listings/${listingId}`);
  await student.getByRole('link', { name: 'Başvur', exact: true }).click();
  await expect(student.getByRole('heading', { level: 1 })).toContainText('Başvur:');
  await expectNoA11yViolations(student);
  await student.getByRole('button', { name: 'Başvuruyu gönder' }).click();
  await expect(student.locator('#form-alert')).toBeFocused();
  await student
    .locator('#f-introMessage')
    .fill(
      'Merhaba, ben Elif. Psikoloji okuyorum, sessiz ve düzenli biriyim. Telefon ve bilgisayar işlerinde seve seve yardım ederim.',
    );
  await student.getByRole('button', { name: 'Başvuruyu gönder' }).click();
  await expect(student).toHaveURL(/\/tr\/applications\/[0-9a-f-]+\?sent=1$/);
  await expect(student.getByText('Başvurun gönderildi.')).toBeVisible();
  const applicationUrl = student.url().replace(/\?.*$/, '');

  // Host sees a badge, opens the application and suggests a meeting.
  await open(host, '/tr/dashboard');
  await expect(host.locator('.account-badge')).toHaveText(/1/);
  await host.getByRole('button', { name: /Hesap menüsü/ }).click();
  await host
    .locator('.account-panel')
    .getByRole('link', { name: /Başvurular/ })
    .click();
  await host.getByRole('link', { name: 'Elif' }).click();
  await expect(host.getByRole('heading', { level: 1 })).toHaveText('Elif');
  await expect(host.getByText('İnceleniyor')).toBeVisible();
  await expectNoA11yViolations(host);
  await host.getByRole('button', { name: 'Öneriyi gönder' }).click();
  await expect(host.locator('#f-locationText-error')).toBeVisible();
  await host.locator('#f-locationText').fill('Cihangir Parkı çay bahçesi');
  await host.getByRole('button', { name: 'Öneriyi gönder' }).click();
  await expect(host.getByText('Siz önerdiniz, karşı tarafın yanıtı bekleniyor.')).toBeVisible();
  await host.getByRole('link', { name: 'Mesajlara git' }).click();
  await expect(host.getByText(/para, kapora ya da kimlik bilgisi gönderme/)).toBeVisible();
  await host.locator('#f-body').fill('Merhaba Elif! Odayı ayırmak için kapora gönderebilir misin?');
  await host.getByRole('button', { name: 'Gönder', exact: true }).click();
  await expect(
    host.getByText('Bu mesajda para ya da ödeme geçiyor', { exact: false }),
  ).toBeVisible();
  await expectNoA11yViolations(host);

  // Student confirms the meeting, reads the message and reports it.
  await open(student, applicationUrl.replace(/^https?:\/\/[^/]+/, ''));
  await expect(student.getByText('Tanışma aşamasında')).toBeVisible();
  await student.getByRole('button', { name: 'Uygun, onaylıyorum' }).click();
  await expect(student.getByText('Onaylandı')).toBeVisible();
  await expectNoA11yViolations(student);
  await student.getByRole('link', { name: 'Mesajlara git' }).click();
  await expect(student.getByText('Odayı ayırmak için kapora')).toBeVisible();
  await student.locator('.message').getByRole('button', { name: 'Bildir' }).click();
  await student.locator('#f-description').fill('Tanışmadan önce kapora istedi.');
  await student.getByRole('button', { name: 'Bildirimi gönder' }).click();
  await expect(student.getByText('Bildirimin alındı. Teşekkürler.')).toBeVisible();
  await student.locator('#f-body').fill('Merhaba, görüşmede konuşalım. Teşekkürler!');
  await student.getByRole('button', { name: 'Gönder', exact: true }).click();
  await expect(student.locator('.message[data-mine]')).toContainText('görüşmede konuşalım');
  await expectNoA11yViolations(student);

  // The host receives it without reloading (polling).
  await expect(host.getByText('görüşmede konuşalım', { exact: false })).toBeVisible({
    timeout: 15_000,
  });
});
