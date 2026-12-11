import { notFound } from 'next/navigation';
import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import { ReplyForm } from '@/components/coordinator/ReplyForm';
import { longDate, shortDateTime } from '@/components/listings/format';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

interface ReportView {
  id: string;
  category: string;
  status: string;
  resolutionCode: string | null;
  createdAt: string;
  description: string;
  notes: { id: string; body: string; createdAt: string; fromReporter: boolean }[];
}

export default async function MyReportPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  const res = await serverGet<ReportView>(`/reports/${id}`);
  if (!res.data) notFound();
  const r = res.data;
  const t = await getTranslations('reports');
  const lang = await getLocale();
  const canReply =
    r.status === 'INFO_REQUESTED' &&
    (!user.actingFor || user.actingFor.permissions.includes('EDIT'));

  return (
    <div className="shell narrow mine-page report-page">
      <header className="stack">
        <p>
          <Link href="/reports" className="back-link">
            {t('back')}
          </Link>
        </p>
        <h1 className="page-title">{t(`category.${r.category}` as 'category.OTHER')}</h1>
        <p className="row-wrap">
          <span className="badge" data-report-status={r.status}>
            {t(`status.${r.status}` as 'status.SUBMITTED')}
          </span>
          <span className="muted">
            {t('sentOn', { date: longDate(r.createdAt.slice(0, 10), lang) })}
          </span>
        </p>
        <p>{t(`statusHelp.${r.status}` as 'statusHelp.SUBMITTED')}</p>
        {r.resolutionCode && (
          <p>
            <strong>
              {t('howResolved', {
                resolution: t(`resolution.${r.resolutionCode}` as 'resolution.OTHER'),
              })}
            </strong>
          </p>
        )}
      </header>

      <section className="card panel" aria-labelledby="my-report">
        <h2 id="my-report">{t('yourReport')}</h2>
        <p className="report-text">{r.description}</p>
      </section>

      <section className="card panel" aria-labelledby="my-conversation">
        <h2 id="my-conversation">{t('conversation')}</h2>
        {r.notes.length === 0 ? (
          <p className="muted">{t('noNotes')}</p>
        ) : (
          <ol className="note-list">
            {r.notes.map((n) => (
              <li key={n.id} data-from={n.fromReporter ? 'reporter' : 'coordinator'}>
                <p className="note-meta">
                  <strong>{n.fromReporter ? t('you') : t('coordinator')}</strong>{' '}
                  <span className="muted">{shortDateTime(n.createdAt, lang)}</span>
                </p>
                <p className="report-text">{n.body}</p>
              </li>
            ))}
          </ol>
        )}
        {canReply && <ReplyForm reportId={r.id} />}
      </section>
    </div>
  );
}
