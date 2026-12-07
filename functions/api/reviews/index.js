import { json, readJson, sameOrigin, audit } from '../../_lib/http.js';
import { sha256Hex, randomId } from '../../_lib/crypto.js';
import { sendMail, newReviewAdminMail } from '../../_lib/mail.js';

const DEFAULT_ADMIN = 'info@storno.lt';
const TOKEN_RE = /^[A-Za-z0-9_-]{32,80}$/;

function clean(v, max = 1000) {
  return String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

// GET /api/reviews?t=<žetonas> – tikrina vienkartinę atsiliepimo nuorodą (be asmens duomenų).
// GET /api/reviews?type=platform|partner(&partnerId=...) – vieši patvirtinti atsiliepimai.
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const token = url.searchParams.get('t') || '';

  if (token) {
    if (!TOKEN_RE.test(token)) return json({ valid: false, error: 'Neteisinga atsiliepimo nuoroda.' }, 404);
    try {
      const hash = await sha256Hex(new TextEncoder().encode(token));
      const inv = await env.DB.prepare(
        `SELECT i.id, i.kind, i.expires_at, i.used_at, r.summary, p.name AS partner_name
           FROM review_invites i
           JOIN requests r ON r.id = i.request_id
           LEFT JOIN partners p ON p.id = i.partner_id
          WHERE i.token_hash = ?`
      ).bind(hash).first();
      if (!inv) return json({ valid: false, error: 'Atsiliepimo nuoroda nerasta.' }, 404);
      if (inv.used_at) return json({ valid: false, used: true, error: 'Atsiliepimas pagal šią nuorodą jau pateiktas. Ačiū!' }, 410);
      if (inv.expires_at < new Date().toISOString()) {
        return json({ valid: false, expired: true, error: 'Atsiliepimo nuorodos galiojimas pasibaigė.' }, 410);
      }
      let summary = {};
      try { summary = JSON.parse(inv.summary || '{}'); } catch { summary = {}; }
      return json({
        valid: true,
        kind: inv.kind,
        partnerName: inv.kind === 'partner' ? (inv.partner_name || summary.providerName || 'Buhalteris') : null,
        legalForm: summary.legalForm || '',
        number: summary.number || '',
      });
    } catch {
      return json({ valid: false, error: 'Atsiliepimų paslauga šiuo metu ruošiama.' }, 503);
    }
  }

  const kind = url.searchParams.get('type') === 'partner' ? 'partner' : 'platform';
  const partnerId = clean(url.searchParams.get('partnerId') || '', 64);
  if (kind === 'partner' && !/^[A-Za-z0-9_-]{4,64}$/.test(partnerId)) {
    return json({ average: null, count: 0, reviews: [] });
  }

  try {
    const query = kind === 'partner'
      ? env.DB.prepare(
          `SELECT id, rating, comment, author_label, created_at
             FROM reviews
            WHERE kind = 'partner' AND partner_id = ? AND visible = 1
            ORDER BY created_at DESC LIMIT 30`
        ).bind(partnerId)
      : env.DB.prepare(
          `SELECT id, rating, comment, author_label, created_at
             FROM reviews
            WHERE kind = 'platform' AND visible = 1
            ORDER BY created_at DESC LIMIT 12`
        );
    const { results = [] } = await query.all();
    const statQuery = kind === 'partner'
      ? env.DB.prepare("SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE kind = 'partner' AND partner_id = ? AND visible = 1").bind(partnerId)
      : env.DB.prepare("SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE kind = 'platform' AND visible = 1");
    const stat = await statQuery.first();
    const count = Number((stat && stat.n) || 0);
    const average = count > 0 ? Math.round(Number(stat.avg) * 10) / 10 : null;
    return json({
      average,
      count,
      reviews: results.map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment || '',
        authorLabel: r.author_label,
        createdAt: r.created_at,
      })),
    });
  } catch {
    return json({ average: null, count: 0, reviews: [] });
  }
}

// POST /api/reviews { token, rating (1..5), comment?, authorLabel?, anonymous?, consent: true }
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Draudžiama' }, 403);
  let body;
  try { body = await readJson(request, 8192); } catch { return json({ error: 'Netinkami duomenys' }, 400); }

  const token = String((body && body.token) || '').trim();
  if (!TOKEN_RE.test(token)) return json({ error: 'Neteisinga atsiliepimo nuoroda.' }, 400);

  const rating = Number(body && body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return json({ error: 'Pasirinkite įvertinimą nuo 1 iki 5 žvaigždučių.' }, 422);
  }
  if (!body || body.consent !== true) {
    return json({ error: 'Patvirtinkite sutikimą publikuoti atsiliepimą.' }, 422);
  }

  const comment = clean(body.comment || '', 800);
  const hash = await sha256Hex(new TextEncoder().encode(token));
  const inv = await env.DB.prepare(
    `SELECT i.id, i.request_id, i.partner_id, i.kind, i.expires_at, i.used_at, r.summary, p.name AS partner_name
       FROM review_invites i
       JOIN requests r ON r.id = i.request_id
       LEFT JOIN partners p ON p.id = i.partner_id
      WHERE i.token_hash = ?`
  ).bind(hash).first();

  if (!inv) return json({ error: 'Atsiliepimo nuoroda nerasta.' }, 404);
  if (inv.used_at) return json({ error: 'Atsiliepimas pagal šią nuorodą jau pateiktas.' }, 409);
  const nowIso = new Date().toISOString();
  if (inv.expires_at < nowIso) return json({ error: 'Atsiliepimo nuorodos galiojimas pasibaigė.' }, 410);

  let summary = {};
  try { summary = JSON.parse(inv.summary || '{}'); } catch { summary = {}; }
  const legalForm = clean(summary.legalForm || '', 30);
  const defaultLabel = legalForm ? `Patvirtintas klientas (${legalForm})` : 'Patvirtintas klientas';
  const customLabel = body.anonymous === false ? clean(body.authorLabel || '', 60) : '';
  const authorLabel = customLabel || defaultLabel;

  // Pirmiausia pažymime žetoną kaip panaudotą (apsauga nuo dvigubo pateikimo).
  const claim = await env.DB.prepare(
    'UPDATE review_invites SET used_at = ? WHERE id = ? AND used_at IS NULL'
  ).bind(nowIso, inv.id).run();
  if (!claim.meta || !claim.meta.changes) {
    return json({ error: 'Atsiliepimas pagal šią nuorodą jau pateiktas.' }, 409);
  }

  const reviewId = randomId();
  await env.DB.prepare(
    `INSERT INTO reviews (id, request_id, partner_id, kind, rating, comment, author_label, visible)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
  ).bind(
    reviewId,
    inv.request_id,
    inv.kind === 'partner' ? inv.partner_id : null,
    inv.kind,
    rating,
    comment || null,
    authorLabel
  ).run();

  await audit(env, {
    actorType: 'client',
    action: `review_submitted:${inv.kind}:${rating}`,
    objectType: 'request',
    objectId: inv.request_id,
    request,
  });

  const origin = new URL(request.url).origin;
  const admin = env.ADMIN_EMAIL || DEFAULT_ADMIN;
  await sendMail(env, {
    to: admin,
    idempotencyKey: `new-review-${reviewId}`,
    ...newReviewAdminMail({
      origin,
      kind: inv.kind,
      partnerName: inv.partner_name || summary.providerName || '',
      rating,
      comment,
      authorLabel,
    }),
  }).catch(() => {});

  return json({ ok: true, id: reviewId, kind: inv.kind, rating, authorLabel }, 201);
}
