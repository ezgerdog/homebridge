import type { ListingMatchInput, StudentMatchInput } from '../src/index.js';

/**
 * A student and a listing that are compatible on every hard constraint and
 * close on every preference. Tests override only what they need.
 */
export function baseStudent(overrides: Partial<StudentMatchInput> = {}): StudentMatchInput {
  return {
    profileVersion: 1,
    budget: { maxMonthlyTotal: 8000, mandatory: false },
    dates: { moveIn: '2027-02-01', desiredMonths: 9 },
    lifestyle: { sleepSchedule: 3, noiseLevel: 2, guestFrequency: 2, tidiness: 4 },
    social: { interactionLevel: 4, sharedMeals: 4 },
    assistance: {
      maxWeeklyHours: 4,
      categories: ['GROCERY_SHOPPING', 'TECH_HELP', 'SHARED_MEALS'],
    },
    ruleAcceptance: { QUIET_AFTER_22: true, SHARED_CLEANING_ROTA: true },
    dealBreakers: { smoking: 'NEVER', pets: 'OK' },
    preferredCommuteMinutes: 40,
    distanceKm: 6,
    ...overrides,
  };
}

export function baseListing(overrides: Partial<ListingMatchInput> = {}): ListingMatchInput {
  return {
    listingVersion: 1,
    status: 'PUBLISHED',
    totalMonthlyCost: 7500,
    availability: { from: '2027-01-15', to: null, minMonths: 3, maxMonths: null },
    householdLifestyle: { sleepSchedule: 3, noiseLevel: 2, guestFrequency: 2, tidiness: 4 },
    householdSocial: { interactionLevel: 4, sharedMeals: 4 },
    requestedAssistance: {
      level: 'HOURS_3_4',
      weeklyHours: 3,
      categories: ['GROCERY_SHOPPING', 'TECH_HELP'],
    },
    softRules: ['QUIET_AFTER_22', 'SHARED_CLEANING_ROTA'],
    smokingInHousehold: 'NONE',
    petsInHousehold: false,
    householdConstraints: [],
    ...overrides,
  };
}

/** The worked example from docs/MATCHING_ENGINE_SPEC_v0.md §8.1. */
export function workedExample(): { student: StudentMatchInput; listing: ListingMatchInput } {
  return {
    student: baseStudent({
      budget: { maxMonthlyTotal: 8000, mandatory: false },
      dates: { moveIn: '2027-02-01', desiredMonths: 10 },
      lifestyle: { sleepSchedule: 4, noiseLevel: 3, guestFrequency: 2, tidiness: 4 },
      social: { interactionLevel: 3, sharedMeals: 4 },
      assistance: { maxWeeklyHours: 4, categories: ['GROCERY_SHOPPING', 'TECH_HELP'] },
      ruleAcceptance: {
        QUIET_AFTER_22: true,
        SHARED_CLEANING_ROTA: true,
        KITCHEN_HOURS: true,
        NO_SHOES_INDOORS: true,
        GUESTS_WEEKENDS_ONLY: false,
      },
      preferredCommuteMinutes: 30,
      distanceKm: 12,
    }),
    listing: baseListing({
      totalMonthlyCost: 7500,
      // Available 1 Feb – 31 Oct 2027: 9 of the 10 desired months.
      availability: { from: '2027-02-01', to: '2027-10-31', minMonths: 3, maxMonths: null },
      householdLifestyle: { sleepSchedule: 3, noiseLevel: 3, guestFrequency: 1, tidiness: 5 },
      householdSocial: { interactionLevel: 4, sharedMeals: 4 },
      requestedAssistance: { level: 'HOURS_3_4', weeklyHours: 3, categories: ['GROCERY_SHOPPING'] },
      softRules: [
        'QUIET_AFTER_22',
        'SHARED_CLEANING_ROTA',
        'KITCHEN_HOURS',
        'NO_SHOES_INDOORS',
        'GUESTS_WEEKENDS_ONLY',
      ],
    }),
  };
}
