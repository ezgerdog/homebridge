'use client';

import { ContactRegisterSchema } from '@homebridge/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { Field, FormAlert } from '@/components/Field';
import { Link, useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromProblem, fromZod, type FieldErrors } from '@/lib/form-errors';

/** Sign-up form for a new trusted contact, or an accept button for a signed-in one. */
export function InviteActions({
  token,
  hostName,
  mode,
  suggestedName,
}: {
  token: string;
  hostName: string;
  mode: 'register' | 'accept';
  suggestedName: string;
}) {
  const t = useTranslations('invite');
  const ta = useTranslations('register');
  const te = useTranslations('errors');
  const locale = useLocale();
  const router = useRouter();
  const [name, setName] = useState(suggestedName);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [age, setAge] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [verify, setVerify] = useState(false);

  const fail = (errs: FieldErrors, message: string) => {
    setErrors(errs);
    setAlert(message);
    setAttempt((n) => n + 1);
  };

  async function accept() {
    setBusy(true);
    const res = await api(`/contacts/invitations/${token}/accept`, { method: 'POST', body: {} });
    setBusy(false);
    if (!res.ok) return fail({}, messageFor(res.problem.code, te));
    router.push('/dashboard');
    router.refresh();
  }

  async function register(e: React.FormEvent) {
    e.preventDefault();
    const parsed = ContactRegisterSchema.safeParse({
      displayName: name,
      email,
      password,
      locale,
      ageConfirmed: age || undefined,
    });
    if (!parsed.success) return fail(fromZod(parsed.error), te('summary'));
    setBusy(true);
    const res = await api<{ status: string }>(`/contacts/invitations/${token}/register`, {
      method: 'POST',
      body: parsed.data,
    });
    setBusy(false);
    if (!res.ok) return fail(fromProblem(res.problem), messageFor(res.problem.code, te));
    if (res.data.status === 'SIGNED_IN') {
      router.push('/dashboard');
      router.refresh();
      return;
    }
    setVerify(true);
  }

  if (verify) {
    return (
      <p className="notice notice-info" role="status">
        {t('verify')}
      </p>
    );
  }

  if (mode === 'accept') {
    return (
      <div className="stack-form">
        {alert && <FormAlert key={attempt} message={alert} />}
        <div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void accept()}
          >
            {t('accept')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      method="post"
      noValidate
      className="stack-form"
      aria-labelledby="create-title"
      onSubmit={(e) => void register(e)}
    >
      <h2 id="create-title">{t('create')}</h2>
      <p className="muted">{t('createLead', { host: hostName })}</p>
      {alert && <FormAlert key={attempt} message={alert} />}
      <Field
        name="displayName"
        label={t('name')}
        autoComplete="name"
        maxLength={60}
        value={name}
        onChange={(e) => setName(e.target.value)}
        errorKey={errors['displayName']}
        required
      />
      <Field
        name="email"
        type="email"
        label={ta('email')}
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        errorKey={errors['email']}
        required
      />
      <Field
        name="password"
        type="password"
        label={ta('password')}
        hint={ta('passwordHint')}
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        errorKey={errors['password']}
        required
      />
      <label className="check">
        <input
          type="checkbox"
          checked={age}
          onChange={(e) => setAge(e.target.checked)}
          aria-invalid={errors['ageConfirmed'] ? true : undefined}
        />
        <span>{ta('ageConfirm')}</span>
      </label>
      <div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? t('submitting') : t('submit')}
        </button>
      </div>
      <p className="muted">
        {t('haveAccount')} <Link href="/login">{t('login')}</Link>
      </p>
    </form>
  );
}
