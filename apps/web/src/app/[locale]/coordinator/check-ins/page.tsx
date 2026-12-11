import { CHECK_IN_OVERDUE_DAYS } from '@homebridge/shared';
import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import { ViewTabs } from '@/components/coordinator/ViewTabs';
import { longDate } from '@/components/listings/format';
import { Link } from '@/i18n/navigation';
import { serverGet } from '@/lib/api-server';
import { requireCoordinator, type Overview } from '@/lib/coordinator';

interface Row {
  id: string;
  milestone: string;
  dueOn: string;
  answer: 'GOOD' | 'OK' | 'PROBLEM' | null;
  note: string | null;
  answeredAt: string | null;
  reportId: string | null;
  reportStatus: string | null;
  who: 'HOST' | 'STUDENT';
  person: string | null;
  listingTitle: string;
  answeredByContact: boolean;
}

const VIEWS = ['problems', 'overdue', 'upcoming', 'answered'] as const;

export default async function CheckInsPage({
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
  const view = VIEWS.find((v) => v === requested) ?? 'problems';
  const t = await getTranslations('coordinator');
  const tc = await getTranslations('checkIn');
  const lang = await getLocale();
  const [list, overview] = await Promise.all([
    serverGet<Row[]>(`/coordinator/check-ins?view=${view}`),
    serverGet<Overview>('/coordinator/overview'),
  ]);
  const rows = list.data ?? [];
  const o = overview.data;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="shell console-page">
      <header className="stack">
        <p>
          <Link href="/coordinator" className="back-link">
            {t('title')}
          </Link>
        </p>
        <h1 className="page-title">{t('checkIns.title')}</h1>
        <p className="lead muted">{t('checkIns.lead', { days: CHECK_IN_OVERDUE_DAYS })}</p>
      </header>
      <ViewTabs
        label={t('checkIns.title')}
        base="/coordinator/check-ins"
        current={view}
        views={VIEWS.map((v) => ({
          key: v,
          label: t(`checkIns.views.${v}`),
          ...(o && v === 'problems' ? { count: o.checkIns.problems } : {}),
          ...(o && v === 'overdue' ? { count: o.checkIns.overdue } : {}),
        }))}
      />
      {rows.length === 0 ? (
        <p className="empty-state">{t('checkIns.empty')}</p>
      ) : (
        <ul className="mine-list">
          {rows.map((c) => (
            <li key={c.id} className="card mine-item" data-answer={c.answer ?? 'NONE'}>
              <div className="mine-item-head">
                <h2>
                  {t('checkIns.row', {
                    person: c.person ?? '—',
                    who: t(`checkIns.who.${c.who}`),
                    listing: c.listingTitle,
                  })}
                </h2>
                <span className="row-wrap">
                  <span className="badge">
                    {tc(`milestone.${c.milestone}` as 'milestone.WEEK_1')}
                  </span>
                  {c.answer && (
                    <span className="badge" data-check-in={c.answer}>
                      {t(`checkIns.answer.${c.answer}`)}
                    </span>
                  )}
                </span>
              </div>
              <p className="muted">
                {c.answeredAt
                  ? t('checkIns.answeredOn', { date: longDate(c.answeredAt.slice(0, 10), lang) })
                  : c.dueOn > today
                    ? t('checkIns.dueFuture', { date: longDate(c.dueOn, lang) })
                    : t('checkIns.due', { date: longDate(c.dueOn, lang) })}
                {c.answeredByContact && ` · ${t('checkIns.byContact')}`}
              </p>
              {c.note && <p className="report-text">{c.note}</p>}
              {c.reportId && (
                <p>
                  <Link href={`/coordinator/reports/${c.reportId}`}>
                    {t('checkIns.openReport')}
                  </Link>
                  {c.reportStatus && (
                    <span className="muted">
                      {' '}
                      · {t(`status.${c.reportStatus}` as 'status.SUBMITTED')}
                    </span>
                  )}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
