// Prieš paleidimą sutvarkytų rizikų testai:
// 1) Paysera sveikojo skaičiaus centų formatas (createOrder / createPaymentLink)
// 2) Paysera webhook: mokėjimas po termino (pažymimas grąžinimui + pranešimas administratorei ir buhalteriui)
// 3) Paysera webhook: sumos / valiutos neatitikimas (neatrakinama + pranešimas administratorei)
// 4) Signa PDF parašo tikrinimas (nepasirašytas PDF atmetamas, PAdES PDF priimamas)
// 5) Cron Signa pakartotinis tikrinimas (atkuria pasirašytą užklausą prieš 24 val. atšaukimą)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createOrder, createPaymentLink } from '../functions/_lib/paysera.js';
import { onRequestPost as payseraWebhook } from '../functions/api/payments/paysera-webhook.js';
import { pdfHasSignature, completeIfSignedSigna } from '../functions/_lib/signa-check.js';
import { onRequestPost as runCron } from '../functions/api/cron/reminders.js';
import { onRequestPost as declineRequest } from '../functions/api/partner/requests/[id]/decline.js';
import { onRequestGet as getProviders } from '../functions/api/providers/index.js';
import { onRequestPost as contractPreview } from '../functions/api/contract-preview.js';
import { b64encode, encryptField, sha256Hex } from '../functions/_lib/crypto.js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
const stmt = (sql) => ({
  _sql: sql,
  _args: [],
  bind(...a) { return { ...this, _args: a }; },
  async run() { const r = sqlite.prepare(this._sql).run(...this._args); return { meta: { changes: r.changes } }; },
  async first() { return sqlite.prepare(this._sql).get(...this._args) ?? null; },
  async all() { return { results: sqlite.prepare(this._sql).all(...this._args) }; },
});
const DB = { prepare: stmt, async batch(l) { for (const s of l) await s.run(); } };
const r2 = new Map();
const CONTRACTS = {
  async put(k, v) { r2.set(k, v); },
  async delete(k) { r2.delete(k); },
};

const env = {
  APP_ENV: 'production',
  DB,
  CONTRACTS,
  MASTER_KEY: b64encode(crypto.getRandomValues(new Uint8Array(32))),
  CRON_SECRET: 'cron-secret-123',
  RESEND_API_KEY: 're_test',
  ADMIN_EMAIL: 'info@storno.lt',
  PAYSERA_CLIENT_ID: 'cid',
  PAYSERA_CLIENT_SECRET: 'csecret',
  PAYSERA_PROJECT_ID: 'proj-1',
  SIGNA_CID: 'signa-cid',
  SIGNA_BASE_URL: 'https://signa-proxy.example',
};

const sentMails = [];
const payseraPayloads = [];
let mockPayseraOrder = null;
const mockSignaDownloads = new Map();

globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('api.resend.com/emails')) {
    sentMails.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: 'mail-' + sentMails.length }), { status: 200 });
  }
  if (u.includes('/openid-connect/token')) {
    return new Response(JSON.stringify({ access_token: 'tok-1' }), { status: 200 });
  }
  if (u.includes('/merchant-order/integration/v1/orders') && init.method === 'POST') {
    const body = JSON.parse(init.body);
    payseraPayloads.push({ kind: 'order', body });
    return new Response(JSON.stringify({ order_id: 'ord-created-1' }), { status: 201 });
  }
  if (u.includes('/checkout-payment-link/integration/v1/payment-links') && init.method === 'POST') {
    const body = JSON.parse(init.body);
    payseraPayloads.push({ kind: 'link', body });
    return new Response(JSON.stringify({ link_id: 'lnk-1', payment_URL: 'https://pay.paysera.com/x' }), { status: 201 });
  }
  if (u.includes('/merchant-order/integration/v1/orders/') && (!init.method || init.method === 'GET')) {
    return new Response(JSON.stringify(mockPayseraOrder), { status: 200 });
  }
  if (u.includes('/app/api/rs/link/download')) {
    const params = new URLSearchParams(init.body);
    const uid = params.get('docExtUid');
    const bytes = mockSignaDownloads.get(uid);
    if (!bytes) return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
    return new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/pdf' } });
  }
  throw new Error('Netikėtas fetch: ' + u);
};

