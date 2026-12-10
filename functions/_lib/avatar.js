// Buhalterio nuotraukos / įmonės logotipo tikrinimas (magic bytes), saugojimas R2 ir metaduomenų palaikymas.
import { sha256Hex } from './crypto.js';
import { readJson } from './http.js';

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

export function detectImageType(bytes) {
  if (!bytes || bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return 'image/png';
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return 'image/webp';
  return null;
}

export function avatarUrlFor(partnerId, profile) {
  if (!partnerId || !profile || !profile.avatarKey) return null;
  const ver = profile.avatarVer ? `?v=${encodeURIComponent(profile.avatarVer)}` : '';
  return `/api/providers/${encodeURIComponent(partnerId)}/avatar${ver}`;
}

export function preserveAvatarMeta(existingProfile, nextProfile) {
  if (!existingProfile || !nextProfile) return;
  if (existingProfile.avatarKey) nextProfile.avatarKey = existingProfile.avatarKey;
  if (existingProfile.avatarType) nextProfile.avatarType = existingProfile.avatarType;
  if (existingProfile.avatarVer) nextProfile.avatarVer = existingProfile.avatarVer;
}

function decodeImageBase64(b64) {
  const clean = String(b64 || '').replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function readUploadedImage(request) {
  const ct = request.headers.get('Content-Type') || '';
  try {
    if (ct.includes('application/json')) {
      const body = await readJson(request, 3 * 1024 * 1024);
      if (!body || !body.contentBase64) return { error: 'Pasirinkite nuotrauką arba logotipą', status: 400 };
      return { bytes: decodeImageBase64(body.contentBase64) };
    }
    if (ct.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      if (!file || typeof file.arrayBuffer !== 'function') return { error: 'Pasirinkite nuotrauką arba logotipą', status: 400 };
      return { bytes: new Uint8Array(await file.arrayBuffer()) };
    }
    return { error: 'Netinkamas užklausos formatas', status: 400 };
  } catch {
    return { error: 'Nepavyko nuskaityti paveikslėlio failo', status: 400 };
  }
}

export async function savePartnerAvatar(env, partnerId, bytes) {
  if (!bytes || !bytes.length) return { error: 'Failas tuščias', status: 400 };
  if (bytes.length > MAX_AVATAR_BYTES) return { error: 'Nuotrauka negali viršyti 2 MB', status: 413 };
  const contentType = detectImageType(bytes);
  if (!contentType) return { error: 'Palaikomi tik JPG, PNG arba WebP paveikslėliai', status: 422 };

  const row = await env.DB.prepare('SELECT profile FROM partners WHERE id = ?').bind(partnerId).first();
  if (!row) return { error: 'Profilis nerastas', status: 404 };

  const sha = await sha256Hex(bytes);
  const avatarVer = sha.slice(0, 12);
  const avatarKey = `avatars/${partnerId}`;

  if (env.CONTRACTS) {
    await env.CONTRACTS.put(avatarKey, bytes, {
      httpMetadata: { contentType },
      customMetadata: { sha256: sha },
    });
  }

  let profile = {};
  try { profile = JSON.parse(row.profile || '{}'); } catch { profile = {}; }
  profile.avatarKey = avatarKey;
  profile.avatarType = contentType;
  profile.avatarVer = avatarVer;

  await env.DB.prepare('UPDATE partners SET profile = ? WHERE id = ?')
    .bind(JSON.stringify(profile), partnerId).run();

  return {
    ok: true,
    avatarUrl: avatarUrlFor(partnerId, profile),
    avatarType: contentType,
    avatarVer,
    sizeBytes: bytes.length,
  };
}

export async function removePartnerAvatar(env, partnerId) {
  const row = await env.DB.prepare('SELECT profile FROM partners WHERE id = ?').bind(partnerId).first();
  if (!row) return { error: 'Profilis nerastas', status: 404 };

  let profile = {};
  try { profile = JSON.parse(row.profile || '{}'); } catch { profile = {}; }
  const key = profile.avatarKey;
  delete profile.avatarKey;
  delete profile.avatarType;
  delete profile.avatarVer;

  if (key && env.CONTRACTS) {
    await env.CONTRACTS.delete(key).catch(() => {});
  }

  await env.DB.prepare('UPDATE partners SET profile = ? WHERE id = ?')
    .bind(JSON.stringify(profile), partnerId).run();

  return { ok: true };
}
