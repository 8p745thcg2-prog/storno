import { endAdminSession } from '../../_lib/admin-auth.js';
import { json, sameOrigin } from '../../_lib/http.js';

// POST /api/admin/logout – užbaigia Bearer sesiją (be slapukų).
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Draudžiama' }, 403);
  await endAdminSession(request, env);
  return json({ ok: true });
}
