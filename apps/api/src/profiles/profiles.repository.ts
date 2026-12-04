import { Inject, Injectable } from '@nestjs/common';
import type { HostProfilePatch, StudentProfilePatch } from '@homebridge/shared';
import type pg from 'pg';
import { DB_POOL } from '../database/database.module.js';
import type { Queryable } from '../database/transaction.js';

const LIFESTYLE_COLUMNS = {
  sleepSchedule: 'sleep_schedule',
  noiseLevel: 'noise_level',
  guestFrequency: 'guest_frequency',
  tidiness: 'tidiness',
} as const;
const SOCIAL_COLUMNS = {
  interactionLevel: 'interaction_level',
  sharedMeals: 'shared_meals',
} as const;

export interface StudentProfileView {
  role: 'STUDENT';
  displayName: string;
  bio: string | null;
  universityId: string | null;
  fieldOfStudy: string | null;
  languages: string[];
  budget: { max: number; mandatory: boolean } | null;
  dates: { moveIn: string; desiredMonths: number } | null;
  lifestyle: Partial<Record<keyof typeof LIFESTYLE_COLUMNS, number>>;
  social: Partial<Record<keyof typeof SOCIAL_COLUMNS, number>>;
  assistance: { maxWeeklyHours: number; categories: string[] } | null;
  smokingPreference: 'NEVER' | 'OUTSIDE_OK' | 'ANY';
  petsPreference: 'NONE' | 'OK';
  preferredCommuteMinutes: number | null;
  gender: Gender | null;
  housemateGenderPreference: HousemateGenderPreference;
  photoUrl: string | null;
  ruleAnswers: Record<string, boolean>;
  version: number;
  onboardingStep: number;
  onboardingCompletedAt: string | null;
}

export interface HostProfileView {
  role: 'HOST';
  displayName: string;
  bio: string | null;
  generalArea: string | null;
  languages: string[];
  householdDescription: string | null;
  gender: Gender | null;
  housemateGenderPreference: HousemateGenderPreference;
  photoUrl: string | null;
  version: number;
  onboardingStep: number;
  onboardingCompletedAt: string | null;
}

type Row = Record<string, unknown>;

/** Same-origin URL; the version query busts caches when the photo changes. */
const photoUrl = (key: unknown): string | null =>
  typeof key === 'string' && key ? `/api/v1/profiles/me/photo?v=${key.slice(0, 12)}` : null;
type Gender = 'FEMALE' | 'MALE' | 'OTHER' | 'UNDISCLOSED';
type HousemateGenderPreference = 'ANY' | 'FEMALE' | 'MALE';

function pickDefined<T extends Record<string, number | null>>(
  source: T,
): Partial<Record<keyof T, number>> {
  return Object.fromEntries(Object.entries(source).filter(([, v]) => v !== null)) as Partial<
    Record<keyof T, number>
  >;
}

/** Collects `column = $n` assignments with parameters, so updates stay fully parameterized. */
export class UpdateBuilder {
  readonly sets: string[] = [];
  readonly params: unknown[] = [];

  set(column: string, value: unknown): void {
    this.params.push(value);
    this.sets.push(`${column} = $${this.params.length}`);
  }

  raw(expression: string): void {
    this.sets.push(expression);
  }
}

@Injectable()
export class ProfilesRepository {
  constructor(@Inject(DB_POOL) readonly pool: pg.Pool) {}

