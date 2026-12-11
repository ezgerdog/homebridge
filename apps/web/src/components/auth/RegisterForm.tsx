'use client';

import { RegisterSchema } from '@homebridge/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Field, FormAlert } from '@/components/Field';
import { Link } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromProblem, fromZod, type FieldErrors } from '@/lib/form-errors';

export function RegisterForm({ demo = false }: { demo?: boolean }) {
  const t = useTranslations('register');
  const te = useTranslations('errors');
  const tf = useTranslations('fieldErrors');
  const tn = useTranslations('nav');
  const locale = useLocale();
  const preset = useSearchParams().get('role');
  const [role, setRole] = useState<'STUDENT' | 'HOST'>(preset === 'HOST' ? 'HOST' : 'STUDENT');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [doneEmail, setDoneEmail] = useState<string>();
  const [resent, setResent] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempt((n) => n + 1);
    const form = new FormData(event.currentTarget);
    const input = {
      role,
      displayName: String(form.get('displayName') ?? ''),
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
      locale,
      ageConfirmed: form.get('ageConfirmed') === 'on',
    };
    // Same schema as the API: rules cannot drift between client and server.
    const parsed = RegisterSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(fromZod(parsed.error));
      setAlert(te('summary'));
      return;
    }
    setErrors({});
    setAlert(undefined);
    setBusy(true);
    const res = await api('/auth/register', { body: parsed.data });
    setBusy(false);
    if (res.ok) {
      setDoneEmail(parsed.data.email);
      return;
    }
    setErrors(fromProblem(res.problem));
    setAlert(messageFor(res.problem.code, te));
  }

  if (doneEmail && demo) {
    return (
      <div className="card form-card" role="status">
        <h1 className="page-title">{t('demoDoneTitle')}</h1>
        <p>{t('demoDoneBody')}</p>
        <div>
          <Link href="/login" className="btn btn-primary">
            {tn('login')}
          </Link>
        </div>
      </div>
    );
  }

  if (doneEmail) {
    return (
      <div className="card form-card" role="status">
        <h1 className="page-title">{t('doneTitle')}</h1>
        <p>{t('doneBody')}</p>
        {process.env.NODE_ENV !== 'production' && <p className="muted">{t('doneDevNote')}</p>}
        <div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={async () => {
              await api('/auth/resend-verification', { body: { email: doneEmail } });
              setResent(true);
            }}
          >
            {t('resend')}
          </button>
        </div>
        {resent && <p aria-live="polite">{t('resent')}</p>}
      </div>
    );
  }

  return (
    <form
      method="post"
      className="card form-card"
      onSubmit={onSubmit}
      noValidate
      aria-labelledby="register-title"
    >
      <div className="stack">
        <h1 className="page-title" id="register-title">
          {t('title')}
        </h1>
        <p className="muted">{t('lead')}</p>
      </div>
      <FormAlert key={attempt} message={alert} />

      <fieldset className="choices">
        <legend className="font-bold mb-2">{t('roleLegend')}</legend>
        {(['STUDENT', 'HOST'] as const).map((r) => (
          <label key={r} className="choice">
            <input
              type="radio"
              name="role"
              value={r}
              checked={role === r}
              onChange={() => setRole(r)}
            />
            <span className="choice-body">
              <span className="choice-title">
                {t(r === 'STUDENT' ? 'roleStudent' : 'roleHost')}
              </span>
              <span className="choice-desc">
                {t(r === 'STUDENT' ? 'roleStudentDesc' : 'roleHostDesc')}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      <Field
        name="displayName"
        label={t('displayName')}
        hint={t('displayNameHint')}
        autoComplete="given-name"
        errorKey={errors['displayName']}
        required
        maxLength={60}
      />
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
        hint={t('passwordHint')}
        autoComplete="new-password"
        errorKey={errors['password']}
        required
        minLength={12}
        maxLength={128}
      />

      <div className="field">
        <label className="check">
          <input
            type="checkbox"
            name="ageConfirmed"
            aria-describedby={errors['ageConfirmed'] ? 'f-age-error' : undefined}
          />
          <span>{t('ageConfirm')}</span>
        </label>
        {errors['ageConfirmed'] && (
          <p className="error" id="f-age-error">
            {tf(errors['ageConfirmed'])}
          </p>
        )}
      </div>

      <div className="row-wrap">
        <button
          type="submit"
          className="btn btn-primary"
          aria-disabled={busy || undefined}
          disabled={busy}
        >
          {busy ? t('submitting') : t('submit')}
        </button>
      </div>
      <p>
        {t('haveAccount')}{' '}
        <Link href="/login" className="inline-link">
          {tn('login')}
        </Link>
      </p>
    </form>
  );
}

export function messageFor(code: string, te: (key: string) => string): string {
  const known = [
    'INVALID_CREDENTIALS',
    'EMAIL_NOT_VERIFIED',
    'ACCOUNT_SUSPENDED',
    'LOGIN_THROTTLED',
    'RATE_LIMITED',
    'TOKEN_INVALID',
    'ORIGIN_NOT_ALLOWED',
    'UNAUTHENTICATED',
    'VALIDATION_FAILED',
    'PROFILE_INCOMPLETE',
    'LISTING_INCOMPLETE',
    'LISTING_LOCKED',
    'LISTING_NOT_FOUND',
    'INVALID_TRANSITION',
    'ALREADY_APPLIED',
    'TOO_MANY_APPLICATIONS',
    'NOT_ELIGIBLE',
    'APPLICATION_NOT_FOUND',
    'MEETING_REQUIRED',
    'ANOTHER_OFFER_PENDING',
    'MEETING_NOT_STARTED',
    'MEETING_NOT_FOUND',
    'CONVERSATION_CLOSED',
    'CONVERSATION_NOT_FOUND',
    'AGREEMENT_NOT_FOUND',
    'HOST_ONLY',
    'CONTACT_PERMISSION',
    'TOO_MANY_CONTACTS',
    'INVITATION_INVALID',
    'CONTACT_ACCOUNT_REQUIRED',
    'EMAIL_TAKEN',
    'CONTACT_NOT_FOUND',
    'VERSION_CHANGED',
    'NO_CHANGES',
    'STAY_OVERLAP',
    'CHECK_IN_NOT_FOUND',
    'CHECK_IN_ANSWERED',
    'CHECK_IN_NOT_DUE',
    'REPORT_NOT_FOUND',
    'REPORT_NOT_WAITING',
    'REPORT_NOT_ASSIGNED_TO_YOU',
    'REPORT_TRANSITION_NOT_ALLOWED',
    'HOST_NOT_FOUND',
    'PASSWORD_ALREADY_SET',
    'FORBIDDEN_ROLE',
  ];
  if (known.includes(code)) return te(code);
  if (code === 'NETWORK') return te('network');
  return te('generic');
}
