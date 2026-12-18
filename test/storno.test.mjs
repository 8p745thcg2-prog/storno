// Storno platformos funkcijų testai:
// 1) Komisinio formulė (50–200 €)
// 2) Buhalterio registracija su privalomu taisyklių patvirtinimu, 6 skaitmenų Resend kodu + Bearer sesija (be slapukų)
// 3) Profilis pradedamas kaip draft -> suvedus kainas pereina į pending_review (buhalteris negali pats paskelbti)
// 4) Viešas paskelbimas (published) ir matomumas /api/providers įjungiamas TIK administratoriui patvirtinus
// 5) Kliento pasirašymas su Custom PDF + tikru puslapių sujungimu (pdf-lib) ir Storno užsakymo priedu be komisinio sąlygos
// 6) Komisinio atrakinimo logika (kaip 2UNO): iki apmokėjimo kliento kontaktai ir PDF užrakinti, atrakinami tik po apmokėjimo (su 30 d. grąžinimu)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { PDFDocument } from 'pdf-lib';
import { b64encode, sha256Hex, decryptBytes } from '../functions/_lib/crypto.js';
import { commissionEurForRequest } from '../functions/_lib/partner.js';
import { calculateCommissionEur, calculateEffectiveCommissionEur, getPartnerCommissionPromo, calculateQuote, defaultPricing, sanitizePricing } from '../functions/_lib/pricing.js';
import { renderStandardContract, renderCustomOrderAppendix, buildTariffTableRows } from '../functions/_lib/contract-template.js';
import { onRequestPost as register } from '../functions/api/partner/register.js';
import { onRequestPost as verify } from '../functions/api/partner/verify.js';
import { onRequestGet as getProfile, onRequestPost as saveProfile } from '../functions/api/partner/profile.js';
import { onRequestPost as uploadTpl } from '../functions/api/partner/contract-template.js';
import { onRequestGet as listPartnerReqs } from '../functions/api/partner/requests/index.js';
import { onRequestGet as getPartnerReq } from '../functions/api/partner/requests/[id]/index.js';
import { onRequestPost as downloadLink } from '../functions/api/partner/requests/[id]/download-link.js';
import { onRequestPost as payTest } from '../functions/api/partner/requests/[id]/pay-test.js';
import { onRequestPost as refundRequest } from '../functions/api/partner/requests/[id]/refund-request.js';
import { onRequestGet as getProviders } from '../functions/api/providers/index.js';
import { onRequestPost as createRequest } from '../functions/api/requests.js';
import { onRequestPost as contractPreview } from '../functions/api/contract-preview.js';
import { onRequestPost as reviewPartner } from '../functions/api/admin/partners/[id]/review.js';
import { onRequestGet as adminOverview } from '../functions/api/admin/overview.js';
import { onRequestGet as adminRequests } from '../functions/api/admin/requests/index.js';
import { onRequestPost as adminRefund } from '../functions/api/admin/requests/[id]/refund.js';

// 1. Komisinio taisyklė: naujiems buhalteriams 50 % skaičiuoklės sumos (be min./maks.); senesniems (iki 2026-12-17) – 1 mėn. kaina, 50–200 €
assert.equal(calculateCommissionEur(20), 10);
assert.equal(calculateCommissionEur(40), 20);
assert.equal(calculateCommissionEur(110), 55);
assert.equal(calculateCommissionEur(250), 125);
assert.equal(calculateCommissionEur(0), 0);
const LEGACY = '2026-12-01T10:00:00.000Z';
assert.equal(calculateCommissionEur(20, LEGACY), 50);
assert.equal(calculateCommissionEur(90, LEGACY), 90);
assert.equal(calculateCommissionEur(250, LEGACY), 200);
assert.equal(calculateCommissionEur(250, '2026-12-17T10:00:00.000Z'), 125);
// Atsarginis skaičiavimas (kai komisinis užklausoje neišsaugotas) gerbia buhalterio registracijos datą
assert.equal(commissionEurForRequest(250, null, LEGACY), 200);
assert.equal(commissionEurForRequest(20, null, LEGACY), 50);
assert.equal(commissionEurForRequest(250, null, '2026-12-20T10:00:00.000Z'), 125);
assert.equal(commissionEurForRequest(250, 50, LEGACY), 50); // išsaugotas komisinis (pvz. akcijos) visada svarbesnis

// 2. Skaičiuoklės kintamųjų kainodara pagal IV / MB ir PVM statusą
const qIv = calculateQuote({ baseByForm: { iv_no_vat: 40, iv_vat: 65, mb_no_vat: 90, mb_vat: 120 } }, { legalForm: 'Individuali veikla', vat: 'Ne', invoices: 5, bank: 10, employees: 0 });
assert.equal(qIv.monthly, 40);
assert.equal(qIv.commissionEur, 20);

const qMbVat = calculateQuote({ baseByForm: { iv_no_vat: 40, iv_vat: 65, mb_no_vat: 90, mb_vat: 120 } }, { legalForm: 'MB', vat: 'Taip', invoices: 10, bank: 10, employees: 1 });
assert.equal(qMbVat.monthly, 120);
assert.equal(qMbVat.commissionEur, 60);

// 2b. Vienoda bazinė kaina, bendra PVM priemoka ir kainodaros modelis (package vs itemized)
const defSan = sanitizePricing(defaultPricing());
assert.equal(defSan.model, 'package');
assert.equal(defSan.baseMode, 'by_form');
assert.equal(defSan.vatAddon, 25);
assert.equal(defSan.customVatByForm, false);

const itemizedSan = sanitizePricing({
  model: 'itemized',
  baseMode: 'uniform',
  vatAddon: 30,
  customVatByForm: false,
  baseByForm: { iv_no_vat: 50, iv_vat: 80, mb_no_vat: 50, mb_vat: 80, uab_no_vat: 50, uab_vat: 80, ii_no_vat: 50, ii_vat: 80, vsi_no_vat: 50, vsi_vat: 80 },
  included: { invoices: 20, bank: 20, employees: 1 },
  rates: { invoice: 2, bankImport: 0.5 },
});
assert.equal(itemizedSan.model, 'itemized');
assert.equal(itemizedSan.baseMode, 'uniform');
assert.equal(itemizedSan.included.invoices, 0);
const qItemized = calculateQuote(itemizedSan, { legalForm: 'UAB', vat: 'Taip', invoices: 10, bank: 10, employees: 0 });
assert.equal(qItemized.monthly, 80 + 10 * 2 + 10 * 0.5);

