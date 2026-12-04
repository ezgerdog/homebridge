import { describe, expect, it } from 'vitest';
import { addMonths, toDayNumber } from '../src/dates.js';
import { likertSimilarity } from '../src/dimensions.js';
import {
  assertValidConfig,
  bandFor,
  evaluate,
  MODEL_V0,
  rankByBestMatch,
  type MatchResult,
  type RankableListing,
} from '../src/index.js';
import { baseListing, baseStudent } from './fixtures.js';

describe('dates', () => {
  it('parses ISO dates without using local time', () => {
    expect(toDayNumber('1970-01-02')).toBe(1);
  });

  it('rejects malformed and impossible dates', () => {
    expect(() => toDayNumber('2027-2-01')).toThrow(RangeError);
    expect(() => toDayNumber('2027-02-30')).toThrow(RangeError);
  });

  it('adds months with end-of-month clamping', () => {
    const jan31 = toDayNumber('2027-01-31');
    expect(addMonths(jan31, 1)).toBe(toDayNumber('2027-02-28'));
    expect(addMonths(toDayNumber('2028-01-31'), 1)).toBe(toDayNumber('2028-02-29'));
    expect(addMonths(toDayNumber('2027-11-15'), 3)).toBe(toDayNumber('2028-02-15'));
  });
});

describe('likert similarity', () => {
  it('maps the full range to 0..1', () => {
    expect(likertSimilarity(1, 5, 5)).toBe(0);
    expect(likertSimilarity(3, 3, 5)).toBe(1);
    expect(likertSimilarity(2, 3, 5)).toBe(0.75);
  });
});

describe('bands', () => {
  it.each([
    [0.8, 1, 'STRONG'],
    [0.7999, 1, 'GOOD'],
    [0.65, 1, 'GOOD'],
    [0.5, 1, 'MODERATE'],
    [0.4999, 1, 'LIMITED'],
    [0.95, 0.59, 'INSUFFICIENT_INFORMATION'],
  ] as const)('score %s with confidence %s → %s', (score, confidence, band) => {
    expect(bandFor(score, confidence, MODEL_V0)).toBe(band);
  });
});

describe('ranking (spec §6, scenario T11)', () => {
  const result = (
    band: MatchResult['band'],
    score: number | null,
    confidence = 1,
    eligible = true,
  ): MatchResult => ({
    modelVersion: 'x',
    eligible,
    ineligibleReasons: eligible ? [] : [{ code: 'SMOKING_CONFLICT' }],
    score,
    confidence,
    band,
    dimensions: [],
    reasons: [],
    differences: [],
    missing: [],
  });
  const item = (
    id: string,
    r: MatchResult,
    publishedAt = '2026-12-01T00:00:00Z',
  ): RankableListing => ({
    listingId: id,
    publishedAt,
    result: r,
  });

  it('orders by band, score, confidence, recency, then id, and drops ineligible', () => {
    const ranked = rankByBestMatch([
      item('e', result('GOOD', 0.79)),
      item('d', result('STRONG', 0.8, 0.9)),
      item('c', result('STRONG', 0.8, 1), '2026-11-01T00:00:00Z'),
      item('b', result('STRONG', 0.8, 1), '2026-12-01T00:00:00Z'),
      item('a', result('STRONG', 0.8, 1), '2026-12-01T00:00:00Z'),
      item('x', result(null, null, 0, false)),
      item('f', result('INSUFFICIENT_INFORMATION', 0.99, 0.4)),
    ]);
    expect(ranked.map((r) => r.listingId)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('does not mutate its input', () => {
    const input = [item('b', result('GOOD', 0.7)), item('a', result('STRONG', 0.9))];
    rankByBestMatch(input);
    expect(input.map((i) => i.listingId)).toEqual(['b', 'a']);
  });
});

describe('input validation', () => {
  it('rejects assistance above the 6-hour cap', () => {
    expect(() =>
      evaluate(baseStudent({ assistance: { maxWeeklyHours: 7, categories: [] } }), baseListing()),
    ).toThrow(/0\.\.6/);
  });

  it('rejects requested hours that do not match the chosen level', () => {
    expect(() =>
      evaluate(
        baseStudent(),
        baseListing({
          requestedAssistance: { level: 'HOURS_1_2', weeklyHours: 4, categories: [] },
        }),
      ),
    ).toThrow(/does not match level/);
  });

  it('rejects categories outside the allowed catalog (e.g. excluded care tasks)', () => {
    expect(() =>
      evaluate(
        baseStudent(),
        baseListing({
          requestedAssistance: {
            level: 'HOURS_1_2',
            weeklyHours: 2,
            categories: ['MEDICATION' as never],
          },
        }),
      ),
    ).toThrow(/unknown or excluded category/);
  });

  it('rejects an out-of-range Likert answer', () => {
    expect(() =>
      evaluate(baseStudent({ lifestyle: { tidiness: 6 as never } }), baseListing()),
    ).toThrow(RangeError);
  });

  it('rejects a mandatory budget without an amount', () => {
    expect(() =>
      evaluate(baseStudent({ budget: { maxMonthlyTotal: null, mandatory: true } }), baseListing()),
    ).toThrow(RangeError);
  });

  it('rejects invalid model configs', () => {
    expect(() =>
      assertValidConfig({ ...MODEL_V0, weights: { ...MODEL_V0.weights, budget: 0 } }),
    ).toThrow(RangeError);
    expect(() =>
      assertValidConfig({ ...MODEL_V0, bands: { ...MODEL_V0.bands, good: 0.9 } }),
    ).toThrow(RangeError);
  });
});

describe('fairness by construction', () => {
  it('the engine input contains no protected-attribute fields', () => {
    const forbidden = /age|gender|sex|nationality|religion|ethnic|health|disab|birth/i;
    for (const key of [...Object.keys(baseStudent()), ...Object.keys(baseListing())]) {
      expect(key).not.toMatch(forbidden);
    }
  });
});
