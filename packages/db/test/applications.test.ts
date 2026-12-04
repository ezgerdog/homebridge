import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createApplication,
  createHost,
  createListing,
  createStudent,
  expectDbError,
  inTx,
  insert,
  PG,
  PUBLISHED,
  usePool,
} from './helpers.js';

const pool = usePool();

describe('application', () => {
  it('allows one open application per student per listing', async () => {
    await inTx(pool, async (db) => {
      const listing = await createListing(db, await createHost(db), PUBLISHED);
      const student = await createStudent(db);
      await createApplication(db, listing, student);
      await expectDbError(db, () => createApplication(db, listing, student), {
        code: PG.uniqueViolation,
        constraint: 'application_one_open_per_listing',
      });
    });
  });

  it('lets a student apply again after withdrawing', async () => {
    await inTx(pool, async (db) => {
      const listing = await createListing(db, await createHost(db), PUBLISHED);
      const student = await createStudent(db);
      await createApplication(db, listing, student, { status: 'WITHDRAWN' });
      await createApplication(db, listing, student);
    });
  });

  it('allows at most one conditional acceptance per listing', async () => {
    await inTx(pool, async (db) => {
      const listing = await createListing(db, await createHost(db), PUBLISHED);
      await createApplication(db, listing, await createStudent(db), {
        status: 'CONDITIONALLY_ACCEPTED',
      });
      const second = await createStudent(db);
      await expectDbError(
        db,
        () => createApplication(db, listing, second, { status: 'CONDITIONALLY_ACCEPTED' }),
        { code: PG.uniqueViolation, constraint: 'application_one_conditional_per_listing' },
      );
    });
  });

  it('rejects a submitted application with a missing or too-short introduction', async () => {
    await inTx(pool, async (db) => {
      const listing = await createListing(db, await createHost(db), PUBLISHED);
      const student = await createStudent(db);
      await expectDbError(
        db,
        () => createApplication(db, listing, student, { intro_message: 'Hi' }),
        {
          code: PG.checkViolation,
          constraint: 'application_submitted_complete',
        },
      );
      // A draft may be incomplete.
      await createApplication(db, listing, await createStudent(db), {
        status: 'DRAFT',
        intro_message: null,
        submitted_at: null,
      });
    });
  });

  it('caps offered hours at 6', async () => {
    await inTx(pool, async (db) => {
      const listing = await createListing(db, await createHost(db), PUBLISHED);
      const student = await createStudent(db);
      await expectDbError(db, () => createApplication(db, listing, student, { offered_hours: 7 }), {
        code: PG.checkViolation,
      });
    });
  });
});

describe('concurrency (MVP_SPEC US-7.3)', () => {
  it('two concurrent sessions conditionally accepting different applicants: exactly one wins', async () => {
    // Committed setup: the race needs rows visible to two separate connections.
    // The test database is dropped after the run, so nothing needs cleaning up.
    const setup = await pool.connect();
    let listing: string, appA: string, appB: string;
    try {
      const host = await createHost(setup);
      listing = await createListing(setup, host, PUBLISHED);
      appA = await createApplication(setup, listing, await createStudent(setup), {
        status: 'INTERVIEW_REQUESTED',
      });
      appB = await createApplication(setup, listing, await createStudent(setup), {
        status: 'INTERVIEW_REQUESTED',
      });
    } finally {
      setup.release();
    }

    const accept = async (applicationId: string) => {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query(`UPDATE application SET status = 'CONDITIONALLY_ACCEPTED' WHERE id = $1`, [
          applicationId,
        ]);
        await new Promise((r) => setTimeout(r, 50)); // widen the race window
        await db.query('COMMIT');
        return 'accepted';
      } catch (error) {
        await db.query('ROLLBACK');
        return (error as { code?: string }).code;
      } finally {
        db.release();
      }
    };

    const results = await Promise.all([accept(appA), accept(appB)]);
    expect(results.filter((r) => r === 'accepted')).toHaveLength(1);
    expect(results.filter((r) => r === PG.uniqueViolation)).toHaveLength(1);

    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM application WHERE listing_id = $1 AND status = 'CONDITIONALLY_ACCEPTED'`,
      [listing],
    );
    expect(rows[0]).toEqual({ n: 1 });
  });
});

describe('meeting', () => {
  it('allows only one active meeting per application', async () => {
    await inTx(pool, async (db) => {
      const host = await createHost(db);
      const student = await createStudent(db);
      const application = await createApplication(
        db,
        await createListing(db, host, PUBLISHED),
        student,
      );
      const meeting = {
        application_id: application,
        proposed_by: student,
        starts_at: '2027-01-20T15:00:00Z',
        format: 'IN_PERSON',
      };
      const first = await insert(db, 'meeting', meeting);
      await expectDbError(db, () => insert(db, 'meeting', meeting), {
        code: PG.uniqueViolation,
        constraint: 'meeting_one_active_per_application',
      });
      // Reschedule flow (STATE_MACHINES §3): supersede the old meeting, pointing at the new
      // meeting's pre-generated id, then insert the new one; the FK is checked at commit.
      const nextId = randomUUID();
      await db.query(`UPDATE meeting SET status = 'SUPERSEDED', superseded_by = $2 WHERE id = $1`, [
        first['id'],
        nextId,
      ]);
      await insert(db, 'meeting', { ...meeting, id: nextId, starts_at: '2027-01-21T15:00:00Z' });
      await db.query('SET CONSTRAINTS ALL IMMEDIATE'); // run the deferred FK check now, as COMMIT would
    });
  });

  it('is completed only when both parties confirm it took place', async () => {
    await inTx(pool, async (db) => {
      const host = await createHost(db);
      const student = await createStudent(db);
      const application = await createApplication(
        db,
        await createListing(db, host, PUBLISHED),
        student,
      );
      await expectDbError(
        db,
        () =>
          insert(db, 'meeting', {
            application_id: application,
            proposed_by: host,
            starts_at: '2027-01-20T15:00:00Z',
            format: 'PHONE',
            status: 'COMPLETED',
            student_confirmed_held: true,
          }),
        { code: PG.checkViolation, constraint: 'meeting_completed_confirmed_by_both' },
      );
    });
  });
});
