import { DIMENSIONS, type DimensionKey } from './types.js';

export interface ModelConfig {
  version: string;
  /** Positive integers; the engine normalizes them, so they need not sum to 100. */
  weights: Record<DimensionKey, number>;
  bands: { minConfidence: number; strong: number; good: number; moderate: number };
  /** Share above the budget at which the budget value reaches 0 (0.15 = 15%). */
  budgetTolerance: number;
  /** Estimated minutes = baseMinutes + minutesPerKm × straight-line km. */
  commute: { baseMinutes: number; minutesPerKm: number };
  likertScale: number;
  minLifestyleItems: number;
  /** Values at or above this produce a positive reason. */
  reasonThreshold: number;
  /** Values below this produce a difference. */
  differenceThreshold: number;
  /** Per-item Likert similarity at or below this produces an item-level difference. */
  itemDifferenceThreshold: number;
}

/**
 * Compatibility Model v0. All values are unvalidated product assumptions;
 * see docs/MATCHING_ENGINE_SPEC_v0.md §4.4.
 */
export const MODEL_V0: Readonly<ModelConfig> = Object.freeze({
  version: '2026.12-v0',
  weights: Object.freeze({
    lifestyle: 25,
    social: 15,
    assistance: 20,
    houseRules: 15,
    budget: 10,
    commute: 10,
    duration: 5,
  }),
  bands: Object.freeze({ minConfidence: 0.6, strong: 0.8, good: 0.65, moderate: 0.5 }),
  budgetTolerance: 0.15,
  commute: Object.freeze({ baseMinutes: 5, minutesPerKm: 2.5 }),
  likertScale: 5,
  minLifestyleItems: 2,
  reasonThreshold: 0.8,
  differenceThreshold: 0.6,
  itemDifferenceThreshold: 0.5,
});

/** Throws a RangeError describing the first invalid setting. */
export function assertValidConfig(config: ModelConfig): void {
  if (!config.version) throw new RangeError('config.version is required');
  for (const key of DIMENSIONS) {
    const w = config.weights[key];
    if (!Number.isInteger(w) || w <= 0) {
      throw new RangeError(`config.weights.${key} must be a positive integer, got ${String(w)}`);
    }
  }
  const { minConfidence, strong, good, moderate } = config.bands;
  if (!(minConfidence > 0 && minConfidence <= 1)) {
    throw new RangeError('config.bands.minConfidence must be in (0, 1]');
  }
  if (!(strong <= 1 && good < strong && moderate < good && moderate > 0)) {
    throw new RangeError('config.bands must satisfy 0 < moderate < good < strong <= 1');
  }
  if (!(config.budgetTolerance > 0)) throw new RangeError('config.budgetTolerance must be > 0');
  if (!(config.commute.minutesPerKm > 0) || config.commute.baseMinutes < 0) {
    throw new RangeError('config.commute values are invalid');
  }
  if (!Number.isInteger(config.likertScale) || config.likertScale < 2) {
    throw new RangeError('config.likertScale must be an integer >= 2');
  }
  if (!Number.isInteger(config.minLifestyleItems) || config.minLifestyleItems < 1) {
    throw new RangeError('config.minLifestyleItems must be an integer >= 1');
  }
}
