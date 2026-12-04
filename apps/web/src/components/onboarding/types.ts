export type Gender = 'FEMALE' | 'MALE' | 'OTHER' | 'UNDISCLOSED';
export type HousematePref = 'ANY' | 'FEMALE' | 'MALE';

/** Shapes returned by GET/PATCH /api/v1/profiles/me (apps/api/src/profiles/profiles.repository.ts). */
export interface StudentProfile {
  role: 'STUDENT';
  displayName: string;
  bio: string | null;
  universityId: string | null;
  fieldOfStudy: string | null;
  languages: string[];
  budget: { max: number; mandatory: boolean } | null;
  dates: { moveIn: string; desiredMonths: number } | null;
  lifestyle: Partial<
    Record<'sleepSchedule' | 'noiseLevel' | 'guestFrequency' | 'tidiness', number>
  >;
  social: Partial<Record<'interactionLevel' | 'sharedMeals', number>>;
  assistance: { maxWeeklyHours: number; categories: string[] } | null;
  smokingPreference: 'NEVER' | 'OUTSIDE_OK' | 'ANY';
  petsPreference: 'NONE' | 'OK';
  preferredCommuteMinutes: number | null;
  gender: Gender | null;
  housemateGenderPreference: HousematePref;
  photoUrl: string | null;
  ruleAnswers: Record<string, boolean>;
  onboardingStep: number;
  onboardingCompletedAt: string | null;
  missingForOnboarding: string[];
}

export interface HostProfile {
  role: 'HOST';
  displayName: string;
  bio: string | null;
  generalArea: string | null;
  languages: string[];
  householdDescription: string | null;
  gender: Gender | null;
  housemateGenderPreference: HousematePref;
  photoUrl: string | null;
  onboardingStep: number;
  onboardingCompletedAt: string | null;
  missingForOnboarding: string[];
}

export interface University {
  id: string;
  nameEn: string;
  nameTr: string;
  city: string;
  isDemo: boolean;
}

export const LANGUAGE_OPTIONS = ['tr', 'en', 'de', 'fr', 'ar', 'ru', 'es'] as const;
