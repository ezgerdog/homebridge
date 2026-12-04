/**
 * Public types for the Porchlight compatibility engine.
 *
 * Fairness by construction: there is deliberately no input field for age, gender,
 * nationality, religion, ethnicity, health or disability. See
 * docs/MATCHING_ENGINE_SPEC_v0.md §2.1.
 */

/** A 1–5 Likert answer. */
export type Likert = 1 | 2 | 3 | 4 | 5;

/** Calendar date in `YYYY-MM-DD` form (no time, no time zone). */
export type IsoDate = string;

export const LIFESTYLE_ITEMS = [
  'sleepSchedule',
  'noiseLevel',
  'guestFrequency',
  'tidiness',
] as const;
export type LifestyleItem = (typeof LIFESTYLE_ITEMS)[number];

export const SOCIAL_ITEMS = ['interactionLevel', 'sharedMeals'] as const;
export type SocialItem = (typeof SOCIAL_ITEMS)[number];

export const ASSISTANCE_CATEGORIES = [
  'COMPANIONSHIP',
  'SHARED_MEALS',
  'GROCERY_SHOPPING',
  'ERRANDS',
  'TECH_HELP',
  'LIGHT_HOUSEHOLD',
  'WALKS',
] as const;
export type AssistanceCategory = (typeof ASSISTANCE_CATEGORIES)[number];

export const ASSISTANCE_LEVELS = [
  'COMPANIONSHIP_ONLY',
  'HOURS_1_2',
  'HOURS_3_4',
  'HOURS_5_6',
] as const;
export type AssistanceLevel = (typeof ASSISTANCE_LEVELS)[number];

export const HOUSE_RULES = [
  'QUIET_AFTER_22',
  'NO_OVERNIGHT_GUESTS',
  'GUESTS_WEEKENDS_ONLY',
  'SHARED_CLEANING_ROTA',
  'KITCHEN_HOURS',
  'NO_SHOES_INDOORS',
] as const;
export type HouseRuleKey = (typeof HOUSE_RULES)[number];

export type ListingStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'PUBLISHED'
  | 'PAUSED'
  | 'RESERVED'
  | 'OCCUPIED'
  | 'ARCHIVED'
  | 'REJECTED';

/**
 * A non-negotiable household requirement. Modeled as a discriminated union so that
 * new, legally reviewed constraint kinds can be added without changing the engine's
 * shape (ADR-0001 D3). Gender-based constraints are intentionally not available.
 */
export type HouseholdConstraint = { kind: 'MANDATORY_RULE'; rule: HouseRuleKey };

export interface StudentMatchInput {
  profileVersion: number;
  budget: { maxMonthlyTotal: number | null; mandatory: boolean };
  dates: { moveIn: IsoDate; desiredMonths: number } | null;
  lifestyle: Partial<Record<LifestyleItem, Likert>>;
  social: Partial<Record<SocialItem, Likert>>;
  assistance: { maxWeeklyHours: number; categories: readonly AssistanceCategory[] } | null;
  ruleAcceptance: Partial<Record<HouseRuleKey, boolean>>;
  dealBreakers: { smoking: 'NEVER' | 'OUTSIDE_OK' | 'ANY'; pets: 'NONE' | 'OK' };
  preferredCommuteMinutes: number | null;
  /** Straight-line distance to the student's university, computed server-side from exact coordinates. */
  distanceKm: number | null;
}

export interface ListingMatchInput {
  listingVersion: number;
  status: ListingStatus;
  /** Rent + mandatory charges + utility estimate, in whole currency units. */
  totalMonthlyCost: number;
  availability: { from: IsoDate; to: IsoDate | null; minMonths: number; maxMonths: number | null };
  householdLifestyle: Partial<Record<LifestyleItem, Likert>>;
  householdSocial: Partial<Record<SocialItem, Likert>>;
  requestedAssistance: {
    level: AssistanceLevel;
    weeklyHours: number;
    categories: readonly AssistanceCategory[];
  };
  /** Rules the student is asked to accept; acceptance raises the house-rules value. */
  softRules: readonly HouseRuleKey[];
  smokingInHousehold: 'NONE' | 'OUTSIDE' | 'INSIDE';
  petsInHousehold: boolean;
  householdConstraints: readonly HouseholdConstraint[];
}

export const DIMENSIONS = [
  'lifestyle',
  'social',
  'assistance',
  'houseRules',
  'budget',
  'commute',
  'duration',
] as const;
export type DimensionKey = (typeof DIMENSIONS)[number];

export type Band = 'STRONG' | 'GOOD' | 'MODERATE' | 'LIMITED' | 'INSUFFICIENT_INFORMATION';

export type IneligibleCode =
  | 'LISTING_NOT_AVAILABLE'
  | 'DATES_DO_NOT_OVERLAP'
  | 'ASSISTANCE_HOURS_EXCEEDED'
  | 'ASSISTANCE_CATEGORY_NOT_OFFERED'
  | 'SMOKING_CONFLICT'
  | 'PETS_CONFLICT'
  | 'OVER_MANDATORY_BUDGET'
  | 'MANDATORY_RULE_NOT_ACCEPTED';

export type ReasonCode =
  | 'LIFESTYLE_SIMILAR'
  | 'LIFESTYLE_ITEM_DIFFERS'
  | 'SOCIAL_EXPECTATIONS_ALIGNED'
  | 'SOCIAL_ITEM_DIFFERS'
  | 'COMPANIONSHIP_ONLY'
  | 'ASSISTANCE_COMFORTABLE'
  | 'ASSISTANCE_AT_CAPACITY'
  | 'HOUSE_RULES_ACCEPTED'
  | 'HOUSE_RULES_NOT_ACCEPTED'
  | 'BUDGET_WITHIN'
  | 'BUDGET_ABOVE'
  | 'COMMUTE_WITHIN_PREFERENCE'
  | 'COMMUTE_LONGER'
  | 'DURATION_FULLY_COVERED'
  | 'DURATION_PARTIAL';

export type MissingField =
  | 'DATES'
  | 'LIFESTYLE_PREFERENCES'
  | 'SOCIAL_PREFERENCES'
  | 'ASSISTANCE_OFFER'
  | 'HOUSE_RULE_ANSWERS'
  | 'BUDGET'
  | 'UNIVERSITY_LOCATION'
  | 'COMMUTE_PREFERENCE';

export type ExplanationParams = Record<string, number | string>;

export interface Explanation {
  code: ReasonCode;
  dimension: DimensionKey;
  params?: ExplanationParams;
}

export interface IneligibleReason {
  code: IneligibleCode;
  params?: ExplanationParams;
}

export interface DimensionResult {
  key: DimensionKey;
  weight: number;
  available: boolean;
  /** 0..1, rounded to 4 decimals; null when the dimension is unavailable or the pair is ineligible. */
  value: number | null;
}

export interface MatchResult {
  modelVersion: string;
  eligible: boolean;
  ineligibleReasons: IneligibleReason[];
  score: number | null;
  confidence: number | null;
  band: Band | null;
  dimensions: DimensionResult[];
  reasons: Explanation[];
  differences: Explanation[];
  missing: MissingField[];
}
