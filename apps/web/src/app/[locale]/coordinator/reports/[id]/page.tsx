import type { ReportSeverity } from '@homebridge/shared';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import { ReportActions } from '@/components/coordinator/ReportActions';
import { longDate, shortDateTime } from '@/components/listings/format';
import { Link } from '@/i18n/navigation';
import { serverGet } from '@/lib/api-server';
import { requireCoordinator } from '@/lib/coordinator';

interface Detail {
  id: string;
  category: string;
  severity: ReportSeverity;
  status: string;
  subjectType: string;
  description: string;
  resolutionCode: string | null;
  createdAt: string;
  reporter: { name: string | null; role: string; email: string };
  assignedToMe: boolean;
  assigneeEmail: string | null;
  fromCheckIn: boolean;
  allowedTransitions: string[];
  subject: {
    user?: { name: string | null; role: string } | null;
    message?: { body: string; sender: string | null; createdAt: string } | null;
    stay?: {
      status: string;
      moveInDate: string;
      plannedEndDate: string;
      listingTitle: string;
      hostName: string;
      studentName: string;
    } | null;
  };
  notes: {
    id: string;
    body: string;
    visibleToReporter: boolean;
    byReporter: boolean;
    author: string | null;
    createdAt: string;
  }[];
  history: {
    from: string | null;
    to: string;
    reason: string | null;
    actor: string | null;
    at: string;
  }[];
}

export default async function ReportPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  await requireCoordinator(locale);
  const res = await serverGet<Detail>(`/coordinator/reports/${id}`);
  if (!res.data) notFound();
  const r = res.data;
  const t = await getTranslations('coordinator');
  const tr = await getTranslations('reports');
  const lang = await getLocale();
  const status = (s: string) => t(`status.${s}` as 'status.SUBMITTED');

  return (
    <div className="shell console-page report-page">
      <header className="stack">
        <p>
          <Link href="/coordinator/reports" className="back-link">
            {t('report.back')}
          </Link>
        </p>
        <h1 className="page-title">{tr(`category.${r.category}` as 'category.OTHER')}</h1>
        <p className="row-wrap">
          <span className="badge" data-severity={r.severity}>
            {t(`severity.${r.severity}`)}
          </span>
          <span className="badge" data-report-status={r.status}>
            {status(r.status)}
          </span>
          {r.fromCheckIn && <span className="badge">{t('reports.fromCheckIn')}</span>}
        </p>
        {r.severity === 'URGENT' && <p className="notice notice-safety">{t('urgentNote')}</p>}
      </header>

      <div className="report-layout">
        <div className="report-main">
          <section className="card panel" aria-labelledby="r-desc">
            <h2 id="r-desc">{t('report.description')}</h2>
            <p className="report-text">{r.description}</p>
            <dl className="info-list">
              <div>
                <dt>{t('report.reporter')}</dt>
                <dd>
                  {t('reports.from', {
                    role: t(`role.${r.reporter.role}` as 'role.STUDENT'),
                    name: r.reporter.name ?? '—',
                  })}{' '}
                  <a href={`mailto:${r.reporter.email}`}>{r.reporter.email}</a>
                </dd>
              </div>
              <div>
                <dt>{t('report.created')}</dt>
                <dd>{shortDateTime(r.createdAt, lang)}</dd>
              </div>
              {r.resolutionCode && (
                <div>
                  <dt>{t('report.resolution')}</dt>
                  <dd>{tr(`resolution.${r.resolutionCode}` as 'resolution.OTHER')}</dd>
                </div>
              )}
            </dl>
          </section>

          {r.subject.stay && (
            <section className="card panel" aria-labelledby="r-stay">
              <h2 id="r-stay">{t('report.stay')}</h2>
              <p>
                {t('report.stayLine', {
                  host: r.subject.stay.hostName,
                  student: r.subject.stay.studentName,
                  listing: r.subject.stay.listingTitle,
                })}
              </p>
              <p className="muted">
                {t('report.stayDates', {
                  from: longDate(r.subject.stay.moveInDate, lang),
                  to: longDate(r.subject.stay.plannedEndDate, lang),
                })}
              </p>
            </section>
          )}
          {r.subject.message && (
            <section className="card panel" aria-labelledby="r-msg">
              <h2 id="r-msg">{t('report.message')}</h2>
              <blockquote className="report-quote">{r.subject.message.body}</blockquote>
              <p className="muted">
                {t('report.messageFrom', { name: r.subject.message.sender ?? '—' })} ·{' '}
                {shortDateTime(r.subject.message.createdAt, lang)}
              </p>
            </section>
          )}
          {r.subject.user && (
            <section className="card panel" aria-labelledby="r-user">
              <h2 id="r-user">{t('report.person')}</h2>
              <p>
                {r.subject.user.name ?? '—'} · {t(`role.${r.subject.user.role}` as 'role.STUDENT')}
              </p>
            </section>
          )}

          <section className="card panel" aria-labelledby="r-notes">
            <h2 id="r-notes">{t('report.notes')}</h2>
            {r.notes.length === 0 ? (
              <p className="muted">{t('report.noNotes')}</p>
            ) : (
              <ol className="note-list">
                {r.notes.map((n) => (
                  <li key={n.id} data-from={n.byReporter ? 'reporter' : 'coordinator'}>
                    <p className="note-meta">
                      <strong>{n.author ?? '—'}</strong>{' '}
                      <span className="badge">
                        {n.byReporter
                          ? t('report.byReporter')
                          : n.visibleToReporter
                            ? t('report.shared')
                            : t('report.internal')}
                      </span>{' '}
                      <span className="muted">{shortDateTime(n.createdAt, lang)}</span>
                    </p>
                    <p className="report-text">{n.body}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="card panel" aria-labelledby="r-history">
            <h2 id="r-history">{t('report.history')}</h2>
            <ol className="activity-list">
              {r.history.map((h) => (
                <li key={`${h.at}-${h.to}`}>
                  {h.from
                    ? t('report.historyRow', { from: status(h.from), to: status(h.to) })
                    : status(h.to)}
                  {h.actor && ` · ${h.actor}`}{' '}
                  <span className="muted">· {shortDateTime(h.at, lang)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="report-side">
          <ReportActions
            reportId={r.id}
            status={r.status}
            severity={r.severity}
            assignedToMe={r.assignedToMe}
            allowed={r.allowedTransitions}
          />
        </aside>
      </div>
    </div>
  );
}