  async getStudent(
    userId: string,
    db: Queryable = this.pool,
  ): Promise<StudentProfileView | undefined> {
    const { rows } = await db.query<Row>(
      `SELECT p.*, p.assistance_categories::text[] AS categories, p.move_in::text AS move_in_text,
              COALESCE((SELECT jsonb_object_agg(rule, accepted) FROM student_rule_answer WHERE student_id = p.user_id), '{}') AS rules
       FROM student_profile p WHERE p.user_id = $1`,
      [userId],
    );
    const r = rows[0];
    if (!r) return undefined;
    return {
      role: 'STUDENT',
      displayName: r['display_name'] as string,
      bio: r['bio'] as string | null,
      universityId: r['university_id'] as string | null,
      fieldOfStudy: r['field_of_study'] as string | null,
      languages: r['languages'] as string[],
      budget:
        r['budget_max'] === null
          ? null
          : { max: r['budget_max'] as number, mandatory: r['budget_mandatory'] as boolean },
      dates:
        r['move_in_text'] === null
          ? null
          : { moveIn: r['move_in_text'] as string, desiredMonths: r['desired_months'] as number },
      lifestyle: pickDefined(
        Object.fromEntries(
          Object.entries(LIFESTYLE_COLUMNS).map(([k, c]) => [k, r[c] as number | null]),
        ) as Record<keyof typeof LIFESTYLE_COLUMNS, number | null>,
      ),
      social: pickDefined(
        Object.fromEntries(
          Object.entries(SOCIAL_COLUMNS).map(([k, c]) => [k, r[c] as number | null]),
        ) as Record<keyof typeof SOCIAL_COLUMNS, number | null>,
      ),
      assistance:
        r['assistance_max_hours'] === null
          ? null
          : {
              maxWeeklyHours: r['assistance_max_hours'] as number,
              categories: r['categories'] as string[],
            },
      smokingPreference: r['smoking_preference'] as StudentProfileView['smokingPreference'],
      petsPreference: r['pets_preference'] as StudentProfileView['petsPreference'],
      preferredCommuteMinutes: r['preferred_commute_minutes'] as number | null,
      gender: r['gender'] as Gender | null,
      housemateGenderPreference: r['housemate_gender_preference'] as HousemateGenderPreference,
      photoUrl: photoUrl(r['photo_key']),
      ruleAnswers: r['rules'] as Record<string, boolean>,
      version: r['version'] as number,
      onboardingStep: r['onboarding_step'] as number,
      onboardingCompletedAt: (r['onboarding_completed_at'] as Date | null)?.toISOString() ?? null,
    };
  }

  async getHost(userId: string, db: Queryable = this.pool): Promise<HostProfileView | undefined> {
    const { rows } = await db.query<Row>(`SELECT * FROM host_profile WHERE user_id = $1`, [userId]);
    const r = rows[0];
    if (!r) return undefined;
    return {
      role: 'HOST',
      displayName: r['display_name'] as string,
      bio: r['bio'] as string | null,
      generalArea: r['general_area'] as string | null,
      languages: r['languages'] as string[],
      householdDescription: r['household_description'] as string | null,
      gender: r['gender'] as Gender | null,
      housemateGenderPreference: r['housemate_gender_preference'] as HousemateGenderPreference,
      photoUrl: photoUrl(r['photo_key']),
      version: r['version'] as number,
      onboardingStep: r['onboarding_step'] as number,
      onboardingCompletedAt: (r['onboarding_completed_at'] as Date | null)?.toISOString() ?? null,
    };
  }

