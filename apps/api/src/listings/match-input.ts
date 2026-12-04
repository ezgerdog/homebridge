import type {
  AssistanceCategory,
  HouseRuleKey,
  Likert,
  ListingMatchInput,
  StudentMatchInput,
} from '@homebridge/matching';
import type { StudentProfileView } from '../profiles/profiles.repository.js';
import {
  assistanceLevel,
  type Gender,
  type HousematePref,
  type ListingRecord,
} from './listings.repository.js';

type LikertMap<K extends string> = Partial<Record<K, Likert>>;

/** Translates a stored student profile into the engine's input (no protected attributes). */
export function studentMatchInput(
  p: StudentProfileView,
  distanceKm: number | null,
): StudentMatchInput {
  return {
    profileVersion: p.version,
    budget: { maxMonthlyTotal: p.budget?.max ?? null, mandatory: p.budget?.mandatory ?? false },
    dates: p.dates,
    lifestyle: p.lifestyle as LikertMap<keyof StudentMatchInput['lifestyle']>,
    social: p.social as LikertMap<keyof StudentMatchInput['social']>,
    assistance: p.assistance
      ? {
          maxWeeklyHours: p.assistance.maxWeeklyHours,
          categories: p.assistance.categories as AssistanceCategory[],
        }
      : null,
    ruleAcceptance: p.ruleAnswers as Partial<Record<HouseRuleKey, boolean>>,
    dealBreakers: { smoking: p.smokingPreference, pets: p.petsPreference },
    preferredCommuteMinutes: p.preferredCommuteMinutes,
    distanceKm,
  };
}

/** Only complete (non-draft) listings can be evaluated; callers check `isMatchable` first. */
export function isMatchable(l: ListingRecord): boolean {
  return l.totalMonthlyCost !== null && l.availableFrom !== null;
}

export function listingMatchInput(l: ListingRecord): ListingMatchInput {
  return {
    listingVersion: l.version,
    status: l.status,
    totalMonthlyCost: l.totalMonthlyCost ?? 0,
    availability: {
      from: l.availableFrom ?? '1970-01-01',
      to: l.availableTo,
      minMonths: l.minMonths,
      maxMonths: l.maxMonths,
    },
    householdLifestyle: l.householdLifestyle as LikertMap<
      keyof ListingMatchInput['householdLifestyle']
    >,
    householdSocial: l.householdSocial as LikertMap<keyof ListingMatchInput['householdSocial']>,
    requestedAssistance: {
      level: assistanceLevel(
        l.assistance.weeklyHours,
      ) as ListingMatchInput['requestedAssistance']['level'],
      weeklyHours: l.assistance.weeklyHours,
      categories: l.assistance.categories as AssistanceCategory[],
    },
    softRules: l.rules.filter((r) => !r.mandatory).map((r) => r.rule as HouseRuleKey),
    smokingInHousehold: l.smokingInHousehold,
    petsInHousehold: l.petsInHousehold,
    householdConstraints: l.rules
      .filter((r) => r.mandatory)
      .map((r) => ({ kind: 'MANDATORY_RULE' as const, rule: r.rule as HouseRuleKey })),
  };
}

const prefAccepts = (pref: HousematePref, gender: Gender | null): boolean =>
  pref === 'ANY' || gender === pref;

/**
 * Housemate gender preference (ADR-0008): a pure eligibility filter applied in both
 * directions. It never reaches the scoring engine, and the other party's gender is never
 * shown. A missing or undisclosed gender only satisfies "ANY".
 */
export function housematePreferencesAllow(
  student: { gender: Gender | null; housematePreference: HousematePref },
  host: { gender: Gender | null; housematePreference: HousematePref },
): boolean {
  return (
    prefAccepts(student.housematePreference, host.gender) &&
    prefAccepts(host.housematePreference, student.gender)
  );
}

/** Great-circle distance in km, rounded to 0.1 km. */
export function distanceKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 10) / 10;
}
