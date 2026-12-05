import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Acceptances } from '@/components/agreements/Acceptances';
import { AgreementDocument } from '@/components/agreements/AgreementDocument';
import { PrintButton } from '@/components/agreements/PrintButton';
import type { AgreementView } from '@/components/agreements/types';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Large-type version for paper (RESEARCH_HOMESHARE D7). Browser "Save as PDF" works too. */
export default async function AgreementPrintPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (!UUID.test(id)) notFound();
  const res = await serverGet<AgreementView>(`/agreements/${id}`);
  const a = res.data;
  const version = a ? (a.inForce ?? a.latest) : null;
  if (!a || !version) notFound();
  const t = await getTranslations('agreement');

  return (
    <div className="print-page">
      <p className="row-wrap no-print">
        <Link href={`/agreements/${a.id}`} className="back-link">
          {t('title')}
        </Link>
        <PrintButton label={t('printNow')} />
      </p>
      <header>
        <p>Porchlight</p>
        <h1>{t('title')}</h1>
        <p>
          {t('version', { number: version.number })} · {t(`status.${a.status}`)}
        </p>
      </header>
      <AgreementDocument content={version.content} />
      <Acceptances agreement={a} version={version} />
      <div className="signature-lines">
        <div>
          <p aria-hidden="true" />
          <span>
            {t('f.host')}: {version.content.parties.host} · {t('signature')}
          </span>
        </div>
        <div>
          <p aria-hidden="true" />
          <span>
            {t('f.student')}: {version.content.parties.student} · {t('signature')}
          </span>
        </div>
      </div>
      <p className="print-demo">{t('demo')}</p>
    </div>
  );
}
