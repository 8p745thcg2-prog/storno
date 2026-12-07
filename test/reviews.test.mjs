// Patvirtinti atsiliepimai (platformos po 3 d. nuo pasirašymo, buhalterio po 30 d. nuo apmokėjimo):
// kvietimų siuntimas, privatumas pagal nutylėjimą, vienkartinis žetonas, viešas rodymas ir moderavimas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost as runCron } from '../functions/api/cron/reminders.js';
import { onRequestGet as reviewsGet, onRequestPost as reviewsPost } from '../functions/api/reviews/index.js';
import { onRequestGet as providersGet } from '../functions/api/providers/index.js';
import { onRequestGet as providerPageGet } from '../functions/imone/[slug].js';
import { onRequestGet as adminReviewsGet, onRequestPost as adminReviewsPost } from '../functions/api/admin/reviews.js';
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
const DB = { prepare: stmt, async batch(list) { for (const s of list) await s.run(); } };
const r2 = new Map();
const env = {
  APP_ENV: 'production',
  DB,
  CONTRACTS: { async delete(k) { r2.delete(k); } },
  CRON_SECRET: 'cron-secret',
  RESEND_API_KEY: 'test-key',
  ADMIN_EMAIL: 'info@storno.lt',
  MASTER_KEY: b64encode(crypto.getRandomValues(new Uint8Array(32))),
};

const sent = [];
globalThis.fetch = async (url, init) => {
  sent.push(JSON.parse(init.body));
  return new Response('{"id":"m1"}', { status: 200 });
};

const DAY = 864e5;
const daysAgo = (d) => new Date(Date.now() - d * DAY).toISOString();

// 1. Sukuriame patvirtintą buhalterį ir skirtingus užklausų atvejus
sqlite.prepare(
  `INSERT INTO partners (id, name, notify_emails, active, profile_status, profile, pricing)
   VALUES ('p_live', 'Apskaitos Partneris', '["p@storno.lt"]', 1, 'published', ?, '{}')`
).run(JSON.stringify({ slug: 'apskaitos-partneris', tag: 'MB apskaita' }));

async function seedRequest({ id, status, refundStatus = 'none', signedDaysAgo = null, paidDaysAgo = null, email = 'klientas@imone.lt', legalForm = 'MB' }) {
  const clientEnc = await encryptField(env, JSON.stringify({
    name: 'UAB Slaptas Klientas',
    email,
    phone: '+37061234567',
    rep: 'Vardas Pavardė',
  }), `request:${id}`);
  sqlite.prepare(
    `INSERT INTO requests (id, status, partner_id, summary, price_eur, client_enc, deadline_at, refund_status, created_at, updated_at)
     VALUES (?, ?, 'p_live', ?, 120, ?, ?, ?, ?, ?)`
  ).run(
    id,
    status,
    JSON.stringify({ number: `STORNO-${id}`, legalForm, providerName: 'Apskaitos Partneris' }),
    clientEnc,
    new Date(Date.now() + 5 * DAY).toISOString(),
    refundStatus,
    daysAgo(signedDaysAgo ?? 1),
    daysAgo(paidDaysAgo ?? signedDaysAgo ?? 1)
  );
  sqlite.prepare(
    `INSERT INTO contracts (id, request_id, client_signed_at) VALUES (?, ?, ?)`
  ).run(`c_${id}`, id, signedDaysAgo != null ? daysAgo(signedDaysAgo) : null);
  if (paidDaysAgo != null) {
    sqlite.prepare(
      `INSERT INTO payments (id, request_id, provider_order_id, amount_cents, status, paid_at)
       VALUES (?, ?, ?, 5000, ?, ?)`
    ).run(`pay_${id}`, id, `ord_${id}`, status === 'grazinta' ? 'grazinta' : 'apmoketa', daysAgo(paidDaysAgo));
  }
}

