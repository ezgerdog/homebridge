import { expect, test } from '@playwright/test';
import {
  completeProfile,
  expectNoA11yViolations,
  mailLink,
  open,
  signUpAndSignIn,
  uniqueEmail,
} from './helpers';

test('host invites a trusted contact who helps within limits; the host sees what they did and can remove them', async ({
  page: host,
  browser,
  baseURL,
}) => {
  await signUpAndSignIn(host, { name: 'Sevim', role: 'HOST', locale: 'tr' });
  await completeProfile(host, 'HOST', {
    gender: 'FEMALE',
    housemateGenderPreference: 'ANY',
    generalArea: 'Moda',
    householdDescription: 'Emekli bir öğretmenim.',
  });

  // Host creates the invitation from the menu.
  await open(host, '/tr/dashboard');
  await host.getByRole('button', { name: /Hesap menüsü/ }).click();
  await host.locator('.account-panel').getByRole('link', { name: 'Yakınlarım' }).click();
  await expect(host.getByRole('heading', { level: 1 })).toHaveText('Yakınlarım');
  await expectNoA11yViolations(host);
  await host.getByLabel('Adı').fill('Zeynep');
  await host.getByLabel('Yakınlığınız').selectOption('GRANDCHILD');
  await host.getByRole('button', { name: 'Davet bağlantısı oluştur' }).click();
  const link = (await host.locator('.invite-link code').textContent()) ?? '';
  expect(link).toMatch(/\/tr\/invite\/[A-Za-z0-9_-]{43}$/);

  // The contact opens the link in their own browser and creates an account.
  const contact = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  await open(contact, new URL(link).pathname);
  await expect(
    contact.getByText(/Sevim, sizi Porchlight.ta yakını olarak eklemek istiyor/),
  ).toBeVisible();
  await expect(contact.getByText(/Başvuru kabul etmek ya da reddetmek/)).toBeVisible();
  await expectNoA11yViolations(contact);
  const email = uniqueEmail('zeynep');
  await contact.getByLabel('Adınız').fill('Zeynep Kaya');
  await contact.getByLabel('E-posta').fill(email);
  await contact.getByLabel('Şifre').fill('Torun-hesabi-2026!');
  await contact.getByLabel(/18 yaşında veya daha büyüğüm/).check();
  await contact.getByRole('button', { name: 'Hesabı oluştur ve daveti kabul et' }).click();
  await expect(contact.getByText(/Hesabınız oluşturuldu/)).toBeVisible();
  await open(contact, await mailLink(email, 'verify-email'));
  await open(contact, '/tr/login');
  await contact.locator('#f-email').fill(email);
  await contact.locator('#f-password').fill('Torun-hesabi-2026!');
  await contact.locator('button[type=submit]').click();
  await expect(contact).toHaveURL(/\/tr\/dashboard$/);

  // Acting for the host: a banner, the host's pages, no settings or contacts in the menu.
  await expect(contact.getByText('Sevim adına işlem yapıyorsunuz')).toBeVisible();
  await expect(contact.getByRole('heading', { level: 1 })).toContainText('Zeynep Kaya');
  await contact.getByRole('button', { name: /Hesap menüsü/ }).click();
  const menu = contact.locator('.account-panel');
  await expect(menu.getByRole('link', { name: 'İlanlarım' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Ayarlar' })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Yakınlarım' })).toHaveCount(0);
  await expectNoA11yViolations(contact);

  // The contact starts a listing for the host; the host sees it and the activity.
  const created = await contact.evaluate(async () => {
    const res = await fetch('/api/v1/listings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Moda’da sessiz oda', district: 'Kadıköy' }),
    });
    return res.status;
  });
  expect(created).toBe(201);
  await open(host, '/tr/contacts');
  await expect(host.getByText('Zeynep Kaya: Yeni ilan oluşturdu')).toBeVisible();
  await expect(host.getByText('Bağlı', { exact: true })).toBeVisible();
  await open(host, '/tr/listings/mine');
  await expect(host.getByText('Moda’da sessiz oda')).toBeVisible();

  // Removing the contact ends their access straight away.
  await open(host, '/tr/contacts');
  host.once('dialog', (d) => void d.accept());
  await host.getByRole('button', { name: 'Kaldır' }).click();
  await expect(host.getByText('Henüz yakın eklemediniz.')).toBeVisible();
  await open(contact, '/tr/dashboard');
  await expect(contact.getByRole('heading', { level: 1 })).toHaveText(
    'Henüz bir ev sahibine bağlı değilsiniz',
  );
});