// 2c. PVM procentinis priedas (+20 % prie bazės ir operacijų)
const pctSan = sanitizePricing({
  model: 'itemized',
  baseMode: 'uniform',
  vatMode: 'percent',
  vatPercent: 20,
  minimum: 40,
  baseByForm: { iv_no_vat: 50, mb_no_vat: 50, uab_no_vat: 50, ii_no_vat: 50, vsi_no_vat: 50 },
  rates: { invoice: 2, bankImport: 0.5 },
});
assert.equal(pctSan.vatMode, 'percent');
assert.equal(pctSan.vatPercent, 20);
// Ne PVM: 50 + 20 + 5 = 75 €
assert.equal(calculateQuote(pctSan, { legalForm: 'MB', vat: 'Ne', invoices: 10, bank: 10, employees: 0 }).monthly, 75);
// Su PVM (+20 %): 75 * 1.2 = 90 €
assert.equal(calculateQuote(pctSan, { legalForm: 'MB', vat: 'Taip', invoices: 10, bank: 10, employees: 0 }).monthly, 90);

// 2d. Skirtingi pirkimo ir pardavimo sąskaitų kiekiai bei įkainiai
const splitSan = sanitizePricing({
  model: 'package',
  baseMode: 'uniform',
  vatMode: 'fixed',
  vatAddon: 20,
  minimum: 40,
  baseByForm: { iv_no_vat: 60, mb_no_vat: 60, uab_no_vat: 60, ii_no_vat: 60, vsi_no_vat: 60 },
  included: { purchases: 5, sales: 10, bank: 20, employees: 1 },
  rates: { purchaseInvoice: 2.0, saleInvoice: 0.8 },
});
// 15 pirkimų (10 apmokestinamų * 2 € = 20 €) + 20 pardavimų (10 apmokestinamų * 0.8 € = 8 €) + 60 € bazė = 88 €
assert.equal(calculateQuote(splitSan, { legalForm: 'MB', vat: 'Ne', purchases: 15, sales: 20, bank: 10, employees: 0 }).monthly, 88);

// 2e. Bendras operacijų limitas (pirkimai + pardavimai + bankas kartu) ir atskiros IV vs įmonės metinės ataskaitos
const combinedSan = sanitizePricing({
  model: 'package',
  includedMode: 'combined',
  baseMode: 'by_form',
  vatMode: 'fixed',
  vatAddon: 25,
  minimum: 40,
  baseByForm: { iv_no_vat: 40, mb_no_vat: 100, uab_no_vat: 120, ii_no_vat: 80, vsi_no_vat: 80 },
  included: { totalOps: 50, employees: 0 },
  rates: { extraOp: 0.7, employee: 20, hourly: 75 },
  annual: { included: false, ivBase: 45, base: 180, member: 10, employee: 5, asset: 2, vehicle: 15 },
});
// 30 + 20 + 20 = 70 op -> 20 virš limito * 0.70 = 14 € + 100 € bazė + 2 darb. * 20 € = 154 €
const qCombMb = calculateQuote(combinedSan, { legalForm: 'MB', vat: 'Ne', purchases: 30, sales: 20, bank: 20, employees: 2, members: 2, vehicles: 1 });
assert.equal(qCombMb.monthly, 154);
// Metinės MB: 180 + 2*10 + 2*5 + 1*15 = 225 €
assert.equal(qCombMb.annual, 225);
// Metinės IV: 45 € (ne įmonių 180 €!)
const qCombIv = calculateQuote(combinedSan, { legalForm: 'Individuali veikla', vat: 'Ne', purchases: 5, sales: 5, bank: 5, employees: 0 });
assert.equal(qCombIv.annual, 45);
assert.equal(combinedSan.rates.hourly, 75);
assert.equal(combinedSan.rates.bankPayment, null);
assert.equal(combinedSan.rates.intrastat, null);
assert.equal(combinedSan.rates.bClass, null);
assert.equal(combinedSan.oneOff.hireFire, null);
assert.equal(combinedSan.oneOff.interimReport, null);

// 2f. 3 būsenų papildomos paslaugos ir vienkartiniai darbai: tuščia/null = neteikiu/nenurodyta, 0 = įskaičiuota, >0 = kaina
const optSan = sanitizePricing({
  model: 'itemized',
  baseMode: 'uniform',
  baseByForm: { iv_no_vat: 50, mb_no_vat: 50, uab_no_vat: 50, ii_no_vat: 50, vsi_no_vat: 50 },
  minimum: 40,
  rates: { purchaseInvoice: 1, saleInvoice: 1, bankImport: 0.5, oss: null, stockSummary: 0, intrastat: 18 },
  oneOff: { hireFire: 0, interimReport: 120, extraDeclaration: '', docPrep: null },
});
assert.equal(optSan.rates.oss, null);
assert.equal(optSan.rates.stockSummary, 0);
assert.equal(optSan.rates.intrastat, 18);
assert.equal(optSan.rates.svs, null);
assert.equal(optSan.oneOff.hireFire, 0);
assert.equal(optSan.oneOff.interimReport, 120);
assert.equal(optSan.oneOff.extraDeclaration, null);
assert.equal(optSan.oneOff.docPrep, null);
const qNeedsOss = calculateQuote(optSan, { legalForm: 'MB', vat: 'Ne', purchases: 10, sales: 0, bank: 0, oss: 1 });
assert.equal(qNeedsOss.eligible, false);
assert.ok(qNeedsOss.missingServices.some((s) => s.includes('OSS')));
const qIncludedStock = calculateQuote(optSan, { legalForm: 'MB', vat: 'Ne', purchases: 10, sales: 0, bank: 0, stockSummary: 1 });
assert.equal(qIncludedStock.eligible, true);
assert.equal(qIncludedStock.monthly, 60);
const qPricedIntrastat = calculateQuote(optSan, { legalForm: 'MB', vat: 'Ne', purchases: 10, sales: 0, bank: 0, intrastat: 1 });
assert.equal(qPricedIntrastat.eligible, true);
assert.equal(qPricedIntrastat.monthly, 78);

