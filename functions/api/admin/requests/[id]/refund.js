import { requireAdmin } from '../../../../_lib/admin-auth.js';
import { commissionEurForRequest } from '../../../../_lib/partner.js';
import { sendMail, partnerRecipients, refundResolvedPartnerMail } from '../../../../_lib/mail.js';
import { issueCreditNoteForRefund } from '../../../../_lib/invoice.js';
import { json, notFound, readJson, audit } from '../../../../_lib/http.js';

// POST /api/admin/requests/:id/refund { action: 'approve' | 'reject', reason? } – 30 d. komisinio grąžinimo valdymas.
export async function onRequestPost({ request, env, params }) {
  const { session, error } = await requireAdmin(request, env, { write: true });
  if (error) return error;
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(params.id || ''))) return notFound();

  const r = await env.DB.prepare('SELECT r.*, (SELECT created_at FROM partners WHERE id = r.partner_id) AS partner_created_at FROM requests r WHERE r.id = ?').bind(params.id).first();
  if (!r) return notFound();

  let body;
  try { body = await readJson(request, 2048); } catch { return json({ error: 'Netinkami duomenys' }, 400); }
  const action = body && body.action;
  if (action !== 'approve' && action !== 'reject') return json({ error: 'Netinkamas veiksmas (approve arba reject)' }, 400);
  const note = String((body && body.reason) || r.refund_reason || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500);
  const nowIso = new Date().toISOString();

  let creditNote = null;
  if (action === 'approve') {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE requests SET status = 'grazinta', refund_status = 'approved', refund_reason = ?, refund_resolved_at = ?, updated_at = ? WHERE id = ?"
      ).bind(note || 'Patvirtintas 30 d. grąžinimas', nowIso, nowIso, r.id),
      env.DB.prepare(
        "UPDATE payments SET status = 'grazinta', refund_reason = ? WHERE request_id = ? AND status = 'apmoketa'"
      ).bind(note || '30 d. grąžinimas', r.id),
    ]);
    creditNote = await issueCreditNoteForRefund(env, { requestId: r.id, reason: note || '30 d. komisinio grąžinimas' });
  } else {
    await env.DB.prepare(
      "UPDATE requests SET refund_status = 'rejected', refund_reason = ?, refund_resolved_at = ?, updated_at = ? WHERE id = ?"
    ).bind(note || 'Prašymas atmestas', nowIso, nowIso, r.id).run();
  }

  await audit(env, {
    actorType: 'admin',
    actorId: session.adminId,
    action: action === 'approve' ? 'refund_approved' : 'refund_rejected',
    objectType: 'request',
    objectId: r.id,
    request,
  });

  const summary = JSON.parse(r.summary || '{}');
  const origin = new URL(request.url).origin;
  const comm = commissionEurForRequest(r.price_eur, r.commission_eur, r.partner_created_at);
  await sendMail(env, {
    to: await partnerRecipients(env, r.partner_id),
    idempotencyKey: `refund-res-${r.id}-${action}`,
    ...refundResolvedPartnerMail({
      origin,
      requestId: r.id,
      number: summary.number || r.id,
      approved: action === 'approve',
      commissionEur: comm,
      note,
    }),
  }).catch(() => {});

  return json({
    ok: true,
    status: action === 'approve' ? 'grazinta' : r.status,
    refundStatus: action === 'approve' ? 'approved' : 'rejected',
    creditNoteNumber: creditNote && creditNote.ok ? creditNote.number : null,
  });
}
