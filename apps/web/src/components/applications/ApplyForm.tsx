'use client';

import { ApplicationCreateSchema, INTRO_MAX } from '@homebridge/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { Field, FormAlert } from '@/components/Field';
import { SelectField, TextArea } from '@/components/onboarding/controls';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromProblem, fromZod, type FieldErrors } from '@/lib/form-errors';

export function ApplyForm({
  listingId,
  requestedHours,
  defaults,
}: {
  listingId: string;
  requestedHours: number;
  defaults: { moveIn: string; desiredMonths: number };
}) {
  const t = useTranslations('apply');
  const te = useTranslations('errors');
  const router = useRouter();
  const [moveIn, setMoveIn] = useState(defaults.moveIn);
  const [months, setMonths] = useState(String(defaults.desiredMonths));
  const [hours, setHours] = useState(String(requestedHours));
  const [intro, setIntro] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = ApplicationCreateSchema.safeParse({
      moveIn,
      desiredMonths: Number(months),
      offeredHours: Number(hours),
      introMessage: intro,
    });
    const fail = (errs: FieldErrors, message: string) => {
      setErrors(errs);
      setAlert(message);
      setAttempt((n) => n + 1);
    };
    if (!parsed.success) return fail(fromZod(parsed.error), te('summary'));
    setBusy(true);
    const res = await api<{ id: string }>(`/listings/${listingId}/applications`, {
      method: 'POST',
      body: parsed.data,
    });
    setBusy(false);
    if (!res.ok) return fail(fromProblem(res.problem), messageFor(res.problem.code, te));
    router.push({ pathname: `/applications/${res.data.id}`, query: { sent: '1' } });
    router.refresh();
  }

  return (
    <form method="post" noValidate onSubmit={(e) => void submit(e)} className="stack-form">
      {alert && <FormAlert key={attempt} message={alert} />}
      <div className="field-row">
        <Field
          name="moveIn"
          type="date"
          label={t('moveIn')}
          value={moveIn}
          onChange={(e) => setMoveIn(e.target.value)}
          errorKey={errors['moveIn']}
          required
        />
        <Field
          name="desiredMonths"
          type="number"
          inputMode="numeric"
          min={1}
          max={36}
          label={t('months')}
          value={months}
          onChange={(e) => setMonths(e.target.value)}
          errorKey={errors['desiredMonths']}
          required
        />
      </div>
      <SelectField
        name="offeredHours"
        label={t('hours')}
        hint={requestedHours === 0 ? t('hoursNone') : t('hoursHint', { hours: requestedHours })}
        value={hours}
        onChange={setHours}
        options={[0, 1, 2, 3, 4, 5, 6].map((h) => ({ value: String(h), label: String(h) }))}
        errorKey={errors['offeredHours']}
      />
      <TextArea
        name="introMessage"
        label={t('intro')}
        hint={t('introHint')}
        rows={7}
        maxLength={INTRO_MAX}
        value={intro}
        onChange={setIntro}
        errorKey={errors['introMessage']}
      />
      <p className="muted char-count" aria-live="polite">
        {t('introCount', { count: intro.trim().length })}
      </p>
      <p className="notice notice-info">{t('tips')}</p>
      <div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? t('submitting') : t('submit')}
        </button>
      </div>
    </form>
  );
}
