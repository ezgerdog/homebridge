import { describe, expect, inject, it } from 'vitest';
import { usePool } from './helpers.js';

const pool = usePool();

const EXPECTED_TABLES = [
  'admin_permission',
  'admin_role',
  'admin_role_permission',
  'agreement',
  'agreement_acceptance',
  'agreement_version',
  'app_user',
  'application',
  'assisted_onboarding',
  'audit_log',
  'check_in',
  'compatibility_model_version',
  'compatibility_result',
  'conversation',
  'conversation_participant',
  'email_token',
  'favorite',
  'host_profile',
  'listing',
  'listing_photo',
  'listing_private_location',
  'listing_rule',
  'meeting',
  'message',
  'notification',
  'profile_photo',
  'report',
  'report_note',
  'session',
  'status_transition',
  'stay',
  'stay_checklist_item',
  'student_profile',
  'student_rule_answer',
  'trusted_contact',
  'university',
  'user_admin_role',
  'user_block',
  'verification_request',
];

describe('schema', () => {
  it('applies every migration on a fresh database', () => {
    expect(inject('migrations')).toEqual([
      '20261203000000_init',
      '20261204000000_gender',
      '20261204010000_profile_photo',
      '20261205000000_listing_drafts',
      '20261205010000_agreement_drafts',
      '20261206000000_trusted_contacts',
      '20261211000000_coordinator_console',
    ]);
  });

  it('creates exactly the expected tables', async () => {
    const { rows } = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual(EXPECTED_TABLES);
  });

  it('installs the extensions the constraints depend on', async () => {
    const { rows } = await pool.query<{ extname: string }>(
      `SELECT extname FROM pg_extension WHERE extname IN ('citext', 'btree_gist') ORDER BY extname`,
    );
    expect(rows.map((r) => r.extname)).toEqual(['btree_gist', 'citext']);
  });

  it('stores no date of birth, religion, ethnicity or health columns anywhere', async () => {
    const { rows } = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public'
         AND column_name ~* '(birth|gender|sex|religion|ethnic|nationality|health|disab|diagnos)'
       ORDER BY table_name, column_name`,
    );
    // ADR-0008: gender exists only to honour an opt-in housemate preference, on profiles.
    expect(rows).toEqual([
      { table_name: 'host_profile', column_name: 'gender' },
      { table_name: 'host_profile', column_name: 'housemate_gender_preference' },
      { table_name: 'student_profile', column_name: 'gender' },
      { table_name: 'student_profile', column_name: 'housemate_gender_preference' },
    ]);
  });

  it('enum values match the compatibility engine catalogs', async () => {
    const values = async (type: string) =>
      (
        await pool.query<{ v: string }>(`SELECT unnest(enum_range(NULL::${type}))::text AS v`)
      ).rows.map((r) => r.v);
    const { ASSISTANCE_CATEGORIES, ASSISTANCE_LEVELS, HOUSE_RULES } =
      await import('@homebridge/matching');
    expect(await values('assistance_category')).toEqual([...ASSISTANCE_CATEGORIES]);
    expect(await values('assistance_level')).toEqual([...ASSISTANCE_LEVELS]);
    expect(await values('house_rule')).toEqual([...HOUSE_RULES]);
  });
});
