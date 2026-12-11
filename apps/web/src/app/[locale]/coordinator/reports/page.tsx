import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import { ViewTabs } from '@/components/coordinator/ViewTabs';
import { longDate } from '@/components/listings/format';
import { Link } from '@/i18n/navigation';
import { serverGet } from '@/lib/api-server';
import { requireCoordinator, type Overview } from '@/lib/coordinator';

interface QueueItem {
  id: string;
  category: string;
  severity: string;
  status: string;
  subjectType: string;
  createdAt: string;
  reporterName: string | null;
  reporterRole: string;
  assignedToMe: boolean;
  assigneeEmail: string | null;
  fromCheckIn: boolean;
}

const VIEWS = ['open', 'mine', 'closed'] as const;

export default async function QueuePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireCoordinator(locale);
  const requested = (await searchParams).view;
  const view = VIEWS.find((v) => v === requested) ?? 'open';
  const t = await getTranslations('coordinator');
  const tr = await getTranslations('reports');
  const lang = await getLocale();
  const [list, overview] = await Promise.all([
    serverGet<QueueItem[]>(`/coordinator/reports?view=${view}`),
    serverGet<Overview>('/coordinator/overview'),
  ]);
  const items = list.data ?? [];
  const o = overview.data;

  return (
    <div className="shell console-page">
      <header className="stack">
        <p>
          <Link href="/coordinator" className="back-link">
            {t('title')}
          </Link>
        </p>
        <h1 className="page-title">{t('reports.title')}</h1>
        <p className="lead muted">{t('reports.lead')}</p>
      </header>
      <ViewTabs
        label={t('reports.title')}
        base="/coordinator/reports"
        current={view}
        views={VIEWS.map((v) => ({
          key: v,
          label: t(`reports.views.${v}`),
          ...(v === 'mine' && o ? { count: o.myReports } : {}),
        }))}
      />
      {items.length === 0 ? (
        <p className="empty-state">{t('reports.empty')}</p>
      ) : (
        <ul className="mine-list">
          {items.map((r) => (
            <li
              key={r.id}
              className="card mine-item app-item queue-item"
              data-severity={r.severity}
            >
              <div className="mine-item-head">
                <h2>
                  <Link href={`/coordinator/reports/${r.id}`} className="stretched">
                    {tr(`category.${r.category}` as 'category.OTHER')}
                  </Link>
                </h2>
                <span className="row-wrap">
                  <span className="badge" data-severity={r.severity}>
                    {t(`severity.${r.severity}` as 'severity.NORMAL')}
                  </span>
                  <span className="badge" data-report-status={r.status}>
                    {t(`status.${r.status}` as 'status.SUBMITTED')}
                  </span>
                </span>
              </div>
              <p className="muted">
                {t('reports.from', {
                  role: t(`role.${r.reporterRole}` as 'role.STUDENT'),
                  name: r.reporterName ?? '—',
                })}
                {' · '}
                {t(`subjectType.${r.subjectType}` as 'subjectType.STAY')}
                {r.fromCheckIn && ` · ${t('reports.fromCheckIn')}`}
                {' · '}
                {t('reports.waitingSince', { date: longDate(r.createdAt.slice(0, 10), lang) })}
              </p>
              <p>
                {r.assignedToMe
                  ? t('reports.assignedToMe')
                  : r.assigneeEmail
                    ? t('reports.assignedTo', { who: r.assigneeEmail })
                    : t('reports.unassigned')}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
