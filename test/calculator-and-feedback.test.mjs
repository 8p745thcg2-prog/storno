// Storno skaičiuoklės aritmetikos, 3 pavyzdinių profilių ir „Turite pastabų?“ valdiklio testai.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { calculateQuote, OPTIONAL_RATE_KEYS } from '../functions/_lib/pricing.js';
import { onRequestGet as listProviders } from '../functions/api/providers/index.js';
import { onRequestGet as imonePage } from '../functions/imone/[slug].js';
import { onRequestPost as submitFeedback } from '../functions/api/feedback.js';

const round2 = (n) => Math.round(Number(n) * 100) / 100;
const assertRowsMatchTotal = (q, label) => {
  const sum = round2(q.rows.reduce((s, r) => s + r.value, 0));
  assert.equal(sum, q.monthly, `${label}: eilučių suma (${sum}) turi tiksliai sutapti su mėnesio kaina (${q.monthly})`);
};

// 1. Paketo (split) modelis + MB nariai su išmokomis + PDF banko išrašas + papildomos paslaugos + float apvalinimas
const pkgPricing = {
  model: 'package',
  includedMode: 'split',
  vatMode: 'fixed',
  vatAddon: 25,
  minimum: 50,
  baseByForm: { iv_no_vat: 40, iv_vat: 65, mb_no_vat: 90, mb_vat: 115, uab_no_vat: 110, uab_vat: 135, ii_no_vat: 75, ii_vat: 100, vsi_no_vat: 80, vsi_vat: 105 },
  included: { purchases: 10, sales: 10, bank: 20, employees: 1 },
  rates: {
    purchaseInvoice: 1.5,
    saleInvoice: 1.15,
    bankImport: 0.3,
    bankPdf: 0.65,
    employee: 18,
    paidMember: 9.5,
    bankPayment: 2.0,
    fx: 1.33,
    stockSummary: 0,
    asset: 0,
    vehicle: 0,
    oss: 25,
    svs: 12,
    cash: 0.85,
  },
  annual: { included: false, ivBase: 45, base: 150, member: 8, employee: 4, asset: 2, vehicle: 15 },
};

// MB su PVM: bazė 115 + (17-10)*1.5=10.50 + (13-10)*1.15=3.45 + (27-20)*0.65=4.55 + (3-1)*18=36 + 2*9.5=19 + 4*2=8 + 3*1.33=3.99 + stockSummary(0)=0 + oss(25)=25
// Suma: 115 + 10.50 + 3.45 + 4.55 + 36 + 19 + 8 + 3.99 + 25 = 225.49
const qSplit = calculateQuote(pkgPricing, {
  legalForm: 'MB',
  vat: 'Taip',
  purchases: 17,
  sales: 13,
  bank: 27,
  bankFormat: 'pdf',
  employees: 3,
  members: 2,
  paidMember: 2,
  bankPayment: 4,
  fx: 3,
  stockSummary: 1,
  oss: 1,
  assets: 5,
  vehicles: 1,
});
assert.equal(qSplit.eligible, true);
assert.equal(qSplit.monthly, 225.49);
assertRowsMatchTotal(qSplit, 'MB split');
// Metinės MB: 150 + 2*8 + 3*4 + 5*2 + 1*15 = 203
assert.equal(qSplit.annual, 203);

// 2. Minimalaus mokesčio grindys (IV be PVM bazė 40 < minimum 50 -> 50.00)
const qFloor = calculateQuote(pkgPricing, {
  legalForm: 'Individuali veikla',
  vat: 'Ne',
  purchases: 3,
  sales: 2,
  bank: 5,
  employees: 0,
});
assert.equal(qFloor.monthly, 50);
assertRowsMatchTotal(qFloor, 'IV floor');
assert.equal(qFloor.annual, 45);

// 3. PVM procentinis režimas (+20%) + bendras operacijų limitas (combined)
const combPctPricing = {
  model: 'package',
  includedMode: 'combined',
  vatMode: 'percent',
  vatPercent: 20,
  minimum: 50,
  baseByForm: { iv_no_vat: 40, mb_no_vat: 80, uab_no_vat: 100, ii_no_vat: 70, vsi_no_vat: 70 },
  included: { totalOps: 40, employees: 1 },
  rates: { extraOp: 0.75, employee: 20, paidMember: 10, bankPayment: 1.5 },
  annual: { included: true },
};
// UAB su PVM (+20%): bazė 100 + (20+15+25-40=20)*0.75=15 + (2-1)*20=20 + 4*1.5=6 => 141 * 1.2 = 169.20
const qComb = calculateQuote(combPctPricing, {
  legalForm: 'UAB',
  vat: 'Taip',
  purchases: 20,
  sales: 15,
  bank: 25,
  employees: 2,
  bankPayment: 4,
});
assert.equal(qComb.monthly, 169.2);
assert.equal(qComb.annual, 0);
assertRowsMatchTotal(qComb, 'UAB combined percent VAT');

