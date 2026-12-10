import { requirePartner } from '../../_lib/partner.js';
import { readUploadedImage, savePartnerAvatar, removePartnerAvatar } from '../../_lib/avatar.js';
import { json, audit } from '../../_lib/http.js';

// POST /api/partner/avatar – buhalteris įkelia profilio nuotrauką arba įmonės logotipą (JPG/PNG/WebP, iki 2 MB).
export async function onRequestPost({ request, env }) {
  const { session, error } = await requirePartner(request, env, { write: true });
  if (error) return error;

  const parsed = await readUploadedImage(request);
  if (parsed.error) return json({ error: parsed.error }, parsed.status || 400);

  const saved = await savePartnerAvatar(env, session.partnerId, parsed.bytes);
  if (saved.error) return json({ error: saved.error }, saved.status || 400);

  await audit(env, {
    actorType: 'partner',
    actorId: session.userId,
    action: 'partner_avatar_uploaded',
    objectType: 'partner',
    objectId: session.partnerId,
    request,
  });

  return json(saved, 201);
}

// DELETE /api/partner/avatar – pašalina įkeltą nuotrauką / logotipą.
export async function onRequestDelete({ request, env }) {
  const { session, error } = await requirePartner(request, env, { write: true });
  if (error) return error;

  const res = await removePartnerAvatar(env, session.partnerId);
  if (res.error) return json({ error: res.error }, res.status || 400);

  await audit(env, {
    actorType: 'partner',
    actorId: session.userId,
    action: 'partner_avatar_removed',
    objectType: 'partner',
    objectId: session.partnerId,
    request,
  });

  return json({ ok: true });
}
