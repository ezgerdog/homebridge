import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  addVersion,
  createAgreement,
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
  type Db,
} from './helpers.js';

const pool = usePool();

describe('agreement versions', () => {
  it('computes the content hash in the database, ignoring any client-supplied value', async () => {
    await inTx(pool, async (db) => {
      const a = await createAgreement(db);
      const v = await addVersion(db, a.agreementId, a.hostId, 1);
      const { rows } = await db.query<{ text: string }>(
        'SELECT content::text AS text FROM agreement_version WHERE id = $1',
        [v.id],
      );
      const stored = rows[0]?.text;
      expect(stored).toBeDefined();
      const expected = createHash('sha256')
        .update(stored ?? '', 'utf8')
        .digest('hex');
      expect(v.hash).toBe(expected);
      expect(v.hash).not.toBe('0'.repeat(64));
    });
  });

  it('can never be edited or deleted once written', async () => {
    await inTx(pool, async (db) => {
      const a = await createAgreement(db);
      const v = await addVersion(db, a.agreementId, a.hostId, 1);
      await expectDbError(
        db,
        () =>
          db.query(`UPDATE agreement_version SET content = '{"monthlyCost": 1}' WHERE id = $1`, [
            v.id,
          ]),
        { code: PG.restrictViolation, message: /hb_immutable/ },
      );
      await expectDbError(
        db,
        () => db.query('DELETE FROM agreement_version WHERE id = $1', [v.id]),
        {
          code: PG.restrictViolation,
          message: /hb_immutable/,
        },
      );
    });
  });

  it('enforces the 6-hour assistance cap inside the agreement content', async () => {
    await inTx(pool, async (db) => {
      const a = await createAgreement(db);
      await expectDbError(
        db,
        () => addVersion(db, a.agreementId, a.hostId, 1, { agreedAssistanceHours: 8 }),
        {
          code: PG.checkViolation,
          constraint: 'agreement_version_assistance_cap',
        },
      );
    });
  });
});

describe('agreement acceptance', () => {
  it('binds an acceptance to the exact content hash that was shown', async () => {
    await inTx(pool, async (db) => {
      const a = await createAgreement(db);
      const v = await addVersion(db, a.agreementId, a.hostId, 1);
      await insert(db, 'agreement_acceptance', {
        version_id: v.id,
        content_hash: v.hash,
        user_id: a.hostId,
      });
      await expectDbError(
        db,
        () =>
          insert(db, 'agreement_acceptance', {
            version_id: v.id,
            content_hash: 'f'.repeat(64),
            user_id: a.studentId,
          }),
        { code: PG.foreignKeyViolation },
      );
    });
  });

  it('only the student and the host can accept', async () => {
    await inTx(pool, async (db) => {
      const a = await createAgreement(db);
      const v = await addVersion(db, a.agreementId, a.hostId, 1);
      const stranger = await createStudent(db);
      await expectDbError(
        db,
        () =>
          insert(db, 'agreement_acceptance', {
            version_id: v.id,
            content_hash: v.hash,
            user_id: stranger,
          }),
        { code: PG.insufficientPrivilege, message: /hb_not_party/ },
      );
    });
  });

  it('a version comes into force only after both parties accepted it', async () => {
    await inTx(pool, async (db) => {
      const a = await createAgreement(db);
      const v = await addVersion(db, a.agreementId, a.hostId, 1);
      const setInForce = () =>
        db.query(
          `UPDATE agreement SET status = 'ACCEPTED', in_force_version_id = $2 WHERE id = $1`,
          [a.agreementId, v.id],
        );

      await insert(db, 'agreement_acceptance', {
        version_id: v.id,
        content_hash: v.hash,
        user_id: a.hostId,
      });
      await expectDbError(db, setInForce, {
        code: PG.checkViolation,
        message: /hb_not_mutually_accepted/,
      });

      await insert(db, 'agreement_acceptance', {
        version_id: v.id,
        content_hash: v.hash,
        user_id: a.studentId,
      });
      await setInForce();
    });
  });

  it("cannot put another agreement's version in force", async () => {
    await inTx(pool, async (db) => {
      const a = await createAgreement(db);
      const b = await createAgreement(db);
      const vb = await addVersion(db, b.agreementId, b.hostId, 1);
      await insert(db, 'agreement_acceptance', {
        version_id: vb.id,
        content_hash: vb.hash,
        user_id: b.hostId,
      });
      await insert(db, 'agreement_acceptance', {
        version_id: vb.id,
        content_hash: vb.hash,
        user_id: b.studentId,
      });
      await expectDbError(
        db,
        () =>
          db.query('UPDATE agreement SET in_force_version_id = $2 WHERE id = $1', [
            a.agreementId,
            vb.id,
          ]),
        { code: PG.checkViolation, message: /hb_not_mutually_accepted/ },
      );
    });
  });

  it('an accepted agreement must have a version in force', async () => {
    await inTx(pool, async (db) => {
      const a = await createAgreement(db);
      await expectDbError(
        db,
        () => db.query(`UPDATE agreement SET status = 'ACCEPTED' WHERE id = $1`, [a.agreementId]),
        {
          code: PG.checkViolation,
          constraint: 'agreement_accepted_has_version',
        },
      );
    });
  });

  it('acceptances themselves are immutable', async () => {
    await inTx(pool, async (db) => {
      const a = await createAgreement(db);
      const v = await addVersion(db, a.agreementId, a.hostId, 1);
      const acc = await insert(db, 'agreement_acceptance', {
        version_id: v.id,
        content_hash: v.hash,
        user_id: a.hostId,
      });
      await expectDbError(
        db,
        () => db.query('DELETE FROM agreement_acceptance WHERE id = $1', [acc['id']]),
        {
          code: PG.restrictViolation,
          message: /hb_immutable/,
        },
      );
    });
  });
});

