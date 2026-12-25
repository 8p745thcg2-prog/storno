import { requireAdmin } from '../../../_lib/admin-auth.js';
import { decryptBytes } from '../../../_lib/crypto.js';
import { json, notFound, audit } from '../../../_lib/http.js';

// GET /api/admin/invoices/:id – atsisiunčia PVM sąskaitos faktūros arba kreditinės sąskaitos PDF.
export async function onRequestGet({ request, env, params }) {
  const { error } = await requireAdmin(request, env);
  if (error) return error;
  const id = String(params.id || '');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return notFound();
  if (!env.CONTRACTS) return notFound();

  let doc = await env.DB.prepare('SELECT number, file_key, wrapped_key, sha256 FROM commission_invoices WHERE id = ?').bind(id).first();
  let kind = 'invoice';
  if (!doc) {
    doc = await env.DB.prepare('SELECT number, file_key, wrapped_key, sha256 FROM commission_credit_notes WHERE id = ?').bind(id).first().catch(() => null);
    kind = 'credit_note';
  }
  if (!doc) return notFound();

  const obj = await env.CONTRACTS.get(doc.file_key);
  if (!obj) return notFound();
  const pdf = await decryptBytes(env, { wrappedKey: doc.wrapped_key, ciphertext: new Uint8Array(await obj.arrayBuffer()) }, `${kind}:${id}`);
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', pdf));
  if ([...h].map((b) => b.toString(16).padStart(2, '0')).join('') !== doc.sha256) return json({ error: 'Failo vientisumo klaida' }, 500);
  await audit(env, { actorType: 'admin', action: kind === 'credit_note' ? 'credit_note_downloaded' : 'invoice_downloaded', objectType: kind, objectId: id, request });
  return new Response(pdf, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${doc.number}.pdf"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
