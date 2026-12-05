import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import { ListingActions } from '@/components/listings/ListingActions';
import { money } from '@/components/listings/format';
import type { OwnerListing } from '@/components/listings/types';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

const NOTE: Partial<
  Record<OwnerListing['status'], 'publishedNote' | 'pendingNote' | 'pausedNote' | 'draftNote'>
> = {
  PUBLISHED: 'publishedNote',
  PENDING_REVIEW: 'pendingNote',
  PAUSED: 'pausedNote',
  DRAFT: 'draftNote',
};

export default async function MyListingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ published?: string }>;
}) {
  const { locale } = await params;
  const { published } = await searchParams;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (user.role !== 'HOST') return redirect({ href: '/search', locale });
  const listings = (await serverGet<OwnerListing[]>('/listings/mine')).data ?? [];
  const t = await getTranslations('listing');
  const lang = await getLocale();

  return (
    <div className="shell narrow mine-page">
      {published === '1' && (
        <p className="notice notice-info" role="status">
          {t('mine.published')}
        </p>
      )}
      <header className="stack">
        <h1 className="page-title">{t('mine.title')}</h1>
        <p className="lead muted">{t('mine.lead')}</p>
        <div>
          <Link href="/listings/new" className="btn btn-primary">
            {t('mine.new')}
          </Link>
        </div>
      </header>

      {listings.length === 0 ? (
        <p className="empty-state">{t('mine.empty')}</p>
      ) : (
        <ul className="mine-list">
          {listings.map((l) => {
            const note = NOTE[l.status];
            return (
              <li key={l.id} className="card mine-item">
                <div className="mine-item-head">
                  <h2>{l.title}</h2>
                  <span className="badge" data-status={l.status}>
                    {t(`status.${l.status}`)}
                  </span>
                </div>
                <p className="muted">
                  {l.district}
                  {l.totalMonthlyCost !== null &&
                    ` · ${t('mine.perMonth', { amount: money(l.totalMonthlyCost, lang) })}`}
                </p>
                {note && <p>{t(`mine.${note}`)}</p>}
                <div className="row-wrap">
                  <Link
                    href={{
                      pathname: `/listings/${l.id}/edit`,
                      query: { step: String(Math.min(l.formStep, 4) + 1) },
                    }}
                    className="btn btn-primary btn-sm"
                  >
                    {l.status === 'DRAFT' ? t('mine.continue') : t('mine.edit')}
                  </Link>
                  {l.status !== 'DRAFT' && (
                    <Link href={`/listings/${l.id}`} className="btn btn-secondary btn-sm">
                      {t('mine.preview')}
                    </Link>
                  )}
                  <ListingActions id={l.id} status={l.status} canRemove={!user.actingFor} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
