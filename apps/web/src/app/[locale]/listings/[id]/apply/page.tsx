import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ApplyForm } from '@/components/applications/ApplyForm';
import { ACTIVE_STATUSES, type ApplicationSummary } from '@/components/applications/types';
import type { PublicListing } from '@/components/listings/types';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function ApplyPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (user.role !== 'STUDENT' || !UUID.test(id)) notFound();
  const [listing, profile, mine] = await Promise.all([
    serverGet<PublicListing>(`/listings/${id}`),
    serverGet<{
      dates: { moveIn: string; desiredMonths: number } | null;
      onboardingCompletedAt: string | null;
    }>('/profiles/me'),
    serverGet<ApplicationSummary[]>('/applications'),
  ]);
  if (!listing.data) notFound();
  const existing = mine.data?.find((a) => a.listingId === id && ACTIVE_STATUSES.includes(a.status));
  if (existing) return redirect({ href: `/applications/${existing.id}`, locale });
  const t = await getTranslations('apply');
  const l = listing.data;

  return (
    <div className="shell narrow apply-page">
      <p>
        <Link href={`/listings/${id}`} className="back-link">
          {l.title}
        </Link>
      </p>
      <section className="card form-card" aria-labelledby="apply-title">
        <h1 className="page-title" id="apply-title">
          {t('title', { title: l.title })}
        </h1>
        <p className="lead muted">{t('lead')}</p>
        {profile.data?.onboardingCompletedAt ? (
          <ApplyForm
            listingId={id}
            requestedHours={l.assistance.weeklyHours}
            defaults={{
              moveIn: profile.data.dates?.moveIn ?? l.availableFrom ?? '',
              desiredMonths: profile.data.dates?.desiredMonths ?? l.minMonths,
            }}
          />
        ) : (
          <p className="notice notice-info">
            {t('profileFirst')} <Link href="/onboarding">→</Link>
          </p>
        )}
      </section>
    </div>
  );
}
