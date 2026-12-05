'use client';

import { HostProfilePatchSchema } from '@homebridge/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Field } from '@/components/Field';
import { PhotoPicker } from '@/components/PhotoPicker';
import type { FieldErrors } from '@/lib/form-errors';
import { Check, Group, LabelText, TextArea } from './controls';
import { GenderFields } from './GenderFields';
import { ReviewList, type ReviewRow } from './ReviewList';
import { LANGUAGE_OPTIONS, type Gender, type HostProfile, type HousematePref } from './types';
import { useWizard } from './use-wizard';
import { WizardShell } from './WizardShell';

const STEPS = ['about', 'home', 'review'] as const;

/** Three short steps; listings (room, rent, house rules) come in R8. */
export function HostWizard({
  initial,
  initialIndex,
  canEditPhoto = true,
}: {
  initial: HostProfile;
  initialIndex: number;
  /** A trusted contact can't change the host's photo (ADR-0013). */
  canEditPhoto?: boolean;
}) {
  const t = useTranslations('onboarding');
  const tf = useTranslations('dashboard.fields');
  const [profile, setProfile] = useState(initial);
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [gender, setGender] = useState<Gender | undefined>(initial.gender ?? undefined);
  const [genderPref, setGenderPref] = useState<HousematePref>(initial.housemateGenderPreference);
  const [generalArea, setGeneralArea] = useState(initial.generalArea ?? '');
  const [languages, setLanguages] = useState<string[]>(initial.languages);
  const [household, setHousehold] = useState(initial.householdDescription ?? '');
  const [bio, setBio] = useState(initial.bio ?? '');

  const w = useWizard<HostProfile>({
    total: STEPS.length,
    initialIndex,
    endpoint: '/profiles/me/host',
    schema: HostProfilePatchSchema,
    onSaved: setProfile,
  });
  const step = STEPS[w.index] ?? 'review';
  const isLast = step === 'review';

  function stepPatch(): { patch: Record<string, unknown>; errors: FieldErrors } {
    const errors: FieldErrors = {};
    if (step === 'about') {
      if (!displayName.trim()) errors['displayName'] = 'required';
      if (!gender) errors['gender'] = 'required';
      if (!generalArea.trim()) errors['generalArea'] = 'required';
      return {
        errors,
        patch: {
          displayName,
          ...(gender ? { gender } : {}),
          housemateGenderPreference: genderPref,
          generalArea: generalArea.trim() || null,
          languages,
        },
      };
    }
    if (!household.trim()) errors['householdDescription'] = 'required';
    return {
      errors,
      patch: { householdDescription: household.trim() || null, bio: bio.trim() || null },
    };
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
    { label: t('summary.generalArea'), value: profile.generalArea ?? undefined, step: 0 },
    {
      label: t('summary.languages'),
      value: profile.languages.map((l) => t(`lang.${l}` as 'lang.tr')).join(', ') || undefined,
      step: 0,
    },
    {
      label: t('summary.householdDescription'),
      value: profile.householdDescription ?? undefined,
      step: 1,
    },
    { label: t('summary.bio'), value: profile.bio ?? undefined, step: 1 },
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
          {canEditPhoto && <PhotoPicker initialUrl={profile.photoUrl} name={displayName} />}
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
            audience="host"
            gender={gender}
            onGender={setGender}
            preference={genderPref}
            onPreference={setGenderPref}
            errorKey={w.errors['gender']}
          />
          <Field
            name="generalArea"
            label={t('f.generalArea')}
            hint={t('f.generalAreaHint')}
            autoComplete="off"
            maxLength={120}
            value={generalArea}
            onChange={(e) => setGeneralArea(e.target.value)}
            errorKey={w.errors['generalArea']}
            required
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
                onChange={(on) =>
                  setLanguages(
                    on ? [...new Set([...languages, l])] : languages.filter((x) => x !== l),
                  )
                }
              >
                {t(`lang.${l}`)}
              </Check>
            ))}
          </Group>
        </>
      )}
      {step === 'home' && (
        <>
          <TextArea
            name="householdDescription"
            label={t('f.householdDescription')}
            hint={t('f.householdDescriptionHint')}
            maxLength={600}
            rows={5}
            value={household}
            onChange={setHousehold}
            errorKey={w.errors['householdDescription']}
            required
          />
          <TextArea
            name="bio"
            label={t('f.hostBio')}
            hint={t('f.hostBioHint')}
            optional
            maxLength={600}
            rows={4}
            value={bio}
            onChange={setBio}
            errorKey={w.errors['bio']}
          />
        </>
      )}
      {step === 'review' && (
        <ReviewList
          intro={t('review.intro')}
          rows={rows}
          missing={profile.missingForOnboarding.map((f) => tf(f as 'generalArea'))}
          onEdit={(i) => w.go(i)}
        />
      )}
    </WizardShell>
  );
}
