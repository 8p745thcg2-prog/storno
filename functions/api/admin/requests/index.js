import { requireAdmin } from '../../../_lib/admin-auth.js';
import { STATUS_LABELS, REFUND_LABELS, UNLOCKED, unlockStatusLabel, commissionEurForRequest } from '../../../_lib/partner.js';
import { json } from '../../../_lib/http.js';

// GET /api/admin/requests?status=&partner=&refund= – visų užklausų, sutarčių, komisinio (50 % skaičiuoklės sumos) ir 30 d. grąžinimų sąrašas.
export async function onRequestGet({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;
  const url = new URL(request.url);
  const status = url.searchParams.get('status') || '';
  const partner = url.searchParams.get('partner') || '';
  const refund = url.searchParams.get('refund') || '';
  const where = [];
  const args = [];
  if (status && STATUS_LABELS[status]) { where.push('r.status = ?'); args.push(status); }
  if (partner) { where.push('r.partner_id = ?'); args.push(partner); }
  if (refund && REFUND_LABELS[refund]) { where.push('r.refund_status = ?'); args.push(refund); }

  const { results = [] } = await env.DB.prepare(
    `SELECT r.id, r.status, r.summary, r.price_eur, r.commission_eur, r.contract_mode,
            r.refund_status, r.refund_reason, r.refund_requested_at, r.refund_resolved_at, r.refund_deadline_at,
            r.deadline_at, r.created_at, r.updated_at, r.partner_id, p.name AS partner_name, p.created_at AS partner_created_at,
            c.signing_provider, c.client_signed_at, c.partner_signed_at,
            (SELECT status FROM payments pm WHERE pm.request_id = r.id ORDER BY pm.created_at DESC LIMIT 1) AS payment_status,
            (SELECT paid_at FROM payments pm WHERE pm.request_id = r.id AND pm.paid_at IS NOT NULL ORDER BY pm.paid_at DESC LIMIT 1) AS paid_at
       FROM requests r
       LEFT JOIN partners p ON p.id = r.partner_id
       LEFT JOIN contracts c ON c.request_id = r.id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY r.created_at DESC LIMIT 250`
  ).bind(...args).all();

  return json({
    requests: results.map((r) => ({
      id: r.id,
      status: r.status,
      statusLabel: STATUS_LABELS[r.status] || r.status,
      unlocked: UNLOCKED.includes(r.status),
      unlockStatusLabel: unlockStatusLabel(r.status),
      number: JSON.parse(r.summary || '{}').number || '',
      priceEur: r.price_eur,
      commissionEur: commissionEurForRequest(r.price_eur, r.commission_eur, r.partner_created_at),
      contractMode: r.contract_mode || 'standard',
      signingProvider: r.signing_provider || null,
      clientSignedAt: r.client_signed_at || null,
      partnerSignedAt: r.partner_signed_at || null,
      paymentStatus: r.payment_status || 'neapmoketa',
      paidAt: r.paid_at || null,
      refundStatus: r.refund_status || 'none',
      refundStatusLabel: REFUND_LABELS[r.refund_status || 'none'] || r.refund_status,
      refundReason: r.refund_reason || null,
      refundRequestedAt: r.refund_requested_at || null,
      refundResolvedAt: r.refund_resolved_at || null,
      refundDeadlineAt: r.refund_deadline_at || null,
      deadlineAt: r.deadline_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      partnerId: r.partner_id,
      partnerName: r.partner_name,
    })),
  });
}
