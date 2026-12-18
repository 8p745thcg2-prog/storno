import { safeEqual, decryptField, randomId, b64encode, sha256Hex } from '../../_lib/crypto.js';
import { json, audit, isProduction } from '../../_lib/http.js';
import {
  sendMail, reminderMail, partnerRecipients, expiredClientMail, expiredPartnerMail, expiredAdminMail,
  platformReviewInviteMail, partnerReviewInviteMail,
} from '../../_lib/mail.js';
import { signaEnabled } from '../../_lib/signa.js';
import { completeIfSignedSigna } from '../../_lib/signa-check.js';
import { recordPartnerStrikeAndAutoHide } from '../../_lib/request-flow.js';

const WINDOW_HOURS = 2;
const DEFAULT_ADMIN = 'info@storno.lt';
const PLATFORM_REVIEW_DAYS = 3;
const PARTNER_REVIEW_DAYS = 30;
const REVIEW_INVITE_TTL_DAYS = 60;

function parse(s) {
  try { return JSON.parse(s || '{}'); } catch { return {}; }
}

// Jei Signa callback'as nepasiekė serverio, cron saugiai pakartotinai patikrina laukiančias užklausas
// (prieš jas atšaukiant po 24 val.): jei parsisiųstas PDF jau turi parašą, užklausa užbaigiama.
async function reconcileSigna(env, origin, now) {
  if (!signaEnabled(env)) return { signaChecked: 0, signaRecovered: 0 };
  const twoMinAgo = new Date(now.getTime() - 2 * 60e3).toISOString();
  const { results = [] } = await env.DB.prepare(
    `SELECT c.id AS contract_id, r.id AS request_id
       FROM requests r
       JOIN contracts c ON c.request_id = r.id
      WHERE r.status = 'laukia_kliento_paraso'
        AND c.signing_provider = 'signa'
        AND r.created_at <= ?
      ORDER BY r.created_at ASC
      LIMIT 25`
  ).bind(twoMinAgo).all();
  let signaRecovered = 0;
  for (const row of results) {
    try {
      const res = await completeIfSignedSigna(env, {
        contractId: row.contract_id,
        requestId: row.request_id,
        docExtUid: row.contract_id,
        origin,
        fromCron: true,
      });
      if (res && res.signed) signaRecovered++;
    } catch (e) {
      console.error('Signa cron tikrinimo klaida', row.request_id, e && e.message);
    }
  }
  return { signaChecked: results.length, signaRecovered };
}

// Pasibaigus terminui: užklausa uždaroma, informuojami klientas, įmonė ir administratorė;
// pasiekus 3 nepasirašytas sutartis per 30 d., buhalterio profilis automatiškai paslepiamas.
async function expire(env, origin, now) {
  const { results = [] } = await env.DB.prepare(
    `SELECT r.id, r.partner_id, r.summary, r.client_enc, p.name AS partner_name FROM requests r
       LEFT JOIN partners p ON p.id = r.partner_id
      WHERE r.status = 'laukia_apmokejimo' AND r.deadline_at <= ? LIMIT 50`
  ).bind(now.toISOString()).all();
  let expired = 0;
  for (const r of results) {
    const upd = await env.DB.prepare(
      "UPDATE requests SET status = 'pasibaige_terminas', updated_at = ? WHERE id = ? AND status = 'laukia_apmokejimo'"
    ).bind(now.toISOString(), r.id).run();
    if (!upd.meta || !upd.meta.changes) continue;
    expired++;
    await audit(env, { actorType: 'system', action: 'request_expired', objectType: 'request', objectId: r.id });

    const summary = parse(r.summary);
    const number = summary.number || r.id;
    const partnerName = r.partner_name || summary.providerName || 'Pasirinkta įmonė';
    let client = {};
    try { client = JSON.parse(await decryptField(env, r.client_enc, `request:${r.id}`)); } catch { client = {}; }
    const strike = await recordPartnerStrikeAndAutoHide(env, { partnerId: r.partner_id, now, origin });

    const admin = env.ADMIN_EMAIL || DEFAULT_ADMIN;
    // Testinėje aplinkoje klientų adresai išgalvoti, todėl jiems skirtas laiškas siunčiamas administratorei.
    const clientMail = expiredClientMail({ origin, partnerName, number });
    const clientTo = isProduction(env) ? client.email : admin;
    if (!isProduction(env)) clientMail.subject = `[TESTAS – laiškas klientui] ${clientMail.subject}`;
    const jobs = [
      ['client', clientTo, clientMail],
      ['partner', await partnerRecipients(env, r.partner_id), expiredPartnerMail({ origin, requestId: r.id, number })],
      ['admin', admin, expiredAdminMail({ origin, partnerName, number, lateCount30d: strike.missedCount30d || 1, autoHidden: strike.autoHidden })],
    ];
    for (const [who, to, mail] of jobs) {
      const res = await sendMail(env, { to, idempotencyKey: `expired-${who}-${r.id}`, ...mail });
      await audit(env, { actorType: 'system', action: res.ok ? `mail_expired_${who}_ok` : `mail_expired_${who}_fail:${res.error}`, objectType: 'request', objectId: r.id });
    }
  }
  return expired;
}

