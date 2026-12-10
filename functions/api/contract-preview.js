import { renderStandardContract, renderCustomOrderAppendix, DEMO_PARTNER } from '../_lib/contract-template.js';
import { calculateQuote, sanitizePricing } from '../_lib/pricing.js';
import { normalizeLegalForms } from '../_lib/partner-admin.js';
import { json, isProduction, readJson, sameOrigin } from '../_lib/http.js';
import catalogProviders from '../_lib/providers-catalog.js';

function clean(v, max = 120) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

// POST /api/contract-preview – sugeneruoja tikrą, pilną sutarties PDF (įskaitant Priedą Nr. 1
// ir, jei pasirinkta, sujungtus buhalterio PDF puslapius) peržiūrai prieš pasirašant.
// Nieko neišsaugo duomenų bazėje ir nesiunčia į el. parašo sistemą.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Draudžiama' }, 403);

  let body;
  try {
    body = await readJson(request, 24 * 1024);
  } catch {
    return json({ error: 'Netinkami duomenys' }, 400);
  }

  let partnerRow = null;
  const reqPartnerId = clean(body.partnerId, 64);
  if (reqPartnerId && /^[A-Za-z0-9_-]{4,64}$/.test(reqPartnerId) && env && env.DB) {
    partnerRow = await env.DB.prepare(
      "SELECT * FROM partners WHERE id = ? AND active = 1 AND profile_status = 'published'"
    ).bind(reqPartnerId).first();
  }

  const catalogMatch = !partnerRow
    ? catalogProviders.find((p) => p.id === reqPartnerId || (body.providerName && p.name === body.providerName))
    : null;

  const partnerProfile = (() => {
    if (partnerRow) {
      try { return JSON.parse(partnerRow.profile || '{}'); } catch { return {}; }
    }
    return {};
  })();
  const servedLegalForms = partnerRow
    ? normalizeLegalForms(partnerProfile.legalForms)
    : (catalogMatch && Array.isArray(catalogMatch.legalForms) ? normalizeLegalForms(catalogMatch.legalForms) : []);

  const rawPartnerPricing = (() => {
    if (partnerRow) {
      try { return JSON.parse(partnerRow.pricing || '{}'); } catch { return {}; }
    }
    if (catalogMatch && catalogMatch.pricing) return catalogMatch.pricing;
    return {};
  })();
  const partnerPricing = Object.keys(rawPartnerPricing).length
    ? sanitizePricing(rawPartnerPricing, { servedLegalForms })
    : {};

  let price = Math.round(Number(body.priceEur) * 100) / 100;
  let annualEur = Math.max(0, Math.round(Number(body.annualEur || 0) * 100) / 100);
  const s = body.summary || {};

  // Jei pasirinktas tikras buhalteris ir pateikti skaičiuoklės duomenys – perskaičiuojame kainą serveryje.
  let computedHourly = Number(s.hourlyRate || 0) || undefined;
  let computedOneOff = s.oneOff && typeof s.oneOff === 'object' ? s.oneOff : undefined;
  if (body.quoteInput && typeof body.quoteInput === 'object' && Object.keys(rawPartnerPricing).length) {
    const qi = body.quoteInput;
    const q = calculateQuote(rawPartnerPricing, {
      legalForm: clean(qi.legalForm, 30),
      vat: clean(qi.vat, 20),
      bankFormat: clean(qi.bankFormat, 10),
      purchases: qi.purchases, sales: qi.sales, bank: qi.bank, employees: qi.employees,
      members: qi.members, paidMember: qi.paidMember,
      cash: qi.cash, register: qi.register, asset: qi.asset, assets: qi.assets,
      vehicle: qi.vehicle, vehicles: qi.vehicles, trip: qi.trip, fx: qi.fx,
      euReport: qi.euReport, oss: qi.oss, intrastat: qi.intrastat,
      stock: qi.stock, stockSummary: qi.stockSummary, bankPayment: qi.bankPayment,
      bClass: qi.bClass, access: qi.access, hr: qi.hr, report: qi.report,
    }, { servedLegalForms });
    if (partnerRow && !q.eligible) {
      return json({
        error: q.unsupportedForm
          ? `Pasirinktas buhalteris neaptarnauja šios veiklos formos (${clean(qi.legalForm, 30)}).`
          : `Pasirinktas buhalteris neteikia šių paslaugų: ${q.missingServices.join(', ')}`,
      }, 422);
    }
    if (q && q.monthly > 0) {
      price = q.monthly;
      annualEur = q.annual;
      computedHourly = partnerPricing.rates && partnerPricing.rates.hourly > 0 ? partnerPricing.rates.hourly : undefined;
      computedOneOff = partnerPricing.oneOff;
    }
  }
  if (!(price > 0 && price < 100000)) price = 0;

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
    hourlyRate: computedHourly,
    oneOff: computedOneOff,
  };

  const notifyList = (() => {
    try { return JSON.parse((partnerRow && partnerRow.notify_emails) || '[]'); } catch { return []; }
  })();

  const partnerData = partnerRow
    ? {
        name: partnerRow.name || summary.providerName || DEMO_PARTNER.name,
        legalForm: partnerRow.legal_form || DEMO_PARTNER.legalForm,
        code: partnerRow.company_code || '______________',
        vat: partnerRow.vat_code || '',
        address: partnerRow.address || '______________',
        representative: partnerRow.representative || partnerRow.name || '______________',
        position: partnerRow.position || DEMO_PARTNER.position,
        basis: partnerRow.basis || DEMO_PARTNER.basis,
        email: notifyList[0] || '______________',
        phone: partnerRow.phone || '',
        servedLegalForms,
        pricing: partnerPricing,
      }
    : {
        name: (catalogMatch && catalogMatch.name) || summary.providerName || DEMO_PARTNER.name,
        legalForm: (catalogMatch && catalogMatch.legalForm) || DEMO_PARTNER.legalForm,
        code: (catalogMatch && catalogMatch.companyCode) || '______________',
        vat: '',
        address: '______________',
        representative: '______________',
        position: DEMO_PARTNER.position,
        basis: DEMO_PARTNER.basis,
        email: '______________',
        phone: '',
        servedLegalForms,
        pricing: partnerPricing,
      };

  const rawClient = body.client || {};
  let clientVat = clean(rawClient.vat, 20).toUpperCase().replace(/\s+/g, '');
  if (clientVat && !/^LT/i.test(clientVat) && /^\d{9,12}$/.test(clientVat)) clientVat = 'LT' + clientVat;
  const client = {
    name: clean(rawClient.name, 200) || '______________',
    code: clean(rawClient.code, 20) || '______________',
    vat: clientVat,
    address: clean(rawClient.address, 250) || '______________',
    representative: clean(rawClient.representative, 120) || '______________',
    position: clean(rawClient.position, 80) || '______________',
    basis: clean(rawClient.basis, 80) || 'bendrovės įstatus',
    email: clean(rawClient.email, 120) || '______________',
    phone: clean(rawClient.phone, 30) || '',
  };

  const contractMode = partnerRow
    ? (partnerRow.contract_mode === 'custom_pdf' ? 'custom_pdf' : 'standard')
    : (body.contractMode === 'custom_pdf' ? 'custom_pdf' : 'standard');
  const templateName = (partnerRow && partnerRow.template_name) || clean(body.templateName, 160) || 'buhalterio-salygos.pdf';
  const templateSha256 = (partnerRow && partnerRow.template_sha256) || '';
  const now = new Date();
  const number = 'PROJEKTAS';

  let pdf;
  if (contractMode === 'custom_pdf') {
    let templatePdfBytes = null;
    if (partnerRow && partnerRow.template_key && env && env.CONTRACTS) {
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
      templateName,
      templateSha256,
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

  return new Response(pdf, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="Storno_sutarties_projektas.pdf"',
      'Cache-Control': 'no-store',
    },
  });
}
