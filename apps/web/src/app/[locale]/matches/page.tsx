import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, getProfileSummary } from '@/lib/api-server';

/** Placeholder until matching ships (R8): explains what will appear and what to do now. */
export default async function MatchesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  const profile = await getProfileSummary();
  const t = await getTranslations('matches');
  const ready = Boolean(profile?.onboardingCompletedAt);

  return (
    <div className="shell narrow auth-page">
      <section className="card form-card" aria-labelledby="matches-title">
        <h1 className="page-title" id="matches-title">
          {t('title')}
        </h1>
        <p>{user.role === 'HOST' ? t('hostBody') : t('studentBody')}</p>
        <p className="notice notice-info">{t('soon')}</p>
        {ready ? (
          <p className="muted">{t('profileDone')}</p>
        ) : (
          <div>
            <Link href="/onboarding" className="btn btn-primary">
              {t('completeFirst')}
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
