import providers from '../../data/providers.json' with { type: 'json' };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtEur(n) {
  return `${Number(n).toFixed(2).replace('.', ',')} €`;
}

function renderPage(p, baseUrl) {
  const url = `${baseUrl}/imone/${p.slug}`;
  const ratingStr = Number(p.rating || 5).toFixed(1).replace('.', ',');
  const allStrengths = [...(p.features || []), ...(p.highlights || [])];
  const featuresHtml = allStrengths.map((f) => `<li>${esc(f)}</li>`).join('\n');
  const software = Array.isArray(p.software) ? p.software : [];
  const softwareChips = software.map((s) => `<span class="pm-chip">${esc(s)}</span>`).join('');
  const legalFormsStr = Array.isArray(p.legalForms) ? p.legalForms.join(', ') : 'Individuali veikla, MB, UAB';
  const ws = p.workStyle || {};
  const pr = p.pricing || {};
  const bf = pr.baseByForm || {};
  const rt = pr.rates || {};
  const ann = pr.annual || { included: false, base: 100 };
  const contractLabel = p.contractMode === 'custom_pdf'
    ? 'Savo sąlygos (PDF) + Storno užsakymo priedas'
    : 'Storno standartinė sutartis';

  return `<!doctype html>
<html lang="lt">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="light only">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.name)} – ${esc(p.tag)} | Storno</title>
<meta name="description" content="${esc(p.name)}: ${esc(p.desc)} Peržiūrėkite kintamųjų kainodarą, apskaitos programas ir sutarties tipą Storno platformoje.">
<link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(p.name)} | Storno">
<meta property="og:description" content="${esc(p.tag)}: ${esc(p.desc)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="lt_LT">
<meta property="og:site_name" content="Storno">
<meta property="og:url" content="${url}">
<link rel="stylesheet" href="/assets/typography.css?v=1">
</head>
<body>
<header class="site-header">
  <div class="header-inner">
    <a class="brand-logo" href="/index.html" aria-label="Storno pradžia"><img src="/assets/storno-logo.png" alt="Storno"></a>
    <nav class="site-nav">
      <a href="/kaip-tai-veikia.html">Kaip veikia</a>
      <a class="current" href="/imones.html">Buhalteriai</a>
      <a href="/index.html#duk">Klausimai</a>
      <a class="partner-link" href="/buhalteriams.html">Buhalteriams</a>
    </nav>
    <a class="navcta" href="/index.html#skaiciuokle">Skaičiuoti kainą</a>
    <details class="nav-mobile">
      <summary class="nav-toggle" aria-label="Meniu"><span aria-hidden="true"></span></summary>
      <div class="nav-mobile-panel" aria-label="Navigacija">
        <a href="/kaip-tai-veikia.html">Kaip veikia</a>
        <a class="current" href="/imones.html">Buhalteriai</a>
        <a href="/index.html#duk">Klausimai</a>
        <a href="/buhalteriams.html">Buhalteriams</a>
      </div>
    </details>
  </div>
</header>

<main class="wrap">
  <section class="page-hero">
    <a class="backlink" href="/imones.html">← Visi Storno buhalteriai</a>
    <div class="providerhead" style="margin-top:8px">
      <div class="pm-monogram">${esc(p.mark)}</div>
      <div>
        <h1>${esc(p.name)}</h1>
        <div class="provider-badges" style="margin-top:8px">
          <span class="tag">${esc(p.tag)}</span>
          <span class="tag contract-tag">${esc(contractLabel)}</span>
        </div>
      </div>
    </div>
    <p style="margin-top:16px">${esc(p.summary || p.desc)}</p>
  </section>

  <div class="pm-stats" style="margin-bottom:28px">
    <span>★ <b>${ratingStr}</b> (${p.reviews || 0} atsiliepimai)</span>
    <span>Pasirinko <b>${p.clients || 0}</b> klientai</span>
    <span>IV nuo <b>${bf.iv_no_vat ?? 40} € / mėn.</b></span>
    <span>MB nuo <b>${bf.mb_no_vat ?? 90} € / mėn.</b></span>
  </div>

  <section class="section">
    <div class="grid-2">
      <div class="card">
        <div class="eyebrow">Stiprybės ir darbo tvarka</div>
        <h2>Apie paslaugų teikėją</h2>
        <ul class="pm-features">${featuresHtml}</ul>
        <p style="margin-top:14px;color:var(--text-secondary)"><strong>Programos:</strong></p>
        <div class="pm-chips">${softwareChips}</div>
        <p class="pm-footnote">Aptarnaujamos formos: ${esc(legalFormsStr)}. ${esc(ws.communication || '')}</p>
      </div>
      <div class="card">
        <div class="eyebrow">Kainodara Storno skaičiuoklėje</div>
        <h2>Įkainiai pagal kintamuosius</h2>
        <dl class="pm-rates">
          <div><dt>Individuali veikla (be PVM / su PVM)</dt><dd>${bf.iv_no_vat ?? 40} € / ${bf.iv_vat ?? 65} €</dd></div>
          <div><dt>MB (be PVM / su PVM)</dt><dd>${bf.mb_no_vat ?? 90} € / ${bf.mb_vat ?? 120} €</dd></div>
          <div><dt>UAB (be PVM / su PVM)</dt><dd>${bf.uab_no_vat ?? 110} € / ${bf.uab_vat ?? 140} €</dd></div>
          <div><dt>Papildoma sąskaita</dt><dd>${fmtEur(rt.invoice ?? 1.3)}</dd></div>
          <div><dt>Banko operacija (XML / PDF)</dt><dd>${fmtEur(rt.bankImport ?? 0.3)} / ${fmtEur(rt.bankPdf ?? 0.65)}</dd></div>
          <div><dt>Darbuotojo apskaita</dt><dd>${fmtEur(rt.employee ?? 18)} / mėn.</dd></div>
          <div><dt>Metinės deklaracijos</dt><dd>${ann.included ? 'Įskaičiuotos į mėnesio kainą' : `nuo ${ann.base} €`}</dd></div>
        </dl>
      </div>
    </div>
  </section>

  <div class="closing-cta">
    <div>
      <div class="eyebrow">Pasirašymas internetu</div>
      <h2>Apskaičiuokite tikslią kainą su ${esc(p.name)}</h2>
      <p>Užpildykite Storno skaičiuoklę, palyginkite kainą su kitais buhalteriais ir pasirašykite sutartį kvalifikuotu el. parašu.</p>
    </div>
    <a class="btn accent" href="/index.html#skaiciuokle">Skaičiuoti kainą</a>
  </div>
</main>

<footer class="site-footer">
  <div class="footer-inner">
    <div class="footer-top">
      <div class="footer-col">
        <h4>Viktorija Andrulytė</h4>
        <p>Storno – buhalterinių paslaugų palyginimo ir nuotolinio sutarčių pasirašymo platforma Lietuvos verslui.</p>
        <ul class="footer-meta">
          <li>Individuali veikla, pažyma Nr. 1455349</li>
          <li><a href="tel:+37064111306">+370 641 11306</a></li>
          <li><a href="mailto:info@storno.lt">info@storno.lt</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <h4>Platforma</h4>
        <a href="/index.html#skaiciuokle">Skaičiuoklė</a>
        <a href="/kaip-tai-veikia.html">Kaip veikia</a>
        <a href="/imones.html">Buhalteriai</a>
        <a href="/index.html#duk">Dažniausi klausimai</a>
      </div>
      <div class="footer-col">
        <h4>Buhalteriams</h4>
        <a href="/buhalteriams.html">Prisijungti / Registruotis</a>
        <a href="/partneris.html">Buhalterio paskyra</a>
      </div>
      <div class="footer-col">
        <h4>Teisinė informacija</h4>
        <a href="/privatumo-politika.html">Privatumo politika</a>
        <a href="/naudojimosi-taisykles.html">Naudojimosi taisyklės</a>
        <a href="/teisiniai-dokumentai.html">Teisiniai dokumentai</a>
      </div>
    </div>
    <div class="footer-bottom">
      <a class="footer-logo" href="/index.html" aria-label="Storno pradžia"><img src="/assets/storno-logo.png" alt="Storno"></a>
      <span>© 2026 Storno · Viktorija Andrulytė (IV pažyma Nr. 1455349). Platforma nenaudoja slapukų.</span>
    </div>
  </div>
</footer>

<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'AccountingService',
  name: p.name,
  description: p.desc,
  areaServed: 'LT',
})}</script>
</body>
</html>`;
}

export async function onRequestGet(context) {
  const { params, request } = context;
  const slug = params.slug;
  const provider = providers.find((p) => p.slug === slug);
  if (!provider) return new Response('Not found', { status: 404 });
  const url = new URL(request.url);
  const baseUrl = `${url.protocol}//${url.host}`;
  return new Response(renderPage(provider, baseUrl), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
