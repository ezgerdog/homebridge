import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { serverGet, type Me } from '@/lib/api-server';

interface Profile {
  role: 'STUDENT' | 'HOST';
  displayName: string;
  missingForOnboarding: string[];
  onboardingCompletedAt: string | null;
}

export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ welcome?: string }>;
}) {
  const { locale } = await params;
  const { welcome } = await searchParams;
  setRequestLocale(locale);

  const me = await serverGet<{ user: Me }>('/auth/me');
  if (me.status === 401 || !me.data) redirect({ href: '/login', locale });
  const user = (me.data as { user: Me }).user;
  const profile = (await serverGet<Profile>('/profiles/me')).data;

  const t = await getTranslations('dashboard');
  const missing = profile?.missingForOnboarding ?? [];

  return (
    <div className="shell dashboard">
      {welcome === '1' && (
        <p className="notice notice-info" role="status">
          {t('welcome')}
        </p>
      )}
      <header className="stack">
        <h1 className="page-title">{t('greeting', { name: profile?.displayName ?? '' })}</h1>
        <p className="lead muted">{user.role === 'HOST' ? t('hostLead') : t('studentLead')}</p>
      </header>

      <div className="dashboard-grid">
        <section className="card panel" aria-labelledby="account">
          <h2 id="account">{t('accountType')}</h2>
          <p className="text-lg">{t(`role${user.role}`)}</p>
          {user.emailVerified && <span className="badge badge-verified">{t('emailVerified')}</span>}
        </section>

        <section className="card panel" aria-labelledby="profile">
          <h2 id="profile">{t('profileTitle')}</h2>
          {missing.length === 0 ? (
            <p>{profile?.onboardingCompletedAt ? t('profileDone') : t('profileComplete')}</p>
          ) : (
            <>
              <p>{t('profileMissing')}</p>
              <ul className="missing-list">
                {missing.map((field) => (
                  <li key={field}>{t(`fields.${field}` as 'fields.budget')}</li>
                ))}
              </ul>
            </>
          )}
          <div>
            <Link
              href="/onboarding"
              className={profile?.onboardingCompletedAt ? 'btn btn-secondary' : 'btn btn-primary'}
            >
              {profile?.onboardingCompletedAt ? t('editCta') : t('completeCta')}
            </Link>
          </div>
        </section>

        {user.role === 'HOST' ? (
          <section className="card panel" aria-labelledby="listings">
            <h2 id="listings">{t('listingsTitle')}</h2>
            <p>{t('listingsBody')}</p>
            <div className="row-wrap">
              <Link href="/listings/mine" className="btn btn-primary">
                {t('listingsCta')}
              </Link>
            </div>
          </section>
        ) : (
          <section className="card panel" aria-labelledby="search">
            <h2 id="search">{t('searchTitle')}</h2>
            <p>{t('searchBody')}</p>
            <div>
              <Link href="/search" className="btn btn-primary">
                {t('searchCta')}
              </Link>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
