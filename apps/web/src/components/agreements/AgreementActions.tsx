'use client';

import type { AgreementTerms } from '@homebridge/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { FormAlert } from '@/components/Field';
import { TextArea } from '@/components/onboarding/controls';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { AgreementEditor } from './AgreementEditor';
import type { AgreementView } from './types';

/** Accept (bound to the version hash), ask for changes, decline, withdraw, and change proposals. */
export function AgreementActions({ agreement }: { agreement: AgreementView }) {
  const t = useTranslations('agreement');
  const te = useTranslations('errors');
  const router = useRouter();
  const { actions, latest } = agreement;
  const [checked, setChecked] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [note, setNote] = useState('');
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  async function post(path: string, body: object = {}) {
    setBusy(true);
    const res = await api(`/agreements/${agreement.id}/${path}`, { method: 'POST', body });
    setBusy(false);
    if (!res.ok) {
      setAlert(messageFor(res.problem.code, te));
      setAttempt((n) => n + 1);
      return false;
    }
    setAlert(undefined);
    router.refresh();
    return true;
  }

  if (changing && agreement.inForce) {
    return (
      <AgreementEditor
        agreementId={agreement.id}
        initial={agreement.inForce.content.terms as AgreementTerms}
        maxHours={agreement.limits.maxHours}
        mode="change"
        onCancel={() => setChanging(false)}
      />
    );
  }

  const isChange = agreement.status === 'CHANGE_PROPOSED';
  const any = Object.values(actions).some(Boolean);
  if (!any) return null;

  return (
    <section className="card panel agreement-actions" aria-label={t('title')}>
      {alert && <FormAlert key={attempt} message={alert} />}

      {actions.accept && latest && (
        <form
          method="post"
          className="stack-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (isChange || checked)
              void post('accept', { versionId: latest.id, contentHash: latest.contentHash });
          }}
        >
          {!isChange && (
            <label className="check accept-check">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
              />
              <span>{t('actions.acceptCheck')}</span>
            </label>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || (!isChange && !checked)}
          >
            {isChange ? t('actions.acceptChange') : t('actions.accept')}
          </button>
        </form>
      )}

      {actions.requestChanges && !requesting && (
        <button type="button" className="btn btn-secondary" onClick={() => setRequesting(true)}>
          {t('actions.requestChanges')}
        </button>
      )}
      {actions.requestChanges && requesting && (
        <form
          method="post"
          className="stack-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim().length >= 5) void post('request-changes', { note: note.trim() });
          }}
        >
          <TextArea
            name="changeNote"
            label={t('actions.requestNote')}
            hint={t('actions.requestNoteHint')}
            rows={3}
            maxLength={1000}
            value={note}
            onChange={setNote}
          />
          <div className="row-wrap">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || note.trim().length < 5}
            >
              {t('actions.sendRequest')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setRequesting(false)}>
              {t('editor.cancel')}
            </button>
          </div>
        </form>
      )}

      {actions.proposeChange && (
        <button type="button" className="btn btn-secondary" onClick={() => setChanging(true)}>
          {t('actions.proposeChange')}
        </button>
      )}
      {actions.rejectChange && (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => void post('reject-change')}
        >
          {t('actions.rejectChange')}
        </button>
      )}
      {actions.withdrawChange && (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => void post('withdraw-change')}
        >
          {t('actions.withdrawChange')}
        </button>
      )}
      {actions.decline && (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => {
            if (window.confirm(t('actions.declineConfirm'))) void post('decline');
          }}
        >
          {t('actions.decline')}
        </button>
      )}
      {actions.withdraw && (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => {
            if (window.confirm(t('actions.withdrawConfirm'))) void post('withdraw');
          }}
        >
          {t('actions.withdraw')}
        </button>
      )}
    </section>
  );
}
