import { requireAdmin } from '../../../../_lib/admin-auth.js';
import { PROFILE_STATUS_LABELS } from '../../../../_lib/partner.js';
import { sendMail, partnerRecipients, profileReviewedPartnerMail } from '../../../../_lib/mail.js';
import { json, notFound, readJson, audit } from '../../../../_lib/http.js';

// POST /api/admin/partners/:id/review { action: 'publish' | 'reject' | 'unpublish', note? }
// Administratoriaus profilių tvirtinimas: pending_review -> published / rejected / unpublish.
export async function onRequestPost({ request, env, params }) {
  const { session, error } = await requireAdmin(request, env, { write: true });
  if (error) return error;
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(String(params.id || ''))) return notFound();

  const p = await env.DB.prepare('SELECT id, name, contract_mode, template_name, profile_status FROM partners WHERE id = ?').bind(params.id).first();
  if (!p) return notFound();

  let body;
  try { body = await readJson(request, 2048); } catch { return json({ error: 'Netinkami duomenys' }, 400); }

  const action = body && body.action;
  if (!['publish', 'reject', 'unpublish'].includes(action)) {
    return json({ error: 'Netinkamas veiksmas (publish, reject arba unpublish)' }, 400);
  }

  const note = String((body && body.note) || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500);
  const nowIso = new Date().toISOString();

  let profileStatus = 'pending_review';
  let active = 0;
  let auditAction = 'partner_unpublished';

  if (action === 'publish') {
    if (p.contract_mode === 'custom_pdf' && !p.template_name) {
      return json({ error: 'Negalima paskelbti profilio su „Savo PDF“ režimu, kol neįkeltas sutarties PDF failas.' }, 422);
    }
    profileStatus = 'published';
    active = 1;
    auditAction = 'partner_published';
  } else if (action === 'reject') {
    profileStatus = 'rejected';
    active = 0;
    auditAction = 'partner_rejected';
  }

  await env.DB.prepare(
    'UPDATE partners SET profile_status = ?, active = ?, reviewed_at = ?, review_note = ? WHERE id = ?'
  ).bind(
    profileStatus,
    active,
    nowIso,
    note || (action === 'reject' ? 'Reikalingi profilio patikslinimai' : null),
    p.id
  ).run();

  await audit(env, {
    actorType: 'admin',
    actorId: session.adminId,
    action: auditAction,
    objectType: 'partner',
    objectId: p.id,
    request,
  });

  if (action === 'publish' || action === 'reject') {
    const origin = new URL(request.url).origin;
    await sendMail(env, {
      to: await partnerRecipients(env, p.id),
      idempotencyKey: `profile-reviewed-${p.id}-${action}-${nowIso}`,
      ...profileReviewedPartnerMail({
        origin,
        partnerName: p.name,
        status: profileStatus,
        note: note || undefined,
      }),
    }).catch(() => {});
  }

  return json({
    ok: true,
    id: p.id,
    active: !!active,
    profileStatus,
    profileStatusLabel: PROFILE_STATUS_LABELS[profileStatus] || profileStatus,
    reviewedAt: nowIso,
    reviewNote: note || (action === 'reject' ? 'Reikalingi profilio patikslinimai' : null),
  });
}
