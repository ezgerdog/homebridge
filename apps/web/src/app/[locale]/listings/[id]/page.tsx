import { notFound } from 'next/navigation';
import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import { ACTIVE_STATUSES, type ApplicationSummary } from '@/components/applications/types';
import { BandBadge } from '@/components/listings/BandBadge';
import { explain } from '@/components/listings/explain';
import { longDate, money } from '@/components/listings/format';
import {
  LIFESTYLE_KEYS,
  SOCIAL_KEYS,
  type OwnerListing,
  type PublicListing,
} from '@/components/listings/types';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, getProfileSummary, serverGet } from '@/lib/api-server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function ListingPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (!UUID.test(id)) notFound();
  const res = await serverGet<PublicListing | OwnerListing>(`/listings/${id}`);
  if (!res.data) notFound();
  const l = res.data;
  const isOwner = 'status' in l;
  const ownerName = isOwner ? ((await getProfileSummary())?.displayName ?? '') : '';
  const pub = isOwner ? undefined : (l as PublicListing);

  const t = await getTranslations('detail');
  const ts = await getTranslations('search');
  const tl = await getTranslations('listing');
  const to = await getTranslations('onboarding');
  const lang = await getLocale();
  const match = pub?.match ?? null;
  const ta = await getTranslations('apply');
  const existing = pub
    ? (await serverGet<ApplicationSummary[]>('/applications')).data?.find(
        (a) => a.listingId === l.id && ACTIVE_STATUSES.includes(a.status),
      )
    : undefined;

  const scale = (key: string, value: number | undefined) =>
    value === undefined ? null : (
      <div className="scale-row" key={key}>
        <dt>{tl(`likert.${key}.q` as 'likert.sleepSchedule.q')}</dt>
        <dd>
          <span className="scale-end">{tl(`likert.${key}.low` as 'likert.sleepSchedule.low')}</span>
          <span className="scale" role="img" aria-label={to('likert.point', { value })}>
            {[1, 2, 3, 4, 5].map((n) => (
              <span key={n} data-on={n === value ? '' : undefined} />
            ))}
          </span>
          <span className="scale-end">
            {tl(`likert.${key}.high` as 'likert.sleepSchedule.high')}
          </span>
        </dd>
      </div>
    );

  return (
    <div className="shell listing-page">
      <p>
        <Link href={isOwner ? '/listings/mine' : '/search'} className="back-link">
          {isOwner ? t('backMine') : t('back')}
        </Link>
      </p>
      {isOwner && <p className="notice notice-info">{t('hostPreview')}</p>}

      <header className="listing-head">
        <p className="listing-card-place">
          {l.district}, {l.city}
          {pub?.distanceKm !== null && pub?.distanceKm !== undefined && (
            <span className="muted">
              {' '}
              · {ts('card.distance', { km: pub.distanceKm.toLocaleString(lang) })}
            </span>
          )}
        </p>
        <h1 className="page-title">{l.title}</h1>
        <div className="row-wrap">
          {l.isDemo && <span className="badge badge-demo">{ts('card.demo')}</span>}
          {match?.band && <BandBadge band={match.band} />}
        </div>
      </header>

      <div className="listing-layout">
        <div className="listing-main">
          {l.description && (
            <section className="card panel">
              <p className="listing-description">{l.description}</p>
              <p className="muted">{t('locationNote')}</p>
            </section>
          )}

          <section className="card panel" aria-labelledby="d-room">
            <h2 id="d-room">{t('room')}</h2>
            <ul className="listing-facts">
              <li>{tl(`roomType.${l.roomType}` as 'roomType.SINGLE_ROOM')}</li>
              {l.privateBathroom && <li>{tl('f.privateBathroom')}</li>}
              {l.furnished && <li>{tl('f.furnished')}</li>}
              {l.kitchenAccess && <li>{tl('f.kitchenAccess')}</li>}
              {l.amenities.map((a) => (
                <li key={a}>{tl(`amenity.${a}` as 'amenity.WIFI')}</li>
              ))}
              {l.accessibilityFeatures.map((a) => (
                <li key={a}>{tl(`access.${a}` as 'access.GRAB_RAILS')}</li>
              ))}
            </ul>
          </section>

          <section className="card panel" aria-labelledby="d-household">
            <h2 id="d-household">{t('household')}</h2>
            <dl className="scale-list">
              {LIFESTYLE_KEYS.map((k) => scale(k, l.householdLifestyle[k]))}
              {SOCIAL_KEYS.map((k) => scale(k, l.householdSocial[k]))}
            </dl>
            <ul className="listing-facts">
              <li>{tl(`smoking.${l.smokingInHousehold}`)}</li>
              <li>{l.petsInHousehold ? t('petsYes') : t('petsNo')}</li>
            </ul>
          </section>

          <section className="card panel" aria-labelledby="d-help">
            <h2 id="d-help">{t('help')}</h2>
            {l.assistance.weeklyHours === 0 ? (
              <p>{tl('hours.noneDesc')}</p>
            ) : (
              <>
                <p className="text-lg">{tl('hours.n', { hours: l.assistance.weeklyHours })}</p>
                <ul className="listing-facts">
                  {l.assistance.categories.map((c) => (
                    <li key={c}>
                      <span className="font-bold">{to(`cat.${c}.t` as 'cat.ERRANDS.t')}</span>:{' '}
                      {to(`cat.${c}.d` as 'cat.ERRANDS.d')}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className="card panel" aria-labelledby="d-rules">
            <h2 id="d-rules">{t('rules')}</h2>
            {l.rules.length === 0 ? (
              <p>{t('noRules')}</p>
            ) : (
              <ul className="listing-facts">
                {l.rules.map((r) => (
                  <li key={r.rule}>
                    {to(`rule.${r.rule}` as 'rule.QUIET_AFTER_22')}{' '}
                    <span className={r.mandatory ? 'badge badge-must' : 'muted'}>
                      ({r.mandatory ? t('ruleMust') : t('ruleSoft')})
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="listing-side">
          <section className="card panel" aria-labelledby="d-cost">
            <h2 id="d-cost">{t('cost')}</h2>
            <dl className="cost-table">
              <div>
                <dt>{t('rent')}</dt>
                <dd>{l.rentMonthly !== null ? money(l.rentMonthly, lang) : '—'}</dd>
              </div>
              <div>
                <dt>{t('utilities')}</dt>
                <dd>
                  {l.utilitiesIncluded ? t('utilitiesIncluded') : money(l.utilitiesEstimate, lang)}
                </dd>
              </div>
              {l.otherMonthlyCharges > 0 && (
                <div>
                  <dt>{t('other')}</dt>
                  <dd>{money(l.otherMonthlyCharges, lang)}</dd>
                </div>
              )}
              <div className="cost-total">
                <dt>{t('total')}</dt>
                <dd>{l.totalMonthlyCost !== null ? money(l.totalMonthlyCost, lang) : '—'}</dd>
              </div>
              <div>
                <dt>{t('deposit')}</dt>
                <dd>{money(l.depositAmount, lang)}</dd>
              </div>
            </dl>
            <h3>{t('availability')}</h3>
            <p>
              {l.availableFrom && tl('value.from', { from: longDate(l.availableFrom, lang) })}
              {l.availableTo && ` – ${longDate(l.availableTo, lang)}`}
              <br />
              {l.maxMonths
                ? tl('value.months', { min: l.minMonths, max: l.maxMonths })
                : tl('value.minMonths', { min: l.minMonths })}
            </p>
          </section>

          {pub && (
            <section className="card panel" aria-labelledby="d-match">
              <h2 id="d-match">{t('match')}</h2>
              {!match && <p>{t('notScored')}</p>}
              {match && !match.eligible && (
                <>
                  <p className="font-bold">{t('ineligible')}</p>
                  <ul className="reason-list">
                    {match.ineligibleReasons.map((r) => (
                      <li key={r.code} data-kind="difference">
                        {ts(`ineligible.${r.code}` as 'ineligible.SMOKING_CONFLICT')}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {match?.eligible && match.reasons.length > 0 && (
                <>
                  <h3>{t('whyFit')}</h3>
                  <ul className="reason-list">
                    {match.reasons.map((r) => (
                      <li key={`${r.code}-${r.dimension}`} data-kind="fit">
                        {explain(r, ts, lang)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {match?.eligible && match.differences.length > 0 && (
                <>
                  <h3>{t('differences')}</h3>
                  <ul className="reason-list">
                    {match.differences.map((d) => (
                      <li key={`${d.code}-${d.dimension}`} data-kind="difference">
                        {explain(d, ts, lang)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}

          <section className="card panel" aria-labelledby="d-host">
            <h2 id="d-host">{t('host')}</h2>
            <p className="text-lg font-bold">{pub ? pub.host.firstName : ownerName}</p>
            {pub?.host.householdDescription && <p>{pub.host.householdDescription}</p>}
            {pub?.host.bio && <p className="muted">{pub.host.bio}</p>}
            {pub && pub.host.languages.length > 0 && (
              <p>
                {t('languages')}:{' '}
                {pub.host.languages.map((c) => to(`lang.${c}` as 'lang.tr')).join(', ')}
              </p>
            )}
          </section>

          {pub && (
            <div className="apply-box">
              {existing ? (
                <>
                  <p className="font-bold">{ta('already')}</p>
                  <Link href={`/applications/${existing.id}`} className="btn btn-secondary">
                    {ta('view')}
                  </Link>
                </>
              ) : match && !match.eligible ? null : (
                <Link href={`/listings/${l.id}/apply`} className="btn btn-primary">
                  {ta('cta')}
                </Link>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
