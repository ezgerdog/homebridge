'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { FormAlert } from '@/components/Field';
import { TextArea } from '@/components/onboarding/controls';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import type { ApplicationDetail } from './types';

/** Withdraw (student), decline and offer (host). Decisions ask once before they happen. */
export function ApplicationActions({
  id,
  actions,
}: {
  id: string;
  actions: ApplicationDetail['actions'];
}) {
  const t = useTranslations('applications');
  const te = useTranslations('errors');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [done, setDone] = useState<string>();

  async function run(path: string, body: object, message: string) {
    setBusy(true);
    setError(undefined);
    const res = await api<{ agreementId?: string }>(`/applications/${id}/${path}`, {
      method: 'POST',
      body,
    });
    setBusy(false);
    if (!res.ok) {
      setError(messageFor(res.problem.code, te));
      setAttempt((n) => n + 1);
      return;
    }
    setRejecting(false);
    setDone(message);
    if (res.data?.agreementId) {
      router.push(`/agreements/${res.data.agreementId}`);
      return;
    }
    router.refresh();
  }

  if (!actions.withdraw && !actions.reject && !actions.offer && !done) return null;

  return (
    <section className="card panel" aria-label={t('details')}>
      {error && <FormAlert key={attempt} message={error} />}
      {done && (
        <p className="notice notice-info" role="status">
          {done}
        </p>
      )}
      {actions.offer && (
        <>
          <p className="muted">{t('offerHint')}</p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void run('offer', {}, t('offered'))}
          >
            {t('offer')}
          </button>
        </>
      )}
      {actions.reject && !rejecting && (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => setRejecting(true)}
        >
          {t('reject')}
        </button>
      )}
      {actions.reject && rejecting && (
        <form
          method="post"
          className="stack-form"
          aria-labelledby="reject-title"
          onSubmit={(e) => {
            e.preventDefault();
            void run('reject', note.trim() ? { note: note.trim() } : {}, t('done'));
          }}
        >
          <h3 id="reject-title">{t('rejectTitle')}</h3>
          <TextArea
            name="rejectNote"
            label={t('rejectNote')}
            hint={t('rejectNoteHint')}
            optional
            rows={3}
            maxLength={500}
            value={note}
            onChange={setNote}
          />
          <div className="row-wrap">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              {t('rejectConfirm')}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setRejecting(false)}
            >
              {t('cancel')}
            </button>
          </div>
        </form>
      )}
      {actions.withdraw && (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => {
            if (window.confirm(t('withdrawConfirm'))) void run('withdraw', {}, t('done'));
          }}
        >
          {t('withdraw')}
        </button>
      )}
    </section>
  );
}
