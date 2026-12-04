import { Inject, Injectable } from '@nestjs/common';
import {
  ISTANBUL_DISTRICTS,
  LISTING_CITY,
  type District,
  type ListingCreate,
  type ListingPatch,
  type ListingSearch,
  type ListingStatus,
} from '@homebridge/shared';
import type pg from 'pg';
import { DB_POOL } from '../database/database.module.js';
import type { Queryable } from '../database/transaction.js';
import { UpdateBuilder } from '../profiles/profiles.repository.js';

const LIFESTYLE_COLUMNS = {
  sleepSchedule: 'household_sleep_schedule',
  noiseLevel: 'household_noise_level',
  guestFrequency: 'household_guest_frequency',
  tidiness: 'household_tidiness',
} as const;
const SOCIAL_COLUMNS = {
  interactionLevel: 'household_interaction_level',
  sharedMeals: 'household_shared_meals',
} as const;

/** Simple 1:1 field → column mappings; derived columns are handled separately. */
const PLAIN_COLUMNS = {
  title: 'title',
  description: 'description',
  roomType: 'room_type',
  furnished: 'furnished',
  privateBathroom: 'private_bathroom',
  kitchenAccess: 'kitchen_access',
  amenities: 'amenities',
  accessibilityFeatures: 'accessibility_features',
  rentMonthly: 'rent_monthly',
  utilitiesIncluded: 'utilities_included',
  utilitiesEstimate: 'utilities_estimate',
  otherMonthlyCharges: 'other_monthly_charges',
  depositAmount: 'deposit_amount',
  availableFrom: 'available_from',
  availableTo: 'available_to',
  minMonths: 'min_months',
  maxMonths: 'max_months',
  smokingInHousehold: 'smoking_in_household',
  petsInHousehold: 'pets_in_household',
  formStep: 'form_step',
} as const satisfies Partial<Record<keyof ListingPatch, string>>;

export type Gender = 'FEMALE' | 'MALE' | 'OTHER' | 'UNDISCLOSED';
export type HousematePref = 'ANY' | 'FEMALE' | 'MALE';

export interface ListingRecord {
  id: string;
  hostId: string;
  status: ListingStatus;
  suspended: boolean;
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
  householdLifestyle: Partial<Record<keyof typeof LIFESTYLE_COLUMNS, number>>;
  householdSocial: Partial<Record<keyof typeof SOCIAL_COLUMNS, number>>;
  assistance: { weeklyHours: number; categories: string[] };
  rules: { rule: string; mandatory: boolean }[];
  publicLocation: { lat: number; lng: number } | null;
  version: number;
  formStep: number;
  publishedAt: string | null;
  isDemo: boolean;
  updatedAt: string;
  host: {
    displayName: string;
    gender: Gender | null;
    housematePreference: HousematePref;
    languages: string[];
    bio: string | null;
    householdDescription: string | null;
  };
}

const SELECT = `
  SELECT l.*, l.available_from::text AS available_from_text, l.available_to::text AS available_to_text,
         l.amenities::text[] AS amenity_list, l.accessibility_features::text[] AS accessibility_list,
         l.requested_categories::text[] AS category_list,
         COALESCE((SELECT jsonb_agg(jsonb_build_object('rule', r.rule, 'mandatory', r.mandatory) ORDER BY r.rule)
                   FROM listing_rule r WHERE r.listing_id = l.id), '[]') AS rule_list,
         h.display_name AS host_name, h.gender::text AS host_gender,
         h.housemate_gender_preference::text AS host_pref, h.languages AS host_languages,
         h.bio AS host_bio, h.household_description AS host_household
  FROM listing l JOIN host_profile h ON h.user_id = l.host_id`;

type Row = Record<string, unknown>;

function pick<T extends Record<string, string>>(
  r: Row,
  columns: T,
): Partial<Record<keyof T, number>> {
  const out: Partial<Record<keyof T, number>> = {};
  for (const [key, column] of Object.entries(columns) as [keyof T, string][]) {
    const value = r[column];
    if (value !== null && value !== undefined) out[key] = Number(value);
  }
  return out;
}

