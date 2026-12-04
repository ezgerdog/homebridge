import { ASSISTANCE_CATEGORIES, HOUSE_RULES } from '@homebridge/matching';
import { z } from 'zod';
import { LifestyleSchema, SocialSchema } from './profiles.js';

/**
 * Istanbul districts with approximate centre points. A listing's public location is the
 * centre of its district, so search can estimate distances without revealing the address.
 * The exact address is collected later, only when a stay is being arranged.
 */
export const ISTANBUL_DISTRICTS = {
  Adalar: [40.876, 29.091],
  Arnavutköy: [41.185, 28.74],
  Ataşehir: [40.984, 29.107],
  Avcılar: [40.98, 28.718],
  Bağcılar: [41.039, 28.856],
  Bahçelievler: [41.0, 28.862],
  Bakırköy: [40.982, 28.872],
  Başakşehir: [41.093, 28.802],
  Bayrampaşa: [41.046, 28.912],
  Beşiktaş: [41.043, 29.007],
  Beykoz: [41.134, 29.094],
  Beylikdüzü: [40.982, 28.64],
  Beyoğlu: [41.037, 28.977],
  Büyükçekmece: [41.021, 28.585],
  Çatalca: [41.144, 28.461],
  Çekmeköy: [41.035, 29.177],
  Esenler: [41.043, 28.876],
  Esenyurt: [41.034, 28.68],
  Eyüpsultan: [41.048, 28.934],
  Fatih: [41.019, 28.94],
  Gaziosmanpaşa: [41.064, 28.913],
  Güngören: [41.022, 28.873],
  Kadıköy: [40.99, 29.029],
  Kağıthane: [41.081, 28.973],
  Kartal: [40.889, 29.186],
  Küçükçekmece: [40.999, 28.775],
  Maltepe: [40.935, 29.155],
  Pendik: [40.877, 29.235],
  Sancaktepe: [41.002, 29.231],
  Sarıyer: [41.167, 29.05],
  Silivri: [41.074, 28.247],
  Sultanbeyli: [40.968, 29.262],
  Sultangazi: [41.106, 28.866],
  Şile: [41.176, 29.613],
  Şişli: [41.06, 28.987],
  Tuzla: [40.816, 29.3],
  Ümraniye: [41.016, 29.124],
  Üsküdar: [41.023, 29.015],
  Zeytinburnu: [40.994, 28.904],
} as const satisfies Record<string, readonly [number, number]>;
export type District = keyof typeof ISTANBUL_DISTRICTS;
export const DISTRICTS = Object.keys(ISTANBUL_DISTRICTS) as [District, ...District[]];
export const LISTING_CITY = 'İstanbul';

export const ROOM_TYPES = ['SINGLE_ROOM', 'DOUBLE_ROOM', 'ROOM_WITH_LIVING_AREA'] as const;
export const AMENITIES = [
  'WIFI',
  'WASHING_MACHINE',
  'DISHWASHER',
  'HEATING',
  'AIR_CONDITIONING',
  'DESK',
  'BALCONY',
  'ELEVATOR',
] as const;
export const ACCESSIBILITY_FEATURES = [
  'STEP_FREE_ENTRANCE',
  'ELEVATOR_ACCESS',
  'GROUND_FLOOR_ROOM',
  'GRAB_RAILS',
  'WIDE_DOORWAYS',
] as const;
export const HOUSEHOLD_SMOKING = ['NONE', 'OUTSIDE', 'INSIDE'] as const;
export const LISTING_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'PUBLISHED',
  'PAUSED',
  'RESERVED',
  'OCCUPIED',
  'ARCHIVED',
  'REJECTED',
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

/** Turkish law caps a residential deposit at three months' rent (TBK art. 342). */
export const MAX_DEPOSIT_MONTHS = 3;

const Money = z.number().int().min(0).max(1_000_000);
const IsoDate = z.iso.date();

