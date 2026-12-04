import type { ModelConfig } from './config.js';
import { AVG_DAYS_PER_MONTH } from './dates.js';
import type { Overlap } from './eligibility.js';
import {
  LIFESTYLE_ITEMS,
  SOCIAL_ITEMS,
  type DimensionKey,
  type Explanation,
  type Likert,
  type ListingMatchInput,
  type MissingField,
  type ReasonCode,
  type StudentMatchInput,
} from './types.js';

export interface DimensionEval {
  available: boolean;
  /** Unrounded value in [0, 1]; null when unavailable. */
  value: number | null;
  reasons: Explanation[];
  differences: Explanation[];
  missing: MissingField[];
}

interface Ctx {
  student: StudentMatchInput;
  listing: ListingMatchInput;
  overlap: Overlap | null;
  config: ModelConfig;
}

const unavailable = (...missing: MissingField[]): DimensionEval => ({
  available: false,
  value: null,
  reasons: [],
  differences: [],
  missing,
});

/** Likert similarity: 1 − |a − b| / (scale − 1). */
export function likertSimilarity(a: Likert, b: Likert, scale: number): number {
  return 1 - Math.abs(a - b) / (scale - 1);
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function ordinalDimension<K extends string>(
  dimension: DimensionKey,
  items: readonly K[],
  mine: Partial<Record<K, Likert>>,
  theirs: Partial<Record<K, Likert>>,
  minItems: number,
  missingField: MissingField,
  codes: { similar: ReasonCode; itemDiffers: ReasonCode },
  config: ModelConfig,
): DimensionEval {
  const shared: { item: K; sim: number }[] = [];
  for (const item of items) {
    const a = mine[item];
    const b = theirs[item];
    if (a !== undefined && b !== undefined) {
      shared.push({ item, sim: likertSimilarity(a, b, config.likertScale) });
    }
  }
  if (shared.length < minItems) return unavailable(missingField);

  const value = shared.reduce((sum, s) => sum + s.sim, 0) / shared.length;
  const reasons: Explanation[] = [];
  const differences: Explanation[] = [];
  if (value >= config.reasonThreshold) {
    const close = shared.filter((s) => s.sim >= config.reasonThreshold).map((s) => s.item);
    reasons.push({ code: codes.similar, dimension, params: { items: close.join(',') } });
  }
  // Item-level differences are reported even when the dimension as a whole fits well,
  // because a single large gap (e.g. shared meals) is worth discussing at the first meeting.
  for (const s of shared) {
    if (s.sim <= config.itemDifferenceThreshold) {
      differences.push({ code: codes.itemDiffers, dimension, params: { item: s.item } });
    }
  }
  return { available: true, value, reasons, differences, missing: [] };
}

function lifestyle({ student, listing, config }: Ctx): DimensionEval {
  return ordinalDimension(
    'lifestyle',
    LIFESTYLE_ITEMS,
    student.lifestyle,
    listing.householdLifestyle,
    config.minLifestyleItems,
    'LIFESTYLE_PREFERENCES',
    { similar: 'LIFESTYLE_SIMILAR', itemDiffers: 'LIFESTYLE_ITEM_DIFFERS' },
    config,
  );
}

function social({ student, listing, config }: Ctx): DimensionEval {
  return ordinalDimension(
    'social',
    SOCIAL_ITEMS,
    student.social,
    listing.householdSocial,
    1,
    'SOCIAL_PREFERENCES',
    { similar: 'SOCIAL_EXPECTATIONS_ALIGNED', itemDiffers: 'SOCIAL_ITEM_DIFFERS' },
    config,
  );
}

function assistance({ student, listing }: Ctx): DimensionEval {
  if (!student.assistance) return unavailable('ASSISTANCE_OFFER');
  const requested = listing.requestedAssistance.weeklyHours;
  const offered = student.assistance.maxWeeklyHours;
  const base = { available: true, differences: [], missing: [] };
  if (requested === 0) {
    return {
      ...base,
      value: 1,
      reasons: [{ code: 'COMPANIONSHIP_ONLY', dimension: 'assistance' }],
    };
  }
  if (offered >= requested + 1) {
    return {
      ...base,
      value: 1,
      reasons: [
        { code: 'ASSISTANCE_COMFORTABLE', dimension: 'assistance', params: { requested, offered } },
      ],
    };
  }
  // offered === requested (offered < requested is ineligible and never scored)
  return {
    ...base,
    value: 0.8,
    reasons: [
      { code: 'ASSISTANCE_AT_CAPACITY', dimension: 'assistance', params: { requested, offered } },
    ],
  };
}

function houseRules({ student, listing, config }: Ctx): DimensionEval {
  const mandatoryRules = listing.householdConstraints.map((c) => c.rule);
  const unanswered = [...new Set([...listing.softRules, ...mandatoryRules])].some(
    (r) => student.ruleAcceptance[r] === undefined,
  );
  const missing: MissingField[] = unanswered ? ['HOUSE_RULE_ANSWERS'] : [];

  if (listing.softRules.length === 0) {
    return {
      available: true,
      value: 1,
      reasons: [{ code: 'HOUSE_RULES_ACCEPTED', dimension: 'houseRules' }],
      differences: [],
      missing,
    };
  }
  // Unanswered rules count as not accepted and are listed as missing information.
  const notAccepted = listing.softRules.filter((r) => student.ruleAcceptance[r] !== true);
  const value = (listing.softRules.length - notAccepted.length) / listing.softRules.length;
  const reasons: Explanation[] =
    value >= config.reasonThreshold
      ? [{ code: 'HOUSE_RULES_ACCEPTED', dimension: 'houseRules' }]
      : [];
  const declined = notAccepted.filter((r) => student.ruleAcceptance[r] === false);
  const differences: Explanation[] =
    value < config.differenceThreshold || declined.length > 0
      ? [
          {
            code: 'HOUSE_RULES_NOT_ACCEPTED',
            dimension: 'houseRules',
            params: { rules: (declined.length > 0 ? declined : notAccepted).join(',') },
          },
        ]
      : [];
  return { available: true, value, reasons, differences, missing };
}

function budget({ student, listing, config }: Ctx): DimensionEval {
  const b = student.budget.maxMonthlyTotal;
  if (b === null) return unavailable('BUDGET');
  const c = listing.totalMonthlyCost;
  if (c <= b) {
    return {
      available: true,
      value: 1,
      reasons: [{ code: 'BUDGET_WITHIN', dimension: 'budget', params: { headroom: b - c } }],
      differences: [],
      missing: [],
    };
  }
  const value = b === 0 ? 0 : clamp01(1 - (c - b) / (config.budgetTolerance * b));
  return {
    available: true,
    value,
    reasons: [],
    differences: [{ code: 'BUDGET_ABOVE', dimension: 'budget', params: { difference: c - b } }],
    missing: [],
  };
}

function commute({ student, config }: Ctx): DimensionEval {
  const missing: MissingField[] = [];
  if (student.distanceKm === null) missing.push('UNIVERSITY_LOCATION');
  if (student.preferredCommuteMinutes === null) missing.push('COMMUTE_PREFERENCE');
  if (student.distanceKm === null || student.preferredCommuteMinutes === null)
    return unavailable(...missing);

  const t = config.commute.baseMinutes + config.commute.minutesPerKm * student.distanceKm;
  const p = student.preferredCommuteMinutes;
  const value = t <= p ? 1 : clamp01(1 - (t - p) / p);
  const params = { estimatedMinutes: Math.round(t), preferredMinutes: p };
  return {
    available: true,
    value,
    reasons:
      value >= config.reasonThreshold
        ? [{ code: 'COMMUTE_WITHIN_PREFERENCE', dimension: 'commute', params }]
        : [],
    differences:
      value < config.differenceThreshold || t > p
        ? [{ code: 'COMMUTE_LONGER', dimension: 'commute', params }]
        : [],
    missing: [],
  };
}

function duration({ overlap }: Ctx): DimensionEval {
  if (!overlap) return unavailable('DATES');
  const value = clamp01(overlap.overlapDays / overlap.desiredDays);
  const monthsCovered = Math.round((overlap.overlapDays / AVG_DAYS_PER_MONTH) * 10) / 10;
  if (value >= 1) {
    return {
      available: true,
      value,
      reasons: [{ code: 'DURATION_FULLY_COVERED', dimension: 'duration' }],
      differences: [],
      missing: [],
    };
  }
  return {
    available: true,
    value,
    reasons: [],
    differences: [{ code: 'DURATION_PARTIAL', dimension: 'duration', params: { monthsCovered } }],
    missing: [],
  };
}

export const DIMENSION_EVALUATORS: Record<DimensionKey, (ctx: Ctx) => DimensionEval> = {
  lifestyle,
  social,
  assistance,
  houseRules,
  budget,
  commute,
  duration,
};