// 3. Pilnas buhalterio registracijos, administratoriaus tvirtinimo, pasirašymo ir komisinio atrakinimo ciklas
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
const stmt = (sql) => ({
  _sql: sql, _args: [],
  bind(...a) { return { ...this, _args: a }; },
  async run() { const r = sqlite.prepare(this._sql).run(...this._args); return { success: true, meta: { changes: r.changes } }; },
  async first() { return sqlite.prepare(this._sql).get(...this._args) ?? null; },
  async all() { return { results: sqlite.prepare(this._sql).all(...this._args) }; },
});
const DB = { prepare: stmt, async batch(l) { sqlite.exec('BEGIN'); try { for (const s of l) await s.run(); sqlite.exec('COMMIT'); } catch (e) { sqlite.exec('ROLLBACK'); throw e; } } };
const r2 = new Map();
const CONTRACTS = {
  async put(k, v) { r2.set(k, new Uint8Array(v)); },
  async get(k) { const v = r2.get(k); return v ? { arrayBuffer: async () => v.slice().buffer } : null; },
  async delete(k) { r2.delete(k); },
};
const env = { APP_ENV: 'test', ADMIN_EMAILS: 'info@storno.lt', DB, CONTRACTS, MASTER_KEY: b64encode(crypto.getRandomValues(new Uint8Array(32))) };
const O = 'https://storno.lt';
const req = (path, { method = 'GET', body, token } = {}) => new Request(O + path, {
  method,
  headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

// Sukuriame aktyvią administratoriaus sesiją testui
const adminToken = b64encode(crypto.getRandomValues(new Uint8Array(32)));
sqlite.prepare("INSERT INTO admin_users (id, email) VALUES ('adm1', 'info@storno.lt')").run();
sqlite.prepare("INSERT INTO sessions (id, user_id, role, expires_at, mfa_ok) VALUES (?, 'adm1', 'admin', '2030-01-01T00:00:00Z', 1)").run(
  await sha256Hex(new TextEncoder().encode(adminToken))
);

// Registracija be taisyklių patvirtinimo -> 400 klaida
const regNoTerms = await register({
  env,
  request: req('/api/partner/register', {
    method: 'POST',
    body: {
      email: 'naujas@buhalteris.lt',
      name: 'Ona Buhalterė (IV)',
      legalForm: 'Individuali veikla',
      companyCode: '1455349',
      phone: '+370 630 56950',
      representative: 'Ona Buhalterė',
      contractMode: 'custom_pdf',
    },
  }),
});
assert.equal(regNoTerms.status, 400);

// Registracija vien tik su el. paštu ir taisyklių patvirtinimu (be pavadinimo ir kodo) -> 201
const regEmailOnly = await register({
  env,
  request: req('/api/partner/register', {
    method: 'POST',
    body: { email: 'greitas@buhalteris.lt', termsAccepted: true },
  }),
});
assert.equal(regEmailOnly.status, 201);

// Registracija su taisyklių patvirtinimu -> profilis pradedamas kaip draft (active = 0)
const regRes = await register({
  env,
  request: req('/api/partner/register', {
    method: 'POST',
    body: {
      email: 'naujas@buhalteris.lt',
      name: 'Ona Buhalterė (IV)',
      legalForm: 'Individuali veikla',
      companyCode: '1455349',
      phone: '+370 630 56950',
      representative: 'Ona Buhalterė',
      contractMode: 'custom_pdf',
      termsAccepted: true,
    },
  }),
});
assert.equal(regRes.status, 201);
const regData = await regRes.json();
assert.match(regData.devCode, /^\d{6}$/);

// Patvirtinimas -> Bearer žetonas (be Set-Cookie)
const verRes = await verify({ env, request: req('/api/partner/verify', { method: 'POST', body: { email: 'naujas@buhalteris.lt', code: regData.devCode } }) });
assert.equal(verRes.status, 200);
assert.equal(verRes.headers.get('Set-Cookie'), null);
const { token, partnerId } = await verRes.json();
assert.ok(token && partnerId);

// Patikriname, kad taisyklių sutikimas įrašytas į profilį ir audit_log
const partnerRowAfterReg = sqlite.prepare('SELECT profile FROM partners WHERE id = ?').get(partnerId);
const parsedRegProfile = JSON.parse(partnerRowAfterReg.profile || '{}');
assert.ok(parsedRegProfile.termsAcceptedAt);
assert.ok(parsedRegProfile.termsVersion);
const auditReg = sqlite.prepare("SELECT action FROM audit_log WHERE object_id = ? AND action LIKE 'partner_registered:terms=%'").get(partnerId);
assert.ok(auditReg);

// Ką tik užsiregistravęs buhalteris yra draft ir NERODOMAS /api/providers
let prof = await (await getProfile({ env, request: req('/api/partner/profile', { token }) })).json();
assert.equal(prof.profileStatus, 'draft');
assert.equal(prof.active, false);
let provs = await (await getProviders({ env })).json();
assert.equal(provs.providers.some((p) => p.id === partnerId), false);

// Buhalteris suveda kainas ir bando pats įjungti active: true -> negali savarankiškai paskelbti!
// Būsena tampa pending_review, active lieka false, viešame sąraše vis dar NERODOMAS.
const saveRes = await saveProfile({
  env,
  request: req('/api/partner/profile', {
    method: 'POST',
    token,
    body: {
      active: true,
      profileStatus: 'published',
      pricing: { model: 'package', minimum: 35, baseByForm: { iv_no_vat: 39, iv_vat: 64, mb_no_vat: 89, mb_vat: 119 } },
    },
  }),
});
assert.equal(saveRes.status, 200);
const saveData = await saveRes.json();
assert.equal(saveData.profileStatus, 'draft');
assert.equal(saveData.active, false);

// Neužpildytas profilis negali būti pateiktas – nurodomos trūkstamos dalys
const incompleteRes = await saveProfile({ env, request: req('/api/partner/profile', { method: 'POST', token, body: { submitForReview: true, name: 'Testas' } }) });
assert.equal(incompleteRes.status, 422);
const incompleteData = await incompleteRes.json();
assert.ok(incompleteData.missing.length > 0);

// Pilnai užpildytas profilis pateikiamas -> pending_review
const completeRes = await saveProfile({
  env,
  request: req('/api/partner/profile', {
    method: 'POST',
    token,
    body: {
      submitForReview: true,
      contractMode: 'standard', name: 'Testas', companyCode: '123456', address: 'Vilnius', representative: 'Vardas Pavardė', position: 'direktorius', basis: 'įstatus',
      phone: '+37060000000',
      profile: { tag: 'IV', desc: 'Aprašymas', summary: 'Išsamus', features: ['A'], software: ['B1'], legalForms: ['Individuali veikla', 'MB'] },
      pricing: { model: 'package', vatMode: 'fixed', vatAddon: 25, minimum: 35, included: { purchases: 10, sales: 10, bank: 20, employees: 1 }, rates: { purchaseInvoice: 1, saleInvoice: 1, bankImport: 1, bankPdf: 1, employee: 10, paidMember: 5, hourly: 50 }, annual: { included: false, ivBase: 45, base: 150 }, baseByForm: { iv_no_vat: 39, iv_vat: 64, mb_no_vat: 89, mb_vat: 119, uab_no_vat: 99, uab_vat: 129, ii_no_vat: 70, ii_vat: 90, vsi_no_vat: 70, vsi_vat: 90 } },
    },
  }),
});
assert.equal(completeRes.status, 200);
const completeData = await completeRes.json();
assert.equal(completeData.profileStatus, 'pending_review');
assert.equal(completeData.active, false);
sqlite.prepare("UPDATE partners SET contract_mode = 'custom_pdf' WHERE id = ?").run(partnerId);

// Redaguojant profilį termsAcceptedAt ir termsVersion turi išlikti neištrinti
const partnerRowAfterSave = sqlite.prepare('SELECT profile FROM partners WHERE id = ?').get(partnerId);
const parsedSavedProfile = JSON.parse(partnerRowAfterSave.profile || '{}');
assert.equal(parsedSavedProfile.termsAcceptedAt, parsedRegProfile.termsAcceptedAt);
assert.equal(parsedSavedProfile.termsVersion, parsedRegProfile.termsVersion);

provs = await (await getProviders({ env })).json();
assert.equal(provs.providers.some((p) => p.id === partnerId), false);

// Nepaskelbtam buhalteriui negalima pateikti viešos kliento sutarties
const blockedSign = await createRequest({
  env,
  request: req('/api/requests', {
    method: 'POST',
    body: {
      partnerId,
      providerName: 'Ona Buhalterė (IV)',
      contractMode: 'custom_pdf',
      priceEur: 64,
      summary: { legalForm: 'Individuali veikla', vat: 'Taip', employees: 0, invoices: 8 },
      client: {
        name: 'Jonas Klientas',
        code: '1234567',
        address: 'Vilniaus g. 10, Vilnius',
        representative: 'Jonas Klientas',
        position: 'Individualios veiklos vykdytojas',
        basis: 'individualios veiklos pažymą',
        email: 'jonas@klientas.lt',
        phone: '+37060012345',
      },
      signature: { fullName: 'Jonas Klientas', consent: true },
    },
  }),
});
assert.equal(blockedSign.status, 403);

// Administratorius negali paskelbti custom_pdf profilio, kol neįkeltas PDF
const pubBeforePdf = await reviewPartner({
  env,
  params: { id: partnerId },
  request: req(`/api/admin/partners/${partnerId}/review`, { method: 'POST', token: adminToken, body: { action: 'publish' } }),
});
assert.equal(pubBeforePdf.status, 422);

// Sugadintas PDF failas atmetamas su 422
const brokenPdf = Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n').toString('base64');
const badUpRes = await uploadTpl({
  env,
  request: req('/api/partner/contract-template', {
    method: 'POST',
    token,
    body: { filename: 'sugadintas.pdf', contentBase64: brokenPdf },
  }),
});
assert.equal(badUpRes.status, 422);

// Tikras 2 puslapių buhalterio sąlygų PDF įkėlimas
const customPdfDoc = await PDFDocument.create();
customPdfDoc.addPage([595, 842]);
customPdfDoc.addPage([595, 842]);
const realCustomPdfBytes = new Uint8Array(await customPdfDoc.save());
const upRes = await uploadTpl({
  env,
  request: req('/api/partner/contract-template', {
    method: 'POST',
    token,
    body: { filename: 'onos-salygos.pdf', contentBase64: Buffer.from(realCustomPdfBytes).toString('base64') },
  }),
});
assert.equal(upRes.status, 201);
const upData = await upRes.json();
assert.equal(upData.templateName, 'onos-salygos.pdf');
assert.equal(upData.pageCount, 2);
assert.ok(r2.has(`templates/${partnerId}.pdf`));

// Tiesioginė pdf-lib sujungimo ir turinio patikra (užsakymo priedas be komisinio + standartinė sutartis v2)
const sampleClient = {
  name: 'Jonas Klientas',
  code: '1234567',
  address: 'Vilniaus g. 10, Vilnius',
  representative: 'Jonas Klientas',
  position: 'Individualios veiklos vykdytojas',
  basis: 'individualios veiklos pažymą',
  email: 'jonas@klientas.lt',
  phone: '+37060012345',
};
const appendixOnlyBytes = await renderCustomOrderAppendix({
  number: 'STORNO-TEST-1',
  client: sampleClient,
  priceEur: 64,
  summary: { legalForm: 'Individuali veikla', purchases: 5, sales: 3, bank: 12, bankPayments: 4, startDate: '2026-12-01' },
  templateName: 'onos-salygos.pdf',
});
const appendixOnlyDoc = await PDFDocument.load(appendixOnlyBytes);
const appendixRawText = Buffer.from(appendixOnlyBytes).toString('latin1');
assert.ok(!/komisin|50.?200|30.?200/i.test(appendixRawText), 'Kliento priede neturi būti Storno komisinio sąlygos');

const mergedCustomBytes = await renderCustomOrderAppendix({
  number: 'STORNO-TEST-2',
  client: sampleClient,
  priceEur: 64,
  summary: { legalForm: 'Individuali veikla', purchases: 5, sales: 3, bank: 12, bankPayments: 4, startDate: '2026-12-01' },
  templateName: 'onos-salygos.pdf',
  templatePdfBytes: realCustomPdfBytes,
});
const mergedCustomDoc = await PDFDocument.load(mergedCustomBytes);
assert.equal(mergedCustomDoc.getPageCount(), appendixOnlyDoc.getPageCount() + 2);

const stdBytes = await renderStandardContract({
  number: 'STORNO-STD-1',
  client: sampleClient,
  priceEur: 90,
  summary: { legalForm: 'MB', purchases: 10, sales: 15, bank: 20, bankPayments: 5, startDate: '2026-12-01' },
});
const stdDoc = await PDFDocument.load(stdBytes);
assert.ok(stdDoc.getPageCount() >= 2);

// Administratorius suvestinėje mato 1 profilį, laukiantį patvirtinimo (pending_review)
const ovBefore = await (await adminOverview({ env, request: req('/api/admin/overview', { token: adminToken }) })).json();
assert.equal(ovBefore.partners.pendingReview, 1);
assert.equal(ovBefore.partners.published, 0);

// Administratorius patvirtina ir paskelbia profilį (pending_review -> published)
const pubRes = await reviewPartner({
  env,
  params: { id: partnerId },
  request: req(`/api/admin/partners/${partnerId}/review`, { method: 'POST', token: adminToken, body: { action: 'publish', note: 'Patvirtinta' } }),
});
assert.equal(pubRes.status, 200);
const pubData = await pubRes.json();
assert.equal(pubData.profileStatus, 'published');
assert.equal(pubData.active, true);

// Tik dabar profilis atsiranda viešame /api/providers sąraše ir skaičiuoklėje!
prof = await (await getProfile({ env, request: req('/api/partner/profile', { token }) })).json();
assert.equal(prof.profileStatus, 'published');
assert.equal(prof.active, true);
assert.equal(prof.pricing.baseByForm.iv_no_vat, 39);

provs = await (await getProviders({ env })).json();
assert.ok(provs.providers.some((p) => p.id === partnerId && p.contractMode === 'custom_pdf'));

// Kaina iš naršyklės nepriimama aklai: serveris perskaičiuoja pagal buhalterio tarifus
const signBase = {
  partnerId,
  providerName: 'Ona Buhalterė (IV)',
  contractMode: 'custom_pdf',
  summary: { legalForm: 'Individuali veikla', vat: 'Taip', employees: 0, purchases: 5, sales: 3, bank: 10, invoices: 8, startDate: '2026-12-01' },
  client: sampleClient,
  signature: { fullName: 'Jonas Klientas', consent: true },
};
const goodQuoteInput = { legalForm: 'Individuali veikla', vat: 'Taip', bankFormat: 'import', purchases: 5, sales: 3, bank: 10, employees: 0 };
const noInputRes = await createRequest({ env, request: req('/api/requests', { method: 'POST', body: { ...signBase, priceEur: 64, annualEur: 45 } }) });
assert.equal(noInputRes.status, 409);
const tamperedRes = await createRequest({ env, request: req('/api/requests', { method: 'POST', body: { ...signBase, priceEur: 1, annualEur: 45, quoteInput: goodQuoteInput } }) });
assert.equal(tamperedRes.status, 409);
const badFormRes = await createRequest({ env, request: req('/api/requests', { method: 'POST', body: { ...signBase, priceEur: 64, annualEur: 45, quoteInput: { ...goodQuoteInput, legalForm: '' } } }) });
assert.equal(badFormRes.status, 422);
const badQtyRes = await createRequest({ env, request: req('/api/requests', { method: 'POST', body: { ...signBase, priceEur: 64, annualEur: 45, quoteInput: { ...goodQuoteInput, purchases: 2.5 } } }) });
assert.equal(badQtyRes.status, 422);
const missingServiceRes = await createRequest({ env, request: req('/api/requests', { method: 'POST', body: { ...signBase, priceEur: 64, annualEur: 45, quoteInput: { ...goodQuoteInput, oss: 1 } } }) });
assert.equal(missingServiceRes.status, 422);

// Standartinio komisinio (50–200 €) patikrai nustatome registracijos datą po gruodžio 20 d.
sqlite.prepare("UPDATE partners SET created_at = '2026-12-25T10:00:00.000Z' WHERE id = ?").run(partnerId);

// Klientas pasirašo sutartį su patvirtintu buhalteriu -> Užsakymo priedas + tiesiogiai prijungtas 2 psl. PDF + 64 € komisinis
const signRes = await createRequest({
  env,
  request: req('/api/requests', {
    method: 'POST',
    body: {
      partnerId,
      providerName: 'Ona Buhalterė (IV)',
      contractMode: 'custom_pdf',
      priceEur: 64,
      annualEur: 45,
      quoteInput: { legalForm: 'Individuali veikla', vat: 'Taip', bankFormat: 'import', purchases: 5, sales: 3, bank: 10, employees: 0 },
      summary: { legalForm: 'Individuali veikla', vat: 'Taip', employees: 0, purchases: 5, sales: 3, bank: 10, bankPayments: 4, invoices: 8, startDate: '2026-12-01' },
      client: sampleClient,
      signature: { fullName: 'Jonas Klientas', consent: true },
    },
  }),
});
assert.equal(signRes.status, 201);
const signData = await signRes.json();
assert.equal(signData.contractMode, 'custom_pdf');
assert.equal(signData.commissionEur, 32);

const partnerList = await (await listPartnerReqs({ env, request: req('/api/partner/requests', { token }) })).json();
assert.equal(partnerList.requests.length, 1);
const reqId = partnerList.requests[0].id;
assert.ok(reqId);

// Patikriname, kad R2 išsaugotas užšifruotas pasirašytas PDF tikrai turi priedo puslapius + 2 buhalterio PDF puslapius
const contractRow = sqlite.prepare('SELECT id, file_key, wrapped_key FROM contracts WHERE request_id = ?').get(reqId);
assert.ok(contractRow && contractRow.file_key && r2.has(contractRow.file_key));
const storedPdfBytes = await decryptBytes(env, { ciphertext: r2.get(contractRow.file_key), wrappedKey: contractRow.wrapped_key }, `contract:${contractRow.id}`);
const storedPdfDoc = await PDFDocument.load(storedPdfBytes);
assert.ok(storedPdfDoc.getPageCount() >= appendixOnlyDoc.getPageCount() + 2);

// Komisinio atrakinimo patikra (kaip 2UNO): PRIEŠ apmokėjimą užklausa UŽRAKINTA (nėra kliento duomenų, negalima atsisiųsti PDF)
const lockedReq = await (await getPartnerReq({ env, params: { id: reqId }, request: req(`/api/partner/requests/${reqId}`, { token }) })).json();
assert.equal(lockedReq.status, 'laukia_apmokejimo');
assert.equal(lockedReq.unlocked, false);
assert.equal(lockedReq.client, undefined);
assert.equal(lockedReq.commissionEur, 32);

const lockedDl = await downloadLink({ env, params: { id: reqId }, request: req(`/api/partner/requests/${reqId}/download-link`, { method: 'POST', token }) });
assert.equal(lockedDl.status, 403);

// Administratoriaus skydelyje matoma užrakinta būsena
const adminReqsBefore = await (await adminRequests({ env, request: req('/api/admin/requests', { token: adminToken }) })).json();
assert.equal(adminReqsBefore.requests[0].unlocked, false);
assert.match(adminReqsBefore.requests[0].unlockStatusLabel, /Užrakinta/);

// Po komisinio apmokėjimo (pay-test) – kliento duomenys ir PDF ATRAKINAMI + įsigalioja 30 d. grąžinimo garantija
const paidRes = await payTest({ env, params: { id: reqId }, request: req(`/api/partner/requests/${reqId}/pay-test`, { method: 'POST', token }) });
assert.equal(paidRes.status, 200);
const paidData = await paidRes.json();
assert.equal(paidData.status, 'apmoketa');
assert.equal(paidData.unlocked, true);
assert.equal(paidData.client.email, 'jonas@klientas.lt');
assert.equal(paidData.canRequestRefund, true);
assert.ok(paidData.refundDeadlineAt);

const unlockedDl = await downloadLink({ env, params: { id: reqId }, request: req(`/api/partner/requests/${reqId}/download-link`, { method: 'POST', token }) });
assert.equal(unlockedDl.status, 200);

// Administratoriaus skydelyje matoma atrakinta būsena ir 64 € apmokėtas komisinis
const adminReqsAfter = await (await adminRequests({ env, request: req('/api/admin/requests', { token: adminToken }) })).json();
assert.equal(adminReqsAfter.requests[0].unlocked, true);
assert.match(adminReqsAfter.requests[0].unlockStatusLabel, /Atrakinta/);

// 30 d. grąžinimo prašymas ir administratoriaus patvirtinimas
const refReqRes = await refundRequest({
  env,
  params: { id: reqId },
  request: req(`/api/partner/requests/${reqId}/refund-request`, { method: 'POST', token, body: { reason: 'Klientas pasitraukė per 30 dienų' } }),
});
assert.equal(refReqRes.status, 200);
const refAppRes = await adminRefund({
  env,
  params: { id: reqId },
  request: req(`/api/admin/requests/${reqId}/refund`, { method: 'POST', token: adminToken, body: { action: 'approve', reason: 'Patvirtinta 30 d. garantija' } }),
});
assert.equal(refAppRes.status, 200);
assert.equal((await refAppRes.json()).status, 'grazinta');

// 4. Produkcijos izoliacija: APP_ENV=production nerodo demo katalogo nei per /api/providers, nei per /imone/[slug]
const { onRequestGet: listProviders } = await import('../functions/api/providers/index.js');
const { onRequestGet: imonePage } = await import('../functions/imone/[slug].js');
const prodEnv = { ...env, APP_ENV: 'production' };
const prodProviders = await (await listProviders({ env: prodEnv })).json();
assert.equal(prodProviders.providers.length, 1);
assert.equal(prodProviders.providers[0].source, 'db');
const prodDemoSlug = await imonePage({ env: prodEnv, params: { slug: 'pavyzdys-uab-skaitmenine' }, request: req('/imone/pavyzdys-uab-skaitmenine') });
assert.equal(prodDemoSlug.status, 404);
const testDemoSlug = await imonePage({ env, params: { slug: 'pavyzdys-uab-skaitmenine' }, request: req('/imone/pavyzdys-uab-skaitmenine') });
assert.equal(testDemoSlug.status, 200);
const testDemoHtml = await testDemoSlug.text();
assert.match(testDemoHtml, /Teikiamos papildomos paslaugos/);

// 5. Pranešimas administratorei tik naujos registracijos metu (ne prisijungiant prie esamos paskyros)
const { onRequestPost: partnerLogin } = await import('../functions/api/partner/login.js');
const sentMails = [];
const origFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url).includes('api.resend.com/emails')) {
    sentMails.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: 'mail_' + sentMails.length }), { status: 200 });
  }
  return origFetch(url, init);
};
try {
  const mailEnv = { ...env, RESEND_API_KEY: 're_test_key' };
  const newReg = await register({
    env: mailEnv,
    request: req('/api/partner/register', {
      method: 'POST',
      body: { email: 'visai-naujas@buhalteris.lt', name: 'MB Nauja Apskaita', termsAccepted: true },
    }),
  });
  assert.equal(newReg.status, 201);
  assert.equal(sentMails.length, 2);
  assert.deepEqual(sentMails[0].to, ['visai-naujas@buhalteris.lt']);
  assert.deepEqual(sentMails[1].to, ['info@storno.lt']);
  assert.match(sentMails[1].subject, /Nauja buhalterio registracija/);

  // Esamo vartotojo prisijungimas per /api/partner/login arba /api/partner/register NESIUNČIA laiško administratorei
  sqlite.prepare("DELETE FROM login_codes WHERE email = 'visai-naujas@buhalteris.lt'").run();
  sentMails.length = 0;
  const existLogin = await partnerLogin({
    env: mailEnv,
    request: req('/api/partner/login', { method: 'POST', body: { email: 'visai-naujas@buhalteris.lt' } }),
  });
  assert.equal(existLogin.status, 200);
  assert.equal(sentMails.length, 1);
  assert.deepEqual(sentMails[0].to, ['visai-naujas@buhalteris.lt']);

  sqlite.prepare("DELETE FROM login_codes WHERE email = 'visai-naujas@buhalteris.lt'").run();
  sentMails.length = 0;
  const existViaReg = await register({
    env: mailEnv,
    request: req('/api/partner/register', { method: 'POST', body: { email: 'visai-naujas@buhalteris.lt', termsAccepted: true } }),
  });
  assert.equal(existViaReg.status, 200);
  assert.equal(sentMails.length, 1);
  assert.deepEqual(sentMails[0].to, ['visai-naujas@buhalteris.lt']);
} finally {
  globalThis.fetch = origFetch;
}

