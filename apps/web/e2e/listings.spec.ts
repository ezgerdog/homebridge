import { expect, test, type Page } from '@playwright/test';
import { completeProfile, expectNoA11yViolations, open, signUpAndSignIn } from './helpers';

const next = (page: Page) => page.getByRole('button', { name: 'Kaydet ve devam et' }).click();

test.describe('listings and search (R8)', () => {
  test('host creates a listing in five steps and publishes it', async ({ page }) => {
    await signUpAndSignIn(page, { name: 'Sevgi', role: 'HOST', locale: 'tr' });
    await completeProfile(page, 'HOST', {
      gender: 'FEMALE',
      housemateGenderPreference: 'ANY',
      generalArea: 'Moda, Kadıköy',
      householdDescription: 'Yalnız yaşıyorum, kitap okumayı severim.',
    });
    await open(page, '/tr/dashboard');
    await page.getByRole('button', { name: /Hesap menüsü/ }).click();
    await page.locator('.account-panel').getByRole('link', { name: 'İlanlarım' }).click();
    await expect(page).toHaveURL(/\/tr\/listings\/mine$/);
    await page.getByRole('link', { name: 'Yeni ilan oluştur' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Oda ve ev');
    await expectNoA11yViolations(page);

    // Step 1: title and district are required
    await next(page);
    await expect(page.locator('#form-alert')).toBeFocused();
    await expect(page.locator('#f-district')).toHaveAttribute('aria-invalid', 'true');
    await page.locator('#f-title').fill('Moda’da deniz manzaralı oda');
    await page.locator('#f-district').selectOption('Kadıköy');
    await page.getByText('Odanın kendi banyosu var').click();
    await page.getByText('Çalışma masası').click();
    await page
      .locator('#f-description')
      .fill('Vapura yürüme mesafesinde, sessiz ve aydınlık bir oda. Mutfak ortak.');
    await next(page);

    // Step 2: costs, with a live total and the legal deposit cap
    await expect(page).toHaveURL(/\/listings\/[0-9a-f-]+\/edit\?step=2/);
    await page.locator('#f-rentMonthly').fill('6000');
    await page.locator('#f-utilitiesEstimate').fill('800');
    await expect(page.getByText(/Öğrencinin ödeyeceği aylık toplam: .*6\.800/)).toBeVisible();
    await page.locator('#f-depositAmount').fill('30000');
    await page.locator('#f-availableFrom').fill('2030-01-15');
    await next(page);
    await expect(page.locator('#f-depositAmount-error')).toHaveText(/üç aylık kira/);
    await page.locator('#f-depositAmount').fill('6000');
    await next(page);

    // Step 3: household routine (at least two answers) and house rules
    await expect(page).toHaveURL(/step=3/);
    await expectNoA11yViolations(page);
    await next(page);
    await expect(page.locator('#g-householdLifestyle-error')).toBeVisible();
    await page.locator('input[name=sleepSchedule][value="2"]').check();
    await page.locator('input[name=tidiness][value="4"]').check();
    await page.locator('input[name="rule-QUIET_AFTER_22"][value="soft"]').check();
    await next(page);

    // Step 4: help, capped at six hours and limited to the allowed tasks
    await expect(page).toHaveURL(/step=4/);
    await page.getByText('Haftada 3 saat').click();
    await next(page);
    await expect(page.locator('#g-categories-error')).toBeVisible();
    await page.getByText('Market alışverişi').click();
    await next(page);

    // Step 5: review and publish
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kontrol edin ve yayınlayın');
    await expect(page.getByText('Gerekli her şey dolduruldu.')).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole('button', { name: 'İlanı yayınla' }).click();
    await expect(page).toHaveURL(/\/tr\/listings\/mine\?published=1$/);
    await expect(page.getByText('İlanınız yayında.')).toBeVisible();
    await expect(page.getByText('Yayında', { exact: true })).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('student sees example listings with match reasons, filters them and opens one', async ({
    page,
  }) => {
    await signUpAndSignIn(page, { name: 'Elif', role: 'STUDENT', locale: 'en' });
    await completeProfile(page, 'STUDENT', {
      budget: { max: 8000, mandatory: false },
      dates: { moveIn: '2027-02-01', desiredMonths: 9 },
      lifestyle: { sleepSchedule: 2, noiseLevel: 2, tidiness: 4 },
      social: { interactionLevel: 3 },
      assistance: { maxWeeklyHours: 4, categories: ['GROCERY_SHOPPING', 'TECH_HELP'] },
      ruleAnswers: { QUIET_AFTER_22: true, NO_SHOES_INDOORS: true },
      gender: 'FEMALE',
      housemateGenderPreference: 'ANY',
    });
    await open(page, '/en/dashboard');
    await page.getByRole('link', { name: 'Browse homes' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Homes that suit you');
    const cards = page.locator('article.listing-card');
    await expect(cards.first()).toBeVisible();
    await expect(cards.first().getByText('Example listing')).toBeVisible();
    await expect(cards.first().locator('.band')).toBeVisible();
    await expect(page.getByText(/hidden because they conflict with your must-haves/)).toBeVisible();
    await expectNoA11yViolations(page);

    await page.locator('#q-district').selectOption('Kadıköy');
    await page.getByRole('button', { name: 'Show results' }).click();
    await expect(page).toHaveURL(/district=Kad/);
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('Kadıköy');

    await cards.first().getByRole('link').click();
    await expect(page).toHaveURL(/\/en\/listings\/[0-9a-f-]+$/);
    await expect(page.getByRole('heading', { name: 'Why you might get on' })).toBeVisible();
    await expect(page.getByText('Monthly cost')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Apply', exact: true })).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('search and listing pages require a session, and hosts are sent to their listings', async ({
    page,
  }) => {
    await open(page, '/en/search');
    await expect(page).toHaveURL(/\/en\/login$/);
    await signUpAndSignIn(page, { name: 'Kemal', role: 'HOST', locale: 'en' });
    await open(page, '/en/search');
    await expect(page).toHaveURL(/\/en\/listings\/mine$/);
  });
});
