import { requirePartner } from '../../_lib/partner.js';
import { validatePartner } from '../../_lib/partner-admin.js';
import { sanitizePricing, STORNO_CALCULATOR_VARIABLES } from '../../_lib/pricing.js';
import { json, readJson, audit } from '../../_lib/http.js';

// GET /api/partner/profile – buhalterio paskyros profilis, rekvizitai, kainodara ir sutarties nustatymai.
export async function onRequestGet({ request, env }) {
  const { session, error } = await requirePartner(request, env);
  if (error) return error;

  const p = await env.DB.prepare(
    `SELECT id, name, legal_form, company_code, vat_code, address, representative, position, basis,
            phone, bank_account, notify_emails, profile, pricing, contract_mode,
            template_name, template_sha256, active, created_at
       FROM partners WHERE id = ?`
  ).bind(session.partnerId).first();
  if (!p) return json({ error: 'Profilis nerastas' }, 404);

  let profile = {};
  let pricing = {};
  let notifyEmails = [];
  try { profile = JSON.parse(p.profile || '{}'); } catch { profile = {}; }
  try { pricing = JSON.parse(p.pricing || '{}'); } catch { pricing = {}; }
  try { notifyEmails = JSON.parse(p.notify_emails || '[]'); } catch { notifyEmails = []; }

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
    pricing: sanitizePricing(pricing),
    contractMode: p.contract_mode === 'custom_pdf' ? 'custom_pdf' : 'standard',
    templateName: p.template_name || null,
    templateSha256: p.template_sha256 || null,
    active: !!p.active,
    createdAt: p.created_at,
    calculatorVariables: STORNO_CALCULATOR_VARIABLES,
  });
}

// POST /api/partner/profile – atnaujina profilį, rekvizitus, skaičiuoklės kainodarą ir sutarties pasirinkimą.
export async function onRequestPost({ request, env }) {
  const { session, error } = await requirePartner(request, env, { write: true });
  if (error) return error;

  let body;
  try { body = await readJson(request, 32 * 1024); } catch { return json({ error: 'Netinkami duomenys' }, 400); }

  const existing = await env.DB.prepare('SELECT * FROM partners WHERE id = ?').bind(session.partnerId).first();
  if (!existing) return json({ error: 'Profilis nerastas' }, 404);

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
    profile: body.profile !== undefined ? body.profile : JSON.parse(existing.profile || '{}'),
    pricing: body.pricing !== undefined ? body.pricing : JSON.parse(existing.pricing || '{}'),
    active: body.active !== undefined ? body.active : !!existing.active,
  });

  if (!v.ok) return json({ error: 'Patikrinkite laukus', fields: v.errors }, 422);

  // Jei pasirinkta „custom_pdf“ ir norima aktyvuoti rodymą, rekomenduojame turėti įkeltą PDF (leidžiame išsaugoti juodraštį).
  const d = v.data;
  await env.DB.prepare(
    `UPDATE partners
        SET name = ?, legal_form = ?, company_code = ?, vat_code = ?, address = ?,
            representative = ?, position = ?, basis = ?, phone = ?, bank_account = ?,
            notify_emails = ?, profile = ?, pricing = ?, contract_mode = ?, active = ?
      WHERE id = ?`
  ).bind(
    d.name, d.legalForm, d.companyCode || null, d.vatCode || null, d.address || null,
    d.representative || null, d.position || null, d.basis || null, d.phone || null, d.bankAccount || null,
    JSON.stringify(d.notifyEmails.length ? d.notifyEmails : [session.email]),
    JSON.stringify(d.profile),
    JSON.stringify(d.pricing),
    d.contractMode,
    d.active,
    session.partnerId
  ).run();

  await audit(env, { actorType: 'partner', actorId: session.userId, action: 'partner_profile_updated', objectType: 'partner', objectId: session.partnerId, request });

  return json({
    ok: true,
    contractMode: d.contractMode,
    active: !!d.active,
    pricing: d.pricing,
  });
}
