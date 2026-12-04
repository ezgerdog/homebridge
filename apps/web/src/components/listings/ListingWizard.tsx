'use client';

import {
  ACCESSIBILITY_FEATURES,
  AMENITIES,
  ASSISTANCE_CATEGORIES,
  DISTRICTS,
  HOUSE_RULES,
  HOUSEHOLD_SMOKING,
  ListingCreateSchema,
  ListingPatchSchema,
  ROOM_TYPES,
} from '@homebridge/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { messageFor } from '@/components/auth/RegisterForm';
import { Field } from '@/components/Field';
import {
  Check,
  Choice,
  Group,
  Likert,
  SelectField,
  TextArea,
} from '@/components/onboarding/controls';
import { ReviewList, type ReviewRow } from '@/components/onboarding/ReviewList';
import { WizardShell } from '@/components/onboarding/WizardShell';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { api } from '@/lib/api-client';
import { fromProblem, fromZod, type FieldErrors } from '@/lib/form-errors';
import { longDate, money } from './format';
import { LIFESTYLE_KEYS, SOCIAL_KEYS, type LikertMap, type OwnerListing } from './types';

const STEPS = ['room', 'costs', 'household', 'help', 'review'] as const;
type RuleMode = 'off' | 'soft' | 'must';

/** API/Zod paths → the control that shows the error. */
const ALIASES: Record<string, string> = {
  'assistance.categories': 'categories',
  'assistance.weeklyHours': 'hours',
  assistance: 'hours',
  householdLifestyle: 'householdLifestyle',
};

function alias(errors: FieldErrors): FieldErrors {
  const out: FieldErrors = {};
  for (const [path, key] of Object.entries(errors)) out[ALIASES[path] ?? path] ??= key;
  return out;
}

const int = (s: string): number | undefined => (s.trim() === '' ? undefined : Number(s));

/**
 * The host's listing form, in five short steps. Step 1 creates a draft; later steps save
 * with PATCH, so a host can stop at any point and continue from "My listings".
 */
