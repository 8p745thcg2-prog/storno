import { requireAdmin } from '../../_lib/admin-auth.js';
import { json, readJson } from '../../_lib/http.js';

const ENSURE_CLICKS_SQL = `
CREATE TABLE IF NOT EXISTS outreach_clicks (
  ref TEXT PRIMARY KEY,
  clicks INTEGER NOT NULL DEFAULT 1,
  first_clicked_at TEXT NOT NULL,
  last_clicked_at TEXT NOT NULL
)`;

const ENSURE_MAP_SQL = `
CREATE TABLE IF NOT EXISTS outreach_map (
  code TEXT PRIMARY KEY,
  email TEXT NOT NULL
)`;

// GET /api/admin/clicks – el. laiškų nuorodos paspaudimų sąrašas administratoriaus skydeliui.
export async function onRequestGet({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;

  await env.DB.prepare(ENSURE_CLICKS_SQL).run();
  await env.DB.prepare(ENSURE_MAP_SQL).run();

  const { results = [] } = await env.DB.prepare(
    `SELECT c.ref AS ref,
            COALESCE(m.email, c.ref) AS email,
            c.clicks AS clicks,
            c.first_clicked_at AS firstClickedAt,
            c.last_clicked_at AS lastClickedAt
       FROM outreach_clicks c
  LEFT JOIN outreach_map m ON m.code = c.ref
      ORDER BY c.last_clicked_at DESC
      LIMIT 500`
  ).all();

  const mapRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM outreach_map').first();
  const totalClicks = results.reduce((sum, r) => sum + Number(r.clicks || 0), 0);

  return json({
    totalUnique: results.length,
    totalClicks,
    mappedCount: (mapRow && mapRow.cnt) || 0,
    clicks: results,
  });
}

// POST /api/admin/clicks – įkelia trumpų kodų -> el. paštų atitikmenis (tik administratoriui).
export async function onRequestPost({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;

  let body;
  try {
    body = await readJson(request, 256 * 1024);
  } catch {
    return json({ error: 'Netinkami duomenys' }, 400);
  }

  const items = Array.isArray(body?.items) ? body.items : [];
  if (!items.length || items.length > 500) {
    return json({ error: 'Leidžiama iki 500 eilučių per vieną užklausą' }, 400);
  }

  await env.DB.prepare(ENSURE_MAP_SQL).run();

  const stmts = [];
  for (const it of items) {
    const code = typeof it?.code === 'string' ? it.code.trim() : '';
    const email = typeof it?.email === 'string' ? it.email.trim().toLowerCase() : '';
    if (!code || code.length > 40 || !email || !email.includes('@') || email.length > 120) continue;
    stmts.push(
      env.DB.prepare(
        'INSERT INTO outreach_map (code, email) VALUES (?, ?) ON CONFLICT(code) DO UPDATE SET email = excluded.email'
      ).bind(code, email)
    );
  }

  if (stmts.length) {
    await env.DB.batch(stmts);
  }

  return json({ ok: true, saved: stmts.length });
}
