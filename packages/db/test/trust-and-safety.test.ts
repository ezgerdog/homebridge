import { describe, it } from 'vitest';
import {
  createHost,
  createListing,
  createStudent,
  createUser,
  expectDbError,
  inTx,
  insert,
  PG,
  usePool,
} from './helpers.js';

const pool = usePool();

describe('verification_request', () => {
  it('identity and student checks can only be demo records in the prototype', async () => {
    await inTx(pool, async (db) => {
      const user = await createStudent(db);
      await expectDbError(
        db,
        () =>
          insert(db, 'verification_request', {
            user_id: user,
            type: 'IDENTITY_DEMO',
            reference_code: 'R-1',
            is_demo: false,
          }),
        { code: PG.checkViolation, constraint: 'verification_non_email_is_demo' },
      );
      await insert(db, 'verification_request', {
        user_id: user,
        type: 'IDENTITY_DEMO',
        reference_code: 'R-2',
      });
    });
  });

  it('allows one open request per user and type', async () => {
    await inTx(pool, async (db) => {
      const user = await createStudent(db);
      await insert(db, 'verification_request', {
        user_id: user,
        type: 'STUDENT_STATUS_DEMO',
        reference_code: 'R-3',
      });
      await expectDbError(
        db,
        () =>
          insert(db, 'verification_request', {
            user_id: user,
            type: 'STUDENT_STATUS_DEMO',
            reference_code: 'R-4',
          }),
        { code: PG.uniqueViolation, constraint: 'verification_one_open_per_type' },
      );
    });
  });

  it('a rejection records when and why', async () => {
    await inTx(pool, async (db) => {
      const user = await createStudent(db);
      await expectDbError(
        db,
        () =>
          insert(db, 'verification_request', {
            user_id: user,
            type: 'IDENTITY_DEMO',
            reference_code: 'R-5',
            status: 'REJECTED',
            decided_at: new Date(),
          }),
        { code: PG.checkViolation, constraint: 'verification_rejection_reason' },
      );
    });
  });
});

describe('report', () => {
  it('requires the reported subject to be identified', async () => {
    await inTx(pool, async (db) => {
      const reporter = await createStudent(db);
      await expectDbError(
        db,
        () =>
          insert(db, 'report', {
            reporter_id: reporter,
            subject_type: 'LISTING',
            category: 'MISLEADING_LISTING',
            description: 'Photos do not match.',
          }),
        { code: PG.checkViolation, constraint: 'report_subject_present' },
      );
      const listing = await createListing(db, await createHost(db));
      await insert(db, 'report', {
        reporter_id: reporter,
        subject_type: 'LISTING',
        listing_id: listing,
        category: 'MISLEADING_LISTING',
        description: 'Photos do not match.',
      });
    });
  });

  it('cannot be filed against yourself', async () => {
    await inTx(pool, async (db) => {
      const user = await createStudent(db);
      await expectDbError(
        db,
        () =>
          insert(db, 'report', {
            reporter_id: user,
            subject_type: 'USER',
            subject_user_id: user,
            category: 'HARASSMENT',
            description: 'x',
          }),
        { code: PG.checkViolation, constraint: 'report_not_self' },
      );
    });
  });

  it('an assigned report has an assignee, and a resolved one has an outcome', async () => {
    await inTx(pool, async (db) => {
      const reporter = await createStudent(db);
      const subject = await createHost(db);
      const base = {
        reporter_id: reporter,
        subject_type: 'USER',
        subject_user_id: subject,
        category: 'HARASSMENT',
        description: 'x',
      };
      await expectDbError(db, () => insert(db, 'report', { ...base, status: 'ASSIGNED' }), {
        code: PG.checkViolation,
        constraint: 'report_assigned_has_assignee',
      });
      await expectDbError(db, () => insert(db, 'report', { ...base, status: 'RESOLVED' }), {
        code: PG.checkViolation,
        constraint: 'report_resolution_recorded',
      });
      const admin = await createUser(db, 'ADMIN');
      await insert(db, 'report', { ...base, status: 'ASSIGNED', assignee_id: admin });
    });
  });
});

describe('append-only records', () => {
  it('audit log entries cannot be changed or removed', async () => {
    await inTx(pool, async (db) => {
      const row = await insert(db, 'audit_log', {
        action: 'LISTING_APPROVED',
        target_type: 'LISTING',
        target_id: 'x',
      });
      await expectDbError(
        db,
        () => db.query(`UPDATE audit_log SET action = 'X' WHERE id = $1`, [row['id']]),
        {
          code: PG.restrictViolation,
          message: /hb_immutable/,
        },
      );
      await expectDbError(db, () => db.query('DELETE FROM audit_log WHERE id = $1', [row['id']]), {
        code: PG.restrictViolation,
        message: /hb_immutable/,
      });
    });
  });

  it('status history cannot be rewritten', async () => {
    await inTx(pool, async (db) => {
      const row = await insert(db, 'status_transition', {
        entity_type: 'APPLICATION',
        entity_id: '00000000-0000-0000-0000-000000000001',
        from_status: 'SUBMITTED',
        to_status: 'UNDER_REVIEW',
      });
      await expectDbError(
        db,
        () =>
          db.query(`UPDATE status_transition SET to_status = 'ACCEPTED' WHERE id = $1`, [
            row['id'],
          ]),
        {
          code: PG.restrictViolation,
          message: /hb_immutable/,
        },
      );
    });
  });

  it('a user referenced by the audit log cannot be hard-deleted (accounts are anonymized instead)', async () => {
    await inTx(pool, async (db) => {
      const admin = await createUser(db, 'ADMIN');
      await insert(db, 'audit_log', { actor_id: admin, action: 'USER_SUSPENDED' });
      await expectDbError(db, () => db.query('DELETE FROM app_user WHERE id = $1', [admin]), {
        code: PG.restrictViolation,
        message: /hb_immutable/,
      });
    });
  });
});

describe('compatibility cache', () => {
  it('only one model version can be active', async () => {
    await inTx(pool, async (db) => {
      await insert(db, 'compatibility_model_version', {
        version: 'v-a',
        config: '{}',
        is_active: true,
      });
      await expectDbError(
        db,
        () =>
          insert(db, 'compatibility_model_version', {
            version: 'v-b',
            config: '{}',
            is_active: true,
          }),
        {
          code: PG.uniqueViolation,
          constraint: 'compatibility_model_single_active',
        },
      );
    });
  });

  it('an ineligible result has no score or band, and the cache key treats a missing distance as a value', async () => {
    await inTx(pool, async (db) => {
      await insert(db, 'compatibility_model_version', { version: 'v-c', config: '{}' });
      const student = await createStudent(db);
      const listing = await createListing(db, await createHost(db));
      const base = {
        student_id: student,
        listing_id: listing,
        student_profile_version: 1,
        listing_version: 1,
        model_version: 'v-c',
        result: '{}',
      };
      await expectDbError(
        db,
        () => insert(db, 'compatibility_result', { ...base, eligible: false, score: 0.5 }),
        {
          code: PG.checkViolation,
          constraint: 'compatibility_ineligible_unscored',
        },
      );
      await insert(db, 'compatibility_result', {
        ...base,
        eligible: true,
        score: 0.88,
        band: 'STRONG',
        confidence: 1,
      });
      await expectDbError(
        db,
        () =>
          insert(db, 'compatibility_result', { ...base, eligible: true, score: 0.7, band: 'GOOD' }),
        {
          code: PG.uniqueViolation,
          constraint: 'compatibility_result_cache_key',
        },
      );
    });
  });
});