await seedRequest({ id: 'req_4d_wait', status: 'laukia_apmokejimo', signedDaysAgo: 4, email: 'k1@imone.lt', legalForm: 'MB' });
await seedRequest({ id: 'req_1d_fresh', status: 'laukia_apmokejimo', signedDaysAgo: 1, email: 'k2@imone.lt', legalForm: 'UAB' });
await seedRequest({ id: 'req_unsigned', status: 'laukia_kliento_paraso', signedDaysAgo: null, email: 'k3@imone.lt', legalForm: 'IV' });
await seedRequest({ id: 'req_35d_paid', status: 'apmoketa', signedDaysAgo: 35, paidDaysAgo: 32, email: 'k4@imone.lt', legalForm: 'UAB' });
await seedRequest({ id: 'req_refunded', status: 'grazinta', signedDaysAgo: 35, paidDaysAgo: 32, email: 'k5@imone.lt', legalForm: 'MB' });
await seedRequest({ id: 'req_dispute', status: 'apmoketa', refundStatus: 'requested', signedDaysAgo: 35, paidDaysAgo: 32, email: 'k6@imone.lt', legalForm: 'IĮ' });

// Prieš atsiliepimus: /api/providers turi grąžinti rating: null, reviews: 0 (jokio netikro 5,0)
const provBefore = await (await providersGet({ env })).json();
const pBefore = provBefore.providers.find((x) => x.id === 'p_live');
assert.equal(pBefore.rating, null);
assert.equal(pBefore.reviews, 0);
assert.equal(pBefore.clients, 2); // req_35d_paid + req_dispute (status='apmoketa')

// /imone/apskaitos-partneris neturi rodyti „★ 5,0“ kai atsiliepimų 0
const pageBefore = await (await providerPageGet({ params: { slug: 'apskaitos-partneris' }, request: new Request('https://storno.lt/imone/apskaitos-partneris'), env })).text();
assert.doesNotMatch(pageBefore, /★\s*<b>5,0/);

// 2. Paleidžiame cron – turi išsiųsti tik teisėtus kvietimus
const cronRes = await (await runCron({
  env,
  request: new Request('https://storno.lt/api/cron/reminders', { method: 'POST', headers: { 'X-Cron-Key': 'cron-secret' } }),
})).json();
assert.equal(cronRes.ok, true);
assert.equal(cronRes.platformReviewInvites, 4); // req_4d_wait, req_35d_paid, req_refunded, req_dispute (visi pasirašyti >= 3 d.)
assert.equal(cronRes.partnerReviewInvites, 1);  // tik req_35d_paid (apmokėta >= 30 d., negrąžinta ir be ginčo)

// Antras cron paleidimas – 0 dublikatų
const sentCountAfterFirst = sent.length;
const cronRes2 = await (await runCron({
  env,
  request: new Request('https://storno.lt/api/cron/reminders', { method: 'POST', headers: { 'X-Cron-Key': 'cron-secret' } }),
})).json();
assert.equal(cronRes2.reviewInvitesSent, 0);
assert.equal(sent.length, sentCountAfterFirst);

// Ištraukiame nuorodas iš išsiųstų laiškų
const extractToken = (mail) => {
  const m = (mail.html || mail.text || '').match(/atsiliepimas\.html\?t=([A-Za-z0-9_-]+)/);
  assert.ok(m, 'Laiške turi būti atsiliepimo nuoroda su žetonu');
  return m[1];
};
const platMail = sent.find((m) => m.to.includes('k1@imone.lt') && /Storno/.test(m.subject));
const partMail = sent.find((m) => m.to.includes('k4@imone.lt') && /Apskaitos Partneris/.test(m.subject));
assert.ok(platMail, 'k1 turi gauti kvietimą vertinti Storno');
assert.ok(partMail, 'k4 turi gauti kvietimą vertinti buhalterį');
assert.equal(sent.some((m) => m.to.includes('k2@imone.lt')), false, '1 d. sutartis dar neturi gauti kvietimo');
assert.equal(sent.some((m) => m.to.includes('k3@imone.lt')), false, 'Nepasirašyta sutartis neturi gauti kvietimo');

const platToken = extractToken(platMail);
const partToken = extractToken(partMail);

// 3. Tikriname GET /api/reviews?t=... (jokių kliento asmens duomenų!)
const checkPlat = await (await reviewsGet({ request: new Request(`https://storno.lt/api/reviews?t=${platToken}`), env })).json();
assert.equal(checkPlat.valid, true);
assert.equal(checkPlat.kind, 'platform');
assert.equal(checkPlat.legalForm, 'MB');
assert.doesNotMatch(JSON.stringify(checkPlat), /k1@imone\.lt|Slaptas Klientas|\+37061234567|Vardas Pavardė/);

