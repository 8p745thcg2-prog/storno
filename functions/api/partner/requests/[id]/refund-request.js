import { requirePartner, loadRequest, presentRequest, UNLOCKED, commissionEurForRequest } from '../../../../_lib/partner.js';
import { adminEmails } from '../../../../_lib/admin-auth.js';
import { sendMail, refundRequestedAdminMail } from '../../../../_lib/mail.js';
import { json, notFound, readJson, audit } from '../../../../_lib/http.js';

// POST /api/partner/requests/:id/refund-request – buhalterio prašymas pritaikyti 30 d. komisinio grąžinimo garantiją.
export async function onRequestPost({ request, env, params }) {
  const { session, error } = await requirePartner(request, env, { write: true });
  if (error) return error;

  const r = await loadRequest(env, params.id, session.partnerId);
  if (!r) return notFound();
  if (!UNLOCKED.includes(r.status)) return json({ error: 'Grąžinimo galima prašyti tik už apmokėtą užklausą' }, 409);
  if (r.refund_status && r.refund_status !== 'none') return json({ error: 'Grąžinimo prašymas šiai užklausai jau pateiktas' }, 409);

  const nowIso = new Date().toISOString();
  if (r.refund_deadline_at && r.refund_deadline_at < nowIso) {
    return json({ error: '30 dienų komisinio grąžinimo garantijos terminas jau pasibaigė' }, 409);
  }

  let body;
  try { body = await readJson(request, 2048); } catch { return json({ error: 'Netinkami duomenys' }, 400); }
  const reason = String((body && body.reason) || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500);
  if (reason.length < 5) return json({ error: 'Trumpai nurodykite grąžinimo priežastį (pvz., klientas pasitraukė per 30 d.)' }, 422);

  await env.DB.prepare(
    "UPDATE requests SET refund_status = 'requested', refund_reason = ?, refund_requested_at = ?, updated_at = ? WHERE id = ? AND partner_id = ?"
  ).bind(reason, nowIso, nowIso, r.id, session.partnerId).run();

  await audit(env, { actorType: 'partner', actorId: session.userId, action: 'refund_requested', objectType: 'request', objectId: r.id, request });

  const summary = JSON.parse(r.summary || '{}');
  const comm = commissionEurForRequest(r.price_eur, r.commission_eur);
  await sendMail(env, {
    to: adminEmails(env),
    idempotencyKey: `refund-req-${r.id}`,
    ...refundRequestedAdminMail({
      partnerName: session.partnerName,
      number: summary.number || r.id,
      commissionEur: comm,
      reason,
    }),
  }).catch(() => {});

  return json(await presentRequest(env, await loadRequest(env, r.id, session.partnerId)));
}