// 4. Kintamas (itemized) modelis – jokie kiekiai neįskaičiuoti, skaičiuojamas kiekvienas vienetas
const itemizedPricing = {
  model: 'itemized',
  vatMode: 'by_form',
  minimum: 40,
  baseByForm: { iv_no_vat: 35, iv_vat: 55, mb_no_vat: 60, mb_vat: 85, uab_no_vat: 70, uab_vat: 95, ii_no_vat: 50, ii_vat: 75, vsi_no_vat: 50, vsi_vat: 75 },
  included: { purchases: 99, sales: 99, bank: 99, employees: 99 },
  rates: { purchaseInvoice: 1.25, saleInvoice: 0.9, bankImport: 0.3, employee: 15, paidMember: 8 },
  annual: { included: false, ivBase: 40, base: 140 },
};
// IV be PVM: bazė 35 + 3*1.25=3.75 + 4*0.9=3.60 + 3*0.3=0.90 = 43.25
const qItemized = calculateQuote(itemizedPricing, {
  legalForm: 'Individuali veikla',
  vat: 'Ne',
  purchases: 3,
  sales: 4,
  bank: 3,
  bankFormat: 'import',
  employees: 0,
});
assert.equal(qItemized.monthly, 43.25);
assertRowsMatchTotal(qItemized, 'IV itemized float');

// 5. Kiekviena iš 17 pasirenkamų paslaugų: null = neteikia (eligible=false)
for (const key of OPTIONAL_RATE_KEYS) {
  const inp = { legalForm: 'UAB', vat: key === 'svs' ? 'SVS' : 'Ne', purchases: 5, sales: 5, bank: 5 };
  inp[key] = 1;
  const qMiss = calculateQuote(itemizedPricing, inp);
  assert.equal(qMiss.eligible, false, `Paslauga ${key} turi atmesti neteikiantį buhalterį`);
}

// 6. 3 pavyzdiniai profiliai produkcijoje (kol 0 realių) -> dingsta iškart paskelbus 1 realų buhalterį
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
const stmt = (sql) => ({
  _sql: sql, _args: [],
  bind(...a) { return { ...this, _args: a }; },
  async run() { const r = sqlite.prepare(this._sql).run(...this._args); return { success: true, meta: { changes: r.changes } }; },
  async first() { return sqlite.prepare(this._sql).get(...this._args) ?? null; },
  async all() { return { results: sqlite.prepare(this._sql).all(...this._args) }; },
});
const DB = { prepare: stmt };
const prodEnv = { APP_ENV: 'production', ADMIN_EMAILS: 'info@storno.lt', DB };

const emptyProdList = await (await listProviders({ env: prodEnv })).json();
assert.equal(emptyProdList.providers.length, 3);
assert.ok(emptyProdList.providers.every((p) => p.isSample === true && p.source === 'sample'));

const sampleSlugRes = await imonePage({ env: prodEnv, params: { slug: 'pavyzdys-uab-skaitmenine' }, request: new Request('https://storno.lt/imone/pavyzdys-uab-skaitmenine') });
assert.equal(sampleSlugRes.status, 200);
assert.match(await sampleSlugRes.text(), /Pavyzdinis profilis/);

// Pridėjus 1 realų paskelbtą buhalterį -> pavyzdiniai dingsta automatiškai
sqlite.prepare(
  "INSERT INTO partners (id, name, legal_form, company_code, notify_emails, contract_mode, active, profile_status) VALUES ('real-1', 'UAB Reali Apskaita', 'UAB', '309999999', '[]', 'standard', 1, 'published')"
).run();
const realProdList = await (await listProviders({ env: prodEnv })).json();
assert.equal(realProdList.providers.length, 1);
assert.equal(realProdList.providers[0].id, 'real-1');
assert.equal(realProdList.providers[0].isSample, undefined);

const hiddenSampleSlug = await imonePage({ env: prodEnv, params: { slug: 'pavyzdys-uab-skaitmenine' }, request: new Request('https://storno.lt/imone/pavyzdys-uab-skaitmenine') });
assert.equal(hiddenSampleSlug.status, 404);

// 7. „Turite pastabų?“ API (/api/feedback)
const fbReq = (body) => new Request('https://storno.lt/api/feedback', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: 'https://storno.lt' },
  body: JSON.stringify(body),
});

assert.equal((await submitFeedback({ env: prodEnv, request: fbReq({ message: 'a' }) })).status, 422);
assert.equal((await submitFeedback({ env: prodEnv, request: fbReq({ message: 'Gera svetainė', email: 'blogas' }) })).status, 422);

// Be el. pašto (neprivaloma)
const fbNoEmail = await submitFeedback({ env: prodEnv, request: fbReq({ message: 'Labai patogi skaičiuoklė!', page: '/' }) });
assert.equal(fbNoEmail.status, 201);

// Su el. paštu
const fbWithEmail = await submitFeedback({ env: prodEnv, request: fbReq({ message: 'Norėčiau papildomo filtro.', email: 'lankytojas@imone.lt', page: '/imones.html' }) });
assert.equal(fbWithEmail.status, 201);

// Spamo honeypot -> priima tyliai, bet neįrašo į DB
const fbBot = await submitFeedback({ env: prodEnv, request: fbReq({ message: 'Buy spam', website: 'http://spam.test' }) });
assert.equal(fbBot.status, 201);

const fbRows = sqlite.prepare('SELECT message, email, page_url FROM feedback ORDER BY rowid').all();
assert.equal(fbRows.length, 2);
assert.equal(fbRows[0].email, null);
assert.equal(fbRows[1].email, 'lankytojas@imone.lt');
assert.equal(fbRows[1].page_url, '/imones.html');

console.log('Visi skaičiuoklės aritmetikos, 3 pavyzdinių profilių ir atsiliepimų testai praėjo');
