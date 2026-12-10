// Administratoriaus portalas: 6 skaitmenų kodas el. paštu + 2FA, Bearer sesija (be slapukų), buhalterių ir 30 d. grąžinimų valdymas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { b64encode, encryptField } from '../functions/_lib/crypto.js';
import { totpAt, checkTotp, base32Encode, base32Decode } from '../functions/_lib/admin-auth.js';
import { onRequestPost as login } from '../functions/api/admin/login.js';
import { onRequestPost as verify } from '../functions/api/admin/verify.js';
import { onRequestPost as setup } from '../functions/api/admin/totp-setup.js';
import { onRequestPost as totp } from '../functions/api/admin/totp-verify.js';
import { onRequestGet as me } from '../functions/api/admin/me.js';
import { onRequestPost as logout } from '../functions/api/admin/logout.js';
import { onRequestGet as overview } from '../functions/api/admin/overview.js';
import { onRequestGet as listReq } from '../functions/api/admin/requests/index.js';
import { onRequestGet as oneReq, onRequestDelete as deleteReq } from '../functions/api/admin/requests/[id].js';
import { onRequestPost as refundReq } from '../functions/api/admin/requests/[id]/refund.js';
import { onRequestGet as listP, onRequestPost as createP } from '../functions/api/admin/partners/index.js';
import { onRequestPost as updateP, onRequestDelete as deleteP } from '../functions/api/admin/partners/[id].js';

const rfcKey = base32Encode(new TextEncoder().encode('12345678901234567890'));
assert.equal(await totpAt(rfcKey, 1), '287082');
assert.deepEqual([...base32Decode(rfcKey)], [...new TextEncoder().encode('12345678901234567890')]);

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
const stmt = (sql) => ({ _sql: sql, _args: [], bind(...a) { return { ...this, _args: a }; },
  async run() { const r = sqlite.prepare(this._sql).run(...this._args); return { meta: { changes: r.changes } }; },
  async first() { return sqlite.prepare(this._sql).get(...this._args) ?? null; },
  async all() { return { results: sqlite.prepare(this._sql).all(...this._args) }; } });
