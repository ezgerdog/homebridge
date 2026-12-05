'use client';

import { MessageCreateSchema, REPORT_CATEGORIES } from '@homebridge/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { FormAlert } from '@/components/Field';
import { shortDateTime } from '@/components/listings/format';
import { Choice, Group, TextArea } from '@/components/onboarding/controls';
import { api } from '@/lib/api-client';
import type { Message } from './types';

const POLL_MS = 8000;

/**
 * Message list with polling (no websockets in the demo). New messages are announced
 * politely to screen readers; the newest message stays in view after sending.
 */
export function Thread({
  conversationId,
  initial,
  closed,
  names,
}: {
  conversationId: string;
  initial: Message[];
  closed: boolean;
  /** Who's who, to label messages (a trusted contact's messages carry their own name). */
  names: { viewer: 'HOST' | 'STUDENT' | 'CONTACT'; host: string; student: string };
}) {
  const t = useTranslations('messages');
  const te = useTranslations('errors');
  const ta = useTranslations('applications');
  const locale = useLocale();
  const [messages, setMessages] = useState(initial);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [reporting, setReporting] = useState<{ messageId?: string } | null>(null);
  const [category, setCategory] = useState<(typeof REPORT_CATEGORIES)[number]>('PAYMENT_ISSUE');
  const [description, setDescription] = useState('');
  const [reported, setReported] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const sender = (m: Message): string => {
    if (m.mine) return t('you');
    if (m.senderRole === 'CONTACT') {
      const name = m.contactName ?? '';
      return names.viewer === 'STUDENT'
        ? t('contactOf', { name, host: names.host })
        : t('yourContact', { name });
    }
    return m.senderRole === 'HOST' ? names.host : names.student;
  };
  const last = messages.at(-1)?.createdAt;

  useEffect(() => {
    if (closed) return;
    const timer = window.setInterval(async () => {
      const query = last ? `?after=${encodeURIComponent(last)}` : '';
      const res = await api<Message[]>(`/conversations/${conversationId}/messages${query}`);
      if (res.ok && res.data.length > 0) {
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          return [...prev, ...res.data.filter((m) => !seen.has(m.id))];
        });
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [conversationId, closed, last]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const parsed = MessageCreateSchema.safeParse({ body });
    if (!parsed.success) return;
    setBusy(true);
    const res = await api<Message>(`/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: parsed.data,
    });
    setBusy(false);
    if (!res.ok) {
      setAlert(messageFor(res.problem.code, te));
      setAttempt((n) => n + 1);
      return;
    }
    setAlert(undefined);
    setBody('');
    setMessages((prev) => [...prev, res.data]);
  }

  async function report(e: React.FormEvent) {
    e.preventDefault();
    if (description.trim().length < 10) {
      setAlert(te('summary'));
      setAttempt((n) => n + 1);
      return;
    }
    setBusy(true);
    const res = await api(`/conversations/${conversationId}/reports`, {
      method: 'POST',
      body: {
        category,
        description: description.trim(),
        ...(reporting?.messageId ? { messageId: reporting.messageId } : {}),
      },
    });
    setBusy(false);
    if (!res.ok) {
      setAlert(messageFor(res.problem.code, te));
      setAttempt((n) => n + 1);
      return;
    }
    setAlert(undefined);
    setReporting(null);
    setDescription('');
    setReported(true);
  }

  return (
    <div className="thread">
      {alert && <FormAlert key={attempt} message={alert} />}
      {reported && (
        <p className="notice notice-info" role="status">
          {t('reported')}
        </p>
      )}

      <ol className="message-list" aria-live="polite" aria-relevant="additions">
        {messages.length === 0 && <li className="muted">{t('noMessages')}</li>}
        {messages.map((m) => (
          <li key={m.id} className="message" data-mine={m.mine ? '' : undefined}>
            <p className="message-meta">
              <span className="font-bold">{sender(m)}</span>{' '}
              <time dateTime={m.createdAt} className="muted">
                {shortDateTime(m.createdAt, locale)}
              </time>
            </p>
            <p className="message-body">{m.body}</p>
            {m.safetyFlags.map((f) => (
              <p key={f} className="message-flag" role="note">
                {t(`flag.${f}` as 'flag.PAYMENT_REQUEST')}
              </p>
            ))}
            {!m.mine && (
              <button
                type="button"
                className="link-button"
                onClick={() => setReporting({ messageId: m.id })}
              >
                {t('report')}
              </button>
            )}
          </li>
        ))}
      </ol>
      <div ref={end} />

      {reporting ? (
        <form
          method="post"
          className="card panel stack-form"
          aria-labelledby="report-title"
          onSubmit={(e) => void report(e)}
        >
          <h2 id="report-title">{t('reportTitle')}</h2>
          <p className="muted">{t('reportLead')}</p>
          <Group id="category" legend={t('category')}>
            {REPORT_CATEGORIES.map((c) => (
              <Choice
                key={c}
                name="category"
                value={c}
                checked={category === c}
                onChange={() => setCategory(c)}
                title={t(`categories.${c}`)}
              />
            ))}
          </Group>
          <TextArea
            name="description"
            label={t('description')}
            hint={t('descriptionHint')}
            rows={3}
            maxLength={2000}
            value={description}
            onChange={setDescription}
          />
          <div className="row-wrap">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {t('reportSend')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setReporting(null)}>
              {ta('cancel')}
            </button>
          </div>
        </form>
      ) : closed ? (
        <p className="notice notice-info">{t('closedNote')}</p>
      ) : (
        <form method="post" className="composer" onSubmit={(e) => void send(e)}>
          <TextArea
            name="body"
            label={t('compose')}
            rows={3}
            maxLength={2000}
            value={body}
            onChange={setBody}
          />
          <div className="row-wrap composer-actions">
            <button type="submit" className="btn btn-primary" disabled={busy || body.trim() === ''}>
              {busy ? t('sending') : t('send')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReporting({})}>
              {t('report')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
