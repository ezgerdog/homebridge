'use client';

import { LoginSchema } from '@homebridge/shared';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { Field, FormAlert } from '@/components/Field';
import { Link, useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromZod, type FieldErrors } from '@/lib/form-errors';
import { messageFor } from './RegisterForm';

export function LoginForm() {
  const t = useTranslations('login');
  const te = useTranslations('errors');
  const tn = useTranslations('nav');
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempt((n) => n + 1);
    const form = new FormData(event.currentTarget);
    const parsed = LoginSchema.safeParse({
      email: form.get('email'),
      password: form.get('password'),
    });
    if (!parsed.success) {
      setErrors(fromZod(parsed.error));
      setAlert(te('summary'));
      return;
    }
    setErrors({});
    setAlert(undefined);
    setBusy(true);
    const res = await api('/auth/login', { body: parsed.data });
    if (res.ok) {
      router.push('/dashboard');
      router.refresh();
      return;
    }
    setBusy(false);
    setAlert(messageFor(res.problem.code, te));
  }

  return (
    <form
      method="post"
      className="card form-card"
      onSubmit={onSubmit}
      noValidate
      aria-labelledby="login-title"
    >
      <h1 className="page-title" id="login-title">
        {t('title')}
      </h1>
      <FormAlert key={attempt} message={alert} />
      <Field
        name="email"
        type="email"
        label={t('email')}
        autoComplete="email"
        errorKey={errors['email']}
        required
      />
      <Field
        name="password"
        type="password"
        label={t('password')}
        autoComplete="current-password"
        errorKey={errors['password']}
        required
      />
      <div className="row-wrap">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? t('submitting') : t('submit')}
        </button>
        <Link href="/forgot-password" className="btn btn-ghost">
          {t('forgot')}
        </Link>
      </div>
      <p>
        {t('noAccount')}{' '}
        <Link href="/register" className="inline-link">
          {tn('register')}
        </Link>
      </p>
    </form>
  );
}
