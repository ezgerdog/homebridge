import { toDayNumber } from './dates.js';
import {
  ASSISTANCE_CATEGORIES,
  type AssistanceLevel,
  type Likert,
  type ListingMatchInput,
  type StudentMatchInput,
} from './types.js';

/** Platform-wide weekly assistance cap (PRD §6). A product rule, not a legal threshold. */
export const MAX_WEEKLY_ASSISTANCE_HOURS = 6;

const LEVEL_HOURS: Record<AssistanceLevel, readonly [number, number]> = {
  COMPANIONSHIP_ONLY: [0, 0],
  HOURS_1_2: [1, 2],
  HOURS_3_4: [3, 4],
  HOURS_5_6: [5, 6],
};

const CATEGORY_SET = new Set<string>(ASSISTANCE_CATEGORIES);

function fail(message: string): never {
  throw new RangeError(message);
}

function checkLikertMap(name: string, map: Partial<Record<string, Likert>>): void {
  for (const [key, value] of Object.entries(map)) {
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value < 1 || value > 5) {
      fail(`${name}.${key} must be an integer 1..5, got ${String(value)}`);
    }
  }
}

function checkNonNegative(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) fail(`${name} must be a finite number >= 0`);
}

function checkCategories(name: string, categories: readonly string[]): void {
  for (const c of categories) {
    if (!CATEGORY_SET.has(c)) fail(`${name} contains an unknown or excluded category: ${c}`);
  }
}

/**
 * Validates engine inputs. The API validates requests with shared Zod schemas first;
 * this is a second line of defense so the engine never scores impossible data.
 */
export function assertValidStudent(s: StudentMatchInput): void {
  if (s.budget.maxMonthlyTotal !== null)
    checkNonNegative('budget.maxMonthlyTotal', s.budget.maxMonthlyTotal);
  if (s.budget.mandatory && s.budget.maxMonthlyTotal === null) {
    fail('budget.mandatory requires budget.maxMonthlyTotal');
  }
  if (s.dates) {
    toDayNumber(s.dates.moveIn);
    if (!Number.isInteger(s.dates.desiredMonths) || s.dates.desiredMonths < 1) {
      fail('dates.desiredMonths must be an integer >= 1');
    }
  }
  checkLikertMap('lifestyle', s.lifestyle);
  checkLikertMap('social', s.social);
  if (s.assistance) {
    const h = s.assistance.maxWeeklyHours;
    if (!Number.isInteger(h) || h < 0 || h > MAX_WEEKLY_ASSISTANCE_HOURS) {
      fail(`assistance.maxWeeklyHours must be an integer 0..${MAX_WEEKLY_ASSISTANCE_HOURS}`);
    }
    checkCategories('assistance.categories', s.assistance.categories);
  }
  if (s.preferredCommuteMinutes !== null) {
    if (!(s.preferredCommuteMinutes > 0)) fail('preferredCommuteMinutes must be > 0');
  }
  if (s.distanceKm !== null) checkNonNegative('distanceKm', s.distanceKm);
}

export function assertValidListing(l: ListingMatchInput): void {
  checkNonNegative('totalMonthlyCost', l.totalMonthlyCost);
  const from = toDayNumber(l.availability.from);
  if (l.availability.to !== null && toDayNumber(l.availability.to) < from) {
    fail('availability.to must not be before availability.from');
  }
  const { minMonths, maxMonths } = l.availability;
  if (!Number.isInteger(minMonths) || minMonths < 0)
    fail('availability.minMonths must be an integer >= 0');
  if (maxMonths !== null && (!Number.isInteger(maxMonths) || maxMonths < Math.max(1, minMonths))) {
    fail('availability.maxMonths must be an integer >= max(1, minMonths)');
  }
  checkLikertMap('householdLifestyle', l.householdLifestyle);
  checkLikertMap('householdSocial', l.householdSocial);
  const { level, weeklyHours, categories } = l.requestedAssistance;
  const [lo, hi] = LEVEL_HOURS[level];
  if (!Number.isInteger(weeklyHours) || weeklyHours < lo || weeklyHours > hi) {
    fail(
      `requestedAssistance.weeklyHours ${weeklyHours} does not match level ${level} (${lo}..${hi})`,
    );
  }
  checkCategories('requestedAssistance.categories', categories);
}
