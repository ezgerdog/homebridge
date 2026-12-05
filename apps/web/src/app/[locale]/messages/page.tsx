import { getLocale, getTranslations, setRequestLocale } from 'next-intl/server';
import type { Conversation } from '@/components/applications/types';
import { shortDateTime } from '@/components/listings/format';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

export default async function MessagesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  const list = (await serverGet<Conversation[]>('/conversations')).data ?? [];
  const t = await getTranslations('messages');
  const ta = await getTranslations('applications');
  const lang = await getLocale();

  return (
    <div className="shell narrow mine-page">
      <h1 className="page-title">{t('title')}</h1>
      {list.length === 0 ? (
        <p className="empty-state">{t('empty')}</p>
      ) : (
        <ul className="mine-list inbox">
          {list.map((c) => (
            <li key={c.id} className="card mine-item" data-unread={c.unread ? '' : undefined}>
              <div className="mine-item-head">
                <h2>
                  <Link href={`/messages/${c.id}`} className="stretched">
                    {c.otherName}
                  </Link>
                </h2>
                {c.closed ? (
                  <span className="badge">{t('closed')}</span>
                ) : (
                  (c.unread ?? 0) > 0 && (
                    <span className="badge badge-count">
                      {ta('unread', { count: c.unread ?? 0 })}
                    </span>
                  )
                )}
              </div>
              <p className="muted">{c.listingTitle}</p>
              {c.lastMessage && (
                <p className="inbox-last">
                  {c.lastMessage}
                  {c.lastMessageAt && (
                    <span className="muted"> · {shortDateTime(c.lastMessageAt, lang)}</span>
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
