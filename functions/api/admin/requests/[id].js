import { requireAdmin } from '../../../_lib/admin-auth.js';
import { STATUS_LABELS, REFUND_LABELS, UNLOCKED, unlockStatusLabel, commissionEurForRequest } from '../../../_lib/partner.js';
import { decryptField } from '../../../_lib/crypto.js';
import { json, notFound, audit } from '../../../_lib/http.js';

// GET /api/admin/requests/:id – visa informacija, įskaitant kliento duomenis, komisinį, atrakinimo būseną, sutarties tipą ir 30 d. grąžinimą.
export async function onRequestGet({ request, env, params }) {
  const { session, error } = await requireAdmin(request, env);
  if (error) return error;
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(params.id || ''))) return notFound();
  const r = await env.DB.prepare(
    `SELECT r.*, p.name AS partner_name,
            c.contract_mode AS c_mode, c.template_name, c.signing_provider, c.client_signed_at, c.partner_signed_at, c.delete_after, c.deleted_at
       FROM requests r LEFT JOIN partners p ON p.id = r.partner_id LEFT JOIN contracts c ON c.request_id = r.id
      WHERE r.id = ?`
  ).bind(params.id).first();
  if (!r) return notFound();
  let client = null;
  try { client = r.client_enc ? JSON.parse(await decryptField(env, r.client_enc, `request:${r.id}`)) : null; } catch { client = null; }
  const { results: payments = [] } = await env.DB.prepare(
    'SELECT provider, provider_order_id, amount_cents, status, refund_reason, paid_at FROM payments WHERE request_id = ? ORDER BY created_at'
  ).bind(r.id).all();
  const { results: log = [] } = await env.DB.prepare(
    "SELECT at, actor_type, action FROM audit_log WHERE object_type = 'request' AND object_id = ? ORDER BY id"
  ).bind(r.id).all();
  await audit(env, { actorType: 'admin', actorId: session.adminId, action: 'admin_view_client', objectType: 'request', objectId: r.id, request });

  return json({
    id: r.id,
    status: r.status,
    statusLabel: STATUS_LABELS[r.status] || r.status,
    unlocked: UNLOCKED.includes(r.status),
    unlockStatusLabel: unlockStatusLabel(r.status),
    summary: JSON.parse(r.summary || '{}'),
    priceEur: r.price_eur,
    commissionEur: commissionEurForRequest(r.price_eur, r.commission_eur),
    contractMode: r.contract_mode || r.c_mode || 'standard',
    refundStatus: r.refund_status || 'none',
    refundStatusLabel: REFUND_LABELS[r.refund_status || 'none'] || r.refund_status,
    refundReason: r.refund_reason || null,
    refundRequestedAt: r.refund_requested_at || null,
    refundResolvedAt: r.refund_resolved_at || null,
    refundDeadlineAt: r.refund_deadline_at || null,
    deadlineAt: r.deadline_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    reminderSentAt: r.reminder_sent_at,
    partnerId: r.partner_id,
    partnerName: r.partner_name,
    client,
    contract: {
      contractMode: r.c_mode || r.contract_mode || 'standard',
      templateName: r.template_name || null,
      signingProvider: r.signing_provider || null,
      clientSignedAt: r.client_signed_at,
      partnerSignedAt: r.partner_signed_at,
      deleteAfter: r.delete_after,
      deletedAt: r.deleted_at,
    },
    payments: payments.map((p) => ({
      provider: p.provider,
      providerOrderId: p.provider_order_id || null,
      amountEur: p.amount_cents / 100,
      status: p.status,
      refundReason: p.refund_reason || null,
      paidAt: p.paid_at,
    })),
    log,
  });
}
