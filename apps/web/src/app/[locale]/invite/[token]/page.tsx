import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import { InviteActions } from '@/components/contacts/InviteActions';
import { longDate } from '@/components/listings/format';
import { getCurrentUser, serverGet } from '@/lib/api-server';

interface Invitation {
  hostName: string;
  contactName: string;
  relationship: string;
  permissions: ('EDIT' | 'MESSAGE')[];
  expiresAt: string | null;
}

/** Landing page of a trusted-contact invitation link (public). */
export default async function InvitePage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('invite');
  const tc = await getTranslations('contact');
  const td = await getTranslations('dashboard');
  const lang = await getLocale();
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
  const res = valid ? await serverGet<Invitation>(`/contacts/invitations/${token}`) : undefined;
  const inv = res?.data;
  const user = await getCurrentUser();

  if (!inv) {
    return (
      <div className="shell narrow invite-page">
        <section className="card form-card">
          <h1 className="page-title">{t('title')}</h1>
          <p className="notice notice-info">{t('invalid')}</p>
        </section>
      </div>
    );
  }

  const host = inv.hostName;
  return (
    <div className="shell narrow invite-page">
      <section className="card form-card" aria-labelledby="invite-title">
        <h1 className="page-title" id="invite-title">
          {t('title')}
        </h1>
        <p className="lead">{t('lead', { host })}</p>
        <h2>{t('youCan')}</h2>
        <ul className="reason-list">
          <li data-kind="fit">{tc('permission.VIEW')}</li>
          {inv.permissions.map((p) => (
            <li key={p} data-kind="fit">
              {tc(`permission.${p}`)}
            </li>
          ))}
        </ul>
        <h2>{t('youCannot')}</h2>
        <p className="host-only-note">{t('cannot', { host })}</p>
        {inv.expiresAt && (
          <p className="muted">
            {t('expires', { date: longDate(inv.expiresAt.slice(0, 10), lang) })}
          </p>
        )}

        {!user && (
          <InviteActions
            token={token}
            hostName={host}
            mode="register"
            suggestedName={inv.contactName}
          />
        )}
        {user?.accountRole === 'CONTACT' && !user.actingFor && (
          <InviteActions
            token={token}
            hostName={host}
            mode="accept"
            suggestedName={inv.contactName}
          />
        )}
        {user?.accountRole === 'CONTACT' && user.actingFor && (
          <p className="notice notice-info">{t('alreadyHelping')}</p>
        )}
        {user && user.accountRole !== 'CONTACT' && (
          <p className="notice notice-info">
            {t('wrongAccount', {
              role: td(`role${user.accountRole}` as 'roleHOST').toLocaleLowerCase(lang),
            })}
          </p>
        )}
      </section>
    </div>
  );
}
