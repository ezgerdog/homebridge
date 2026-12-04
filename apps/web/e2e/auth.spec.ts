import { expect, test } from '@playwright/test';
import { PASSWORD, open, expectNoA11yViolations, mailLink, register, uniqueEmail } from './helpers';

test.describe('account lifecycle', () => {
  test('register → verify → sign in → dashboard → sign out', async ({ page }) => {
    const email = uniqueEmail('ayse');
    await register(page, { email, name: 'Ayşe', role: 'HOST', locale: 'tr' });
    await expect(page.getByRole('status')).toContainText('E-postanı kontrol et');

    // The emailed link has no locale prefix; the proxy must add one and keep the token.
    await open(page, await mailLink(email, 'verify-email'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/doğrulandı/);

    await open(page, '/tr/login');
    await page.locator('#f-email').fill(email);
    await page.locator('#f-password').fill(PASSWORD);
    await page.locator('button[type=submit]').click();
    await expect(page).toHaveURL(/\/tr\/dashboard$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Merhaba Ayşe');
    await expect(page.getByText('Ev sahibi', { exact: true })).toBeVisible();
    await expect(page.getByText('E-posta doğrulandı')).toBeVisible();
    await expectNoA11yViolations(page);

    // Account menu: compact button, links revealed on demand, Escape closes it.
    const menuButton = page.getByRole('button', { name: /Hesap menüsü/ });
    await menuButton.click();
    await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('link', { name: 'Profilim' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    await expect(menuButton).toBeFocused();
    await menuButton.click();
    await page.getByRole('button', { name: 'Çıkış yap' }).click();
    await expect(page).toHaveURL(/\/tr\/login$/);
    await open(page, '/tr/dashboard');
    await expect(page).toHaveURL(/\/tr\/login$/);
  });

  test('unverified accounts cannot sign in', async ({ page }) => {
    const email = uniqueEmail('unverified');
    await register(page, { email, name: 'Deniz' });
    await expect(page.getByRole('status')).toBeVisible();
    await open(page, '/en/login');
    await page.locator('#f-email').fill(email);
    await page.locator('#f-password').fill(PASSWORD);
    await page.locator('button[type=submit]').click();
    await expect(page.locator('#form-alert')).toBeVisible();
    await expect(page).toHaveURL(/\/en\/login$/);
  });

  test('wrong password shows one generic error and stays on the page', async ({ page }) => {
    await open(page, '/en/login');
    await page.locator('#f-email').fill(uniqueEmail('nobody'));
    await page.locator('#f-password').fill('not-the-right-password');
    await page.locator('button[type=submit]').click();
    const alert = page.locator('#form-alert');
    await expect(alert).toBeVisible();
    await expect(alert).toBeFocused();
    await expect(page).toHaveURL(/\/en\/login$/);
  });

  test('client-side validation uses the shared schema and passes axe', async ({ page }) => {
    await open(page, '/en/register');
    await page.locator('button[type=submit]').click();
    await expect(page.locator('#form-alert')).toBeFocused();
    await expect(page.locator('#f-email')).toHaveAttribute('aria-invalid', 'true');
    // Cross-field rules run once every field is individually valid.
    await page.locator('#f-displayName').fill('Ayşe');
    await page.locator('#f-email').fill('ayse.k@example.test');
    await page.locator('#f-password').fill('my name is ayse.k and i like tea');
    await page.locator('input[name=ageConfirmed]').check();
    await page.locator('button[type=submit]').click();
    await expect(page.locator('#f-password-error')).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('password reset: request → link → new password → sign in', async ({ page }) => {
    const email = uniqueEmail('reset');
    await register(page, { email, name: 'Mert' });
    await open(page, await mailLink(email, 'verify-email'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/confirmed/i);

    await open(page, '/en/forgot-password');
    await page.locator('#f-email').fill(email);
    await page.locator('button[type=submit]').click();
    await expect(page.getByRole('status')).toBeVisible();

    await open(page, await mailLink(email, 'reset-password'));
    const newPassword = 'a-brand-new-reading-lamp';
    await page.locator('#f-newPassword').fill(newPassword);
    await page.locator('button[type=submit]').click();
    await expect(page.getByRole('status')).toBeVisible();

    await open(page, '/en/login');
    await page.locator('#f-email').fill(email);
    await page.locator('#f-password').fill(newPassword);
    await page.locator('button[type=submit]').click();
    await expect(page).toHaveURL(/\/en\/dashboard$/);
  });

  test('used or bogus verification links fail safely', async ({ page }) => {
    await open(page, `/en/verify-email?token=${'A'.repeat(43)}`);
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(/confirmed/i);
    await expect(page.getByRole('link', { name: /sign in/i }).last()).toBeVisible();
  });
});
