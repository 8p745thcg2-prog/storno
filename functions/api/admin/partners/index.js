import { requireAdmin } from '../../../_lib/admin-auth.js';
import { PROFILE_STATUS_LABELS } from '../../../_lib/partner.js';
import { randomId } from '../../../_lib/crypto.js';
import { json, readJson, audit } from '../../../_lib/http.js';
import { validatePartner, syncUsers, normalizeLegalForms } from '../../../_lib/partner-admin.js';
import { sanitizePricing } from '../../../_lib/pricing.js';
import { avatarUrlFor } from '../../../_lib/avatar.js';
import { failsLastDay } from '../../../_lib/auth.js';

const VALID_PROFILE_STATUSES = ['draft', 'pending_review', 'published', 'rejected'];

// GET /api/admin/partners – visų Storno buhalterių / įmonių sąrašas su kainodara, sutarties tipu, tvirtinimo būsena ir statistika.
export async function onRequestGet({ request, env }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;
  const url = new URL(request.url);
  const profileStatusFilter = url.searchParams.get('profileStatus') || '';
  const where = [];
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const bindArgs = [since];
  if (profileStatusFilter && VALID_PROFILE_STATUSES.includes(profileStatusFilter)) {
    where.push('p.profile_status = ?');
    bindArgs.push(profileStatusFilter);
  }
  const { results = [] } = await env.DB.prepare(
    `SELECT p.id, p.name, p.legal_form, p.company_code, p.vat_code, p.address, p.representative, p.position, p.basis,
            p.phone, p.bank_account, p.notify_emails, p.profile, p.pricing, p.contract_mode,
            p.template_name, p.template_sha256, p.active, p.profile_status, p.review_submitted_at, p.reviewed_at, p.review_note, p.created_at,
            (SELECT COUNT(*) FROM requests r WHERE r.partner_id = p.id AND r.status = 'pasibaige_terminas' AND r.updated_at > ?) AS late30,
            (SELECT COUNT(*) FROM requests r WHERE r.partner_id = p.id AND r.status = 'laukia_apmokejimo') AS waiting,
            (SELECT COUNT(*) FROM requests r WHERE r.partner_id = p.id AND r.status IN ('apmoketa','pasirasyta')) AS won
       FROM partners p
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY CASE p.profile_status WHEN 'pending_review' THEN 0 WHEN 'draft' THEN 1 WHEN 'rejected' THEN 2 ELSE 3 END, p.name`
  ).bind(...bindArgs).all();
  const { results: users = [] } = await env.DB.prepare('SELECT id, partner_id, email, last_login_at, locked_until FROM partner_users ORDER BY email').all();
  const now = new Date().toISOString();
  for (const u of users) {
    u.locked = !!(u.locked_until && u.locked_until > now) || (await failsLastDay(env, 'partner', u.id)) >= 15;
  }
  return json({
    partners: results.map((p) => {
      let profile = {};
      let pricing = {};
      try { profile = JSON.parse(p.profile || '{}'); } catch { profile = {}; }
      try { pricing = JSON.parse(p.pricing || '{}'); } catch { pricing = {}; }
      const profileStatus = p.profile_status || (p.active ? 'published' : 'draft');
      const servedLegalForms = normalizeLegalForms(profile.legalForms);
      return {
        id: p.id,
        name: p.name,
        legalForm: p.legal_form || 'UAB',
        companyCode: p.company_code || '',
        vatCode: p.vat_code || '',
        address: p.address || '',
        representative: p.representative || '',
        position: p.position || '',
        basis: p.basis || '',
        phone: p.phone || '',
        bankAccount: p.bank_account || '',
        notifyEmails: JSON.parse(p.notify_emails || '[]'),
        profile,
        avatarUrl: avatarUrlFor(p.id, profile),
        pricing: sanitizePricing(pricing, { servedLegalForms }),
        contractMode: p.contract_mode === 'custom_pdf' ? 'custom_pdf' : 'standard',
        templateName: p.template_name || null,
        templateSha256: p.template_sha256 || null,
        active: !!(p.active && profileStatus === 'published'),
        profileStatus,
        profileStatusLabel: PROFILE_STATUS_LABELS[profileStatus] || profileStatus,
        reviewSubmittedAt: p.review_submitted_at || null,
        reviewedAt: p.reviewed_at || null,
        reviewNote: p.review_note || null,
        late30: p.late30,
        waiting: p.waiting,
        won: p.won,
        users: users.filter((u) => u.partner_id === p.id).map((u) => ({ email: u.email, lastLoginAt: u.last_login_at, locked: u.locked })),
      };
    }),
  });
}

// POST /api/admin/partners – naujas buhalteris / buhalterinė įmonė.
export async function onRequestPost({ request, env }) {
  const { session, error } = await requireAdmin(request, env, { write: true });
  if (error) return error;
  let body;
  try { body = await readJson(request, 32 * 1024); } catch { return json({ error: 'Netinkami duomenys' }, 400); }
  const v = validatePartner(body);
  if (!v.ok) return json({ error: 'Patikrinkite laukus', fields: v.errors }, 422);
  const id = randomId(12);
  const d = v.data;
  const requestedStatus = VALID_PROFILE_STATUSES.includes(body.profileStatus)
    ? body.profileStatus
    : (d.active ? 'published' : 'pending_review');
  const active = requestedStatus === 'published' ? 1 : 0;
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO partners
      (id, name, legal_form, company_code, vat_code, address, representative, position, basis, phone, bank_account,
       notify_emails, profile, pricing, contract_mode, active, profile_status, reviewed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id, d.name, d.legalForm, d.companyCode || null, d.vatCode || null, d.address || null,
    d.representative || null, d.position || null, d.basis || null, d.phone || null, d.bankAccount || null,
    JSON.stringify(d.notifyEmails), JSON.stringify(d.profile), JSON.stringify(d.pricing || sanitizePricing({})),
    d.contractMode, active, requestedStatus, active ? nowIso : null
  ).run();
  const u = await syncUsers(env, id, d.userEmails);
  await audit(env, { actorType: 'admin', actorId: session.adminId, action: 'partner_created', objectType: 'partner', objectId: id, request });
  if (u.error) return json({ id, profileStatus: requestedStatus, warning: u.error }, 201);
  return json({ id, profileStatus: requestedStatus }, 201);
}
