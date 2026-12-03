import { PDFDocument } from 'pdf-lib';
import { requirePartner } from '../../_lib/partner.js';
import { sha256Hex } from '../../_lib/crypto.js';
import { json, readJson, audit } from '../../_lib/http.js';

const MAX_PDF_BYTES = 5 * 1024 * 1024; // 5 MB

function isPdfBytes(bytes) {
  return bytes && bytes.length >= 5 &&
    bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d; // %PDF-
}

function decodeBase64(b64) {
  const clean = String(b64 || '').replace(/^data:application\/pdf;base64,/, '').replace(/\s+/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// POST /api/partner/contract-template – buhalteris įkelia savo sąlygų PDF failą (sujungiamą su Storno užsakymo priedu).
export async function onRequestPost({ request, env }) {
  const { session, error } = await requirePartner(request, env, { write: true });
  if (error) return error;

  let filename = 'buhalterio-salygos.pdf';
  let pdfBytes = null;
  const ct = request.headers.get('Content-Type') || '';

  try {
    if (ct.includes('application/json')) {
      const body = await readJson(request, 7 * 1024 * 1024);
      filename = String(body.filename || filename).replace(/[^A-Za-z0-9._\-\sąčęėįšųūžĄČĘĖĮŠŲŪŽ]/g, '_').trim().slice(0, 120) || filename;
      if (!filename.toLowerCase().endsWith('.pdf')) filename += '.pdf';
      pdfBytes = decodeBase64(body.contentBase64);
    } else if (ct.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      if (!file || typeof file.arrayBuffer !== 'function') return json({ error: 'Pasirinkite PDF failą' }, 400);
      filename = String(file.name || filename).slice(0, 120);
      pdfBytes = new Uint8Array(await file.arrayBuffer());
    } else {
      return json({ error: 'Netinkamas užklausos formatas' }, 400);
    }
  } catch {
    return json({ error: 'Nepavyko nuskaityti PDF failo' }, 400);
  }

  if (!pdfBytes || !pdfBytes.length) return json({ error: 'Failas tuščias' }, 400);
  if (pdfBytes.length > MAX_PDF_BYTES) return json({ error: 'PDF failas negali viršyti 5 MB' }, 413);
  if (!isPdfBytes(pdfBytes)) return json({ error: 'Failas turi būti tikras PDF dokumentas (%PDF-)' }, 422);

  let pageCount = 0;
  try {
    const parsed = await PDFDocument.load(pdfBytes);
    pageCount = parsed.getPageCount();
    if (pageCount < 1) return json({ error: 'PDF dokumentas neturi puslapių' }, 422);
  } catch {
    return json({ error: 'PDF failas apsaugotas slaptažodžiu arba sugadintas – įkelkite neužrakintą PDF, kad sistema galėtų jį sujungti su užsakymo priedu.' }, 422);
  }

  const sha256 = await sha256Hex(pdfBytes);
  const templateKey = `templates/${session.partnerId}.pdf`;
  if (env.CONTRACTS) {
    await env.CONTRACTS.put(templateKey, pdfBytes, {
      httpMetadata: { contentType: 'application/pdf' },
      customMetadata: { filename, sha256 },
    });
  }

  await env.DB.prepare(
    "UPDATE partners SET contract_mode = 'custom_pdf', template_key = ?, template_name = ?, template_sha256 = ? WHERE id = ?"
  ).bind(templateKey, filename, sha256, session.partnerId).run();

  await audit(env, {
    actorType: 'partner',
    actorId: session.userId,
    action: 'partner_template_uploaded',
    objectType: 'partner',
    objectId: session.partnerId,
    request,
  });

  return json({
    ok: true,
    contractMode: 'custom_pdf',
    templateName: filename,
    templateSha256: sha256,
    pageCount,
    sizeBytes: pdfBytes.length,
    previewUrl: `/api/providers/${encodeURIComponent(session.partnerId)}/contract-template`,
  }, 201);
}

// DELETE /api/partner/contract-template – pašalina įkeltą PDF ir grąžina į Storno standartinę sutartį.
export async function onRequestDelete({ request, env }) {
  const { session, error } = await requirePartner(request, env, { write: true });
  if (error) return error;

  const p = await env.DB.prepare('SELECT template_key FROM partners WHERE id = ?').bind(session.partnerId).first();
  if (p && p.template_key && env.CONTRACTS) {
    await env.CONTRACTS.delete(p.template_key).catch(() => {});
  }
  await env.DB.prepare(
    "UPDATE partners SET contract_mode = 'standard', template_key = NULL, template_name = NULL, template_sha256 = NULL WHERE id = ?"
  ).bind(session.partnerId).run();

  await audit(env, {
    actorType: 'partner',
    actorId: session.userId,
    action: 'partner_template_removed',
    objectType: 'partner',
    objectId: session.partnerId,
    request,
  });

  return json({ ok: true, contractMode: 'standard' });
}
