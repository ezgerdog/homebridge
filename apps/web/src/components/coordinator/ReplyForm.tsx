'use client';

import { ReportReplySchema } from '@homebridge/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { FormAlert } from '@/components/Field';
import { TextArea } from '@/components/onboarding/controls';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromZod, type FieldErrors } from '@/lib/form-errors';

/** The reporter answers the coordinator's question. */
export function ReplyForm({ reportId }: { reportId: string }) {
  const t = useTranslations('reports');
  const te = useTranslations('errors');
  const router = useRouter();
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const parsed = ReportReplySchema.safeParse({ body });
    setAttempt((n) => n + 1);
    if (!parsed.success) {
      setErrors(fromZod(parsed.error));
      setAlert(te('summary'));
      return;
    }
    setBusy(true);
    const res = await api(`/reports/${reportId}/reply`, { method: 'POST', body: parsed.data });
    setBusy(false);
    if (!res.ok) return setAlert(messageFor(res.problem.code, te));
    setBody('');
    setErrors({});
    setAlert(undefined);
    router.refresh();
  }

  return (
    <form method="post" noValidate className="stack-form" onSubmit={(e) => void send(e)}>
      {alert && <FormAlert key={attempt} message={alert} />}
      <TextArea
        name="reply"
        label={t('replyLabel')}
        maxLength={2000}
        rows={4}
        value={body}
        onChange={setBody}
        errorKey={errors['body']}
      />
      <div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? t('replySending') : t('replySend')}
        </button>
      </div>
    </form>
  );
}
