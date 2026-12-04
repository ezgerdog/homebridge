import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { BandBadge } from './BandBadge';
import { explain } from './explain';
import { longDate, money } from './format';
import type { ListingCardData } from './types';

export async function ListingCard({ listing }: { listing: ListingCardData }) {
  const t = await getTranslations('search');
  const tl = await getTranslations('listing');
  const locale = await getLocale();
  const reasons = listing.match?.reasons ?? [];
  const differences = listing.match?.differences ?? [];
  const titleId = `listing-${listing.id}`;

  return (
    <article className="listing-card card" aria-labelledby={titleId}>
      <div className="listing-card-head">
        <p className="listing-card-place">
          {listing.district}
          {listing.distanceKm !== null && (
            <span className="muted">
              {' '}
              · {t('card.distance', { km: listing.distanceKm.toLocaleString(locale) })}
            </span>
          )}
        </p>
        {listing.isDemo && <span className="badge badge-demo">{t('card.demo')}</span>}
      </div>
      <h2 className="listing-card-title" id={titleId}>
        <Link href={`/listings/${listing.id}`}>{listing.title}</Link>
      </h2>
      {listing.match?.band && <BandBadge band={listing.match.band} />}
      <p className="listing-card-price">
        {listing.totalMonthlyCost !== null && (
          <strong>{t('card.perMonth', { amount: money(listing.totalMonthlyCost, locale) })}</strong>
        )}{' '}
        <span className="muted">
          {listing.utilitiesIncluded ? t('card.utilitiesIncluded') : t('card.utilitiesEstimated')}
        </span>
      </p>
      <ul className="listing-facts">
        <li>
          {tl(`roomType.${listing.roomType}` as 'roomType.SINGLE_ROOM')}
          {listing.privateBathroom
            ? `, ${t('card.privateBathroom').toLocaleLowerCase(locale)}`
            : ''}
        </li>
        <li>
          {listing.assistance.weeklyHours === 0
            ? t('card.noHelp')
            : t('card.help', { hours: listing.assistance.weeklyHours })}
        </li>
        {listing.availableFrom && (
          <li>{t('card.from', { date: longDate(listing.availableFrom, locale) })}</li>
        )}
        <li>{t('card.host', { name: listing.hostFirstName })}</li>
      </ul>
      {(reasons.length > 0 || differences.length > 0) && (
        <ul className="reason-list">
          {reasons.map((r) => (
            <li key={`r-${r.code}-${r.dimension}`} data-kind="fit">
              {explain(r, t, locale)}
            </li>
          ))}
          {differences.map((d) => (
            <li key={`d-${d.code}-${d.dimension}`} data-kind="difference">
              {explain(d, t, locale)}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
