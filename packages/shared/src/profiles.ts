import { ASSISTANCE_CATEGORIES, HOUSE_RULES, MODEL_V0 } from '@homebridge/matching';
import { z } from 'zod';
import { DisplayNameSchema, LOCALES } from './auth.js';

// Catalogs re-exported so the web app can build forms from the same lists the engine uses.
export {
  ASSISTANCE_CATEGORIES,
  HOUSE_RULES,
  LIFESTYLE_ITEMS,
  SOCIAL_ITEMS,
} from '@homebridge/matching';

const Likert = z.number().int().min(1).max(5);

/** Used only to honour housemate preferences; never shown on a profile. */
export const GENDERS = ['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED'] as const;
export const HOUSEMATE_GENDER_PREFERENCES = ['ANY', 'FEMALE', 'MALE'] as const;
const IsoDate = z.iso.date();
const LanguageCode = z.string().regex(/^[a-z]{2}$/);

export const LifestyleSchema = z
  .object({
    sleepSchedule: Likert,
    noiseLevel: Likert,
    guestFrequency: Likert,
    tidiness: Likert,
  })
  .partial()
  .strict();

export const SocialSchema = z
  .object({ interactionLevel: Likert, sharedMeals: Likert })
  .partial()
  .strict();

/**
 * Partial update of the student's own profile. Every field is optional; `null` clears a value.
 * Assistance is capped at 6 hours a week and limited to the allowed catalog (no care tasks).
 */
export const StudentProfilePatchSchema = z
  .object({
    displayName: DisplayNameSchema,
    bio: z.string().trim().max(600).nullable(),
    universityId: z.uuid().nullable(),
    fieldOfStudy: z.string().trim().max(100).nullable(),
    languages: z.array(LanguageCode).max(10),
    budget: z
      .object({ max: z.number().int().min(0).max(1_000_000), mandatory: z.boolean() })
      .strict()
      .nullable(),
    dates: z
      .object({ moveIn: IsoDate, desiredMonths: z.number().int().min(1).max(36) })
      .strict()
      .nullable(),
    lifestyle: LifestyleSchema,
    social: SocialSchema,
    assistance: z
      .object({
        maxWeeklyHours: z.number().int().min(0).max(6),
        categories: z.array(z.enum(ASSISTANCE_CATEGORIES)).max(ASSISTANCE_CATEGORIES.length),
      })
      .strict()
      .nullable(),
    smokingPreference: z.enum(['NEVER', 'OUTSIDE_OK', 'ANY']),
    petsPreference: z.enum(['NONE', 'OK']),
    preferredCommuteMinutes: z.number().int().min(1).max(240).nullable(),
    gender: z.enum(GENDERS),
    housemateGenderPreference: z.enum(HOUSEMATE_GENDER_PREFERENCES),
    ruleAnswers: z.partialRecord(z.enum(HOUSE_RULES), z.boolean()),
    onboardingStep: z.number().int().min(0).max(20),
    locale: z.enum(LOCALES),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { error: 'EMPTY_PATCH' });
export type StudentProfilePatch = z.infer<typeof StudentProfilePatchSchema>;

export const HostProfilePatchSchema = z
  .object({
    displayName: DisplayNameSchema,
    bio: z.string().trim().max(600).nullable(),
    generalArea: z.string().trim().max(120).nullable(),
    languages: z.array(LanguageCode).max(10),
    householdDescription: z.string().trim().max(600).nullable(),
    gender: z.enum(GENDERS),
    housemateGenderPreference: z.enum(HOUSEMATE_GENDER_PREFERENCES),
    onboardingStep: z.number().int().min(0).max(20),
    locale: z.enum(LOCALES),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { error: 'EMPTY_PATCH' });
export type HostProfilePatch = z.infer<typeof HostProfilePatchSchema>;

/**
 * Fields a student must fill before onboarding is complete (MVP_SPEC US-2.1).
 * Everything else improves match confidence but is optional.
 */
export const STUDENT_REQUIRED_FOR_ONBOARDING = [
  'displayName',
  'gender',
  'universityId',
  'budget',
  'dates',
  'lifestyle',
  'assistance',
] as const;

/** Taken from the compatibility engine so onboarding and matching can never disagree. */
export const MIN_LIFESTYLE_ITEMS = MODEL_V0.minLifestyleItems;

export const HOST_REQUIRED_FOR_ONBOARDING = [
  'displayName',
  'gender',
  'generalArea',
  'householdDescription',
] as const;
