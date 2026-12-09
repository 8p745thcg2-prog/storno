// Storno administratoriaus skydelis (info@storno.lt) – Bearer autentifikacija (be slapukų).
// Apima: KPI suvestinę, užklausas/sutartis, buhalterių profilius/kainodarą/sutarčių tipus,
// 50–200 € komisinius, mokėjimų būsenas ir 30 dienų grąžinimo atvejų valdymą.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var TOKEN_KEY = 'storno_admin_token';
  var STATUSES = {
    laukia_kliento_paraso: 'Laukia kliento parašo',
    laukia_apmokejimo: 'Laukia apmokėjimo',
    apmoketa: 'Apmokėta',
    pasirasyta: 'Pasirašyta',
    pasibaige_terminas: 'Pasibaigė terminas',
    partneris_atsisake: 'Buhalteris atsisakė',
    grazinta: 'Grąžinta (30 d.)',
    atsaukta: 'Atšaukta',
    uzdaryta: 'Uždaryta',
  };
  var email = '';
  var currentReq = null, currentPart = null, partners = [], allRequests = [];

  function getToken() {
    try {
      var t = localStorage.getItem(TOKEN_KEY);
      if (t) return t;
      var s = sessionStorage.getItem(TOKEN_KEY) || '';
      if (s) { localStorage.setItem(TOKEN_KEY, s); sessionStorage.removeItem(TOKEN_KEY); }
      return s;
    } catch (e) { return ''; }
  }
  function setToken(t) {
    try {
      if (t) { localStorage.setItem(TOKEN_KEY, t); sessionStorage.removeItem(TOKEN_KEY); }
      else { localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_KEY); }
    } catch (e) {}
  }
  function tsToken(form) { var i = form && form.querySelector('[name="cf-turnstile-response"]'); return i ? i.value : ''; }
  function tsReset(form) { var w = form && form.querySelector('.cf-turnstile'); if (window.turnstile && w) try { window.turnstile.reset(w); } catch (e) {} }
  function msg(el, kind, text) { if (!el) return; el.className = 'msg ' + kind; el.textContent = text; }
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
  }
  function when(iso) { return iso ? new Date(iso).toLocaleString('lt-LT', { dateStyle: 'short', timeStyle: 'short' }) : '–'; }
  function eur(n) { return n == null ? '–' : Number(n).toFixed(2).replace('.', ',') + ' €'; }
  function badge(s, label) {
    var c = s === 'laukia_apmokejimo' ? 'wait' : (s === 'apmoketa' || s === 'pasirasyta') ? 'open' : (s === 'grazinta' || s === 'requested') ? 'red' : 'off';
    return el('span', { class: 'badge ' + c }, label);
  }
  function row(dl, k, v) { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, v || '–')); }
  function show(view) {
    ['loginView', 'setupView', 'totpView', 'appView'].forEach(function (v) { $(v).hidden = v !== view; });
    $('who').hidden = view === 'loginView';
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = { Accept: 'application/json' };
    var tok = getToken();
    if (tok) headers.Authorization = 'Bearer ' + tok;
    var init = { method: opts.method || 'GET', headers: headers };
    if (opts.body) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { d._status = r.status; return d; });
    });
  }

  // ---------- Prisijungimas (6 skaitmenų Resend kodas + TOTP, Bearer žetonas) ----------
  $('emailForm').addEventListener('submit', function (e) {
    e.preventDefault();
    email = $('emailForm').elements.email.value.trim();
    $('sendBtn').disabled = true;
    api('/api/admin/login', { method: 'POST', body: { email: email, turnstile: tsToken($('emailForm')) } }).then(function (d) {
      tsReset($('emailForm'));
      if (d._status !== 200) { msg($('loginMsg'), 'bad', d.error || 'Klaida'); return; }
      msg($('loginMsg'), 'ok', d.message + (d.devCode ? ' (Testinis kodas: ' + d.devCode + ')' : ''));
      $('codeForm').hidden = false; $('codeForm').elements.code.focus();
    }).finally(function () { $('sendBtn').disabled = false; });
  });

  $('codeForm').addEventListener('submit', function (e) {
    e.preventDefault();
    $('verifyBtn').disabled = true;
    api('/api/admin/verify', { method: 'POST', body: { email: email, code: $('codeForm').elements.code.value.trim() } }).then(function (d) {
      if (d._status !== 200 || !d.token) { msg($('loginMsg'), 'bad', d.error || 'Klaida'); return; }
      setToken(d.token);
      init();
    }).finally(function () { $('verifyBtn').disabled = false; });
  });

  function startSetup() {
    show('setupView');
    api('/api/admin/totp-setup', { method: 'POST' }).then(function (d) {
      if (d._status !== 200) { msg($('setupMsg'), 'bad', d.error || 'Klaida'); return; }
      $('secret').textContent = d.secret.replace(/(.{4})/g, '$1 ').trim();
      $('otpLink').href = d.uri;
    });
  }

  function totpSubmit(form, out) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var b = form.querySelector('button'); b.disabled = true;
      api('/api/admin/totp-verify', { method: 'POST', body: { code: form.elements.code.value.trim() } }).then(function (d) {
        if (d._status !== 200) { msg(out, 'bad', d.error || 'Klaida'); form.elements.code.value = ''; return; }
        $('secret').textContent = '';
        init();
      }).finally(function () { b.disabled = false; });
    });
  }
  totpSubmit($('setupForm'), $('setupMsg'));
  totpSubmit($('totpForm'), $('totpMsg'));

  $('logout').addEventListener('click', function () {
    api('/api/admin/logout', { method: 'POST' }).finally(function () { setToken(''); show('loginView'); });
  });

  // ---------- Suvestinė (KPI) ----------
  function profileBadge(status, label) {
    var c = status === 'published' ? 'open' : status === 'pending_review' ? 'wait' : status === 'rejected' ? 'red' : 'off';
    return el('span', { class: 'badge ' + c }, label || status);
  }

  function loadOverview() {
    api('/api/admin/overview').then(function (d) {
      if (d._status !== 200) return;
      $('kpiPartners').textContent = (d.partners.published ?? d.partners.active) + ' / ' + d.partners.total;
      $('kpiPartnersSub').textContent = 'Laukia patvirtinimo: ' + (d.partners.pendingReview || 0) + ' · Savo PDF: ' + d.partners.customPdf;
      $('kpiRequests').textContent = String(d.requests.total);
      $('kpiRequestsSub').textContent = 'Užrakinta (laukia apm.): ' + (d.requests.locked ?? d.requests.waiting) + ' · Atrakinta (apm.): ' + (d.requests.unlocked ?? d.requests.paid);
      $('kpiCommPaid').textContent = eur(d.commissions.paidEur);
      $('kpiCommSub').textContent = 'Laukia apm. (užrakinta): ' + eur(d.commissions.waitingEur);
      $('kpiRefunds').textContent = String(d.requests.refundRequested);
      $('kpiRefundsSub').textContent = 'Grąžinta iš viso: ' + eur(d.commissions.refundedEur);
    });
  }

  // ---------- Skirtukai ----------
  function tab(which) {
    ['req', 'part', 'comm', 'rev'].forEach(function (k) {
      $('tab-' + k).classList.toggle('active', k === which);
      $('pane-' + k).hidden = k !== which;
    });
    if (which === 'req') loadRequests();
    if (which === 'part') loadPartners();
    if (which === 'comm') loadCommissions();
    if (which === 'rev') loadReviews();
  }
  $('tab-req').addEventListener('click', function () { tab('req'); });
  $('tab-part').addEventListener('click', function () { tab('part'); });
  $('tab-comm').addEventListener('click', function () { tab('comm'); });
  $('tab-rev').addEventListener('click', function () { tab('rev'); });

  Object.keys(STATUSES).forEach(function (k) { $('fStatus').appendChild(el('option', { value: k }, STATUSES[k])); });
  $('fStatus').addEventListener('change', loadRequests);
  $('fPartner').addEventListener('change', loadRequests);
  $('fRefund').addEventListener('change', loadRequests);
  if ($('fProfileStatus')) $('fProfileStatus').addEventListener('change', function () { loadPartners(currentPart); });

  // ---------- 1. Užklausos ir sutartys ----------
  function loadRequests() {
    var q = '?status=' + encodeURIComponent($('fStatus').value) +
      '&partner=' + encodeURIComponent($('fPartner').value) +
      '&refund=' + encodeURIComponent($('fRefund').value);
    api('/api/admin/requests' + q).then(function (d) {
      if (d._status === 401) { setToken(''); return init(); }
      allRequests = d.requests || [];
      var tb = $('reqRows'); tb.textContent = '';
      if (!allRequests.length) {
        var tr0 = el('tr'); tr0.appendChild(el('td', { colspan: '6' }, 'Užklausų nėra.')); tb.appendChild(tr0);
        return;
      }
      allRequests.forEach(function (r) {
        var tr = el('tr', { class: 'row' + (currentReq === r.id ? ' active' : '') });
        tr.appendChild(el('td', null, r.number || r.id.slice(0, 8)));
        tr.appendChild(el('td', null, r.partnerName || '–'));
        tr.appendChild(el('td', null, r.contractMode === 'custom_pdf' ? 'Savo PDF' : 'Standartinė'));
        tr.appendChild(el('td', null, eur(r.priceEur) + ' → ' + eur(r.commissionEur)));
        var tdS = el('td'); tdS.appendChild(badge(r.status, r.unlockStatusLabel || r.statusLabel)); tr.appendChild(tdS);
        tr.appendChild(el('td', null, r.refundStatus !== 'none' ? r.refundStatusLabel : '–'));
        tr.addEventListener('click', function () { currentReq = r.id; loadRequests(); loadRequest(r.id); });
        tb.appendChild(tr);
      });
    });
  }

  function loadRequest(id) {
    api('/api/admin/requests/' + encodeURIComponent(id)).then(function (r) {
      var box = $('reqDetail'); box.textContent = '';
      if (r._status !== 200) { box.appendChild(el('p', null, r.error || 'Klaida')); return; }
      box.appendChild(el('h2', null, r.summary.number || 'Užklausa'));
      box.appendChild(badge(r.status, r.unlockStatusLabel || r.statusLabel));
      var dl = el('dl', { class: 'kv-list' }); box.appendChild(dl);
      row(dl, 'Buhalteris / įmonė', r.partnerName);
      row(dl, 'Kliento mėnesio kaina', eur(r.priceEur) + ' be PVM');
      row(dl, 'Storno komisinis (50–200 €)', eur(r.commissionEur));
      row(dl, 'Atrakinimo būsena', r.unlocked ? 'Atrakinta – komisinis apmokėtas (kliento duomenys ir PDF prieinami buhalteriui)' : (r.unlockStatusLabel || 'Užrakinta – laukia komisinio apmokėjimo'));
      row(dl, 'Sutarties variantas', r.contractMode === 'custom_pdf' ? 'Savo PDF (' + (r.contract.templateName || '–') + ') + užsakymo priedas' : 'Storno standartinė sutartis');
      row(dl, 'Gauta', when(r.createdAt));
      row(dl, 'Atsakymo terminas', when(r.deadlineAt));
      row(dl, '30 d. grąžinimo garantija iki', when(r.refundDeadlineAt));
      row(dl, 'Grąžinimo būsena', r.refundStatusLabel + (r.refundReason ? ' – ' + r.refundReason : ''));

      if (r.client) {
        box.appendChild(el('h3', { style: 'margin-top:14px' }, 'Kliento duomenys'));
        var c = el('dl', { class: 'kv-list' }); box.appendChild(c);
        row(c, 'Pavadinimas', r.client.name);
        row(c, 'Kodas / IV pažyma', r.client.code);
        row(c, 'PVM kodas', r.client.vat);
        row(c, 'Adresas', r.client.address);
        row(c, 'Atstovas', [r.client.representative, r.client.position].filter(Boolean).join(', '));
        row(c, 'El. paštas', r.client.email);
        row(c, 'Telefonas', r.client.phone);
      }

      box.appendChild(el('h3', { style: 'margin-top:14px' }, 'Pasirašymas ir mokėjimai'));
      var s = el('dl', { class: 'kv-list' }); box.appendChild(s);
      row(s, 'El. parašo teikėjas', r.contract.signingProvider || '–');
      row(s, 'Klientas pasirašė', when(r.contract.clientSignedAt));
      row(s, 'Buhalteris pasirašė', when(r.contract.partnerSignedAt));
      row(s, 'Mokėjimai', r.payments.length ? r.payments.map(function (p) {
        return eur(p.amountEur) + ' · ' + p.status + ' · ' + when(p.paidAt) + (p.providerOrderId ? ' · Paysera ID: ' + p.providerOrderId : '');
      }).join('; ') : 'Nėra');

      // 30 d. grąžinimo ir pavėluotų mokėjimų grąžinimo valdymas
      var out = el('div', { class: 'msg' });
      if (r.status === 'apmoketa' || r.status === 'pasirasyta' || r.refundStatus === 'requested') {
        var paidOrderIds = r.payments.filter(function (p) { return p.providerOrderId && (p.status === 'apmoketa' || p.status === 'grazinta'); }).map(function (p) { return p.providerOrderId; });
        var refCard = el('div', { class: 'notice-box', style: 'margin-top:14px' });
        refCard.appendChild(el('strong', null, 'Komisinio grąžinimo valdymas'));
        refCard.appendChild(el('p', { style: 'margin:6px 0 0;font-size:13px' },
          'Svarbu: patvirtinus grąžinimą sistemoje pasikeičia tik užklausos būsena ir išsiunčiamas laiškas buhalteriui. Pinigus būtina grąžinti per Paysera savitarną' +
          (paidOrderIds.length ? ' (Paysera užsakymo ID: ' + paidOrderIds.join(', ') + ').' : '.')
        ));
        var reasonIn = el('input', { value: r.refundReason || '', placeholder: 'Pastaba / grąžinimo priežastis', style: 'margin-top:8px;width:100%' });
        refCard.appendChild(reasonIn);
        var actRow = el('div', { class: 'actions-row' });
        var approveBtn = el('button', { type: 'button', class: 'btn accent sm' }, 'Patvirtinti grąžinimą (pažymėti grąžinta)');
        var rejectBtn = el('button', { type: 'button', class: 'btn light sm' }, 'Atmesti grąžinimą');
        approveBtn.addEventListener('click', function () {
          var idHint = paidOrderIds.length ? '\nPaysera užsakymo ID: ' + paidOrderIds.join(', ') : '';
          if (!window.confirm('Ar tikrai pažymėti grąžinimą kaip patvirtintą?\n\nPriminimas: pinigai automatiškai nepervedami – lėšas reikia grąžinti per Paysera savitarną.' + idHint)) return;
          resolveRefund(r.id, 'approve', reasonIn.value, out, paidOrderIds);
        });
        rejectBtn.addEventListener('click', function () { resolveRefund(r.id, 'reject', reasonIn.value, out, paidOrderIds); });
        actRow.appendChild(approveBtn);
        actRow.appendChild(rejectBtn);
        refCard.appendChild(actRow);
        box.appendChild(refCard);
      }
      box.appendChild(out);

      box.appendChild(el('h3', { style: 'margin-top:14px' }, 'Audito žurnalas'));
      var log = el('div', { class: 'audit-log-list' }); box.appendChild(log);
      r.log.forEach(function (x) { log.appendChild(el('div', null, when(x.at) + ' · ' + x.actor_type + ' · ' + x.action)); });
    });
  }

  function resolveRefund(reqId, action, reason, out, paidOrderIds) {
    api('/api/admin/requests/' + encodeURIComponent(reqId) + '/refund', {
      method: 'POST',
      body: { action: action, reason: reason },
    }).then(function (d) {
      if (d._status !== 200) { msg(out, 'bad', d.error || 'Klaida'); return; }
      var idHint = paidOrderIds && paidOrderIds.length ? ' (Paysera ID: ' + paidOrderIds.join(', ') + ')' : '';
      msg(out, 'ok', action === 'approve'
        ? 'Grąžinimas pažymėtas kaip patvirtintas. Nepamirškite atlikti lėšų grąžinimo Paysera savitarnoje' + idHint + '.'
        : 'Grąžinimo prašymas atmestas.');
      loadOverview();
      loadRequests();
      loadCommissions();
      if (currentReq === reqId) loadRequest(reqId);
    });
  }

  // ---------- 2. Buhalterių profilių tvirtinimas (pending_review -> published), kainodara ir sutartys ----------
  function loadPartners(selectId) {
    var filterVal = $('fProfileStatus') ? $('fProfileStatus').value : '';
    var qs = filterVal ? '?profileStatus=' + encodeURIComponent(filterVal) : '';
    api('/api/admin/partners' + qs).then(function (d) {
      if (d._status === 401) { setToken(''); return init(); }
      partners = d.partners || [];
      if (!filterVal) {
        var sel = $('fPartner'); var keep = sel.value; sel.textContent = '';
        sel.appendChild(el('option', { value: '' }, 'Visi buhalteriai'));
        partners.forEach(function (p) { sel.appendChild(el('option', { value: p.id }, p.name)); });
        sel.value = keep;
      }

      var tb = $('partRows'); tb.textContent = '';
      if (!partners.length) {
        var tr0 = el('tr'); tr0.appendChild(el('td', { colspan: '6' }, 'Buhalterių pagal pasirinktą filtrą nėra.')); tb.appendChild(tr0);
        return;
      }
      partners.forEach(function (p) {
        var bf = (p.pricing && p.pricing.baseByForm) || {};
        var tr = el('tr', { class: 'row' + (currentPart === p.id ? ' active' : '') });
        tr.appendChild(el('td', null, p.name + ' (' + (p.legalForm || 'UAB') + ')'));
        tr.appendChild(el('td', null, p.contractMode === 'custom_pdf' ? 'Savo PDF' : 'Standartinė'));
        tr.appendChild(el('td', null, 'IV ' + (bf.iv_no_vat ?? 40) + ' € / MB ' + (bf.mb_no_vat ?? 90) + ' €'));
        var tdSt = el('td'); tdSt.appendChild(profileBadge(p.profileStatus, p.profileStatusLabel)); tr.appendChild(tdSt);
        tr.appendChild(el('td', null, p.waiting + ' / ' + p.won));
        tr.appendChild(el('td', null, String(p.late30)));
        tr.addEventListener('click', function () { currentPart = p.id; loadPartners(); editPartner(p); });
        tb.appendChild(tr);
      });
      if (selectId) {
        currentPart = selectId;
        var found = partners.filter(function (x) { return x.id === selectId; })[0];
        if (found) editPartner(found);
      }
    });
  }

  function addField(parent, label, name, value, hint) {
    var wrap = el('div', { class: 'field' });
    wrap.appendChild(el('label', null, label));
    var inp = el('input', { name: name }); inp.value = value || '';
    wrap.appendChild(inp);
    if (hint) wrap.appendChild(el('div', { class: 'field-hint' }, hint));
    parent.appendChild(wrap);
    return inp;
  }

  function editPartner(p) {
    var box = $('partDetail'); box.textContent = '';
    box.appendChild(el('h2', null, p ? p.name : 'Naujas buhalteris / įmonė'));

    var out = el('div', { class: 'msg' });

    if (p) {
      var revBox = el('div', { class: 'notice-box', style: 'margin:10px 0 16px' });
      revBox.appendChild(el('div', null, 'Profilio tvirtinimo būsena (pending_review → published): '));
      revBox.appendChild(profileBadge(p.profileStatus, p.profileStatusLabel));
      var metaParts = [];
      if (p.reviewSubmittedAt) metaParts.push('Pateikta: ' + when(p.reviewSubmittedAt));
      if (p.reviewedAt) metaParts.push('Peržiūrėta: ' + when(p.reviewedAt));
      if (p.reviewNote) metaParts.push('Pastaba: ' + p.reviewNote);
      if (metaParts.length) revBox.appendChild(el('p', { style: 'margin:6px 0 0' }, metaParts.join(' · ')));

      var noteIn = el('input', { value: p.reviewNote || '', placeholder: 'Pastaba buhalteriui (nebūtina, išsiunčiama el. paštu)', style: 'margin-top:8px;width:100%' });
      revBox.appendChild(noteIn);

      var revActs = el('div', { class: 'actions-row' });
      function runReview(action, labelOk) {
        api('/api/admin/partners/' + encodeURIComponent(p.id) + '/review', {
          method: 'POST',
          body: { action: action, note: noteIn.value.trim() },
        }).then(function (d) {
          if (d._status !== 200) { msg(out, 'bad', d.error || 'Klaida'); return; }
          msg(out, 'ok', labelOk);
          loadOverview();
          loadPartners(p.id);
        });
      }
      if (p.profileStatus !== 'published') {
        var pubBtn = el('button', { type: 'button', class: 'btn accent sm' }, 'Patvirtinti ir paskelbti (published)');
        pubBtn.addEventListener('click', function () { pubBtn.disabled = true; runReview('publish', 'Profilis patvirtintas ir paskelbtas viešame sąraše (published).'); });
        revActs.appendChild(pubBtn);
      }
      if (p.profileStatus !== 'rejected') {
        var rejBtn = el('button', { type: 'button', class: 'btn danger sm' }, 'Grąžinti pataisymams (rejected)');
        rejBtn.addEventListener('click', function () { rejBtn.disabled = true; runReview('reject', 'Profilis grąžintas pataisymams (rejected) ir paslėptas.'); });
        revActs.appendChild(rejBtn);
      }
      if (p.profileStatus === 'published') {
        var unpBtn = el('button', { type: 'button', class: 'btn light sm' }, 'Paslėpti (pending_review)');
        unpBtn.addEventListener('click', function () { unpBtn.disabled = true; runReview('unpublish', 'Profilis paslėptas iš viešo sąrašo (pending_review).'); });
        revActs.appendChild(unpBtn);
      }
      revBox.appendChild(revActs);
      box.appendChild(revBox);
    }

    var f = el('form'); box.appendChild(f);
    var g = el('div', { class: 'fields cols-2' }); f.appendChild(g);
    addField(g, 'Pavadinimas / Vardas Pavardė', 'name', p && p.name);
    var lfWrap = el('div', { class: 'field' });
    lfWrap.appendChild(el('label', null, 'Teisinė forma'));
    var lfSel = el('select', { name: 'legalForm' });
    ['Individuali veikla', 'MB', 'UAB', 'IĮ', 'VšĮ'].forEach(function (opt) { lfSel.appendChild(el('option', { value: opt }, opt)); });
    lfSel.value = (p && p.legalForm) || 'Individuali veikla';
    lfWrap.appendChild(lfSel); g.appendChild(lfWrap);

    addField(g, 'Įmonės kodas / IV pažymos Nr.', 'companyCode', p && p.companyCode);
    addField(g, 'Telefonas', 'phone', p && p.phone);
    addField(g, 'Atstovas', 'representative', p && p.representative);
    var cmWrap = el('div', { class: 'field' });
    cmWrap.appendChild(el('label', null, 'Sutarties variantas'));
    var cmSel = el('select', { name: 'contractMode' });
    cmSel.appendChild(el('option', { value: 'standard' }, 'Storno standartinė sutartis'));
    cmSel.appendChild(el('option', { value: 'custom_pdf' }, 'Savo sąlygos (PDF) + užsakymo priedas'));
    cmSel.value = (p && p.contractMode) || 'standard';
    cmWrap.appendChild(cmSel); g.appendChild(cmWrap);

    addField(f, 'El. paštai pranešimams', 'notifyEmails', p && p.notifyEmails.join(', '), 'Keli adresai – per kablelį.');
    addField(f, 'Prisijungiančių naudotojų el. paštai', 'userEmails', p && p.users.map(function (u) { return u.email; }).join(', '), 'Šiais adresais buhalteris prisijungs 6 skaitmenų kodu.');

    // Kainodaros JSON redagavimas
    var prWrap = el('div', { class: 'field', style: 'margin-top:12px' });
    prWrap.appendChild(el('label', null, 'Kainodara pagal Storno kintamuosius (JSON)'));
    var prTa = el('textarea', { name: 'pricingJson', rows: '6' });
    prTa.value = JSON.stringify((p && p.pricing) || {}, null, 2);
    prWrap.appendChild(prTa);
    f.appendChild(prWrap);

    if (p && p.templateName) {
      box.appendChild(el('p', { class: 'field-hint' }, 'Įkeltas PDF failas: ' + p.templateName));
    }

    var psWrap = el('div', { class: 'field', style: 'margin-top:12px' });
    psWrap.appendChild(el('label', null, 'Profilio paskelbimo būsena'));
    var psSel = el('select', { name: 'profileStatus' });
    [
      ['pending_review', 'Laukia patvirtinimo (pending_review – nerodomas)'],
      ['published', 'Patvirtintas ir paskelbtas (published – rodomas viešai)'],
      ['draft', 'Juodraštis (draft – nerodomas)'],
      ['rejected', 'Grąžintas pataisymams (rejected – nerodomas)'],
    ].forEach(function (pair) { psSel.appendChild(el('option', { value: pair[0] }, pair[1])); });
    psSel.value = (p && p.profileStatus) || 'pending_review';
    psWrap.appendChild(psSel);
    f.appendChild(psWrap);

    var saveBtn = el('button', { type: 'submit', class: 'btn full', style: 'margin-top:14px' }, p ? 'Išsaugoti pakeitimus' : 'Sukurti buhalterį');
    f.appendChild(saveBtn);
    box.appendChild(out);

    if (p && p.users.length) {
      box.appendChild(el('h3', { style: 'margin-top:16px' }, 'Paskyros prisijungimai'));
      var ul = el('div', { class: 'audit-log-list' }); box.appendChild(ul);
      p.users.forEach(function (u) {
        var line = el('div', null, u.email + ' · ' + (u.lastLoginAt ? when(u.lastLoginAt) : 'dar nesijungė') + (u.locked ? ' · UŽRAKINTA' : ''));
        if (u.locked) {
          var ub = el('button', { type: 'button', class: 'btn light sm', style: 'margin-left:8px' }, 'Atrakinti');
          ub.addEventListener('click', function () {
            ub.disabled = true;
            api('/api/admin/partners/' + encodeURIComponent(p.id) + '/unlock', { method: 'POST', body: { email: u.email } }).then(function (d) {
              if (d._status !== 200) { msg(out, 'bad', d.error || 'Klaida'); ub.disabled = false; return; }
              msg(out, 'ok', u.email + ' atrakinta.'); loadPartners(p.id);
            });
          });
          line.appendChild(ub);
        }
        ul.appendChild(line);
      });
    }

    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var pricingObj;
      try { pricingObj = prTa.value.trim() ? JSON.parse(prTa.value) : undefined; } catch (err) { msg(out, 'bad', 'Neteisingas kainodaros JSON formatas.'); return; }
      saveBtn.disabled = true;
      var chosenStatus = f.elements.profileStatus.value;
      var body = {
        name: f.elements.name.value,
        legalForm: f.elements.legalForm.value,
        companyCode: f.elements.companyCode.value,
        phone: f.elements.phone.value,
        representative: f.elements.representative.value,
        contractMode: f.elements.contractMode.value,
        notifyEmails: f.elements.notifyEmails.value,
        userEmails: f.elements.userEmails.value,
        pricing: pricingObj,
        profileStatus: chosenStatus,
        active: chosenStatus === 'published',
      };
      api(p ? '/api/admin/partners/' + encodeURIComponent(p.id) : '/api/admin/partners', { method: 'POST', body: body }).then(function (d) {
        if (d._status !== 200 && d._status !== 201) {
          var fErr = d.fields ? ' ' + Object.values(d.fields).join('. ') : '';
          msg(out, 'bad', (d.error || 'Klaida') + fErr);
          return;
        }
        msg(out, d.warning ? 'warn' : 'ok', d.warning || 'Išsaugota.');
        loadOverview();
        loadPartners(p ? p.id : d.id);
      }).finally(function () { saveBtn.disabled = false; });
    });
  }
  $('newPartner').addEventListener('click', function () { currentPart = null; loadPartners(); editPartner(null); });

  // ---------- 3. Komisiniai (50–200 €), atrakinimo būsenos ir 30 d. grąžinimai ----------
  function loadCommissions() {
    api('/api/admin/requests').then(function (d) {
      if (d._status !== 200) return;
      var tb = $('commRows'); tb.textContent = '';
      var rows = d.requests || [];
      if (!rows.length) {
        var tr0 = el('tr'); tr0.appendChild(el('td', { colspan: '7' }, 'Įrašų kol kas nėra.')); tb.appendChild(tr0);
        return;
      }
      rows.forEach(function (r) {
        var tr = el('tr');
        tr.appendChild(el('td', null, r.number || r.id.slice(0, 8)));
        tr.appendChild(el('td', null, r.partnerName || '–'));
        tr.appendChild(el('td', null, eur(r.priceEur)));
        tr.appendChild(el('td', null, eur(r.commissionEur)));
        var tdP = el('td'); tdP.appendChild(badge(r.status, r.unlockStatusLabel || r.paymentStatus)); tr.appendChild(tdP);
        tr.appendChild(el('td', null, r.refundStatus !== 'none' ? r.refundStatusLabel : (r.refundDeadlineAt ? 'Iki ' + when(r.refundDeadlineAt) : '–')));
        var tdA = el('td');
        if (r.refundStatus === 'requested' || r.status === 'apmoketa' || r.status === 'pasirasyta') {
          var bOk = el('button', { type: 'button', class: 'btn accent sm' }, 'Grąžinti (30 d.)');
          bOk.addEventListener('click', function () { resolveRefund(r.id, 'approve', r.refundReason || '30 d. garantija', $('commMsg')); });
          tdA.appendChild(bOk);
        } else {
          tdA.textContent = '–';
        }
        tr.appendChild(tdA);
        tb.appendChild(tr);
      });
    });
  }

  // ---------- 4. Patvirtintų klientų atsiliepimai (platformos ir buhalterių) ----------
  function loadReviews() {
    api('/api/admin/reviews').then(function (d) {
      if (d._status !== 200) return;
      var tb = $('revRows'); tb.textContent = '';
      var rows = d.reviews || [];
      if (!rows.length) {
        var tr0 = el('tr'); tr0.appendChild(el('td', { colspan: '7' }, 'Atsiliepimų kol kas nėra.')); tb.appendChild(tr0);
        return;
      }
      rows.forEach(function (rv) {
        var tr = el('tr');
        tr.appendChild(el('td', null, when(rv.createdAt)));
        tr.appendChild(el('td', null, rv.kind === 'partner' ? ('Buhalteris: ' + (rv.partnerName || rv.partnerId || '–')) : 'Storno platforma'));
        tr.appendChild(el('td', null, '★ ' + rv.rating + ' / 5'));
        tr.appendChild(el('td', null, rv.authorLabel || '–'));
        tr.appendChild(el('td', null, rv.comment || '–'));
        var tdS = el('td');
        tdS.appendChild(badge(rv.visible ? 'apmoketa' : 'atsaukta', rv.visible ? 'Matomas' : 'Paslėptas'));
        tr.appendChild(tdS);
        var tdA = el('td');
        var btn = el('button', { type: 'button', class: 'btn light sm' }, rv.visible ? 'Slėpti' : 'Rodyti');
        btn.addEventListener('click', function () {
          btn.disabled = true;
          api('/api/admin/reviews', { method: 'POST', body: { id: rv.id, visible: !rv.visible } }).then(function (res) {
            if (res._status !== 200) { msg($('revMsg'), 'bad', res.error || 'Klaida'); btn.disabled = false; return; }
            msg($('revMsg'), 'ok', rv.visible ? 'Atsiliepimas paslėptas.' : 'Atsiliepimas vėl rodomas.');
            loadReviews();
          });
        });
        tdA.appendChild(btn);
        tr.appendChild(tdA);
        tb.appendChild(tr);
      });
    });
  }

  function init() {
    if (!getToken()) return show('loginView');
    api('/api/admin/me').then(function (me) {
      if (me._status !== 200) { setToken(''); return show('loginView'); }
      $('whoName').textContent = me.email;
      if (!me.mfaOk) return me.hasTotp ? show('totpView') : startSetup();
      show('appView');
      loadOverview();
      loadPartners();
      tab('req');
    });
  }
  init();
})();
