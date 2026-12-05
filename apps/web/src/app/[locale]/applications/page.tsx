import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import type { ApplicationSummary } from '@/components/applications/types';
import { longDate } from '@/components/listings/format';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

export default async function ApplicationsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  const isHost = user.role === 'HOST';
  const list = (await serverGet<ApplicationSummary[]>('/applications')).data ?? [];
  const t = await getTranslations('applications');
  const lang = await getLocale();

  return (
    <div className="shell narrow mine-page">
      <header className="stack">
        <h1 className="page-title">{isHost ? t('titleHost') : t('titleStudent')}</h1>
        <p className="lead muted">{isHost ? t('leadHost') : t('leadStudent')}</p>
      </header>
      {list.length === 0 ? (
        <div className="empty-state">
          <p>{t('empty')}</p>
          {!isHost && (
            <p>
              <Link href="/search">{t('emptyStudentCta')}</Link>
            </p>
          )}
        </div>
      ) : (
        <ul className="mine-list">
          {list.map((a) => {
            const help = isHost ? 'statusHelpHost' : 'statusHelpStudent';
            return (
              <li key={a.id} className="card mine-item app-item">
                <div className="mine-item-head">
                  <h2>
                    <Link href={`/applications/${a.id}`} className="stretched">
                      {isHost ? a.otherName : a.listingTitle}
                    </Link>
                  </h2>
                  <span className="badge" data-app-status={a.status}>
                    {t(`status.${a.status}`)}
                  </span>
                </div>
                <p className="muted">
                  {isHost
                    ? [a.listingTitle, a.university].filter(Boolean).join(' · ')
                    : [a.listingDistrict, a.otherName].filter(Boolean).join(' · ')}
                  {' · '}
                  {t('sentOn', { date: longDate(a.submittedAt.slice(0, 10), lang) })}
                </p>
                {t.has(`${help}.${a.status}`) && (
                  <p>{t(`${help}.${a.status}` as 'statusHelpHost.SUBMITTED')}</p>
                )}
                {a.unread > 0 && <p className="unread-note">{t('unread', { count: a.unread })}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
