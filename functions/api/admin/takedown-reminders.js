// POST /api/admin/takedown-reminders — cron target (M.3): flags overdue 48 h clocks.
// Returns IDs/timestamps only — no media, no prompt text (repo AUP boundary, Part M).
import { json } from '../../lib/http.js';

export async function onRequestPost({ env }) {
  const now = new Date().toISOString();
  const overdue = await env.DB.prepare(
    "SELECT id, created_at, due_at FROM takedowns WHERE status = 'open' AND due_at <= ?")
    .bind(now).all().catch(() => ({ results: [] }));

  const flagged = [];
  for (const row of overdue.results || []) {
    await env.DB.prepare("UPDATE takedowns SET status = 'flagged' WHERE id = ?").bind(row.id).run();
    flagged.push({ id: row.id, created_at: row.created_at, due_at: row.due_at });
  }
  return json({ checked_at: now, flagged });
}
