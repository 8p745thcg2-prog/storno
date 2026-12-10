import { registerPartnerAccount } from '../../_lib/auth.js';
import { adminEmails } from '../../_lib/admin-auth.js';
import { json, readJson, sameOrigin, isProduction, audit } from '../../_lib/http.js';
import { sendMail, loginCodeMail, partnerRegisteredAdminMail } from '../../_lib/mail.js';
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
    const email = String(body.email).trim().toLowerCase();
    await audit(env, {
      actorType: 'partner',
      actorId: r.userId || null,
      action: r.created ? `partner_registered:terms=${r.termsVersion || 'v1'}` : 'login_code_sent',
      objectType: 'partner',
      objectId: r.partnerId || null,
      request,
    });
    const sent = await sendMail(env, {
      to: email,
      ...loginCodeMail(r.code, { isRegistration: !!r.created }),
    });
    await audit(env, {
      actorType: 'system',
      action: sent.ok ? 'mail_register_code_ok' : `mail_register_code_fail:${sent.error}`,
      request,
    });
    if (r.created) {
      const origin = new URL(request.url).origin;
      const adminSent = await sendMail(env, {
        to: adminEmails(env),
        idempotencyKey: `partner-registered-${r.partnerId}`,
        ...partnerRegisteredAdminMail({
          origin,
          email,
          partnerName: String(body.name || '').trim(),
          phone: String(body.phone || '').trim(),
          legalForm: body.legalForm || '',
          companyCode: String(body.companyCode || '').trim(),
        }),
      }).catch((err) => ({ ok: false, error: err && err.message ? err.message : 'err' }));
      await audit(env, {
        actorType: 'system',
        action: adminSent.ok ? 'mail_register_admin_ok' : `mail_register_admin_fail:${adminSent.error}`,
        objectType: 'partner',
        objectId: r.partnerId || null,
        request,
      });
    }
    if (!isProduction(env)) res.devCode = r.code;
  } else if (r.tooSoon) {
    res.message = 'Kodas jau išsiųstas. Naują galima gauti po minutės.';
  }

  return json(res, r.created ? 201 : 200);
}
