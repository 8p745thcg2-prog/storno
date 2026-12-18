import { requireAdmin } from '../../_lib/admin-auth.js';
import { calculateCommissionEur } from '../../_lib/pricing.js';
import { json } from '../../_lib/http.js';

// GET /api/admin/overview – Storno platformos suvestinė (profilių tvirtinimas, užrakintos/atrakintos sutartys, komisiniai, 30 d. grąžinimai).
export async function onRequestGet({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;

  const partnersRow = await env.DB.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN active = 1 AND profile_status = 'published' THEN 1 ELSE 0 END) AS published,
            SUM(CASE WHEN profile_status = 'pending_review' THEN 1 ELSE 0 END) AS pendingReview,
            SUM(CASE WHEN profile_status = 'draft' THEN 1 ELSE 0 END) AS draft,
            SUM(CASE WHEN profile_status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
            SUM(CASE WHEN contract_mode = 'custom_pdf' THEN 1 ELSE 0 END) AS customPdf
       FROM partners`
  ).first();

  const { results: reqs = [] } = await env.DB.prepare(
    `SELECT r.status, r.price_eur, r.commission_eur, r.refund_status, r.created_at, r.updated_at, r.refund_resolved_at,
            (SELECT created_at FROM partners WHERE id = r.partner_id) AS partner_created_at,
            (SELECT pm.paid_at FROM payments pm WHERE pm.request_id = r.id AND pm.paid_at IS NOT NULL ORDER BY pm.paid_at DESC LIMIT 1) AS paid_at
       FROM requests r`
  ).all();

  const round2 = (n) => Math.round(Number(n) * 100) / 100;
  let waitingCommissionEur = 0;
  let paidCommissionEur = 0;
  let refundedCommissionEur = 0;
  let refundRequestsCount = 0;
  let waitingCount = 0;
  let paidCount = 0;

  const monthlyMap = new Map();
  const ensureMonth = (m) => {
    let entry = monthlyMap.get(m);
    if (!entry) {
      entry = { month: m, paidCount: 0, paidEur: 0, waitingCount: 0, waitingEur: 0, refundedCount: 0, refundedEur: 0 };
      monthlyMap.set(m, entry);
    }
    return entry;
  };
  const monthKey = (iso) => {
    const s = String(iso || '');
    return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : null;
  };

  for (const r of reqs) {
    const comm = r.commission_eur != null ? Number(r.commission_eur) : calculateCommissionEur(r.price_eur, r.partner_created_at);
    if (r.status === 'laukia_apmokejimo') {
      waitingCount++;
      waitingCommissionEur += comm;
      const m = monthKey(r.created_at);
      if (m) {
        const bucket = ensureMonth(m);
        bucket.waitingCount++;
        bucket.waitingEur += comm;
      }
    } else if (r.status === 'apmoketa' || r.status === 'pasirasyta') {
      paidCount++;
      paidCommissionEur += comm;
      const m = monthKey(r.paid_at || r.updated_at || r.created_at);
      if (m) {
        const bucket = ensureMonth(m);
        bucket.paidCount++;
        bucket.paidEur += comm;
      }
    } else if (r.status === 'grazinta') {
      refundedCommissionEur += comm;
      const m = monthKey(r.paid_at || r.refund_resolved_at || r.updated_at || r.created_at);
      if (m) {
        const bucket = ensureMonth(m);
        bucket.refundedCount++;
        bucket.refundedEur += comm;
      }
    }
    if (r.refund_status === 'requested') refundRequestsCount++;
  }

  const monthly = [...monthlyMap.values()]
    .sort((a, b) => b.month.localeCompare(a.month))
    .map((m) => ({
      month: m.month,
      paidCount: m.paidCount,
      paidEur: round2(m.paidEur),
      waitingCount: m.waitingCount,
      waitingEur: round2(m.waitingEur),
      refundedCount: m.refundedCount,
      refundedEur: round2(m.refundedEur),
      grossEur: round2(m.paidEur + m.refundedEur),
    }));

  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const currentMonth = monthly.find((m) => m.month === currentMonthKey) || {
    month: currentMonthKey,
    paidCount: 0,
    paidEur: 0,
    waitingCount: 0,
    waitingEur: 0,
    refundedCount: 0,
    refundedEur: 0,
    grossEur: 0,
  };

  const published = (partnersRow && partnersRow.published) || 0;

  return json({
    partners: {
      total: (partnersRow && partnersRow.total) || 0,
      active: published,
      published,
      pendingReview: (partnersRow && partnersRow.pendingReview) || 0,
      draft: (partnersRow && partnersRow.draft) || 0,
      rejected: (partnersRow && partnersRow.rejected) || 0,
      customPdf: (partnersRow && partnersRow.customPdf) || 0,
    },
    requests: {
      total: reqs.length,
      waiting: waitingCount,
      locked: waitingCount,
      paid: paidCount,
      unlocked: paidCount,
      refundRequested: refundRequestsCount,
    },
    commissions: {
      waitingEur: round2(waitingCommissionEur),
      paidEur: round2(paidCommissionEur),
      refundedEur: round2(refundedCommissionEur),
      currentMonth,
      monthly,
    },
  });
}
