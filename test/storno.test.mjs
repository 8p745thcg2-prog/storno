// Storno platformos naujų funkcijų testai:
// 1) Komisinio formulė (30–100 €)
// 2) Buhalterio registracija su 6 skaitmenų Resend kodu + Bearer sesija (be slapukų)
// 3) Profilio, skaičiuoklės kintamųjų kainodaros ir savo PDF įkėlimas
// 4) Kliento pasirašymas su Custom PDF + Storno užsakymo priedu (/EmbeddedFiles)
// 5) /api/providers sujungia aktyvius D1 buhalterius su katalogu
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { b64encode } from '../functions/_lib/crypto.js';
import { calculateCommissionEur, calculateQuote } from '../functions/_lib/pricing.js';
import { onRequestPost as register } from '../functions/api/partner/register.js';
import { onRequestPost as verify } from '../functions/api/partner/verify.js';
import { onRequestGet as getProfile, onRequestPost as saveProfile } from '../functions/api/partner/profile.js';
import { onRequestPost as uploadTpl } from '../functions/api/partner/contract-template.js';
import { onRequestGet as getProviders } from '../functions/api/providers/index.js';
import { onRequestPost as createRequest } from '../functions/api/requests.js';

// 1. Komisinio taisyklė: min 30 €, max 100 €, tarp jų – tiksli 1 mėn. kliento kaina
assert.equal(calculateCommissionEur(20), 30);
assert.equal(calculateCommissionEur(40), 40);
assert.equal(calculateCommissionEur(65), 65);
assert.equal(calculateCommissionEur(90), 90);
assert.equal(calculateCommissionEur(120), 100);
assert.equal(calculateCommissionEur(250), 100);

// 2. Skaičiuoklės kintamųjų kainodara pagal IV / MB ir PVM statusą
const qIv = calculateQuote({ baseByForm: { iv_no_vat: 40, iv_vat: 65, mb_no_vat: 90, mb_vat: 120 } }, { legalForm: 'Individuali veikla', vat: 'Ne', invoices: 5, bank: 10, employees: 0 });
assert.equal(qIv.monthly, 40);
assert.equal(qIv.commissionEur, 40);

const qMbVat = calculateQuote({ baseByForm: { iv_no_vat: 40, iv_vat: 65, mb_no_vat: 90, mb_vat: 120 } }, { legalForm: 'MB', vat: 'Taip', invoices: 10, bank: 10, employees: 1 });
assert.equal(qMbVat.monthly, 120);
assert.equal(qMbVat.commissionEur, 100);

// 3. Pilnas buhalterio registracijos, PDF įkėlimo ir kliento sutarties ciklas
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
const env = { APP_ENV: 'test', DB, CONTRACTS, MASTER_KEY: b64encode(crypto.getRandomValues(new Uint8Array(32))) };
const O = 'https://storno.lt';
const req = (path, { method = 'GET', body, token } = {}) => new Request(O + path, {
  method,
  headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

// Registracija
const regRes = await register({
  env,
  request: req('/api/partner/register', {
    method: 'POST',
    body: {
      email: 'naujas@buhalteris.lt',
      name: 'Ona Buhalterė (IV)',
      legalForm: 'Individuali veikla',
      companyCode: '1455349',
      phone: '+370 641 11306',
      representative: 'Ona Buhalterė',
      contractMode: 'custom_pdf',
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

// Profilio ir kainodaros išsaugojimas + aktyvavimas
const saveRes = await saveProfile({
  env,
  request: req('/api/partner/profile', {
    method: 'POST',
    token,
    body: {
      active: true,
      pricing: { model: 'package', minimum: 35, baseByForm: { iv_no_vat: 39, iv_vat: 64, mb_no_vat: 89, mb_vat: 119 } },
    },
  }),
});
assert.equal(saveRes.status, 200);

// Savo sąlygų PDF įkėlimas
const fakePdf = Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n').toString('base64');
const upRes = await uploadTpl({
  env,
  request: req('/api/partner/contract-template', {
    method: 'POST',
    token,
    body: { filename: 'onos-salygos.pdf', contentBase64: fakePdf },
  }),
});
assert.equal(upRes.status, 201);
const upData = await upRes.json();
assert.equal(upData.templateName, 'onos-salygos.pdf');
assert.ok(r2.has(`templates/${partnerId}.pdf`));

// Profilio nuskaitymas
const prof = await (await getProfile({ env, request: req('/api/partner/profile', { token }) })).json();
assert.equal(prof.contractMode, 'custom_pdf');
assert.equal(prof.pricing.baseByForm.iv_no_vat, 39);

// /api/providers grąžina ką tik aktyvuotą buhalterį kartu su katalogu
const provs = await (await getProviders({ env })).json();
assert.ok(provs.providers.some((p) => p.id === partnerId && p.contractMode === 'custom_pdf'));

// Klientas pasirašo sutartį su šiuo buhalteriu -> sugeneruojamas Užsakymo priedas su įterptu PDF + 64 € komisinis
const signRes = await createRequest({
  env,
  request: req('/api/requests', {
    method: 'POST',
    body: {
      partnerId,
      providerName: 'Ona Buhalterė (IV)',
      contractMode: 'custom_pdf',
      priceEur: 64,
      summary: { legalForm: 'Individuali veikla', vat: 'Taip', employees: 0, invoices: 8, startDate: '2026-12-01' },
      client: {
        name: 'Jonas Klientas',
        code: '1234567',
        address: 'Vilniaus g. 10, Vilnius',
        representative: 'Jonas Klientas',
        position: 'Individualios veiklos vykdytojas',
        basis: 'individualios veiklos pažymą',
        email: 'jonas@klientas.lt',
      },
      signature: { fullName: 'Jonas Klientas', consent: true },
    },
  }),
});
assert.equal(signRes.status, 201);
const signData = await signRes.json();
assert.equal(signData.contractMode, 'custom_pdf');
assert.equal(signData.commissionEur, 64);

console.log('Visi Storno platformos testai praėjo');
