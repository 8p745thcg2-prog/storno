// POST /api/feedback – lankytojų pastabos apie svetainę („Turite pastabų?“ mygtukas).
import { randomId } from '../_lib/crypto.js';
import { json, readJson, sameOrigin, audit } from '../_lib/http.js';
import { sendMail } from '../_lib/mail.js';

function clean(v, max = 2000) {
  return String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (!sameOrigin(request)) return json({ error: 'Draudžiama' }, 403);
  let body;
  try { body = await readJson(request, 8 * 1024); } catch { return json({ error: 'Netinkami duomenys' }, 400); }

  // Tylus honeypot spamo filtras.
  if (body && String(body.website || '').trim()) return json({ ok: true }, 201);

  const message = clean(body && body.message, 2000);
  const email = clean(body && body.email, 120);
  const pageUrl = clean(body && body.page, 200);

  if (message.length < 3) return json({ error: 'Parašykite bent kelis žodžius.' }, 422);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return json({ error: 'Neteisingas el. pašto formatas.' }, 422);
  }

  const id = randomId();
  if (env && env.DB) {
    try {
      await env.DB.prepare(
        'INSERT INTO feedback (id, message, email, page_url) VALUES (?, ?, ?, ?)'
      ).bind(id, message, email || null, pageUrl || null).run();
    } catch {
      // Jei lentelė dar nespėjo susikurti sename DB klone, sukuriame ją saugiai ir pakartojame.
      await env.DB.prepare(
        "CREATE TABLE IF NOT EXISTS feedback (id TEXT PRIMARY KEY, message TEXT NOT NULL, email TEXT, page_url TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))"
      ).run();
      await env.DB.prepare(
        'INSERT INTO feedback (id, message, email, page_url) VALUES (?, ?, ?, ?)'
      ).bind(id, message, email || null, pageUrl || null).run();
    }
    await audit(env, { actorType: 'client', action: 'feedback_submitted', objectType: 'feedback', objectId: id, request });
  }

  const notifyEmail = (env && env.ADMIN_EMAILS ? String(env.ADMIN_EMAILS).split(',')[0].trim() : '') || 'info@storno.lt';
  const mailTask = sendMail(env, {
    to: notifyEmail,
    subject: `Storno pastaba apie svetainę${email ? ` (${email})` : ''}`,
    text: [
      'Gauta nauja lankytojo pastaba per mygtuką „Turite pastabų?“:',
      '',
      message,
      '',
      `El. paštas atsakymui: ${email || 'nenurodytas'}`,
      `Puslapis: ${pageUrl || 'nenurodytas'}`,
    ].join('\n'),
    idempotencyKey: `feedback-${id}`,
  }).catch(() => {});
  if (typeof waitUntil === 'function') waitUntil(mailTask); else await mailTask;

  return json({ ok: true, id }, 201);
}