// 1. Paysera createOrder / createPaymentLink siunčia sveikuosius skaičius (centus)
await createOrder(env, {
  reference: 'ref-1',
  amountCents: 7500,
  successUrl: 'https://storno.lt/ok',
  failureUrl: 'https://storno.lt/fail',
  callbackUrl: 'https://storno.lt/cb',
});
await createPaymentLink(env, { orderId: 'ord-created-1', amountCents: 7500, name: 'Storno', lifetime: 3600 });
assert.equal(typeof payseraPayloads[0].body.purchase.amount, 'number');
assert.equal(payseraPayloads[0].body.purchase.amount, 7500);
assert.equal(typeof payseraPayloads[1].body.purchase.amount, 'number');
assert.equal(payseraPayloads[1].body.purchase.amount, 7500);
assert.equal(payseraPayloads[1].body.lifetime, 3600);

// Paruošiame partnerį DB
sqlite.exec("INSERT INTO partners (id, name, notify_emails, active, profile_status) VALUES ('p1', 'UAB Skaičiai', '[\"buh@skaiciai.lt\"]', 1, 'published')");

// 2. Mokėjimas po termino (request status = 'pasibaige_terminas')
sqlite.prepare(
  "INSERT INTO requests (id, status, partner_id, summary, price_eur, commission_eur, deadline_at) VALUES ('req_late_01', 'pasibaige_terminas', 'p1', ?, 90, 90, '2026-01-01T15:00:00.000Z')"
).run(JSON.stringify({ number: 'STORNO-LATE-1' }));
sqlite.prepare(
  "INSERT INTO payments (id, request_id, provider, provider_order_id, amount_cents, currency, status) VALUES ('pay_late_1', 'req_late_01', 'paysera', 'ord-late-1', 9000, 'EUR', 'pradeta')"
).run();

mockPayseraOrder = { id: 'ord-late-1', status: 'paid', amount: 9000, amount_paid: 9000, currency: 'EUR', tip_amount: null };
const lateRes = await payseraWebhook({
  env,
  request: new Request('https://storno.lt/api/payments/paysera-webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order: { paysera_order_id: 'ord-late-1' } }),
  }),
});
assert.equal(lateRes.status, 200);

const reqLate = sqlite.prepare("SELECT status, refund_status, refund_reason FROM requests WHERE id = 'req_late_01'").get();
assert.equal(reqLate.status, 'pasibaige_terminas', 'Po termino apmokėta užklausa neturi būti atrakinama');
assert.equal(reqLate.refund_status, 'requested', 'Užklausa turi būti pažymėta kaip laukianti grąžinimo');
assert.match(reqLate.refund_reason, /ord-late-1/);

const payLate = sqlite.prepare("SELECT status, refund_reason, paid_at FROM payments WHERE id = 'pay_late_1'").get();
assert.equal(payLate.status, 'apmoketa');
assert.ok(payLate.paid_at);
assert.match(payLate.refund_reason, /po termino/i);

const lateAdminMail = sentMails.find((m) => m.to.includes('info@storno.lt') && /mokėjimas po termino/i.test(m.subject));
assert.ok(lateAdminMail, 'Administratorei turi būti išsiųstas skubus laiškas dėl mokėjimo po termino');
assert.match(lateAdminMail.text, /ord-late-1/);
const latePartnerMail = sentMails.find((m) => m.to.includes('buh@skaiciai.lt') && /po termino/i.test(m.subject));
assert.ok(latePartnerMail, 'Buhalteriui turi būti pranešta, kad mokėjimas gautas po termino ir bus grąžintas');

const lateAudit = sqlite.prepare("SELECT action FROM audit_log WHERE object_id = 'req_late_01' AND action = 'payment_paid_late:pasibaige_terminas'").get();
assert.ok(lateAudit, 'Audito žurnale turi būti užfiksuotas pavėluotas mokėjimas');

