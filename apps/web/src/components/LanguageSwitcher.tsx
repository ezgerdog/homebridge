'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { usePathname, useRouter } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

const NAMES: Record<string, string> = { en: 'English', tr: 'Türkçe' };

/** Each language is named in itself and marked with its own `lang`, so screen readers pronounce it correctly. */
export function LanguageSwitcher() {
  const t = useTranslations('common');
  const locale = useLocale();
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();

  return (
    <div role="group" aria-label={t('language')} className="seg">
      {routing.locales.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === locale}
          onClick={() => {
            const query = search.toString();
            router.replace(query ? `${pathname}?${query}` : pathname, { locale: l });
          }}
        >
          {NAMES[l]}
        </button>
      ))}
    </div>
  );
}
