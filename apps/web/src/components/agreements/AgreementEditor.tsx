'use client';

import {
  ASSISTANCE_CATEGORIES,
  AgreementTermsSchema,
  FIXED_CLAUSES,
  NOTICE_DAYS_AFTER,
  NOTICE_DAYS_TRIAL,
  HOUSE_RULES,
  HOUSEHOLD_SMOKING,
  SHARED_SPACES,
  TRIAL_DAY_OPTIONS,
  addMonths,
  type AgreementTerms,
} from '@homebridge/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { Field, FormAlert } from '@/components/Field';
import { longDate, money } from '@/components/listings/format';
import { Check, Choice, Group, SelectField, TextArea } from '@/components/onboarding/controls';
import { useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromProblem, fromZod, type FieldErrors } from '@/lib/form-errors';

type Mode = 'draft' | 'change';
const num = (s: string) => (s.trim() === '' ? Number.NaN : Number(s));

/**
 * The host prepares the first version (mode "draft": save or send); after acceptance either
 * person proposes a change (mode "change"). Field ids follow the term paths so server errors
 * such as `money.deposit` land on the right control.
 */
export function AgreementEditor({
  agreementId,
  initial,
  maxHours,
  mode,
  onCancel,
  canSend = true,
}: {
  agreementId: string;
  initial: AgreementTerms;
  maxHours: number;
  mode: Mode;
  onCancel?: () => void;
  /** False for a trusted contact: they may prepare the draft, only the host sends it. */
  canSend?: boolean;
}) {
  const t = useTranslations('agreement');
  const to = useTranslations('onboarding');
  const tl = useTranslations('listing');
  const te = useTranslations('errors');
  const locale = useLocale();
  const router = useRouter();

  const [moveIn, setMoveIn] = useState(initial.dates.moveIn);
  const [months, setMonths] = useState(String(initial.dates.months));
  const [trialDays, setTrialDays] = useState(String(initial.dates.trialDays));
  const [rent, setRent] = useState(String(initial.money.monthlyRent));
  const [billsIncluded, setBillsIncluded] = useState(initial.money.billsIncluded);
  const [bills, setBills] = useState(String(initial.money.monthlyBills));
  const [other, setOther] = useState(String(initial.money.otherCharges));
  const [deposit, setDeposit] = useState(String(initial.money.deposit));
  const [paymentDay, setPaymentDay] = useState(String(initial.money.paymentDay));
  const [hours, setHours] = useState(String(initial.help.hoursPerWeek));
  const [categories, setCategories] = useState<string[]>(initial.help.categories);
  const [usualTimes, setUsualTimes] = useState(initial.help.usualTimes);
  const [rules, setRules] = useState<string[]>(initial.house.rules);
  const [smoking, setSmoking] = useState(initial.house.smoking);
  const [spaces, setSpaces] = useState<string[]>(initial.house.sharedSpaces);
  const [guests, setGuests] = useState(initial.house.guests);
  const [notes, setNotes] = useState(initial.notes);

  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const toggle = (list: string[], v: string, on: boolean) =>
    on ? [...new Set([...list, v])] : list.filter((x) => x !== v);
  const hoursN = Number(hours);

  function terms(): Record<string, unknown> {
    return {
      dates: { moveIn, months: num(months), trialDays: Number(trialDays) },
      money: {
        monthlyRent: num(rent),
        billsIncluded,
        monthlyBills: billsIncluded ? 0 : num(bills),
        otherCharges: num(other),
        deposit: num(deposit),
        paymentDay: Number(paymentDay),
      },
      help: {
        hoursPerWeek: hoursN,
        categories: hoursN > 0 ? categories : [],
        usualTimes: hoursN > 0 ? usualTimes : '',
      },
      house: { rules, smoking, sharedSpaces: spaces, guests },
      notes,
    };
  }

  const fail = (errs: FieldErrors, message: string) => {
    setSaved(false);
    setErrors(errs);
    setAlert(message);
    setAttempt((n) => n + 1);
  };

  async function submit(action: 'save' | 'send') {
    const parsed = AgreementTermsSchema.safeParse(terms());
    if (!parsed.success) return fail(fromZod(parsed.error), te('summary'));
    setBusy(true);
    const res =
      action === 'save'
        ? await api(`/agreements/${agreementId}/draft`, { method: 'PUT', body: parsed.data })
        : await api(`/agreements/${agreementId}/versions`, { method: 'POST', body: parsed.data });
    setBusy(false);
    if (!res.ok) return fail(fromProblem(res.problem), messageFor(res.problem.code, te));
    setErrors({});
    setAlert(undefined);
    if (action === 'save') {
      setSaved(true);
      return;
    }
    onCancel?.();
    router.refresh();
  }

  const total = num(rent) + num(other) + (billsIncluded ? 0 : num(bills));
  const end =
    /^\d{4}-\d{2}-\d{2}$/.test(moveIn) && num(months) >= 1 ? addMonths(moveIn, num(months)) : null;

  return (
    <form
      method="post"
      noValidate
      className="card panel stack-form agreement-editor"
      aria-labelledby="editor-title"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(canSend ? 'send' : 'save');
      }}
    >
      <h2 id="editor-title">
        {mode === 'draft' ? t('editor.titleDraft') : t('editor.titleChange')}
      </h2>
      {alert && <FormAlert key={attempt} message={alert} />}

      <fieldset className="editor-section">
        <legend>{t('sections.dates')}</legend>
        <div className="field-row">
          <Field
            name="dates.moveIn"
            type="date"
            label={t('f.moveIn')}
            value={moveIn}
            onChange={(e) => setMoveIn(e.target.value)}
            errorKey={errors['dates.moveIn']}
            required
          />
          <Field
            name="dates.months"
            type="number"
            inputMode="numeric"
            min={1}
            max={36}
            label={t('f.months')}
            value={months}
            onChange={(e) => setMonths(e.target.value)}
            errorKey={errors['dates.months']}
            required
          />
        </div>
        {end && (
          <p className="muted" aria-live="polite">
            {t('f.plannedEnd')}: {longDate(end, locale)}
          </p>
        )}
        <SelectField
          name="dates.trialDays"
          label={t('f.trialDays')}
          value={trialDays}
          onChange={setTrialDays}
          options={TRIAL_DAY_OPTIONS.map((d) => ({
            value: String(d),
            label: t('f.trialValue', { days: d }),
          }))}
          errorKey={errors['dates.trialDays']}
        />
      </fieldset>

      <fieldset className="editor-section">
        <legend>{t('sections.money')}</legend>
        <Field
          name="money.monthlyRent"
          type="number"
          inputMode="numeric"
          min={0}
          label={t('f.monthlyRent')}
          value={rent}
          onChange={(e) => setRent(e.target.value)}
          errorKey={errors['money.monthlyRent']}
          required
        />
        <Check name="money.billsIncluded" checked={billsIncluded} onChange={setBillsIncluded}>
          {t('f.billsIncluded')}
        </Check>
        {!billsIncluded && (
          <Field
            name="money.monthlyBills"
            type="number"
            inputMode="numeric"
            min={0}
            label={t('f.monthlyBills')}
            value={bills}
            onChange={(e) => setBills(e.target.value)}
            errorKey={errors['money.monthlyBills']}
          />
        )}
        <Field
          name="money.otherCharges"
          type="number"
          inputMode="numeric"
          min={0}
          label={t('f.otherCharges')}
          value={other}
          onChange={(e) => setOther(e.target.value)}
          errorKey={errors['money.otherCharges']}
        />
        {Number.isFinite(total) && (
          <p className="notice notice-info" aria-live="polite">
            {t('f.total')}: {money(total, locale)}
          </p>
        )}
        <Field
          name="money.deposit"
          type="number"
          inputMode="numeric"
          min={0}
          label={t('f.deposit')}
          hint={t('f.depositHint')}
          value={deposit}
          onChange={(e) => setDeposit(e.target.value)}
          errorKey={errors['money.deposit']}
        />
        <SelectField
          name="money.paymentDay"
          label={t('f.paymentDay')}
          value={paymentDay}
          onChange={setPaymentDay}
          options={Array.from({ length: 28 }, (_, i) => ({
            value: String(i + 1),
            label: t('f.paymentDayValue', { day: i + 1 }),
          }))}
        />
      </fieldset>

      <fieldset className="editor-section">
        <legend>{t('sections.help')}</legend>
        <SelectField
          name="help.hoursPerWeek"
          label={t('f.hoursPerWeek')}
          hint={t('f.hoursHint', { max: maxHours })}
          value={hours}
          onChange={setHours}
          options={Array.from({ length: maxHours + 1 }, (_, h) => ({
            value: String(h),
            label: h === 0 ? t('f.noHelp') : t('f.hoursValue', { hours: h }),
          }))}
          errorKey={errors['help.hoursPerWeek']}
        />
        {hoursN > 0 && (
          <>
            <Group
              id="help.categories"
              legend={t('f.categories')}
              className="group check-grid"
              errorKey={errors['help.categories']}
            >
              {ASSISTANCE_CATEGORIES.map((c) => (
                <Check
                  key={c}
                  name="help.categories"
                  checked={categories.includes(c)}
                  onChange={(on) => setCategories(toggle(categories, c, on))}
                >
                  {to(`cat.${c}.t`)}
                </Check>
              ))}
            </Group>
            <Field
              name="help.usualTimes"
              label={t('f.usualTimes')}
              hint={t('f.usualTimesHint')}
              maxLength={200}
              value={usualTimes}
              onChange={(e) => setUsualTimes(e.target.value)}
            />
          </>
        )}
      </fieldset>

      <fieldset className="editor-section">
        <legend>{t('sections.house')}</legend>
        <Group id="house.rules" legend={t('f.rules')} className="group check-grid">
          {HOUSE_RULES.map((r) => (
            <Check
              key={r}
              name="house.rules"
              checked={rules.includes(r)}
              onChange={(on) => setRules(toggle(rules, r, on))}
            >
              {to(`rule.${r}`)}
            </Check>
          ))}
        </Group>
        <Group id="house.smoking" legend={t('f.smoking')}>
          {HOUSEHOLD_SMOKING.map((s) => (
            <Choice
              key={s}
              name="house.smoking"
              value={s}
              checked={smoking === s}
              onChange={() => setSmoking(s)}
              title={tl(`smoking.${s}`)}
            />
          ))}
        </Group>
        <Group id="house.sharedSpaces" legend={t('f.sharedSpaces')} className="group check-grid">
          {SHARED_SPACES.map((s) => (
            <Check
              key={s}
              name="house.sharedSpaces"
              checked={spaces.includes(s)}
              onChange={(on) => setSpaces(toggle(spaces, s, on))}
            >
              {t(`spaces.${s}`)}
            </Check>
          ))}
        </Group>
        <TextArea
          name="house.guests"
          label={t('f.guests')}
          hint={t('f.guestsHint')}
          optional
          rows={2}
          maxLength={300}
          value={guests}
          onChange={setGuests}
        />
      </fieldset>

      <TextArea
        name="notes"
        label={t('f.notes')}
        hint={t('f.notesHint')}
        optional
        rows={3}
        maxLength={1000}
        value={notes}
        onChange={setNotes}
      />
      <details className="fixed-clauses">
        <summary>{t('sections.clauses')}</summary>
        <p className="muted">{t('editor.fixedNote')}</p>
        <ol className="clause-list">
          {FIXED_CLAUSES.map((c) => (
            <li key={c}>
              {t(`clause.${c}`, { trial: NOTICE_DAYS_TRIAL, after: NOTICE_DAYS_AFTER })}
            </li>
          ))}
        </ol>
      </details>

      {saved && (
        <p className="notice notice-info" role="status">
          {t('editor.saved')}
        </p>
      )}
      <div className="row-wrap">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy
            ? t('editor.sending')
            : mode === 'draft'
              ? t('editor.send')
              : t('editor.sendChange')}
        </button>
        {mode === 'draft' && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => void submit('save')}
          >
            {t('editor.save')}
          </button>
        )}
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {t('editor.cancel')}
          </button>
        )}
      </div>
    </form>
  );
}
