import { requireAdmin } from '../../../_lib/admin-auth.js';
import { PROFILE_STATUS_LABELS } from '../../../_lib/partner.js';
import { randomId } from '../../../_lib/crypto.js';
import { json, readJson, audit } from '../../../_lib/http.js';
import { validatePartner, syncUsers, normalizeLegalForms } from '../../../_lib/partner-admin.js';
import { sanitizePricing, getPartnerCommissionPromo, isLegacyCommissionPartner } from '../../../_lib/pricing.js';
import { avatarUrlFor } from '../../../_lib/avatar.js';
import { failsLastDay } from '../../../_lib/auth.js';

const VALID_PROFILE_STATUSES = ['draft', 'pending_review', 'published', 'rejected'];

const ACTIVITY_LABELS = {
  partner_profile_updated: 'Atnaujino profilį arba kainodarą',
  partner_submitted_for_review: 'Pateikė profilį patvirtinimui',
  partner_template_uploaded: 'Įkėlė sutarties PDF',
  partner_avatar_uploaded: 'Įkėlė profilio nuotrauką',
  partner_avatar_deleted: 'Pašalino profilio nuotrauką',
  partner_published: 'Administratorius patvirtino profilį',
  partner_rejected: 'Administratorius grąžino pataisymams',
  partner_unpublished: 'Administratorius paslėpė profilį',
  partner_updated: 'Administratorius redagavo profilį',
  partner_created: 'Profilį sukūrė administratorius',
  login_code_sent: 'Paprašė prisijungimo kodo',
  login_ok: 'Prisijungė prie paskyros',
  login_fail: 'Neteisingas prisijungimo kodas',
};

function activityLabel(action) {
  const a = String(action || '');
  if (a.startsWith('partner_registered')) return 'Užsiregistravo platformoje';
  if (ACTIVITY_LABELS[a]) return ACTIVITY_LABELS[a];
  return a;
}

function computePartnerCompletion(p, profile, rawPricing, avatarUrl) {
  const filled = (x) => String(x == null ? '' : x).trim() !== '';
  const list = (x) => Array.isArray(x) && x.some(filled);
  const pos = (x) => x !== null && x !== undefined && x !== '' && Number(x) > 0;
  const missing = [];

  const detailChecks = [
    [filled(p.name), 'Pavadinimas / vardas'],
    [filled(p.company_code), 'Įmonės kodas / IV pažymos Nr.'],
    [filled(p.address), 'Adresas'],
    [filled(p.representative), 'Atstovas'],
    [filled(p.position), 'Pareigos'],
    [filled(p.basis), 'Veikimo pagrindas'],
    [filled(p.phone), 'Telefonas'],
  ];
  let detFilled = 0;
  for (const [ok, label] of detailChecks) {
    if (ok) detFilled++;
    else missing.push(label);
  }

  const pf = profile && typeof profile === 'object' ? profile : {};
  const servedForms = normalizeLegalForms(pf.legalForms);
  const profileChecks = [
    [filled(pf.tag), 'Specializacijos žyma'],
    [list(pf.software), 'Apskaitos programos'],
    [servedForms.length > 0, 'Aptarnaujamos formos'],
    [filled(pf.desc), 'Trumpas aprašymas'],
    [filled(pf.summary), 'Išsamus aprašymas'],
    [list(pf.features), 'Pagrindinės stiprybės'],
  ];
  let profFilled = 0;
  for (const [ok, label] of profileChecks) {
    if (ok) profFilled++;
    else missing.push(label);
  }

  const pr = rawPricing && typeof rawPricing === 'object' ? rawPricing : {};
  const rbf = pr.baseByForm && typeof pr.baseByForm === 'object' ? pr.baseByForm : {};
  const rt = pr.rates && typeof pr.rates === 'object' ? pr.rates : {};
  const formsToCheck = servedForms.length ? servedForms : ['Individuali veikla', 'MB', 'UAB', 'IĮ', 'VšĮ'];
  const formMap = [
    ['Individuali veikla', 'iv'],
    ['MB', 'mb'],
    ['UAB', 'uab'],
    ['IĮ', 'ii'],
    ['VšĮ', 'vsi'],
  ].filter(([formName]) => formsToCheck.includes(formName));

  const baseOk = pos(pr.minimum) &&
    formMap.length > 0 &&
    formMap.every(([, k]) => pos(rbf[`${k}_no_vat`]) && (pr.vatMode !== 'by_form' || pos(rbf[`${k}_vat`]))) &&
    (pr.vatMode === 'percent' ? pos(pr.vatPercent) : pr.vatMode === 'by_form' ? true : (pr.vatAddon != null && pr.vatAddon !== '' && Number(pr.vatAddon) >= 0));

  const opsOk = (pr.model === 'package' && pr.includedMode === 'combined'
    ? pos(rt.extraOp)
    : (pos(rt.purchaseInvoice) && pos(rt.saleInvoice) && pos(rt.bankImport) && pos(rt.bankPdf))) &&
    pos(rt.employee) &&
    (!formsToCheck.includes('MB') || pos(rt.paidMember)) &&
    pos(rt.hourly);

  let priceFilled = 0;
  if (baseOk) priceFilled++;
  else missing.push('Kainodara: bazinės kainos');
  if (opsOk) priceFilled++;
  else missing.push('Kainodara: operacijų ir valandinis įkainis');

  const isCustomPdf = p.contract_mode === 'custom_pdf';
  const contractOk = !isCustomPdf || filled(p.template_name);
  if (!contractOk) missing.push('Sutarties PDF dokumentas');

  const total = detailChecks.length + profileChecks.length + 2 + (isCustomPdf ? 1 : 0);
  const done = detFilled + profFilled + priceFilled + (isCustomPdf && contractOk ? 1 : 0);
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  return {
    filled: done,
    total,
    percent,
    missing,
    hasAvatar: Boolean(avatarUrl),
    sections: {
      details: { filled: detFilled, total: detailChecks.length },
      profile: { filled: profFilled, total: profileChecks.length },
      pricing: { filled: priceFilled, total: 2 },
      contract: { required: isCustomPdf, ok: contractOk },
    },
  };
}

