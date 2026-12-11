import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import { AssistedHostForm } from '@/components/coordinator/AssistedHostForm';
import { ResendLink } from '@/components/coordinator/ResendLink';
import { longDate } from '@/components/listings/format';
import { Link } from '@/i18n/navigation';
import { serverGet } from '@/lib/api-server';
import { requireCoordinator } from '@/lib/coordinator';

interface AssistedHost {
  id: string;
  name: string;
  email: string;
  waitingForPassword: boolean;
  onboardingCompleted: boolean;
  consentMethod: 'PHONE' | 'VISIT';
  recordedAt: string;
}

export default async function HostsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireCoordinator(locale);
  const t = await getTranslations('coordinator');
  const lang = await getLocale();
  const hosts = (await serverGet<AssistedHost[]>('/coordinator/hosts')).data ?? [];

  return (
    <div className="shell narrow console-page">
      <header className="stack">
        <p>
          <Link href="/coordinator" className="back-link">
            {t('title')}
          </Link>
        </p>
        <h1 className="page-title">{t('hosts.title')}</h1>
        <p className="lead muted">{t('hosts.lead')}</p>
      </header>
      <AssistedHostForm />
      <section className="card panel" aria-labelledby="assisted-list">
        <h2 id="assisted-list">{t('hosts.list')}</h2>
        {hosts.length === 0 ? (
          <p className="muted">{t('hosts.empty')}</p>
        ) : (
          <ul className="assisted-list">
            {hosts.map((h) => (
              <li key={h.id} className="contact-item">
                <p className="mine-item-head">
                  <strong>{h.name}</strong>
                  <span
                    className={
                      h.waitingForPassword ? 'badge badge-pending' : 'badge badge-verified'
                    }
                  >
                    {h.waitingForPassword
                      ? t('hosts.waiting')
                      : h.onboardingCompleted
                        ? t('hosts.onboarded')
                        : t('hosts.active')}
                  </span>
                </p>
                <p className="muted">
                  {h.email} ·{' '}
                  {t('hosts.recorded', {
                    date: longDate(h.recordedAt.slice(0, 10), lang),
                    method: t(`hosts.methods.${h.consentMethod}`),
                  })}
                </p>
                {h.waitingForPassword && <ResendLink hostId={h.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
