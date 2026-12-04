import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, open } from './helpers';

test.describe('landing and language', () => {
  test('root redirects to a locale chosen from Accept-Language', async ({ browser }) => {
    const ctx = await browser.newContext({
      locale: 'tr-TR',
      extraHTTPHeaders: { 'Accept-Language': 'tr-TR,tr;q=0.9' },
    });
    const page = await ctx.newPage();
    await open(page, '/');
    await expect(page).toHaveURL(/\/tr$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
    await ctx.close();
  });

  test('English landing renders, labels demo content and passes axe @mobile', async ({ page }) => {
    await open(page, '/en');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('A room near campus');
    await expect(page.locator('.demo-banner')).toContainText('fictional');
    await expect(page.getByRole('link', { name: "I'm looking for a room" })).toHaveAttribute(
      'href',
      '/en/register?role=STUDENT',
    );
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expectNoA11yViolations(page);
  });

  test('language switcher keeps the page and updates lang', async ({ page }) => {
    await open(page, '/en/login');
    await page.getByRole('button', { name: 'Türkçe' }).click();
    await expect(page).toHaveURL(/\/tr\/login$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Giriş yap');
    await expect(page.getByRole('button', { name: 'Türkçe' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('Turkish landing passes axe', async ({ page }) => {
    await open(page, '/tr');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Kampüse yakın');
    await expectNoA11yViolations(page);
  });
});
