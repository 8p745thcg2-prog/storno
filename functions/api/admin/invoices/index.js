import { requireAdmin } from '../../../_lib/admin-auth.js';
import { json } from '../../../_lib/http.js';

// GET /api/admin/invoices?month=YYYY-MM – automatiškai išrašytų PVM sąskaitų faktūrų ir kreditinių sąskaitų sąrašas.
export async function onRequestGet({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;
  const month = new URL(request.url).searchParams.get('month') || '';
  const hasMonth = /^\d{4}-\d{2}$/.test(month);
  const where = hasMonth ? 'WHERE substr(i.issued_at, 1, 7) = ?' : '';

  const invStmt = env.DB.prepare(
    `SELECT i.id, i.number, i.request_id, i.amount_cents, i.issued_at, i.email_status, i.emailed_at, p.name AS partner_name
       FROM commission_invoices i LEFT JOIN partners p ON p.id = i.partner_id
       ${where} ORDER BY i.issued_at DESC LIMIT 500`
  );
  const { results: invRows = [] } = await (hasMonth ? invStmt.bind(month) : invStmt).all();

  const crWhere = hasMonth ? 'WHERE substr(c.issued_at, 1, 7) = ?' : '';
  const crStmt = env.DB.prepare(
    `SELECT c.id, c.number, c.request_id, c.amount_cents, c.issued_at, c.email_status, c.emailed_at,
            p.name AS partner_name, i.number AS ref_number
       FROM commission_credit_notes c
       LEFT JOIN partners p ON p.id = c.partner_id
       LEFT JOIN commission_invoices i ON i.id = c.invoice_id
       ${crWhere} ORDER BY c.issued_at DESC LIMIT 500`
  );
  const { results: crRows = [] } = await (hasMonth ? crStmt.bind(month) : crStmt).all().catch(() => ({ results: [] }));

  const invoices = [
    ...invRows.map((i) => ({
      id: i.id, kind: 'invoice', number: i.number, refNumber: null, requestId: i.request_id, partnerName: i.partner_name || '',
      amountEur: i.amount_cents / 100, issuedAt: i.issued_at, emailStatus: i.email_status, emailedAt: i.emailed_at,
    })),
    ...crRows.map((c) => ({
      id: c.id, kind: 'credit_note', number: c.number, refNumber: c.ref_number || null, requestId: c.request_id, partnerName: c.partner_name || '',
      amountEur: c.amount_cents / 100, issuedAt: c.issued_at, emailStatus: c.email_status, emailedAt: c.emailed_at,
    })),
  ].sort((a, b) => String(b.issuedAt || '').localeCompare(String(a.issuedAt || '')));

  return json({ invoices });
}
