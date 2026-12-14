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

  const fmtReviews = (n) => {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return `${n} atsiliepimas`;
    if (m10 >= 2 && m10 <= 9 && (m100 < 12 || m100 > 19)) return `${n} atsiliepimai`;
    return `${n} atsiliepimų`;
  };
  const fmtClients = (n) => {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return `${n} klientas`;
    if (m10 >= 2 && m10 <= 9 && (m100 < 12 || m100 > 19)) return `${n} klientai`;
    return `${n} klientų`;
  };

  list.innerHTML = providers.map((p) => {
    const revs = Number(p.reviews || 0);
    const clients = Number(p.clients || 0);
    const statsParts = [];
    if (revs > 0 && p.rating != null) {
      statsParts.push(`<span class="star" aria-hidden="true">★</span> <strong>${Number(p.rating).toFixed(1).replace('.', ',')}</strong> · ${fmtReviews(revs)}`);
    }
    if (clients > 0) statsParts.push(`Pasirinko ${fmtClients(clients)}`);
    const featuresHtml = (p.features || []).map((f) => `<li>${esc(f)}</li>`).join('');
    const softwareStr = Array.isArray(p.software) && p.software.length ? p.software.join(', ') : '';
    const bf = (p.pricing && p.pricing.baseByForm) || {};
    const formMeta = [
      ['Individuali veikla', 'iv_no_vat', 'IV'],
      ['MB', 'mb_no_vat', 'MB'],
      ['UAB', 'uab_no_vat', 'UAB'],
      ['IĮ', 'ii_no_vat', 'IĮ'],
      ['VšĮ', 'vsi_no_vat', 'VšĮ'],
    ];
    const served = Array.isArray(p.legalForms) && p.legalForms.length
      ? formMeta.filter(([form]) => p.legalForms.includes(form))
      : formMeta;
    const priceItems = served
      .filter(([, key]) => bf[key] != null && Number(bf[key]) > 0)
      .slice(0, 2)
      .map(([, key, short]) => `${short} nuo ${bf[key]} €`);
    const pricingSummary = priceItems.length ? `${priceItems.join(' · ')} / mėn.` : '';
    return `<article class="company-card" id="buhalteris-${esc(p.slug)}">
      <div class="providerhead">
        ${p.avatarUrl ? `<div class="monogram has-avatar"><img src="${esc(p.avatarUrl)}" alt="${esc(p.name)}" loading="lazy"></div>` : `<div class="monogram is-default-logo"><img src="/assets/favicon.svg" alt="${esc(p.name)}" loading="lazy"></div>`}
        <div>
          <h2>${esc(p.name)}</h2>
          <div class="provider-badges" style="margin-top:6px">
            ${p.isSample ? '<span class="tag sample-tag">Pavyzdinis profilis</span>' : ''}
            <span class="tag">${esc(p.tag)}</span>
          </div>
        </div>
      </div>
      ${statsParts.length ? `<div class="review-stats">${statsParts.join(' · ')}</div>` : ''}
      <p>${esc(p.desc)}</p>
      <ul class="pm-features" style="margin:0">${featuresHtml}</ul>
      <div class="company-meta">
        ${softwareStr ? `<div><small>Programos</small><b>${esc(softwareStr)}</b></div>` : ''}
        ${pricingSummary ? `<div><small>Orientacinė kainodara</small><b>${esc(pricingSummary)}</b></div>` : ''}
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
