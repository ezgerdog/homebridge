import type { AgreementTerms } from '@homebridge/shared';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Acceptances } from '@/components/agreements/Acceptances';
import { AgreementActions } from '@/components/agreements/AgreementActions';
import { AgreementDocument } from '@/components/agreements/AgreementDocument';
import { AgreementEditor } from '@/components/agreements/AgreementEditor';
import type { AgreementView } from '@/components/agreements/types';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function AgreementPage({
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
  if (!res.data) notFound();
  const a = res.data;
  const t = await getTranslations('agreement');
  const isHost = a.role === 'HOST';
  const helpKey =
    a.status === 'DRAFT' || a.status === 'PROPOSED'
      ? `${a.status}_${a.role}`
      : a.status === 'CHANGE_PROPOSED'
        ? a.latest?.proposedByMe
          ? 'CHANGE_PROPOSED_MINE'
          : 'CHANGE_PROPOSED_OTHER'
        : a.status;
  // What to read: a pending proposal, otherwise what is in force, otherwise the last version.
  const shown =
    a.status === 'PROPOSED' || a.status === 'CHANGE_PROPOSED' ? a.latest : (a.inForce ?? a.latest);

  return (
    <div className="shell narrow agreement-page">
      <p className="row-wrap thread-nav">
        <Link href={`/applications/${a.applicationId}`} className="back-link">
          {t('back')}
        </Link>
        {shown && <Link href={`/agreements/${a.id}/print`}>{t('print')}</Link>}
      </p>
      <header className="stack-tight">
        <p className="listing-card-place">{a.listingTitle}</p>
        <h1 className="page-title">{t('title')}</h1>
        <p className="muted">{t('between', { host: a.hostName, student: a.studentName })}</p>
        <p>
          <span className="badge" data-agreement-status={a.status}>
            {t(`status.${a.status}`)}
          </span>{' '}
          {t.has(`statusHelp.${helpKey}`) && (
            <span className="muted">{t(`statusHelp.${helpKey}` as 'statusHelp.ACCEPTED')}</span>
          )}
        </p>
      </header>
      <p className="notice notice-info">{t('demo')}</p>

      {a.actions.editDraft && a.draftTerms && (
        <AgreementEditor
          agreementId={a.id}
          initial={a.draftTerms as AgreementTerms}
          maxHours={a.limits.maxHours}
          mode="draft"
        />
      )}

      {shown && !(a.actions.editDraft && isHost) && (
        <article className="card panel">
          {a.status === 'CHANGE_PROPOSED' && a.changed.length > 0 && (
            <p className="notice notice-info changed-note">
              {t('changed')}: {a.changed.length}
            </p>
          )}
          <AgreementDocument
            content={shown.content}
            changed={a.status === 'CHANGE_PROPOSED' ? a.changed : []}
          />
          <Acceptances agreement={a} version={shown} />
        </article>
      )}

      {user.actingFor ? (
        Object.values(a.actions).some(Boolean) && (
          <p className="host-only-note">
            {(await getTranslations('contact'))('hostOnlyNote', { host: user.actingFor.hostName })}
          </p>
        )
      ) : (
        <AgreementActions agreement={a} />
      )}
    </div>
  );
}
