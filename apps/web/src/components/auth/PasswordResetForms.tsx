'use client';

import { EmailOnlySchema, PasswordResetConfirmSchema } from '@homebridge/shared';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Field, FormAlert } from '@/components/Field';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromProblem, fromZod, type FieldErrors } from '@/lib/form-errors';
import { messageFor } from './RegisterForm';

export function ForgotPasswordForm({ demo = false }: { demo?: boolean }) {
  const t = useTranslations('forgot');
  const tl = useTranslations('login');
  const te = useTranslations('errors');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempt((n) => n + 1);
    const parsed = EmailOnlySchema.safeParse({
      email: new FormData(event.currentTarget).get('email'),
    });
    if (!parsed.success) {
      setErrors(fromZod(parsed.error));
      return;
    }
    setBusy(true);
    await api('/auth/password-reset/request', { body: parsed.data });
    setBusy(false);
    setDone(true); // Same message either way: no account enumeration.
  }

  if (done) {
    return (
      <div className="card form-card" role="status">
        <h1 className="page-title">{t('title')}</h1>
        <p>{t('done')}</p>
      </div>
    );
  }
  return (
    <form
      method="post"
      className="card form-card"
      onSubmit={onSubmit}
      noValidate
      aria-labelledby="forgot-title"
    >
      <h1 className="page-title" id="forgot-title">
        {t('title')}
      </h1>
      <p className="muted">{t('lead')}</p>
      {demo && <p className="notice notice-info">{t('demoNote')}</p>}
      <FormAlert key={attempt} message={Object.keys(errors).length ? te('summary') : undefined} />
      <Field
        name="email"
        type="email"
        label={tl('email')}
        autoComplete="email"
        errorKey={errors['email']}
        required
      />
      <div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {t('submit')}
        </button>
      </div>
    </form>
  );
}

export function ResetPasswordForm() {
  const t = useTranslations('reset');
  const tr = useTranslations('register');
  const te = useTranslations('errors');
  const search = useSearchParams();
  const token = search.get('token') ?? '';
  // A first-password link from assisted onboarding (ADR-0014) gets a welcome instead.
  const welcome = search.get('welcome') === '1';
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempt((n) => n + 1);
    const parsed = PasswordResetConfirmSchema.safeParse({
      token,
      newPassword: new FormData(event.currentTarget).get('newPassword'),
    });
    if (!parsed.success) {
      const fieldErrors = fromZod(parsed.error);
      setErrors(fieldErrors);
      setAlert(fieldErrors['token'] ? te('TOKEN_INVALID') : te('summary'));
      return;
    }
    setBusy(true);
    const res = await api('/auth/password-reset/confirm', { body: parsed.data });
    setBusy(false);
    if (res.ok) {
      setDone(true);
      return;
    }
    setErrors(fromProblem(res.problem));
    setAlert(messageFor(res.problem.code, te));
  }

  if (done) {
    return (
      <div className="card form-card" role="status">
        <h1 className="page-title">{welcome ? t('welcomeTitle') : t('title')}</h1>
        <p>{welcome ? t('welcomeDone') : t('done')}</p>
        <div>
          <Link href="/login" className="btn btn-primary">
            {t('goLogin')}
          </Link>
        </div>
      </div>
    );
  }
  return (
    <form
      method="post"
      className="card form-card"
      onSubmit={onSubmit}
      noValidate
      aria-labelledby="reset-title"
    >
      <h1 className="page-title" id="reset-title">
        {welcome ? t('welcomeTitle') : t('title')}
      </h1>
      {welcome && <p className="lead">{t('welcomeLead')}</p>}
      <FormAlert key={attempt} message={alert} />
      <Field
        name="newPassword"
        type="password"
        label={t('newPassword')}
        hint={tr('passwordHint')}
        autoComplete="new-password"
        errorKey={errors['newPassword']}
        required
      />
      <div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {welcome ? t('welcomeSubmit') : t('submit')}
        </button>
      </div>
    </form>
  );
}
