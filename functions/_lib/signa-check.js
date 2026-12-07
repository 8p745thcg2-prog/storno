// Patikrina Signa Platform pasirašymo būseną ir, jei klientas pasirašė, užbaigia užklausą.
//
// Operacija "download" grąžina dokumentą nepriklausomai nuo to, ar jis jau pasirašytas, todėl
// prieš užbaigiant sutartį čia papildomai patikrinama, ar parsisiųstame PDF faile realiai yra
// kriptografinis PAdES / PKCS#7 parašo žodynas (/ByteRange + /Type /Sig arba /SubFilter + netuščias /Contents).
// Taip neautentifikuotas callback'as negali apgauti sistemos su nepasirašytu dokumentu, o cron
// gali saugiai pakartotinai patikrinti užklausas, kurioms callback'as nepasiekė serverio.
import { downloadDocument } from './signa.js';
import { finalizeClientSigned } from './request-flow.js';
import { audit } from './http.js';

const LATIN1 = new TextDecoder('latin1');

export function pdfHasSignature(bytes) {
  if (!bytes || bytes.length < 256) return false;
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) return false;
  const text = LATIN1.decode(bytes);
  const hasByteRange = /\/ByteRange\s*\[\s*\d+\s+\d+\s+\d+\s+\d+\s*\]/.test(text);
  if (!hasByteRange) return false;
  const hasSigType = /\/Type\s*\/Sig\b/.test(text) ||
    /\/SubFilter\s*\/(?:ETSI\.CAdES\.detached|adbe\.pkcs7\.detached|adbe\.pkcs7\.sha1|ETSI\.RFC3161)\b/.test(text);
  if (!hasSigType) return false;
  const contentsMatches = text.match(/\/Contents\s*<([0-9A-Fa-f\s]{64,})>/g);
  if (!contentsMatches) return false;
  // Atmetame vien nulių ruošinius (neužpildytus parašo laukus)
  return contentsMatches.some((m) => /[1-9A-Fa-f]/.test(m.slice(m.indexOf('<'))));
}

async function fetchSignedPdf(env, docExtUid) {
  const bytes = await downloadDocument(env, docExtUid);
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) {
    throw new Error('Signa: gautas ne PDF');
  }
  if (!pdfHasSignature(bytes)) {
    const err = new Error('Signa: dokumentas dar nepasirašytas (nerastas PDF parašas)');
    err.code = 'UNSIGNED_PDF';
    throw err;
  }
  return bytes;
}

export async function completeIfSignedSigna(env, { contractId, requestId, docExtUid, origin, waitUntil, fromCron = false }) {
  let pdf;
  try {
    pdf = await fetchSignedPdf(env, docExtUid);
  } catch (e) {
    if (e && e.code === 'UNSIGNED_PDF') {
      if (!fromCron) {
        await audit(env, { actorType: 'system', action: 'signa_unsigned_pdf_rejected', objectType: 'request', objectId: requestId }).catch(() => {});
      }
      return { signed: false, pending: true, unsigned: true };
    }
    console.error('Signa: nepavyko gauti pasirašyto dokumento', e && e.message);
    return { signed: false, pending: true };
  }
  const r = await finalizeClientSigned(env, { requestId, contractId, pdf, origin, waitUntil, signedBy: 'client' });
  if (!r.already) {
    await audit(env, {
      actorType: fromCron ? 'system' : 'client',
      action: fromCron ? 'signa_signed_cron_recovered' : 'signa_signed',
      objectType: 'request',
      objectId: requestId,
    });
  }
  return { signed: true, recovered: fromCron && !r.already };
}
