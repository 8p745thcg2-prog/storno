import providers from '../_lib/providers-catalog.js';
import { sanitizePricing } from '../_lib/pricing.js';
import { isProduction } from '../_lib/http.js';
import { normalizeLegalForms } from '../_lib/partner-admin.js';
import { avatarUrlFor } from '../_lib/avatar.js';

const OPTIONAL_SERVICE_LABELS = [
  ['svs', 'SVS PVM'],
  ['cash', 'Kasa'],
  ['register', 'Kasos aparatai'],
  ['asset', 'Ilgalaikis turtas'],
  ['vehicle', 'Kuro apskaita'],
  ['trip', 'Komandiruotės'],
  ['fx', 'Sąskaitos ne EUR'],
  ['euReport', 'ES pardavimai (FR0564)'],
  ['oss', 'OSS / IOSS'],
  ['intrastat', 'Intrastat'],
  ['stockSummary', 'Suminė prekių apskaita'],
  ['stock', 'Kiekinė prekių apskaita'],
  ['bankPayment', 'Banko pavedimai'],
  ['bClass', 'Išmokos fiz. asmenims'],
  ['access', 'Papildoma prieiga'],
  ['hr', 'Personalo dok.'],
  ['report', 'Valdymo ataskaitos'],
];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtEur(n) {
  return `${Number(n).toFixed(2).replace('.', ',')} €`;
}

function fmtReviewsWord(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} atsiliepimas`;
  if (mod10 >= 2 && mod10 <= 9 && (mod100 < 12 || mod100 > 19)) return `${n} atsiliepimai`;
  return `${n} atsiliepimų`;
}

function fmtClientsWord(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} klientas`;
  if (mod10 >= 2 && mod10 <= 9 && (mod100 < 12 || mod100 > 19)) return `${n} klientai`;
  return `${n} klientų`;
}

function renderStars(n) {
  const v = Math.max(1, Math.min(5, Math.round(Number(n) || 5)));
  return '★'.repeat(v) + '☆'.repeat(5 - v);
}

