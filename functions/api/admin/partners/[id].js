import { requireAdmin } from '../../../_lib/admin-auth.js';
import { json, notFound, readJson, audit } from '../../../_lib/http.js';
import { validatePartner, syncUsers } from '../../../_lib/partner-admin.js';
import { sanitizePricing } from '../../../_lib/pricing.js';
import { preserveAvatarMeta } from '../../../_lib/avatar.js';

const VALID_PROFILE_STATUSES = ['draft', 'pending_review', 'published', 'rejected'];

// POST /api/admin/partners/:id – atnaujina buhalterio profilį, kainodarą, sutarties tipą, tvirtinimo būseną ir naudotojus.
export async function onRequestPost({ request, env, params }) {
  const { session, error } = await requireAdmin(request, env, { write: true });
  if (error) return error;
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(String(params.id || ''))) return notFound();
  const existing = await env.DB.prepare('SELECT * FROM partners WHERE id = ?').bind(params.id).first();
  if (!existing) return notFound();

  let body;
  try { body = await readJson(request, 32 * 1024); } catch { return json({ error: 'Netinkami duomenys' }, 400); }
  const existingProfile = (() => { try { return JSON.parse(existing.profile || '{}'); } catch { return {}; } })();
  const v = validatePartner({
    ...body,
    legalForm: body.legalForm ?? existing.legal_form,
    vatCode: body.vatCode ?? existing.vat_code,
    address: body.address ?? existing.address,
    representative: body.representative ?? existing.representative,
    position: body.position ?? existing.position,
    basis: body.basis ?? existing.basis,
    phone: body.phone ?? existing.phone,
    bankAccount: body.bankAccount ?? existing.bank_account,
    contractMode: body.contractMode ?? existing.contract_mode,
    profile: body.profile !== undefined ? { ...existingProfile, ...body.profile } : existingProfile,
    pricing: body.pricing !== undefined ? body.pricing : JSON.parse(existing.pricing || '{}'),
  });
  if (!v.ok) return json({ error: 'Patikrinkite laukus', fields: v.errors }, 422);

  const d = v.data;
  if (existingProfile.termsAcceptedAt) d.profile.termsAcceptedAt = existingProfile.termsAcceptedAt;
  if (existingProfile.termsVersion) d.profile.termsVersion = existingProfile.termsVersion;
  preserveAvatarMeta(existingProfile, d.profile);
  const currentStatus = existing.profile_status || (existing.active ? 'published' : 'draft');
  let nextStatus = currentStatus;
  if (VALID_PROFILE_STATUSES.includes(body.profileStatus)) {
    nextStatus = body.profileStatus;
  } else if (body.active !== undefined) {
    nextStatus = d.active ? 'published' : (currentStatus === 'published' ? 'pending_review' : currentStatus);
  }
  const nextActive = nextStatus === 'published' ? 1 : 0;
  const reviewedAt = nextStatus !== currentStatus ? new Date().toISOString() : existing.reviewed_at;

  await env.DB.prepare(
    `UPDATE partners
        SET name = ?, legal_form = ?, company_code = ?, vat_code = ?, address = ?,
            representative = ?, position = ?, basis = ?, phone = ?, bank_account = ?,
            notify_emails = ?, profile = ?, pricing = ?, contract_mode = ?,
            active = ?, profile_status = ?, reviewed_at = ?
      WHERE id = ?`
  ).bind(
    d.name, d.legalForm, d.companyCode || null, d.vatCode || null, d.address || null,
    d.representative || null, d.position || null, d.basis || null, d.phone || null, d.bankAccount || null,
    JSON.stringify(d.notifyEmails), JSON.stringify(d.profile), JSON.stringify(d.pricing || sanitizePricing({})),
    d.contractMode, nextActive, nextStatus, reviewedAt || null, params.id
  ).run();

  if (body.userEmails !== undefined) {
    const u = await syncUsers(env, params.id, d.userEmails);
    if (u.error) {
      await audit(env, { actorType: 'admin', actorId: session.adminId, action: 'partner_updated', objectType: 'partner', objectId: params.id, request });
      return json({ ok: true, profileStatus: nextStatus, warning: u.error });
    }
  }
  await audit(env, { actorType: 'admin', actorId: session.adminId, action: 'partner_updated', objectType: 'partner', objectId: params.id, request });
  return json({ ok: true, profileStatus: nextStatus });
}