// Partneriams, kurių atsakymo terminas baigiasi per 2 val., išsiunčiamas vienas priminimas.
async function remind(env, origin, now) {
  const until = new Date(now.getTime() + WINDOW_HOURS * 3600e3);
  const { results = [] } = await env.DB.prepare(
    `SELECT id, partner_id, summary, price_eur, commission_eur, deadline_at FROM requests
      WHERE status = 'laukia_apmokejimo' AND reminder_sent_at IS NULL
        AND deadline_at > ? AND deadline_at <= ? LIMIT 50`
  ).bind(now.toISOString(), until.toISOString()).all();
  let sent = 0;
  for (const r of results) {
    // Pirmiausia pažymima, kad priminimas nebūtų siunčiamas du kartus net ir esant klaidai.
    const mark = await env.DB.prepare('UPDATE requests SET reminder_sent_at = ? WHERE id = ? AND reminder_sent_at IS NULL')
      .bind(now.toISOString(), r.id).run();
    if (!mark.meta || !mark.meta.changes) continue;
    const res = await sendMail(env, {
      to: await partnerRecipients(env, r.partner_id), idempotencyKey: `reminder-${r.id}`,
      ...reminderMail({ origin, requestId: r.id, summary: parse(r.summary), priceEur: r.price_eur, commissionEur: r.commission_eur, deadlineAt: r.deadline_at }),
    });
    if (res.ok) sent++;
    await audit(env, { actorType: 'system', action: res.ok ? 'mail_reminder_ok' : `mail_reminder_fail:${res.error}`, objectType: 'request', objectId: r.id });
  }
  return { checked: results.length, sent };
}

// Saugojimo terminas: sutarties failas ištrinamas praėjus delete_after (90 d. po pasirašymo),
// kartu išvalomi pasibaigę prisijungimo kodai, sesijos ir atsisiuntimo žetonai.
async function cleanup(env, now) {
  const iso = now.toISOString();
  const { results = [] } = await env.DB.prepare(
    'SELECT id, file_key FROM contracts WHERE deleted_at IS NULL AND delete_after IS NOT NULL AND delete_after <= ? LIMIT 100'
  ).bind(iso).all();
  let deleted = 0;
  for (const c of results) {
    if (c.file_key) await env.CONTRACTS.delete(c.file_key);
    await env.DB.prepare('UPDATE contracts SET deleted_at = ?, wrapped_key = NULL, signing_ref = NULL WHERE id = ? AND deleted_at IS NULL')
      .bind(iso, c.id).run();
    await env.DB.prepare("DELETE FROM download_tokens WHERE contract_id = ?").bind(c.id).run();
    await audit(env, { actorType: 'system', action: 'contract_deleted_retention', objectType: 'contract', objectId: c.id });
    deleted++;
  }
  const dayAgo = new Date(now.getTime() - 864e5).toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM login_codes WHERE expires_at < ?').bind(dayAgo),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(iso),
    env.DB.prepare('DELETE FROM download_tokens WHERE expires_at < ?').bind(dayAgo),
    // Klientas pradėjo, bet per parą nepasirašė – užklausa atšaukiama (partneris jos nematė)
    env.DB.prepare("UPDATE requests SET status = 'atsaukta', updated_at = ? WHERE status = 'laukia_kliento_paraso' AND created_at < ?").bind(iso, dayAgo),
  ]);
  await eraseClientData(env, now);
  // Laukiančiųjų sąrašas: nepatvirtinti adresai ištrinami po 7 d. (atskirai, kad klaida nesustabdytų kitų darbų)
  try {
    await env.DB.prepare('DELETE FROM waitlist WHERE confirmed_at IS NULL AND created_at < ?')
      .bind(new Date(now.getTime() - 7 * 864e5).toISOString()).run();
  } catch (e) {
    console.error('Laukiančiųjų sąrašo valymo klaida', e && e.message);
  }
  try {
    await env.DB.prepare('DELETE FROM review_invites WHERE used_at IS NULL AND expires_at < ?')
      .bind(dayAgo).run();
  } catch (e) {
    console.error('Atsiliepimų kvietimų valymo klaida', e && e.message);
  }
  return deleted;
}