  /**
   * Applies a partial update. The profile `version` (part of the compatibility cache key)
   * is incremented whenever a field that affects matching changes.
   */
  async updateStudent(
    db: pg.PoolClient,
    userId: string,
    patch: StudentProfilePatch,
  ): Promise<void> {
    const u = new UpdateBuilder();
    let affectsMatching = false;

    if (patch.displayName !== undefined) u.set('display_name', patch.displayName);
    if (patch.bio !== undefined) u.set('bio', patch.bio);
    if (patch.fieldOfStudy !== undefined) u.set('field_of_study', patch.fieldOfStudy);
    if (patch.languages !== undefined) u.set('languages', patch.languages);
    if (patch.onboardingStep !== undefined) u.set('onboarding_step', patch.onboardingStep);
    if (patch.universityId !== undefined) {
      u.set('university_id', patch.universityId);
      affectsMatching = true;
    }
    if (patch.budget !== undefined) {
      u.set('budget_max', patch.budget?.max ?? null);
      u.set('budget_mandatory', patch.budget?.mandatory ?? false);
      affectsMatching = true;
    }
    if (patch.dates !== undefined) {
      u.set('move_in', patch.dates?.moveIn ?? null);
      u.set('desired_months', patch.dates?.desiredMonths ?? null);
      affectsMatching = true;
    }
    for (const [key, column] of Object.entries(LIFESTYLE_COLUMNS)) {
      const value = patch.lifestyle?.[key as keyof typeof LIFESTYLE_COLUMNS];
      if (value !== undefined) {
        u.set(column, value);
        affectsMatching = true;
      }
    }
    for (const [key, column] of Object.entries(SOCIAL_COLUMNS)) {
      const value = patch.social?.[key as keyof typeof SOCIAL_COLUMNS];
      if (value !== undefined) {
        u.set(column, value);
        affectsMatching = true;
      }
    }
    if (patch.assistance !== undefined) {
      u.set('assistance_max_hours', patch.assistance?.maxWeeklyHours ?? null);
      u.set('assistance_categories', [...new Set(patch.assistance?.categories ?? [])]);
      affectsMatching = true;
    }
    if (patch.smokingPreference !== undefined) {
      u.set('smoking_preference', patch.smokingPreference);
      affectsMatching = true;
    }
    if (patch.petsPreference !== undefined) {
      u.set('pets_preference', patch.petsPreference);
      affectsMatching = true;
    }
    if (patch.preferredCommuteMinutes !== undefined) {
      u.set('preferred_commute_minutes', patch.preferredCommuteMinutes);
      affectsMatching = true;
    }
    if (patch.gender !== undefined) {
      u.set('gender', patch.gender);
      affectsMatching = true;
    }
    if (patch.housemateGenderPreference !== undefined) {
      u.set('housemate_gender_preference', patch.housemateGenderPreference);
      affectsMatching = true;
    }

    if (patch.ruleAnswers) {
      for (const [rule, accepted] of Object.entries(patch.ruleAnswers)) {
        await db.query(
          `INSERT INTO student_rule_answer (student_id, rule, accepted) VALUES ($1, $2, $3)
           ON CONFLICT (student_id, rule) DO UPDATE SET accepted = EXCLUDED.accepted`,
          [userId, rule, accepted],
        );
        affectsMatching = true;
      }
    }

    if (affectsMatching) u.raw('version = version + 1');
    u.raw('updated_at = now()');
    u.params.push(userId);
    await db.query(
      `UPDATE student_profile SET ${u.sets.join(', ')} WHERE user_id = $${u.params.length}`,
      u.params,
    );
  }

  async updateHost(db: pg.PoolClient, userId: string, patch: HostProfilePatch): Promise<void> {
    const u = new UpdateBuilder();
    if (patch.displayName !== undefined) u.set('display_name', patch.displayName);
    if (patch.bio !== undefined) u.set('bio', patch.bio);
    if (patch.generalArea !== undefined) u.set('general_area', patch.generalArea);
    if (patch.languages !== undefined) u.set('languages', patch.languages);
    if (patch.householdDescription !== undefined)
      u.set('household_description', patch.householdDescription);
    if (patch.gender !== undefined) u.set('gender', patch.gender);
    if (patch.housemateGenderPreference !== undefined)
      u.set('housemate_gender_preference', patch.housemateGenderPreference);
    if (patch.onboardingStep !== undefined) u.set('onboarding_step', patch.onboardingStep);
    u.raw('version = version + 1');
    u.raw('updated_at = now()');
    u.params.push(userId);
    await db.query(
      `UPDATE host_profile SET ${u.sets.join(', ')} WHERE user_id = $${u.params.length}`,
      u.params,
    );
  }

  async setLocale(db: Queryable, userId: string, locale: string): Promise<void> {
    await db.query(`UPDATE app_user SET locale = $2, updated_at = now() WHERE id = $1`, [
      userId,
      locale,
    ]);
  }

  async markOnboardingComplete(userId: string, role: 'STUDENT' | 'HOST'): Promise<void> {
    const table = role === 'STUDENT' ? 'student_profile' : 'host_profile';
    await this.pool.query(
      `UPDATE ${table} SET onboarding_completed_at = COALESCE(onboarding_completed_at, now()), updated_at = now()
       WHERE user_id = $1`,
      [userId],
    );
  }
}
