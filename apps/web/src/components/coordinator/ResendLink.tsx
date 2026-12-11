'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { api } from '@/lib/api-client';

/** A fresh first-password link for an assisted host; older links stop working. */
export function ResendLink({ hostId }: { hostId: string }) {
  const t = useTranslations('coordinator.hosts');
  const te = useTranslations('errors');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [link, setLink] = useState<string>();

  async function resend() {
    setBusy(true);
    const res = await api<{ demoLink?: string }>(`/coordinator/hosts/${hostId}/resend`, {
      method: 'POST',
    });
    setBusy(false);
    if (!res.ok) return setMessage(messageFor(res.problem.code, te));
    setMessage(t('resent'));
    setLink(res.data.demoLink);
  }

  return (
    <div className="stack-tight">
      <div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={busy}
          onClick={() => void resend()}
        >
          {t('resend')}
        </button>
      </div>
      {message && (
        <p role="status" className="muted">
          {message}
        </p>
      )}
      {link && <code className="demo-link">{link}</code>}
    </div>
  );
}
