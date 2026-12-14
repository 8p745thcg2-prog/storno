import { requireAdmin } from '../../_lib/admin-auth.js';
import { json } from '../../_lib/http.js';

const ENSURE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS outreach_clicks (
  ref TEXT PRIMARY KEY,
  clicks INTEGER NOT NULL DEFAULT 1,
  first_clicked_at TEXT NOT NULL,
  last_clicked_at TEXT NOT NULL
)`;

// GET /api/admin/clicks – el. laiškų nuorodos paspaudimų sąrašas administratoriaus skydeliui.
export async function onRequestGet({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;

  await env.DB.prepare(ENSURE_TABLE_SQL).run();

  const { results = [] } = await env.DB.prepare(
    `SELECT ref,
            clicks,
            first_clicked_at AS firstClickedAt,
            last_clicked_at AS lastClickedAt
       FROM outreach_clicks
      ORDER BY last_clicked_at DESC
      LIMIT 500`
  ).all();

  const totalClicks = results.reduce((sum, r) => sum + Number(r.clicks || 0), 0);

  return json({
    totalUnique: results.length,
    totalClicks,
    clicks: results,
  });
}