// 6. Profilio nuotraukos / logotipo įkėlimas, apsauga nuo SVG, išsaugojimas atnaujinant profilį ir pašalinimas
const { onRequestPost: uploadAvatar, onRequestDelete: deleteAvatar } = await import('../functions/api/partner/avatar.js');
const { onRequestPost: adminUploadAvatar, onRequestDelete: adminDeleteAvatar } = await import('../functions/api/admin/partners/[id]/avatar.js');
const { onRequestGet: getAvatar } = await import('../functions/api/providers/[id]/avatar.js');

// SVG / netikras failas -> 422
const badSvg = await uploadAvatar({
  env,
  request: req('/api/partner/avatar', {
    method: 'POST',
    token,
    body: { contentBase64: 'data:image/svg+xml;base64,' + Buffer.from('<svg onload="alert(1)"></svg>').toString('base64') },
  }),
});
assert.equal(badSvg.status, 422);

// Tikras 1x1 PNG -> 201, viešai pasiekiamas, išlieka išsaugojus profilį
const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const okAv = await uploadAvatar({
  env,
  request: req('/api/partner/avatar', {
    method: 'POST',
    token,
    body: { contentBase64: 'data:image/png;base64,' + tinyPng.toString('base64') },
  }),
});
assert.equal(okAv.status, 201);
const okAvData = await okAv.json();
assert.match(okAvData.avatarUrl, /^\/api\/providers\/[^/]+\/avatar\?v=/);
assert.equal(okAvData.avatarType, 'image/png');

