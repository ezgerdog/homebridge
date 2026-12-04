import { defineRouting } from 'next-intl/routing';

/** ADR-0002: English and Turkish, with locale-prefixed URLs (/en/…, /tr/…). */
export const routing = defineRouting({
  locales: ['en', 'tr'],
  defaultLocale: 'en',
  localePrefix: 'always',
});

export type AppLocale = (typeof routing.locales)[number];
