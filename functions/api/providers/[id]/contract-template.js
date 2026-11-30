import { notFound } from '../../../_lib/http.js';

// GET /api/providers/:id/contract-template – vieša buhalterio įkeltų sąlygų PDF peržiūra klientui prieš pasirašant.
export async function onRequestGet({ env, params }) {
  const id = String(params.id || '');
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return notFound();
  const p = await env.DB.prepare(
    'SELECT contract_mode, template_key, template_name FROM partners WHERE id = ?'
  ).bind(id).first();
  if (!p || p.contract_mode !== 'custom_pdf' || !p.template_key || !env.CONTRACTS) return notFound();
  const obj = await env.CONTRACTS.get(p.template_key);
  if (!obj) return notFound();
  const safeName = String(p.template_name || 'buhalterio-salygos.pdf').replace(/[^A-Za-z0-9._-]/g, '_');
  return new Response(await obj.arrayBuffer(), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${safeName}"`,
      'Cache-Control': 'no-store',
    },
  });
}