// 4. Validacijos patikra (be sutikimo -> 422, blogas balas -> 422)
const reqPost = (body, origin = 'https://storno.lt') => reviewsPost({
  env,
  request: new Request('https://storno.lt/api/reviews', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(body),
  }),
});
assert.equal((await reqPost({ token: platToken, rating: 5, consent: false })).status, 422);
assert.equal((await reqPost({ token: platToken, rating: 6, consent: true })).status, 422);
assert.equal((await reqPost({ token: platToken, rating: 5, consent: true }, 'https://blogas.lt')).status, 403);

// 5. Pateikiame platformos atsiliepimą anonimiškai (net jei perduotas authorLabel, kai anonymous !== false)
const subPlat = await reqPost({
  token: platToken,
  rating: 5,
  comment: 'Aiški skaičiuoklė ir greitas pasirašymas.',
  anonymous: true,
  authorLabel: 'Slaptas Vardas',
  consent: true,
});
assert.equal(subPlat.status, 201);
const subPlatJson = await subPlat.json();
assert.equal(subPlatJson.authorLabel, 'Patvirtintas klientas (MB)');

// Pakartotinis to paties žetono panaudojimas draudžiamas
assert.equal((await reqPost({ token: platToken, rating: 4, consent: true })).status, 409);
assert.equal((await reviewsGet({ request: new Request(`https://storno.lt/api/reviews?t=${platToken}`), env })).status, 410);

// 6. Pateikiame buhalterio atsiliepimą su pasirinktu vardu (anonymous: false)
const subPart = await reqPost({
  token: partToken,
  rating: 4,
  comment: 'Sklandi komunikacija, viskas laiku.',
  anonymous: false,
  authorLabel: 'Tomas V.',
  consent: true,
});
assert.equal(subPart.status, 201);
const subPartJson = await subPart.json();
assert.equal(subPartJson.authorLabel, 'Tomas V.');

// 7. Viešas rodymas: /api/reviews?type=platform, /api/providers ir /imone/[slug]
const pubPlat = await (await reviewsGet({ request: new Request('https://storno.lt/api/reviews?type=platform'), env })).json();
assert.equal(pubPlat.count, 1);
assert.equal(pubPlat.average, 5);
assert.equal(pubPlat.reviews[0].authorLabel, 'Patvirtintas klientas (MB)');
assert.doesNotMatch(JSON.stringify(pubPlat), /k1@imone\.lt|Slaptas Klientas/);

const provAfter = await (await providersGet({ env })).json();
const pAfter = provAfter.providers.find((x) => x.id === 'p_live');
assert.equal(pAfter.rating, 4);
assert.equal(pAfter.reviews, 1);

const pageAfter = await (await providerPageGet({ params: { slug: 'apskaitos-partneris' }, request: new Request('https://storno.lt/imone/apskaitos-partneris'), env })).text();
assert.match(pageAfter, /★ <b>4,0<\/b>/);
assert.match(pageAfter, /Sklandi komunikacija, viskas laiku\./);
assert.match(pageAfter, /Tomas V\./);

// 8. Administratoriaus moderavimas: paslėpus atsiliepimą, jis dingsta iš viešo sąrašo
const adminToken = b64encode(crypto.getRandomValues(new Uint8Array(32)));
const adminTokenHash = await sha256Hex(new TextEncoder().encode(adminToken));
sqlite.prepare("INSERT INTO admin_users (id, email, totp_secret_enc) VALUES ('adm1', 'info@storno.lt', 'enc')").run();
sqlite.prepare("INSERT INTO sessions (id, user_id, role, mfa_ok, expires_at) VALUES (?, 'adm1', 'admin', 1, ?)").run(adminTokenHash, new Date(Date.now() + DAY).toISOString());

const admList = await (await adminReviewsGet({
  env,
  request: new Request('https://storno.lt/api/admin/reviews', { headers: { Authorization: `Bearer ${adminToken}` } }),
})).json();
assert.equal(admList.reviews.length, 2);

const hideRes = await adminReviewsPost({
  env,
  request: new Request('https://storno.lt/api/admin/reviews', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}`, Origin: 'https://storno.lt', 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: subPlatJson.id, visible: false }),
  }),
});
assert.equal(hideRes.status, 200);

const pubPlatHidden = await (await reviewsGet({ request: new Request('https://storno.lt/api/reviews?type=platform'), env })).json();
assert.equal(pubPlatHidden.count, 0);
assert.equal(pubPlatHidden.reviews.length, 0);

console.log('Visi patvirtintų atsiliepimų testai praėjo');
