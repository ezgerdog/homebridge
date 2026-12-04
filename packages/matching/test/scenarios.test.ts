import { describe, expect, it } from 'vitest';
import { evaluate, MODEL_V0, type MatchResult } from '../src/index.js';
import { baseListing, baseStudent, workedExample } from './fixtures.js';

const codes = (r: MatchResult) => r.ineligibleReasons.map((x) => x.code);
const reasonCodes = (r: MatchResult) => r.reasons.map((x) => x.code);
const diffCodes = (r: MatchResult) => r.differences.map((x) => x.code);
const dim = (r: MatchResult, key: string) => r.dimensions.find((d) => d.key === key);

describe('spec §9.1 scenarios', () => {
  it('T1: fully compatible profiles are a strong match with reasons and nothing missing', () => {
    const r = evaluate(baseStudent(), baseListing());
    expect(r.eligible).toBe(true);
    expect(r.band).toBe('STRONG');
    expect(r.confidence).toBe(1);
    expect(r.reasons.length).toBeGreaterThanOrEqual(3);
    expect(r.missing).toEqual([]);
    expect(r.modelVersion).toBe(MODEL_V0.version);
  });

  it('T2: a smoking conflict makes the pair ineligible and unscored', () => {
    const r = evaluate(baseStudent(), baseListing({ smokingInHousehold: 'INSIDE' }));
    expect(r.eligible).toBe(false);
    expect(codes(r)).toEqual(['SMOKING_CONFLICT']);
    expect(r.score).toBeNull();
    expect(r.band).toBeNull();
    expect(r.reasons).toEqual([]);
    expect(r.dimensions.every((d) => d.value === null)).toBe(true);
  });

  it('T2b: OUTSIDE_OK accepts outdoor smoking but not indoor smoking', () => {
    const s = baseStudent({ dealBreakers: { smoking: 'OUTSIDE_OK', pets: 'OK' } });
    expect(evaluate(s, baseListing({ smokingInHousehold: 'OUTSIDE' })).eligible).toBe(true);
    expect(codes(evaluate(s, baseListing({ smokingInHousehold: 'INSIDE' })))).toEqual([
      'SMOKING_CONFLICT',
    ]);
  });

  it('T3: every failing hard constraint is reported, not only the first', () => {
    const r = evaluate(
      baseStudent({
        budget: { maxMonthlyTotal: 5000, mandatory: true },
        dealBreakers: { smoking: 'NEVER', pets: 'NONE' },
      }),
      baseListing({ status: 'PAUSED', smokingInHousehold: 'INSIDE', petsInHousehold: true }),
    );
    expect(codes(r)).toEqual([
      'LISTING_NOT_AVAILABLE',
      'SMOKING_CONFLICT',
      'PETS_CONFLICT',
      'OVER_MANDATORY_BUDGET',
    ]);
  });

  it('T4: missing lifestyle and social lowers confidence to exactly 0.60, which still gets a band', () => {
    const r = evaluate(baseStudent({ lifestyle: {}, social: {} }), baseListing());
    expect(r.confidence).toBe(0.6);
    expect(r.band).not.toBe('INSUFFICIENT_INFORMATION');
    expect(r.missing).toEqual(['LIFESTYLE_PREFERENCES', 'SOCIAL_PREFERENCES']);
  });

  it('T4b: one more missing dimension drops below the threshold', () => {
    const r = evaluate(baseStudent({ lifestyle: {}, social: {}, distanceKm: null }), baseListing());
    expect(r.confidence).toBe(0.5);
    expect(r.band).toBe('INSUFFICIENT_INFORMATION');
    expect(r.score).not.toBeNull();
  });

  it('T5: a brand-new student with only a budget gets INSUFFICIENT_INFORMATION', () => {
    const r = evaluate(
      baseStudent({
        dates: null,
        lifestyle: {},
        social: {},
        assistance: null,
        ruleAcceptance: {},
        preferredCommuteMinutes: null,
        distanceKm: null,
      }),
      baseListing(),
    );
    expect(r.eligible).toBe(true);
    expect(r.band).toBe('INSUFFICIENT_INFORMATION');
    expect(r.confidence).toBe(0.25); // houseRules 15 + budget 10
    expect(r.missing).toEqual([
      'DATES',
      'ASSISTANCE_OFFER',
      'LIFESTYLE_PREFERENCES',
      'SOCIAL_PREFERENCES',
      'HOUSE_RULE_ANSWERS',
      'UNIVERSITY_LOCATION',
      'COMMUTE_PREFERENCE',
    ]);
  });

  it('T6: opposite preferences give zero lifestyle/social fit and item-level differences', () => {
    const r = evaluate(
      baseStudent({
        lifestyle: { sleepSchedule: 1, noiseLevel: 1, guestFrequency: 1, tidiness: 1 },
        social: { interactionLevel: 1, sharedMeals: 1 },
      }),
      baseListing({
        householdLifestyle: { sleepSchedule: 5, noiseLevel: 5, guestFrequency: 5, tidiness: 5 },
        householdSocial: { interactionLevel: 5, sharedMeals: 5 },
      }),
    );
    expect(dim(r, 'lifestyle')?.value).toBe(0);
    expect(dim(r, 'social')?.value).toBe(0);
    expect(r.score).toBe(0.6); // (20 + 15 + 10 + 10 + 5) / 100
    expect(r.band).toBe('MODERATE');
    expect(r.differences.filter((d) => d.code === 'LIFESTYLE_ITEM_DIFFERS')).toHaveLength(4);
    expect(r.differences.filter((d) => d.code === 'SOCIAL_ITEM_DIFFERS')).toHaveLength(2);
    // Differences are ordered by weighted loss: lifestyle (25) before social (15).
    expect(r.differences[0]?.dimension).toBe('lifestyle');
  });

  it('T7: non-overlapping availability is ineligible', () => {
    const r = evaluate(
      baseStudent(),
      baseListing({
        availability: { from: '2026-06-01', to: '2026-12-31', minMonths: 1, maxMonths: null },
      }),
    );
    expect(codes(r)).toEqual(['DATES_DO_NOT_OVERLAP']);
  });

  it('T7b: an overlap shorter than the listing minimum is ineligible', () => {
    const r = evaluate(
      baseStudent({ dates: { moveIn: '2027-02-01', desiredMonths: 2 } }),
      baseListing({
        availability: { from: '2027-01-01', to: null, minMonths: 3, maxMonths: null },
      }),
    );
    expect(codes(r)).toEqual(['DATES_DO_NOT_OVERLAP']);
    expect(r.ineligibleReasons[0]?.params).toEqual({ minMonths: 3 });
  });

  it('T8: requested hours above the offer, and unoffered categories, are ineligible', () => {
    const r = evaluate(
      baseStudent({ assistance: { maxWeeklyHours: 2, categories: ['TECH_HELP'] } }),
      baseListing(),
    );
    expect(codes(r)).toEqual(['ASSISTANCE_HOURS_EXCEEDED', 'ASSISTANCE_CATEGORY_NOT_OFFERED']);
    expect(r.ineligibleReasons[1]?.params).toEqual({ categories: 'GROCERY_SHOPPING' });
  });

  it('T9: 10% over a non-mandatory budget stays eligible with budget value 1/3', () => {
    const r = evaluate(
      baseStudent({ budget: { maxMonthlyTotal: 8000, mandatory: false } }),
      baseListing({ totalMonthlyCost: 8800 }),
    );
    expect(r.eligible).toBe(true);
    expect(dim(r, 'budget')?.value).toBe(0.3333);
    expect(r.differences).toContainEqual({
      code: 'BUDGET_ABOVE',
      dimension: 'budget',
      params: { difference: 800 },
    });
  });

  it('T10: over a mandatory budget is ineligible', () => {
    const r = evaluate(
      baseStudent({ budget: { maxMonthlyTotal: 8000, mandatory: true } }),
      baseListing({ totalMonthlyCost: 8001 }),
    );
    expect(codes(r)).toEqual(['OVER_MANDATORY_BUDGET']);
  });

  it('T12: a new model version is reflected in the result, and the old config reproduces the old result', () => {
    const { student, listing } = workedExample();
    const v1 = {
      ...MODEL_V0,
      version: 'test-v1',
      weights: { ...MODEL_V0.weights, lifestyle: 40 },
    };
    const before = evaluate(student, listing, MODEL_V0);
    const after = evaluate(student, listing, v1);
    expect(after.modelVersion).toBe('test-v1');
    expect(after.score).not.toBe(before.score);
    expect(evaluate(student, listing, MODEL_V0)).toEqual(before);
  });

  it('T13: companionship only (0 h) is a full assistance fit', () => {
    const r = evaluate(
      baseStudent({ assistance: { maxWeeklyHours: 0, categories: [] } }),
      baseListing({
        requestedAssistance: { level: 'COMPANIONSHIP_ONLY', weeklyHours: 0, categories: [] },
      }),
    );
    expect(dim(r, 'assistance')?.value).toBe(1);
    expect(reasonCodes(r)).toContain('COMPANIONSHIP_ONLY');
  });

  it('T14: a paused listing is not available', () => {
    expect(codes(evaluate(baseStudent(), baseListing({ status: 'PAUSED' })))).toEqual([
      'LISTING_NOT_AVAILABLE',
    ]);
  });
});