// DELETE /api/admin/partners/:id – pašalina buhalterio profilį (pvz., testinį ar nebaigtą registraciją).
// Jei profilis turi susietų užklausų / sąskaitų, be ?force=1 grąžina 409, kad nebūtų ištrintas netyčia.
export async function onRequestDelete({ request, env, params }) {
  const { session, error } = await requireAdmin(request, env, { write: true });
  if (error) return error;
  const id = String(params.id || '');
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return notFound();
  const existing = await env.DB.prepare('SELECT id, name, profile, template_key FROM partners WHERE id = ?').bind(id).first();
  if (!existing) return notFound();

  const url = new URL(request.url);
  const force = url.searchParams.get('force') === '1';

  const reqCounts = await env.DB.prepare(
    "SELECT COUNT(*) AS total, SUM(CASE WHEN status IN ('apmoketa','pasirasyta') THEN 1 ELSE 0 END) AS paid FROM requests WHERE partner_id = ?"
  ).bind(id).first();
  const invCounts = await env.DB.prepare(
    'SELECT COUNT(*) AS total FROM invoices WHERE partner_id = ?'
  ).bind(id).first();

  const requestCount = Number((reqCounts && reqCounts.total) || 0);
  const paidCount = Number((reqCounts && reqCounts.paid) || 0);
  const invoiceCount = Number((invCounts && invCounts.total) || 0);

  if (!force && (requestCount > 0 || invoiceCount > 0)) {
    return json({
      error: `Šis profilis turi susietų įrašų (užklausų: ${requestCount}${paidCount > 0 ? `, iš jų apmokėtų: ${paidCount}` : ''}${invoiceCount > 0 ? `, sąskaitų: ${invoiceCount}` : ''}). Patvirtinkite pakartotinai, jei tikrai norite ištrinti.`,
      needsForce: true,
      requestCount,
      paidCount,
      invoiceCount,
    }, 409);
  }

  let existingProfile = {};
  try { existingProfile = JSON.parse(existing.profile || '{}'); } catch { existingProfile = {}; }

  const stmts = [
    env.DB.prepare("DELETE FROM sessions WHERE role = 'partner' AND user_id IN (SELECT id FROM partner_users WHERE partner_id = ?)").bind(id),
    env.DB.prepare('DELETE FROM login_codes WHERE email IN (SELECT email FROM partner_users WHERE partner_id = ?)').bind(id),
    env.DB.prepare('UPDATE requests SET partner_id = NULL WHERE partner_id = ?').bind(id),
    env.DB.prepare("DELETE FROM reviews WHERE partner_id = ? AND kind = 'partner'").bind(id),
    env.DB.prepare('UPDATE reviews SET partner_id = NULL WHERE partner_id = ?').bind(id),
    env.DB.prepare('UPDATE review_invites SET partner_id = NULL WHERE partner_id = ?').bind(id),
    env.DB.prepare('DELETE FROM invoices WHERE partner_id = ?').bind(id),
    env.DB.prepare('DELETE FROM commission_credit_notes WHERE partner_id = ?').bind(id),
    env.DB.prepare('DELETE FROM commission_invoices WHERE partner_id = ?').bind(id),
    env.DB.prepare('DELETE FROM partner_users WHERE partner_id = ?').bind(id),
    env.DB.prepare('DELETE FROM partners WHERE id = ?').bind(id),
  ];
  await env.DB.batch(stmts);

  if (env.CONTRACTS) {
    if (existing.template_key) await env.CONTRACTS.delete(existing.template_key).catch(() => {});
    if (existingProfile.avatarKey) await env.CONTRACTS.delete(existingProfile.avatarKey).catch(() => {});
  }

  const label = String(existing.name || id).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
  await audit(env, {
    actorType: 'admin',
    actorId: session.adminId,
    action: `${force ? 'partner_deleted_force' : 'partner_deleted'}:${label}`,
    objectType: 'partner',
    objectId: id,
    request,
  });

  return json({ ok: true, deletedId: id });
}
