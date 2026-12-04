import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { serverGet, type Me } from '@/lib/api-server';

interface Profile {
  role: 'STUDENT' | 'HOST';
  displayName: string;
  missingForOnboarding: string[];
  onboardingCompletedAt: string | null;
}

export default async function DashboardPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const me = await serverGet<{ user: Me }>('/auth/me');
  if (me.status === 401 || !me.data) redirect({ href: '/login', locale });
  const user = (me.data as { user: Me }).user;
  const profile = (await serverGet<Profile>('/profiles/me')).data;

  const t = await getTranslations('dashboard');
  const missing = profile?.missingForOnboarding ?? [];

  return (
    <div className="shell dashboard">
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
            <p>{t('profileComplete')}</p>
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
          <p className="muted">{t('nextSteps')}</p>
        </section>
      </div>
    </div>
  );
}