// Išsaugojus profilį nuotrauka neišsitrina
const resaveProf = await saveProfile({
  env,
  request: req('/api/partner/profile', { method: 'POST', token, body: { phone: '+370 630 56950' } }),
});
assert.equal(resaveProf.status, 200);
const profAfter = await (await getProfile({ env, request: req('/api/partner/profile', { token }) })).json();
assert.equal(profAfter.avatarUrl, okAvData.avatarUrl);

// Viešas avataro gavimas ir /api/providers
const pubAv = await getAvatar({ env, params: { id: partnerId }, request: req(okAvData.avatarUrl) });
assert.equal(pubAv.status, 200);
assert.equal(pubAv.headers.get('Content-Type'), 'image/png');
assert.equal(pubAv.headers.get('X-Content-Type-Options'), 'nosniff');
assert.match(pubAv.headers.get('Cache-Control'), /immutable/);
const provAfterAv = await (await listProviders({ env: prodEnv })).json();
assert.equal(provAfterAv.providers[0].avatarUrl, okAvData.avatarUrl);

// Pašalinimas -> 404
const delAv = await deleteAvatar({ env, request: req('/api/partner/avatar', { method: 'DELETE', token }) });
assert.equal(delAv.status, 200);
const goneAv = await getAvatar({ env, params: { id: partnerId }, request: req(okAvData.avatarUrl) });
assert.equal(goneAv.status, 404);

