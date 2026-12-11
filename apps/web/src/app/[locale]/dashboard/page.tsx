import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CheckInCard, type DueCheckIn } from '@/components/coordinator/CheckInCard';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, isCoordinator, serverGet } from '@/lib/api-server';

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

  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  const t = await getTranslations('dashboard');

  // A trusted-contact account that isn't helping anyone (yet, or any more).
  if (user.role === 'CONTACT') {
    return (
      <div className="shell narrow dashboard">
        <section className="card panel" aria-labelledby="no-host">
          <h1 className="page-title" id="no-host">
            {t('noHostTitle')}
          </h1>
          <p>{t('noHostBody')}</p>
        </section>
      </div>
    );
  }
  if (isCoordinator(user)) return redirect({ href: '/coordinator', locale });
  if (user.role === 'ADMIN') {
    return (
      <div className="shell narrow dashboard">
        <section className="card panel" aria-labelledby="account">
          <h1 className="page-title" id="account">
            {t('accountType')}
          </h1>
          <p className="text-lg">{t('roleADMIN')}</p>
        </section>
      </div>
    );
  }
  const acting = user.actingFor;
  const profile = (await serverGet<Profile>('/profiles/me')).data;
  // "How is it going?" (ADR-0014); a trusted contact can answer for the host only with EDIT.
  const canAnswer = !acting || acting.permissions.includes('EDIT');
  const checkIns = canAnswer ? ((await serverGet<DueCheckIn[]>('/check-ins')).data ?? []) : [];

  const missing = profile?.missingForOnboarding ?? [];

  return (
    <div className="shell dashboard">
      {welcome === '1' && (
        <p className="notice notice-info" role="status">
          {t('welcome')}
        </p>
      )}
      <header className="stack">
        <h1 className="page-title">
          {t('greeting', { name: acting ? acting.contactName : (profile?.displayName ?? '') })}
        </h1>
        <p className="lead muted">
          {acting
            ? t('contactLead', { host: acting.hostName })
            : user.role === 'HOST'
              ? t('hostLead')
              : t('studentLead')}
        </p>
      </header>

      {checkIns.map((c) => (
        <CheckInCard key={c.id} checkIn={c} />
      ))}

      <div className="dashboard-grid">
        <section className="card panel" aria-labelledby="account">
          <h2 id="account">{t('accountType')}</h2>
          <p className="text-lg">{t(`role${user.accountRole}` as 'roleHOST')}</p>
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
        ) : null}
        {user.role === 'HOST' && !acting && (
          <section className="card panel" aria-labelledby="contacts">
            <h2 id="contacts">{t('contactsTitle')}</h2>
            <p>{t('contactsBody')}</p>
            <div>
              <Link href="/contacts" className="btn btn-secondary">
                {t('contactsCta')}
              </Link>
            </div>
          </section>
        )}
        {user.role === 'STUDENT' && (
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
