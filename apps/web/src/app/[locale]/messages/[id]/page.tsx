import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Thread } from '@/components/applications/Thread';
import type { Conversation, Message } from '@/components/applications/types';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser, serverGet } from '@/lib/api-server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function ConversationPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await getCurrentUser();
  if (!user) return redirect({ href: '/login', locale });
  if (!UUID.test(id)) notFound();
  const conversation = await serverGet<Conversation>(`/conversations/${id}`);
  if (!conversation.data) notFound();
  const messages = (await serverGet<Message[]>(`/conversations/${id}/messages`)).data ?? [];
  const t = await getTranslations('messages');
  const c = conversation.data;

  return (
    <div className="shell narrow thread-page">
      <p className="row-wrap thread-nav">
        <Link href="/messages" className="back-link">
          {t('back')}
        </Link>
        <Link href={`/applications/${c.applicationId}`}>{t('application')}</Link>
      </p>
      <header>
        <h1 className="page-title">{c.otherName}</h1>
        <p className="muted">{c.listingTitle}</p>
      </header>
      <p className="notice notice-info safety-banner">{t('safetyBanner')}</p>
      <Thread
        conversationId={c.id}
        initial={messages}
        closed={c.closed}
        names={{
          viewer: c.viewerRole ?? 'STUDENT',
          host: c.hostName ?? c.otherName,
          student: c.studentName ?? c.otherName,
        }}
      />
    </div>
  );
}
