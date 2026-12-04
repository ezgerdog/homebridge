import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { Link } from '@/i18n/navigation';
import { getCurrentUser, getProfileSummary } from '@/lib/api-server';
import { AccountMenu } from './AccountMenu';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Logo } from './Logo';
import { TextSizeSwitcher, type TextSize } from './TextSizeSwitcher';

export async function SiteHeader({ textSize }: { textSize: TextSize }) {
  const t = await getTranslations('nav');
  const user = await getCurrentUser();
  const profile = user ? await getProfileSummary() : undefined;
  const name = user ? (profile?.displayName ?? user.email) : undefined;
  return (
    <header className="site-header">
      <div className="shell">
        <Link href="/" className="brand" aria-label={t('home')}>
          <Logo />
          <span>Porchlight</span>
        </Link>
        <nav className="site-nav" aria-label="Main">
          {!user && (
            <>
              <Link href="/login" className="btn btn-ghost btn-sm">
                {t('login')}
              </Link>
              <Link href="/register" className="btn btn-primary btn-sm">
                {t('register')}
              </Link>
            </>
          )}
          <TextSizeSwitcher initial={textSize} />
          <Suspense>
            <LanguageSwitcher />
          </Suspense>
          {user && name && (
            <AccountMenu
              name={name}
              photoUrl={profile?.photoUrl ?? null}
              matchesHref={user.role === 'HOST' ? '/listings/mine' : '/search'}
              labels={{
                account: t('account'),
                dashboard: t('dashboard'),
                profile: t('profile'),
                matches: user.role === 'HOST' ? t('myListings') : t('search'),
                settings: t('settings'),
                logout: t('logout'),
              }}
            />
          )}
        </nav>
      </div>
    </header>
  );
}

export async function SiteFooter() {
  const t = await getTranslations('common');
  return (
    <footer className="site-footer">
      <div className="shell">
        <p>{t('demo')}</p>
      </div>
    </footer>
  );
}
