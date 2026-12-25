// Automatinė sąskaita faktūra: išrašoma apmokėjus komisinį, siunčiama su PDF priedu, saugoma šifruota ir atsisiunčiama admin.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { b64encode } from '../functions/_lib/crypto.js';
import { issueInvoiceForPayment } from '../functions/_lib/invoice.js';
import { onRequestGet as listInv } from '../functions/api/admin/invoices/index.js';
import { onRequestGet as getInv } from '../functions/api/admin/invoices/[id].js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
const stmt = (sql) => ({ _sql: sql, _args: [], bind(...a) { return { ...this, _args: a }; },
  async run() { const r = sqlite.prepare(this._sql).run(...this._args); return { meta: { changes: r.changes } }; },
  async first() { return sqlite.prepare(this._sql).get(...this._args) ?? null; },
  async all() { return { results: sqlite.prepare(this._sql).all(...this._args) }; } });
const store = new Map();
const env = {
  APP_ENV: 'test', DB: { prepare: stmt }, RESEND_API_KEY: 'k', MASTER_KEY: b64encode(crypto.getRandomValues(new Uint8Array(32))),
  CONTRACTS: { async put(k, v) { store.set(k, v); }, async get(k) { return store.has(k) ? { arrayBuffer: async () => store.get(k) } : null; } },
};
sqlite.exec("INSERT INTO partners (id, name, legal_form, company_code, notify_emails) VALUES ('p1','Testas UAB','UAB','123456789','[\"b@x.lt\"]')");
sqlite.exec("INSERT INTO requests (id, status, partner_id, summary, price_eur) VALUES ('r1','apmoketa','p1','{\"number\":\"ST-1\"}',100)");

const mails = [];
globalThis.fetch = async (u, init) => { mails.push(JSON.parse(init.body)); return new Response('{"id":"e1"}', { status: 200 }); };

const res = await issueInvoiceForPayment(env, { requestId: 'r1', paymentId: null, amountCents: 5000, paidAt: new Date().toISOString() });
assert.equal(res.ok, true);
assert.match(res.number, /^SF\d{2}-001$/);
assert.equal(mails.length, 1);
assert.equal(mails[0].attachments[0].filename, `${res.number}.pdf`);
assert.equal(atob(mails[0].attachments[0].content).slice(0, 5), '%PDF-');
assert.equal(sqlite.prepare('SELECT email_status s FROM commission_invoices').get().s, 'sent');

// Pakartotinis kvietimas nedubliuoja
const again = await issueInvoiceForPayment(env, { requestId: 'r1', amountCents: 5000 });
assert.equal(again.existing, true);
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM commission_invoices').get().n, 1);
assert.equal(mails.length, 1);

// Admin sąrašas ir atsisiuntimas (be sesijos – 401)
assert.equal((await listInv({ env, request: new Request('https://storno.lt/api/admin/invoices') })).status, 401);
assert.equal((await getInv({ env, params: { id: res.id }, request: new Request('https://storno.lt/api/admin/invoices/x') })).status, 401);
console.log('invoice: OK');

// Kreditinė PVM sąskaita faktūra patvirtinus grąžinimą
import { issueCreditNoteForRefund } from '../functions/_lib/invoice.js';
const cr = await issueCreditNoteForRefund(env, { requestId: 'r1', reason: 'Klientas pasitraukė per 30 d.' });
assert.equal(cr.ok, true);
assert.match(cr.number, /^KR\d{2}-001$/);
assert.equal(mails.length, 2);
assert.equal(mails[1].attachments[0].filename, `${cr.number}.pdf`);
assert.equal(atob(mails[1].attachments[0].content).slice(0, 5), '%PDF-');
assert.equal(sqlite.prepare('SELECT amount_cents c FROM commission_credit_notes').get().c, -5000);
assert.equal(sqlite.prepare('SELECT email_status s FROM commission_credit_notes').get().s, 'sent');

// Pakartotinis kvietimas nedubliuoja kreditinės
const crAgain = await issueCreditNoteForRefund(env, { requestId: 'r1', reason: 'test' });
assert.equal(crAgain.existing, true);
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM commission_credit_notes').get().n, 1);
assert.equal(mails.length, 2);
console.log('credit_note: OK');
