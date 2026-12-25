import { requireAdmin } from '../../../_lib/admin-auth.js';
import { json } from '../../../_lib/http.js';

// GET /api/admin/invoices?month=YYYY-MM – automatiškai išrašytų sąskaitų faktūrų sąrašas.
export async function onRequestGet({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;
  const month = new URL(request.url).searchParams.get('month') || '';
  const where = /^\d{4}-\d{2}$/.test(month) ? 'WHERE substr(i.issued_at, 1, 7) = ?' : '';
  const stmt = env.DB.prepare(
    `SELECT i.id, i.number, i.request_id, i.amount_cents, i.issued_at, i.email_status, i.emailed_at, p.name AS partner_name
       FROM commission_invoices i LEFT JOIN partners p ON p.id = i.partner_id
       ${where} ORDER BY i.issued_at DESC LIMIT 500`
  );
  const { results = [] } = await (where ? stmt.bind(month) : stmt).all();
  return json({
    invoices: results.map((i) => ({
      id: i.id, number: i.number, requestId: i.request_id, partnerName: i.partner_name || '',
      amountEur: i.amount_cents / 100, issuedAt: i.issued_at, emailStatus: i.email_status, emailedAt: i.emailed_at,
    })),
  });
}
