import { requireAdmin } from '../../../_lib/admin-auth.js';
import { STATUS_LABELS, REFUND_LABELS, UNLOCKED, unlockStatusLabel, commissionEurForRequest } from '../../../_lib/partner.js';
import { decryptField } from '../../../_lib/crypto.js';
import { json, notFound, audit, isProduction } from '../../../_lib/http.js';

// GET /api/admin/requests/:id – visa informacija, įskaitant kliento duomenis, komisinį, atrakinimo būseną, sutarties tipą ir 30 d. grąžinimą.
export async function onRequestGet({ request, env, params }) {
  const { session, error } = await requireAdmin(request, env);
  if (error) return error;
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(params.id || ''))) return notFound();
  const r = await env.DB.prepare(
    `SELECT r.*, p.name AS partner_name, p.created_at AS partner_created_at,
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
    commissionEur: commissionEurForRequest(r.price_eur, r.commission_eur, r.partner_created_at),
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

// DELETE /api/admin/requests/:id – pašalina testinę užklausą/sutartį ir su ja susijusius įrašus bei R2 failą.
// Apmokėtoms / pasirašytoms sutartims be ?force=1 grąžina 409, kad nebūtų ištrinta netyčia.
export async function onRequestDelete({ request, env, params }) {
  const { session, error } = await requireAdmin(request, env, { write: true });
  if (error) return error;
  const id = String(params.id || '');
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return notFound();
  const existing = await env.DB.prepare('SELECT id, status, summary FROM requests WHERE id = ?').bind(id).first();
  if (!existing) return notFound();

  const url = new URL(request.url);
  const force = url.searchParams.get('force') === '1';

  const payRow = await env.DB.prepare(
    "SELECT COUNT(*) AS paid FROM payments WHERE request_id = ? AND status = 'apmoketa'"
  ).bind(id).first();
  const paidCount = Number((payRow && payRow.paid) || 0);
  const isPaid = existing.status === 'apmoketa' || existing.status === 'pasirasyta' || paidCount > 0;

  if (!force && isPaid) {
    return json({
      error: 'Ši užklausa yra pažymėta kaip apmokėta arba pasirašyta. Patvirtinkite pakartotinai, jei tai testinis įrašas.',
      needsForce: true,
      status: existing.status,
      paidCount,
    }, 409);
  }

  const contractRow = await env.DB.prepare('SELECT id, file_key FROM contracts WHERE request_id = ?').bind(id).first();
  // Sąskaitos faktūros yra apskaitos dokumentai: produkcinėje aplinkoje jų trinti negalima.
  const invoiceRow = await env.DB.prepare('SELECT id, file_key FROM commission_invoices WHERE request_id = ?').bind(id).first();
  const creditRow = await env.DB.prepare('SELECT id, file_key FROM commission_credit_notes WHERE request_id = ?').bind(id).first().catch(() => null);
  if ((invoiceRow || creditRow) && isProduction(env)) {
    return json({ error: 'Užklausa turi išrašytą sąskaitą faktūrą – apskaitos dokumentų trinti negalima.' }, 409);
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM download_tokens WHERE contract_id IN (SELECT id FROM contracts WHERE request_id = ?)').bind(id),
    env.DB.prepare('DELETE FROM reviews WHERE request_id = ?').bind(id),
    env.DB.prepare('DELETE FROM review_invites WHERE request_id = ?').bind(id),
    env.DB.prepare('DELETE FROM commission_credit_notes WHERE request_id = ?').bind(id),
    env.DB.prepare('DELETE FROM commission_invoices WHERE request_id = ?').bind(id),
    env.DB.prepare('DELETE FROM payments WHERE request_id = ?').bind(id),
    env.DB.prepare('DELETE FROM contracts WHERE request_id = ?').bind(id),
    env.DB.prepare('DELETE FROM requests WHERE id = ?').bind(id),
  ]);

  if (env.CONTRACTS && contractRow && contractRow.file_key) {
    await env.CONTRACTS.delete(contractRow.file_key).catch(() => {});
  }

  if (env.CONTRACTS && creditRow) await env.CONTRACTS.delete(creditRow.file_key).catch(() => {});
  if (env.CONTRACTS && invoiceRow) await env.CONTRACTS.delete(invoiceRow.file_key).catch(() => {});

  let num = '';
  try { num = JSON.parse(existing.summary || '{}').number || ''; } catch { num = ''; }
  const label = String(num || id).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
  await audit(env, {
    actorType: 'admin',
    actorId: session.adminId,
    action: `${force ? 'request_deleted_force' : 'request_deleted'}:${label}`,
    objectType: 'request',
    objectId: id,
    request,
  });

  return json({ ok: true, deletedId: id });
}