// 3. Sumos neatitikimas (pvz., sumokėta per mažai arba su arbatpinigiais, nepadengiančiais sąskaitos)
sqlite.prepare(
  "INSERT INTO requests (id, status, partner_id, summary, price_eur, commission_eur, deadline_at) VALUES ('req_mis_01', 'laukia_apmokejimo', 'p1', ?, 100, 100, '2099-01-01T15:00:00.000Z')"
).run(JSON.stringify({ number: 'STORNO-MIS-1' }));
sqlite.prepare(
  "INSERT INTO payments (id, request_id, provider, provider_order_id, amount_cents, currency, status) VALUES ('pay_mis_1', 'req_mis_01', 'paysera', 'ord-mis-1', 10000, 'EUR', 'pradeta')"
).run();

mockPayseraOrder = { id: 'ord-mis-1', status: 'paid', amount: 10000, amount_paid: 100, currency: 'EUR' };
await payseraWebhook({
  env,
  request: new Request('https://storno.lt/api/payments/paysera-webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order: { paysera_order_id: 'ord-mis-1' } }),
  }),
});
assert.equal(sqlite.prepare("SELECT status FROM requests WHERE id = 'req_mis_01'").get().status, 'laukia_apmokejimo');
assert.ok(sentMails.some((m) => m.to.includes('info@storno.lt') && /neatitikimas/i.test(m.subject)), 'Sumos neatitikimas turi pranešti administratorei');

// 4. Signa PDF parašo tikrinimas
const enc = new TextEncoder();
const unsignedPdf = enc.encode('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n' + ' '.repeat(300) + '\n%%EOF');
const zeroPlaceholderPdf = enc.encode('%PDF-1.4\n/Type /Sig /SubFilter /ETSI.CAdES.detached /ByteRange [0 10 20 30] /Contents <' + '0'.repeat(128) + '>\n' + ' '.repeat(200) + '\n%%EOF');
const signedPdf = enc.encode('%PDF-1.4\n/Type /Sig /SubFilter /ETSI.CAdES.detached /ByteRange [0 120 260 400] /Contents <308205ab' + 'ab'.repeat(60) + '>\n' + ' '.repeat(200) + '\n%%EOF');

assert.equal(pdfHasSignature(unsignedPdf), false, 'Nepasirašytas PDF turi būti atmestas');
assert.equal(pdfHasSignature(zeroPlaceholderPdf), false, 'Tuščias nulių parašo ruošinys turi būti atmestas');
assert.equal(pdfHasSignature(signedPdf), true, 'Tikras PAdES PDF parašas turi būti priimtas');

// Signa callback su nepasirašytu PDF negali užbaigti sutarties
const oldTime = new Date(Date.now() - 25 * 3600e3).toISOString();
sqlite.prepare(
  "INSERT INTO requests (id, status, partner_id, summary, price_eur, commission_eur, created_at, updated_at) VALUES ('req_sig_un', 'laukia_kliento_paraso', 'p1', ?, 80, 80, ?, ?)"
).run(JSON.stringify({ number: 'STORNO-SIG-UN' }), oldTime, oldTime);
sqlite.prepare(
  "INSERT INTO contracts (id, request_id, signing_provider) VALUES ('ctr_sig_un', 'req_sig_un', 'signa')"
).run();
mockSignaDownloads.set('ctr_sig_un', unsignedPdf);

const unRes = await completeIfSignedSigna(env, {
  contractId: 'ctr_sig_un',
  requestId: 'req_sig_un',
  docExtUid: 'ctr_sig_un',
  origin: 'https://storno.lt',
});
assert.equal(unRes.signed, false);
assert.equal(unRes.unsigned, true);
assert.equal(sqlite.prepare("SELECT status FROM requests WHERE id = 'req_sig_un'").get().status, 'laukia_kliento_paraso');
assert.ok(sqlite.prepare("SELECT action FROM audit_log WHERE object_id = 'req_sig_un' AND action = 'signa_unsigned_pdf_rejected'").get());

