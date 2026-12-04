import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';

/** Absolute path of the Prisma-format migrations folder (works from src/ and dist/). */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../prisma/migrations', import.meta.url));

/**
 * Applies every Prisma-format migration (`<timestamp>_<name>/migration.sql`) in order,
 * each in its own transaction. Intended for throwaway test databases only: it does not
 * record anything in `_prisma_migrations`. Real databases are migrated with
 * `prisma migrate deploy`.
 */
export async function applyMigrations(client: pg.Client): Promise<string[]> {
  const entries = await readdir(MIGRATIONS_DIR, { withFileTypes: true });
  const dirs = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  for (const dir of dirs) {
    const sql = await readFile(join(MIGRATIONS_DIR, dir, 'migration.sql'), 'utf8');
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Migration ${dir} failed`, { cause: error });
    }
  }
  return dirs;
}
