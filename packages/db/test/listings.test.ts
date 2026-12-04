import { describe, expect, it } from 'vitest';
import {
  createHost,
  createListing,
  expectDbError,
  inTx,
  insert,
  PG,
  PUBLISHED,
  usePool,
} from './helpers.js';

const pool = usePool();

describe('listing', () => {
  it('keeps the stored total monthly cost equal to its parts', async () => {
    await inTx(pool, async (db) => {
      const host = await createHost(db);
      // 7 000 rent + 500 utilities (excluded) + 300 other = 7 800
      await createListing(db, host, { other_monthly_charges: 300, total_monthly_cost: 7800 });
      await expectDbError(db, () => createListing(db, host, { total_monthly_cost: 7000 }), {
        code: PG.checkViolation,
        constraint: 'listing_total_cost_consistent',
      });
      // When utilities are included, the estimate is not added.
      await createListing(db, host, { utilities_included: true, total_monthly_cost: 7000 });
    });
  });

  it('keeps requested hours consistent with the assistance level and capped at 6', async () => {
    await inTx(pool, async (db) => {
      const host = await createHost(db);
      await createListing(db, host, {
        requested_assistance_level: 'HOURS_3_4',
        requested_hours: 4,
        requested_categories: '{GROCERY_SHOPPING}',
      });
      await expectDbError(
        db,
        () =>
          createListing(db, host, {
            requested_assistance_level: 'HOURS_1_2',
            requested_hours: 4,
            requested_categories: '{ERRANDS}',
          }),
        { code: PG.checkViolation, constraint: 'listing_assistance_hours_match_level' },
      );
      await expectDbError(
        db,
        () =>
          createListing(db, host, {
            requested_assistance_level: 'HOURS_5_6',
            requested_hours: 8,
            requested_categories: '{ERRANDS}',
          }),
        { code: PG.checkViolation, constraint: 'listing_assistance_hours_match_level' },
      );
    });
  });

  it('requires categories exactly when hours are requested', async () => {
    await inTx(pool, async (db) => {
      const host = await createHost(db);
      await expectDbError(
        db,
        () =>
          createListing(db, host, { requested_assistance_level: 'HOURS_1_2', requested_hours: 2 }),
        { code: PG.checkViolation, constraint: 'listing_assistance_categories_match_hours' },
      );
      await expectDbError(
        db,
        () => createListing(db, host, { requested_categories: '{ERRANDS}' }),
        {
          code: PG.checkViolation,
          constraint: 'listing_assistance_categories_match_hours',
        },
      );
    });
  });

  it('cannot be published without a publish time and a public (approximate) location', async () => {
    await inTx(pool, async (db) => {
      const host = await createHost(db);
      await expectDbError(db, () => createListing(db, host, { ...PUBLISHED, published_at: null }), {
        code: PG.checkViolation,
        constraint: 'listing_published_has_timestamp',
      });
      await expectDbError(
        db,
        () => createListing(db, host, { ...PUBLISHED, public_lat: null, public_lng: null }),
        {
          code: PG.checkViolation,
          constraint: 'listing_published_has_location',
        },
      );
      await createListing(db, host, PUBLISHED);
    });
  });

  it('a suspended listing can never be visible', async () => {
    await inTx(pool, async (db) => {
      const host = await createHost(db);
      await expectDbError(db, () => createListing(db, host, { ...PUBLISHED, suspended: true }), {
        code: PG.checkViolation,
        constraint: 'listing_suspended_not_visible',
      });
      await createListing(db, host, { status: 'PAUSED', suspended: true });
    });
  });

  it('validates availability and stay-length bounds', async () => {
    await inTx(pool, async (db) => {
      const host = await createHost(db);
      await expectDbError(db, () => createListing(db, host, { available_to: '2026-12-31' }), {
        code: PG.checkViolation,
        constraint: 'listing_availability_order',
      });
      await expectDbError(db, () => createListing(db, host, { min_months: 6, max_months: 3 }), {
        code: PG.checkViolation,
        constraint: 'listing_max_months_valid',
      });
    });
  });

  it('keeps the exact location in a separate table removed with the listing', async () => {
    await inTx(pool, async (db) => {
      const host = await createHost(db);
      const listing = await createListing(db, host);
      await insert(db, 'listing_private_location', {
        listing_id: listing,
        address_ciphertext: 'v1:iv:ciphertext',
        exact_lat: 40.98712,
        exact_lng: 29.02634,
      });
      const { rows } = await db.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'listing' AND column_name ~ 'address|exact'`,
      );
      expect(rows).toEqual([]);
      await db.query('DELETE FROM listing WHERE id = $1', [listing]);
      const { rowCount } = await db.query(
        'SELECT 1 FROM listing_private_location WHERE listing_id = $1',
        [listing],
      );
      expect(rowCount).toBe(0);
    });
  });
});

describe('listing_photo', () => {
  it('requires meaningful alt text', async () => {
    await inTx(pool, async (db) => {
      const listing = await createListing(db, await createHost(db));
      await expectDbError(
        db,
        () =>
          insert(db, 'listing_photo', {
            listing_id: listing,
            storage_key: 'k1',
            alt_text: 'room',
            position: 0,
          }),
        { code: PG.checkViolation },
      );
      await insert(db, 'listing_photo', {
        listing_id: listing,
        storage_key: 'k2',
        alt_text: 'Bright single room with a desk by the window',
        position: 0,
      });
    });
  });

  it('allows photos to swap positions inside one transaction (deferred uniqueness)', async () => {
    await inTx(pool, async (db) => {
      const listing = await createListing(db, await createHost(db));
      const alt = 'Bright single room with a desk by the window';
      const a = await insert(db, 'listing_photo', {
        listing_id: listing,
        storage_key: 'a',
        alt_text: alt,
        position: 0,
      });
      const b = await insert(db, 'listing_photo', {
        listing_id: listing,
        storage_key: 'b',
        alt_text: alt,
        position: 1,
      });
      await db.query('UPDATE listing_photo SET position = 1 WHERE id = $1', [a['id']]);
      await db.query('UPDATE listing_photo SET position = 0 WHERE id = $1', [b['id']]);
      await db.query('SET CONSTRAINTS listing_photo_position_unique IMMEDIATE'); // check now, as COMMIT would
      await expectDbError(
        db,
        async () => {
          await db.query('UPDATE listing_photo SET position = 0 WHERE id = $1', [a['id']]);
        },
        { code: PG.uniqueViolation, constraint: 'listing_photo_position_unique' },
      );
    });
  });

  it('allows drafts without rent or dates, but not listings that left DRAFT', async () => {
    await inTx(pool, async (db) => {
      const host = await createHost(db);
      const draft = { rent_monthly: null, total_monthly_cost: null, available_from: null };
      await createListing(db, host, draft);
      await expectDbError(db, () => createListing(db, host, { ...draft, ...PUBLISHED }), {
        code: PG.checkViolation,
        constraint: 'listing_submitted_is_complete',
      });
      await expectDbError(db, () => createListing(db, host, { total_monthly_cost: null }), {
        code: PG.checkViolation,
        constraint: 'listing_total_cost_present',
      });
    });
  });
});