const ListingFields = z.object({
  title: z.string().trim().min(5).max(120),
  description: z.string().trim().max(2000).nullable(),
  district: z.enum(DISTRICTS),
  roomType: z.enum(ROOM_TYPES),
  furnished: z.boolean(),
  privateBathroom: z.boolean(),
  kitchenAccess: z.boolean(),
  amenities: z.array(z.enum(AMENITIES)).max(AMENITIES.length),
  accessibilityFeatures: z.array(z.enum(ACCESSIBILITY_FEATURES)).max(ACCESSIBILITY_FEATURES.length),
  rentMonthly: Money,
  utilitiesIncluded: z.boolean(),
  utilitiesEstimate: Money,
  otherMonthlyCharges: Money,
  depositAmount: Money,
  availableFrom: IsoDate,
  availableTo: IsoDate.nullable(),
  minMonths: z.number().int().min(1).max(36),
  maxMonths: z.number().int().min(1).max(36).nullable(),
  smokingInHousehold: z.enum(HOUSEHOLD_SMOKING),
  petsInHousehold: z.boolean(),
  householdLifestyle: LifestyleSchema,
  householdSocial: SocialSchema,
  /** Weekly help asked of the student: at most 6 hours, only from the allowed catalog. */
  assistance: z
    .object({
      weeklyHours: z.number().int().min(0).max(6),
      categories: z.array(z.enum(ASSISTANCE_CATEGORIES)).max(ASSISTANCE_CATEGORIES.length),
    })
    .strict(),
  rules: z
    .array(z.object({ rule: z.enum(HOUSE_RULES), mandatory: z.boolean() }).strict())
    .max(HOUSE_RULES.length),
  formStep: z.number().int().min(0).max(20),
});

type ListingDraft = {
  [K in keyof z.infer<typeof ListingFields>]?: z.infer<typeof ListingFields>[K] | undefined;
};

function crossFieldChecks(v: ListingDraft, ctx: z.RefinementCtx): void {
  if (v.assistance && v.assistance.weeklyHours > 0 && v.assistance.categories.length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['assistance', 'categories'],
      message: 'CATEGORY_REQUIRED',
    });
  }
  if (v.rules && new Set(v.rules.map((r) => r.rule)).size !== v.rules.length) {
    ctx.addIssue({ code: 'custom', path: ['rules'], message: 'DUPLICATE_RULE' });
  }
  if (v.availableFrom && v.availableTo && v.availableTo < v.availableFrom) {
    ctx.addIssue({ code: 'custom', path: ['availableTo'], message: 'END_BEFORE_START' });
  }
  if (v.minMonths && v.maxMonths && v.maxMonths < v.minMonths) {
    ctx.addIssue({ code: 'custom', path: ['maxMonths'], message: 'MAX_BELOW_MIN' });
  }
  if (
    v.rentMonthly !== undefined &&
    v.depositAmount !== undefined &&
    v.depositAmount > v.rentMonthly * MAX_DEPOSIT_MONTHS
  ) {
    ctx.addIssue({ code: 'custom', path: ['depositAmount'], message: 'DEPOSIT_TOO_HIGH' });
  }
}

/** Starts a draft: a title and a district are enough. */
export const ListingCreateSchema = ListingFields.partial()
  .required({ title: true, district: true })
  .strict()
  .superRefine(crossFieldChecks);
export type ListingCreate = z.infer<typeof ListingCreateSchema>;

export const ListingPatchSchema = ListingFields.partial()
  .strict()
  .superRefine(crossFieldChecks)
  .refine((v) => Object.keys(v).length > 0, { error: 'EMPTY_PATCH' });
export type ListingPatch = z.infer<typeof ListingPatchSchema>;

export const SEARCH_SORTS = ['best', 'price', 'newest'] as const;

/** Query string of GET /listings/search. Every filter is optional. */
export const ListingSearchSchema = z
  .object({
    district: z.enum(DISTRICTS).optional(),
    maxPrice: z.coerce.number().int().min(0).max(1_000_000).optional(),
    maxHours: z.coerce.number().int().min(0).max(6).optional(),
    roomType: z.enum(ROOM_TYPES).optional(),
    privateBathroom: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    sort: z.enum(SEARCH_SORTS).default('best'),
  })
  .strict();
export type ListingSearch = z.infer<typeof ListingSearchSchema>;
