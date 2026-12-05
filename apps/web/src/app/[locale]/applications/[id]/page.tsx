import { notFound } from 'next/navigation';
import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import { ApplicationActions } from '@/components/applications/ApplicationActions';
import { MeetingPanel } from '@/components/applications/MeetingPanel';
import type { ApplicationDetail } from '@/components/applications/types';
import { BandBadge } from '@/components/listings/BandBadge';
import { explain } from '@/components/listings/explain';
import { longDate, money } from '@/components/listings/format';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function ApplicationPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ sent?: string }>;
}) {
  const { locale, id } = await params;
  const { sent } = await searchParams;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (!UUID.test(id)) notFound();
  const res = await serverGet<ApplicationDetail>(`/applications/${id}`);
  if (!res.data) notFound();
  const a = res.data;
  const isHost = a.role === 'HOST';
  const t = await getTranslations('applications');
  const ta = await getTranslations('agreement');
  const tm = await getTranslations(isHost ? 'hostMatch' : 'search');
  const to = await getTranslations('onboarding');
  const lang = await getLocale();
  const name = isHost ? (a.student?.firstName ?? '') : (a.host?.firstName ?? '');
  const hasPhoto = isHost ? a.student?.hasPhoto : a.host?.hasPhoto;
  const help = isHost ? 'statusHelpHost' : 'statusHelpStudent';

  return (
    <div className="shell listing-page application-page">
      <p>
        <Link href="/applications" className="back-link">
          {t('back')}
        </Link>
      </p>
      {sent === '1' && (
        <p className="notice notice-info" role="status">
          {t('sent')}
        </p>
      )}

      <header className="person-head">
        <div className="person-photo" aria-hidden={hasPhoto ? undefined : true}>
          {hasPhoto ? (
            <img
              src={`/api/v1/applications/${a.id}/photo`}
              alt={t('photoAlt', { name })}
              width={88}
              height={88}
            />
          ) : (
            <span>{name.charAt(0).toLocaleUpperCase(lang)}</span>
          )}
        </div>
        <div className="stack-tight">
          <p className="listing-card-place">{isHost ? t('applicant') : t('host')}</p>
          <h1 className="page-title">{name}</h1>
          <p className="muted">
            {t('for', { title: a.listing.title })} ·{' '}
            <Link href={`/listings/${a.listing.id}`}>{t('viewListing')}</Link>
          </p>
          <p>
            <span className="badge" data-app-status={a.status}>
              {t(`status.${a.status}`)}
            </span>{' '}
            {t.has(`${help}.${a.status}`) && (
              <span className="muted">
                {t(`${help}.${a.status}` as 'statusHelpHost.SUBMITTED')}
              </span>
            )}
          </p>
        </div>
      </header>

      <div className="listing-layout">
        <div className="listing-main">
          <section className="card panel" aria-labelledby="a-intro">
            <h2 id="a-intro">{t('intro')}</h2>
            <p className="listing-description">{a.introMessage}</p>
          </section>

          <MeetingPanel
            applicationId={a.id}
            meeting={a.meeting}
            pastMeetings={a.pastMeetings}
            canInvite={a.actions.inviteToMeet}
            canProposeNew={a.actions.proposeNewTime}
          />

          {isHost && a.student && (
            <section className="card panel" aria-labelledby="a-student">
              <h2 id="a-student">{t('about')}</h2>
              <dl className="info-list">
                {a.student.university && (
                  <div>
                    <dt>{t('university')}</dt>
                    <dd>
                      {lang === 'tr' ? a.student.university.nameTr : a.student.university.nameEn}
                    </dd>
                  </div>
                )}
                {a.student.fieldOfStudy && (
                  <div>
                    <dt>{t('field')}</dt>
                    <dd>{a.student.fieldOfStudy}</dd>
                  </div>
                )}
                {a.student.languages.length > 0 && (
                  <div>
                    <dt>{t('languages')}</dt>
                    <dd>
                      {a.student.languages.map((c) => to(`lang.${c}` as 'lang.tr')).join(', ')}
                    </dd>
                  </div>
                )}
              </dl>
              {a.student.bio && <p>{a.student.bio}</p>}
            </section>
          )}
        </div>

        <aside className="listing-side">
          <section className="card panel" aria-labelledby="a-details">
            <h2 id="a-details">{t('details')}</h2>
            <dl className="info-list">
              <div>
                <dt>{t('moveIn')}</dt>
                <dd>{longDate(a.moveIn, lang)}</dd>
              </div>
              <div>
                <dt>{t('months')}</dt>
                <dd>{t('monthsValue', { count: a.desiredMonths })}</dd>
              </div>
              <div>
                <dt>{t('hours')}</dt>
                <dd>{t('hoursValue', { count: a.offeredHours })}</dd>
              </div>
              {a.listing.totalMonthlyCost !== null && (
                <div>
                  <dt>{t('listing')}</dt>
                  <dd>{money(a.listing.totalMonthlyCost, lang)}</dd>
                </div>
              )}
            </dl>
            {a.agreementId && (
              <Link href={`/agreements/${a.agreementId}`} className="btn btn-primary">
                {ta('goToAgreement')}
              </Link>
            )}
            {a.conversationId ? (
              <Link href={`/messages/${a.conversationId}`} className="btn btn-secondary">
                {t('messages')}
              </Link>
            ) : (
              <p className="muted">{t('noConversation')}</p>
            )}
          </section>

          {a.match && (
            <section className="card panel" aria-labelledby="a-match">
              <h2 id="a-match">{t('match')}</h2>
              {a.match.band && <BandBadge band={a.match.band} />}
              {a.match.reasons.length > 0 && (
                <>
                  <h3>{t('whyFit')}</h3>
                  <ul className="reason-list">
                    {a.match.reasons.map((r) => (
                      <li key={`${r.code}-${r.dimension}`} data-kind="fit">
                        {explain(r, tm, lang)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {a.match.differences.length > 0 && (
                <>
                  <h3>{t('differences')}</h3>
                  <ul className="reason-list">
                    {a.match.differences.map((d) => (
                      <li key={`${d.code}-${d.dimension}`} data-kind="difference">
                        {explain(d, tm, lang)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}

          {user.actingFor ? (
            (a.actions.reject || a.actions.offer) && (
              <p className="host-only-note">
                {(await getTranslations('contact'))('hostOnlyNote', {
                  host: user.actingFor.hostName,
                })}
              </p>
            )
          ) : (
            <ApplicationActions id={a.id} actions={a.actions} />
          )}
        </aside>
      </div>
    </div>
  );
}
