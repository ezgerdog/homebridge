'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import type { ListingStatus } from './types';

/** Pause / publish again / remove buttons for one of the host's listings. */
export function ListingActions({
  id,
  status,
  canRemove = true,
}: {
  id: string;
  status: ListingStatus;
  /** Removing cancels applications: a host-only decision (ADR-0013). */
  canRemove?: boolean;
}) {
  const t = useTranslations('listing.mine');
  const te = useTranslations('errors');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function run(action: 'pause' | 'resume' | 'archive') {
    if (action === 'archive' && !window.confirm(t('archiveConfirm'))) return;
    setBusy(true);
    setError(undefined);
    const res = await api(`/listings/${id}/${action}`, { method: 'POST', body: {} });
    setBusy(false);
    if (!res.ok) setError(messageFor(res.problem.code, te));
    else router.refresh();
  }

  return (
    <>
      {status === 'PUBLISHED' && (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={busy}
          onClick={() => void run('pause')}
        >
          {t('pause')}
        </button>
      )}
      {status === 'PAUSED' && (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={busy}
          onClick={() => void run('resume')}
        >
          {t('resume')}
        </button>
      )}
      {canRemove && ['DRAFT', 'PUBLISHED', 'PAUSED', 'REJECTED'].includes(status) && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={() => void run('archive')}
        >
          {t('archive')}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
