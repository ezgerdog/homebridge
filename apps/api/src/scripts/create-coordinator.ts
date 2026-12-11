/**
 * Opens a coordinator account (ADR-0014) and prints a one-time link for the coordinator to
 * choose their own password. Nobody else ever knows it.
 *
 *   DATABASE_URL=... WEB_BASE_URL=https://... \
 *     pnpm --filter @homebridge/api coordinator:create -- coordinator@example.org [en|tr]
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { generateToken, hashPassword } from '../auth/crypto.js';

const LINK_DAYS = 7;

async function main(): Promise<void> {
  const [email, locale = 'tr'] = process.argv.slice(2).filter((a) => a !== '--');
  const databaseUrl = process.env['DATABASE_URL'];
  const webBaseUrl = (process.env['WEB_BASE_URL'] ?? '').replace(/\/$/, '');
  if (!email || !databaseUrl || !webBaseUrl || !['en', 'tr'].includes(locale)) {
    process.stderr.write(
      'Usage: DATABASE_URL=... WEB_BASE_URL=... coordinator:create <email> [en|tr]\n',
    );
    process.exit(2);
  }
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const client = await pool.connect();
  const { token, hash } = generateToken();
  try {
    await client.query('BEGIN');
    // Unusable until the coordinator chooses a password from the link.
    const placeholder = await hashPassword(randomBytes(32).toString('base64url'));
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO app_user (email, password_hash, role, locale, status, age_confirmed_at)
       VALUES ($1, $2, 'ADMIN', $3, 'PENDING_EMAIL', now()) RETURNING id`,
      [email, placeholder, locale],
    );
    const id = rows[0]?.id;
    await client.query(
      `INSERT INTO user_admin_role (user_id, role_key) VALUES ($1, 'COORDINATOR')`,
      [id],
    );
    await client.query(
      `INSERT INTO email_token (user_id, purpose, token_hash, expires_at)
       VALUES ($1, 'SET_PASSWORD', $2, now() + make_interval(days => $3))`,
      [id, hash, LINK_DAYS],
    );
    await client.query(
      `INSERT INTO audit_log (action, target_type, target_id, metadata)
       VALUES ('COORDINATOR_CREATED', 'USER', $1, '{"via": "cli"}')`,
      [id],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
  process.stdout.write(
    `Coordinator ${email} created. Valid for ${LINK_DAYS} days, works once:\n` +
      `${webBaseUrl}/${locale}/reset-password?token=${token}&welcome=1\n`,
  );
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
