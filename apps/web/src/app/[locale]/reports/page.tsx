import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import { longDate } from '@/components/listings/format';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

interface MyReport {
  id: string;
  category: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export default async function MyReportsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (user.role !== 'HOST' && user.role !== 'STUDENT')
    return redirect({ href: '/dashboard', locale });
  const t = await getTranslations('reports');
  const lang = await getLocale();
  const list = (await serverGet<MyReport[]>('/reports')).data ?? [];

  return (
    <div className="shell narrow mine-page">
      <header className="stack">
        <h1 className="page-title">{t('title')}</h1>
        <p className="lead muted">{t('lead')}</p>
      </header>
      {list.length === 0 ? (
        <p className="empty-state">{t('empty')}</p>
      ) : (
        <ul className="mine-list">
          {list.map((r) => (
            <li key={r.id} className="card mine-item app-item">
              <div className="mine-item-head">
                <h2>
                  <Link href={`/reports/${r.id}`} className="stretched">
                    {t(`category.${r.category}` as 'category.OTHER')}
                  </Link>
                </h2>
                <span className="badge" data-report-status={r.status}>
                  {t(`status.${r.status}` as 'status.SUBMITTED')}
                </span>
              </div>
              <p className="muted">
                {t('sentOn', { date: longDate(r.createdAt.slice(0, 10), lang) })} ·{' '}
                {t('updatedOn', { date: longDate(r.updatedAt.slice(0, 10), lang) })}
              </p>
              <p>{t(`statusHelp.${r.status}` as 'statusHelp.SUBMITTED')}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