function toRecord(r: Row): ListingRecord {
  const lat = r['public_lat'];
  const lng = r['public_lng'];
  return {
    id: r['id'] as string,
    hostId: r['host_id'] as string,
    status: r['status'] as ListingStatus,
    suspended: r['suspended'] as boolean,
    title: r['title'] as string,
    description: r['description'] as string | null,
    city: r['city'] as string,
    district: r['district'] as string | null,
    roomType: r['room_type'] as string,
    furnished: r['furnished'] as boolean,
    privateBathroom: r['private_bathroom'] as boolean,
    kitchenAccess: r['kitchen_access'] as boolean,
    amenities: r['amenity_list'] as string[],
    accessibilityFeatures: r['accessibility_list'] as string[],
    rentMonthly: r['rent_monthly'] as number | null,
    utilitiesIncluded: r['utilities_included'] as boolean,
    utilitiesEstimate: r['utilities_estimate'] as number,
    otherMonthlyCharges: r['other_monthly_charges'] as number,
    totalMonthlyCost: r['total_monthly_cost'] as number | null,
    depositAmount: r['deposit_amount'] as number,
    availableFrom: r['available_from_text'] as string | null,
    availableTo: r['available_to_text'] as string | null,
    minMonths: r['min_months'] as number,
    maxMonths: r['max_months'] as number | null,
    smokingInHousehold: r['smoking_in_household'] as ListingRecord['smokingInHousehold'],
    petsInHousehold: r['pets_in_household'] as boolean,
    householdLifestyle: pick(r, LIFESTYLE_COLUMNS),
    householdSocial: pick(r, SOCIAL_COLUMNS),
    assistance: {
      weeklyHours: r['requested_hours'] as number,
      categories: r['category_list'] as string[],
    },
    rules: r['rule_list'] as { rule: string; mandatory: boolean }[],
    publicLocation: lat === null || lng === null ? null : { lat: Number(lat), lng: Number(lng) },
    version: r['version'] as number,
    formStep: r['form_step'] as number,
    publishedAt: r['published_at'] ? (r['published_at'] as Date).toISOString() : null,
    isDemo: r['is_demo'] as boolean,
    updatedAt: (r['updated_at'] as Date).toISOString(),
    host: {
      displayName: r['host_name'] as string,
      gender: r['host_gender'] as Gender | null,
      housematePreference: r['host_pref'] as HousematePref,
      languages: r['host_languages'] as string[],
      bio: r['host_bio'] as string | null,
      householdDescription: r['host_household'] as string | null,
    },
  };
}

/** COMPANIONSHIP_ONLY | HOURS_1_2 | HOURS_3_4 | HOURS_5_6, as the schema's CHECK expects. */
export function assistanceLevel(hours: number): string {
  if (hours <= 0) return 'COMPANIONSHIP_ONLY';
  if (hours <= 2) return 'HOURS_1_2';
  if (hours <= 4) return 'HOURS_3_4';
  return 'HOURS_5_6';
}

@Injectable()
export class ListingsRepository {
  constructor(@Inject(DB_POOL) readonly pool: pg.Pool) {}

  async get(
    id: string,
    db: Queryable = this.pool,
    forUpdate = false,
  ): Promise<ListingRecord | undefined> {
    const { rows } = await db.query<Row>(
      `${SELECT} WHERE l.id = $1${forUpdate ? ' FOR UPDATE OF l' : ''}`,
      [id],
    );
    return rows[0] ? toRecord(rows[0]) : undefined;
  }

  async listForHost(hostId: string): Promise<ListingRecord[]> {
    const { rows } = await this.pool.query<Row>(
      `${SELECT} WHERE l.host_id = $1 AND l.status <> 'ARCHIVED' ORDER BY l.created_at DESC`,
      [hostId],
    );
    return rows.map(toRecord);
  }

  /** Published, visible listings narrowed by the hard filters; ranking happens in the service. */
  async searchPublished(filters: ListingSearch, limit = 200): Promise<ListingRecord[]> {
    const where = [`l.status = 'PUBLISHED'`, `NOT l.suspended`];
    const params: unknown[] = [];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (filters.district) add('l.district = ?', filters.district);
    if (filters.maxPrice !== undefined) add('l.total_monthly_cost <= ?', filters.maxPrice);
    if (filters.maxHours !== undefined) add('l.requested_hours <= ?', filters.maxHours);
    if (filters.roomType) add('l.room_type = ?::room_type', filters.roomType);
    if (filters.privateBathroom) add('l.private_bathroom = ?', true);
    params.push(limit);
    const { rows } = await this.pool.query<Row>(
      `${SELECT} WHERE ${where.join(' AND ')} ORDER BY l.published_at DESC, l.id LIMIT $${params.length}`,
      params,
    );
    return rows.map(toRecord);
  }

