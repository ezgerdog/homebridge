import { describe, expect, it } from 'vitest';
import {
  createApplication,
  createHost,
  createListing,
  createStudent,
  createUser,
  expectDbError,
  inTx,
  insert,
  PG,
  PUBLISHED,
  usePool,
  type Db,
} from './helpers.js';

const pool = usePool();

async function stay(db: Db, from: string, to: string) {
  const hostId = await createHost(db);
  const listingId = await createListing(db, hostId, PUBLISHED);
  const studentId = await createStudent(db);
  const applicationId = await createApplication(db, listingId, studentId, { status: 'ACCEPTED' });
  const agreement = await insert(db, 'agreement', {
    application_id: applicationId,
    listing_id: listingId,
    student_id: studentId,
    host_id: hostId,
  });
  const row = await insert(db, 'stay', {
    agreement_id: agreement['id'],
    listing_id: listingId,
    student_id: studentId,
    host_id: hostId,
    move_in_date: from,
    planned_end_date: to,
  });
  return { id: row['id'] as string, hostId, studentId };
}

const schedule = async (db: Db, stayId: string) =>
  (
    await db.query<{ user_id: string; milestone: string; due: string }>(
      `SELECT user_id, milestone, due_on::text AS due FROM check_in WHERE stay_id = $1
       ORDER BY due_on, user_id`,
      [stayId],
    )
  ).rows;

describe('check-in schedule', () => {
  it('is created with the stay for both people, only for dates before the planned end', async () => {
    await inTx(pool, async (db) => {
      const s = await stay(db, '2027-02-01', '2027-06-15');
      const rows = await schedule(db, s.id);
      expect(rows.map((r) => `${r.milestone} ${r.due}`)).toEqual([
        'WEEK_1 2027-02-08',
        'WEEK_1 2027-02-08',
        'MONTH_1 2027-03-01',
        'MONTH_1 2027-03-01',
        'MONTH_3 2027-05-01',
        'MONTH_3 2027-05-01',
      ]);
      expect(new Set(rows.map((r) => r.user_id))).toEqual(new Set([s.hostId, s.studentId]));
    });
  });

  it('moves with new dates but keeps answers, and drops open ones when the stay is cancelled', async () => {
    await inTx(pool, async (db) => {
      const s = await stay(db, '2027-02-01', '2028-03-01');
      await db.query(
        `UPDATE check_in SET answer = 'GOOD', answered_at = now()
         WHERE stay_id = $1 AND user_id = $2 AND milestone = 'WEEK_1'`,
        [s.id, s.studentId],
      );
      await db.query(`UPDATE stay SET move_in_date = '2027-03-01' WHERE id = $1`, [s.id]);
      const moved = await schedule(db, s.id);
      // The 12-month one would fall on the planned end, so it is not scheduled.
      expect(moved).toHaveLength(8);
      expect(moved.find((r) => r.user_id === s.hostId && r.milestone === 'WEEK_1')?.due).toBe(
        '2027-03-08',
      );
      // The answered one keeps its original date.
      expect(moved.find((r) => r.user_id === s.studentId && r.milestone === 'WEEK_1')?.due).toBe(
        '2027-02-08',
      );

      await db.query(`UPDATE stay SET status = 'CANCELLED' WHERE id = $1`, [s.id]);
      const left = await schedule(db, s.id);
      expect(left).toEqual([{ user_id: s.studentId, milestone: 'WEEK_1', due: '2027-02-08' }]);
    });
  });

  it('requires an answer before a note or a report, and a report only for a problem', async () => {
    await inTx(pool, async (db) => {
      const s = await stay(db, '2027-02-01', '2027-06-15');
      const { rows } = await db.query<{ id: string }>(
        `SELECT id FROM check_in WHERE stay_id = $1 AND user_id = $2 AND milestone = 'WEEK_1'`,
        [s.id, s.studentId],
      );
      const id = rows[0]?.id;
      await expectDbError(
        db,
        () => db.query(`UPDATE check_in SET note = 'hello' WHERE id = $1`, [id]),
        { code: PG.checkViolation, message: /check_in_note_needs_answer/ },
      );
      await expectDbError(
        db,
        () => db.query(`UPDATE check_in SET answer = 'OK' WHERE id = $1`, [id]),
        { code: PG.checkViolation, message: /check_in_answer_complete/ },
      );
      const report = await insert(db, 'report', {
        reporter_id: s.studentId,
        subject_type: 'STAY',
        stay_id: s.id,
        category: 'SUPPORT',
        description: 'Check-in',
      });
      await expectDbError(
        db,
        () =>
          db.query(
            `UPDATE check_in SET answer = 'GOOD', answered_at = now(), report_id = $2 WHERE id = $1`,
            [id, report['id']],
          ),
        { code: PG.checkViolation, message: /check_in_report_only_for_problem/ },
      );
    });
  });
});

describe('coordinator role and assisted onboarding', () => {
  it('ships the COORDINATOR admin role with its permissions, for admin accounts only', async () => {
    await inTx(pool, async (db) => {
      const { rows } = await db.query<{ permission_key: string }>(
        `SELECT permission_key FROM admin_role_permission WHERE role_key = 'COORDINATOR'
         ORDER BY permission_key`,
      );
      expect(rows.map((r) => r.permission_key)).toEqual([
        'checkins.view',
        'hosts.assist',
        'reports.manage',
      ]);
      const admin = await createUser(db, 'ADMIN');
      await insert(db, 'user_admin_role', { user_id: admin, role_key: 'COORDINATOR' });
      const host = await createHost(db);
      await expectDbError(
        db,
        () => insert(db, 'user_admin_role', { user_id: host, role_key: 'COORDINATOR' }),
        { code: PG.checkViolation },
      );
    });
  });

  it('records the consent method and wording version for an assisted host', async () => {
    await inTx(pool, async (db) => {
      const host = await createHost(db);
      await expectDbError(
        db,
        () =>
          insert(db, 'assisted_onboarding', {
            host_id: host,
            consent_method: 'EMAIL',
            consent_version: '1',
          }),
        { code: '22P02' },
      );
      const row = await insert(db, 'assisted_onboarding', {
        host_id: host,
        consent_method: 'PHONE',
        consent_version: '2026-12',
      });
      expect(row['recorded_at']).toBeTruthy();
    });
  });
});
