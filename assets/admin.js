// Storno administratoriaus skydelis (info@storno.lt) – Bearer autentifikacija (be slapukų).
// Apima: KPI suvestinę, užklausas/sutartis, buhalterių profilius/kainodarą/sutarčių tipus,
// komisinius, mokėjimų būsenas ir 30 dienų grąžinimo atvejų valdymą.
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

  var monthlyCommissions = [];

  function renderMonthlyCommissions() {
    var tb = $('commMonthlyRows');
    if (!tb) return;
    tb.textContent = '';
    if (!monthlyCommissions.length) {
      var tr0 = el('tr');
      tr0.appendChild(el('td', { colspan: '5' }, 'Mėnesinių įrašų kol kas nėra.'));
      tb.appendChild(tr0);
      return;
    }
    var sumPaidCount = 0, sumPaid = 0, sumRef = 0, sumWait = 0;
    monthlyCommissions.forEach(function (m) {
      sumPaidCount += m.paidCount || 0;
      sumPaid += m.paidEur || 0;
      sumRef += m.refundedEur || 0;
      sumWait += m.waitingEur || 0;
      var tr = el('tr', { class: 'row' });
      tr.appendChild(el('td', null, m.month));
      tr.appendChild(el('td', null, String(m.paidCount || 0)));
      tr.appendChild(el('td', null, eur(m.paidEur)));
      tr.appendChild(el('td', null, m.refundedEur > 0 ? eur(m.refundedEur) + ' (' + (m.refundedCount || 0) + ')' : '0,00 €'));
      tr.appendChild(el('td', null, m.waitingEur > 0 ? eur(m.waitingEur) + ' (' + (m.waitingCount || 0) + ')' : '0,00 €'));
      tr.addEventListener('click', function () {
        if ($('fCommMonth')) {
          $('fCommMonth').value = $('fCommMonth').value === m.month ? '' : m.month;
          renderCommRows();
        }
      });
      tb.appendChild(tr);
    });
    var trSum = el('tr');
    var tdLbl = el('td'); tdLbl.appendChild(el('strong', null, 'Iš viso')); trSum.appendChild(tdLbl);
    var tdCnt = el('td'); tdCnt.appendChild(el('strong', null, String(sumPaidCount))); trSum.appendChild(tdCnt);
    var tdPaid = el('td'); tdPaid.appendChild(el('strong', null, eur(sumPaid))); trSum.appendChild(tdPaid);
    var tdRef = el('td'); tdRef.appendChild(el('strong', null, eur(sumRef))); trSum.appendChild(tdRef);
    var tdWait = el('td'); tdWait.appendChild(el('strong', null, eur(sumWait))); trSum.appendChild(tdWait);
    tb.appendChild(trSum);
  }

  function loadOverview() {
    api('/api/admin/overview').then(function (d) {
      if (d._status !== 200) return;
      $('kpiPartners').textContent = (d.partners.published ?? d.partners.active) + ' / ' + d.partners.total;
      $('kpiPartnersSub').textContent = 'Laukia patvirtinimo: ' + (d.partners.pendingReview || 0) + ' · Juodraščiai: ' + (d.partners.draft || 0) + ' · Savo PDF: ' + d.partners.customPdf;
      $('kpiRequests').textContent = String(d.requests.total);
      $('kpiRequestsSub').textContent = 'Užrakinta (laukia apm.): ' + (d.requests.locked ?? d.requests.waiting) + ' · Atrakinta (apm.): ' + (d.requests.unlocked ?? d.requests.paid);
      $('kpiCommPaid').textContent = eur(d.commissions.paidEur);
      var cm = d.commissions.currentMonth;
      $('kpiCommSub').textContent = (cm ? ('Šį mėn. (' + cm.month + '): ' + eur(cm.paidEur) + ' · ') : '') + 'Laukia: ' + eur(d.commissions.waitingEur);
      $('kpiRefunds').textContent = String(d.requests.refundRequested);
      $('kpiRefundsSub').textContent = 'Grąžinta iš viso: ' + eur(d.commissions.refundedEur);
      monthlyCommissions = Array.isArray(d.commissions.monthly) ? d.commissions.monthly : [];
      renderMonthlyCommissions();
    });
  }

  // ---------- Skirtukai ----------
  function tab(which) {
    ['req', 'part', 'comm', 'inv', 'rev', 'clicks'].forEach(function (k) {
      $('tab-' + k).classList.toggle('active', k === which);
      $('pane-' + k).hidden = k !== which;
    });
    if (which === 'req') loadRequests();
    if (which === 'part') loadPartners();
    if (which === 'comm') loadCommissions();
    if (which === 'inv') loadInvoices();
    if (which === 'rev') loadReviews();
    if (which === 'clicks') loadClicks();
  }
  $('tab-req').addEventListener('click', function () { tab('req'); });
  $('tab-part').addEventListener('click', function () { tab('part'); });
  $('tab-comm').addEventListener('click', function () { tab('comm'); });
  $('tab-inv').addEventListener('click', function () { tab('inv'); });
  $('tab-rev').addEventListener('click', function () { tab('rev'); });
  $('tab-clicks').addEventListener('click', function () { tab('clicks'); });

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
      var adminCommNote = r.summary && r.summary.commissionPromo
        ? ' (akcija iki 01-31' + (r.summary.commissionPromo.standardEur > r.commissionEur ? ', vietoje ' + eur(r.summary.commissionPromo.standardEur) : '') + ')'
        : '';
      row(dl, 'Storno komisinis', eur(r.commissionEur) + adminCommNote);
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

      var reqLabel = (r.summary && r.summary.number) || r.id;
      var rDz = el('div', { class: 'admin-danger-zone' });
      rDz.appendChild(el('p', null, 'Pašalina užklausą, sutarties PDF failą ir susietus mokėjimo / atsiliepimų įrašus.'));
      var rDelBtn = el('button', { type: 'button', class: 'btn danger sm' }, 'Ištrinti užklausą');
      function performReqDelete(force) {
        rDelBtn.disabled = true;
        var path = '/api/admin/requests/' + encodeURIComponent(r.id) + (force ? '?force=1' : '');
        api(path, { method: 'DELETE' }).then(function (d) {
          if (d._status === 409 && d.needsForce && !force) {
            rDelBtn.disabled = false;
            var warnTxt = 'Užklausa „' + reqLabel + '“ pažymėta kaip apmokėta / pasirašyta.\n\nAr tikrai norite visam laikui ištrinti šį įrašą (jei tai testinė sutartis)?';
            if (window.confirm(warnTxt)) performReqDelete(true);
            return;
          }
          if (d._status !== 200) {
            msg(out, 'bad', d.error || 'Nepavyko ištrinti užklausos.');
            rDelBtn.disabled = false;
            return;
          }
          currentReq = null;
          box.textContent = '';
          box.appendChild(el('div', { class: 'msg ok' }, 'Užklausa „' + reqLabel + '“ pašalinta.'));
          loadOverview();
          loadRequests();
          loadCommissions();
        });
      }
      rDelBtn.addEventListener('click', function () {
        if (!window.confirm('Ar tikrai norite visam laikui ištrinti užklausą „' + reqLabel + '“? Šio veiksmo atšaukti nepavyks.')) return;
        performReqDelete(false);
      });
      rDz.appendChild(rDelBtn);
      box.appendChild(rDz);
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
  function partnerLabel(p) {
    if (!p) return 'Be pavadinimo';
    if (p.name && String(p.name).trim()) return p.name;
    if (p.users && p.users[0] && p.users[0].email) return p.users[0].email;
    if (p.notifyEmails && p.notifyEmails[0]) return p.notifyEmails[0];
    return 'Be pavadinimo';
  }

  function completionBadge(c) {
    var pct = c && typeof c.percent === 'number' ? c.percent : 0;
    var cls = pct >= 100 ? 'open' : pct >= 50 ? 'wait' : 'off';
    return el('span', { class: 'badge ' + cls }, pct + ' %');
  }

  function loadPartners(selectId, flashMsg) {
    var filterVal = $('fProfileStatus') ? $('fProfileStatus').value : '';
    var qs = filterVal ? '?profileStatus=' + encodeURIComponent(filterVal) : '';
    api('/api/admin/partners' + qs).then(function (d) {
      if (d._status === 401) { setToken(''); return init(); }
      partners = d.partners || [];
      if (!filterVal) {
        var sel = $('fPartner'); var keep = sel.value; sel.textContent = '';
        sel.appendChild(el('option', { value: '' }, 'Visi buhalteriai'));
        partners.forEach(function (p) { sel.appendChild(el('option', { value: p.id }, partnerLabel(p))); });
        sel.value = keep;
      }

      var tb = $('partRows'); tb.textContent = '';
      if (!partners.length) {
        var tr0 = el('tr'); tr0.appendChild(el('td', { colspan: '6' }, 'Buhalterių pagal pasirinktą filtrą nėra.')); tb.appendChild(tr0);
        return;
      }
      partners.forEach(function (p) {
        var bf = (p.pricing && p.pricing.baseByForm) || {};
        var lf = (p.profile && Array.isArray(p.profile.legalForms) && p.profile.legalForms.length) ? p.profile.legalForms : null;
        var baseCells = FORM_KEYS.filter(function (fk) {
          return (!lf || lf.indexOf(fk[0]) !== -1) && bf[fk[1] + '_no_vat'] != null;
        }).slice(0, 2)
          .map(function (fk) { return fk[2] + ' ' + bf[fk[1] + '_no_vat'] + ' €'; }).join(' / ');
        var tr = el('tr', { class: 'row' + (currentPart === p.id ? ' active' : '') });

        var tdName = el('td');
        var displayName = partnerLabel(p);
        tdName.appendChild(el('div', null, displayName + (p.name ? ' (' + (p.legalForm || 'UAB') + ')' : '')));
        var primaryEmail = (p.users && p.users[0] && p.users[0].email) || (p.notifyEmails && p.notifyEmails[0]) || '';
        var subParts = [];
        if (primaryEmail && primaryEmail !== displayName) subParts.push(primaryEmail);
        subParts.push(p.contractMode === 'custom_pdf' ? 'Savo PDF' : 'Standartinė');
        subParts.push(p.legacyCommission ? 'Komisinis: 50–200 € (senas)' : 'Komisinis: 50 %');
        if (p.commissionPromo && p.commissionPromo.active) {
          subParts.push(p.legacyCommission ? 'akcija 50 € iki 01-31' : 'akcija maks. 50 € iki 01-31');
        }
        tdName.appendChild(el('span', { class: 'admin-submeta' }, subParts.join(' · ')));
        tr.appendChild(tdName);

        var tdComp = el('td');
        var comp = p.completion || { filled: 0, total: 15, percent: 0 };
        tdComp.appendChild(completionBadge(comp));
        tdComp.appendChild(el('span', { class: 'admin-submeta' }, comp.filled + ' / ' + comp.total + (comp.hasAvatar ? ' · nuotr.' : '')));
        tr.appendChild(tdComp);

        var tdAct = el('td');
        tdAct.appendChild(el('div', null, 'Reg. ' + when(p.createdAt)));
        var actSub = p.lastActivityAt && p.lastActivityAt !== p.createdAt
          ? (p.lastActivityLabel ? p.lastActivityLabel + ' · ' : '') + when(p.lastActivityAt)
          : (p.lastLoginAt ? 'Prisijungė ' + when(p.lastLoginAt) : 'Dar nesijungė');
        tdAct.appendChild(el('span', { class: 'admin-submeta' }, actSub));
        tr.appendChild(tdAct);

        tr.appendChild(el('td', null, baseCells || '–'));
        var tdSt = el('td'); tdSt.appendChild(profileBadge(p.profileStatus, p.profileStatusLabel)); tr.appendChild(tdSt);
        tr.appendChild(el('td', null, p.waiting + ' / ' + p.won + (p.late30 > 0 ? ' (vėl. ' + p.late30 + ')' : '')));
        tr.addEventListener('click', function () { currentPart = p.id; loadPartners(); editPartner(p); });
        tb.appendChild(tr);
      });
      if (selectId) {
        currentPart = selectId;
        var found = partners.filter(function (x) { return x.id === selectId; })[0];
        if (found) editPartner(found, flashMsg);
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

  var OPT_RATES = [
    ['svs', 'SVS PVM'],
    ['cash', 'Kasa'],
    ['register', 'Kasos ap.'],
    ['asset', 'Ilg. turtas'],
    ['vehicle', 'Kuras'],
    ['trip', 'Komandiruotės'],
    ['fx', 'Ne EUR'],
    ['euReport', 'ES (FR0564)'],
    ['oss', 'OSS/IOSS'],
    ['intrastat', 'Intrastat'],
    ['stockSummary', 'Sandėlis (sum.)'],
    ['stock', 'Sandėlis (kiek.)'],
    ['bankPayment', 'Pavedimas'],
    ['bClass', 'B klasė'],
    ['access', 'Prieiga'],
    ['hr', 'Personalo dok.'],
    ['report', 'Valdymo atask.'],
  ];
  var ONE_OFF_RATES = [
    ['hireFire', 'Priėmimas / atleidimas'],
    ['interimReport', 'Tarpinis balansas'],
    ['extraDeclaration', 'Papild. deklaracija'],
    ['docPrep', 'Sutartis / įsakymas'],
  ];
  var FORM_KEYS = [
    ['Individuali veikla', 'iv', 'IV'],
    ['MB', 'mb', 'MB'],
    ['UAB', 'uab', 'UAB'],
    ['IĮ', 'ii', 'IĮ'],
    ['VšĮ', 'vsi', 'VšĮ'],
  ];

  function fmtNum(n) {
    if (n == null || n === '') return '–';
    var v = Number(n);
    if (!Number.isFinite(v)) return '–';
    return (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, '')).replace('.', ',') + ' €';
  }

  function buildPartnerSummary(p) {
    var wrap = el('div', { style: 'margin:0 0 18px' });
    var prof = (p && p.profile) || {};
    var pr = (p && p.pricing) || {};
    var bf = pr.baseByForm || {};
    var inc = pr.included || {};
    var rt = pr.rates || {};
    var ann = pr.annual || {};
    var oo = pr.oneOff || {};
    var forms = Array.isArray(prof.legalForms) ? prof.legalForms : [];
    var sw = Array.isArray(prof.software) ? prof.software : [];
    var feats = Array.isArray(prof.features) ? prof.features : [];

    var filledOpt = [];
    OPT_RATES.forEach(function (pair) {
      var v = rt[pair[0]];
      if (v !== null && v !== undefined) {
        filledOpt.push(pair[1] + ': ' + (Number(v) === 0 ? '0 € (įsk.)' : fmtNum(v)));
      }
    });

    // Automatinė greita patikra
    var warns = [];
    if (filledOpt.length === 0) warns.push('Neužpildyta nė viena papildoma paslauga (0/17) – klientams su papildomais poreikiais profilis nebus rodomas.');
    if (pr.model === 'package' && pr.base === 90 && pr.minimum === 90 && pr.vatAddon === 30
      && inc.purchases === 15 && inc.sales === 15 && inc.bank === 50
      && rt.purchaseInvoice === 1.5 && rt.saleInvoice === 1.5 && rt.employee === 30 && rt.hourly === 40) {
      warns.push('Kainodara sutampa su numatytąja pavyzdine – verta pasitikslinti, ar buhalteris įvedė savo kainas.');
    }
    if (feats.some(function (x) { return /(https?:\/\/|www\.|\.[a-z]{2,}\b)/i.test(String(x || '')); })) {
      warns.push('Stiprybėse yra išorinė nuoroda / svetainės adresas.');
    }
    var sumLen = String(prof.summary || '').length;
    if (sumLen === 800 || sumLen >= 1495) {
      warns.push('Aprašymas pasiekė simbolių ribą (' + sumLen + ' simb.) – tekstas pabaigoje gali būti nukirstas.');
    }
    if (warns.length) {
      var wBox = el('div', { class: 'msg warn', style: 'margin:0 0 12px;white-space:pre-line' }, warns.map(function (w) { return '• ' + w; }).join('\n'));
      wrap.appendChild(wBox);
    }

    // 1. Profilio suvestinė
    var hProf = el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 0 6px' });
    hProf.appendChild(el('h3', { style: 'margin:0' }, 'Profilio suvestinė'));
    if (prof.slug && p.profileStatus === 'published') {
      hProf.appendChild(el('a', { href: '/imone/' + encodeURIComponent(prof.slug), target: '_blank', rel: 'noopener', style: 'font-size:13px;text-decoration:underline' }, 'Atidaryti viešą profilį ↗'));
    }
    wrap.appendChild(hProf);

    // Nuotraukos / logotipo peržiūra ir valdymas administratorei
    var avRow = el('div', { class: 'avatar-upload-row', style: 'margin-bottom:12px' });
    var avPrev = el('div', { class: 'avatar-preview' + (p.avatarUrl ? ' has-avatar' : '') });
    if (p.avatarUrl) {
      avPrev.appendChild(el('img', { src: p.avatarUrl, alt: p.name || 'Nuotrauka' }));
    } else {
      avPrev.textContent = prof.mark || (p.name || 'S').slice(0, 1).toUpperCase();
    }
    avRow.appendChild(avPrev);
    var avCtrl = el('div', { class: 'avatar-upload-controls' });
    var avFile = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: 'hidden' });
    var avActs = el('div', { class: 'avatar-upload-actions' });
    var avPick = el('button', { type: 'button', class: 'btn light sm' }, p.avatarUrl ? 'Pakeisti nuotrauką' : 'Įkelti nuotrauką / logotipą');
    var avDel = el('button', { type: 'button', class: 'btn danger sm' }, 'Pašalinti');
    if (!p.avatarUrl) avDel.hidden = true;
    var avMsg = el('div', { class: 'msg', style: 'margin-top:2px' });
    avPick.addEventListener('click', function () { avFile.click(); });
    avFile.addEventListener('change', function () {
      var file = avFile.files && avFile.files[0];
      avFile.value = '';
      if (!file) return;
      if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) { msg(avMsg, 'bad', 'Tik JPG, PNG arba WebP.'); return; }
      avPick.disabled = true;
      msg(avMsg, '', 'Įkeliama…');
      var reader = new FileReader();
      reader.onerror = function () { msg(avMsg, 'bad', 'Nepavyko nuskaityti failo.'); avPick.disabled = false; };
      reader.onload = function () {
        var rawUrl = String(reader.result || '');
        var img = new Image();
        function uploadDataUrl(dataUrl) {
          api('/api/admin/partners/' + encodeURIComponent(p.id) + '/avatar', { method: 'POST', body: { contentBase64: dataUrl } }).then(function (d) {
            if (d._status !== 201 && d._status !== 200) { msg(avMsg, 'bad', d.error || 'Klaida'); return; }
            msg(avMsg, 'ok', 'Nuotrauka išsaugota.');
            loadPartners(p.id);
          }).finally(function () { avPick.disabled = false; });
        }
        img.onerror = function () { uploadDataUrl(rawUrl); };
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            var sc = Math.min(1, 480 / Math.max(w || 1, h || 1));
            var c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(w * sc));
            c.height = Math.max(1, Math.round(h * sc));
            var ctx = c.getContext('2d');
            if (!ctx) { uploadDataUrl(rawUrl); return; }
            ctx.drawImage(img, 0, 0, c.width, c.height);
            var outUrl = c.toDataURL('image/webp', 0.88);
            uploadDataUrl(outUrl && outUrl.indexOf('data:image/webp') === 0 ? outUrl : c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88));
          } catch (e) { uploadDataUrl(rawUrl); }
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
    avDel.addEventListener('click', function () {
      avDel.disabled = true;
      api('/api/admin/partners/' + encodeURIComponent(p.id) + '/avatar', { method: 'DELETE' }).then(function (d) {
        if (d._status !== 200) { msg(avMsg, 'bad', d.error || 'Klaida'); avDel.disabled = false; return; }
        msg(avMsg, 'ok', 'Nuotrauka pašalinta.');
        loadPartners(p.id);
      });
    });
    avActs.appendChild(avPick);
    avActs.appendChild(avDel);
    avCtrl.appendChild(avFile);
    avCtrl.appendChild(avActs);
    avCtrl.appendChild(el('span', { class: 'field-hint', style: 'margin:0' }, p.avatarUrl ? 'Įkelta profilio nuotrauka / logotipas.' : 'Nuotrauka neįkelta (rodoma raidės monograma).'));
    avCtrl.appendChild(avMsg);
    avRow.appendChild(avCtrl);
    wrap.appendChild(avRow);

    // Profilio tekstų tiesioginis redagavimas (matoma iškart be išskleidimo)
    var profEditBox = el('div', { style: 'margin:10px 0 14px' });
    var profGrid = el('div', { class: 'fields cols-2' });
    var tagIn = addField(profGrid, 'Specializacijos žyma', 'editTag', prof.tag || '');
    tagIn.maxLength = 60;
    var formsIn = addField(profGrid, 'Aptarnaujamos veiklos formos', 'editLegalForms', forms.join(', '), 'Per kablelį, pvz. MB, UAB');
    var swIn = addField(profGrid, 'Apskaitos programos', 'editSoftware', sw.join(', '), 'Per kablelį, pvz. Rivilė GAMA, Centas');
    profEditBox.appendChild(profGrid);

    var descWrap = el('div', { class: 'field', style: 'margin-top:10px' });
    var descCount = el('small', { class: 'summary-meta' }, '(' + String(prof.desc || '').length + ' / 260)');
    var descLbl = el('label', null, 'Trumpas aprašymas kortelėje ');
    descLbl.appendChild(descCount);
    descWrap.appendChild(descLbl);
    var descTa = el('textarea', { name: 'editDesc', rows: '2', maxlength: '260' });
    descTa.value = prof.desc || '';
    descTa.addEventListener('input', function () { descCount.textContent = '(' + descTa.value.length + ' / 260)'; });
    descWrap.appendChild(descTa);
    profEditBox.appendChild(descWrap);

    var sumWrap = el('div', { class: 'field', style: 'margin-top:10px' });
    var sumCount = el('small', { class: 'summary-meta' }, '(' + String(prof.summary || '').length + ' / 1500)');
    var sumLbl = el('label', null, 'Išsamus aprašymas profilyje ');
    sumLbl.appendChild(sumCount);
    sumWrap.appendChild(sumLbl);
    var sumTa = el('textarea', { name: 'editSummary', rows: '6', maxlength: '1500' });
    sumTa.value = prof.summary || '';
    sumTa.addEventListener('input', function () { sumCount.textContent = '(' + sumTa.value.length + ' / 1500)'; });
    sumWrap.appendChild(sumTa);
    profEditBox.appendChild(sumWrap);

    var featWrap = el('div', { class: 'field', style: 'margin-top:10px' });
    featWrap.appendChild(el('label', null, 'Pagrindinės stiprybės (po vieną eilutėje)'));
    var featTa = el('textarea', { name: 'editFeatures', rows: '3' });
    featTa.value = feats.join('\n');
    featWrap.appendChild(featTa);
    profEditBox.appendChild(featWrap);

    function readProfileEdits() {
      return {
        tag: tagIn.value.trim(),
        legalForms: formsIn.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean),
        software: swIn.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean),
        desc: descTa.value.trim(),
        summary: sumTa.value.trim(),
        features: featTa.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean),
      };
    }

    var saveTxtRow = el('div', { class: 'actions-row', style: 'margin-top:10px' });
    var saveTxtBtn = el('button', { type: 'button', class: 'btn accent sm' }, 'Išsaugoti profilio tekstus');
    var saveTxtMsg = el('div', { class: 'msg', style: 'margin-top:6px' });
    saveTxtBtn.addEventListener('click', function () {
      saveTxtBtn.disabled = true;
      api('/api/admin/partners/' + encodeURIComponent(p.id), {
        method: 'POST',
        body: {
          name: p.name,
          companyCode: p.companyCode,
          notifyEmails: p.notifyEmails,
          profile: readProfileEdits(),
        },
      }).then(function (d) {
        if (d._status !== 200) {
          var fErr = d.fields ? ' ' + Object.values(d.fields).join('. ') : '';
          msg(saveTxtMsg, 'bad', (d.error || 'Klaida') + fErr);
          return;
        }
        loadOverview();
        loadPartners(p.id, { kind: 'ok', text: 'Profilio tekstai išsaugoti.' });
      }).finally(function () { saveTxtBtn.disabled = false; });
    });
    saveTxtRow.appendChild(saveTxtBtn);
    profEditBox.appendChild(saveTxtRow);
    profEditBox.appendChild(saveTxtMsg);
    wrap.appendChild(profEditBox);

    // 2. Glausta kainodara
    wrap.appendChild(el('h3', { style: 'margin:14px 0 6px' }, 'Kainodaros suvestinė'));
    var dlPr = el('dl', { class: 'kv-list' });
    row(dlPr, 'Modelis', pr.model === 'itemized' ? 'Nuo 1 vnt. (už kiekvieną dokumentą)' : 'Paketas (į bazę įeina dokumentai)');

    var activeForms = FORM_KEYS.filter(function (f) { return !forms.length || forms.indexOf(f[0]) !== -1; });
    var baseTxt = pr.baseMode === 'uniform'
      ? 'Vienoda: ' + fmtNum(pr.base)
      : activeForms.map(function (f) { return f[2] + ': ' + fmtNum(bf[f[1] + '_no_vat']); }).join(' · ');
    row(dlPr, 'Bazinė (be PVM)', baseTxt + ' (min. ' + fmtNum(pr.minimum) + ')');

    var vatTxt = pr.vatMode === 'percent'
      ? '+' + (pr.vatPercent || 0) + ' %'
      : pr.vatMode === 'by_form'
        ? activeForms.map(function (f) { return f[2] + ': ' + fmtNum(bf[f[1] + '_vat']); }).join(' · ')
        : '+' + fmtNum(pr.vatAddon) + '/mėn.';
    row(dlPr, 'PVM mokėtojui', vatTxt);

    if (pr.model !== 'itemized') {
      var incTxt = pr.includedMode === 'combined'
        ? (inc.totalOps || 0) + ' operacijų kartu'
        : (inc.purchases || 0) + ' pirk., ' + (inc.sales || 0) + ' pard., ' + (inc.bank || 0) + ' banko';
      incTxt += ', ' + (inc.employees || 0) + ' darb.';
      row(dlPr, 'Įskaičiuota į bazę', incTxt);
    }

    var opsParts = pr.includedMode === 'combined'
      ? ['Papild. op. ' + fmtNum(rt.extraOp)]
      : ['Pirk. ' + fmtNum(rt.purchaseInvoice), 'Pard. ' + fmtNum(rt.saleInvoice), 'Bankas XML ' + fmtNum(rt.bankImport) + ' / PDF ' + fmtNum(rt.bankPdf)];
    opsParts.push('Darb. ' + fmtNum(rt.employee));
    if (!forms.length || forms.indexOf('MB') !== -1) opsParts.push('MB narys ' + fmtNum(rt.paidMember));
    opsParts.push('Val. ' + fmtNum(rt.hourly));
    row(dlPr, 'Pagrindiniai įkainiai', opsParts.join(' · '));

    var servesIv = !forms.length || forms.indexOf('Individuali veikla') !== -1;
    var servesCo = !forms.length || ['MB', 'UAB', 'IĮ', 'VšĮ'].some(function (f) { return forms.indexOf(f) !== -1; });
    var annParts = [];
    if (ann.included) {
      annParts.push('Įskaičiuotos į mėnesio mokestį');
    } else {
      if (servesIv && ann.ivBase != null) annParts.push('IV ' + fmtNum(ann.ivBase));
      if (servesCo && ann.base != null) annParts.push('Įmonėms ' + fmtNum(ann.base));
      if (ann.zeroBase != null) annParts.push('Nulinė ' + fmtNum(ann.zeroBase));
    }
    row(dlPr, 'Metinės ataskaitos', annParts.length ? annParts.join(' · ') : 'Nenurodyta');

    row(dlPr, 'Papild. paslaugos (' + filledOpt.length + '/17)', filledOpt.length ? filledOpt.join(' · ') : 'Neužpildyta (0 iš 17)');

    var filledOo = [];
    ONE_OFF_RATES.forEach(function (pair) {
      var v = oo[pair[0]];
      if (v !== null && v !== undefined) filledOo.push(pair[1] + ': ' + (Number(v) === 0 ? '0 € (įsk.)' : fmtNum(v)));
    });
    row(dlPr, 'Vienkartiniai darbai', filledOo.length ? filledOo.join(' · ') : 'Nenurodyta');
    wrap.appendChild(dlPr);

    return { wrap: wrap, readProfileEdits: readProfileEdits };
  }

  function editPartner(p, flashMsg) {
    var box = $('partDetail'); box.textContent = '';
    box.appendChild(el('h2', null, p ? partnerLabel(p) : 'Naujas buhalteris / įmonė'));

    var out = el('div', { class: 'msg' });
    if (flashMsg && flashMsg.text) {
      var topFlash = el('div', { class: 'msg ' + (flashMsg.kind || 'ok'), style: 'margin:8px 0 12px' }, flashMsg.text);
      box.appendChild(topFlash);
    }

    var summaryRef = null;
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
          loadOverview();
          loadPartners(p.id, { kind: 'ok', text: labelOk });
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

      // Registracijos veikla ir profilio užpildymo eiga
      var comp = p.completion || { filled: 0, total: 15, percent: 0, missing: [], sections: {} };
      var sec = comp.sections || {};
      var actCard = el('div', { class: 'admin-activity-card' });
      var progHead = el('div', { class: 'admin-progress-head' });
      progHead.appendChild(el('strong', null, 'Profilio užpildymas ir registracijos veikla'));
      progHead.appendChild(el('span', null, comp.percent + ' % (' + comp.filled + ' / ' + comp.total + ')'));
      actCard.appendChild(progHead);

      var track = el('div', { class: 'admin-progress-track' });
      var bar = el('div', { class: 'admin-progress-bar', style: 'width:' + Math.max(0, Math.min(100, comp.percent)) + '%' });
      track.appendChild(bar);
      actCard.appendChild(track);

      var checks = el('div', { class: 'admin-check-grid' });
      function addCheckPill(label, done) {
        checks.appendChild(el('span', { class: 'admin-check-pill ' + (done ? 'is-done' : 'is-miss') }, (done ? '✓ ' : '• ') + label));
      }
      if (sec.details) addCheckPill('Rekvizitai ' + sec.details.filled + '/' + sec.details.total, sec.details.filled >= sec.details.total);
      if (sec.profile) addCheckPill('Aprašymas ' + sec.profile.filled + '/' + sec.profile.total, sec.profile.filled >= sec.profile.total);
      if (sec.pricing) addCheckPill('Kainodara ' + sec.pricing.filled + '/' + sec.pricing.total, sec.pricing.filled >= sec.pricing.total);
      if (sec.contract && sec.contract.required) {
        addCheckPill(sec.contract.ok ? 'Sutarties PDF įkeltas' : 'Trūksta sutarties PDF', !!sec.contract.ok);
      } else {
        addCheckPill('Standartinė sutartis', true);
      }
      addCheckPill(comp.hasAvatar ? 'Nuotrauka įkelta' : 'Be nuotraukos', !!comp.hasAvatar);
      actCard.appendChild(checks);

      if (comp.missing && comp.missing.length) {
        actCard.appendChild(el('p', { class: 'admin-missing-line' }, 'Dar neužpildyta: ' + comp.missing.join(', ') + '.'));
      }

      var actDl = el('dl', { class: 'kv-list' });
      row(actDl, 'Užsiregistravo', when(p.createdAt));
      row(actDl, 'Komisinio sąlygos', (p.legacyCommission ? 'Senas modelis: 1 mėn. kaina (50–200 €)' : 'Naujas modelis: 50 % skaičiuoklės sumos') + (p.commissionPromo && p.commissionPromo.active ? ' · akcija iki 2027-01-31 (maks. 50 €)' : ''));
      row(actDl, 'Paskutinis prisijungimas', p.lastLoginAt ? when(p.lastLoginAt) : 'Dar nesijungė');
      row(actDl, 'Paskutinis veiksmas', p.lastActivityAt ? (p.lastActivityLabel + ' (' + when(p.lastActivityAt) + ')') : '–');
      actCard.appendChild(actDl);

      if (p.recentActivity && p.recentActivity.length) {
        var actDetails = el('details', { class: 'calc-more', style: 'margin-top:8px' });
        var actSum = el('summary');
        actSum.appendChild(el('span', null, 'Veiklos istorija (' + p.recentActivity.length + ')'));
        actDetails.appendChild(actSum);
        var actList = el('div', { class: 'audit-log-list', style: 'margin-top:6px' });
        p.recentActivity.forEach(function (ev) {
          actList.appendChild(el('div', null, when(ev.at) + ' · ' + ev.label));
        });
        actDetails.appendChild(actList);
        actCard.appendChild(actDetails);
      }
      box.appendChild(actCard);

      summaryRef = buildPartnerSummary(p);
      box.appendChild(summaryRef.wrap);
    }

    var f = el('form'); box.appendChild(f);
    if (p) f.appendChild(el('h3', { style: 'margin:6px 0 10px' }, 'Rekvizitai ir nustatymai'));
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

    // Techninis kainodaros JSON (suskleistas, kad netrukdytų peržiūrai)
    var prDetails = el('details', { class: 'calc-more', style: 'margin-top:12px' });
    var prSum = el('summary');
    prSum.appendChild(el('span', null, 'Techninis kainodaros JSON (redagavimui)'));
    prDetails.appendChild(prSum);
    var prBody = el('div', { class: 'calc-more-body' });
    var prTa = el('textarea', { name: 'pricingJson', rows: '8' });
    prTa.value = JSON.stringify((p && p.pricing) || {}, null, 2);
    prBody.appendChild(prTa);
    prDetails.appendChild(prBody);
    f.appendChild(prDetails);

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
              loadPartners(p.id, { kind: 'ok', text: u.email + ' atrakinta.' });
            });
          });
          line.appendChild(ub);
        }
        ul.appendChild(line);
      });
    }

    if (p) {
      var dz = el('div', { class: 'admin-danger-zone' });
      var dzInfo = el('p', null, 'Pašalinus profilį ištrinama paskyra, prisijungimai ir įkelti failai.' + (p.totalRequests > 0 ? ' Susietų užklausų: ' + p.totalRequests + '.' : ''));
      var delBtn = el('button', { type: 'button', class: 'btn danger sm' }, 'Ištrinti profilį');
      function performDelete(force) {
        delBtn.disabled = true;
        var path = '/api/admin/partners/' + encodeURIComponent(p.id) + (force ? '?force=1' : '');
        api(path, { method: 'DELETE' }).then(function (d) {
          if (d._status === 409 && d.needsForce && !force) {
            delBtn.disabled = false;
            var warnTxt = 'Šis profilis („' + partnerLabel(p) + '“) turi susietų įrašų (užklausų: ' + (d.requestCount || 0) +
              (d.paidCount > 0 ? ', iš jų apmokėtų: ' + d.paidCount : '') + ').\n\n' +
              'Ar tikrai norite visam laikui ištrinti profilį? Susietos užklausos liks archyve be priskirto profilio.';
            if (window.confirm(warnTxt)) performDelete(true);
            return;
          }
          if (d._status !== 200) {
            msg(out, 'bad', d.error || 'Nepavyko ištrinti profilio.');
            delBtn.disabled = false;
            return;
          }
          var removedName = partnerLabel(p);
          currentPart = null;
          box.textContent = '';
          box.appendChild(el('div', { class: 'msg ok' }, 'Profilis „' + removedName + '“ pašalintas.'));
          loadOverview();
          loadPartners();
        });
      }
      delBtn.addEventListener('click', function () {
        if (!window.confirm('Ar tikrai norite visam laikui ištrinti profilį „' + partnerLabel(p) + '“? Šio veiksmo atšaukti nepavyks.')) return;
        performDelete(false);
      });
      dz.appendChild(dzInfo);
      dz.appendChild(delBtn);
      box.appendChild(dz);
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
        profile: summaryRef ? summaryRef.readProfileEdits() : undefined,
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
        loadOverview();
        loadPartners(p ? p.id : d.id, { kind: d.warning ? 'warn' : 'ok', text: d.warning || 'Pakeitimai išsaugoti.' });
      }).finally(function () { saveBtn.disabled = false; });
    });
  }
  $('newPartner').addEventListener('click', function () { currentPart = null; loadPartners(); editPartner(null); });

  // ---------- 3. Komisiniai (50 % skaičiuoklės sumos), mėnesinė suvestinė, atrakinimo būsenos ir 30 d. grąžinimai ----------
  var commRequestsCache = [];

  function commMonthForRequest(r) {
    var iso = (r.status === 'apmoketa' || r.status === 'pasirasyta')
      ? (r.paidAt || r.updatedAt || r.createdAt)
      : (r.status === 'grazinta' ? (r.paidAt || r.refundResolvedAt || r.updatedAt || r.createdAt) : r.createdAt);
    var s = String(iso || '');
    return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : '';
  }

  function renderCommRows() {
    var tb = $('commRows');
    if (!tb) return;
    tb.textContent = '';
    var chosenMonth = $('fCommMonth') ? $('fCommMonth').value : '';
    var rows = chosenMonth
      ? commRequestsCache.filter(function (r) { return commMonthForRequest(r) === chosenMonth; })
      : commRequestsCache;
    if (!rows.length) {
      var tr0 = el('tr'); tr0.appendChild(el('td', { colspan: '8' }, 'Įrašų pagal pasirinktą laikotarpį nėra.')); tb.appendChild(tr0);
      return;
    }
    rows.forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('td', null, r.number || r.id.slice(0, 8)));
      tr.appendChild(el('td', null, when(r.paidAt || r.createdAt)));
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
  }

  if ($('fCommMonth')) $('fCommMonth').addEventListener('change', renderCommRows);

  if ($('commCsvBtn')) {
    $('commCsvBtn').addEventListener('click', function () {
      if (!monthlyCommissions.length) {
        msg($('commMsg'), 'warn', 'Nėra mėnesinių įrašų eksportui.');
        return;
      }
      var lines = ['Menuo;Apmoketos sutartys (vnt.);Gautas komisinis (Eur);Grazinta 30 d. (Eur);Laukia apmokejimo (Eur)'];
      monthlyCommissions.forEach(function (m) {
        lines.push([
          m.month,
          m.paidCount || 0,
          Number(m.paidEur || 0).toFixed(2).replace('.', ','),
          Number(m.refundedEur || 0).toFixed(2).replace('.', ','),
          Number(m.waitingEur || 0).toFixed(2).replace('.', ','),
        ].join(';'));
      });
      var blob = new Blob(['\uFEFF' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'storno-komisiniai-menesine-suvestine.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    });
  }

  function loadCommissions() {
    loadOverview();
    api('/api/admin/requests').then(function (d) {
      if (d._status !== 200) return;
      commRequestsCache = d.requests || [];
      if ($('fCommMonth')) {
        var keep = $('fCommMonth').value;
        var months = [];
        commRequestsCache.forEach(function (r) {
          var m = commMonthForRequest(r);
          if (m && months.indexOf(m) === -1) months.push(m);
        });
        months.sort().reverse();
        $('fCommMonth').textContent = '';
        $('fCommMonth').appendChild(el('option', { value: '' }, 'Visi mėnesiai'));
        months.forEach(function (m) { $('fCommMonth').appendChild(el('option', { value: m }, m)); });
        $('fCommMonth').value = months.indexOf(keep) !== -1 ? keep : '';
      }
      renderCommRows();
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

  // ---------- 5. El. laiškų nuorodos paspaudimai ----------
  // ---------- Sąskaitos faktūros ----------
  function downloadInvoice(inv) {
    var tok = getToken();
    fetch('/api/admin/invoices/' + encodeURIComponent(inv.id), { headers: { Authorization: 'Bearer ' + tok } }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.blob();
    }).then(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = el('a', { href: url, download: inv.number + '.pdf' });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }).catch(function () { $('invMsg').textContent = 'Nepavyko atsisiųsti sąskaitos.'; });
  }
  function loadInvoices() {
    api('/api/admin/invoices').then(function (d) {
      if (d._status === 401) { setToken(''); return init(); }
      if (d._status !== 200) return;
      var tb = $('invRows'); tb.textContent = '';
      var rows = d.invoices || [];
      if (!rows.length) {
        var tr0 = el('tr'); tr0.appendChild(el('td', { colspan: '6' }, 'Sąskaitų kol kas nėra.')); tb.appendChild(tr0);
        return;
      }
      rows.forEach(function (i) {
        var tr = el('tr');
        tr.appendChild(el('td', null, i.number));
        tr.appendChild(el('td', null, when(i.issuedAt)));
        tr.appendChild(el('td', null, i.partnerName || '–'));
        tr.appendChild(el('td', null, Number(i.amountEur).toFixed(2).replace('.', ',') + ' €'));
        tr.appendChild(el('td', null, i.emailStatus === 'sent' ? 'Išsiųsta' : (i.emailStatus || '–')));
        var td = el('td');
        var b = el('button', { class: 'btn light sm', type: 'button' }, 'Atsisiųsti PDF');
        b.addEventListener('click', function () { downloadInvoice(i); });
        td.appendChild(b); tr.appendChild(td);
        tb.appendChild(tr);
      });
    });
  }

  function loadClicks() {
    api('/api/admin/clicks').then(function (d) {
      if (d._status === 401) { setToken(''); return init(); }
      if (d._status !== 200) return;
      var rows = d.clicks || [];
      if ($('clicksSummary')) {
        $('clicksSummary').textContent = 'Unikalių paspaudė: ' + (d.totalUnique || 0) + ' · Iš viso paspaudimų: ' + (d.totalClicks || 0) + ' · Susietų kodų: ' + (d.mappedCount || 0);
      }
      var tb = $('clickRows'); tb.textContent = '';
      if (!rows.length) {
        var tr0 = el('tr'); tr0.appendChild(el('td', { colspan: '4' }, 'Paspaudimų kol kas nėra.')); tb.appendChild(tr0);
        return;
      }
      rows.forEach(function (c) {
        var tr = el('tr');
        tr.appendChild(el('td', null, c.email || c.ref || '–'));
        tr.appendChild(el('td', null, String(c.clicks || 1)));
        tr.appendChild(el('td', null, when(c.firstClickedAt)));
        tr.appendChild(el('td', null, when(c.lastClickedAt)));
        tb.appendChild(tr);
      });
    });
  }
  if ($('refreshClicks')) $('refreshClicks').addEventListener('click', loadClicks);
  if ($('importClicksCsv') && $('clicksCsvInput')) {
    $('importClicksCsv').addEventListener('click', function () { $('clicksCsvInput').click(); });
    $('clicksCsvInput').addEventListener('change', function () {
      var file = $('clicksCsvInput').files && $('clicksCsvInput').files[0];
      if (!file) return;
      file.text().then(function (txt) {
        var lines = txt.split(/\r?\n/);
        var items = [];
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i].trim();
          if (!line) continue;
          var parts = line.split(',');
          if (parts.length < 2) continue;
          var code = parts[0].replace(/^"|"$/g, '').trim();
          var em = parts[1].replace(/^"|"$/g, '').trim();
          if (code === 'code' || !em.includes('@')) continue;
          items.push({ code: code, email: em });
        }
        if (!items.length) { msg($('clicksMsg'), 'bad', 'CSV faile nerasta kodų ir el. paštų.'); return; }
        msg($('clicksMsg'), 'ok', 'Keliama ' + items.length + ' kodų…');
        var saved = 0;
        var chunks = [];
        for (var j = 0; j < items.length; j += 400) chunks.push(items.slice(j, j + 400));
        chunks.reduce(function (p, chunk) {
          return p.then(function () {
            return api('/api/admin/clicks', { method: 'POST', body: { items: chunk } }).then(function (r) {
              if (r._status !== 200) throw new Error(r.error || 'Klaida');
              saved += r.saved || 0;
            });
          });
        }, Promise.resolve()).then(function () {
          msg($('clicksMsg'), 'ok', 'Sėkmingai susieta kodų: ' + saved + '.');
          $('clicksCsvInput').value = '';
          loadClicks();
        }).catch(function (err) {
          msg($('clicksMsg'), 'bad', err.message || 'Įkėlimo klaida');
        });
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
