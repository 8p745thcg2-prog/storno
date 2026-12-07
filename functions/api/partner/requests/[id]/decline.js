import { requirePartner, loadRequest } from '../../../../_lib/partner.js';
import { decryptField } from '../../../../_lib/crypto.js';
import { json, notFound, audit, isProduction } from '../../../../_lib/http.js';
import { sendMail, declinedClientMail, declinedAdminMail } from '../../../../_lib/mail.js';
import { recordPartnerStrikeAndAutoHide } from '../../../../_lib/request-flow.js';

const DEFAULT_ADMIN = 'info@storno.lt';

// POST /api/partner/requests/:id/decline – partneris atsisako kliento (iki apmokėjimo).
// Klientui iš karto išsiunčiamas pranešimas pasirinkti kitą buhalterį, o pasiekus 3 atvejus per 30 d.
// buhalterio profilis automatiškai paslepiamas iš viešo sąrašo.
export async function onRequestPost({ request, env, params }) {
  const { session, error } = await requirePartner(request, env, { write: true });
  if (error) return error;
  const r = await loadRequest(env, params.id, session.partnerId);
  if (!r) return notFound();
  if (r.status !== 'laukia_apmokejimo') return json({ error: 'Šios užklausos atsisakyti negalima' }, 409);

  const now = new Date();
  const upd = await env.DB.prepare(
    "UPDATE requests SET status = 'partneris_atsisake', updated_at = ? WHERE id = ? AND partner_id = ? AND status = 'laukia_apmokejimo'"
  ).bind(now.toISOString(), r.id, session.partnerId).run();
  if (!upd.meta || !upd.meta.changes) return json({ error: 'Šios užklausos atsisakyti negalima' }, 409);

  await audit(env, { actorType: 'partner', actorId: session.userId, action: 'request_declined', objectType: 'request', objectId: r.id, request });

  const origin = new URL(request.url).origin;
  const strike = await recordPartnerStrikeAndAutoHide(env, { partnerId: session.partnerId, now, origin });

  let summary = {};
  try { summary = JSON.parse(r.summary || '{}'); } catch { summary = {}; }
  const number = summary.number || r.id;
  const partnerRow = await env.DB.prepare('SELECT name FROM partners WHERE id = ?').bind(session.partnerId).first();
  const partnerName = (partnerRow && partnerRow.name) || summary.providerName || 'Pasirinktas buhalteris';

  let client = {};
  try { client = r.client_enc ? JSON.parse(await decryptField(env, r.client_enc, `request:${r.id}`)) : {}; } catch { client = {}; }
  const admin = env.ADMIN_EMAIL || DEFAULT_ADMIN;
  const clientMail = declinedClientMail({ origin, partnerName, number });
  const clientTo = isProduction(env) ? client.email : admin;
  if (!isProduction(env)) clientMail.subject = `[TESTAS – laiškas klientui] ${clientMail.subject}`;

  const clientRes = await sendMail(env, {
    to: clientTo,
    idempotencyKey: `declined-client-${r.id}`,
    ...clientMail,
  }).catch(() => ({ ok: false, error: 'send_error' }));
  await audit(env, {
    actorType: 'system',
    action: clientRes.ok ? 'mail_declined_client_ok' : `mail_declined_client_fail:${clientRes.error}`,
    objectType: 'request',
    objectId: r.id,
  }).catch(() => {});

  const adminRes = await sendMail(env, {
    to: admin,
    idempotencyKey: `declined-admin-${r.id}`,
    ...declinedAdminMail({
      origin,
      partnerName,
      number,
      missedCount30d: strike.missedCount30d,
      autoHidden: strike.autoHidden,
    }),
  }).catch(() => ({ ok: false, error: 'send_error' }));
  await audit(env, {
    actorType: 'system',
    action: adminRes.ok ? 'mail_declined_admin_ok' : `mail_declined_admin_fail:${adminRes.error}`,
    objectType: 'request',
    objectId: r.id,
  }).catch(() => {});

  return json({ ok: true, autoHidden: strike.autoHidden });
}
