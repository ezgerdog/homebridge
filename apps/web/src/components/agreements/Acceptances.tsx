import { getLocale, getTranslations } from 'next-intl/server';
import { shortDateTime } from '@/components/listings/format';
import type { AgreementView, AgreementVersionView } from './types';

/** Who accepted which version and when, plus the content hash that ties paper to screen. */
export async function Acceptances({
  agreement,
  version,
}: {
  agreement: AgreementView;
  version: AgreementVersionView;
}) {
  const t = await getTranslations('agreement');
  const lang = await getLocale();
  const isHost = agreement.role === 'HOST';
  const rows = [
    {
      name: version.content.parties.host,
      at: isHost ? version.acceptedByMe : version.acceptedByOther,
    },
    {
      name: version.content.parties.student,
      at: isHost ? version.acceptedByOther : version.acceptedByMe,
    },
  ];
  return (
    <section className="acceptances" aria-labelledby="ag-signatures">
      <h2 id="ag-signatures">
        {t('sections.signatures')} · {t('version', { number: version.number })}
      </h2>
      <ul>
        {rows.map((r) => (
          <li key={r.name} data-accepted={r.at ? '' : undefined}>
            {r.at
              ? t('acceptedBy', { name: r.name, date: shortDateTime(r.at, lang) })
              : t('notAccepted', { name: r.name })}
          </li>
        ))}
      </ul>
      <p className="hash-label">{t('hash')}</p>
      <p className="hash">{version.contentHash}</p>
      <p className="muted">{t('hashHint')}</p>
    </section>
  );
}
