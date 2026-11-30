import { requirePartner, loadRequest, presentRequest, commissionEurForRequest } from '../../../../_lib/partner.js';
import { refundDeadlineIso } from '../../../../_lib/pricing.js';
import { json, notFound, isProduction, audit } from '../../../../_lib/http.js';
import { randomId } from '../../../../_lib/crypto.js';

// POST /api/partner/requests/:id/pay-test – TIK TESTINĖJE APLINKOJE imituoja Paysera patvirtinimą.
export async function onRequestPost({ request, env, params }) {
  if (isProduction(env)) return notFound();
  const { session, error } = await requirePartner(request, env, { write: true });
  if (error) return error;
  const r = await loadRequest(env, params.id, session.partnerId);
  if (!r) return notFound();
  if (r.status !== 'laukia_apmokejimo') return json({ error: 'Šios užklausos apmokėti negalima' }, 409);
  if (r.deadline_at && r.deadline_at < new Date().toISOString()) {
    await env.DB.prepare("UPDATE requests SET status = 'pasibaige_terminas', updated_at = ? WHERE id = ?").bind(new Date().toISOString(), r.id).run();
    return json({ error: 'Terminas pasibaigė' }, 409);
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const commissionEur = commissionEurForRequest(r.price_eur, r.commission_eur);
  const amountCents = Math.round(commissionEur * 100);
  const refundDeadline = refundDeadlineIso(now);

  const upd = await env.DB.prepare(
    "UPDATE requests SET status = 'apmoketa', commission_eur = ?, refund_deadline_at = ?, updated_at = ? WHERE id = ? AND partner_id = ? AND status = 'laukia_apmokejimo'"
  ).bind(commissionEur, refundDeadline, nowIso, r.id, session.partnerId).run();
  if (upd.meta && upd.meta.changes === 0) return json({ error: 'Būsena jau pasikeitė' }, 409);

  await env.DB.prepare(
    "INSERT INTO payments (id, request_id, provider, provider_order_id, amount_cents, status, paid_at) VALUES (?, ?, 'test', ?, ?, 'apmoketa', ?)"
  ).bind(randomId(), r.id, 'TEST-' + randomId(9), amountCents, nowIso).run();
  await audit(env, { actorType: 'provider', action: 'payment_confirmed_test', objectType: 'request', objectId: r.id, request });
  return json(await presentRequest(env, await loadRequest(env, r.id, session.partnerId)));
}
