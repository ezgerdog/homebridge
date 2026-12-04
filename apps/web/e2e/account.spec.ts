import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, open, signUpAndSignIn } from './helpers';

const photo = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'photo.png');

test.describe('account pages', () => {
  test('profile photo uploads, shows in the header menu, and can be removed', async ({ page }) => {
    await signUpAndSignIn(page, { name: 'Selin', role: 'STUDENT', locale: 'tr' });
    await open(page, '/tr/onboarding');
    await page.getByTestId('photo-input').setInputFiles(photo);
    await expect(page.getByText('Fotoğraf kaydedildi.')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Profil fotoğrafın' })).toBeVisible();
    await expect(page.locator('.account-avatar img')).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByRole('button', { name: 'Fotoğrafı kaldır' }).click();
    await expect(page.getByText('Fotoğraf kaldırıldı.')).toBeVisible();
    await expect(page.locator('.account-avatar img')).toHaveCount(0);
  });

  test('menu reaches matches and settings; settings switches language', async ({ page }) => {
    await signUpAndSignIn(page, { name: 'Kemal', role: 'STUDENT', locale: 'tr' });
    const menu = page.getByRole('button', { name: /Hesap menüsü/ });

    await menu.click();
    await page.getByRole('link', { name: 'Eşleşmeler' }).click();
    await expect(page).toHaveURL(/\/tr\/search$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sana uygun evler');
    await expectNoA11yViolations(page);

    await menu.click();
    await page.getByRole('link', { name: 'Ayarlar' }).click();
    await expect(page).toHaveURL(/\/tr\/settings$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ayarlar');
    await expectNoA11yViolations(page);

    await page.getByRole('main').getByRole('button', { name: 'English' }).click();
    await expect(page).toHaveURL(/\/en\/settings$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
  });

  test('account pages require a session', async ({ page }) => {
    await open(page, '/en/settings');
    await expect(page).toHaveURL(/\/en\/login$/);
    await open(page, '/en/search');
    await expect(page).toHaveURL(/\/en\/login$/);
  });
});