  async create(db: pg.PoolClient, hostId: string, input: ListingCreate): Promise<string> {
    const [lat, lng] = ISTANBUL_DISTRICTS[input.district];
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO listing (host_id, title, city, district, public_lat, public_lng)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [hostId, input.title, LISTING_CITY, input.district, lat, lng],
    );
    const id = (rows[0] as { id: string }).id;
    const rest: ListingPatch = { ...input };
    delete rest.title;
    delete rest.district;
    if (Object.keys(rest).length > 0) await this.update(db, id, rest, false);
    return id;
  }

  /**
   * Applies a validated patch. Derived columns (total cost, assistance level, public
   * location) are recomputed in the same transaction so the schema's CHECKs always hold.
   */
  async update(
    db: pg.PoolClient,
    id: string,
    patch: ListingPatch,
    bumpVersion: boolean,
  ): Promise<void> {
    const u = new UpdateBuilder();
    /** Column → SQL for its new value: the parameter if patched, else the current column. */
    const next: Record<string, string> = {};
    for (const [field, column] of Object.entries(PLAIN_COLUMNS)) {
      const value = patch[field as keyof typeof PLAIN_COLUMNS];
      if (value !== undefined) {
        u.set(column, value);
        next[column] = `$${u.params.length}`;
      }
    }
    const cost = (column: string, type: string) => `(${next[column] ?? column})::${type}`;
    // Derived in the same statement, so the cost CHECKs see consistent values.
    u.raw(
      `total_monthly_cost = CASE WHEN ${cost('rent_monthly', 'int')} IS NULL THEN NULL ELSE ` +
        `${cost('rent_monthly', 'int')} + ${cost('other_monthly_charges', 'int')} + ` +
        `CASE WHEN ${cost('utilities_included', 'boolean')} THEN 0 ELSE ${cost('utilities_estimate', 'int')} END END`,
    );
    if (patch.district !== undefined) {
      const [lat, lng] = ISTANBUL_DISTRICTS[patch.district as District];
      u.set('district', patch.district);
      u.set('city', LISTING_CITY);
      u.set('public_lat', lat);
      u.set('public_lng', lng);
    }
    if (patch.householdLifestyle) {
      for (const [key, column] of Object.entries(LIFESTYLE_COLUMNS)) {
        const v = patch.householdLifestyle[key as keyof typeof LIFESTYLE_COLUMNS];
        if (v !== undefined) u.set(column, v);
      }
    }
    if (patch.householdSocial) {
      for (const [key, column] of Object.entries(SOCIAL_COLUMNS)) {
        const v = patch.householdSocial[key as keyof typeof SOCIAL_COLUMNS];
        if (v !== undefined) u.set(column, v);
      }
    }
    if (patch.assistance) {
      const hours = patch.assistance.weeklyHours;
      u.set('requested_hours', hours);
      u.set('requested_assistance_level', assistanceLevel(hours));
      u.set('requested_categories', hours === 0 ? [] : patch.assistance.categories);
    }
    if (bumpVersion) u.raw('version = version + 1');
    u.raw('updated_at = now()');
    u.params.push(id);
    await db.query(
      `UPDATE listing SET ${u.sets.join(', ')} WHERE id = $${u.params.length}`,
      u.params,
    );
    if (patch.rules) {
      await db.query(`DELETE FROM listing_rule WHERE listing_id = $1`, [id]);
      for (const r of patch.rules) {
        await db.query(
          `INSERT INTO listing_rule (listing_id, rule, mandatory) VALUES ($1, $2, $3)`,
          [id, r.rule, r.mandatory],
        );
      }
    }
  }

  async setStatus(
    db: pg.PoolClient,
    id: string,
    from: ListingStatus,
    to: ListingStatus,
    actorId: string | null,
    reason?: string,
  ): Promise<void> {
    await db.query(
      `UPDATE listing SET status = $2::listing_status,
         published_at = CASE WHEN $3 THEN now() ELSE published_at END,
         updated_at = now()
       WHERE id = $1`,
      [id, to, to === 'PUBLISHED'],
    );
    await db.query(
      `INSERT INTO status_transition (entity_type, entity_id, from_status, to_status, actor_id, reason)
       VALUES ('LISTING', $1, $2, $3, $4, $5)`,
      [id, from, to, actorId, reason ?? null],
    );
  }

  async universityLocation(
    universityId: string | null,
  ): Promise<{ lat: number; lng: number } | null> {
    if (!universityId) return null;
    const { rows } = await this.pool.query<{ lat: string; lng: string }>(
      `SELECT lat, lng FROM university WHERE id = $1`,
      [universityId],
    );
    const r = rows[0];
    return r ? { lat: Number(r.lat), lng: Number(r.lng) } : null;
  }

  async hostOnboarded(hostId: string): Promise<boolean> {
    const { rows } = await this.pool.query(
      `SELECT 1 FROM host_profile WHERE user_id = $1 AND onboarding_completed_at IS NOT NULL`,
      [hostId],
    );
    return rows.length > 0;
  }
}
