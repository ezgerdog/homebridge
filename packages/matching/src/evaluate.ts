import { assertValidConfig, MODEL_V0, type ModelConfig } from './config.js';
import { DIMENSION_EVALUATORS, type DimensionEval } from './dimensions.js';
import { checkEligibility, computeOverlap } from './eligibility.js';
import {
  DIMENSIONS,
  type Band,
  type DimensionKey,
  type DimensionResult,
  type Explanation,
  type ListingMatchInput,
  type MatchResult,
  type MissingField,
  type StudentMatchInput,
} from './types.js';
import { assertValidListing, assertValidStudent } from './validate.js';

const MISSING_ORDER: readonly MissingField[] = [
  'DATES',
  'BUDGET',
  'ASSISTANCE_OFFER',
  'LIFESTYLE_PREFERENCES',
  'SOCIAL_PREFERENCES',
  'HOUSE_RULE_ANSWERS',
  'UNIVERSITY_LOCATION',
  'COMMUTE_PREFERENCE',
];

/** Rounds to 4 decimals so results are stable across platforms and JSON round-trips. */
export function round4(x: number): number {
  return Math.round(x * 1e4) / 1e4;
}

export function bandFor(score: number, confidence: number, config: ModelConfig): Band {
  const { minConfidence, strong, good, moderate } = config.bands;
  if (confidence < minConfidence) return 'INSUFFICIENT_INFORMATION';
  if (score >= strong) return 'STRONG';
  if (score >= good) return 'GOOD';
  if (score >= moderate) return 'MODERATE';
  return 'LIMITED';
}

const dimensionIndex = (d: DimensionKey) => DIMENSIONS.indexOf(d);

function sortExplanations(
  items: Explanation[],
  evals: Record<DimensionKey, DimensionEval>,
  config: ModelConfig,
  impact: (weight: number, value: number) => number,
): Explanation[] {
  // Array.prototype.sort is stable, so item order within a dimension is preserved.
  return [...items].sort((a, b) => {
    const ia = impact(config.weights[a.dimension], evals[a.dimension].value ?? 0);
    const ib = impact(config.weights[b.dimension], evals[b.dimension].value ?? 0);
    return ib - ia || dimensionIndex(a.dimension) - dimensionIndex(b.dimension);
  });
}

/**
 * Evaluates how well a student's stated preferences fit a listing.
 *
 * Pure and deterministic: the same inputs and config always produce a deep-equal result.
 * The result is a preference-based indicator, never a safety assessment or a prediction
 * of a successful stay (docs/MATCHING_ENGINE_SPEC_v0.md §1).
 */
export function evaluate(
  student: StudentMatchInput,
  listing: ListingMatchInput,
  config: ModelConfig = MODEL_V0,
): MatchResult {
  assertValidConfig(config);
  assertValidStudent(student);
  assertValidListing(listing);

  const overlap = computeOverlap(student, listing);
  const ineligibleReasons = checkEligibility(student, listing, overlap);
  const eligible = ineligibleReasons.length === 0;

  const ctx = { student, listing, overlap, config };
  const evals = Object.fromEntries(
    DIMENSIONS.map((d) => [d, DIMENSION_EVALUATORS[d](ctx)]),
  ) as Record<DimensionKey, DimensionEval>;

  const missingSet = new Set(DIMENSIONS.flatMap((d) => evals[d].missing));
  const missing = MISSING_ORDER.filter((m) => missingSet.has(m));

  if (!eligible) {
    return {
      modelVersion: config.version,
      eligible,
      ineligibleReasons,
      score: null,
      confidence: null,
      band: null,
      dimensions: DIMENSIONS.map((key) => ({
        key,
        weight: config.weights[key],
        available: evals[key].available,
        value: null,
      })),
      reasons: [],
      differences: [],
      missing,
    };
  }

  let totalWeight = 0;
  let availableWeight = 0;
  let weightedSum = 0;
  const dimensions: DimensionResult[] = DIMENSIONS.map((key) => {
    const w = config.weights[key];
    const e = evals[key];
    totalWeight += w;
    if (e.available && e.value !== null) {
      availableWeight += w;
      weightedSum += w * e.value;
    }
    return {
      key,
      weight: w,
      available: e.available,
      value: e.value === null ? null : round4(e.value),
    };
  });

  const confidence = round4(availableWeight / totalWeight);
  const score = availableWeight === 0 ? null : round4(weightedSum / availableWeight);
  const band: Band =
    score === null ? 'INSUFFICIENT_INFORMATION' : bandFor(score, confidence, config);

  const reasons = sortExplanations(
    DIMENSIONS.flatMap((d) => evals[d].reasons),
    evals,
    config,
    (w, v) => w * v,
  );
  const differences = sortExplanations(
    DIMENSIONS.flatMap((d) => evals[d].differences),
    evals,
    config,
    (w, v) => w * (1 - v),
  );

  return {
    modelVersion: config.version,
    eligible,
    ineligibleReasons,
    score,
    confidence,
    band,
    dimensions,
    reasons,
    differences,
    missing,
  };
}