// GET /api/admin/partners – visų Storno buhalterių / įmonių sąrašas su kainodara, sutarties tipu, tvirtinimo būsena, užpildymu ir veikla.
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
            (SELECT COUNT(*) FROM requests r WHERE r.partner_id = p.id AND r.status IN ('apmoketa','pasirasyta')) AS won,
            (SELECT COUNT(*) FROM requests r WHERE r.partner_id = p.id) AS totalRequests
       FROM partners p
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY CASE p.profile_status WHEN 'pending_review' THEN 0 WHEN 'draft' THEN 1 WHEN 'rejected' THEN 2 ELSE 3 END, p.created_at DESC, p.name`
  ).bind(...bindArgs).all();
  const { results: users = [] } = await env.DB.prepare('SELECT id, partner_id, email, last_login_at, locked_until, created_at FROM partner_users ORDER BY email').all();
  const now = new Date().toISOString();
  const userToPartner = new Map();
  for (const u of users) {
    userToPartner.set(u.id, u.partner_id);
    u.locked = !!(u.locked_until && u.locked_until > now) || (await failsLastDay(env, 'partner', u.id)) >= 15;
  }

  const activityByPartner = new Map();
  try {
    const { results: logs = [] } = await env.DB.prepare(
      `SELECT at, actor_type, actor_id, action, object_type, object_id
         FROM audit_log
        WHERE (object_type = 'partner' AND object_id IS NOT NULL)
           OR actor_type = 'partner'
        ORDER BY id DESC
        LIMIT 500`
    ).all();
    for (const row of logs) {
      const act = String(row.action || '');
      if (act.startsWith('mail_')) continue;
      const pid = row.object_type === 'partner' && row.object_id
        ? row.object_id
        : (row.actor_type === 'partner' && row.actor_id ? userToPartner.get(row.actor_id) : null);
      if (!pid) continue;
      let list = activityByPartner.get(pid);
      if (!list) {
        list = [];
        activityByPartner.set(pid, list);
      }
      if (list.length < 10) {
        list.push({ at: row.at, actorType: row.actor_type, action: act, label: activityLabel(act) });
      }
    }
  } catch {}

  return json({
    partners: results.map((p) => {
      let profile = {};
      let pricing = {};
      try { profile = JSON.parse(p.profile || '{}'); } catch { profile = {}; }
      try { pricing = JSON.parse(p.pricing || '{}'); } catch { pricing = {}; }
      const profileStatus = p.profile_status || (p.active ? 'published' : 'draft');
      const servedLegalForms = normalizeLegalForms(profile.legalForms);
      const avatarUrl = avatarUrlFor(p.id, profile);
      const pUsers = users.filter((u) => u.partner_id === p.id);
      const lastLoginAt = pUsers.map((u) => u.last_login_at).filter(Boolean).sort().slice(-1)[0] || null;
      const recentActivity = activityByPartner.get(p.id) || [];
      const latestAct = recentActivity[0] || null;
      const activityDates = [p.created_at, lastLoginAt, latestAct && latestAct.at, p.review_submitted_at].filter(Boolean).sort();
      const lastActivityAt = activityDates.slice(-1)[0] || p.created_at || null;
      const lastActivityLabel = latestAct
        ? latestAct.label
        : (lastLoginAt ? 'Prisijungė prie paskyros' : 'Užsiregistravo');
      const notifyEmails = (() => { try { return JSON.parse(p.notify_emails || '[]'); } catch { return []; } })();
      const commissionPromo = getPartnerCommissionPromo({
        partnerCreatedAt: p.created_at,
        partnerEmails: [...notifyEmails, ...pUsers.map((u) => u.email)],
      });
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
        notifyEmails,
        profile,
        avatarUrl,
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
        createdAt: p.created_at || null,
        commissionPromo,
        legacyCommission: isLegacyCommissionPartner(p.created_at),
        lastLoginAt,
        lastActivityAt,
        lastActivityLabel,
        recentActivity,
        completion: computePartnerCompletion(p, profile, pricing, avatarUrl),
        late30: p.late30,
        waiting: p.waiting,
        won: p.won,
        totalRequests: p.totalRequests || 0,
        users: pUsers.map((u) => ({ email: u.email, lastLoginAt: u.last_login_at, locked: u.locked })),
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
