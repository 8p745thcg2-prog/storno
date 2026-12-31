// GET /api/sign/signa-return – į šį adresą Signa Platform nukreipia kliento naršyklę (iframe)
// pasirašymo pabaigoje (operacija "sign", parametras postbackUrl). Patys būsenos pasikeitimai
// tikrinami kitaip (žr. functions/api/sign/signa.js ir functions/api/sign/status.js) – šis
// puslapis klientui tik parodo, kad galima uždaryti langą; tėvinis puslapis (pasirasymas.html)
// tuo metu jau pats stebi /api/sign/status.
export async function onRequestGet() {
  return new Response(
    '<!doctype html><html lang="lt"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:Arial,Helvetica,sans-serif;text-align:center;padding:60px 20px;color:#10245f"><p style="font-size:18px;margin-bottom:20px">Pasirašymas užbaigtas.</p><a href="/pasirasymas.html?qes=return" target="_top" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#10245f;color:#fff;text-decoration:none;font-weight:600">Grįžti į Storno</a></body></html>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  );
}
