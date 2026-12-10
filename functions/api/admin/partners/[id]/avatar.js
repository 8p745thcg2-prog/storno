import { requireAdmin } from '../../../../_lib/admin-auth.js';
import { readUploadedImage, savePartnerAvatar, removePartnerAvatar } from '../../../../_lib/avatar.js';
import { json, notFound, audit } from '../../../../_lib/http.js';

// POST /api/admin/partners/:id/avatar – administratorius įkelia arba pakeičia buhalterio nuotrauką / logotipą.
export async function onRequestPost({ request, env, params }) {
  const { session, error } = await requireAdmin(request, env, { write: true });
  if (error) return error;
  const id = String(params.id || '');
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return notFound();

  const parsed = await readUploadedImage(request);
  if (parsed.error) return json({ error: parsed.error }, parsed.status || 400);

  const saved = await savePartnerAvatar(env, id, parsed.bytes);
  if (saved.error) return json({ error: saved.error }, saved.status || 400);

  await audit(env, {
    actorType: 'admin',
    actorId: session.adminId,
    action: 'admin_partner_avatar_uploaded',
    objectType: 'partner',
    objectId: id,
    request,
  });

  return json(saved, 201);
}

// DELETE /api/admin/partners/:id/avatar – administratorius pašalina buhalterio nuotrauką / logotipą.
export async function onRequestDelete({ request, env, params }) {
  const { session, error } = await requireAdmin(request, env, { write: true });
  if (error) return error;
  const id = String(params.id || '');
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return notFound();

  const res = await removePartnerAvatar(env, id);
  if (res.error) return json({ error: res.error }, res.status || 400);

  await audit(env, {
    actorType: 'admin',
    actorId: session.adminId,
    action: 'admin_partner_avatar_removed',
    objectType: 'partner',
    objectId: id,
    request,
  });

  return json({ ok: true });
}
