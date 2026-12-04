import { DISTRICTS, ROOM_TYPES } from '@homebridge/shared';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ListingCard } from '@/components/listings/ListingCard';
import type { SearchResponse } from '@/components/listings/types';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

const FILTER_KEYS = [
  'district',
  'maxPrice',
  'maxHours',
  'roomType',
  'privateBathroom',
  'sort',
] as const;
type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

/** Student search. The filter form is a plain GET form, so it works before JavaScript loads. */
export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (user.role === 'HOST') return redirect({ href: '/listings/mine', locale });

  const raw = await searchParams;
  const filters: Filters = {};
  for (const key of FILTER_KEYS) {
    const value = raw[key];
    if (typeof value === 'string' && value !== '') filters[key] = value;
  }
  const query = new URLSearchParams(filters as Record<string, string>).toString();
  const res = await serverGet<SearchResponse>(`/listings/search${query ? `?${query}` : ''}`);
  const t = await getTranslations('search');
  const tl = await getTranslations('listing');
  const data = res.data;
  const hiddenReasons = Object.entries(data?.hidden.reasons ?? {})
    .sort((a, b) => b[1] - a[1])
    .map(([code]) => t(`ineligible.${code}` as 'ineligible.SMOKING_CONFLICT'))
    .join(', ');

  return (
    <div className="shell search-page">
      <header className="search-head">
        <h1 className="page-title">{t('title')}</h1>
        <p className="lead muted">{t('lead')}</p>
      </header>

      <div className="search-layout">
        <form method="get" className="card filters" aria-labelledby="filters-title">
          <h2 id="filters-title">{t('filters')}</h2>
          <div className="field">
            <label htmlFor="q-district">{t('district')}</label>
            <select
              id="q-district"
              name="district"
              className="select"
              defaultValue={filters.district ?? ''}
            >
              <option value="">{t('anyDistrict')}</option>
              {DISTRICTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="q-maxPrice">{t('maxPrice')}</label>
            <input
              id="q-maxPrice"
              name="maxPrice"
              type="number"
              inputMode="numeric"
              min={0}
              step={500}
              className="input"
              defaultValue={filters.maxPrice ?? ''}
            />
          </div>
          <div className="field">
            <label htmlFor="q-maxHours">{t('maxHours')}</label>
            <select
              id="q-maxHours"
              name="maxHours"
              className="select"
              defaultValue={filters.maxHours ?? ''}
            >
              <option value="">{t('anyHours')}</option>
              <option value="0">{t('noHelp')}</option>
              {[2, 4, 6].map((h) => (
                <option key={h} value={h}>
                  {t('upTo', { hours: h })}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="q-roomType">{t('roomType')}</label>
            <select
              id="q-roomType"
              name="roomType"
              className="select"
              defaultValue={filters.roomType ?? ''}
            >
              <option value="">{t('anyRoom')}</option>
              {ROOM_TYPES.map((r) => (
                <option key={r} value={r}>
                  {tl(`roomType.${r}`)}
                </option>
              ))}
            </select>
          </div>
          <label className="check">
            <input
              type="checkbox"
              name="privateBathroom"
              value="true"
              defaultChecked={filters.privateBathroom === 'true'}
            />
            <span>{t('privateBathroom')}</span>
          </label>
          <div className="field">
            <label htmlFor="q-sort">{t('sort')}</label>
            <select
              id="q-sort"
              name="sort"
              className="select"
              defaultValue={filters.sort ?? 'best'}
            >
              <option value="best">{t('sortBest')}</option>
              <option value="price">{t('sortPrice')}</option>
              <option value="newest">{t('sortNewest')}</option>
            </select>
          </div>
          <button type="submit" className="btn btn-primary">
            {t('apply')}
          </button>
          {query && (
            <Link href="/search" className="btn btn-ghost btn-sm">
              {t('clear')}
            </Link>
          )}
        </form>

        <section className="results" aria-labelledby="results-count">
          <p id="results-count" className="results-count" role="status">
            {t('count', { count: data?.results.length ?? 0 })}
          </p>
          {data && !data.profileComplete && (
            <div className="notice notice-info">
              <p>
                {t('profileIncomplete')} <Link href="/onboarding">{t('completeCta')}</Link>
              </p>
            </div>
          )}
          {data && data.hidden.total > 0 && (
            <p className="muted hidden-note">
              {t('hidden', { count: data.hidden.total, reasons: hiddenReasons })}
            </p>
          )}
          {data && data.results.length === 0 && <p className="empty-state">{t('empty')}</p>}
          <div className="results-list">
            {data?.results.map((l) => (
              <ListingCard key={l.id} listing={l} />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
