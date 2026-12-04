'use client';

import { GENDERS, HOUSEMATE_GENDER_PREFERENCES } from '@homebridge/shared';
import { useTranslations } from 'next-intl';
import { Choice, Group } from './controls';
import type { Gender, HousematePref } from './types';

/** Gender (required, "prefer not to say" allowed) and the opt-in housemate preference (ADR-0008). */
export function GenderFields({
  audience,
  gender,
  onGender,
  preference,
  onPreference,
  errorKey,
}: {
  audience: 'student' | 'host';
  gender: Gender | undefined;
  onGender: (g: Gender) => void;
  preference: HousematePref;
  onPreference: (p: HousematePref) => void;
  errorKey: string | undefined;
}) {
  const t = useTranslations('onboarding');
  const host = audience === 'host';
  return (
    <>
      <Group
        id="gender"
        legend={t(host ? 'f.hostGender' : 'f.gender')}
        hint={t(host ? 'f.hostGenderHint' : 'f.genderHint')}
        errorKey={errorKey}
        className="choices choices-grid"
      >
        {GENDERS.map((g) => (
          <Choice
            key={g}
            name="gender"
            value={g}
            checked={gender === g}
            onChange={() => onGender(g)}
            title={t(`gender.${g}`)}
          />
        ))}
      </Group>
      <Group
        id="housemateGenderPreference"
        legend={t(host ? 'f.prefHost' : 'f.prefStudent')}
        hint={t('f.prefHint')}
        className="choices choices-grid"
      >
        {HOUSEMATE_GENDER_PREFERENCES.map((p) => (
          <Choice
            key={p}
            name="housemateGenderPreference"
            value={p}
            checked={preference === p}
            onChange={() => onPreference(p)}
            title={t(`pref.${p}`)}
          />
        ))}
      </Group>
    </>
  );
}
