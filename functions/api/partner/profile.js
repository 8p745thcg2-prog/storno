import { requirePartner, PROFILE_STATUS_LABELS } from '../../_lib/partner.js';
import { validatePartner, normalizeLegalForms } from '../../_lib/partner-admin.js';
import { sanitizePricing, STORNO_CALCULATOR_VARIABLES, getPartnerCommissionPromo, isLegacyCommissionPartner } from '../../_lib/pricing.js';
import { adminEmails } from '../../_lib/admin-auth.js';
import { sendMail, profileSubmittedAdminMail } from '../../_lib/mail.js';
import { avatarUrlFor, preserveAvatarMeta } from '../../_lib/avatar.js';
import { json, readJson, audit } from '../../_lib/http.js';

function hasEnteredPricing(pr) {
  if (!pr || typeof pr !== 'object' || !Object.keys(pr).length) return false;
  const bbf = pr.baseByForm && typeof pr.baseByForm === 'object' ? Object.values(pr.baseByForm) : [];
  const rt = pr.rates && typeof pr.rates === 'object' ? Object.values(pr.rates) : [];
  return pr.base != null || pr.minimum != null || bbf.some((v) => v != null) || rt.some((v) => v != null);
}

// GET /api/partner/profile – buhalterio paskyros profilis, rekvizitai, kainodara, sutarties nustatymai ir tvirtinimo būsena.
export async function onRequestGet({ request, env }) {
  const { session, error } = await requirePartner(request, env);
  if (error) return error;

  const p = await env.DB.prepare(
    `SELECT id, name, legal_form, company_code, vat_code, address, representative, position, basis,
            phone, bank_account, notify_emails, profile, pricing, contract_mode,
            template_name, template_sha256, active, profile_status, review_submitted_at, reviewed_at, review_note, created_at
       FROM partners WHERE id = ?`
  ).bind(session.partnerId).first();
  if (!p) return json({ error: 'Profilis nerastas' }, 404);

  let profile = {};
  let pricing = {};
  let notifyEmails = [];
  try { profile = JSON.parse(p.profile || '{}'); } catch { profile = {}; }
  try { pricing = JSON.parse(p.pricing || '{}'); } catch { pricing = {}; }
  try { notifyEmails = JSON.parse(p.notify_emails || '[]'); } catch { notifyEmails = []; }

  let userEmails = [session.email].filter(Boolean);
  try {
    const uRes = await env.DB.prepare('SELECT email FROM partner_users WHERE partner_id = ?').bind(p.id).all();
    userEmails = [...userEmails, ...(uRes.results || []).map((x) => x.email)];
  } catch {}

  const profileStatus = p.profile_status || (p.active ? 'published' : 'draft');
  const servedLegalForms = normalizeLegalForms(profile.legalForms);
  const commissionPromo = getPartnerCommissionPromo({
    partnerCreatedAt: p.created_at,
    partnerEmails: [...notifyEmails, ...userEmails],
  });

  return json({
    id: p.id,
    email: session.email,
    name: p.name,
    legalForm: p.legal_form || 'Individuali veikla',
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
    avatarUrl: avatarUrlFor(p.id, profile),
    pricing: sanitizePricing(pricing, { servedLegalForms }),
    pricingEntered: hasEnteredPricing(pricing),
    contractMode: p.contract_mode === 'custom_pdf' ? 'custom_pdf' : 'standard',
    templateName: p.template_name || null,
    templateSha256: p.template_sha256 || null,
    active: !!(p.active && profileStatus === 'published'),
    profileStatus,
    profileStatusLabel: PROFILE_STATUS_LABELS[profileStatus] || profileStatus,
    reviewSubmittedAt: p.review_submitted_at || null,
    reviewedAt: p.reviewed_at || null,
    reviewNote: p.review_note || null,
    createdAt: p.created_at,
    commissionPromo,
    legacyCommission: isLegacyCommissionPartner(p.created_at),
    calculatorVariables: STORNO_CALCULATOR_VARIABLES,
  });
}