export function ListingWizard({
  initial,
  initialIndex,
  hostReady,
  demo,
}: {
  initial: OwnerListing | null;
  initialIndex: number;
  hostReady: boolean;
  demo: boolean;
}) {
  const t = useTranslations('listing');
  const to = useTranslations('onboarding');
  const te = useTranslations('errors');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();

  const [listing, setListing] = useState(initial);
  const [index, setIndex] = useState(initial ? initialIndex : 0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  // Step 1 — room and home
  const [title, setTitle] = useState(initial?.title ?? '');
  const [district, setDistrict] = useState(initial?.district ?? '');
  const [roomType, setRoomType] = useState(initial?.roomType ?? 'SINGLE_ROOM');
  const [privateBathroom, setPrivateBathroom] = useState(initial?.privateBathroom ?? false);
  const [furnished, setFurnished] = useState(initial?.furnished ?? true);
  const [kitchenAccess, setKitchenAccess] = useState(initial?.kitchenAccess ?? true);
  const [amenities, setAmenities] = useState<string[]>(initial?.amenities ?? []);
  const [access, setAccess] = useState<string[]>(initial?.accessibilityFeatures ?? []);
  const [description, setDescription] = useState(initial?.description ?? '');
  // Step 2 — rent and dates
  const [rent, setRent] = useState(initial?.rentMonthly?.toString() ?? '');
  const [utilitiesIncluded, setUtilitiesIncluded] = useState(initial?.utilitiesIncluded ?? false);
  const [utilities, setUtilities] = useState(initial?.utilitiesEstimate.toString() ?? '0');
  const [other, setOther] = useState(initial?.otherMonthlyCharges.toString() ?? '0');
  const [deposit, setDeposit] = useState(initial?.depositAmount.toString() ?? '0');
  const [availableFrom, setAvailableFrom] = useState(initial?.availableFrom ?? '');
  const [availableTo, setAvailableTo] = useState(initial?.availableTo ?? '');
  const [minMonths, setMinMonths] = useState(initial?.minMonths.toString() ?? '3');
  const [maxMonths, setMaxMonths] = useState(initial?.maxMonths?.toString() ?? '');
  // Step 3 — household
  const [lifestyle, setLifestyle] = useState<LikertMap>(initial?.householdLifestyle ?? {});
  const [social, setSocial] = useState<LikertMap>(initial?.householdSocial ?? {});
  const [smoking, setSmoking] = useState(initial?.smokingInHousehold ?? 'NONE');
  const [pets, setPets] = useState(initial?.petsInHousehold ?? false);
  const [rules, setRules] = useState<Record<string, RuleMode>>(
    Object.fromEntries((initial?.rules ?? []).map((r) => [r.rule, r.mandatory ? 'must' : 'soft'])),
  );
  // Step 4 — help
  const [hours, setHours] = useState(initial?.assistance.weeklyHours ?? 0);
  const [categories, setCategories] = useState<string[]>(initial?.assistance.categories ?? []);

  const step = STEPS[index] ?? 'review';
  const isLast = step === 'review';
  const toggle = (list: string[], value: string, on: boolean) =>
    on ? [...new Set([...list, value])] : list.filter((v) => v !== value);

  const fail = (fieldErrors: FieldErrors, message?: string) => {
    setAttempt((n) => n + 1);
    setErrors(fieldErrors);
    setAlert(message ?? te('summary'));
  };

  const go = (next: number, id = listing?.id) => {
    setErrors({});
    setAlert(undefined);
    setIndex(next);
    if (id)
      router.replace(
        { pathname: `/listings/${id}/edit`, query: { step: String(next + 1) } },
        { scroll: false },
      );
  };

  function stepPatch(): { patch: Record<string, unknown>; errors: FieldErrors } {
    const errs: FieldErrors = {};
    if (step === 'room') {
      if (title.trim().length < 5) errs['title'] = 'required';
      if (!district) errs['district'] = 'required';
      return {
        errors: errs,
        patch: {
          title: title.trim(),
          ...(district ? { district } : {}),
          roomType,
          privateBathroom,
          furnished,
          kitchenAccess,
          amenities,
          accessibilityFeatures: access,
          description: description.trim() || null,
        },
      };
    }
    if (step === 'costs') {
      if (int(rent) === undefined) errs['rentMonthly'] = 'required';
      if (!availableFrom) errs['availableFrom'] = 'required';
      if (int(minMonths) === undefined) errs['minMonths'] = 'required';
      return {
        errors: errs,
        patch: {
          ...(int(rent) !== undefined ? { rentMonthly: int(rent) } : {}),
          utilitiesIncluded,
          utilitiesEstimate: utilitiesIncluded ? 0 : (int(utilities) ?? 0),
          otherMonthlyCharges: int(other) ?? 0,
          depositAmount: int(deposit) ?? 0,
          ...(availableFrom ? { availableFrom } : {}),
          availableTo: availableTo || null,
          ...(int(minMonths) !== undefined ? { minMonths: int(minMonths) } : {}),
          maxMonths: int(maxMonths) ?? null,
        },
      };
    }
    if (step === 'household') {
      if (LIFESTYLE_KEYS.filter((k) => lifestyle[k] !== undefined).length < 2) {
        errs['householdLifestyle'] = 'LIFESTYLE_MIN';
      }
      return {
        errors: errs,
        patch: {
          householdLifestyle: lifestyle,
          householdSocial: social,
          smokingInHousehold: smoking,
          petsInHousehold: pets,
          rules: Object.entries(rules)
            .filter(([, mode]) => mode !== 'off')
            .map(([rule, mode]) => ({ rule, mandatory: mode === 'must' })),
        },
      };
    }
    if (hours > 0 && categories.length === 0) errs['categories'] = 'CATEGORY_REQUIRED';
    return {
      errors: errs,
      patch: { assistance: { weeklyHours: hours, categories: hours > 0 ? categories : [] } },
    };
  }

  async function save(patch: Record<string, unknown>): Promise<OwnerListing | undefined> {
    const schema = listing ? ListingPatchSchema : ListingCreateSchema;
    const parsed = schema.safeParse(patch);
    if (!parsed.success) {
      fail(alias(fromZod(parsed.error)));
      return undefined;
    }
    setBusy(true);
    const res = await api<OwnerListing>(listing ? `/listings/${listing.id}` : '/listings', {
      method: listing ? 'PATCH' : 'POST',
      body: parsed.data,
    });
    setBusy(false);
    if (!res.ok) {
      fail(alias(fromProblem(res.problem)), messageFor(res.problem.code, te));
      return undefined;
    }
    setListing(res.data);
    return res.data;
  }

  async function publish() {
    if (!listing) return;
    setBusy(true);
    const res = await api<OwnerListing>(`/listings/${listing.id}/submit`, {
      method: 'POST',
      body: {},
    });
    if (!res.ok) {
      setBusy(false);
      fail(alias(fromProblem(res.problem)), messageFor(res.problem.code, te));
      return;
    }
    router.push({ pathname: '/listings/mine', query: { published: '1' } });
    router.refresh();
  }

  async function onSubmit(mode: 'next' | 'later') {
    if (isLast) {
      await publish();
      return;
    }
    const { patch, errors: stepErrors } = stepPatch();
    if (Object.keys(stepErrors).length > 0) {
      fail(stepErrors);
      return;
    }
    const nextIndex = mode === 'next' ? index + 1 : index;
    const saved = await save({ ...patch, formStep: nextIndex });
    if (!saved) return;
    if (mode === 'later') {
      router.push('/listings/mine');
      router.refresh();
      return;
    }
    if (!initial && pathname.endsWith('/new')) {
      // The draft exists now; continue on its own edit page so a reload keeps the progress.
      router.replace({
        pathname: `/listings/${saved.id}/edit`,
        query: { step: String(nextIndex + 1) },
      });
      return;
    }
    go(nextIndex, saved.id);
  }

  // ---------------------------------------------------------------------------

  const total =
    int(rent) === undefined
      ? undefined
      : (int(rent) ?? 0) + (int(other) ?? 0) + (utilitiesIncluded ? 0 : (int(utilities) ?? 0));
  const answeredLifestyle = Object.keys(listing?.householdLifestyle ?? {}).length;
  const answeredSocial = Object.keys(listing?.householdSocial ?? {}).length;
  const l = listing;
  const rows: ReviewRow[] = l
    ? [
        { label: t('summary.title'), value: l.title, step: 0 },
        { label: t('summary.district'), value: l.district ?? undefined, step: 0 },
        {
          label: t('summary.roomType'),
          value: t(`roomType.${l.roomType}` as 'roomType.SINGLE_ROOM'),
          step: 0,
        },
        {
          label: t('summary.features'),
          value:
            [
              l.privateBathroom ? t('f.privateBathroom') : '',
              l.furnished ? t('f.furnished') : '',
              l.kitchenAccess ? t('f.kitchenAccess') : '',
            ]
              .filter(Boolean)
              .join(', ') || undefined,
          step: 0,
        },
        {
          label: t('summary.amenities'),
          value:
            l.amenities.map((a) => t(`amenity.${a}` as 'amenity.WIFI')).join(', ') || undefined,
          step: 0,
        },
        { label: t('summary.description'), value: l.description ?? undefined, step: 0 },
        {
          label: t('summary.cost'),
          value: l.totalMonthlyCost === null ? undefined : money(l.totalMonthlyCost, locale),
          step: 1,
        },
        { label: t('summary.deposit'), value: money(l.depositAmount, locale), step: 1 },
        {
          label: t('summary.dates'),
          value: l.availableFrom
            ? `${t('value.from', { from: longDate(l.availableFrom, locale) })} · ${
                l.maxMonths
                  ? t('value.months', { min: l.minMonths, max: l.maxMonths })
                  : t('value.minMonths', { min: l.minMonths })
              }`
            : undefined,
          step: 1,
        },
        {
          label: t('summary.household'),
          value:
            answeredLifestyle + answeredSocial > 0
              ? t('value.answered', { count: answeredLifestyle + answeredSocial })
              : undefined,
          step: 2,
        },
        { label: t('summary.smoking'), value: t(`smoking.${l.smokingInHousehold}`), step: 2 },
        {
          label: t('summary.pets'),
          value: l.petsInHousehold ? t('value.yes') : t('value.no'),
          step: 2,
        },
        {
          label: t('summary.rules'),
          value:
            l.rules
              .map(
                (r) =>
                  `${to(`rule.${r.rule}` as 'rule.QUIET_AFTER_22')} (${t(r.mandatory ? 'ruleMode.must' : 'ruleMode.soft')})`,
              )
              .join(', ') || to('none'),
          step: 2,
        },
        {
          label: t('summary.help'),
          value:
            l.assistance.weeklyHours === 0
              ? t('hours.none')
              : `${t('hours.n', { hours: l.assistance.weeklyHours })}: ${l.assistance.categories
                  .map((c) => to(`cat.${c}.t` as 'cat.ERRANDS.t'))
                  .join(', ')}`,
          step: 3,
        },
      ]
    : [];

  return (
    <WizardShell
      eyebrow={initial ? initial.title : t('newTitle')}
      steps={STEPS.map((s) => t(`steps.${s}`))}
      index={index}
      busy={busy}
      alert={alert}
      attempt={attempt}
      isLast={isLast}
      onBack={() => go(index - 1)}
      onSubmit={(mode) => void onSubmit(mode)}
      labels={{ finish: t('publish'), finishing: t('publishing'), later: t('saveDraft') }}
    >
      {step === 'room' && (
        <>
          <Field
            name="title"
            label={t('f.title')}
            hint={t('f.titleHint')}
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            errorKey={errors['title']}
            required
          />
          <SelectField
            name="district"
            label={t('f.district')}
            placeholder={t('f.districtPlaceholder')}
            value={district}
            onChange={setDistrict}
            options={DISTRICTS.map((d) => ({ value: d, label: d }))}
            errorKey={errors['district']}
          />
          <p className="hint" id="district-note">
            {t('f.districtHint')}
          </p>
          <Group id="roomType" legend={t('f.roomType')} className="group choices-grid">
            {ROOM_TYPES.map((r) => (
              <Choice
                key={r}
                name="roomType"
                value={r}
                checked={roomType === r}
                onChange={() => setRoomType(r)}
                title={t(`roomType.${r}`)}
              />
            ))}
          </Group>
          <Group id="features" legend={t('f.features')}>
            <Check name="privateBathroom" checked={privateBathroom} onChange={setPrivateBathroom}>
              {t('f.privateBathroom')}
            </Check>
            <Check name="furnished" checked={furnished} onChange={setFurnished}>
              {t('f.furnished')}
            </Check>
            <Check name="kitchenAccess" checked={kitchenAccess} onChange={setKitchenAccess}>
              {t('f.kitchenAccess')}
            </Check>
          </Group>
          <Group id="amenities" legend={t('f.amenities')} className="group check-grid">
            {AMENITIES.map((a) => (
              <Check
                key={a}
                name="amenities"
                checked={amenities.includes(a)}
                onChange={(on) => setAmenities(toggle(amenities, a, on))}
              >
                {t(`amenity.${a}`)}
              </Check>
            ))}
          </Group>
          <Group id="accessibility" legend={t('f.accessibility')} className="group check-grid">
            {ACCESSIBILITY_FEATURES.map((a) => (
              <Check
                key={a}
                name="accessibility"
                checked={access.includes(a)}
                onChange={(on) => setAccess(toggle(access, a, on))}
              >
                {t(`access.${a}`)}
              </Check>
            ))}
          </Group>
          <TextArea
            name="description"
            label={t('f.description')}
            hint={t('f.descriptionHint')}
            maxLength={2000}
            rows={5}
            value={description}
            onChange={setDescription}
            errorKey={errors['description']}
          />
        </>
      )}

      {step === 'costs' && (
        <>
          <Field
            name="rentMonthly"
            label={t('f.rent')}
            type="number"
            inputMode="numeric"
            min={0}
            value={rent}
            onChange={(e) => setRent(e.target.value)}
            errorKey={errors['rentMonthly']}
            required
          />
          <Check
            name="utilitiesIncluded"
            checked={utilitiesIncluded}
            onChange={setUtilitiesIncluded}
          >
            {t('f.utilitiesIncluded')}
          </Check>
          {!utilitiesIncluded && (
            <Field
              name="utilitiesEstimate"
              label={t('f.utilitiesEstimate')}
              hint={t('f.utilitiesHint')}
              type="number"
              inputMode="numeric"
              min={0}
              value={utilities}
              onChange={(e) => setUtilities(e.target.value)}
              errorKey={errors['utilitiesEstimate']}
            />
          )}
          <Field
            name="otherMonthlyCharges"
            label={t('f.otherCharges')}
            hint={t('f.otherHint')}
            type="number"
            inputMode="numeric"
            min={0}
            value={other}
            onChange={(e) => setOther(e.target.value)}
            errorKey={errors['otherMonthlyCharges']}
          />
          {total !== undefined && (
            <p className="notice notice-info" aria-live="polite">
              {t('f.total', { amount: money(total, locale) })}
            </p>
          )}
          <Field
            name="depositAmount"
            label={t('f.deposit')}
            hint={t('f.depositHint')}
            type="number"
            inputMode="numeric"
            min={0}
            value={deposit}
            onChange={(e) => setDeposit(e.target.value)}
            errorKey={errors['depositAmount']}
          />
          <div className="field-row">
            <Field
              name="availableFrom"
              label={t('f.availableFrom')}
              type="date"
              value={availableFrom}
              onChange={(e) => setAvailableFrom(e.target.value)}
              errorKey={errors['availableFrom']}
              required
            />
            <Field
              name="availableTo"
              label={t('f.availableTo')}
              hint={t('f.availableToHint')}
              type="date"
              value={availableTo}
              onChange={(e) => setAvailableTo(e.target.value)}
              errorKey={errors['availableTo']}
            />
          </div>
          <div className="field-row">
            <Field
              name="minMonths"
              label={t('f.minMonths')}
              type="number"
              inputMode="numeric"
              min={1}
              max={36}
              value={minMonths}
              onChange={(e) => setMinMonths(e.target.value)}
              errorKey={errors['minMonths']}
              required
            />
            <Field
              name="maxMonths"
              label={t('f.maxMonths')}
              hint={t('f.maxMonthsHint')}
              type="number"
              inputMode="numeric"
              min={1}
              max={36}
              value={maxMonths}
              onChange={(e) => setMaxMonths(e.target.value)}
              errorKey={errors['maxMonths']}
            />
          </div>
        </>
      )}

      {step === 'household' && (
        <>
          <Group
            id="householdLifestyle"
            legend={t('steps.household')}
            hideLegend
            hint={t('f.householdIntro')}
            errorKey={errors['householdLifestyle']}
          >
            {LIFESTYLE_KEYS.map((k) => (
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
            {SOCIAL_KEYS.map((k) => (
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
          </Group>
          <Group id="smoking" legend={t('f.smoking')}>
            {HOUSEHOLD_SMOKING.map((s) => (
              <Choice
                key={s}
                name="smoking"
                value={s}
                checked={smoking === s}
                onChange={() => setSmoking(s)}
                title={t(`smoking.${s}`)}
              />
            ))}
          </Group>
          <Check name="pets" checked={pets} onChange={setPets}>
            {t('f.pets')}
          </Check>
          <Group
            id="rules"
            legend={t('f.rulesLegend')}
            hint={t('f.rulesHint')}
            errorKey={errors['rules']}
          >
            <div className="rule-table">
              {HOUSE_RULES.map((r) => (
                <fieldset key={r} className="rule-row">
                  <legend>{to(`rule.${r}`)}</legend>
                  <div className="seg" role="presentation">
                    {(['off', 'soft', 'must'] as const).map((mode) => (
                      <label key={mode} className="seg-option">
                        <input
                          type="radio"
                          name={`rule-${r}`}
                          value={mode}
                          checked={(rules[r] ?? 'off') === mode}
                          onChange={() => setRules({ ...rules, [r]: mode })}
                        />
                        <span>{t(`ruleMode.${mode}`)}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
          </Group>
        </>
      )}

      {step === 'help' && (
        <>
          <p className="notice notice-info">{t('f.notCare')}</p>
          <Group
            id="hours"
            legend={t('f.hoursLegend')}
            className="group choices-grid"
            errorKey={errors['hours']}
          >
            {[0, 1, 2, 3, 4, 5, 6].map((h) => (
              <Choice
                key={h}
                name="hours"
                value={String(h)}
                checked={hours === h}
                onChange={() => setHours(h)}
                title={h === 0 ? t('hours.none') : t('hours.n', { hours: h })}
                {...(h === 0 ? { desc: t('hours.noneDesc') } : {})}
              />
            ))}
          </Group>
          {hours > 0 && (
            <Group
              id="categories"
              legend={t('f.categoriesLegend')}
              hint={t('f.categoriesHint')}
              errorKey={errors['categories']}
            >
              {ASSISTANCE_CATEGORIES.map((c) => (
                <Check
                  key={c}
                  name="categories"
                  checked={categories.includes(c)}
                  onChange={(on) => setCategories(toggle(categories, c, on))}
                >
                  <span className="font-bold">{to(`cat.${c}.t`)}</span>
                  <span className="block muted">{to(`cat.${c}.d`)}</span>
                </Check>
              ))}
            </Group>
          )}
        </>
      )}

      {step === 'review' && (
        <>
          {!hostReady && (
            <p className="notice notice-info">
              {t('review.hostProfileFirst')}{' '}
              <Link href="/onboarding">{t('review.hostProfileCta')}</Link>
            </p>
          )}
          <ReviewList
            intro={t('review.intro')}
            rows={rows}
            missing={(l?.missing ?? []).map((m) =>
              t(`missingField.${m}` as 'missingField.rentMonthly'),
            )}
            onEdit={(s) => go(s)}
          />
          {demo && <p className="muted">{t('review.demoNote')}</p>}
        </>
      )}
    </WizardShell>
  );
}
