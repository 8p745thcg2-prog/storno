import { requirePartner, STATUS_LABELS, REFUND_LABELS, UNLOCKED, commissionEurForRequest } from '../../../_lib/partner.js';
import { json } from '../../../_lib/http.js';

// GET /api/partner/requests – tik šio buhalterio užklausos, kurias klientas jau pasirašė; be kliento kontaktų.
export async function onRequestGet({ request, env }) {
  const { session, error } = await requirePartner(request, env);
  if (error) return error;
  const { results } = await env.DB.prepare(
    `SELECT id, status, summary, price_eur, commission_eur, contract_mode, refund_status, refund_deadline_at, deadline_at, created_at,
            (SELECT created_at FROM partners WHERE id = requests.partner_id) AS partner_created_at
       FROM requests
      WHERE partner_id = ? AND status NOT IN ('juodrastis','laukia_kliento_paraso')
        AND EXISTS (SELECT 1 FROM contracts c WHERE c.request_id = requests.id AND c.client_signed_at IS NOT NULL)
      ORDER BY created_at DESC LIMIT 200`
  ).bind(session.partnerId).all();
  return json({
    requests: (results || []).map((r) => ({
      id: r.id,
      status: r.status,
      statusLabel: STATUS_LABELS[r.status] || r.status,
      unlocked: UNLOCKED.includes(r.status),
      summary: JSON.parse(r.summary || '{}'),
      priceEur: r.price_eur,
      commissionEur: commissionEurForRequest(r.price_eur, r.commission_eur, r.partner_created_at),
      contractMode: r.contract_mode || 'standard',
      refundStatus: r.refund_status || 'none',
      refundStatusLabel: REFUND_LABELS[r.refund_status || 'none'] || r.refund_status,
      refundDeadlineAt: r.refund_deadline_at || null,
      deadlineAt: r.deadline_at,
      createdAt: r.created_at,
    })),
  });
}
