import { json, audit, isProduction } from '../../_lib/http.js';
import { decryptField } from '../../_lib/crypto.js';
import { getOrder, verifyWebhookSignature } from '../../_lib/paysera.js';
import {
  sendMail,
  partnerRecipients,
  paymentPaidMail,
  partnerAcceptedClientMail,
  latePaymentAdminMail,
  latePaymentPartnerMail,
  paymentMismatchAdminMail,
} from '../../_lib/mail.js';
import { issueInvoiceForPayment } from '../../_lib/invoice.js';
import { refundDeadlineIso } from '../../_lib/pricing.js';

const DEFAULT_ADMIN = 'info@storno.lt';

// POST /api/payments/paysera-webhook – Paysera callback_url.
// Tikras patvirtinimas – GET užsakymo būsena su OAuth raktu.
function extractOrderId(body) {
  const order = body && body.order;
  if (!order) return null;
  return order.paysera_order_id || order.order_id || order.id || null;
}

export async function onRequestPost({ request, env }) {
  const raw = await request.text();
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: 'bad body' }, 400); }

  const orderId = extractOrderId(body);

  const sig = request.headers.get('X-Paysera-Signature');
  if (sig) {
    const ok = await verifyWebhookSignature(env, raw, sig).catch(() => false);
    if (!ok) await audit(env, { actorType: 'system', action: 'webhook_bad_signature', objectType: 'order', objectId: orderId, request });
  }

  if (!orderId) return json({ ok: true });

  const pay = await env.DB.prepare(
    'SELECT id, request_id, amount_cents, currency, status FROM payments WHERE provider_order_id = ? AND provider = ?'
  ).bind(orderId, 'paysera').first();
  if (!pay) {
    await audit(env, { actorType: 'system', action: 'webhook_no_payment_row', objectType: 'order', objectId: orderId, request }).catch(() => {});
    return json({ ok: true });
  }
  if (pay.status === 'apmoketa' || pay.status === 'grazinta') return json({ ok: true });

  let order;
  try {
    order = await getOrder(env, orderId);
  } catch (e) {
    console.error('Paysera getOrder klaida', e && e.message);
    await audit(env, { actorType: 'system', action: `webhook_getorder_fail:${String(e && e.message).slice(0, 80)}`, objectType: 'order', objectId: orderId, request }).catch(() => {});
    return json({ ok: false }, 502);
  }

  // Paysera Checkout Modern API visos sumos yra centais (sveikieji skaičiai).
  // Jei yra arbatpinigių (tip_amount), pagal Paysera dokumentaciją jie atimami tikrinant užsakymo sumą.
  const rawPaid = Number(order.amount_paid ?? order.amountPaid ?? 0);
  const tipAmount = Number(order.tip_amount ?? order.tipAmount ?? 0);
  const amountPaid = rawPaid - (Number.isFinite(tipAmount) && tipAmount > 0 ? tipAmount : 0);
  const expectedCurrency = String(pay.currency || 'EUR').toUpperCase();
  const orderCurrency = String(order.currency || expectedCurrency).toUpperCase();
  const origin = new URL(request.url).origin;
  const adminEmail = env.ADMIN_EMAIL || DEFAULT_ADMIN;

  if (order.status === 'paid') {
    if (!Number.isFinite(amountPaid) || amountPaid < pay.amount_cents || orderCurrency !== expectedCurrency) {
      await audit(env, {
        actorType: 'system',
        action: `payment_amount_mismatch:paid=${rawPaid}:expected=${pay.amount_cents}:${orderCurrency}`,
        objectType: 'request',
        objectId: pay.request_id,
      });
      const rInfo = await env.DB.prepare('SELECT summary FROM requests WHERE id = ?').bind(pay.request_id).first();
      const summary = (() => { try { return JSON.parse((rInfo && rInfo.summary) || '{}'); } catch { return {}; } })();
      await sendMail(env, {
        to: adminEmail,
        idempotencyKey: `pay-mismatch-${pay.id}`,
        ...paymentMismatchAdminMail({
          origin,
          number: summary.number || pay.request_id,
          orderId,
          paidRaw: rawPaid,
          expectedCents: pay.amount_cents,
          currency: orderCurrency,
        }),
      }).catch(() => {});
      return json({ ok: true });
    }

    const nowDate = new Date();
    const now = nowDate.toISOString();
    const refundDeadline = refundDeadlineIso(nowDate);
    await env.DB.prepare("UPDATE payments SET status = 'apmoketa', paid_at = ? WHERE id = ?").bind(now, pay.id).run();
    const claim = await env.DB.prepare(
      "UPDATE requests SET status = 'apmoketa', refund_deadline_at = ?, updated_at = ? WHERE id = ? AND status = 'laukia_apmokejimo'"
    ).bind(refundDeadline, now, pay.request_id).run();
    await audit(env, { actorType: 'system', action: 'payment_paid', objectType: 'request', objectId: pay.request_id });

    const r = await env.DB.prepare(
      `SELECT r.status, r.partner_id, r.summary, r.client_enc, r.refund_status, p.name AS partner_name, p.phone AS partner_phone
         FROM requests r LEFT JOIN partners p ON p.id = r.partner_id
        WHERE r.id = ?`
    ).bind(pay.request_id).first();
    const summary = (() => { try { return JSON.parse((r && r.summary) || '{}'); } catch { return {}; } })();
    const number = summary.number || pay.request_id;

    if (claim.meta && claim.meta.changes) {
      const partnerEmails = await partnerRecipients(env, r.partner_id);
      const sent = await sendMail(env, {
        to: partnerEmails,
        idempotencyKey: `payment-paid-${pay.request_id}`,
        ...paymentPaidMail({ origin, requestId: pay.request_id, summary }),
      });
      await audit(env, { actorType: 'system', action: sent.ok ? 'mail_payment_paid_ok' : `mail_payment_paid_fail:${sent.error}`, objectType: 'request', objectId: pay.request_id });

      // Automatinė sąskaita faktūra už komisinį (PDF su logotipu; siunčiama buhalteriui ir saugoma admin paskyroje).
      await issueInvoiceForPayment(env, { requestId: pay.request_id, paymentId: pay.id, amountCents: pay.amount_cents, paidAt: now, origin });

      // Informuojame klientą, kad pasirinktas buhalteris priėmė užsakymą, ir pateikiame buhalterio kontaktus.
      let client = {};
      try { client = r.client_enc ? JSON.parse(await decryptField(env, r.client_enc, `request:${pay.request_id}`)) : {}; } catch { client = {}; }
      const clientMail = partnerAcceptedClientMail({
        partnerName: r.partner_name || summary.providerName || 'Pasirinktas buhalteris',
        number,
        partnerEmail: partnerEmails[0] || '',
        partnerPhone: r.partner_phone || '',
      });
      const clientTo = isProduction(env) ? client.email : adminEmail;
      if (!isProduction(env)) clientMail.subject = `[TESTAS – laiškas klientui] ${clientMail.subject}`;
      if (clientTo) {
        const cSent = await sendMail(env, {
          to: clientTo,
          idempotencyKey: `client-accepted-${pay.request_id}`,
          ...clientMail,
        }).catch(() => ({ ok: false, error: 'send_error' }));
        await audit(env, {
          actorType: 'system',
          action: cSent.ok ? 'mail_client_accepted_ok' : `mail_client_accepted_fail:${cSent.error}`,
          objectType: 'request',
          objectId: pay.request_id,
        }).catch(() => {});
      }
    } else if (r && r.status !== 'apmoketa' && r.status !== 'pasirasyta') {
      // Mokėjimas gautas po atsakymo termino (arba kai užklausa jau uždaryta/atšaukta):
      // kliento duomenų neatrakiname, pažymime grąžinimui ir skubiai pranešame administratorei bei buhalteriui.
      const lateNote = `Komisinis apmokėtas po termino (${r.status}) – reikalingas grąžinimas per Paysera (užsakymas ${orderId})`;
      await env.DB.batch([
        env.DB.prepare('UPDATE payments SET refund_reason = ? WHERE id = ?').bind(lateNote, pay.id),
        env.DB.prepare(
          `UPDATE requests
              SET refund_status = CASE WHEN refund_status = 'none' THEN 'requested' ELSE refund_status END,
                  refund_reason = COALESCE(NULLIF(refund_reason, ''), ?),
                  refund_requested_at = COALESCE(refund_requested_at, ?),
                  updated_at = ?
            WHERE id = ?`
        ).bind(lateNote, now, now, pay.request_id),
      ]);
      await audit(env, { actorType: 'system', action: `payment_paid_late:${r.status}`, objectType: 'request', objectId: pay.request_id });

      const amountEur = Math.round(amountPaid) / 100;
      const partnerName = r.partner_name || summary.providerName || 'Buhalteris';
      const adminRes = await sendMail(env, {
        to: adminEmail,
        idempotencyKey: `late-pay-admin-${pay.id}`,
        ...latePaymentAdminMail({ origin, partnerName, number, amountEur, orderId, requestStatus: r.status }),
      });
      await audit(env, { actorType: 'system', action: adminRes.ok ? 'mail_late_payment_admin_ok' : `mail_late_payment_admin_fail:${adminRes.error}`, objectType: 'request', objectId: pay.request_id });

      const partnerRes = await sendMail(env, {
        to: await partnerRecipients(env, r.partner_id),
        idempotencyKey: `late-pay-partner-${pay.id}`,
        ...latePaymentPartnerMail({ origin, requestId: pay.request_id, number, amountEur }),
      });
      await audit(env, { actorType: 'system', action: partnerRes.ok ? 'mail_late_payment_partner_ok' : `mail_late_payment_partner_fail:${partnerRes.error}`, objectType: 'request', objectId: pay.request_id });
    }
  } else if (order.status === 'canceled' || order.status === 'cancelled' || order.status === 'closed') {
    await env.DB.prepare("UPDATE payments SET status = 'nepavyko' WHERE id = ?").bind(pay.id).run();
    await audit(env, { actorType: 'system', action: `payment_failed:${order.status}`, objectType: 'request', objectId: pay.request_id });
  }

  return json({ ok: true });
}
