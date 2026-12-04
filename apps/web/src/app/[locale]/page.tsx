import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

const STEPS = ['how1', 'how2', 'how3'] as const;
const SAFETY = ['safety1', 'safety2', 'safety3', 'safety4'] as const;

export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('landing');

  return (
    <>
      <section className="landing-hero">
        <div className="shell">
          <h1>{t('heroTitle')}</h1>
          <p className="lead">{t('heroLead')}</p>
          <div className="row-wrap">
            <Link href="/register?role=STUDENT" className="btn btn-primary">
              {t('ctaStudent')}
            </Link>
            <Link href="/register?role=HOST" className="btn btn-accent">
              {t('ctaHost')}
            </Link>
          </div>
        </div>
        <svg
          className="arc-divider"
          viewBox="0 0 1200 28"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M0 2h1200"
            stroke="currentColor"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d="M60 28C300 4 900 4 1140 28"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </section>

      <section className="shell landing-section" aria-labelledby="how">
        <h2 id="how">{t('howTitle')}</h2>
        <ol className="steps">
          {STEPS.map((step) => (
            <li key={step} className="card step">
              <h3>{t(`${step}Title`)}</h3>
              <p>{t(`${step}Body`)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="shell landing-section audiences">
        <article className="card audience">
          <h2>{t('studentsTitle')}</h2>
          <p>{t('studentsBody')}</p>
        </article>
        <article className="card audience">
          <h2>{t('hostsTitle')}</h2>
          <p>{t('hostsBody')}</p>
        </article>
      </section>

      <section className="shell landing-section" aria-labelledby="trust">
        <h2 id="trust">{t('safetyTitle')}</h2>
        <ul className="trust-list">
          {SAFETY.map((key) => (
            <li key={key}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path
                  d="M12 3l7 3v5.5c0 4.3-3 7.9-7 9.5-4-1.6-7-5.2-7-9.5V6z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
              </svg>
              <span>{t(key)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="shell landing-section final-cta">
        <h2>{t('finalTitle')}</h2>
        <Link href="/register" className="btn btn-primary">
          {t('finalCta')}
        </Link>
      </section>
    </>
  );
}
