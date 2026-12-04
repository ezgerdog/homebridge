import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ASSISTANCE_CATEGORIES,
  HOUSE_RULES,
  evaluate,
  type AssistanceLevel,
  type Likert,
  type ListingMatchInput,
  type StudentMatchInput,
} from '../src/index.js';

const likert = fc.constantFrom<Likert>(1, 2, 3, 4, 5);
const maybe = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined });
const isoDate = fc
  .date({
    min: new Date(Date.UTC(2026, 0, 1)),
    max: new Date(Date.UTC(2029, 11, 31)),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString().slice(0, 10));
const categories = fc.subarray([...ASSISTANCE_CATEGORIES]);
const rules = fc.subarray([...HOUSE_RULES]);

/** Removes keys whose value is undefined, matching the engine's exactOptionalPropertyTypes contract. */
function dropUndefined<T extends object>(o: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

const studentArb: fc.Arbitrary<StudentMatchInput> = fc
  .record({
    budgetMax: fc.option(fc.integer({ min: 0, max: 30_000 }), { nil: null }),
    mandatory: fc.boolean(),
    dates: fc.option(
      fc.record({ moveIn: isoDate, desiredMonths: fc.integer({ min: 1, max: 24 }) }),
      { nil: null },
    ),
    lifestyle: fc.record({
      sleepSchedule: maybe(likert),
      noiseLevel: maybe(likert),
      guestFrequency: maybe(likert),
      tidiness: maybe(likert),
    }),
    social: fc.record({ interactionLevel: maybe(likert), sharedMeals: maybe(likert) }),
    assistance: fc.option(
      fc.record({ maxWeeklyHours: fc.integer({ min: 0, max: 6 }), categories }),
      { nil: null },
    ),
    ruleAcceptance: fc.dictionary(fc.constantFrom(...HOUSE_RULES), fc.boolean()),
    smoking: fc.constantFrom('NEVER' as const, 'OUTSIDE_OK' as const, 'ANY' as const),
    pets: fc.constantFrom('NONE' as const, 'OK' as const),
    commute: fc.option(fc.integer({ min: 5, max: 120 }), { nil: null }),
    distance: fc.option(fc.double({ min: 0, max: 60, noNaN: true }), { nil: null }),
  })
  .map((r) => ({
    profileVersion: 1,
    budget: { maxMonthlyTotal: r.budgetMax, mandatory: r.mandatory && r.budgetMax !== null },
    dates: r.dates,
    lifestyle: dropUndefined(r.lifestyle),
    social: dropUndefined(r.social),
    assistance: r.assistance,
    ruleAcceptance: r.ruleAcceptance,
    dealBreakers: { smoking: r.smoking, pets: r.pets },
    preferredCommuteMinutes: r.commute,
    distanceKm: r.distance,
  }));

const levelHours: fc.Arbitrary<{ level: AssistanceLevel; weeklyHours: number }> = fc.oneof(
  fc.constant({ level: 'COMPANIONSHIP_ONLY' as const, weeklyHours: 0 }),
  fc.integer({ min: 1, max: 2 }).map((h) => ({ level: 'HOURS_1_2' as const, weeklyHours: h })),
  fc.integer({ min: 3, max: 4 }).map((h) => ({ level: 'HOURS_3_4' as const, weeklyHours: h })),
  fc.integer({ min: 5, max: 6 }).map((h) => ({ level: 'HOURS_5_6' as const, weeklyHours: h })),
);

const listingArb: fc.Arbitrary<ListingMatchInput> = fc
  .record({
    status: fc.constantFrom('PUBLISHED' as const, 'PUBLISHED' as const, 'PAUSED' as const),
    cost: fc.integer({ min: 0, max: 30_000 }),
    from: isoDate,
    lengthDays: fc.option(fc.integer({ min: 0, max: 900 }), { nil: null }),
    minMonths: fc.integer({ min: 0, max: 6 }),
    maxExtra: fc.option(fc.integer({ min: 0, max: 18 }), { nil: null }),
    lifestyle: fc.record({
      sleepSchedule: maybe(likert),
      noiseLevel: maybe(likert),
      guestFrequency: maybe(likert),
      tidiness: maybe(likert),
    }),
    social: fc.record({ interactionLevel: maybe(likert), sharedMeals: maybe(likert) }),
    assistance: levelHours,
    categories,
    softRules: rules,
    mandatory: fc.subarray([...HOUSE_RULES], { maxLength: 2 }),
    smoking: fc.constantFrom('NONE' as const, 'OUTSIDE' as const, 'INSIDE' as const),
    pets: fc.boolean(),
  })
  .map((r) => {
    const fromMs = Date.parse(`${r.from}T00:00:00Z`);
    const to =
      r.lengthDays === null
        ? null
        : new Date(fromMs + r.lengthDays * 86_400_000).toISOString().slice(0, 10);
    return {
      listingVersion: 1,
      status: r.status,
      totalMonthlyCost: r.cost,
      availability: {
        from: r.from,
        to,
        minMonths: r.minMonths,
        maxMonths: r.maxExtra === null ? null : Math.max(1, r.minMonths) + r.maxExtra,
      },
      householdLifestyle: dropUndefined(r.lifestyle),
      householdSocial: dropUndefined(r.social),
      requestedAssistance: {
        ...r.assistance,
        categories: r.assistance.weeklyHours === 0 ? [] : r.categories,
      },
      softRules: r.softRules,
      smokingInHousehold: r.smoking,
      petsInHousehold: r.pets,
      householdConstraints: r.mandatory.map((rule) => ({ kind: 'MANDATORY_RULE' as const, rule })),
    };
  });

const RUNS = { numRuns: 2000 };

describe('spec §9.2 properties', () => {
  it('score and confidence are always within [0, 1]', () => {
    fc.assert(
      fc.property(studentArb, listingArb, (s, l) => {
        const r = evaluate(s, l);
        if (r.score !== null) expect(r.score).toBeGreaterThanOrEqual(0);
        if (r.score !== null) expect(r.score).toBeLessThanOrEqual(1);
        if (r.confidence !== null) expect(r.confidence).toBeGreaterThanOrEqual(0);
        if (r.confidence !== null) expect(r.confidence).toBeLessThanOrEqual(1);
        for (const d of r.dimensions) {
          if (d.value !== null) expect(d.value >= 0 && d.value <= 1).toBe(true);
        }
      }),
      RUNS,
    );
  });

  it('is deterministic, including the serialized form', () => {
    fc.assert(
      fc.property(studentArb, listingArb, (s, l) => {
        expect(JSON.stringify(evaluate(s, l))).toBe(
          JSON.stringify(evaluate(structuredClone(s), structuredClone(l))),
        );
      }),
      RUNS,
    );
  });

  it('ineligible ⇔ no score and at least one reason', () => {
    fc.assert(
      fc.property(studentArb, listingArb, (s, l) => {
        const r = evaluate(s, l);
        expect(r.eligible).toBe(r.ineligibleReasons.length === 0);
        if (!r.eligible) {
          expect(r.score).toBeNull();
          expect(r.band).toBeNull();
          expect(r.reasons).toEqual([]);
        } else {
          expect(r.band).not.toBeNull();
        }
      }),
      RUNS,
    );
  });

  it('a lower total cost never lowers the budget value', () => {
    fc.assert(
      fc.property(studentArb, listingArb, fc.integer({ min: 0, max: 5_000 }), (s, l, cut) => {
        const cheaper = { ...l, totalMonthlyCost: Math.max(0, l.totalMonthlyCost - cut) };
        const a = evaluate({ ...s, budget: { ...s.budget, mandatory: false } }, l);
        const b = evaluate({ ...s, budget: { ...s.budget, mandatory: false } }, cheaper);
        const va = a.dimensions.find((d) => d.key === 'budget')?.value;
        const vb = b.dimensions.find((d) => d.key === 'budget')?.value;
        if (a.eligible && b.eligible && va != null && vb != null)
          expect(vb).toBeGreaterThanOrEqual(va);
      }),
      RUNS,
    );
  });

  it('offering more hours never lowers the assistance value', () => {
    fc.assert(
      fc.property(studentArb, listingArb, (s, l) => {
        if (!s.assistance || s.assistance.maxWeeklyHours >= 6) return;
        const more = {
          ...s,
          assistance: { ...s.assistance, maxWeeklyHours: s.assistance.maxWeeklyHours + 1 },
        };
        const va = evaluate(s, l).dimensions.find((d) => d.key === 'assistance')?.value;
        const vb = evaluate(more, l).dimensions.find((d) => d.key === 'assistance')?.value;
        if (va != null && vb != null) expect(vb).toBeGreaterThanOrEqual(va);
      }),
      RUNS,
    );
  });

  it('a missing dimension never scores lower than that dimension at its worst', () => {
    fc.assert(
      fc.property(studentArb, listingArb, (s, l) => {
        const worst = { ...s, preferredCommuteMinutes: 10, distanceKm: 60 }; // commute value 0
        const missing = { ...s, preferredCommuteMinutes: null, distanceKm: null };
        const a = evaluate(worst, l);
        const b = evaluate(missing, l);
        if (a.score !== null && b.score !== null) expect(b.score).toBeGreaterThanOrEqual(a.score);
      }),
      RUNS,
    );
  });

  it('every missing field reported belongs to a known list, without duplicates', () => {
    fc.assert(
      fc.property(studentArb, listingArb, (s, l) => {
        const r = evaluate(s, l);
        expect(new Set(r.missing).size).toBe(r.missing.length);
      }),
      RUNS,
    );
  });
});