// Administratorė gali įkelti ir pašalinti nuotrauką
const admAv = await adminUploadAvatar({
  env,
  params: { id: partnerId },
  request: req(`/api/admin/partners/${partnerId}/avatar`, {
    method: 'POST',
    token: adminToken,
    body: { contentBase64: 'data:image/png;base64,' + tinyPng.toString('base64') },
  }),
});
assert.equal(admAv.status, 201);
const admDel = await adminDeleteAvatar({
  env,
  params: { id: partnerId },
  request: req(`/api/admin/partners/${partnerId}/avatar`, { method: 'DELETE', token: adminToken }),
});
assert.equal(admDel.status, 200);

// 7. Neaptarnaujamų formų kainos lieka null (be numatytųjų reikšmių) ir pateikimas nereikalauja IV/IĮ/VšĮ kainų
const mbUabSanitized = sanitizePricing({
  model: 'itemized',
  baseMode: 'by_form',
  vatMode: 'fixed',
  vatAddon: 25,
  baseByForm: {
    iv_no_vat: null, iv_vat: null,
    mb_no_vat: 100, mb_vat: 125,
    uab_no_vat: 110, uab_vat: 135,
    ii_no_vat: null, ii_vat: null,
    vsi_no_vat: null, vsi_vat: null,
  },
  rates: { purchaseInvoice: 1.2, saleInvoice: 1, bankImport: 0.3, bankPdf: 0.5, employee: 15, paidMember: 8, hourly: 50 },
});
assert.equal(mbUabSanitized.baseByForm.iv_no_vat, null);
assert.equal(mbUabSanitized.baseByForm.ii_no_vat, null);
assert.equal(mbUabSanitized.baseByForm.vsi_no_vat, null);
assert.equal(mbUabSanitized.minimum, 100);
assert.equal(mbUabSanitized.base, 100);

