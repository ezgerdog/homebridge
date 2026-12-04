'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { usePathname, useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';

/** Saves the account language (used for emails) and switches the site to it. */
export function SettingsLanguage({ role }: { role: 'STUDENT' | 'HOST' | 'ADMIN' }) {
  const t = useTranslations('settings');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  async function choose(next: 'en' | 'tr') {
    if (next === locale) return;
    setBusy(true);
    if (role !== 'ADMIN') {
      await api(`/profiles/me/${role === 'HOST' ? 'host' : 'student'}`, {
        method: 'PATCH',
        body: { locale: next },
      });
    }
    setBusy(false);
    setSaved(true);
    router.replace(pathname, { locale: next });
  }

  return (
    <div>
      <div className="seg" role="group" aria-label={t('language')}>
        {(['tr', 'en'] as const).map((l) => (
          <button
            key={l}
            type="button"
            lang={l}
            aria-pressed={locale === l}
            disabled={busy}
            onClick={() => void choose(l)}
          >
            {l === 'tr' ? 'Türkçe' : 'English'}
          </button>
        ))}
      </div>
      <p role="status" aria-live="polite" className="photo-status">
        {saved ? t('languageSaved') : ''}
      </p>
    </div>
  );
}
