import { renderStandardContract, renderCustomOrderAppendix, validateClient, DEMO_PARTNER } from '../_lib/contract-template.js';
import { calculateCommissionEur } from '../_lib/pricing.js';
import { encryptField, sha256Hex, randomId, b64encode } from '../_lib/crypto.js';
import { json, notFound, isProduction, readJson, sameOrigin, audit } from '../_lib/http.js';
import { verifyTurnstile, TURNSTILE_ERROR } from '../_lib/turnstile.js';
import { finalizeClientSigned, clientDownloadToken } from '../_lib/request-flow.js';
import { dokobitEnabled, createSigning, splitName } from '../_lib/dokobit.js';
import { signaEnabled, storeDocument, initSign, signUrl } from '../_lib/signa.js';

const DEMO_PARTNER_ID = 'demo-partner-0001';

function clean(v, max = 120) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

// POST /api/requests – klientas pasirašo sutartį su pasirinktu Storno buhalteriu ar buhalterine įmone.
// Pagal buhalterio pasirinkimą generuojama:
// 1) Storno standartinė sutartis (automatiškai įrašomi buhalterio, kliento ir skaičiuoklės kainos duomenys);
// 2) Buhalterio įkeltos sąlygos (PDF) + Storno platformos užsakymo priedas.
export async function onRequestPost({ request, env, waitUntil }) {
  if (isProduction(env) && !signaEnabled(env) && !dokobitEnabled(env)) return notFound();
  if (!sameOrigin(request)) return json({ error: 'Draudžiama' }, 403);
  let body;
  try { body = await readJson(request, 24 * 1024); } catch { return json({ error: 'Netinkami duomenys' }, 400); }
  if (!(await verifyTurnstile(env, body.turnstile, request))) return json({ error: TURNSTILE_ERROR }, 403);

  const useSigna = signaEnabled(env);
  const useDokobit = !useSigna && dokobitEnabled(env);
  const { ok, errors, client } = validateClient(body.client || {});
  const fullName = clean(body.signature && body.signature.fullName);
  if (!body.signature || body.signature.consent !== true) errors.consent = 'Patvirtinkite, kad susipažinote su sutartimi';
  if (!useSigna && !useDokobit && fullName.toLowerCase() !== client.representative.toLowerCase()) errors.fullName = 'Vardas ir pavardė turi sutapti su atstovo duomenimis';
  if (!ok || Object.keys(errors).length) return json({ error: 'Patikrinkite laukus', fields: errors }, 422);
  if (client.vat && !/^LT/i.test(client.vat)) client.vat = 'LT' + client.vat;

  const price = Math.round(Number(body.priceEur) * 100) / 100;
  if (!(price > 0 && price < 100000)) return json({ error: 'Neteisinga kaina' }, 400);
  const annualEur = Math.max(0, Math.round(Number(body.annualEur || 0) * 100) / 100);
  const commissionEur = calculateCommissionEur(price);

  const s = body.summary || {};
  const summary = {
    legalForm: clean(s.legalForm, 30),
    employees: clean(s.employees, 20),
    invoices: clean(s.invoices, 40),
    purchases: clean(s.purchases, 20),
    sales: clean(s.sales, 20),
    bank: clean(s.bank, 20),
    bankPayments: clean(s.bankPayments, 20),
    extraScope: clean(s.extraScope, 200),
    situation: clean(s.situation, 80),
    vat: clean(s.vat, 20),
    industry: clean(s.industry, 60),
    startDate: clean(s.startDate, 20),
    providerName: clean(body.providerName, 120),
    hourlyRate: Number(s.hourlyRate || 0) || undefined,
    oneOff: s.oneOff && typeof s.oneOff === 'object' ? s.oneOff : undefined,
  };

  // Surandame pasirinktą buhalterį D1 bazėje (arba naudojame demonstracinį partnerį).
  let partnerRow = null;
  const reqPartnerId = clean(body.partnerId, 64);
  if (reqPartnerId && /^[A-Za-z0-9_-]{4,64}$/.test(reqPartnerId)) {
    partnerRow = await env.DB.prepare('SELECT * FROM partners WHERE id = ?').bind(reqPartnerId).first();
    if (partnerRow && (!partnerRow.active || partnerRow.profile_status !== 'published')) {
      return json({ error: 'Pasirinktas buhalterio profilis dar laukia administratoriaus patvirtinimo' }, 403);
    }
  }
  if (!partnerRow) {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO partners (id, name, legal_form, company_code, notify_emails, contract_mode, active, profile_status) VALUES (?, ?, 'UAB', '300000000', '[]', 'standard', 1, 'published')"
    ).bind(DEMO_PARTNER_ID, summary.providerName || DEMO_PARTNER.name).run();
    partnerRow = await env.DB.prepare('SELECT * FROM partners WHERE id = ?').bind(DEMO_PARTNER_ID).first();
  }

  const partnerId = partnerRow.id;
  const contractMode = partnerRow.contract_mode === 'custom_pdf'
    ? 'custom_pdf'
    : (body.contractMode === 'custom_pdf' ? 'custom_pdf' : 'standard');
  const notifyList = (() => { try { return JSON.parse(partnerRow.notify_emails || '[]'); } catch { return []; } })();
  const partnerPricing = (() => { try { return JSON.parse(partnerRow.pricing || '{}'); } catch { return {}; } })();

  const partnerData = {
    name: partnerRow.name || summary.providerName || DEMO_PARTNER.name,
    legalForm: partnerRow.legal_form || DEMO_PARTNER.legalForm,
    code: partnerRow.company_code || DEMO_PARTNER.code,
    vat: partnerRow.vat_code || '',
    address: partnerRow.address || DEMO_PARTNER.address,
    representative: partnerRow.representative || partnerRow.name || DEMO_PARTNER.representative,
    position: partnerRow.position || DEMO_PARTNER.position,
    basis: partnerRow.basis || DEMO_PARTNER.basis,
    email: notifyList[0] || DEMO_PARTNER.email,
    phone: partnerRow.phone || DEMO_PARTNER.phone,
    bank: partnerRow.bank_account || '',
    pricing: partnerPricing,
  };

  const now = new Date();
  const requestId = randomId();
  const contractId = randomId();
  const number = `STORNO-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${randomId(3).toUpperCase()}`;
  summary.number = number;
  summary.contractMode = contractMode;
  summary.commissionEur = commissionEur;

  let pdf;
  let templateName = partnerRow.template_name || null;
  let templateSha256 = partnerRow.template_sha256 || null;

  if (contractMode === 'custom_pdf') {
    let templatePdfBytes = null;
    if (partnerRow.template_key && env.CONTRACTS) {
      const obj = await env.CONTRACTS.get(partnerRow.template_key).catch(() => null);
      if (obj) templatePdfBytes = new Uint8Array(await obj.arrayBuffer());
    }
    pdf = await renderCustomOrderAppendix({
      number,
      date: now,
      client,
      partner: partnerData,
      priceEur: price,
      annualEur,
      summary,
      templateName: templateName || 'buhalterio-salygos.pdf',
      templateSha256: templateSha256 || '',
      templatePdfBytes,
      demo: !isProduction(env),
    });
  } else {
    pdf = await renderStandardContract({
      number,
      date: now,
      client,
      partner: partnerData,
      priceEur: price,
      annualEur,
      summary,
      demo: !isProduction(env),
    });
  }

  const origin = new URL(request.url).origin;
  const signingProvider = useSigna ? 'signa' : useDokobit ? 'dokobit' : 'internal';

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO requests
        (id, status, partner_id, client_enc, summary, price_eur, commission_eur, contract_mode)
       VALUES (?, 'laukia_kliento_paraso', ?, ?, ?, ?, ?, ?)`
    ).bind(
      requestId,
      partnerId,
      await encryptField(env, JSON.stringify(client), `request:${requestId}`),
      JSON.stringify(summary),
      price,
      commissionEur,
      contractMode
    ),
    env.DB.prepare(
      'INSERT INTO contracts (id, request_id, contract_mode, template_name, template_sha256, signing_provider) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(contractId, requestId, contractMode, templateName, templateSha256, signingProvider),
  ]);

  if (!useSigna && !useDokobit) {
    await env.DB.prepare('UPDATE contracts SET signing_ref = ? WHERE id = ?').bind(
      await encryptField(env, JSON.stringify({ fullName, at: now.toISOString(), ip: request.headers.get('CF-Connecting-IP') }), `sign:${contractId}`),
      contractId,
    ).run();
    const fin = await finalizeClientSigned(env, { requestId, contractId, pdf, origin, waitUntil });
    await audit(env, { actorType: 'client', action: 'contract_signed_internal', objectType: 'request', objectId: requestId, request });
    return json({ ok: true, number, contractMode, commissionEur, sha256: fin.sha256, downloadUrl: await clientDownloadToken(env, contractId) }, 201);
  }

  if (useSigna) {
    const { name: signerFirstName, surname: signerLastName } = splitName(client.representative);
    try {
      await storeDocument(env, {
        docExtUid: contractId,
        docTitle: `Storno buhalterinių paslaugų sutartis ${number}`,
        pdfBytes: pdf,
        fileName: `${number}.pdf`,
        callbackUrl: `${origin}/api/sign/signa`,
      });
      const init = await initSign(env, {
        docExtUid: contractId,
        signerId: requestId,
        signerFirstName,
        signerLastName,
        postbackUrl: `${origin}/api/sign/signa-return`,
      });
      const statusToken = b64encode(crypto.getRandomValues(new Uint8Array(32)));
      await env.DB.prepare('UPDATE contracts SET signing_ref = ?, client_status_hash = ? WHERE id = ?').bind(
        await encryptField(env, init.signExtUid, `sign:${contractId}`),
        await sha256Hex(new TextEncoder().encode(statusToken)),
        contractId,
      ).run();
      await audit(env, { actorType: 'client', action: 'signing_started_signa', objectType: 'request', objectId: requestId, request });
      return json({ ok: true, number, contractMode, commissionEur, signUrl: signUrl(env, init.signExtUid), statusToken }, 201);
    } catch (e) {
      const msg = (e && e.message) || String(e);
      console.error('Signa klaida', msg);
      await audit(env, { actorType: 'client', action: `signing_failed_signa:${msg.slice(0, 300)}`, objectType: 'request', objectId: requestId, request });
      await env.DB.prepare("UPDATE requests SET status = 'atsaukta' WHERE id = ?").bind(requestId).run();
      return json({ error: 'Pasirašymo paslauga šiuo metu nepasiekiama. Bandykite po kelių minučių.' }, 502);
    }
  }

  // Kvalifikuotas parašas per Dokobit
  let signing;
  try {
    signing = await createSigning(env, {
      pdf,
      fileName: `${number}.pdf`,
      title: `Storno buhalterinių paslaugų sutartis ${number}`,
      signer: { id: requestId, ...splitName(client.representative) },
      postbackUrl: `${origin}/api/sign/dokobit`,
    });
  } catch (e) {
    const msg = (e && e.message) || String(e);
    console.error('Dokobit klaida', msg);
    await audit(env, { actorType: 'client', action: `signing_failed_dokobit:${msg.slice(0, 300)}`, objectType: 'request', objectId: requestId, request });
    await env.DB.prepare("UPDATE requests SET status = 'atsaukta' WHERE id = ?").bind(requestId).run();
    return json({ error: 'Pasirašymo paslauga šiuo metu nepasiekiama. Bandykite po kelių minučių.' }, 502);
  }
  const statusToken = b64encode(crypto.getRandomValues(new Uint8Array(32)));
  const enc = new TextEncoder();
  await env.DB.prepare('UPDATE contracts SET signing_ref = ?, signing_lookup = ?, client_status_hash = ? WHERE id = ?').bind(
    await encryptField(env, signing.signingToken, `sign:${contractId}`),
    await sha256Hex(enc.encode('dokobit:' + signing.signingToken)),
    await sha256Hex(enc.encode(statusToken)),
    contractId,
  ).run();
  await audit(env, { actorType: 'client', action: 'signing_started_dokobit', objectType: 'request', objectId: requestId, request });
  return json({ ok: true, number, contractMode, commissionEur, signUrl: signing.signerUrl, statusToken }, 201);
}
