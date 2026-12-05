import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SettingsLanguage } from '@/components/SettingsLanguage';
import { TextSizeSwitcher } from '@/components/TextSizeSwitcher';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, getTextSize } from '@/lib/api-server';
import { isDemo } from '@/lib/demo';

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  // Settings belong to the signed-in person's own account; contacts have none to change here.
  if (user.role === 'CONTACT' || user.actingFor) return redirect({ href: '/dashboard', locale });
  const t = await getTranslations('settings');
  const td = await getTranslations('dashboard');

  return (
    <div className="shell narrow settings">
      <h1 className="page-title">{t('title')}</h1>

      <section className="card panel" aria-labelledby="s-account">
        <h2 id="s-account">{t('account')}</h2>
        <dl className="settings-list">
          <div>
            <dt>{t('email')}</dt>
            <dd>{user.email}</dd>
          </div>
          <div>
            <dt>{t('accountType')}</dt>
            <dd>{td(`role${user.role}`)}</dd>
          </div>
        </dl>
      </section>

      <section className="card panel" aria-labelledby="s-language">
        <h2 id="s-language">{t('language')}</h2>
        <p className="muted">{t('languageHint')}</p>
        <SettingsLanguage role={user.role} />
      </section>

      <section className="card panel" aria-labelledby="s-text">
        <h2 id="s-text">{t('textSize')}</h2>
        <p className="muted">{t('textSizeHint')}</p>
        <div>
          <TextSizeSwitcher initial={await getTextSize()} labelled />
        </div>
      </section>

      <section className="card panel" aria-labelledby="s-password">
        <h2 id="s-password">{t('password')}</h2>
        <p>{t('passwordBody')}</p>
        {isDemo() && <p className="muted">{t('demoNote')}</p>}
        <div>
          <Link href="/forgot-password" className="btn btn-secondary btn-sm">
            {t('passwordCta')}
          </Link>
        </div>
      </section>
    </div>
  );
}
