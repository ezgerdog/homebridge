import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, expect, inject } from 'vitest';

export type Db = pg.PoolClient;

/** One pool per test file, closed automatically after the file finishes. */
export function usePool(): pg.Pool {
  const pool = new pg.Pool({ connectionString: inject('databaseUrl'), max: 4 });
  afterAll(() => pool.end());
  return pool;
}

/** Runs `fn` inside a transaction that is always rolled back, so tests never see each other's data. */
export async function inTx<T>(pool: pg.Pool, fn: (db: Db) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    return await fn(db);
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
}

/**
 * Asserts that a statement fails with the given PostgreSQL error code and, optionally,
 * constraint name or message fragment. Runs inside a savepoint so the surrounding
 * transaction stays usable afterwards.
 */
export async function expectDbError(
  db: Db,
  run: () => Promise<unknown>,
  expected: { code: string; constraint?: string; message?: RegExp },
): Promise<void> {
  await db.query('SAVEPOINT expect_error');
  let error: (Error & { code?: string; constraint?: string }) | undefined;
  try {
    await run();
  } catch (e) {
    error = e as Error & { code?: string; constraint?: string };
  }
  await db.query('ROLLBACK TO SAVEPOINT expect_error');
  expect(error, 'expected the statement to fail').toBeDefined();
  expect(error?.code).toBe(expected.code);
  if (expected.constraint) expect(error?.constraint).toBe(expected.constraint);
  if (expected.message) expect(error?.message).toMatch(expected.message);
}

/** PostgreSQL SQLSTATE codes used in the tests. */
export const PG = {
  uniqueViolation: '23505',
  foreignKeyViolation: '23503',
  checkViolation: '23514',
  notNullViolation: '23502',
  exclusionViolation: '23P01',
  restrictViolation: '23001',
  insufficientPrivilege: '42501',
} as const;

// ---------------------------------------------------------------------------
// Fixtures: minimal valid rows. Tests override only the columns they exercise.
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

export async function insert(db: Db, table: string, row: Row): Promise<Row> {
  const keys = Object.keys(row);
  const values = Object.values(row);
  const cols = keys.map((k) => `"${k}"`).join(', ');
  const params = keys.map((_, i) => `$${i + 1}`).join(', ');
  const { rows } = await db.query(
    `INSERT INTO ${table} (${cols}) VALUES (${params}) RETURNING *`,
    values,
  );
  return rows[0] as Row;
}

export async function createUser(
  db: Db,
  role: 'STUDENT' | 'HOST' | 'ADMIN',
  extra: Row = {},
): Promise<string> {
  const row = await insert(db, 'app_user', {
    email: `${role.toLowerCase()}-${randomUUID()}@example.test`,
    password_hash: 'argon2id$test',
    role,
    status: 'ACTIVE',
    email_verified_at: new Date(),
    age_confirmed_at: new Date(),
    is_demo: true,
    ...extra,
  });
  return row['id'] as string;
}

export async function createStudent(db: Db, profile: Row = {}): Promise<string> {
  const id = await createUser(db, 'STUDENT');
  await insert(db, 'student_profile', { user_id: id, display_name: 'Deniz', ...profile });
  return id;
}

export async function createHost(db: Db, profile: Row = {}): Promise<string> {
  const id = await createUser(db, 'HOST');
  await insert(db, 'host_profile', { user_id: id, display_name: 'Ayşe', ...profile });
  return id;
}

export async function createListing(db: Db, hostId: string, extra: Row = {}): Promise<string> {
  const row = await insert(db, 'listing', {
    host_id: hostId,
    title: 'Sunny room in Moda',
    city: 'Istanbul',
    rent_monthly: 7000,
    utilities_included: false,
    utilities_estimate: 500,
    total_monthly_cost: 7500,
    available_from: '2027-01-01',
    ...extra,
  });
  return row['id'] as string;
}

export const PUBLISHED: Row = {
  status: 'PUBLISHED',
  published_at: new Date(),
  public_lat: 40.985,
  public_lng: 29.025,
};

export async function createApplication(
  db: Db,
  listingId: string,
  studentId: string,
  extra: Row = {},
): Promise<string> {
  const row = await insert(db, 'application', {
    listing_id: listingId,
    student_id: studentId,
    status: 'SUBMITTED',
    move_in: '2027-02-01',
    desired_months: 9,
    offered_hours: 4,
    intro_message:
      'Hello! I study computer engineering and I would love to help with the weekly shop.',
    submitted_at: new Date(),
    ...extra,
  });
  return row['id'] as string;
}

/** A student, a host, a published listing and a conditionally accepted application. */
export async function createMatchedPair(db: Db): Promise<{
  studentId: string;
  hostId: string;
  listingId: string;
  applicationId: string;
}> {
  const hostId = await createHost(db);
  const studentId = await createStudent(db);
  const listingId = await createListing(db, hostId, PUBLISHED);
  const applicationId = await createApplication(db, listingId, studentId, {
    status: 'CONDITIONALLY_ACCEPTED',
  });
  return { studentId, hostId, listingId, applicationId };
}

export async function createAgreement(db: Db): Promise<{
  agreementId: string;
  studentId: string;
  hostId: string;
  listingId: string;
  applicationId: string;
}> {
  const pair = await createMatchedPair(db);
  const row = await insert(db, 'agreement', {
    application_id: pair.applicationId,
    listing_id: pair.listingId,
    student_id: pair.studentId,
    host_id: pair.hostId,
  });
  return { agreementId: row['id'] as string, ...pair };
}

export async function addVersion(
  db: Db,
  agreementId: string,
  proposedBy: string,
  versionNumber: number,
  content: Row = { monthlyCost: 7500, agreedAssistanceHours: 3, quietHours: '22:00-07:00' },
): Promise<{ id: string; hash: string }> {
  const row = await insert(db, 'agreement_version', {
    agreement_id: agreementId,
    version_number: versionNumber,
    content: JSON.stringify(content),
    content_hash: '0'.repeat(64), // overwritten by the database trigger
    proposed_by: proposedBy,
  });
  return { id: row['id'] as string, hash: row['content_hash'] as string };
}
