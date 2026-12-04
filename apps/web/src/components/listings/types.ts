/** Shapes returned by the listings API (apps/api/src/listings). */
export type ListingStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'PUBLISHED'
  | 'PAUSED'
  | 'RESERVED'
  | 'OCCUPIED'
  | 'ARCHIVED'
  | 'REJECTED';

export type LikertMap = Partial<Record<string, number>>;

interface ListingBase {
  id: string;
  title: string;
  description: string | null;
  city: string;
  district: string | null;
  roomType: string;
  furnished: boolean;
  privateBathroom: boolean;
  kitchenAccess: boolean;
  amenities: string[];
  accessibilityFeatures: string[];
  rentMonthly: number | null;
  utilitiesIncluded: boolean;
  utilitiesEstimate: number;
  otherMonthlyCharges: number;
  totalMonthlyCost: number | null;
  depositAmount: number;
  availableFrom: string | null;
  availableTo: string | null;
  minMonths: number;
  maxMonths: number | null;
  smokingInHousehold: 'NONE' | 'OUTSIDE' | 'INSIDE';
  petsInHousehold: boolean;
  householdLifestyle: LikertMap;
  householdSocial: LikertMap;
  assistance: { weeklyHours: number; categories: string[] };
  rules: { rule: string; mandatory: boolean }[];
  publishedAt: string | null;
  isDemo: boolean;
}

export interface OwnerListing extends ListingBase {
  status: ListingStatus;
  suspended: boolean;
  version: number;
  formStep: number;
  updatedAt: string;
  missing: string[];
}

export interface Explanation {
  code: string;
  dimension: string;
  params?: Record<string, number | string>;
}

export interface MatchView {
  eligible: boolean;
  band: 'STRONG' | 'GOOD' | 'MODERATE' | 'LIMITED' | 'INSUFFICIENT_INFORMATION' | null;
  score: number | null;
  confidence: number | null;
  reasons: Explanation[];
  differences: Explanation[];
  ineligibleReasons: { code: string; params?: Record<string, number | string> }[];
  missing: string[];
}

export interface PublicListing extends ListingBase {
  host: {
    firstName: string;
    languages: string[];
    bio: string | null;
    householdDescription: string | null;
  };
  distanceKm: number | null;
  match: MatchView | null;
}

export interface ListingCardData {
  id: string;
  title: string;
  district: string | null;
  roomType: string;
  furnished: boolean;
  privateBathroom: boolean;
  totalMonthlyCost: number | null;
  utilitiesIncluded: boolean;
  assistance: { weeklyHours: number; categories: string[] };
  availableFrom: string | null;
  minMonths: number;
  maxMonths: number | null;
  isDemo: boolean;
  distanceKm: number | null;
  hostFirstName: string;
  match: MatchView | null;
}

export interface SearchResponse {
  results: ListingCardData[];
  hidden: { total: number; reasons: Record<string, number> };
  profileComplete: boolean;
}

export const LIFESTYLE_KEYS = [
  'sleepSchedule',
  'noiseLevel',
  'guestFrequency',
  'tidiness',
] as const;
export const SOCIAL_KEYS = ['interactionLevel', 'sharedMeals'] as const;
