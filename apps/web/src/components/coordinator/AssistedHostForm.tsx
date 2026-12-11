'use client';

import { ASSISTED_CONSENT_METHODS, AssistedHostSchema } from '@homebridge/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { Field, FormAlert } from '@/components/Field';
import { GenderFields } from '@/components/onboarding/GenderFields';
import type { Gender, HousematePref } from '@/components/onboarding/types';
import { Check, Choice, Group, SelectField, TextArea } from '@/components/onboarding/controls';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromProblem, fromZod, type FieldErrors } from '@/lib/form-errors';

type Method = (typeof ASSISTED_CONSENT_METHODS)[number];

/**
 * Assisted onboarding (RESEARCH_HOMESHARE D5): the coordinator reads the consent text, the
 * host agrees, and the account is opened. There is no password field on purpose.
 */
export function AssistedHostForm() {
  const t = useTranslations('coordinator.hosts');
  const te = useTranslations('errors');
  const router = useRouter();
  const [form, setForm] = useState({
    displayName: '',
    email: '',
    locale: 'tr',
    generalArea: '',
    householdDescription: '',
    note: '',
  });
  const [gender, setGender] = useState<Gender>();
  const [preference, setPreference] = useState<HousematePref>('ANY');
  const [method, setMethod] = useState<Method>('PHONE');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ name: string; email: string; demoLink?: string }>();

  const set = (key: keyof typeof form) => (value: string) => setForm({ ...form, [key]: value });
  const fail = (errs: FieldErrors, message: string) => {
    setErrors(errs);
    setAlert(message);
    setAttempt((n) => n + 1);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const optional = (v: string) => (v.trim() ? v.trim() : undefined);
    const parsed = AssistedHostSchema.safeParse({
      displayName: form.displayName,
      email: form.email,
      locale: form.locale,
      gender,
      housemateGenderPreference: preference,
      generalArea: optional(form.generalArea),
      householdDescription: optional(form.householdDescription),
      consentMethod: method,
      consentConfirmed: consent,
      note: optional(form.note),
    });
    if (!parsed.success) return fail(fromZod(parsed.error), te('summary'));
    setBusy(true);
    const res = await api<{ hostId: string; demoLink?: string }>('/coordinator/hosts', {
      method: 'POST',
      body: parsed.data,
    });
    setBusy(false);
    if (!res.ok) return fail(fromProblem(res.problem), messageFor(res.problem.code, te));
    setCreated({
      name: parsed.data.displayName,
      email: parsed.data.email,
      ...(res.data.demoLink ? { demoLink: res.data.demoLink } : {}),
    });
    setErrors({});
    setAlert(undefined);
    setForm({
      displayName: '',
      email: '',
      locale: 'tr',
      generalArea: '',
      householdDescription: '',
      note: '',
    });
    setGender(undefined);
    setPreference('ANY');
    setConsent(false);
    router.refresh();
  }

  return (
    <>
      {created && (
        <section className="card panel invite-link" role="status" aria-labelledby="created-title">
          <h2 id="created-title">{t('list')}</h2>
          <p>{t('created', { name: created.name, email: created.email })}</p>
          {created.demoLink && (
            <>
              <p className="muted">{t('demoLink')}</p>
              <code>{created.demoLink}</code>
            </>
          )}
        </section>
      )}
      <form
        method="post"
        noValidate
        className="card panel stack-form"
        aria-labelledby="assist-title"
        onSubmit={(e) => void submit(e)}
      >
        <h2 id="assist-title">{t('form')}</h2>
        {alert && <FormAlert key={attempt} message={alert} />}
        <Field
          name="displayName"
          label={t('name')}
          maxLength={60}
          autoComplete="off"
          value={form.displayName}
          onChange={(e) => set('displayName')(e.target.value)}
          errorKey={errors['displayName']}
          required
        />
        <Field
          name="email"
          type="email"
          label={t('email')}
          hint={t('emailHint')}
          autoComplete="off"
          value={form.email}
          onChange={(e) => set('email')(e.target.value)}
          errorKey={errors['email']}
          required
        />
        <SelectField
          name="locale"
          label={t('language')}
          value={form.locale}
          onChange={set('locale')}
          options={[
            { value: 'tr', label: 'Türkçe' },
            { value: 'en', label: 'English' },
          ]}
        />
        <GenderFields
          audience="host"
          gender={gender}
          onGender={setGender}
          preference={preference}
          onPreference={setPreference}
          errorKey={errors['gender']}
        />
        <Field
          name="generalArea"
          label={t('area')}
          hint={t('areaHint')}
          maxLength={120}
          value={form.generalArea}
          onChange={(e) => set('generalArea')(e.target.value)}
        />
        <TextArea
          name="householdDescription"
          label={t('household')}
          optional
          maxLength={600}
          rows={3}
          value={form.householdDescription}
          onChange={set('householdDescription')}
        />
        <Group id="consentMethod" legend={t('method')}>
          {ASSISTED_CONSENT_METHODS.map((m) => (
            <Choice
              key={m}
              name="consentMethod"
              value={m}
              checked={method === m}
              onChange={() => setMethod(m)}
              title={t(`methods.${m}`)}
            />
          ))}
        </Group>
        <section className="consent-script" aria-labelledby="consent-title">
          <h3 id="consent-title">{t('consentTitle')}</h3>
          <p>{t('consentText')}</p>
        </section>
        <Group
          id="consentConfirmed"
          legend={t('consentTitle')}
          className="group-plain"
          hideLegend
          errorKey={errors['consentConfirmed']}
        >
          <Check name="consentConfirmed" checked={consent} onChange={setConsent}>
            {t('consent')}
          </Check>
        </Group>
        <TextArea
          name="note"
          label={t('note')}
          hint={t('noteHint')}
          optional
          maxLength={600}
          rows={2}
          value={form.note}
          onChange={set('note')}
        />
        <div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('submitting') : t('submit')}
          </button>
        </div>
      </form>
    </>
  );
}