// 5. Cron Signa pakartotinis tikrinimas: pasirašyta, bet callback nepasiekė -> atkurta prieš 24 val. atšaukimą
sqlite.prepare(
  "INSERT INTO requests (id, status, partner_id, summary, price_eur, commission_eur, created_at, updated_at) VALUES ('req_sig_ok', 'laukia_kliento_paraso', 'p1', ?, 120, 120, ?, ?)"
).run(JSON.stringify({ number: 'STORNO-SIG-OK' }), oldTime, oldTime);
sqlite.prepare(
  "INSERT INTO contracts (id, request_id, signing_provider) VALUES ('ctr_sig_ok', 'req_sig_ok', 'signa')"
).run();
mockSignaDownloads.set('ctr_sig_ok', signedPdf);

const cronRes = await (await runCron({
  env,
  request: new Request('https://storno.lt/api/cron/reminders', {
    method: 'POST',
    headers: { 'X-Cron-Key': env.CRON_SECRET },
  }),
})).json();

assert.equal(cronRes.ok, true);
assert.equal(cronRes.signaChecked, 2);
assert.equal(cronRes.signaRecovered, 1);
assert.equal(sqlite.prepare("SELECT status FROM requests WHERE id = 'req_sig_ok'").get().status, 'laukia_apmokejimo', 'Pasirašyta Signa užklausa turi būti atkurta cron pagalba');
assert.equal(sqlite.prepare("SELECT status FROM requests WHERE id = 'req_sig_un'").get().status, 'atsaukta', 'Nepasirašyta >24 val. užklausa turi būti atšaukta');
assert.ok(sqlite.prepare("SELECT action FROM audit_log WHERE object_id = 'req_sig_ok' AND action = 'signa_signed_cron_recovered'").get());

// 6. Buhalterio atsisakymas (decline): informuojamas klientas ir administratorė; po 3 nepasirašytų sutarčių profilis paslepiamas automatiškai
sqlite.exec("INSERT INTO partners (id, name, notify_emails, active, profile_status) VALUES ('p_strike', 'UAB Vėluotojas', '[\"vel@imone.lt\"]', 1, 'published')");
sqlite.exec("INSERT INTO partner_users (id, partner_id, email) VALUES ('u_strike', 'p_strike', 'vel@imone.lt')");
const partnerToken = b64encode(crypto.getRandomValues(new Uint8Array(32)));
const partnerTokHash = await sha256Hex(new TextEncoder().encode(partnerToken));
sqlite.prepare("INSERT INTO sessions (id, user_id, role, expires_at, mfa_ok) VALUES (?, 'u_strike', 'partner', '2099-01-01T00:00:00Z', 1)").run(partnerTokHash);

// Pirmos 2 nepasirašytos sutartys: 1 praleistas terminas + 1 atsisakymas -> profilis dar aktyvus
const recentIso = new Date().toISOString();
sqlite.prepare("INSERT INTO requests (id, status, partner_id, summary, price_eur, updated_at) VALUES ('req_st_0001', 'pasibaige_terminas', 'p_strike', ?, 90, ?)").run(JSON.stringify({ number: 'STORNO-ST-1' }), recentIso);

const addDeclinable = async (reqId, ctrId, number, clientEmail) => {
  const encClient = await encryptField(env, JSON.stringify({ name: 'UAB Klientas', email: clientEmail }), `request:${reqId}`);
  sqlite.prepare("INSERT INTO requests (id, status, partner_id, client_enc, summary, price_eur, deadline_at) VALUES (?, 'laukia_apmokejimo', 'p_strike', ?, ?, 110, '2099-01-01T15:00:00Z')").run(reqId, encClient, JSON.stringify({ number }));
  sqlite.prepare("INSERT INTO contracts (id, request_id, client_signed_at) VALUES (?, ?, ?)").run(ctrId, reqId, recentIso);
};