const mbOnlySubmit = await saveProfile({
  env,
  request: req('/api/partner/profile', {
    method: 'POST',
    token,
    body: {
      submitForReview: true,
      profile: {
        tag: 'MB ir UAB apskaita',
        desc: 'Tik MB ir UAB',
        summary: 'Tik MB ir UAB apskaita',
        features: ['Aiški kainodara'],
        software: ['Rivilė GAMA'],
        legalForms: ['MB', 'UAB'],
      },
      pricing: mbUabSanitized,
    },
  }),
});
assert.equal(mbOnlySubmit.status, 200);

// 8. Jokių išgalvotų numatytųjų kainų ir sutarčių generavimas griežtai pagal aptarnaujamas formas
const emptySan = sanitizePricing({});
assert.equal(emptySan.baseByForm.iv_no_vat, null);
assert.equal(emptySan.baseByForm.mb_no_vat, null);
assert.equal(emptySan.baseByForm.uab_no_vat, null);
assert.equal(emptySan.rates.purchaseInvoice, null);
assert.equal(emptySan.rates.employee, null);
assert.equal(emptySan.rates.hourly, null);
assert.equal(emptySan.annual.ivBase, null);
assert.equal(emptySan.annual.base, null);
assert.equal(emptySan.annual.member, null);
assert.equal(emptySan.minimum, null);

// Senos DB kainodaros su likusiomis neaptarnaujamų formų reikšmėmis valymas pagal servedLegalForms
const legacyDirty = sanitizePricing({
  model: 'itemized',
  baseByForm: { iv_no_vat: 40, iv_vat: 65, mb_no_vat: 100, mb_vat: 125, uab_no_vat: 110, uab_vat: 135, ii_no_vat: 75, ii_vat: 100, vsi_no_vat: 80, vsi_vat: 105 },
  rates: { purchaseInvoice: 1.2, saleInvoice: 1, bankImport: 0.3, bankPdf: 0.5, employee: 15, paidMember: 8, hourly: 50 },
  annual: { included: false, ivBase: 45, base: 180 },
}, { servedLegalForms: ['MB', 'UAB'] });
assert.equal(legacyDirty.baseByForm.iv_no_vat, null);
assert.equal(legacyDirty.baseByForm.iv_vat, null);
assert.equal(legacyDirty.baseByForm.ii_no_vat, null);
assert.equal(legacyDirty.baseByForm.vsi_no_vat, null);
assert.equal(legacyDirty.annual.ivBase, null);
assert.equal(legacyDirty.annual.member, null);
assert.equal(legacyDirty.baseByForm.mb_no_vat, 100);
assert.equal(legacyDirty.baseByForm.uab_no_vat, 110);

// Priedo Nr. 1 lentelė MB+UAB partneriui: jokių IV/IĮ/VšĮ ir jokių neįvestų metinių priedų
const mbUabRows = buildTariffTableRows({
  servedLegalForms: ['MB', 'UAB'],
  pricing: legacyDirty,
});
const mbUabText = mbUabRows.map((r) => r.cells.join(' | ')).join('\n');
assert.match(mbUabText, /Bazė: MB/);
assert.match(mbUabText, /Bazė: UAB/);
assert.match(mbUabText, /Metinės finansinės ataskaitos \(MB \/ UAB\)/);
assert.doesNotMatch(mbUabText, /Individuali veikla|GPM311|Bazė: IĮ|Bazė: VšĮ|MB nario metinės|Darbuotojo metinės/);

// Tik UAB partneris: nėra nei IV, nei MB, nei MB nario įkainių
const uabOnlyPricing = sanitizePricing({
  model: 'itemized',
  baseByForm: { iv_no_vat: 40, mb_no_vat: 90, uab_no_vat: 120, uab_vat: 145 },
  rates: { purchaseInvoice: 1.5, saleInvoice: 1, bankImport: 0.3, bankPdf: 0.6, employee: 18, paidMember: 8, hourly: 60 },
  annual: { included: false, ivBase: 45, base: 200, member: 10 },
}, { servedLegalForms: ['UAB'] });
const uabOnlyRows = buildTariffTableRows({ servedLegalForms: ['UAB'], pricing: uabOnlyPricing });
const uabOnlyText = uabOnlyRows.map((r) => r.cells.join(' | ')).join('\n');
assert.match(uabOnlyText, /Bazė: UAB/);
assert.match(uabOnlyText, /Metinės finansinės ataskaitos \(UAB\)/);
assert.doesNotMatch(uabOnlyText, /Individuali veikla|Bazė: MB|MB nario|Bazė: IĮ|Bazė: VšĮ/);

