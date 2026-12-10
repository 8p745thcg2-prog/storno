import { notFound } from '../../../_lib/http.js';

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// GET /api/providers/:id/avatar – viešas buhalterio nuotraukos / logotipo gavimas iš R2.
export async function onRequestGet({ request, env, params }) {
  const id = String(params.id || '');
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return notFound();

  const row = await env.DB.prepare('SELECT profile FROM partners WHERE id = ?').bind(id).first();
  if (!row || !env.CONTRACTS) return notFound();

  let profile = {};
  try { profile = JSON.parse(row.profile || '{}'); } catch { profile = {}; }
  if (!profile.avatarKey) return notFound();

  const obj = await env.CONTRACTS.get(profile.avatarKey);
  if (!obj) return notFound();

  const contentType = ALLOWED_TYPES.has(profile.avatarType) ? profile.avatarType : 'image/webp';
  const reqVer = request ? new URL(request.url).searchParams.get('v') : null;
  const immutable = reqVer && profile.avatarVer && reqVer === profile.avatarVer;

  return new Response(await obj.arrayBuffer(), {
    headers: {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': immutable ? 'public, max-age=604800, immutable' : 'public, max-age=300',
    },
  });
}
