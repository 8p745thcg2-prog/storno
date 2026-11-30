import { requireAdmin } from '../../_lib/admin-auth.js';
import { calculateCommissionEur } from '../../_lib/pricing.js';
import { json } from '../../_lib/http.js';

// GET /api/admin/overview – Storno platformos suvestinė (buhalteriai, užklausos, 30–100 € komisiniai, 30 d. grąžinimai).
export async function onRequestGet({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;

  const partnersRow = await env.DB.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) AS active,
            SUM(CASE WHEN contract_mode = 'custom_pdf' THEN 1 ELSE 0 END) AS customPdf
       FROM partners`
  ).first();

  const { results: reqs = [] } = await env.DB.prepare(
    'SELECT status, price_eur, commission_eur, refund_status FROM requests'
  ).all();

  let waitingCommissionEur = 0;
  let paidCommissionEur = 0;
  let refundedCommissionEur = 0;
  let refundRequestsCount = 0;
  let waitingCount = 0;
  let paidCount = 0;

  for (const r of reqs) {
    const comm = r.commission_eur != null ? Number(r.commission_eur) : calculateCommissionEur(r.price_eur);
    if (r.status === 'laukia_apmokejimo') {
      waitingCount++;
      waitingCommissionEur += comm;
    } else if (r.status === 'apmoketa' || r.status === 'pasirasyta') {
      paidCount++;
      paidCommissionEur += comm;
    } else if (r.status === 'grazinta') {
      refundedCommissionEur += comm;
    }
    if (r.refund_status === 'requested') refundRequestsCount++;
  }

  return json({
    partners: {
      total: (partnersRow && partnersRow.total) || 0,
      active: (partnersRow && partnersRow.active) || 0,
      customPdf: (partnersRow && partnersRow.customPdf) || 0,
    },
    requests: {
      total: reqs.length,
      waiting: waitingCount,
      paid: paidCount,
      refundRequested: refundRequestsCount,
    },
    commissions: {
      waitingEur: Math.round(waitingCommissionEur * 100) / 100,
      paidEur: Math.round(paidCommissionEur * 100) / 100,
      refundedEur: Math.round(refundedCommissionEur * 100) / 100,
    },
  });
}
