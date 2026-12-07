import { requireAdmin } from '../../_lib/admin-auth.js';
import { json, readJson, sameOrigin, audit } from '../../_lib/http.js';

// GET /api/admin/reviews – sąrašas visų pateiktų atsiliepimų (platformos ir buhalterių).
export async function onRequestGet({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;
  try {
    const { results = [] } = await env.DB.prepare(
      `SELECT rv.id, rv.request_id, rv.partner_id, rv.kind, rv.rating, rv.comment, rv.author_label, rv.visible, rv.created_at,
              p.name AS partner_name
         FROM reviews rv
         LEFT JOIN partners p ON p.id = rv.partner_id
        ORDER BY rv.created_at DESC
        LIMIT 200`
    ).all();
    return json({
      reviews: results.map((r) => ({
        id: r.id,
        requestId: r.request_id,
        partnerId: r.partner_id,
        partnerName: r.partner_name || null,
        kind: r.kind,
        rating: r.rating,
        comment: r.comment || '',
        authorLabel: r.author_label,
        visible: !!r.visible,
        createdAt: r.created_at,
      })),
    });
  } catch {
    return json({ reviews: [] });
  }
}

// POST /api/admin/reviews { id, visible } – slėpti arba grąžinti atsiliepimą (pvz., gavus kliento prašymą ištrinti).
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Draudžiama' }, 403);
  const { session, error } = await requireAdmin(request, env);
  if (error) return error;
  let body;
  try { body = await readJson(request, 2048); } catch { return json({ error: 'Netinkami duomenys' }, 400); }
  const id = String((body && body.id) || '').trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return json({ error: 'Neteisingas atsiliepimo ID.' }, 400);
  const visible = body && body.visible ? 1 : 0;
  const upd = await env.DB.prepare('UPDATE reviews SET visible = ? WHERE id = ?').bind(visible, id).run();
  if (!upd.meta || !upd.meta.changes) return json({ error: 'Atsiliepimas nerastas.' }, 404);
  await audit(env, {
    actorType: 'admin',
    actorId: session.adminId,
    action: visible ? 'review_shown' : 'review_hidden',
    objectType: 'review',
    objectId: id,
    request,
  });
  return json({ ok: true, id, visible: !!visible });
}
