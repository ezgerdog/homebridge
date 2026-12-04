import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations, open, signUpAndSignIn } from './helpers';

const next = (page: Page) =>
  page.getByRole('button', { name: /Save and continue|Kaydet ve devam et/ }).click();

test.describe('onboarding (R6)', () => {
  test('student completes all six steps; validation and progress are saved', async ({ page }) => {
    await signUpAndSignIn(page, { name: 'Deniz', role: 'STUDENT', locale: 'en' });
    await page.getByRole('link', { name: 'Complete your profile' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('About you');
    await expectNoA11yViolations(page);

    // Step 1: university is required
    await next(page);
    await expect(page.locator('#form-alert')).toBeFocused();
    await expect(page.locator('#f-universityId')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#g-gender-error')).toBeVisible();
    await page.locator('input[name=gender][value=FEMALE] >> xpath=..').click();
    await page.locator('input[name=housemateGenderPreference][value=FEMALE] >> xpath=..').click();
    await page.locator('#f-universityId').selectOption({ index: 1 });
    await page.getByLabel('English').check();
    await next(page);

    // Step 2: budget and dates
    await expect(page).toHaveURL(/step=2/);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await page.locator('#f-budgetMax').fill('9000');
    await page.locator('#f-moveIn').fill('2030-02-01');
    await page.locator('#f-desiredMonths').fill('9');
    await next(page);

    // Step 3: at least two lifestyle answers
    await expect(page).toHaveURL(/step=3/);
    await next(page);
    await expect(page.locator('#g-lifestyle-error')).toBeVisible();
    await page
      .getByRole('radio', { name: /^2 of 5/ })
      .first()
      .check();
    await page.locator('input[name=tidiness][value="4"]').check();
    await expectNoA11yViolations(page);
    await next(page);

    // Step 4: hours, then at least one category
    await expect(page).toHaveURL(/step=4/);
    await page.getByText('Up to 4 hours a week').click();
    await expect(page.getByRole('radio', { name: /Up to 4 hours/ })).toBeChecked();
    await next(page);
    await expect(page.locator('#g-categories-error')).toBeVisible();
    await page.getByRole('checkbox', { name: /Grocery shopping/ }).check();
    await next(page);

    // Step 5: living together; leave and come back later
    await expect(page).toHaveURL(/step=5/);
    await page.getByRole('checkbox', { name: 'Quiet after 22:00' }).check();
    await page.getByRole('button', { name: 'Save and finish later' }).click();
    await expect(page).toHaveURL(/\/en\/dashboard$/);
    await page.getByRole('link', { name: 'Complete your profile' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Living together');
    await expect(page.getByRole('checkbox', { name: 'Quiet after 22:00' })).toBeChecked();
    await next(page);

    // Step 6: review and finish
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check and finish');
    await expect(page.getByText('Everything required is filled in.')).toBeVisible();
    await expect(page.getByText('Up to 4 hours a week')).toBeVisible();
    await expect(page.getByRole('definition').filter({ hasText: 'A woman' })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole('button', { name: 'Finish my profile' }).click();
    await expect(page).toHaveURL(/\/en\/dashboard\?welcome=1$/);
    await expect(page.getByText('Your profile is complete.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit your profile' })).toBeVisible();
  });

  test('host gets larger text by default and finishes three steps in Turkish @mobile', async ({
    page,
  }) => {
    await signUpAndSignIn(page, { name: 'Ayse', role: 'HOST', locale: 'tr' });
    await expect(page.locator('html')).toHaveAttribute('data-text-size', 'large');
    await open(page, '/tr/onboarding');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Seni tanıyalım');
    await page.locator('input[name=gender][value=FEMALE] >> xpath=..').click();
    await page.locator('#f-generalArea').fill('Moda, Kadıköy');
    await next(page);
    await page
      .locator('#f-householdDescription')
      .fill('Emekli bir öğretmenim. Akşamları birlikte çay içmeyi severim.');
    await next(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kontrol et ve bitir');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expectNoA11yViolations(page);
    await page.getByRole('button', { name: 'Profilimi tamamla' }).click();
    await expect(page).toHaveURL(/\/tr\/dashboard\?welcome=1$/);
  });

  test('text size choice persists across pages', async ({ page }) => {
    await open(page, '/en');
    await expect(page.locator('html')).toHaveAttribute('data-text-size', 'normal');
    await page.getByRole('button', { name: 'Larger' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-text-size', 'large');
    await open(page, '/en/login');
    await expect(page.locator('html')).toHaveAttribute('data-text-size', 'large');
    await expect(page.getByRole('button', { name: 'Larger' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('onboarding requires a session', async ({ page }) => {
    await open(page, '/en/onboarding');
    await expect(page).toHaveURL(/\/en\/login$/);
  });
});
