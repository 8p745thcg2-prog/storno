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
import { b64encode } from '../functions/_lib/crypto.js';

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

console.log('Visi prieš paleidimą sutvarkytų rizikų testai praėjo');