/** Creates an agreement and a stay for it on the given listing (or a new one). */
async function stayFor(
  db: Db,
  dates: { from: string; to: string },
  opts: { listingId?: string; hostId?: string; studentId?: string; status?: string } = {},
) {
  const hostId = opts.hostId ?? (await createHost(db));
  const listingId = opts.listingId ?? (await createListing(db, hostId, PUBLISHED));
  const studentId = opts.studentId ?? (await createStudent(db));
  const applicationId = await createApplication(db, listingId, studentId, { status: 'ACCEPTED' });
  const agreement = await insert(db, 'agreement', {
    application_id: applicationId,
    listing_id: listingId,
    student_id: studentId,
    host_id: hostId,
  });
  return insert(db, 'stay', {
    agreement_id: agreement['id'],
    listing_id: listingId,
    student_id: studentId,
    host_id: hostId,
    move_in_date: dates.from,
    planned_end_date: dates.to,
    status: opts.status ?? 'CONFIRMED',
    ...(opts.status === 'COMPLETED' ? { end_reason: 'NATURAL', ended_on: dates.to } : {}),
  });
}

describe('stay (no double booking)', () => {
  it('rejects overlapping confirmed or active stays for the same room', async () => {
    await inTx(pool, async (db) => {
      const hostId = await createHost(db);
      const listingId = await createListing(db, hostId, PUBLISHED);
      await stayFor(
        db,
        { from: '2027-02-01', to: '2027-11-01' },
        { listingId, hostId, status: 'ACTIVE' },
      );
      await expectDbError(
        db,
        () => stayFor(db, { from: '2027-10-01', to: '2028-06-01' }, { listingId, hostId }),
        {
          code: PG.exclusionViolation,
          constraint: 'stay_no_overlap_per_listing',
        },
      );
    });
  });

  it('allows back-to-back stays (the end date is exclusive)', async () => {
    await inTx(pool, async (db) => {
      const hostId = await createHost(db);
      const listingId = await createListing(db, hostId, PUBLISHED);
      await stayFor(db, { from: '2027-02-01', to: '2027-07-01' }, { listingId, hostId });
      await stayFor(db, { from: '2027-07-01', to: '2027-12-01' }, { listingId, hostId });
    });
  });

  it('ignores cancelled and completed stays when checking overlap', async () => {
    await inTx(pool, async (db) => {
      const hostId = await createHost(db);
      const listingId = await createListing(db, hostId, PUBLISHED);
      await stayFor(
        db,
        { from: '2027-02-01', to: '2027-11-01' },
        { listingId, hostId, status: 'CANCELLED' },
      );
      await stayFor(
        db,
        { from: '2026-02-01', to: '2027-03-01' },
        { listingId, hostId, status: 'COMPLETED' },
      );
      await stayFor(db, { from: '2027-02-01', to: '2027-11-01' }, { listingId, hostId });
    });
  });

  it('prevents one student from committing to two rooms at the same time', async () => {
    await inTx(pool, async (db) => {
      const studentId = await createStudent(db);
      await stayFor(db, { from: '2027-02-01', to: '2027-11-01' }, { studentId });
      await expectDbError(
        db,
        () => stayFor(db, { from: '2027-05-01', to: '2027-09-01' }, { studentId }),
        {
          code: PG.exclusionViolation,
          constraint: 'stay_no_overlap_per_student',
        },
      );
    });
  });

  it('a stay ends after it starts, and completion records why', async () => {
    await inTx(pool, async (db) => {
      await expectDbError(db, () => stayFor(db, { from: '2027-02-01', to: '2027-02-01' }), {
        code: PG.checkViolation,
        constraint: 'stay_dates_order',
      });
      const stay = await stayFor(db, { from: '2027-02-01', to: '2027-11-01' });
      await expectDbError(
        db,
        () => db.query(`UPDATE stay SET status = 'COMPLETED' WHERE id = $1`, [stay['id']]),
        {
          code: PG.checkViolation,
          constraint: 'stay_completed_has_reason',
        },
      );
    });
  });
});