await addDeclinable('req_st_0002', 'ctr_st_0002', 'STORNO-ST-2', 'klientas2@verslas.lt');
const dec2 = await declineRequest({
  env,
  params: { id: 'req_st_0002' },
  request: new Request('https://storno.lt/api/partner/requests/req_st_0002/decline', {
    method: 'POST',
    headers: { Origin: 'https://storno.lt', Authorization: `Bearer ${partnerToken}` },
  }),
});
assert.equal(dec2.status, 200);
const dec2Json = await dec2.json();
assert.equal(dec2Json.autoHidden, false, 'Po 2 nepasirašytų sutarčių profilis dar neturi būti paslėptas');
assert.ok(sentMails.some((m) => m.to.includes('klientas2@verslas.lt') && /negali priimti užsakymo/i.test(m.subject)), 'Klientui turi būti išsiųstas laiškas atsisakius užsakymo');
assert.equal(sqlite.prepare("SELECT active, profile_status FROM partners WHERE id = 'p_strike'").get().active, 1);

// 3-ia nepasirašyta sutartis -> profilis paslepiamas automatiškai, išnyksta iš /api/providers, siunčiami laiškai
await addDeclinable('req_st_0003', 'ctr_st_0003', 'STORNO-ST-3', 'klientas3@verslas.lt');
const dec3 = await declineRequest({
  env,
  params: { id: 'req_st_0003' },
  request: new Request('https://storno.lt/api/partner/requests/req_st_0003/decline', {
    method: 'POST',
    headers: { Origin: 'https://storno.lt', Authorization: `Bearer ${partnerToken}` },
  }),
});
assert.equal(dec3.status, 200);
const dec3Json = await dec3.json();
assert.equal(dec3Json.autoHidden, true, 'Po 3 nepasirašytų sutarčių profilis turi būti automatiškai paslėptas');

const hiddenPartner = sqlite.prepare("SELECT active, profile_status, review_note FROM partners WHERE id = 'p_strike'").get();
assert.equal(hiddenPartner.active, 0);
assert.equal(hiddenPartner.profile_status, 'rejected');
assert.match(hiddenPartner.review_note, /automatiškai paslėptas/i);

assert.ok(sentMails.some((m) => m.to.includes('klientas3@verslas.lt') && /negali priimti užsakymo/i.test(m.subject)));
assert.ok(sentMails.some((m) => m.to.includes('vel@imone.lt') && /laikinai paslėptas/i.test(m.subject)), 'Buhalteriui turi būti pranešta apie automatinį paslėpimą');
assert.ok(sentMails.some((m) => m.to.includes('info@storno.lt') && /Profilis automatiškai paslėptas: UAB Vėluotojas/i.test(m.subject)), 'Administratorei turi būti pranešta apie automatinį paslėpimą');

// Nebėra viešame /api/providers sąraše
const provList = await (await getProviders({ env })).json();
assert.equal(provList.providers.some((p) => p.id === 'p_strike'), false, 'Paslėptas buhalteris neturi būti rodomas viešame sąraše');

// 7. Administratorės atkūrimas (reviewed_at) pradeda 3 kartų skaičiavimą iš naujo
const futureReapprove = new Date(Date.now() + 60e3).toISOString();
sqlite.prepare("UPDATE partners SET active = 1, profile_status = 'published', reviewed_at = ? WHERE id = 'p_strike'").run(futureReapprove);
await addDeclinable('req_st_0004', 'ctr_st_0004', 'STORNO-ST-4', 'klientas4@verslas.lt');
// Nustatome šį atsisakymą vykstantį po atkūrimo (1 naujas atvejis < 3)
const dec4 = await declineRequest({
  env,
  params: { id: 'req_st_0004' },
  request: new Request('https://storno.lt/api/partner/requests/req_st_0004/decline', {
    method: 'POST',
    headers: { Origin: 'https://storno.lt', Authorization: `Bearer ${partnerToken}` },
  }),
});
assert.equal((await dec4.json()).autoHidden, false, 'Po administratorės atkūrimo seni atvejai neturi iškart vėl paslėpti profilio');