function renderPage(p, baseUrl) {
  const url = `${baseUrl}/imone/${p.slug}`;
  const hasReviews = Number(p.reviews || 0) > 0 && p.rating != null;
  const ratingStr = hasReviews ? Number(p.rating).toFixed(1).replace('.', ',') : '';
  const clientsCount = Number(p.clients || 0);
  const reviewList = Array.isArray(p.reviewList) ? p.reviewList : [];
  const allStrengths = [...(p.features || []), ...(p.highlights || [])];
  const featuresHtml = allStrengths.map((f) => `<li>${esc(f)}</li>`).join('\n');
  const software = Array.isArray(p.software) ? p.software : [];
  const softwareChips = software.map((s) => `<span class="pm-chip">${esc(s)}</span>`).join('');
  const legalFormsList = Array.isArray(p.legalForms) ? p.legalForms : [];
  const legalFormsStr = legalFormsList.length ? legalFormsList.join(', ') : '–';
  const ws = p.workStyle || {};
  const pr = sanitizePricing(p.pricing, { servedLegalForms: legalFormsList });
  const bf = pr.baseByForm || {};
  const rt = pr.rates || {};
  const ann = pr.annual || { included: false };
  const servedFormMeta = [
    ['Individuali veikla', 'iv', 'IV', 'Individuali veikla'],
    ['MB', 'mb', 'MB', 'MB'],
    ['UAB', 'uab', 'UAB', 'UAB'],
    ['IĮ', 'ii', 'IĮ', 'IĮ'],
    ['VšĮ', 'vsi', 'VšĮ', 'VšĮ'],
  ];
  const formsToShow = legalFormsList.length
    ? servedFormMeta.filter(([form]) => legalFormsList.includes(form))
    : servedFormMeta;
  const startingPrices = formsToShow
    .filter(([, key]) => bf[`${key}_no_vat`] != null && Number(bf[`${key}_no_vat`]) > 0)
    .map(([, key, short, full]) => ({ short, full, val: Number(bf[`${key}_no_vat`]) }));
  const minStartingPrice = startingPrices.length ? Math.min(...startingPrices.map((x) => x.val)) : null;
  const sidebarMiniPricesHtml = startingPrices
    .map((x) => `<div class="profile-mini-price-row"><span>${esc(x.full)}</span><b>nuo ${x.val} € / mėn.</b></div>`)
    .join('\n          ');
  const formChipsHtml = legalFormsList.length
    ? legalFormsList.map((f) => `<span class="pm-chip">${esc(f)}</span>`).join('')
    : '';
  const isVatPct = pr.vatMode === 'percent' && pr.vatPercent != null && pr.vatPercent > 0;
  const baseRatesHtml = formsToShow
    .filter(([, key]) => bf[`${key}_no_vat`] != null || bf[`${key}_vat`] != null)
    .map(([, key, , full]) => {
      const noV = bf[`${key}_no_vat`];
      const vatV = bf[`${key}_vat`];
      if (isVatPct) {
        return `<div><dt>${full} (be PVM)</dt><dd>${noV != null ? `${noV} €` : '–'} (su PVM +${pr.vatPercent} %)</dd></div>`;
      }
      return `<div><dt>${full} (be PVM / su PVM)</dt><dd>${noV != null ? `${noV} €` : '–'} / ${vatV != null ? `${vatV} €` : '–'}</dd></div>`;
    })
    .join('\n          ');
  const servesIv = formsToShow.some(([form]) => form === 'Individuali veikla');
  const servesCo = formsToShow.some(([form]) => ['MB', 'UAB', 'IĮ', 'VšĮ'].includes(form));
  const servesMb = formsToShow.some(([form]) => form === 'MB');
  const annRowHtml = (() => {
    if (ann.included) return '<div><dt>Metinės deklaracijos</dt><dd>Įskaičiuota</dd></div>';
    const parts = [];
    if (servesIv && ann.ivBase != null) parts.push(['IV', `${ann.ivBase} €`]);
    if (servesCo && ann.base != null) parts.push(['įmonėms', `${ann.base} €`]);
    if (!parts.length) return '';
    return `<div><dt>Metinės (${parts.map((x) => x[0]).join(' / ')})</dt><dd>${parts.map((x) => x[1]).join(' / ')}</dd></div>`;
  })();
  const offeredOptionalChips = OPTIONAL_SERVICE_LABELS
    .filter(([k]) => rt[k] !== null && rt[k] !== undefined)
    .map(([k, label]) => `<span class="pm-chip">${esc(label)} (${rt[k] === 0 ? 'įskaičiuota' : fmtEur(rt[k])})</span>`)
    .join('');
  const opsRows = pr.model === 'package' && pr.includedMode === 'combined'
    ? `${pr.included.totalOps > 0 ? `<div><dt>Įskaičiuota op. (kartu)</dt><dd>iki ${pr.included.totalOps} vnt. / mėn.</dd></div>` : ''}
          ${rt.extraOp != null ? `<div><dt>Papildoma operacija</dt><dd>${fmtEur(rt.extraOp)}</dd></div>` : ''}`
    : `${(rt.purchaseInvoice != null || rt.saleInvoice != null) ? `<div><dt>Pirkimo / pardavimo sąskaita</dt><dd>${rt.purchaseInvoice != null ? fmtEur(rt.purchaseInvoice) : '–'} / ${rt.saleInvoice != null ? fmtEur(rt.saleInvoice) : '–'}</dd></div>` : ''}
          ${(rt.bankImport != null || rt.bankPdf != null) ? `<div><dt>Banko op. (XML / PDF)</dt><dd>${rt.bankImport != null ? fmtEur(rt.bankImport) : '–'} / ${rt.bankPdf != null ? fmtEur(rt.bankPdf) : '–'}</dd></div>` : ''}`;
  const empRowHtml = rt.employee != null ? `<div><dt>Darbuotojas / mėn.</dt><dd>${fmtEur(rt.employee)}</dd></div>` : '';
  const mbMemberRowHtml = servesMb && rt.paidMember != null ? `<div><dt>MB nario išmokos / mėn.</dt><dd>${fmtEur(rt.paidMember)}</dd></div>` : '';
  const variableRatesHtml = [
    opsRows,
    empRowHtml,
    mbMemberRowHtml,
    annRowHtml,
    !ann.included && ann.zeroBase != null ? `<div><dt>Nulinės (0) metinės deklaracijos</dt><dd>${ann.zeroBase === 0 ? 'Įskaičiuota' : fmtEur(ann.zeroBase)}</dd></div>` : '',
    rt.hourly != null && rt.hourly > 0 ? `<div><dt>Papildomi darbai</dt><dd>${fmtEur(rt.hourly)} / val.</dd></div>` : '',
    pr.oneOff && pr.oneOff.hireFire != null ? `<div><dt>Priėmimas / atleidimas</dt><dd>${pr.oneOff.hireFire === 0 ? 'Įskaičiuota' : fmtEur(pr.oneOff.hireFire)}</dd></div>` : '',
    pr.oneOff && pr.oneOff.interimReport != null ? `<div><dt>Tarpinis balansas</dt><dd>${pr.oneOff.interimReport === 0 ? 'Įskaičiuota' : fmtEur(pr.oneOff.interimReport)}</dd></div>` : '',
    pr.oneOff && pr.oneOff.extraDeclaration != null ? `<div><dt>Papildoma deklaracija</dt><dd>${pr.oneOff.extraDeclaration === 0 ? 'Įskaičiuota' : fmtEur(pr.oneOff.extraDeclaration)}</dd></div>` : '',
    pr.oneOff && pr.oneOff.docPrep != null ? `<div><dt>Sutarties / įsakymo paruošimas</dt><dd>${pr.oneOff.docPrep === 0 ? 'Įskaičiuota' : fmtEur(pr.oneOff.docPrep)}</dd></div>` : '',
  ].filter((x) => x && x.trim()).join('\n          ');

  const reviewsSectionHtml = reviewList.length
    ? `<section class="section">
    <div class="section-head">
      <div>
        <div class="eyebrow">Patvirtintų klientų atsiliepimai</div>
        <h2>Ką sako per Storno sutartis pasirašę klientai</h2>
      </div>
      <p>Vidurkis: <strong>★ ${ratingStr}</strong> (${fmtReviewsWord(p.reviews)}). Atsiliepimus gali palikti tik realiai sutartį sudarę klientai.</p>
    </div>
    <div class="reviews-grid">
      ${reviewList.map((rv) => `<article class="review-card">
        <div class="review-card-head">
          <span class="review-stars" aria-label="${rv.rating} iš 5">${renderStars(rv.rating)}</span>
          <span class="review-date">${esc(String(rv.createdAt || '').slice(0, 10))}</span>
        </div>
        ${rv.comment ? `<p class="review-text">${esc(rv.comment)}</p>` : ''}
        <div class="review-author">${esc(rv.authorLabel || 'Patvirtintas klientas')}</div>
      </article>`).join('\n')}
    </div>
  </section>`
    : '';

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
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">
<link rel="icon" type="image/png" sizes="48x48" href="/assets/favicon-48x48.png">
<link rel="icon" type="image/png" sizes="96x96" href="/assets/favicon-96x96.png">
<link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="stylesheet" href="/assets/typography.css?v=33">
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
  <div class="profile-page">
    <a class="backlink" href="/imones.html">← Visi Storno buhalteriai</a>

    <header class="profile-header-card">
      <div class="profile-header-identity">
        ${p.avatarUrl ? `<div class="pm-monogram has-avatar"><img src="${esc(p.avatarUrl)}" alt="${esc(p.name)}"></div>` : `<div class="pm-monogram">${esc(p.mark)}</div>`}
        <div>
          <h1>${esc(p.name)}</h1>
          <div class="profile-header-meta">
            ${p.isSample ? '<span class="tag sample-tag">Pavyzdinis profilis</span>' : ''}
            <span class="tag">${esc(p.tag)}</span>
            ${hasReviews ? `<span class="profile-meta-pill">★ <b>${ratingStr}</b> (${fmtReviewsWord(p.reviews)})</span>` : ''}
            ${clientsCount > 0 ? `<span class="profile-meta-pill">Pasirinko <b>${fmtClientsWord(clientsCount)}</b></span>` : ''}
          </div>
        </div>
      </div>
      <div class="profile-header-cta">
        ${minStartingPrice != null ? `<div class="profile-header-price"><small>Bazinė kaina nuo</small><strong>${minStartingPrice} € / mėn.</strong><small>be PVM</small></div>` : ''}
        <a class="btn accent" href="/index.html#skaiciuokle">Skaičiuoti tikslią kainą</a>
      </div>
    </header>

    <div class="profile-layout">
      <div class="profile-main">
        <article class="card">
          <div class="eyebrow">Apie buhalterį</div>
          <h2>Paslaugos ir patirtis</h2>
          <p class="profile-bio-text">${esc(p.summary || p.desc)}</p>
          ${allStrengths.length ? `<ul class="profile-strengths">${featuresHtml}</ul>` : ''}
        </article>
      </div>

      <aside class="profile-sidebar">
        <div class="card profile-sidebar-card">
          ${sidebarMiniPricesHtml ? `<div class="profile-fact-group">
            <div class="profile-fact-label">Bazinė kaina (be PVM)</div>
            <div class="profile-mini-prices">
              ${sidebarMiniPricesHtml}
            </div>
          </div>` : ''}
          ${formChipsHtml ? `<div class="profile-fact-group">
            <div class="profile-fact-label">Aptarnaujamos veiklos formos</div>
            <div class="pm-chips">${formChipsHtml}</div>
          </div>` : ''}
          ${softwareChips ? `<div class="profile-fact-group">
            <div class="profile-fact-label">Apskaitos programos</div>
            <div class="pm-chips">${softwareChips}</div>
          </div>` : ''}
          <div class="profile-fact-group">
            <div class="profile-fact-label">Darbo tvarka</div>
            <ul class="profile-work-list">
              <li>${esc(ws.documents || 'Elektroninis dokumentų pateikimas.')}</li>
              <li>${esc(ws.communication || 'Atsakymas per 3 darbo dienas.')}</li>
              <li>Sutartis pasirašoma kvalifikuotu el. parašu</li>
            </ul>
          </div>
          <div class="profile-sidebar-footer">
            Kainų skaičiuoklė ir sutarčių pasirašymas klientams yra visiškai nemokami.
          </div>
        </div>
      </aside>
    </div>

    <section class="card profile-pricing-card">
      <div class="eyebrow">Kainodara Storno skaičiuoklėje (be PVM)</div>
      <h2>Įkainiai pagal kintamuosius</h2>
      <div class="profile-pricing-split">
        ${baseRatesHtml ? `<div class="profile-rate-panel">
          <h3>Baziniai mėnesio tarifai</h3>
          <dl class="pm-rates">
            ${baseRatesHtml}
          </dl>
        </div>` : ''}
        ${variableRatesHtml ? `<div class="profile-rate-panel">
          <h3>Kintamųjų ir papildomi įkainiai</h3>
          <dl class="pm-rates">
            ${variableRatesHtml}
          </dl>
        </div>` : ''}
      </div>
      ${offeredOptionalChips ? `<div class="profile-optional-block"><h3>Teikiamos papildomos paslaugos</h3><div class="pm-chips">${offeredOptionalChips}</div></div>` : ''}
    </section>
  </div>

  ${reviewsSectionHtml}

  <div class="closing-cta">
    <div>
      <div class="eyebrow">Pasirašymas internetu</div>
      <h2>Sužinokite tikslią kainą pagal savo apimtis</h2>
      <p>Užpildykite Storno skaičiuoklę, palyginkite ${esc(p.name)} su kitais buhalteriais ir pasirašykite sutartį el. parašu.</p>
    </div>
    <a class="btn accent" href="/index.html#skaiciuokle">Skaičiuoti kainą</a>
  </div>
</main>

<footer class="site-footer">
  <div class="footer-inner">
    <div class="footer-top">
      <div class="footer-col">
        <h4>Storno</h4>
        <p>Buhalterinių paslaugų palyginimo ir nuotolinio sutarčių pasirašymo platforma Lietuvos verslui.</p>
        <ul class="footer-meta">
          <li><a href="tel:+37064111306">+370 641 11306</a></li>
          <li><a href="mailto:info@storno.lt">info@storno.lt</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <h4>Klientams</h4>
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
      <span>© 2026 Storno.</span>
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
<script src="/assets/feedback.js?v=1" defer></script>
</body>
</html>`;
}

async function findPublishedDbProvider(env, slug) {
  if (!env || !env.DB) return { match: null, count: 0 };
  try {
    const { results = [] } = await env.DB.prepare(
      `SELECT id, name, profile, pricing, contract_mode
         FROM partners
        WHERE active = 1 AND profile_status = 'published'`
    ).all();
    for (const row of results) {
      let prof = {};
      let pr = {};
      try { prof = JSON.parse(row.profile || '{}'); } catch { prof = {}; }
      try { pr = JSON.parse(row.pricing || '{}'); } catch { pr = {}; }
      const rowSlug = prof.slug || row.id;
      if (rowSlug === slug || row.id === slug) {
        const mark = prof.mark || row.name.replace(/[^A-Za-zĄČĘĖĮŠŲŪŽąčęėįšųūž]/g, '').slice(0, 1).toUpperCase() || 'S';
        let rating = null;
        let reviews = 0;
        let clients = 0;
        let reviewList = [];
        try {
          const stat = await env.DB.prepare(
            "SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE kind = 'partner' AND partner_id = ? AND visible = 1"
          ).bind(row.id).first();
          reviews = Number((stat && stat.n) || 0);
          rating = reviews > 0 ? Math.round(Number(stat.avg) * 10) / 10 : null;
          if (reviews > 0) {
            const { results: rList = [] } = await env.DB.prepare(
              `SELECT rating, comment, author_label, created_at
                 FROM reviews
                WHERE kind = 'partner' AND partner_id = ? AND visible = 1
                ORDER BY created_at DESC LIMIT 10`
            ).bind(row.id).all();
            reviewList = rList.map((rv) => ({
              rating: rv.rating,
              comment: rv.comment || '',
              authorLabel: rv.author_label,
              createdAt: rv.created_at,
            }));
          }
        } catch {}
        try {
          const cRow = await env.DB.prepare(
            "SELECT COUNT(*) AS n FROM requests WHERE partner_id = ? AND status IN ('apmoketa', 'pasirasyta')"
          ).bind(row.id).first();
          clients = Number((cRow && cRow.n) || 0);
        } catch {}
        return {
          count: results.length,
          match: {
            id: row.id,
            slug: rowSlug,
            mark,
            avatarUrl: avatarUrlFor(row.id, prof),
            name: row.name,
            tag: prof.tag || 'Buhalterinė apskaita',
            desc: prof.desc || `${row.name} – buhalterinės apskaitos paslaugos per Storno.`,
            summary: prof.summary || prof.desc || '',
            features: Array.isArray(prof.features) && prof.features.length
              ? prof.features
              : ['Aiški kainodara pagal Storno kintamuosius', 'Atsakymas ir sutarties patvirtinimas per 3 d. d.'],
            highlights: Array.isArray(prof.highlights) ? prof.highlights : [],
            software: Array.isArray(prof.software) && prof.software.length ? prof.software : [],
            legalForms: normalizeLegalForms(prof.legalForms),
            workStyle: prof.workStyle || { communication: 'Tiesioginis ryšys su priskirtu buhalteriu darbo dienomis' },
            pricing: pr,
            contractMode: row.contract_mode === 'custom_pdf' ? 'custom_pdf' : 'standard',
            rating,
            reviews,
            clients,
            reviewList,
          },
        };
      }
    }
    return { match: null, count: results.length };
  } catch (e) {
    console.error('Nepavyko užkrauti D1 profilio:', e && e.message);
  }
  return { match: null, count: 0 };
}

export async function onRequestGet(context) {
  const { params, request, env } = context;
  const slug = String(params.slug || '');
  const dbRes = await findPublishedDbProvider(env, slug);
  let provider = dbRes.match;
  if (!provider) {
    if (isProduction(env)) {
      if (dbRes.count === 0) {
        const sample = providers.slice(0, 3).find((p) => p.slug === slug);
        if (sample) provider = { ...sample, rating: null, reviews: 0, clients: 0, reviewList: [], isSample: true };
      }
    } else {
      const cat = providers.find((p) => p.slug === slug) || null;
      if (cat) provider = { ...cat, rating: null, reviews: 0, clients: 0, reviewList: [] };
    }
  }
  if (!provider) return new Response('Not found', { status: 404 });
  const url = new URL(request.url);
  const baseUrl = `${url.protocol}//${url.host}`;
  return new Response(renderPage(provider, baseUrl), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