describe('house rules and mandatory constraints', () => {
  it('a declined mandatory rule is ineligible', () => {
    const r = evaluate(
      baseStudent({ ruleAcceptance: { QUIET_AFTER_22: true, NO_OVERNIGHT_GUESTS: false } }),
      baseListing({
        householdConstraints: [{ kind: 'MANDATORY_RULE', rule: 'NO_OVERNIGHT_GUESTS' }],
      }),
    );
    expect(codes(r)).toEqual(['MANDATORY_RULE_NOT_ACCEPTED']);
  });

  it('an unanswered mandatory rule is missing information, not ineligibility', () => {
    const r = evaluate(
      baseStudent(),
      baseListing({
        householdConstraints: [{ kind: 'MANDATORY_RULE', rule: 'NO_OVERNIGHT_GUESTS' }],
      }),
    );
    expect(r.eligible).toBe(true);
    expect(r.missing).toContain('HOUSE_RULE_ANSWERS');
  });

  it('a listing without soft rules is a full house-rules fit', () => {
    const r = evaluate(baseStudent({ ruleAcceptance: {} }), baseListing({ softRules: [] }));
    expect(dim(r, 'houseRules')?.value).toBe(1);
    expect(r.missing).not.toContain('HOUSE_RULE_ANSWERS');
  });

  it('a declined soft rule lowers the value and is named as a difference', () => {
    const r = evaluate(
      baseStudent({ ruleAcceptance: { QUIET_AFTER_22: true, SHARED_CLEANING_ROTA: false } }),
      baseListing(),
    );
    expect(dim(r, 'houseRules')?.value).toBe(0.5);
    expect(r.differences).toContainEqual({
      code: 'HOUSE_RULES_NOT_ACCEPTED',
      dimension: 'houseRules',
      params: { rules: 'SHARED_CLEANING_ROTA' },
    });
  });
});

