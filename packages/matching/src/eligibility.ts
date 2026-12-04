import { addMonths, intersect, toDayNumber, type Window } from './dates.js';
import type { IneligibleReason, ListingMatchInput, StudentMatchInput } from './types.js';

export interface Overlap {
  /** Days the student's desired stay and the listing's availability share. 0 when they don't overlap. */
  overlapDays: number;
  /** Length of the student's desired stay in days. */
  desiredDays: number;
  /** Whether the overlap covers at least max(listing.minMonths, 1) calendar months. */
  meetsMinimum: boolean;
}

/**
 * Computes the shared period between the student's desired stay
 * [moveIn, moveIn + desiredMonths) and the listing's availability
 * [from, to] (inclusive `to`; open-ended when null), capped at listing.maxMonths.
 * Returns null when the student has not provided dates.
 */
export function computeOverlap(
  student: StudentMatchInput,
  listing: ListingMatchInput,
): Overlap | null {
  if (!student.dates) return null;
  const moveIn = toDayNumber(student.dates.moveIn);
  const studentWindow: Window = {
    start: moveIn,
    end: addMonths(moveIn, student.dates.desiredMonths),
  };
  const listingWindow: Window = {
    start: toDayNumber(listing.availability.from),
    end: listing.availability.to === null ? Infinity : toDayNumber(listing.availability.to) + 1,
  };
  const desiredDays = studentWindow.end - studentWindow.start;
  const shared = intersect(studentWindow, listingWindow);
  if (!shared) return { overlapDays: 0, desiredDays, meetsMinimum: false };

  const { maxMonths, minMonths } = listing.availability;
  const end =
    maxMonths === null ? shared.end : Math.min(shared.end, addMonths(shared.start, maxMonths));
  const requiredEnd = addMonths(shared.start, Math.max(minMonths, 1));
  return { overlapDays: end - shared.start, desiredDays, meetsMinimum: end >= requiredEnd };
}

/**
 * Stage 1: hard constraints. Collects every failing condition (no short-circuit)
 * so the UI can explain all blockers at once. Conditions whose student input is
 * missing are skipped here and reported as missing information by Stage 2.
 */
export function checkEligibility(
  student: StudentMatchInput,
  listing: ListingMatchInput,
  overlap: Overlap | null,
): IneligibleReason[] {
  const reasons: IneligibleReason[] = [];

  // E1
  if (listing.status !== 'PUBLISHED') reasons.push({ code: 'LISTING_NOT_AVAILABLE' });

  // E2
  if (overlap && !overlap.meetsMinimum) {
    reasons.push({
      code: 'DATES_DO_NOT_OVERLAP',
      params: { minMonths: Math.max(listing.availability.minMonths, 1) },
    });
  }

  // E3, E4
  if (student.assistance) {
    const requested = listing.requestedAssistance;
    if (student.assistance.maxWeeklyHours < requested.weeklyHours) {
      reasons.push({
        code: 'ASSISTANCE_HOURS_EXCEEDED',
        params: { requested: requested.weeklyHours, offered: student.assistance.maxWeeklyHours },
      });
    }
    const offered = new Set(student.assistance.categories);
    const notOffered = requested.categories.filter((c) => !offered.has(c));
    if (notOffered.length > 0) {
      reasons.push({
        code: 'ASSISTANCE_CATEGORY_NOT_OFFERED',
        params: { categories: notOffered.join(',') },
      });
    }
  }

  // E5
  const smoking = student.dealBreakers.smoking;
  if (
    (smoking === 'NEVER' && listing.smokingInHousehold !== 'NONE') ||
    (smoking === 'OUTSIDE_OK' && listing.smokingInHousehold === 'INSIDE')
  ) {
    reasons.push({ code: 'SMOKING_CONFLICT' });
  }

  // E6
  if (student.dealBreakers.pets === 'NONE' && listing.petsInHousehold) {
    reasons.push({ code: 'PETS_CONFLICT' });
  }

  // E7
  const { maxMonthlyTotal, mandatory } = student.budget;
  if (mandatory && maxMonthlyTotal !== null && listing.totalMonthlyCost > maxMonthlyTotal) {
    reasons.push({
      code: 'OVER_MANDATORY_BUDGET',
      params: { difference: listing.totalMonthlyCost - maxMonthlyTotal },
    });
  }

  // E8: a mandatory rule fails only when explicitly declined; unanswered is "missing".
  const declined = listing.householdConstraints
    .filter((c) => c.kind === 'MANDATORY_RULE' && student.ruleAcceptance[c.rule] === false)
    .map((c) => c.rule);
  if (declined.length > 0) {
    reasons.push({ code: 'MANDATORY_RULE_NOT_ACCEPTED', params: { rules: declined.join(',') } });
  }

  return reasons;
}
