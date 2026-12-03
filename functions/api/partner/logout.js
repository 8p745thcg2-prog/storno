import { endSession } from '../../_lib/auth.js';
import { json, sameOrigin } from '../../_lib/http.js';

// POST /api/partner/logout – užbaigia Bearer sesiją (be slapukų).
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Draudžiama' }, 403);
  await endSession(request, env);
  return json({ ok: true });
}
