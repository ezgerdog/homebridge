import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { Link } from '@/i18n/navigation';
import { getCurrentUser, getProfileSummary, serverGet } from '@/lib/api-server';
import { AccountMenu, type AccountMenuItem } from './AccountMenu';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Logo } from './Logo';
import { TextSizeSwitcher, type TextSize } from './TextSizeSwitcher';

export async function SiteHeader({ textSize }: { textSize: TextSize }) {
  const t = await getTranslations('nav');
  const user = await getCurrentUser();
  const acting = user?.actingFor;
  const profile = user && user.role !== 'CONTACT' ? await getProfileSummary() : undefined;
  const name = user ? (acting?.contactName ?? profile?.displayName ?? user.email) : undefined;
  const activity =
    user && (user.role === 'HOST' || user.role === 'STUDENT')
      ? (
          await serverGet<{
            unreadMessages: number;
            applicationsToReview: number;
            meetingsToAnswer: number;
          }>('/me/activity')
        ).data
      : undefined;
  const counts = {
    messages: activity?.unreadMessages ?? 0,
    applications: (activity?.applicationsToReview ?? 0) + (activity?.meetingsToAnswer ?? 0),
  };
  const items: AccountMenuItem[] = [{ href: '/dashboard', label: t('dashboard') }];
  if (user?.role === 'STUDENT' || user?.role === 'HOST') {
    const canEdit = !acting || acting.permissions.includes('EDIT');
    const canMessage = !acting || acting.permissions.includes('MESSAGE');
    if (canEdit) items.push({ href: '/onboarding', label: t('profile') });
    items.push(
      user.role === 'HOST'
        ? { href: '/listings/mine', label: t('myListings') }
        : { href: '/search', label: t('search') },
      {
        href: '/applications',
        label: user.role === 'HOST' ? t('applicationsHost') : t('applicationsStudent'),
        count: counts.applications,
      },
    );
    if (canMessage) items.push({ href: '/messages', label: t('messages'), count: counts.messages });
    // Contacts and settings belong to the host's own account, not to someone helping them.
    if (user.role === 'HOST' && !acting) items.push({ href: '/contacts', label: t('contacts') });
    if (!acting) items.push({ href: '/settings', label: t('settings') });
  }
  const tc = await getTranslations('contact');
  return (
    <>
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
                photoUrl={acting ? null : (profile?.photoUrl ?? null)}
                pendingTotal={counts.messages + counts.applications}
                items={items}
                labels={{
                  pending: t('unread', { count: counts.messages + counts.applications }),
                  account: t('account'),
                  logout: t('logout'),
                }}
              />
            )}
          </nav>
        </div>
      </header>
      {acting && (
        <p className="acting-banner" role="note">
          <strong>{tc('banner', { host: acting.hostName })}</strong>{' '}
          <span>
            {tc('bannerPermissions', {
              list:
                acting.permissions.length > 0
                  ? acting.permissions.map((p) => tc(`permissionShort.${p}`)).join(', ')
                  : tc('bannerViewOnly'),
            })}
          </span>
        </p>
      )}
    </>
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
