(async () => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let providers = null;
  try {
    const res = await fetch('/api/providers');
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.providers)) providers = data.providers;
    }
  } catch {}
  if (providers === null) {
    try {
      const res2 = await fetch('data/providers.json');
      providers = await res2.json();
    } catch {
      document.getElementById('companies').innerHTML = '<p>Buhalterių sąrašo nepavyko įkelti. Pabandykite perkrauti puslapį.</p>';
      return;
    }
  }

  const jump = document.getElementById('jumplist');
  const list = document.getElementById('companies');

  if (!providers.length) {
    if (jump) jump.innerHTML = '';
    list.innerHTML = '<div class="card"><h2>Netrukus čia pasirodys patvirtinti Storno buhalteriai</h2><p>Šiuo metu tvirtiname pirmuosius buhalterius ir buhalterines įmones. Esate buhalteris? Prisijunkite be mėnesinio abonemento.</p><a class="btn accent" href="buhalteriams.html" style="margin-top:12px">Registruotis buhalteriams →</a></div>';
    return;
  }

  jump.innerHTML = providers.map((p) => `<a href="#buhalteris-${esc(p.slug)}">${esc(p.name)}</a>`).join('');

  list.innerHTML = providers.map((p) => {
    const ratingStr = Number(p.rating || 5).toFixed(1).replace('.', ',');
    const featuresHtml = (p.features || []).map((f) => `<li>${esc(f)}</li>`).join('');
    const softwareStr = Array.isArray(p.software) && p.software.length ? p.software.join(', ') : '';
    const bf = (p.pricing && p.pricing.baseByForm) || {};
    const pricingSummary = `IV nuo ${bf.iv_no_vat ?? 40} € · MB nuo ${bf.mb_no_vat ?? 90} € / mėn.`;
    return `<article class="company-card" id="buhalteris-${esc(p.slug)}">
      <div class="providerhead">
        <div class="monogram">${esc(p.mark)}</div>
        <div>
          <h2>${esc(p.name)}</h2>
          <div class="provider-badges" style="margin-top:6px">
            ${p.isSample ? '<span class="tag sample-tag">Pavyzdinis profilis</span>' : ''}
            <span class="tag">${esc(p.tag)}</span>
          </div>
        </div>
      </div>
      <div class="review-stats"><span class="star" aria-hidden="true">★</span> <strong>${ratingStr}</strong> · ${p.reviews || 0} atsiliepimai · Pasirinko ${p.clients || 0} klientai</div>
      <p>${esc(p.desc)}</p>
      <ul class="pm-features" style="margin:0">${featuresHtml}</ul>
      <div class="company-meta">
        ${softwareStr ? `<div><small>Programos</small><b>${esc(softwareStr)}</b></div>` : ''}
        <div><small>Orientacinė kainodara</small><b>${esc(pricingSummary)}</b></div>
      </div>
      <div class="company-actions">
        <a class="btn" href="index.html#skaiciuokle">Skaičiuoti kainą</a>
        <a class="btn light" href="imone/${esc(p.slug)}">Plačiau apie teikėją →</a>
      </div>
    </article>`;
  }).join('');

  const ld = document.createElement('script');
  ld.type = 'application/ld+json';
  ld.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Buhalteriai ir buhalterinės įmonės Storno platformoje',
    itemListElement: providers.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'AccountingService',
        name: p.name,
        description: p.desc,
        areaServed: 'LT',
      },
    })),
  });
  document.body.appendChild(ld);
})();
