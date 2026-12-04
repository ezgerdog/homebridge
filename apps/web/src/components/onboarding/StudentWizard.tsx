'use client';

import {
  ASSISTANCE_CATEGORIES,
  HOUSE_RULES,
  LIFESTYLE_ITEMS,
  MIN_LIFESTYLE_ITEMS,
  SOCIAL_ITEMS,
  StudentProfilePatchSchema,
} from '@homebridge/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Field } from '@/components/Field';
import { PhotoPicker } from '@/components/PhotoPicker';
import type { FieldErrors } from '@/lib/form-errors';
import { Check, Choice, Group, LabelText, Likert, SelectField, TextArea } from './controls';
import { GenderFields } from './GenderFields';
import { ReviewList, type ReviewRow } from './ReviewList';
import {
  LANGUAGE_OPTIONS,
  type Gender,
  type HousematePref,
  type StudentProfile,
  type University,
} from './types';
import { useWizard } from './use-wizard';
import { WizardShell } from './WizardShell';

const STEPS = ['about', 'budget', 'routine', 'help', 'living', 'review'] as const;
const HOUR_CHOICES = [0, 2, 4, 6] as const;

type Lifestyle = StudentProfile['lifestyle'];
type Social = StudentProfile['social'];

function todayIso(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

const toInt = (v: string): number | undefined =>
  /^\d+$/.test(v.trim()) ? Number(v.trim()) : undefined;

export function StudentWizard({
  initial,
  universities,
  initialIndex,
}: {
  initial: StudentProfile;
  universities: University[];
  initialIndex: number;
}) {
  const t = useTranslations('onboarding');
  const tf = useTranslations('dashboard.fields');
  const locale = useLocale();

  const [profile, setProfile] = useState(initial);
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [gender, setGender] = useState<Gender | undefined>(initial.gender ?? undefined);
  const [genderPref, setGenderPref] = useState<HousematePref>(initial.housemateGenderPreference);
  const [universityId, setUniversityId] = useState(initial.universityId ?? '');
  const [fieldOfStudy, setFieldOfStudy] = useState(initial.fieldOfStudy ?? '');
  const [languages, setLanguages] = useState<string[]>(initial.languages);
  const [bio, setBio] = useState(initial.bio ?? '');
  const [budgetMax, setBudgetMax] = useState(initial.budget ? String(initial.budget.max) : '');
  const [budgetFirm, setBudgetFirm] = useState(initial.budget?.mandatory ?? false);
  const [moveIn, setMoveIn] = useState(initial.dates?.moveIn ?? '');
  const [months, setMonths] = useState(initial.dates ? String(initial.dates.desiredMonths) : '');
  const [lifestyle, setLifestyle] = useState<Lifestyle>(initial.lifestyle);
  const [social, setSocial] = useState<Social>(initial.social);
  const [hours, setHours] = useState<number | undefined>(initial.assistance?.maxWeeklyHours);
  const [categories, setCategories] = useState<string[]>(initial.assistance?.categories ?? []);
  const [smoking, setSmoking] = useState(initial.smokingPreference);
  const [pets, setPets] = useState(initial.petsPreference);
  const [commute, setCommute] = useState(
    initial.preferredCommuteMinutes ? String(initial.preferredCommuteMinutes) : '',
  );
  const [rules, setRules] = useState<Record<string, boolean>>(initial.ruleAnswers);

  const w = useWizard<StudentProfile>({
    total: STEPS.length,
    initialIndex,
    endpoint: '/profiles/me/student',
    schema: StudentProfilePatchSchema,
    onSaved: setProfile,
  });
  const step = STEPS[w.index] ?? 'review';
  const isLast = step === 'review';

  const toggle = (list: string[], value: string, on: boolean) =>
    on ? [...new Set([...list, value])] : list.filter((v) => v !== value);

  /** Client-side checks for what the shared schema treats as optional but onboarding requires. */
  function stepPatch(): { patch: Record<string, unknown>; errors: FieldErrors } {
    const errors: FieldErrors = {};
    switch (step) {
      case 'about':
        if (!displayName.trim()) errors['displayName'] = 'required';
        if (!gender) errors['gender'] = 'required';
        if (!universityId) errors['universityId'] = 'required';
        return {
          errors,
          patch: {
            displayName,
            ...(gender ? { gender } : {}),
            housemateGenderPreference: genderPref,
            universityId: universityId || null,
            fieldOfStudy: fieldOfStudy.trim() || null,
            languages,
            bio: bio.trim() || null,
          },
        };
      case 'budget': {
        const max = toInt(budgetMax);
        const m = toInt(months);
        if (max === undefined) errors['budgetMax'] = budgetMax.trim() ? 'invalid' : 'required';
        if (!moveIn) errors['moveIn'] = 'required';
        else if (moveIn < todayIso()) errors['moveIn'] = 'DATE_IN_PAST';
        if (m === undefined) errors['desiredMonths'] = months.trim() ? 'invalid' : 'required';
        return {
          errors,
          patch: {
            budget: max === undefined ? null : { max, mandatory: budgetFirm },
            dates: m === undefined || !moveIn ? null : { moveIn, desiredMonths: m },
          },
        };
      }
      case 'routine': {
        const answered = LIFESTYLE_ITEMS.filter((k) => lifestyle[k] !== undefined).length;
        if (answered < MIN_LIFESTYLE_ITEMS) errors['lifestyle'] = 'LIFESTYLE_MIN';
        return { errors, patch: { lifestyle, social } };
      }
      case 'help':
        if (hours === undefined) errors['hours'] = 'required';
        else if (hours > 0 && categories.length === 0) errors['categories'] = 'CATEGORY_REQUIRED';
        return {
          errors,
          patch: {
            assistance:
              hours === undefined
                ? null
                : { maxWeeklyHours: hours, categories: hours > 0 ? categories : [] },
          },
        };
      case 'living': {
        const c = toInt(commute);
        if (commute.trim() && c === undefined) errors['commute'] = 'invalid';
        return {
          errors,
          patch: {
            smokingPreference: smoking,
            petsPreference: pets,
            preferredCommuteMinutes: c ?? null,
            ruleAnswers: Object.fromEntries(HOUSE_RULES.map((r) => [r, rules[r] === true])),
          },
        };
      }
      default:
        return { errors, patch: {} };
    }
  }

  async function onSubmit(mode: 'next' | 'later') {
    if (isLast) {
      await w.complete();
      return;
    }
    const { patch, errors } = stepPatch();
    if (Object.keys(errors).length > 0) {
      w.fail(errors);
      return;
    }
    const nextIndex = mode === 'next' ? w.index + 1 : w.index;
    const saved = await w.save({ ...patch, onboardingStep: nextIndex });
    if (!saved) return;
    if (mode === 'later') w.later();
    else w.go(nextIndex);
  }

  const universityName = (id: string | null) => {
    const u = universities.find((x) => x.id === id);
    return u ? (locale === 'tr' ? u.nameTr : u.nameEn) : undefined;
  };
  const money = (n: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'TRY',
      maximumFractionDigits: 0,
    }).format(n);
  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
      new Date(`${iso}T00:00:00Z`),
    );

  const rows: ReviewRow[] = [
    { label: t('summary.displayName'), value: profile.displayName, step: 0 },
    {
      label: t('summary.gender'),
      value: profile.gender ? t(`gender.${profile.gender}`) : undefined,
      step: 0,
    },
    {
      label: t('summary.housemateGenderPreference'),
      value: t(`pref.${profile.housemateGenderPreference}`),
      step: 0,
    },
    { label: t('summary.universityId'), value: universityName(profile.universityId), step: 0 },
    { label: t('summary.fieldOfStudy'), value: profile.fieldOfStudy ?? undefined, step: 0 },
    {
      label: t('summary.languages'),
      value: profile.languages.map((l) => t(`lang.${l}` as 'lang.tr')).join(', ') || undefined,
      step: 0,
    },
    {
      label: t('summary.budget'),
      value: profile.budget
        ? `${t('review.budgetValue', { amount: money(profile.budget.max) })}${profile.budget.mandatory ? ` ${t('review.budgetFirm')}` : ''}`
        : undefined,
      step: 1,
    },
    {
      label: t('summary.dates'),
      value: profile.dates
        ? t('review.datesValue', {
            date: date(profile.dates.moveIn),
            months: profile.dates.desiredMonths,
          })
        : undefined,
      step: 1,
    },
    {
      label: t('summary.lifestyle'),
      value: t('answered', {
        count: LIFESTYLE_ITEMS.filter((k) => profile.lifestyle[k] !== undefined).length,
        total: LIFESTYLE_ITEMS.length,
      }),
      step: 2,
    },
    {
      label: t('summary.assistance'),
      value: profile.assistance
        ? profile.assistance.maxWeeklyHours === 0
          ? t('review.companionship')
          : t('review.hoursValue', { hours: profile.assistance.maxWeeklyHours })
        : undefined,
      step: 3,
    },
    {
      label: t('summary.categories'),
      value:
        profile.assistance?.categories.map((c) => t(`cat.${c}.t` as 'cat.WALKS.t')).join(', ') ||
        undefined,
      step: 3,
    },
    {
      label: t('summary.smokingPreference'),
      value: t(`smoking.${profile.smokingPreference}`),
      step: 4,
    },
    { label: t('summary.petsPreference'), value: t(`pets.${profile.petsPreference}`), step: 4 },
    {
      label: t('summary.preferredCommuteMinutes'),
      value: profile.preferredCommuteMinutes
        ? t('review.minutes', { minutes: profile.preferredCommuteMinutes })
        : undefined,
      step: 4,
    },
    {
      label: t('summary.ruleAnswers'),
      value:
        HOUSE_RULES.filter((r) => profile.ruleAnswers[r] === true)
          .map((r) => t(`rule.${r}`))
          .join(', ') || t('none'),
      step: 4,
    },
  ];

  return (
    <WizardShell
      steps={STEPS.map((s) => t(`steps.${s}`))}
      index={w.index}
      busy={w.busy}
      alert={w.alert}
      attempt={w.attempt}
      isLast={isLast}
      onBack={() => w.go(w.index - 1)}
      onSubmit={(mode) => void onSubmit(mode)}
    >
      {step === 'about' && (
        <>
          <PhotoPicker initialUrl={profile.photoUrl} name={displayName} />
          <Field
            name="displayName"
            label={t('f.displayName')}
            hint={t('f.displayNameHint')}
            autoComplete="given-name"
            maxLength={60}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            errorKey={w.errors['displayName']}
            required
          />
          <GenderFields
            audience="student"
            gender={gender}
            onGender={setGender}
            preference={genderPref}
            onPreference={setGenderPref}
            errorKey={w.errors['gender']}
          />
          <SelectField
            name="universityId"
            label={t('f.university')}
            placeholder={t('f.universityPlaceholder')}
            value={universityId}
            onChange={setUniversityId}
            options={universities.map((u) => ({
              value: u.id,
              label: `${locale === 'tr' ? u.nameTr : u.nameEn} (${u.city})`,
            }))}
            errorKey={w.errors['universityId']}
          />
          <Field
            name="fieldOfStudy"
            label={`${t('f.fieldOfStudy')} (${t('optional')})`}
            maxLength={100}
            value={fieldOfStudy}
            onChange={(e) => setFieldOfStudy(e.target.value)}
            errorKey={w.errors['fieldOfStudy']}
          />
          <Group
            id="languages"
            legend={<LabelText label={t('f.languages')} optional />}
            className="group group-inline"
          >
            {LANGUAGE_OPTIONS.map((l) => (
              <Check
                key={l}
                name="languages"
                checked={languages.includes(l)}
                onChange={(on) => setLanguages(toggle(languages, l, on))}
              >
                {t(`lang.${l}`)}
              </Check>
            ))}
          </Group>
          <TextArea
            name="bio"
            label={t('f.bio')}
            hint={t('f.bioHint')}
            optional
            maxLength={600}
            rows={4}
            value={bio}
            onChange={setBio}
            errorKey={w.errors['bio']}
          />
        </>
      )}

      {step === 'budget' && (
        <>
          <Field
            name="budgetMax"
            label={t('f.budgetMax')}
            hint={t('f.budgetMaxHint')}
            inputMode="numeric"
            autoComplete="off"
            value={budgetMax}
            onChange={(e) => setBudgetMax(e.target.value)}
            errorKey={w.errors['budgetMax']}
            required
          />
          <Check name="budgetFirm" checked={budgetFirm} onChange={setBudgetFirm}>
            {t('f.budgetFirm')}
          </Check>
          <Field
            name="moveIn"
            type="date"
            label={t('f.moveIn')}
            min={todayIso()}
            value={moveIn}
            onChange={(e) => setMoveIn(e.target.value)}
            errorKey={w.errors['moveIn']}
            required
          />
          <Field
            name="desiredMonths"
            label={t('f.desiredMonths')}
            hint={t('f.desiredMonthsHint')}
            inputMode="numeric"
            value={months}
            onChange={(e) => setMonths(e.target.value)}
            errorKey={w.errors['desiredMonths']}
            required
          />
        </>
      )}

      {step === 'routine' && (
        <>
          <Group
            id="lifestyle"
            legend={t('steps.routine')}
            hint={t('f.routineIntro')}
            errorKey={w.errors['lifestyle']}
            className="group group-plain"
            hideLegend
          >
            {LIFESTYLE_ITEMS.map((k) => (
              <Likert
                key={k}
                name={k}
                question={t(`likert.${k}.q`)}
                low={t(`likert.${k}.low`)}
                high={t(`likert.${k}.high`)}
                value={lifestyle[k]}
                onChange={(v) => setLifestyle({ ...lifestyle, [k]: v })}
              />
            ))}
          </Group>
          {SOCIAL_ITEMS.map((k) => (
            <Likert
              key={k}
              name={k}
              question={t(`likert.${k}.q`)}
              low={t(`likert.${k}.low`)}
              high={t(`likert.${k}.high`)}
              value={social[k]}
              onChange={(v) => setSocial({ ...social, [k]: v })}
            />
          ))}
        </>
      )}

      {step === 'help' && (
        <>
          <p className="notice notice-safety">{t('f.notCare')}</p>
          <Group
            id="hours"
            legend={t('f.hoursLegend')}
            errorKey={w.errors['hours']}
            className="choices"
          >
            {HOUR_CHOICES.map((h) => (
              <Choice
                key={h}
                name="hours"
                value={String(h)}
                checked={hours === h}
                onChange={() => setHours(h)}
                title={t(`hours.${h}.title`)}
                desc={t(`hours.${h}.desc`)}
              />
            ))}
          </Group>
          {hours !== undefined && hours > 0 && (
            <Group
              id="categories"
              legend={t('f.categoriesLegend')}
              hint={t('f.categoriesHint')}
              errorKey={w.errors['categories']}
            >
              {ASSISTANCE_CATEGORIES.map((c) => (
                <Check
                  key={c}
                  name="categories"
                  checked={categories.includes(c)}
                  onChange={(on) => setCategories(toggle(categories, c, on))}
                >
                  <strong>{t(`cat.${c}.t`)}</strong>
                  <span className="check-desc">{t(`cat.${c}.d`)}</span>
                </Check>
              ))}
            </Group>
          )}
        </>
      )}

      {step === 'living' && (
        <>
          <Group id="smoking" legend={t('f.smoking')} className="choices">
            {(['NEVER', 'OUTSIDE_OK', 'ANY'] as const).map((v) => (
              <Choice
                key={v}
                name="smoking"
                value={v}
                checked={smoking === v}
                onChange={() => setSmoking(v)}
                title={t(`smoking.${v}`)}
              />
            ))}
          </Group>
          <Group id="pets" legend={t('f.pets')} className="choices">
            {(['NONE', 'OK'] as const).map((v) => (
              <Choice
                key={v}
                name="pets"
                value={v}
                checked={pets === v}
                onChange={() => setPets(v)}
                title={t(`pets.${v}`)}
              />
            ))}
          </Group>
          <Field
            name="commute"
            label={`${t('f.commute')} (${t('optional')})`}
            hint={t('f.commuteHint')}
            inputMode="numeric"
            value={commute}
            onChange={(e) => setCommute(e.target.value)}
            errorKey={w.errors['commute']}
          />
          <Group id="rules" legend={t('f.rulesLegend')} hint={t('f.rulesHint')}>
            {HOUSE_RULES.map((r) => (
              <Check
                key={r}
                name="rules"
                checked={rules[r] === true}
                onChange={(on) => setRules({ ...rules, [r]: on })}
              >
                {t(`rule.${r}`)}
              </Check>
            ))}
          </Group>
        </>
      )}

      {step === 'review' && (
        <ReviewList
          intro={t('review.intro')}
          rows={rows}
          missing={profile.missingForOnboarding.map((f) => tf(f as 'budget'))}
          onEdit={(i) => w.go(i)}
        />
      )}
    </WizardShell>
  );
}
