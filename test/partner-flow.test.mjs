// Buhalterio kelias: demo užklausa → prisijungimas 6 sk. kodu (Bearer, be slapukų) → užrakinta → apmokėjimas → atrakinta → atsisiuntimas → 30 d. grąžinimas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { b64encode } from '../functions/_lib/crypto.js';
import { onRequestPost as seed } from '../functions/api/demo/seed.js';
import { onRequestPost as login } from '../functions/api/partner/login.js';
import { onRequestPost as verify } from '../functions/api/partner/verify.js';
import { onRequestGet as me } from '../functions/api/partner/me.js';
import { onRequestGet as list } from '../functions/api/partner/requests/index.js';
import { onRequestGet as detail } from '../functions/api/partner/requests/[id]/index.js';
import { onRequestPost as payTest } from '../functions/api/partner/requests/[id]/pay-test.js';
import { onRequestPost as decline } from '../functions/api/partner/requests/[id]/decline.js';
import { onRequestPost as dlLink } from '../functions/api/partner/requests/[id]/download-link.js';
import { onRequestGet as download } from '../functions/api/partner/contracts/[id]/download.js';
import { onRequestPost as refundRequest } from '../functions/api/partner/requests/[id]/refund-request.js';
import { onRequestGet as partnerProfileGet, onRequestPost as partnerProfilePost } from '../functions/api/partner/profile.js';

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
const store = new Map();
const CONTRACTS = { async put(k, v) { store.set(k, new Uint8Array(v)); }, async get(k) { const v = store.get(k); return v ? { arrayBuffer: async () => v.slice().buffer } : null; } };
const env = { APP_ENV: 'test', DB, CONTRACTS, MASTER_KEY: b64encode(crypto.getRandomValues(new Uint8Array(32))) };
const O = 'https://storno.lt';
const req = (path, { method = 'GET', body, token } = {}) => new Request(O + path, {
  method,
  headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const J = async (r) => ({ s: r.status, d: await r.json(), r });

let r = await J(await seed({ env, request: req('/api/demo/seed', { method: 'POST', body: { email: 'Test@Buhalteris.lt' } }) }));
assert.equal(r.s, 201);
const reqId = r.d.requestId;

r = await J(await login({ env, request: req('/api/partner/login', { method: 'POST', body: { email: 'nera@x.lt' } }) }));
assert.equal(r.s, 200); assert.equal(r.d.devCode, undefined);

r = await J(await login({ env, request: req('/api/partner/login', { method: 'POST', body: { email: 'test@buhalteris.lt' } }) }));
const code = r.d.devCode; assert.match(code, /^\d{6}$/);
assert.ok(!JSON.stringify(sqlite.prepare('SELECT * FROM login_codes').all()).includes(code));
r = await J(await login({ env, request: req('/api/partner/login', { method: 'POST', body: { email: 'test@buhalteris.lt' } }) }));
assert.equal(r.d.devCode, undefined);
let v = await verify({ env, request: req('/api/partner/verify', { method: 'POST', body: { email: 'test@buhalteris.lt', code: code === '000000' ? '111111' : '000000' } }) });
assert.equal(v.status, 401);
v = await verify({ env, request: req('/api/partner/verify', { method: 'POST', body: { email: 'test@buhalteris.lt', code } }) });
assert.equal(v.status, 200);
assert.equal(v.headers.get('Set-Cookie'), null); // jokių slapukų
const token = (await v.json()).token;
assert.ok(token && token.length >= 40);
assert.equal((await verify({ env, request: req('/api/partner/verify', { method: 'POST', body: { email: 'test@buhalteris.lt', code } }) })).status, 401);

assert.equal((await me({ env, request: req('/api/partner/me') })).status, 401);
r = await J(await me({ env, request: req('/api/partner/me', { token }) }));
assert.equal(r.d.email, 'test@buhalteris.lt');

r = await J(await list({ env, request: req('/api/partner/requests', { token }) }));
assert.equal(r.d.requests.length, 1);
assert.equal(r.d.requests[0].commissionEur, 90);
r = await J(await detail({ env, params: { id: reqId }, request: req('/api/partner/requests/' + reqId, { token }) }));
assert.equal(r.d.unlocked, false); assert.equal(r.d.client, undefined);
assert.equal(r.d.commissionEur, 90);
assert.equal((await dlLink({ env, params: { id: reqId }, request: req('/x', { method: 'POST', token }) })).status, 403);

sqlite.prepare("INSERT INTO partners (id, name) VALUES ('kitas', 'Kitas')").run();
sqlite.prepare("INSERT INTO partner_users (id, partner_id, email) VALUES ('u2', 'kitas', 'kitas@x.lt')").run();
const c2 = (await J(await login({ env, request: req('/api/partner/login', { method: 'POST', body: { email: 'kitas@x.lt' } }) }))).d.devCode;
const token2 = (await J(await verify({ env, request: req('/v', { method: 'POST', body: { email: 'kitas@x.lt', code: c2 } }) }))).d.token;
assert.equal((await detail({ env, params: { id: reqId }, request: req('/x', { token: token2 }) })).status, 404);
assert.equal((await payTest({ env, params: { id: reqId }, request: req('/x', { method: 'POST', token: token2 }) })).status, 404);

assert.equal((await payTest({ env, params: { id: reqId }, request: new Request(O + '/x', { method: 'POST', headers: { Authorization: 'Bearer ' + token, Origin: 'https://evil.example' } }) })).status, 403);

// Apmokėjimas → atrakinta + 30 d. grąžinimo langas
r = await J(await payTest({ env, params: { id: reqId }, request: req('/x', { method: 'POST', token }) }));
assert.equal(r.s, 200); assert.equal(r.d.unlocked, true); assert.equal(r.d.client.name, 'UAB „Bandomoji prekyba“');
assert.equal(r.d.canRequestRefund, true);
assert.equal((await payTest({ env, params: { id: reqId }, request: req('/x', { method: 'POST', token }) })).status, 409);

// Atsisiuntimas su Bearer sesija ir vienkartiniu žetonu
r = await J(await dlLink({ env, params: { id: reqId }, request: req('/x', { method: 'POST', token }) }));
const u = new URL(r.d.url, O); const cid = u.pathname.split('/')[4];
assert.equal((await download({ env, params: { id: cid }, request: new Request(u) })).status, 401);
assert.equal((await download({ env, params: { id: cid }, request: new Request(u, { headers: { Authorization: 'Bearer ' + token2 } }) })).status, 404);
let d = await download({ env, params: { id: cid }, request: new Request(u, { headers: { Authorization: 'Bearer ' + token } }) });
assert.equal(d.status, 200); assert.equal(Buffer.from(new Uint8Array(await d.arrayBuffer()).slice(0, 5)).toString(), '%PDF-');
assert.equal((await download({ env, params: { id: cid }, request: new Request(u, { headers: { Authorization: 'Bearer ' + token } }) })).status, 410);

// 30 d. grąžinimo prašymas
r = await J(await refundRequest({ env, params: { id: reqId }, request: req('/x', { method: 'POST', token, body: { reason: 'Klientas persigalvojo per 30 dienų' } }) }));
assert.equal(r.s, 200); assert.equal(r.d.refundStatus, 'requested');

// Atsisakymas galimas tik iki apmokėjimo
const r2 = await J(await seed({ env, request: req('/s', { method: 'POST', body: { email: 'test@buhalteris.lt' } }) }));
assert.equal((await decline({ env, params: { id: r2.d.requestId }, request: req('/x', { method: 'POST', token }) })).status, 200);
assert.equal((await payTest({ env, params: { id: r2.d.requestId }, request: req('/x', { method: 'POST', token }) })).status, 409);

// Blokavimas po 5 klaidingų bandymų
sqlite.prepare('DELETE FROM login_codes').run();
const c3 = (await J(await login({ env, request: req('/l', { method: 'POST', body: { email: 'kitas@x.lt' } }) }))).d.devCode;
for (let i = 0; i < 5; i++) await verify({ env, request: req('/v', { method: 'POST', body: { email: 'kitas@x.lt', code: c3 === '999999' ? '999998' : '999999' } }) });
r = await J(await verify({ env, request: req('/v', { method: 'POST', body: { email: 'kitas@x.lt', code: c3 } }) }));
assert.equal(r.s, 401); assert.match(r.d.error, /15 min/);

// Naujas juodraštis (tuščias pavadinimas): išsaugojus tik profilį, pricingEntered lieka false (jokių automatinių 0)
sqlite.prepare("INSERT INTO partners (id, name, profile, pricing, active, profile_status) VALUES ('naujas_draft', '', '{\"termsAcceptedAt\":\"2026-12-15T00:00:00Z\",\"termsVersion\":\"2026-12\"}', '{}', 0, 'draft')").run();
sqlite.prepare("INSERT INTO partner_users (id, partner_id, email) VALUES ('u_draft', 'naujas_draft', 'draft@buhalteris.lt')").run();
const cDraft = (await J(await login({ env, request: req('/api/partner/login', { method: 'POST', body: { email: 'draft@buhalteris.lt' } }) }))).d.devCode;
const tokenDraft = (await J(await verify({ env, request: req('/api/partner/verify', { method: 'POST', body: { email: 'draft@buhalteris.lt', code: cDraft } }) }))).d.token;
const pProfOnly = await J(await partnerProfilePost({
  env,
  request: req('/api/partner/profile', { method: 'POST', token: tokenDraft, body: { name: 'Bandomasis buhalteris' } }),
}));
assert.equal(pProfOnly.s, 200);
assert.equal(pProfOnly.d.pricingEntered, false);
const pGetBefore = await J(await partnerProfileGet({ env, request: req('/api/partner/profile', { token: tokenDraft }) }));
assert.equal(pGetBefore.d.pricingEntered, false);
const pSave = await J(await partnerProfilePost({
  env,
  request: req('/api/partner/profile', {
    method: 'POST',
    token: tokenDraft,
    body: {
      profile: { legalForms: ['MB', 'UAB'] },
      pricing: {
        model: 'package',
        includedMode: 'split',
        baseMode: 'by_form',
        vatMode: 'fixed',
        vatAddon: 30,
        baseByForm: { iv_no_vat: null, iv_vat: null, mb_no_vat: 120, mb_vat: 150, uab_no_vat: 180, uab_vat: 210, ii_no_vat: null, ii_vat: null, vsi_no_vat: null, vsi_vat: null },
        included: { purchases: 10, sales: 10, invoices: 20, bank: 20, totalOps: 0, employees: 1 },
        rates: { purchaseInvoice: 2, saleInvoice: 2, bankImport: 0.5, bankPdf: 1, employee: 15, paidMember: 15, hourly: 50 },
        annual: { included: false, base: 150 },
      },
    },
  }),
}));
assert.equal(pSave.s, 200);
const pGet = await J(await partnerProfileGet({ env, request: req('/api/partner/profile', { token: tokenDraft }) }));
assert.equal(pGet.s, 200);
assert.deepEqual(pGet.d.profile.legalForms, ['MB', 'UAB']);
assert.equal(pGet.d.profile.termsAcceptedAt, '2026-12-15T00:00:00Z');
assert.equal(pGet.d.pricing.baseByForm.mb_no_vat, 120);
assert.equal(pGet.d.pricing.baseByForm.uab_no_vat, 180);
assert.equal(pGet.d.pricing.baseByForm.iv_no_vat, null);

assert.equal((await seed({ env: { ...env, APP_ENV: 'production' }, request: req('/s', { method: 'POST', body: {} }) })).status, 404);
assert.equal((await payTest({ env: { ...env, APP_ENV: 'production' }, params: { id: reqId }, request: req('/x', { method: 'POST', token }) })).status, 404);
console.log('Visi Storno buhalterio kelio testai praėjo');