describe('assistance and commute values', () => {
  it('offering exactly the requested hours is "at capacity" (0.8)', () => {
    const r = evaluate(
      baseStudent({
        assistance: { maxWeeklyHours: 3, categories: ['GROCERY_SHOPPING', 'TECH_HELP'] },
      }),
      baseListing(),
    );
    expect(dim(r, 'assistance')?.value).toBe(0.8);
    expect(reasonCodes(r)).toContain('ASSISTANCE_AT_CAPACITY');
  });

  it('commute value falls linearly to 0 at twice the preferred time', () => {
    // t = 5 + 2.5 × 22 = 60 = 2 × 30
    const r = evaluate(baseStudent({ preferredCommuteMinutes: 30, distanceKm: 22 }), baseListing());
    expect(dim(r, 'commute')?.value).toBe(0);
    expect(diffCodes(r)).toContain('COMMUTE_LONGER');
  });

  it('a listing whose maxMonths is shorter than the desired stay gives a partial duration', () => {
    const r = evaluate(
      baseStudent({ dates: { moveIn: '2027-02-01', desiredMonths: 12 } }),
      baseListing({ availability: { from: '2027-01-01', to: null, minMonths: 3, maxMonths: 6 } }),
    );
    expect(r.eligible).toBe(true);
    expect(dim(r, 'duration')?.value).toBe(0.4959); // 181 of 365 days
    expect(r.differences).toContainEqual({
      code: 'DURATION_PARTIAL',
      dimension: 'duration',
      params: { monthsCovered: 5.9 },
    });
  });
});
