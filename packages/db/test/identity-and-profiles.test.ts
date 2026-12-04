import { describe, expect, it } from 'vitest';
import {
  createHost,
  createStudent,
  createUser,
  expectDbError,
  inTx,
  insert,
  PG,
  usePool,
} from './helpers.js';

const pool = usePool();

describe('app_user', () => {
  it('treats email addresses case-insensitively', async () => {
    await inTx(pool, async (db) => {
      await createUser(db, 'STUDENT', { email: 'Deniz@Example.test' });
      await expectDbError(db, () => createUser(db, 'HOST', { email: 'deniz@example.TEST' }), {
        code: PG.uniqueViolation,
        constraint: 'app_user_email_key',
      });
    });
  });

  it('requires a verified email before an account can be ACTIVE', async () => {
    await inTx(pool, async (db) => {
      await expectDbError(db, () => createUser(db, 'STUDENT', { email_verified_at: null }), {
        code: PG.checkViolation,
        constraint: 'app_user_active_needs_verified_email',
      });
      await createUser(db, 'STUDENT', { status: 'PENDING_EMAIL', email_verified_at: null });
    });
  });

  it('keeps status DELETED and deleted_at consistent, and allows dropping the password only when deleted', async () => {
    await inTx(pool, async (db) => {
      await expectDbError(db, () => createUser(db, 'STUDENT', { status: 'DELETED' }), {
        code: PG.checkViolation,
        constraint: 'app_user_deleted_consistent',
      });
      await expectDbError(db, () => createUser(db, 'STUDENT', { password_hash: null }), {
        code: PG.checkViolation,
        constraint: 'app_user_password_unless_deleted',
      });
      await createUser(db, 'STUDENT', {
        status: 'DELETED',
        deleted_at: new Date(),
        password_hash: null,
      });
    });
  });

  it('requires the 18+ confirmation timestamp', async () => {
    await inTx(pool, async (db) => {
      await expectDbError(db, () => createUser(db, 'STUDENT', { age_confirmed_at: null }), {
        code: PG.notNullViolation,
      });
    });
  });
});

describe('role consistency', () => {
  it('rejects a student profile for a host account and vice versa', async () => {
    await inTx(pool, async (db) => {
      const hostUser = await createUser(db, 'HOST');
      const studentUser = await createUser(db, 'STUDENT');
      await expectDbError(
        db,
        () => insert(db, 'student_profile', { user_id: hostUser, display_name: 'X' }),
        {
          code: PG.checkViolation,
          message: /hb_role_mismatch/,
        },
      );
      await expectDbError(
        db,
        () => insert(db, 'host_profile', { user_id: studentUser, display_name: 'X' }),
        {
          code: PG.checkViolation,
          message: /hb_role_mismatch/,
        },
      );
    });
  });

  it('grants admin roles only to admin accounts', async () => {
    await inTx(pool, async (db) => {
      await insert(db, 'admin_role', {
        key: 'MODERATOR',
        description: 'Listings and verification',
      });
      const admin = await createUser(db, 'ADMIN');
      const student = await createUser(db, 'STUDENT');
      await insert(db, 'user_admin_role', { user_id: admin, role_key: 'MODERATOR' });
      await expectDbError(
        db,
        () => insert(db, 'user_admin_role', { user_id: student, role_key: 'MODERATOR' }),
        {
          code: PG.checkViolation,
          message: /hb_role_mismatch/,
        },
      );
    });
  });
});

describe('student_profile', () => {
  it('limits Likert answers to 1..5', async () => {
    await inTx(pool, async (db) => {
      await expectDbError(db, () => createStudent(db, { tidiness: 6 }), {
        code: PG.checkViolation,
      });
      await expectDbError(db, () => createStudent(db, { tidiness: 0 }), {
        code: PG.checkViolation,
      });
      await createStudent(db, { tidiness: 5 });
    });
  });

  it('caps offered assistance at 6 hours a week', async () => {
    await inTx(pool, async (db) => {
      await expectDbError(db, () => createStudent(db, { assistance_max_hours: 7 }), {
        code: PG.checkViolation,
      });
      await createStudent(db, { assistance_max_hours: 6 });
    });
  });

  it('requires an amount for a mandatory budget, and dates as a pair', async () => {
    await inTx(pool, async (db) => {
      await expectDbError(db, () => createStudent(db, { budget_mandatory: true }), {
        code: PG.checkViolation,
        constraint: 'student_budget_mandatory_needs_amount',
      });
      await expectDbError(db, () => createStudent(db, { move_in: '2027-02-01' }), {
        code: PG.checkViolation,
        constraint: 'student_dates_together',
      });
    });
  });

  it('rejects assistance categories outside the catalog', async () => {
    await inTx(pool, async (db) => {
      await expectDbError(db, () => createStudent(db, { assistance_categories: '{MEDICATION}' }), {
        code: '22P02', // invalid_text_representation for the enum
      });
    });
  });

  it('deletes profile data with the account (cascade)', async () => {
    await inTx(pool, async (db) => {
      const id = await createStudent(db);
      await insert(db, 'student_rule_answer', {
        student_id: id,
        rule: 'QUIET_AFTER_22',
        accepted: true,
      });
      await db.query('DELETE FROM app_user WHERE id = $1', [id]);
      const { rowCount } = await db.query(
        'SELECT 1 FROM student_rule_answer WHERE student_id = $1',
        [id],
      );
      expect(rowCount).toBe(0);
    });
  });

  it('a host profile is independent of any student data', async () => {
    await inTx(pool, async (db) => {
      const id = await createHost(db, { general_area: 'Kadıköy, Istanbul' });
      const { rows } = await db.query('SELECT general_area FROM host_profile WHERE user_id = $1', [
        id,
      ]);
      expect(rows[0]).toEqual({ general_area: 'Kadıköy, Istanbul' });
    });
  });
});
