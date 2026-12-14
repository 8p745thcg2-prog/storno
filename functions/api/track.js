import { json, readJson, sameOrigin } from '../_lib/http.js';

const REF_RE = /^[a-zA-Z0-9_-]{1,80}$/;

const ENSURE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS outreach_clicks (
  ref TEXT PRIMARY KEY,
  clicks INTEGER NOT NULL DEFAULT 1,
  first_clicked_at TEXT NOT NULL,
  last_clicked_at TEXT NOT NULL
)`;

// POST /api/track – fiksuoja el. laiškų nuorodos (?r=...) paspaudimus be slapukų.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false }, 403);

  let body;
  try {
    body = await readJson(request, 2048);
  } catch {
    return json({ ok: false }, 400);
  }

  const ref = typeof body?.r === 'string' ? body.r.trim() : '';
  if (!REF_RE.test(ref)) return json({ ok: false }, 400);

  const now = new Date().toISOString();
  await env.DB.prepare(ENSURE_TABLE_SQL).run();
  await env.DB.prepare(
    `INSERT INTO outreach_clicks (ref, clicks, first_clicked_at, last_clicked_at)
     VALUES (?, 1, ?, ?)
     ON CONFLICT(ref) DO UPDATE SET
       clicks = clicks + 1,
       last_clicked_at = excluded.last_clicked_at`
  ).bind(ref, now, now).run();

  return json({ ok: true });
}
