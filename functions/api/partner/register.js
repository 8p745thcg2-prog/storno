import { registerPartnerAccount } from '../../_lib/auth.js';
import { json, readJson, sameOrigin, isProduction, audit } from '../../_lib/http.js';
import { sendMail, loginCodeMail } from '../../_lib/mail.js';
import { verifyTurnstile, TURNSTILE_ERROR } from '../../_lib/turnstile.js';

// POST /api/partner/register – naujo buhalterio / įmonės registracija ir 6 skaitmenų kodas per Resend.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: 'Draudžiama' }, 403);
  let body;
  try { body = await readJson(request, 4096); } catch { return json({ error: 'Netinkami duomenys' }, 400); }
  if (!(await verifyTurnstile(env, body.turnstile, request))) return json({ error: TURNSTILE_ERROR }, 403);

  const r = await registerPartnerAccount(env, body);
  if (r.error) return json({ error: r.error }, r.status || 400);

  const res = {
    ok: true,
    created: !!r.created,
    message: r.created
      ? 'Paskyra paruošta. Į jūsų el. paštą išsiuntėme 6 skaitmenų patvirtinimo kodą (galioja 10 min.).'
      : 'Šis el. paštas jau užregistruotas – išsiuntėme 6 skaitmenų prisijungimo kodą (galioja 10 min.).',
  };

  if (r.ok) {
    await audit(env, {
      actorType: 'partner',
      actorId: r.userId || null,
      action: r.created ? `partner_registered:terms=${r.termsVersion || 'v1'}` : 'login_code_sent',
      objectType: 'partner',
      objectId: r.partnerId || null,
      request,
    });
    const sent = await sendMail(env, {
      to: String(body.email).trim().toLowerCase(),
      ...loginCodeMail(r.code, { isRegistration: !!r.created }),
    });
    await audit(env, {
      actorType: 'system',
      action: sent.ok ? 'mail_register_code_ok' : `mail_register_code_fail:${sent.error}`,
      request,
    });
    if (!isProduction(env)) res.devCode = r.code;
  } else if (r.tooSoon) {
    res.message = 'Kodas jau išsiųstas. Naują galima gauti po minutės.';
  }

  return json(res, r.created ? 201 : 200);
}