const DB = { prepare: stmt, async batch(l) { sqlite.exec('BEGIN'); try { for (const s of l) await s.run(); sqlite.exec('COMMIT'); } catch (e) { sqlite.exec('ROLLBACK'); throw e; } } };
const env = { APP_ENV: 'test', DB, ADMIN_EMAILS: 'info@storno.lt', MASTER_KEY: b64encode(crypto.getRandomValues(new Uint8Array(32))) };
const O = 'https://storno.lt';
const req = (path, { method = 'GET', body, token } = {}) => new Request(O + path, {
  method,
  headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const J = async (r) => ({ s: r.status, d: await r.json(), r });

// Ne administratorius: kodas nesukuriamas
let r = await J(await login({ env, request: req('/api/admin/login', { method: 'POST', body: { email: 'kitas@x.lt' } }) }));
assert.equal(r.s, 200); assert.equal(r.d.devCode, undefined);
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM admin_users').get().n, 0);

// Administratorius: 6 skaitmenų kodas + Bearer žetonas (be Set-Cookie!)
r = await J(await login({ env, request: req('/api/admin/login', { method: 'POST', body: { email: 'Info@storno.lt' } }) }));
const code = r.d.devCode;
assert.match(code, /^\d{6}$/);
assert.equal((await J(await verify({ env, request: req('/api/admin/verify', { method: 'POST', body: { email: 'info@storno.lt', code: '000000' === code ? '111111' : '000000' } }) }))).s, 401);
r = await J(await verify({ env, request: req('/api/admin/verify', { method: 'POST', body: { email: 'info@storno.lt', code } }) }));
assert.equal(r.s, 200); assert.equal(r.d.needsSetup, true);
assert.equal(r.r.headers.get('Set-Cookie'), null);
const token = r.d.token;
assert.ok(token && token.length >= 40);
assert.equal((await verify({ env, request: req('/api/admin/verify', { method: 'POST', body: { email: 'info@storno.lt', code } }) })).status, 401);

// Be antro žingsnio – jokių duomenų
assert.equal((await listReq({ env, request: req('/api/admin/requests', { token }) })).status, 401);
r = await J(await me({ env, request: req('/api/admin/me', { token }) }));
assert.deepEqual([r.d.mfaOk, r.d.hasTotp], [false, false]);

// 2FA nustatymas
r = await J(await setup({ env, request: req('/api/admin/totp-setup', { method: 'POST', token }) }));
assert.match(r.d.uri, /^otpauth:\/\/totp\/storno\.lt%3Ainfo%40storno\.lt\?secret=[A-Z2-7]+&issuer=storno\.lt/);
const secret = r.d.secret;
assert.equal(sqlite.prepare('SELECT totp_pending_enc LIKE ? AS x FROM admin_users').get('v1.%').x, 1);
const step = Math.floor(Date.now() / 30000);
assert.equal((await totp({ env, request: req('/api/admin/totp-verify', { method: 'POST', token, body: { code: '123456' === await totpAt(secret, step) ? '654321' : '123456' } }) })).status, 401);
const good = await totpAt(secret, step);
assert.equal((await totp({ env, request: req('/api/admin/totp-verify', { method: 'POST', token, body: { code: good } }) })).status, 200);
r = await J(await me({ env, request: req('/api/admin/me', { token }) }));
assert.deepEqual([r.d.mfaOk, r.d.hasTotp], [true, true]);
assert.equal((await setup({ env, request: req('/api/admin/totp-setup', { method: 'POST', token }) })).status, 409);
assert.equal(await checkTotp(secret, good, step), null);

// Buhalteriai: sukūrimas, sąrašas, keitimas su kainodara ir sutarties tipu
r = await J(await createP({ env, request: req('/api/admin/partners', { method: 'POST', token, body: { name: '', companyCode: '12' } }) }));
assert.equal(r.s, 422); assert.ok(r.d.fields.name && r.d.fields.companyCode);
r = await J(await createP({ env, request: req('/api/admin/partners', { method: 'POST', token, body: { name: 'UAB „Apskaita“', companyCode: '123456789', notifyEmails: 'a@a.lt, b@a.lt', userEmails: ['A@a.lt'], contractMode: 'custom_pdf', active: true } }) }));
assert.equal(r.s, 201);
const pid = r.d.id;
r = await J(await listP({ env, request: req('/api/admin/partners', { token }) }));
const p = r.d.partners.find((x) => x.id === pid);
assert.deepEqual([p.name, p.active, p.contractMode, p.notifyEmails, p.users.map((u) => u.email)], ['UAB „Apskaita“', true, 'custom_pdf', ['a@a.lt', 'b@a.lt'], ['a@a.lt']]);
r = await J(await updateP({ env, params: { id: pid }, request: req('/api/admin/partners/' + pid, { method: 'POST', token, body: { name: 'UAB „Apskaita“', notifyEmails: 'a@a.lt', userEmails: 'c@a.lt', active: false } }) }));
assert.equal(r.s, 200);
assert.deepEqual(sqlite.prepare('SELECT email FROM partner_users WHERE partner_id = ?').all(pid).map((x) => x.email), ['c@a.lt']);
assert.equal(sqlite.prepare('SELECT active FROM partners WHERE id = ?').get(pid).active, 0);

// CSRF: svetimas šaltinis atmetamas
const evil = new Request(O + '/api/admin/partners', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example', Authorization: 'Bearer ' + token }, body: '{}' });
assert.equal((await createP({ env, request: evil })).status, 403);

// Užklausos, komisiniai (50–200 €) ir 30 d. grąžinimo patvirtinimas
sqlite.prepare("INSERT INTO requests (id, status, partner_id, summary, price_eur, commission_eur, deadline_at) VALUES ('req0000001', 'apmoketa', ?, ?, 90, 90, '2030-01-01T00:00:00Z')").run(pid, JSON.stringify({ number: 'STORNO-X' }));
sqlite.prepare("UPDATE requests SET client_enc = ? WHERE id = 'req0000001'").run(await encryptField(env, JSON.stringify({ name: 'UAB „Klientas“', email: 'k@k.lt' }), 'request:req0000001'));
r = await J(await overview({ env, request: req('/api/admin/overview', { token }) }));
assert.equal(r.s, 200); assert.equal(r.d.commissions.paidEur, 90);
r = await J(await listReq({ env, request: req('/api/admin/requests?status=apmoketa', { token }) }));
assert.equal(r.d.requests.length, 1); assert.equal(r.d.requests[0].commissionEur, 90);
assert.doesNotMatch(JSON.stringify(r.d), /k@k\.lt/);
r = await J(await oneReq({ env, params: { id: 'req0000001' }, request: req('/api/admin/requests/req0000001', { token }) }));
assert.equal(r.d.client.email, 'k@k.lt');
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'admin_view_client'").get().n, 1);

r = await J(await refundReq({ env, params: { id: 'req0000001' }, request: req('/api/admin/requests/req0000001/refund', { method: 'POST', token, body: { action: 'approve', reason: 'Klientas pasitraukė per 30 d.' } }) }));
assert.equal(r.s, 200); assert.equal(r.d.status, 'grazinta');

// Atsijungus – nebegalioja
await logout({ env, request: req('/api/admin/logout', { method: 'POST', token }) });
assert.equal((await listReq({ env, request: req('/api/admin/requests', { token }) })).status, 401);

// Pašalintas iš ADMIN_EMAILS – prieigos nebėra
const env2 = { ...env, ADMIN_EMAILS: 'kitas@storno.lt' };
r = await J(await login({ env: env2, request: req('/api/admin/login', { method: 'POST', body: { email: 'info@storno.lt' } }) }));
assert.equal(r.d.devCode, undefined);

// Paros riba + atrakinimas
{
  const { verifyLoginCode, createLoginCode } = await import('../functions/_lib/auth.js');
  const { onRequestPost: unlock } = await import('../functions/api/admin/partners/[id]/unlock.js');
  const { sha256Hex } = await import('../functions/_lib/crypto.js');
  sqlite.prepare("INSERT INTO partners (id, name, active) VALUES ('pp', 'P', 1)").run();
  sqlite.prepare("INSERT INTO partner_users (id, partner_id, email) VALUES ('uu', 'pp', 'u@u.lt')").run();
  for (let i = 0; i < 15; i++) sqlite.prepare("INSERT INTO audit_log (actor_type, actor_id, action) VALUES ('partner', 'uu', 'login_fail')").run();
  assert.equal((await createLoginCode(env, 'u@u.lt')).ok, false);
  assert.match((await verifyLoginCode(env, 'u@u.lt', '123456')).error, /24 val/);

  const tok = b64encode(crypto.getRandomValues(new Uint8Array(32)));
  const adminId = sqlite.prepare("SELECT id FROM admin_users WHERE email = 'info@storno.lt'").get().id;
  sqlite.prepare("INSERT INTO sessions (id, user_id, role, expires_at, mfa_ok) VALUES (?, ?, 'admin', '2030-01-01', 1)").run(await sha256Hex(new TextEncoder().encode(tok)), adminId);
  assert.equal((await unlock({ env, params: { id: 'pp' }, request: req('/api/admin/partners/pp/unlock', { method: 'POST', token: tok, body: { email: 'u@u.lt' } }) })).status, 200);
  assert.equal((await createLoginCode(env, 'u@u.lt')).ok, true);
  assert.equal((await unlock({ env, params: { id: pid }, request: req('/x', { method: 'POST', token: tok, body: { email: 'u@u.lt' } }) })).status, 404);
  assert.equal((await unlock({ env, params: { id: 'pp' }, request: req('/x', { method: 'POST', body: { email: 'u@u.lt' } }) })).status, 401);

  // Naujos registracijos užpildymo progresas, veiklos istorija ir testinio profilio šalinimas
  const deletedR2Keys = [];
  const envWithR2 = {
    ...env,
    CONTRACTS: {
      async delete(k) { deletedR2Keys.push(k); },
    },
  };
  sqlite.prepare("INSERT INTO partners (id, name, legal_form, position, basis, notify_emails, profile, pricing, template_key, profile_status, active) VALUES ('test_draft_1', '', 'Individuali veikla', NULL, NULL, '[\"naujas@test.lt\"]', '{\"avatarKey\":\"avatars/test_draft_1\"}', '{}', 'templates/test_draft_1.pdf', 'draft', 0)").run();
  sqlite.prepare("INSERT INTO partner_users (id, partner_id, email) VALUES ('tu_1', 'test_draft_1', 'naujas@test.lt')").run();
  sqlite.prepare("INSERT INTO sessions (id, user_id, role, expires_at, mfa_ok) VALUES ('sess_tu_1', 'tu_1', 'partner', '2030-01-01', 1)").run();
  sqlite.prepare("INSERT INTO login_codes (email, code_hash, expires_at) VALUES ('naujas@test.lt', 'h1', '2030-01-01')").run();
  sqlite.prepare("INSERT INTO audit_log (actor_type, actor_id, action, object_type, object_id) VALUES ('partner', 'tu_1', 'partner_registered:terms=2026-12-01', 'partner', 'test_draft_1')").run();

  const listed = await J(await listP({ env: envWithR2, request: req('/api/admin/partners', { token: tok }) }));
  assert.equal(listed.s, 200);
  const draftP = listed.d.partners.find((x) => x.id === 'test_draft_1');
  assert.ok(draftP);
  assert.ok(draftP.createdAt);
  assert.equal(draftP.completion.filled, 0);
  assert.equal(draftP.completion.percent, 0);
  assert.ok(draftP.completion.missing.includes('Pavadinimas / vardas'));
  assert.equal(draftP.recentActivity[0].label, 'Užsiregistravo platformoje');

  // Neautorizuotas trynimas -> 401
  assert.equal((await deleteP({ env: envWithR2, params: { id: 'test_draft_1' }, request: req('/api/admin/partners/test_draft_1', { method: 'DELETE' }) })).status, 401);

  // Testinio profilio (be užklausų) ištrynimas -> 200 + išvalomi naudotojai, sesijos, kodai ir R2 failai
  const delDraft = await J(await deleteP({ env: envWithR2, params: { id: 'test_draft_1' }, request: req('/api/admin/partners/test_draft_1', { method: 'DELETE', token: tok }) }));
  assert.equal(delDraft.s, 200);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM partners WHERE id = 'test_draft_1'").get().n, 0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM partner_users WHERE partner_id = 'test_draft_1'").get().n, 0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM sessions WHERE id = 'sess_tu_1'").get().n, 0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM login_codes WHERE email = 'naujas@test.lt'").get().n, 0);
  assert.deepEqual(deletedR2Keys.sort(), ['avatars/test_draft_1', 'templates/test_draft_1.pdf']);

  // Profilis su susieta užklausa: be ?force=1 -> 409, su ?force=1 -> 200 ir užklausa lieka archyve su partner_id = NULL
  const delBlocked = await J(await deleteP({ env: envWithR2, params: { id: pid }, request: req('/api/admin/partners/' + pid, { method: 'DELETE', token: tok }) }));
  assert.equal(delBlocked.s, 409);
  assert.equal(delBlocked.d.needsForce, true);
  assert.equal(delBlocked.d.requestCount, 1);

  const delForce = await J(await deleteP({ env: envWithR2, params: { id: pid }, request: req('/api/admin/partners/' + pid + '?force=1', { method: 'DELETE', token: tok }) }));
  assert.equal(delForce.s, 200);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM partners WHERE id = ?').get(pid).n, 0);
  assert.equal(sqlite.prepare("SELECT partner_id FROM requests WHERE id = 'req0000001'").get().partner_id, null);
  assert.equal((await deleteP({ env: envWithR2, params: { id: pid }, request: req('/api/admin/partners/' + pid, { method: 'DELETE', token: tok }) })).status, 404);

  // Testinių užklausų / sutarčių ištrynimas (neapmokėta iškart, apmokėta su ?force=1)
  sqlite.prepare("INSERT INTO requests (id, status, summary, price_eur) VALUES ('req_test_del1', 'laukia_apmokejimo', '{\"number\":\"STORNO-T1\"}', 80)").run();
  sqlite.prepare("INSERT INTO contracts (id, request_id, file_key) VALUES ('ctr_test_del1', 'req_test_del1', 'contracts/ctr_test_del1.bin')").run();
  sqlite.prepare("INSERT INTO download_tokens (token_hash, contract_id, expires_at) VALUES ('th_del1', 'ctr_test_del1', '2030-01-01')").run();
  sqlite.prepare("INSERT INTO payments (id, request_id, provider_order_id, amount_cents, status) VALUES ('pay_del1', 'req_test_del1', 'ord-del1', 8000, 'pradeta')").run();

  assert.equal((await deleteReq({ env: envWithR2, params: { id: 'req_test_del1' }, request: req('/api/admin/requests/req_test_del1', { method: 'DELETE' }) })).status, 401);
  const delReq1 = await J(await deleteReq({ env: envWithR2, params: { id: 'req_test_del1' }, request: req('/api/admin/requests/req_test_del1', { method: 'DELETE', token: tok }) }));
  assert.equal(delReq1.s, 200);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM requests WHERE id = 'req_test_del1'").get().n, 0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM contracts WHERE id = 'ctr_test_del1'").get().n, 0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM download_tokens WHERE token_hash = 'th_del1'").get().n, 0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM payments WHERE id = 'pay_del1'").get().n, 0);
  assert.ok(deletedR2Keys.includes('contracts/ctr_test_del1.bin'));

  // Apmokėta užklausa: be ?force=1 -> 409, su ?force=1 -> 200
  sqlite.prepare("INSERT INTO requests (id, status, summary, price_eur) VALUES ('req_test_paid', 'apmoketa', '{\"number\":\"STORNO-T2\"}', 90)").run();
  const delPaidBlock = await J(await deleteReq({ env: envWithR2, params: { id: 'req_test_paid' }, request: req('/api/admin/requests/req_test_paid', { method: 'DELETE', token: tok }) }));
  assert.equal(delPaidBlock.s, 409);
  assert.equal(delPaidBlock.d.needsForce, true);
  const delPaidForce = await J(await deleteReq({ env: envWithR2, params: { id: 'req_test_paid' }, request: req('/api/admin/requests/req_test_paid?force=1', { method: 'DELETE', token: tok }) }));
  assert.equal(delPaidForce.s, 200);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM requests WHERE id = 'req_test_paid'").get().n, 0);
  assert.equal((await deleteReq({ env: envWithR2, params: { id: 'req_test_paid' }, request: req('/api/admin/requests/req_test_paid', { method: 'DELETE', token: tok }) })).status, 404);

  // Mėnesinė komisinių suvestinė (/api/admin/overview)
  sqlite.prepare("INSERT INTO requests (id, status, summary, price_eur, commission_eur, created_at) VALUES ('req_m_nov1', 'apmoketa', '{\"number\":\"N1\"}', 100, 100, '2026-11-10T10:00:00.000Z')").run();
  sqlite.prepare("INSERT INTO payments (id, request_id, provider_order_id, amount_cents, status, paid_at) VALUES ('pay_m_nov1', 'req_m_nov1', 'ord-m-nov1', 10000, 'apmoketa', '2026-11-12T10:00:00.000Z')").run();
  sqlite.prepare("INSERT INTO requests (id, status, summary, price_eur, commission_eur, created_at) VALUES ('req_m_dec1', 'apmoketa', '{\"number\":\"D1\"}', 150, 150, '2026-12-01T10:00:00.000Z')").run();
  sqlite.prepare("INSERT INTO payments (id, request_id, provider_order_id, amount_cents, status, paid_at) VALUES ('pay_m_dec1', 'req_m_dec1', 'ord-m-dec1', 15000, 'apmoketa', '2026-12-02T10:00:00.000Z')").run();
  sqlite.prepare("INSERT INTO requests (id, status, summary, price_eur, commission_eur, created_at) VALUES ('req_m_dec2', 'laukia_apmokejimo', '{\"number\":\"D2\"}', 70, 70, '2026-12-05T10:00:00.000Z')").run();

  const ovMonthly = await J(await overview({ env, request: req('/api/admin/overview', { token: tok }) }));
  assert.equal(ovMonthly.s, 200);
  const nov = ovMonthly.d.commissions.monthly.find((x) => x.month === '2026-11');
  const dec = ovMonthly.d.commissions.monthly.find((x) => x.month === '2026-12');
  assert.ok(nov && dec);
  assert.equal(nov.paidCount, 1);
  assert.equal(nov.paidEur, 100);
  assert.equal(dec.paidCount, 1);
  assert.equal(dec.paidEur, 150);
  assert.equal(dec.waitingCount, 1);
  assert.equal(dec.waitingEur, 70);
  assert.ok(ovMonthly.d.commissions.currentMonth && ovMonthly.d.commissions.currentMonth.month);
}
console.log('Visi Storno administratoriaus testai praėjo');
