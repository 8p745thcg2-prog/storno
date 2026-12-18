// Bendri užklausos žingsniai: pasirašytos sutarties išsaugojimas, pranešimas buhalteriui ir 3 praleistų sutarčių apsauga.
import { encryptBytes, sha256Hex, b64encode } from './crypto.js';
import { audit } from './http.js';
import { responseDeadline } from './deadline.js';
import { sendMail, newRequestMail, partnerRecipients, partnerAutoHiddenMail } from './mail.js';
import { calculateCommissionEur } from './pricing.js';

export const AUTO_HIDE_STRIKES = 3;
export const AUTO_HIDE_WINDOW_DAYS = 30;

// Suskaičiuoja nepasirašytas/praleistas sutartis per 30 d. (nuo paskutinio administratorės patvirtinimo).
// Pasiekus 3 atvejus, automatiškai paslepia buhalterio profilį iš viešo sąrašo ir informuoja el. paštu.
export async function recordPartnerStrikeAndAutoHide(env, { partnerId, now = new Date(), origin = 'https://storno.lt' }) {
  if (!partnerId) return { missedCount30d: 0, autoHidden: false };
  const partner = await env.DB.prepare(
    'SELECT id, name, active, profile_status, reviewed_at FROM partners WHERE id = ?'
  ).bind(partnerId).first();
  if (!partner) return { missedCount30d: 0, autoHidden: false };

  const windowStart = new Date(now.getTime() - AUTO_HIDE_WINDOW_DAYS * 864e5).toISOString();
  // Jei administratorė vėliau atkūrė profilį (reviewed_at), senesni atvejai nebeskaičiuojami.
  const since = partner.reviewed_at && partner.reviewed_at > windowStart ? partner.reviewed_at : windowStart;
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n
       FROM requests
      WHERE partner_id = ?
        AND status IN ('pasibaige_terminas', 'partneris_atsisake')
        AND updated_at >= ?`
  ).bind(partnerId, since).first();
  const missedCount30d = Number((row && row.n) || 0);

  let autoHidden = false;
  if (missedCount30d >= AUTO_HIDE_STRIKES && (partner.active === 1 || partner.profile_status === 'published')) {
    const note = `Profilis automatiškai paslėptas: ${missedCount30d} nepasirašytos arba praleistos kliento sutartys per ${AUTO_HIDE_WINDOW_DAYS} d. Norėdami vėl paskelbti profilį, susisiekite su info@storno.lt.`;
    const upd = await env.DB.prepare(
      "UPDATE partners SET active = 0, profile_status = 'rejected', review_note = ? WHERE id = ? AND (active = 1 OR profile_status = 'published')"
    ).bind(note, partnerId).run();
    if (upd.meta && upd.meta.changes) {
      autoHidden = true;
      await audit(env, {
        actorType: 'system',
        action: `partner_auto_hidden:strikes=${missedCount30d}`,
        objectType: 'partner',
        objectId: partnerId,
      });
      const res = await sendMail(env, {
        to: await partnerRecipients(env, partnerId),
        idempotencyKey: `partner-autohide-${partnerId}-${now.toISOString().slice(0, 10)}`,
        ...partnerAutoHiddenMail({ origin, partnerName: partner.name || 'Buhalteris', missedCount: missedCount30d }),
      }).catch(() => ({ ok: false, error: 'send_error' }));
      await audit(env, {
        actorType: 'system',
        action: res.ok ? 'mail_partner_auto_hidden_ok' : `mail_partner_auto_hidden_fail:${res.error}`,
        objectType: 'partner',
        objectId: partnerId,
      }).catch(() => {});
    }
  }
  return { missedCount30d, autoHidden };
}

// Kliento pasirašytą PDF užšifruoja ir išsaugo, užklausą perjungia į „laukia apmokėjimo“, praneša buhalteriui.
export async function finalizeClientSigned(env, { requestId, contractId, pdf, origin, waitUntil, signedBy = 'client' }) {
  const now = new Date();
  const deadline = responseDeadline(now);
  const box = await encryptBytes(env, pdf, `contract:${contractId}`);
  const fileKey = `contracts/${contractId}.bin`;
  const sha256 = await sha256Hex(pdf);

  // Pirmiausia „užimame“ perėjimą, kad lygiagretus kvietimas jo nepakartotų.
  const claim = await env.DB.prepare(
    "UPDATE requests SET status = 'laukia_apmokejimo', deadline_at = ?, updated_at = ? WHERE id = ? AND status IN ('juodrastis','laukia_kliento_paraso')"
  ).bind(deadline, now.toISOString(), requestId).run();
  if (!claim.meta || !claim.meta.changes) return { already: true };

  await env.CONTRACTS.put(fileKey, box.ciphertext, { customMetadata: { v: box.version } });
  await env.DB.prepare(
    'UPDATE contracts SET file_key = ?, wrapped_key = ?, sha256 = ?, client_signed_at = ?, delete_after = ? WHERE id = ?'
  ).bind(fileKey, box.wrappedKey, sha256, now.toISOString(), new Date(now.getTime() + 90 * 864e5).toISOString(), contractId).run();
  await audit(env, { actorType: signedBy === 'provider' ? 'provider' : 'client', action: 'contract_signed', objectType: 'request', objectId: requestId });

  const r = await env.DB.prepare('SELECT partner_id, summary, price_eur, commission_eur, (SELECT created_at FROM partners WHERE id = requests.partner_id) AS partner_created_at FROM requests WHERE id = ?').bind(requestId).first();
  const summary = JSON.parse((r && r.summary) || '{}');
  const commissionEur = r && r.commission_eur != null ? r.commission_eur : calculateCommissionEur(r && r.price_eur, r && r.partner_created_at);
  const notify = (async () => {
    const sent = await sendMail(env, {
      to: await partnerRecipients(env, r.partner_id), idempotencyKey: `new-request-${requestId}`,
      ...newRequestMail({ origin, requestId, summary, priceEur: r.price_eur, commissionEur, deadlineAt: deadline }),
    });
    await audit(env, { actorType: 'system', action: sent.ok ? 'mail_new_request_ok' : `mail_new_request_fail:${sent.error}`, objectType: 'request', objectId: requestId });
  })().catch((e) => console.error('Pranešimo klaida', e && e.message));
  if (typeof waitUntil === 'function') waitUntil(notify); else await notify;
  return { sha256, deadline, commissionEur };
}

// Vienkartinė 15 min. nuoroda kliento sutarties kopijai.
export async function clientDownloadToken(env, contractId) {
  const token = b64encode(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('INSERT INTO download_tokens (token_hash, contract_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256Hex(new TextEncoder().encode(token)), contractId, new Date(Date.now() + 15 * 60e3).toISOString()).run();
  return `/api/demo/contracts/${contractId}/download?t=${token}`;
}