// Partneris dabar aptarnauja TIK MB ir UAB: /api/requests ir /api/contract-preview turi atmesti IV (422)
const ivPreviewBlocked = await contractPreview({
  env,
  request: req('/api/contract-preview', {
    method: 'POST',
    body: {
      partnerId,
      priceEur: 40,
      annualEur: 0,
      quoteInput: { legalForm: 'Individuali veikla', vat: 'Ne', bankFormat: 'import', purchases: 5, sales: 5, bank: 5, employees: 0 },
      summary: { legalForm: 'Individuali veikla', vat: 'Ne' },
      client: sampleClient,
    },
  }),
});
assert.equal(ivPreviewBlocked.status, 422);

const ivRequestBlocked = await createRequest({
  env,
  request: req('/api/requests', {
    method: 'POST',
    body: {
      partnerId,
      providerName: 'Testas',
      priceEur: 100,
      annualEur: 0,
      quoteInput: { legalForm: 'Individuali veikla', vat: 'Ne', bankFormat: 'import', purchases: 5, sales: 5, bank: 5, employees: 0 },
      summary: { legalForm: 'Individuali veikla', vat: 'Ne', purchases: 5, sales: 5, bank: 5, employees: 0, startDate: '2026-12-01' },
      client: sampleClient,
      signature: { fullName: 'Jonas Klientas', consent: true },
    },
  }),
});
assert.equal(ivRequestBlocked.status, 422);

// O aptarnaujamai formai (MB) peržiūra ir sutarties PDF veikia (200)
const mbPreviewOk = await contractPreview({
  env,
  request: req('/api/contract-preview', {
    method: 'POST',
    body: {
      partnerId,
      priceEur: 100,
      annualEur: 0,
      quoteInput: { legalForm: 'MB', vat: 'Ne', bankFormat: 'import', purchases: 0, sales: 0, bank: 0, employees: 0 },
      summary: { legalForm: 'MB', vat: 'Ne', purchases: 0, sales: 0, bank: 0, employees: 0, startDate: '2026-12-01' },
      client: sampleClient,
    },
  }),
});
assert.equal(mbPreviewOk.status, 200);
assert.equal(mbPreviewOk.headers.get('Content-Type'), 'application/pdf');
const mbPreviewDoc = await PDFDocument.load(new Uint8Array(await mbPreviewOk.arrayBuffer()));
assert.ok(mbPreviewDoc.getPageCount() >= 2);

// Ankstyvųjų buhalterių pasiūlymas: prisijungusiems iki 2026-12-20 ir nurodytiems el. paštams – 50 € komisinis iki 2027-01-31
{
  const dec15 = new Date('2026-12-15T10:00:00.000Z');
  const jan31End = new Date('2027-01-31T21:59:59.000Z'); // 2027-01-31 23:59:59 Europe/Vilnius
  const feb01 = new Date('2027-02-01T00:00:00.000Z');

  // 1. Nurodyti el. paštai (apskaita.spektras@gmail.com, buhalterijadabar@gmail.com) gauna 50 € fiksuotą komisinį iki 2027-01-31
  for (const em of ['apskaita.spektras@gmail.com', 'buhalterijadabar@gmail.com']) {
    const eff = calculateEffectiveCommissionEur(180, { partnerCreatedAt: '2026-12-25T10:00:00.000Z', partnerEmails: [em], now: jan31End });
    assert.equal(eff.commissionEur, 50);
    assert.equal(eff.standardEur, 90); // 50 % nuo 180 €
    assert.equal(eff.promo.active, true);
    // Po sausio 31 d. automatiškai grįžta standartinis komisinis
    const afterExp = calculateEffectiveCommissionEur(180, { partnerCreatedAt: '2026-12-10T10:00:00.000Z', partnerEmails: [em], now: feb01 });
    assert.equal(afterExp.commissionEur, 180);
    assert.equal(afterExp.promo.active, false);
  }

  // 2. Bet kuris buhalteris, prisijungęs iki 2026-12-31 23:59:59 LT laiku, gauna ne daugiau 50 € komisinį iki 2027-01-31
  const joinedDec20 = calculateEffectiveCommissionEur(150, { partnerCreatedAt: '2026-12-20T21:50:00.000Z', partnerEmails: ['naujas@imone.lt'], now: dec15 });
  assert.equal(joinedDec20.commissionEur, 50);
  assert.equal(joinedDec20.promo.active, true);

  // 3. Prisijungusiam po 2026-12-31 akcija netaikoma – standartinis 50 % komisinis
  const joinedDec21 = calculateEffectiveCommissionEur(150, { partnerCreatedAt: '2027-01-01T08:00:00.000Z', partnerEmails: ['veliau@imone.lt'], now: dec15 });
  assert.equal(joinedDec21.commissionEur, 75);
  assert.equal(joinedDec21.promo.active, false);

  // 4. End-to-end patikra per POST /api/requests + GET /api/partner/profile + GET /api/admin/partners
  sqlite.prepare("UPDATE partners SET created_at = '2026-12-10T10:00:00.000Z' WHERE id = ?").run(partnerId);
  const profPromo = await (await getProfile({ env, request: req('/api/partner/profile', { token }) })).json();
  assert.equal(profPromo.commissionPromo.active, true);
  assert.equal(profPromo.commissionPromo.fixedEur, 50);

  const promoSignRes = await createRequest({
    env,
    request: req('/api/requests', {
      method: 'POST',
      body: {
        partnerId,
        providerName: 'Ona Buhalterė (IV)',
        priceEur: 100,
        annualEur: 0,
        quoteInput: { legalForm: 'MB', vat: 'Ne', bankFormat: 'import', purchases: 0, sales: 0, bank: 0, employees: 0 },
        summary: { legalForm: 'MB', vat: 'Ne', purchases: 0, sales: 0, bank: 0, employees: 0, startDate: '2026-12-15' },
        client: sampleClient,
        signature: { fullName: 'Jonas Klientas', consent: true },
      },
    }),
  });
  assert.equal(promoSignRes.status, 201);
  const promoSignData = await promoSignRes.json();
  assert.equal(promoSignData.commissionEur, 50);
  const promoReqRow = sqlite.prepare('SELECT commission_eur, summary FROM requests ORDER BY created_at DESC LIMIT 1').get();
  assert.equal(promoReqRow.commission_eur, 50);
  const promoSum = JSON.parse(promoReqRow.summary);
  assert.equal(promoSum.commissionPromo.fixedEur, 50);
  assert.equal(promoSum.commissionPromo.standardEur, 100);
}

console.log('Visi Storno platformos, profilių tvirtinimo ir komisinio atrakinimo testai praėjo');
