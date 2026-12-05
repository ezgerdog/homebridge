import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import { ContactsManager, type ContactView } from '@/components/contacts/ContactsManager';
import { shortDateTime } from '@/components/listings/format';
import { redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

export default async function ContactsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (user.role !== 'HOST' || user.actingFor) return redirect({ href: '/dashboard', locale });
  const data = (
    await serverGet<{
      contacts: ContactView[];
      activity: { contactName: string; action: string; at: string }[];
      limit: number;
    }>('/contacts')
  ).data;
  const t = await getTranslations('contacts');
  const lang = await getLocale();

  return (
    <div className="shell narrow contacts-page">
      <header className="stack">
        <h1 className="page-title">{t('title')}</h1>
        <p className="lead muted">{t('lead')}</p>
      </header>
      <ContactsManager contacts={data?.contacts ?? []} max={data?.limit ?? 3} />
      <section className="card panel" aria-labelledby="contact-activity">
        <h2 id="contact-activity">{t('activity')}</h2>
        {(data?.activity.length ?? 0) === 0 ? (
          <p className="muted">{t('noActivity')}</p>
        ) : (
          <ul className="activity-list">
            {data?.activity.map((a) => (
              <li key={`${a.at}-${a.action}`}>
                {t('activityRow', {
                  name: a.contactName,
                  action: t.has(`action.${a.action}`)
                    ? t(`action.${a.action}` as 'action.other')
                    : t('action.other'),
                })}{' '}
                <span className="muted">· {shortDateTime(a.at, lang)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
