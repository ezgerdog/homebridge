import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/index.js';
import { workedExample } from './fixtures.js';

/**
 * Recomputes docs/MATCHING_ENGINE_SPEC_v0.md §8 by hand, independently of the engine,
 * and checks the engine agrees.
 */
describe('spec §8 worked examples', () => {
  // Hand computation
  const lifestyle = (0.75 + 1 + 0.75 + 0.75) / 4; // 0.8125
  const social = (0.75 + 1) / 2; // 0.875
  const assistance = 1; // offered 4 ≥ requested 3 + 1
  const houseRules = 4 / 5;
  const budget = 1; // 7 500 ≤ 8 000
  const commute = 1 - (35 - 30) / 30; // t = 5 + 2.5 × 12 = 35
  // 1 Feb – 1 Nov 2027 (273 days) of 1 Feb – 1 Dec 2027 (303 days)
  const duration = 273 / 303;

  const full =
    (25 * lifestyle +
      15 * social +
      20 * assistance +
      15 * houseRules +
      10 * budget +
      10 * commute +
      5 * duration) /
    100;
  const withoutCommute =
    (25 * lifestyle +
      15 * social +
      20 * assistance +
      15 * houseRules +
      10 * budget +
      5 * duration) /
    90;

  it('§8.1 full profile', () => {
    const { student, listing } = workedExample();
    const r = evaluate(student, listing);
    expect(r.score).toBe(Math.round(full * 1e4) / 1e4);
    expect(r.score).toBe(0.8828);
    expect(r.confidence).toBe(1);
    expect(r.band).toBe('STRONG');
    expect(r.dimensions.map((d) => d.value)).toEqual([0.8125, 0.875, 1, 0.8, 1, 0.8333, 0.901]);
  });

  it('§8.2 missing commute data lowers confidence, not the score', () => {
    const { student, listing } = workedExample();
    const r = evaluate({ ...student, distanceKm: null }, listing);
    expect(r.score).toBe(Math.round(withoutCommute * 1e4) / 1e4);
    expect(r.score).toBe(0.8882);
    expect(r.confidence).toBe(0.9);
    expect(r.band).toBe('STRONG');
    expect(r.missing).toEqual(['UNIVERSITY_LOCATION']);
  });

  it('explains the example in a stable, weighted order', () => {
    const { student, listing } = workedExample();
    const r = evaluate(student, listing);
    expect(r.reasons.map((x) => x.code)).toEqual([
      'LIFESTYLE_SIMILAR',
      'ASSISTANCE_COMFORTABLE',
      'SOCIAL_EXPECTATIONS_ALIGNED',
      'HOUSE_RULES_ACCEPTED',
      'BUDGET_WITHIN',
      'COMMUTE_WITHIN_PREFERENCE',
    ]);
    expect(r.differences.map((x) => x.code)).toEqual([
      'HOUSE_RULES_NOT_ACCEPTED',
      'COMMUTE_LONGER',
      'DURATION_PARTIAL',
    ]);
  });
});