// 8. Pilnos sutarties PDF peržiūra (POST /api/contract-preview) – grąžina tikrą PDF be įrašymo į DB
const reqCountBefore = sqlite.prepare('SELECT COUNT(*) AS n FROM requests').get().n;
const prevRes = await contractPreview({
  env,
  request: new Request('https://storno.lt/api/contract-preview', {
    method: 'POST',
    headers: { Origin: 'https://storno.lt', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      partnerId: 'p1',
      providerName: 'UAB Skaičiai',
      contractMode: 'standard',
      priceEur: 95,
      annualEur: 120,
      summary: { legalForm: 'UAB', vat: 'Taip', purchases: 10, sales: 5, bank: 20, employees: 1, startDate: '2027-01-01' },
      client: { name: 'UAB „Pavyzdys“', code: '305000001', address: 'Vilnius', representative: 'Jonas Jonaitis', position: 'Direktorius', basis: 'bendrovės įstatus', email: 'jonas@pavyzdys.lt' },
    }),
  }),
});
assert.equal(prevRes.status, 200);
assert.equal(prevRes.headers.get('Content-Type'), 'application/pdf');
const prevBytes = new Uint8Array(await prevRes.arrayBuffer());
assert.equal(prevBytes[0], 0x25); // %
assert.equal(prevBytes[1], 0x50); // P
assert.equal(prevBytes[2], 0x44); // D
assert.equal(prevBytes[3], 0x46); // F
assert.ok(prevBytes.length > 5000, 'Sugeneruotas sutarties PDF turi būti pilnas dokumentas');
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM requests').get().n, reqCountBefore, 'Peržiūra neturi kurti įrašų DB');

// 9. Laiku apmokėjus komisinį: klientas gauna ramų pranešimą su buhalterio kontaktais (be užuominų apie komisinį)
sqlite.exec("UPDATE partners SET phone = '+37061122333' WHERE id = 'p1'");
const encClientOk = await encryptField(env, JSON.stringify({ name: 'UAB Klientas', email: 'klientas-ok@verslas.lt', phone: '+37060000001' }), 'request:req_ok_01');
sqlite.prepare(
  "INSERT INTO requests (id, status, partner_id, client_enc, summary, price_eur, commission_eur, deadline_at) VALUES ('req_ok_01', 'laukia_apmokejimo', 'p1', ?, ?, 80, 80, '2099-01-01T15:00:00.000Z')"
).run(encClientOk, JSON.stringify({ number: 'STORNO-OK-1' }));
sqlite.prepare(
  "INSERT INTO payments (id, request_id, provider, provider_order_id, amount_cents, currency, status) VALUES ('pay_ok_1', 'req_ok_01', 'paysera', 'ord-ok-1', 8000, 'EUR', 'pradeta')"
).run();
mockPayseraOrder = { id: 'ord-ok-1', status: 'paid', amount: 8000, amount_paid: 8000, currency: 'EUR' };
const okRes = await payseraWebhook({
  env,
  request: new Request('https://storno.lt/api/payments/paysera-webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order: { paysera_order_id: 'ord-ok-1' } }),
  }),
});
assert.equal(okRes.status, 200);
assert.equal(sqlite.prepare("SELECT status FROM requests WHERE id = 'req_ok_01'").get().status, 'apmoketa');
const acceptedMail = sentMails.find((m) => m.to.includes('klientas-ok@verslas.lt'));
assert.ok(acceptedMail, 'Klientas turi gauti pranešimą, kad buhalteris priėmė užsakymą');
assert.match(acceptedMail.subject, /Buhalteris priėmė jūsų užsakymą/);
assert.match(acceptedMail.text, /buh@skaiciai\.lt/);
assert.match(acceptedMail.text, /\+37061122333/);
assert.doesNotMatch(acceptedMail.text + acceptedMail.subject, /komisin|paysera|apmokė/i, 'Kliento laiške neturi būti užuominų apie komisinį ar mokėjimą');

console.log('Visi prieš paleidimą sutvarkytų rizikų testai praėjo');
