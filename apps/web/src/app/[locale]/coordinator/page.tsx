import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { serverGet } from '@/lib/api-server';
import { requireCoordinator, type Overview } from '@/lib/coordinator';

export default async function CoordinatorPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireCoordinator(locale);
  const t = await getTranslations('coordinator');
  const o = (await serverGet<Overview>('/coordinator/overview')).data;

  const tile = (key: string, value: number | undefined, alert = false) => (
    <div className="tile" data-alert={alert && (value ?? 0) > 0 ? 'true' : undefined}>
      <dt>{t(`tiles.${key}` as 'tiles.urgent')}</dt>
      <dd>{value ?? 0}</dd>
    </div>
  );

  return (
    <div className="shell console-page">
      <header className="stack">
        <h1 className="page-title">{t('title')}</h1>
        <p className="lead muted">{t('lead')}</p>
        <p className="badge badge-demo">{t('demo')}</p>
      </header>

      <section className="card panel" aria-labelledby="ov-reports">
        <h2 id="ov-reports">{t('sections.reports')}</h2>
        <dl className="tiles">
          {tile('urgent', o?.openReports.URGENT, true)}
          {tile('high', o?.openReports.HIGH, true)}
          {tile('normal', o?.openReports.NORMAL)}
          {tile('unassigned', o?.unassignedReports, true)}
          {tile('mine', o?.myReports)}
        </dl>
        {(o?.openReports.URGENT ?? 0) > 0 && (
          <p className="notice notice-safety">{t('urgentNote')}</p>
        )}
        <div>
          <Link href="/coordinator/reports" className="btn btn-primary">
            {t('goReports')}
          </Link>
        </div>
      </section>

      <section className="card panel" aria-labelledby="ov-checkins">
        <h2 id="ov-checkins">{t('sections.checkIns')}</h2>
        <dl className="tiles">
          {tile('problems', o?.checkIns.problems, true)}
          {tile('overdue', o?.checkIns.overdue, true)}
          {tile('upcoming', o?.checkIns.upcoming)}
          {tile('stays', o?.activeStays)}
        </dl>
        <div>
          <Link href="/coordinator/check-ins" className="btn btn-secondary">
            {t('goCheckIns')}
          </Link>
        </div>
      </section>

      <section className="card panel" aria-labelledby="ov-people">
        <h2 id="ov-people">{t('sections.people')}</h2>
        <dl className="tiles">{tile('assisted', o?.assistedHosts)}</dl>
        <div>
          <Link href="/coordinator/hosts" className="btn btn-secondary">
            {t('goHosts')}
          </Link>
        </div>
      </section>
    </div>
  );
}
