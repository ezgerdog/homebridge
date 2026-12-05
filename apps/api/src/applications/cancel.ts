import type { Queryable } from '../database/transaction.js';

/**
 * Cancels the open applications of a listing (optionally all but one), their active meetings,
 * and makes their conversations read-only. Used when a listing is removed (STATE_MACHINES §2)
 * and when an agreement is accepted for another applicant (§4). Students are notified.
 */
export async function cancelOpenApplications(
  db: Queryable,
  listingId: string,
  actor: string | null,
  reason: string,
  exceptApplicationId?: string,
): Promise<number> {
  const { rows } = await db.query<{ id: string; student_id: string; status: string }>(
    `WITH open AS (
       SELECT id, student_id, status FROM application
       WHERE listing_id = $1 AND id IS DISTINCT FROM $2::uuid
         AND status IN ('SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_REQUESTED', 'CONDITIONALLY_ACCEPTED')
       FOR UPDATE
     )
     UPDATE application a SET status = 'CANCELLED', decided_at = now(), updated_at = now() FROM open
     WHERE a.id = open.id RETURNING a.id, open.student_id, open.status::text AS status`,
    [listingId, exceptApplicationId ?? null],
  );
  for (const app of rows) {
    await db.query(
      `INSERT INTO status_transition (entity_type, entity_id, from_status, to_status, actor_id, reason)
       VALUES ('APPLICATION', $1, $2, 'CANCELLED', $3, $4)`,
      [app.id, app.status, actor, reason],
    );
    await db.query(
      `UPDATE meeting SET status = 'CANCELLED', updated_at = now()
       WHERE application_id = $1 AND status IN ('PROPOSED', 'CONFIRMED')`,
      [app.id],
    );
    await db.query(
      `UPDATE conversation SET closed_at = now() WHERE application_id = $1 AND closed_at IS NULL`,
      [app.id],
    );
    await db.query(
      `INSERT INTO notification (user_id, type, params, link) VALUES ($1, 'APPLICATION_CANCELLED', $2, $3)`,
      [app.student_id, { reason }, `/applications/${app.id}`],
    );
  }
  return rows.length;
}