// POST /api/partner/profile – atnaujina profilį, rekvizitus, skaičiuoklės kainodarą ir sutarties pasirinkimą.
// Viešas paskelbimas (published / active = 1) įjungiamas TIK administratoriui patvirtinus profilį.
export async function onRequestPost({ request, env }) {
  const { session, error } = await requirePartner(request, env, { write: true });
  if (error) return error;

  let body;
  try { body = await readJson(request, 32 * 1024); } catch { return json({ error: 'Netinkami duomenys' }, 400); }

  const existing = await env.DB.prepare('SELECT * FROM partners WHERE id = ?').bind(session.partnerId).first();
  if (!existing) return json({ error: 'Profilis nerastas' }, 404);

  const existingProfile = (() => { try { return JSON.parse(existing.profile || '{}'); } catch { return {}; } })();
  const existingPricing = (() => { try { return JSON.parse(existing.pricing || '{}'); } catch { return {}; } })();
  const existingHasPricing = hasEnteredPricing(existingPricing);
  const currentStatus = existing.profile_status || (existing.active ? 'published' : 'draft');
  const v = validatePartner({
    name: body.name ?? existing.name,
    legalForm: body.legalForm ?? existing.legal_form,
    companyCode: body.companyCode ?? existing.company_code,
    vatCode: body.vatCode ?? existing.vat_code,
    address: body.address ?? existing.address,
    representative: body.representative ?? existing.representative,
    position: body.position ?? existing.position,
    basis: body.basis ?? existing.basis,
    phone: body.phone ?? existing.phone,
    bankAccount: body.bankAccount ?? existing.bank_account,
    notifyEmails: body.notifyEmails !== undefined ? body.notifyEmails : JSON.parse(existing.notify_emails || '[]'),
    userEmails: [],
    contractMode: body.contractMode ?? existing.contract_mode,
    profile: body.profile !== undefined ? body.profile : existingProfile,
    pricing: body.pricing !== undefined ? body.pricing : (existingHasPricing ? existingPricing : undefined),
    // Buhalteris negali pats įjungti viešo rodymo – išlaikome tik esamą patvirtintą būseną.
    active: currentStatus === 'published' && !!existing.active,
  }, { allowEmptyName: body.submitForReview !== true && body.name === undefined });

  if (!v.ok) return json({ error: 'Patikrinkite laukus', fields: v.errors }, 422);

  const d = v.data;
  if (existingProfile.termsAcceptedAt) d.profile.termsAcceptedAt = existingProfile.termsAcceptedAt;
  if (existingProfile.termsVersion) d.profile.termsVersion = existingProfile.termsVersion;
  preserveAvatarMeta(existingProfile, d.profile);
  const wantsSubmit = body.submitForReview === true;
  const pricingUpdated = body.pricing !== undefined;
  let nextStatus = currentStatus;
  let nextActive = currentStatus === 'published' && existing.active ? 1 : 0;
  let reviewSubmittedAt = existing.review_submitted_at || null;
  let reviewNote = existing.review_note || null;
  let submittedNow = false;

  if (wantsSubmit) {
    const pf = d.profile || {};
    const filled = (x) => String(x == null ? '' : x).trim() !== '';
    const list = (x) => Array.isArray(x) && x.some(filled);
    const missing = [];
    const missingFields = [];
    const need = (ok, label, key) => { if (!ok) { missing.push(label); missingFields.push(key); } };
    need(filled(d.name), 'Pavadinimas / vardas', 'name');
    need(filled(d.companyCode), 'Įmonės kodas / IV pažymos Nr.', 'companyCode');
    need(filled(d.address), 'Buveinės / veiklos adresas', 'address');
    need(filled(d.representative), 'Atstovas', 'representative');
    need(filled(d.position), 'Pareigos', 'position');
    need(filled(d.basis), 'Veikimo pagrindas', 'basis');
    need(filled(d.phone), 'Telefonas', 'phone');
    need(filled(pf.tag), 'Specializacijos žyma', 'tag');
    need(list(pf.software), 'Naudojamos apskaitos programos', 'software');
    need(list(pf.legalForms), 'Aptarnaujamos veiklos formos', 'legalForms');
    need(filled(pf.desc), 'Trumpas aprašymas kortelėje', 'desc');
    need(filled(pf.summary), 'Išsamus aprašymas profilyje', 'summary');
    need(list(pf.features), 'Pagrindinės stiprybės', 'features');
    // Tikriname tai, ką buhalteris iš tikrųjų įvedė (ne numatytąsias reikšmes, kurias užpildo sanitizePricing).
    let rawPr = body.pricing !== undefined ? body.pricing : null;
    if (rawPr === null) { try { rawPr = JSON.parse(existing.pricing || '{}'); } catch { rawPr = {}; } }
    const pr = rawPr && typeof rawPr === 'object' ? rawPr : {};
    const rbf = pr.baseByForm && typeof pr.baseByForm === 'object' ? pr.baseByForm : {};
    const rt = pr.rates && typeof pr.rates === 'object' ? pr.rates : {};
    const pos = (x) => Number(x) > 0;
    const pneed = (ok, label, input) => need(ok, 'Kainodara: ' + label, 'price:' + input);
    pneed(pos(pr.minimum), 'minimalus mėnesio mokestis', 'minimum');
    const servedForms = Array.isArray(pf.legalForms) && pf.legalForms.length
      ? pf.legalForms
      : ['Individuali veikla', 'MB', 'UAB', 'IĮ', 'VšĮ'];
    const formChecks = [
      ['Individuali veikla', 'iv', 'IV'],
      ['MB', 'mb', 'MB'],
      ['UAB', 'uab', 'UAB'],
      ['IĮ', 'ii', 'IĮ'],
      ['VšĮ', 'vsi', 'VšĮ'],
    ].filter(([formName]) => servedForms.includes(formName));
    formChecks.forEach(([, k, n]) => {
      pneed(pos(rbf[k + '_no_vat']), 'bazinė kaina ' + n + ' (ne PVM mokėtojui)', 'bf_' + k + '_no_vat');
      if (pr.vatMode === 'by_form') pneed(pos(rbf[k + '_vat']), 'bazinė kaina ' + n + ' (PVM mokėtojui)', 'bf_' + k + '_vat');
    });
    if (pr.vatMode === 'percent') pneed(pos(pr.vatPercent), 'PVM priedas, %', 'vat_percent');
    else if (pr.vatMode !== 'by_form') pneed(pr.vatAddon != null && Number(pr.vatAddon) >= 0, 'PVM priemoka', 'vat_addon');
    if (pr.includedMode === 'combined') {
      pneed(pos(rt.extraOp), 'papildoma operacija', 'rt_extraOp');
    } else {
      pneed(pos(rt.purchaseInvoice), 'pirkimo sąskaita', 'rt_purchaseInvoice');
      pneed(pos(rt.saleInvoice), 'pardavimo sąskaita', 'rt_saleInvoice');
      pneed(pos(rt.bankImport), 'banko operacija (XML)', 'rt_bankImport');
      pneed(pos(rt.bankPdf), 'banko operacija (PDF)', 'rt_bankPdf');
    }
    pneed(pos(rt.employee), 'darbuotojas', 'rt_employee');
    if (servedForms.includes('MB')) pneed(pos(rt.paidMember), 'MB narys su išmokomis', 'rt_paidMember');
    pneed(pos(rt.hourly), 'papildomi darbai / konsultacijos', 'rt_hourly');
    need(!(d.contractMode === 'custom_pdf' && !existing.template_name), 'Sutarties PDF dokumentas (pasirinkote savo sąlygas – būtina įkelti failą)', 'contract_file');
    if (missing.length) return json({ error: 'Profilis neužpildytas. Trūksta: ' + missing.join('; ') + '.', missing, missingFields }, 422);
  }

  if (wantsSubmit && d.contractMode === 'custom_pdf' && !existing.template_name) {
    return json({ error: 'Pasirinkus savo sąlygų režimą, prieš pateikiant profilį patvirtinimui reikia įkelti PDF failą.' }, 422);
  }

  // Į pending_review profilis pereina tik aiškiai pateikus patvirtinimui (dar nerodomas viešai).
  if (currentStatus !== 'published' && wantsSubmit) {
    nextStatus = 'pending_review';
    nextActive = 0;
    reviewSubmittedAt = new Date().toISOString();
    if (wantsSubmit) reviewNote = null;
    submittedNow = currentStatus !== 'pending_review' || wantsSubmit;
  }

  await env.DB.prepare(
    `UPDATE partners
        SET name = ?, legal_form = ?, company_code = ?, vat_code = ?, address = ?,
            representative = ?, position = ?, basis = ?, phone = ?, bank_account = ?,
            notify_emails = ?, profile = ?, pricing = ?, contract_mode = ?,
            active = ?, profile_status = ?, review_submitted_at = ?, review_note = ?
      WHERE id = ?`
  ).bind(
    d.name, d.legalForm, d.companyCode || null, d.vatCode || null, d.address || null,
    d.representative || null, d.position || null, d.basis || null, d.phone || null, d.bankAccount || null,
    JSON.stringify(d.notifyEmails.length ? d.notifyEmails : [session.email]),
    JSON.stringify(d.profile),
    d.pricing !== undefined ? JSON.stringify(d.pricing) : '{}',
    d.contractMode,
    nextActive,
    nextStatus,
    reviewSubmittedAt,
    reviewNote,
    session.partnerId
  ).run();

  await audit(env, {
    actorType: 'partner',
    actorId: session.userId,
    action: submittedNow ? 'partner_submitted_for_review' : 'partner_profile_updated',
    objectType: 'partner',
    objectId: session.partnerId,
    request,
  });

  if (submittedNow) {
    const origin = new URL(request.url).origin;
    await sendMail(env, {
      to: adminEmails(env),
      idempotencyKey: `profile-review-${session.partnerId}-${reviewSubmittedAt}`,
      ...profileSubmittedAdminMail({ origin, partnerName: d.name, email: session.email }),
    }).catch(() => {});
  }

  return json({
    ok: true,
    contractMode: d.contractMode,
    active: !!nextActive,
    profileStatus: nextStatus,
    profileStatusLabel: PROFILE_STATUS_LABELS[nextStatus] || nextStatus,
    reviewSubmittedAt,
    pricing: d.pricing !== undefined ? d.pricing : sanitizePricing({}, { servedLegalForms: d.profile.legalForms }),
    pricingEntered: hasEnteredPricing(d.pricing),
  });
}