// Kvietimai pateikti patvirtintus atsiliepimus (tik sutartis pasirašiusiems klientams):
// - po 3 d. nuo pasirašymo – apie Storno platformą;
// - po 30 d. nuo sutarties patvirtinimo (apmokėjimo) – apie pasirinktą buhalterį.
async function sendReviewInvites(env, origin, now) {
  let platformSent = 0;
  let partnerSent = 0;
  const iso = now.toISOString();
  const expiresAt = new Date(now.getTime() + REVIEW_INVITE_TTL_DAYS * DAY).toISOString();
  const admin = env.ADMIN_EMAIL || DEFAULT_ADMIN;

  async function issueInvite({ requestId, partnerId, kind, clientEnc, buildMail }) {
    let client = {};
    try { client = JSON.parse(await decryptField(env, clientEnc, `request:${requestId}`)); } catch { client = {}; }
    if (!client || !client.email) return false;
    const token = b64encode(crypto.getRandomValues(new Uint8Array(32)));
    const tokenHash = await sha256Hex(new TextEncoder().encode(token));
    const ins = await env.DB.prepare(
      `INSERT OR IGNORE INTO review_invites (id, request_id, partner_id, kind, token_hash, expires_at, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(randomId(), requestId, partnerId || null, kind, tokenHash, expiresAt, iso).run();
    if (!ins.meta || !ins.meta.changes) return false;

    const mail = buildMail(token);
    const to = isProduction(env) ? client.email : admin;
    if (!isProduction(env)) mail.subject = `[TESTAS – laiškas klientui] ${mail.subject}`;
    const res = await sendMail(env, { to, idempotencyKey: `review-invite-${kind}-${requestId}`, ...mail });
    await audit(env, {
      actorType: 'system',
      action: res.ok ? `mail_review_invite_${kind}_ok` : `mail_review_invite_${kind}_fail:${res.error}`,
      objectType: 'request',
      objectId: requestId,
    });
    return !!res.ok;
  }

  try {
    const platformBefore = new Date(now.getTime() - PLATFORM_REVIEW_DAYS * DAY).toISOString();
    const { results: platformRows = [] } = await env.DB.prepare(
      `SELECT r.id, r.summary, r.client_enc
         FROM requests r
         JOIN contracts c ON c.request_id = r.id
        WHERE c.client_signed_at IS NOT NULL
          AND c.client_signed_at <= ?
          AND r.client_enc IS NOT NULL
          AND r.status NOT IN ('juodrastis', 'laukia_kliento_paraso', 'atsaukta')
          AND NOT EXISTS (SELECT 1 FROM review_invites i WHERE i.request_id = r.id AND i.kind = 'platform')
        ORDER BY c.client_signed_at ASC
        LIMIT 25`
    ).bind(platformBefore).all();
    for (const r of platformRows) {
      const summary = parse(r.summary);
      const number = summary.number || r.id;
      const ok = await issueInvite({
        requestId: r.id,
        partnerId: null,
        kind: 'platform',
        clientEnc: r.client_enc,
        buildMail: (token) => platformReviewInviteMail({ origin, token, number }),
      });
      if (ok) platformSent++;
    }

    const partnerBefore = new Date(now.getTime() - PARTNER_REVIEW_DAYS * DAY).toISOString();
    const { results: partnerRows = [] } = await env.DB.prepare(
      `SELECT r.id, r.partner_id, r.summary, r.client_enc, pt.name AS partner_name
         FROM requests r
         LEFT JOIN partners pt ON pt.id = r.partner_id
        WHERE r.status IN ('apmoketa', 'pasirasyta')
          AND r.partner_id IS NOT NULL
          AND r.client_enc IS NOT NULL
          AND (r.refund_status IS NULL OR r.refund_status NOT IN ('requested', 'approved'))
          AND EXISTS (
            SELECT 1 FROM payments p
             WHERE p.request_id = r.id AND p.status = 'apmoketa'
               AND p.paid_at IS NOT NULL AND p.paid_at <= ?
          )
          AND NOT EXISTS (SELECT 1 FROM review_invites i WHERE i.request_id = r.id AND i.kind = 'partner')
        ORDER BY r.updated_at ASC
        LIMIT 25`
    ).bind(partnerBefore).all();
    for (const r of partnerRows) {
      const summary = parse(r.summary);
      const number = summary.number || r.id;
      const partnerName = r.partner_name || summary.providerName || 'Pasirinktas buhalteris';
      const ok = await issueInvite({
        requestId: r.id,
        partnerId: r.partner_id,
        kind: 'partner',
        clientEnc: r.client_enc,
        buildMail: (token) => partnerReviewInviteMail({ origin, token, partnerName, number }),
      });
      if (ok) partnerSent++;
    }
  } catch (e) {
    console.error('Atsiliepimų kvietimų siuntimo klaida', e && e.message);
  }

  return { reviewInvitesSent: platformSent + partnerSent, platformReviewInvites: platformSent, partnerReviewInvites: partnerSent };
}

// Saugojimo terminai (patvirtinti 2026-11-15). Pasibaigus terminui ištrinami kliento duomenys,
// santrauka be asmens duomenų lieka apskaitai.
const DAY = 864e5;
export const RETENTION = [
  { statuses: ['juodrastis', 'atsaukta'], days: 7 },                                  // nepasirašyta
  { statuses: ['pasibaige_terminas', 'partneris_atsisake', 'grazinta'], days: 30 },   // sandoris neįvyko
  { statuses: ['apmoketa', 'pasirasyta', 'uzdaryta'], days: 365 },                    // nuo apmokėjimo
];
export const AUDIT_DAYS = 365;

async function eraseClientData(env, now) {
  const iso = now.toISOString();
  let erased = 0;
  for (const { statuses, days } of RETENTION) {
    const before = new Date(now.getTime() - days * DAY).toISOString();
    const marks = statuses.map(() => '?').join(',');
    const { results = [] } = await env.DB.prepare(
      `SELECT r.id FROM requests r
        WHERE r.status IN (${marks}) AND (r.client_enc IS NOT NULL OR r.answers_enc IS NOT NULL)
          AND COALESCE((SELECT MAX(p.paid_at) FROM payments p WHERE p.request_id = r.id), r.updated_at) < ?
        LIMIT 200`
    ).bind(...statuses, before).all();
    for (const r of results) {
      await env.DB.batch([
        env.DB.prepare('UPDATE requests SET client_enc = NULL, answers_enc = NULL WHERE id = ?').bind(r.id),
        // sutarties failas taip pat su kliento duomenimis – ištrinamas kitu paleidimu
        env.DB.prepare('UPDATE contracts SET delete_after = ? WHERE request_id = ? AND deleted_at IS NULL AND (delete_after IS NULL OR delete_after > ?)').bind(iso, r.id, iso),
      ]);
      await audit(env, { actorType: 'system', action: 'client_data_erased_retention', objectType: 'request', objectId: r.id });
      erased++;
    }
  }
  const auditBefore = new Date(now.getTime() - AUDIT_DAYS * DAY).toISOString();
  await env.DB.prepare('DELETE FROM audit_log WHERE at < ?').bind(auditBefore).run();
  return erased;
}

// POST /api/cron/reminders – kviečia suplanuota užduotis (cron/worker.js) kas valandą.
export async function onRequestPost({ request, env }) {
  const key = request.headers.get('X-Cron-Key') || '';
  if (!env.CRON_SECRET || !safeEqual(key, env.CRON_SECRET)) return json({ error: 'Draudžiama' }, 403);
  const now = new Date();
  const origin = new URL(request.url).origin;
  const signa = await reconcileSigna(env, origin, now);
  const expired = await expire(env, origin, now);
  const r = await remind(env, origin, now);
  const reviewInvites = await sendReviewInvites(env, origin, now);
  const contractsDeleted = await cleanup(env, now);
  return json({ ok: true, expired, ...r, contractsDeleted, ...signa, ...reviewInvites });
}
