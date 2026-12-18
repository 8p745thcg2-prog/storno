// Storno buhalterio paskyra – Bearer autentifikacija (be slapukų), 6 skaitmenų Resend kodas,
// užklausos (50–200 € komisinis, 30 d. grąžinimas), profilis, skaičiuoklės kainodara ir sutarties pasirinkimas.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var TOKEN_KEY = 'storno_partner_token';
  var currentEmail = '';
  var currentReq = null;
  var profileData = null;

  function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function setToken(t) { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  function tsToken(form) { var i = form && form.querySelector('[name="cf-turnstile-response"]'); return i ? i.value : ''; }
  function tsReset(form) { var w = form && form.querySelector('.cf-turnstile'); if (window.turnstile && w) try { window.turnstile.reset(w); } catch (e) {} }
  function msg(el, kind, text) { if (!el) return; el.className = 'msg ' + kind; el.textContent = text; }
  function eur(n) { return n == null ? '–' : Number(n).toFixed(2).replace('.', ',') + ' €'; }
  function calcCommission(fee) {
    var n = Number(fee);
    // Buhalteriams, užsiregistravusiems iki 2026-12-17, taikoma ankstesnė taisyklė (1 mėn. kaina, 50–200 €).
    if (profileData && profileData.legacyCommission) {
      if (!isFinite(n) || n <= 0) return 50;
      return Math.round(Math.min(200, Math.max(50, n)) * 100) / 100;
    }
    if (!isFinite(n) || n <= 0) return 0;
    return Math.round(n * 0.5 * 100) / 100;
  }
  function when(iso) { return iso ? new Date(iso).toLocaleString('lt-LT', { dateStyle: 'short', timeStyle: 'short' }) : '–'; }
  function badgeClass(s) { return s === 'laukia_apmokejimo' ? 'wait' : (s === 'apmoketa' || s === 'pasirasyta') ? 'open' : s === 'grazinta' ? 'red' : 'off'; }
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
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

  var grid = $('grid');
  function showDetailPanel() { if (grid) grid.classList.add('show-detail'); }
  function showListPanel() { if (grid) grid.classList.remove('show-detail'); }
  if ($('backToList')) $('backToList').addEventListener('click', showListPanel);

  function showLogin() {
    $('loginView').hidden = false;
    $('appView').hidden = true;
    $('who').hidden = true;
  }

  function showApp(me) {
    $('loginView').hidden = true;
    $('appView').hidden = false;
    $('who').hidden = false;
    $('whoName').textContent = (me.partnerName ? me.partnerName + ' · ' : '') + me.email;
    switchTab('requests');
    loadProfile();
    openFromLink();
  }

  var justRegistered = false;

  function openFromLink() {
    var q = new URLSearchParams(location.search);
    var u = q.get('u'), pay = q.get('pay'), tab = q.get('tab');
    if (u && /^[A-Za-z0-9_-]{8,64}$/.test(u)) {
      currentReq = u;
      loadList();
      loadDetail(u, pay);
      showDetailPanel();
      history.replaceState(null, '', '/partneris.html');
    } else if (justRegistered || (tab && TABS.indexOf(tab) !== -1)) {
      switchTab(justRegistered ? 'profile' : tab);
      justRegistered = false;
      if (tab) history.replaceState(null, '', '/partneris.html');
    }
  }

  // ---------- Prisijungimas ir Registracija (6 skaitmenų kodas per Resend) ----------
  function setAuthMode(mode) {
    $('authTabLogin').classList.toggle('active', mode === 'login');
    $('authTabReg').classList.toggle('active', mode === 'reg');
    $('emailForm').hidden = mode !== 'login';
    $('regForm').hidden = mode !== 'reg';
    $('codeForm').hidden = true;
    $('loginMsg').className = 'msg';
  }
  if ($('authTabLogin')) $('authTabLogin').addEventListener('click', function () { setAuthMode('login'); });
  if ($('authTabReg')) $('authTabReg').addEventListener('click', function () { setAuthMode('reg'); });

  // ---------- Laukų tikrinimas su klaidų rodymu ----------
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function clearErrors(form) {
    form.querySelectorAll('.has-error').forEach(function (n) { n.classList.remove('has-error'); });
    form.querySelectorAll('.field-error').forEach(function (n) { n.remove(); });
  }
  function fieldError(input, text) {
    var wrap = input.closest('.field') || input.closest('.form-rate-cell') || input.closest('.rate-row') || input.closest('.checkbox-row') || input.parentElement;
    wrap.classList.add('has-error');
    var s = document.createElement('span');
    s.className = 'field-error';
    s.textContent = text;
    if (wrap.classList.contains('checkbox-row')) wrap.insertAdjacentElement('afterend', s); else wrap.appendChild(s);
  }
  document.addEventListener('input', function (e) {
    var w = e.target && e.target.closest && e.target.closest('.has-error');
    if (w) { w.classList.remove('has-error'); var er = w.querySelector('.field-error'); if (er) er.remove(); }
  });
  function isPricingMissingKey(k) { return k === 'legalForms' || String(k).indexOf('price:') === 0; }
  function hasPricingMissing(keys) { return (keys || []).some(isPricingMissingKey); }
  // Jei trūksta kainodaros, aiškiai pasakome ir nuvedame į kainodaros skiltį.
  function pricingMissingNotice(keys, el) {
    if (!hasPricingMissing(keys) || !el) return;
    var onlyPricing = keys.every(isPricingMissingKey);
    var tab = $('tab-pricing');
    if (onlyPricing && tab) {
      tab.click();
      msg(el, 'bad', 'Profilio rekvizitai užpildyti, bet nesuvesta kainodara. Pažymėkite aptarnaujamas veiklos formas, užpildykite kainų laukus ir vėl spauskite „Pateikti“.');
      return;
    }
    msg(el, 'bad', el.textContent + ' Taip pat nesuvesta kainodara – ją reikia užpildyti skiltyje „Kainodara skaičiuoklėje“.');
    if (tab) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn light sm'; b.style.marginLeft = '8px'; b.textContent = 'Eiti į kainodarą';
      b.addEventListener('click', function () { tab.click(); });
      el.appendChild(b);
    }
  }
  function showMissingFields(keys) {
    var pf = $('profileForm'), pr = $('pricingForm');
    if (pf) clearErrors(pf);
    if (pr) clearErrors(pr);
    var first = null;
    (keys || []).forEach(function (k) {
      if (k === 'legalForms' && $('pricingLegalFormsChecks')) {
        var lfCb = $('pricingLegalFormsChecks').querySelector('input[type="checkbox"]');
        if (lfCb) { fieldError(lfCb, 'Pažymėkite bent vieną aptarnaujamą veiklos formą.'); if (!first) first = lfCb; }
        return;
      }
      if (k.indexOf('price:') === 0) {
        var pin = pr && pr.elements[k.slice(6)];
        if (pin) { fieldError(pin, 'Nurodykite kainą.'); if (!first) first = pin; }
        return;
      }
      if (k === 'contract_file') {
        var ff = $('pdfFileInput');
        if (ff) { fieldError(ff, 'Įkelkite savo sutarties PDF failą.'); if (!first) first = ff; }
        return;
      }
      var el = pf && pf.elements[k];
      if (el) { fieldError(el, 'Šis laukas privalomas.'); if (!first) first = el; }
    });
    if (first && first.scrollIntoView) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  // rules: [[fieldName, message, optionalCustomTest]]
  function validateForm(form, rules) {
    clearErrors(form);
    var first = null;
    rules.forEach(function (r) {
      var input = form.elements[r[0]];
      if (!input) return;
      var bad = input.type === 'checkbox' ? !input.checked : !String(input.value || '').trim();
      var msgText = r[1];
      if (!bad && input.type === 'email' && !EMAIL_RE.test(input.value.trim())) { bad = true; msgText = 'Neteisingas el. pašto formatas.'; }
      if (!bad && r[2] && !r[2](input.value.trim())) { bad = true; msgText = r[3] || msgText; }
      if (bad) { fieldError(input, msgText); if (!first) first = input; }
    });
    if (first) { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); first.focus(); }
    return !first;
  }
  ['emailForm', 'regForm', 'profileForm'].forEach(function (id) {
    var f = $(id);
    if (!f) return;
    function clearOne(e) {
      var wrap = e.target && (e.target.closest('.field') || e.target.closest('.checkbox-row'));
      if (!wrap) return;
      wrap.classList.remove('has-error');
      var n = wrap.classList.contains('checkbox-row') ? wrap.nextElementSibling : wrap.querySelector('.field-error');
      if (n && n.classList.contains('field-error')) n.remove();
    }
    f.addEventListener('input', clearOne);
    f.addEventListener('change', clearOne);
  });
  $('emailForm').addEventListener('submit', function (e) {
    if (!validateForm($('emailForm'), [['email', 'Įrašykite el. pašto adresą.']])) { e.preventDefault(); e.stopImmediatePropagation(); msg($('loginMsg'), 'bad', 'Patikrinkite pažymėtus laukus.'); }
  });
  $('regForm').addEventListener('submit', function (e) {
    if (!validateForm($('regForm'), [
      ['email', 'Įrašykite el. pašto adresą.'],
      ['termsAccepted', 'Pažymėkite sutikimą su taisyklėmis ir privatumo politika.'],
    ])) { e.preventDefault(); e.stopImmediatePropagation(); msg($('loginMsg'), 'bad', 'Patikrinkite pažymėtus laukus.'); }
  });
  var PROFILE_BASE_RULES = [['name', 'Įrašykite pavadinimą arba vardą ir pavardę.']];
  var PROFILE_SUBMIT_RULES = PROFILE_BASE_RULES.concat([
    ['companyCode', 'Įrašykite įmonės kodą arba IV pažymos Nr.'],
    ['address', 'Įrašykite buveinės / veiklos adresą (reikalinga sutarčiai).'],
    ['representative', 'Įrašykite atstovo vardą ir pavardę.'],
    ['phone', 'Įrašykite telefono numerį.'],
    ['position', 'Įrašykite pareigas.'],
    ['basis', 'Įrašykite veikimo pagrindą.'],
    ['tag', 'Įrašykite specializacijos žymą.'],
    ['software', 'Nurodykite naudojamas apskaitos programas.'],
    ['desc', 'Parašykite trumpą aprašymą kortelei.'],
    ['summary', 'Parašykite išsamų aprašymą profilyje.'],
    ['features', 'Nurodykite pagrindines stiprybes.'],
  ]);
  if ($('profileForm')) {
    $('profileForm').addEventListener('submit', function (e) {
      if (!validateForm($('profileForm'), PROFILE_BASE_RULES)) { e.preventDefault(); e.stopImmediatePropagation(); msg($('profileMsg'), 'bad', 'Patikrinkite pažymėtus laukus.'); }
    });
  }
  if ($('saveAndSubmitBtn')) {
    $('saveAndSubmitBtn').addEventListener('click', function (e) {
      if (!validateForm($('profileForm'), PROFILE_SUBMIT_RULES)) { e.stopImmediatePropagation(); msg($('profileMsg'), 'bad', 'Prieš pateikdami patvirtinimui užpildykite pažymėtus laukus.'); }
    });
  }

  $('emailForm').addEventListener('submit', function (e) {
    e.preventDefault();
    currentEmail = $('emailForm').elements.email.value.trim();
    justRegistered = false;
    $('sendBtn').disabled = true;
    api('/api/partner/login', { method: 'POST', body: { email: currentEmail, turnstile: tsToken($('emailForm')) } }).then(function (d) {
      tsReset($('emailForm'));
      if (d._status !== 200) { msg($('loginMsg'), 'bad', d.error || 'Klaida'); return; }
      msg($('loginMsg'), 'ok', d.message + (d.devCode ? ' (Testinis kodas: ' + d.devCode + ')' : ''));
      $('codeForm').hidden = false;
      $('codeForm').elements.code.focus();
    }).finally(function () { $('sendBtn').disabled = false; });
  });

  $('regForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = $('regForm');
    currentEmail = f.elements.email.value.trim();
    $('regBtn').disabled = true;
    api('/api/partner/register', {
      method: 'POST',
      body: {
        email: currentEmail,
        termsAccepted: !!(f.elements.termsAccepted && f.elements.termsAccepted.checked),
        turnstile: tsToken(f),
      },
    }).then(function (d) {
      tsReset(f);
      if (d._status !== 200 && d._status !== 201) { msg($('loginMsg'), 'bad', d.error || 'Registracijos klaida'); return; }
      justRegistered = !!d.created;
      msg($('loginMsg'), 'ok', d.message + (d.devCode ? ' (Testinis kodas: ' + d.devCode + ')' : ''));
      $('codeForm').hidden = false;
      $('codeForm').elements.code.focus();
    }).finally(function () { $('regBtn').disabled = false; });
  });

  $('codeForm').addEventListener('submit', function (e) {
    e.preventDefault();
    $('verifyBtn').disabled = true;
    api('/api/partner/verify', { method: 'POST', body: { email: currentEmail, code: $('codeForm').elements.code.value.trim() } }).then(function (d) {
      if (d._status !== 200 || !d.token) { msg($('loginMsg'), 'bad', d.error || 'Neteisingas kodas'); return; }
      setToken(d.token);
      init();
    }).finally(function () { $('verifyBtn').disabled = false; });
  });

  $('logout').addEventListener('click', function () {
    api('/api/partner/logout', { method: 'POST' }).finally(function () {
      setToken('');
      showLogin();
    });
  });

  // Demo seed (tik testinėje aplinkoje)
  function seed(email, out) {
    return api('/api/demo/seed', { method: 'POST', body: { email: email } }).then(function (d) {
      if (out) msg(out, d._status === 201 ? 'ok' : 'bad', d._status === 201 ? 'Sukurta demo užklausa el. paštui ' + d.email + '. Dabar gaukite kodą ir prisijunkite.' : (d.error || 'Nepavyko'));
      return d;
    });
  }
  if ($('seedBtn')) $('seedBtn').addEventListener('click', function () {
    var em = $('emailForm').elements.email.value.trim();
    if (!em) { msg($('seedMsg'), 'warn', 'Pirmiausia įrašykite el. paštą.'); return; }
    seed(em, $('seedMsg'));
  });
  if ($('seedBtn2')) $('seedBtn2').addEventListener('click', function () {
    seed($('whoName').textContent.split(' · ')[1]).then(loadList);
  });

  // ---------- Paskyros skirtukai ----------
  var TABS = ['requests', 'profile', 'pricing', 'contract'];
  function switchTab(name) {
    TABS.forEach(function (t) {
      var btn = $('tab-' + t);
      var pane = $('pane-' + t);
      if (btn) btn.classList.toggle('active', t === name);
      if (pane) pane.hidden = t !== name;
    });
    if (name === 'requests') loadList();
    if (name === 'profile' || name === 'pricing' || name === 'contract') {
      if (!profileData) loadProfile();
    }
  }
  TABS.forEach(function (t) {
    var btn = $('tab-' + t);
    if (btn) btn.addEventListener('click', function () { switchTab(t); });
  });

  // ---------- 1. Užklausos, komisiniai (50 % skaičiuoklės sumos) ir 30 d. grąžinimas ----------
  function loadList() {
    api('/api/partner/requests').then(function (d) {
      if (d._status === 401) { setToken(''); return showLogin(); }
      var list = $('list'); list.textContent = '';
      if (!d.requests || !d.requests.length) {
        list.appendChild(el('div', { class: 'card' }, 'Klientų užklausų kol kas nėra. Užpildykite profilį, suveskite kainas ir pateikite profilį administratoriaus patvirtinimui – patvirtinus jūsų pasiūlymai bus matomi klientams Storno skaičiuoklėje.'));
        return;
      }
      d.requests.forEach(function (r) {
        var b = el('button', { class: 'list-item' + (currentReq === r.id ? ' active' : ''), type: 'button' });
        b.appendChild(el('b', null, (r.summary.legalForm || 'Klientas') + ' · ' + (r.summary.situation || 'Užklausa')));
        b.appendChild(el('small', null, when(r.createdAt) + ' · Kaina ' + eur(r.priceEur) + '/mėn. · Komisinis ' + eur(r.commissionEur)));
        b.appendChild(el('br'));
        b.appendChild(el('span', { class: 'badge ' + badgeClass(r.status) }, r.statusLabel));
        b.addEventListener('click', function () {
          if (currentReq === r.id && grid && grid.classList.contains('show-detail')) { showListPanel(); return; }
          currentReq = r.id;
          loadList();
          loadDetail(r.id);
          showDetailPanel();
        });
        list.appendChild(b);
      });
    });
  }

  function row(dl, k, v) { dl.appendChild(el('dt', null, k)); dl.appendChild(el('dd', null, v || '–')); }

  function loadDetail(id, pendingPay) {
    api('/api/partner/requests/' + encodeURIComponent(id)).then(function (r) {
      var box = $('detail'); box.textContent = '';
      if (r._status !== 200) { box.appendChild(el('p', null, r.error || 'Klaida')); return; }
      box.appendChild(el('h2', null, r.summary.number || 'Užklausa'));
      box.appendChild(el('span', { class: 'badge ' + badgeClass(r.status) }, r.statusLabel));
      var dl = el('dl', { class: 'kv-list' }); box.appendChild(dl);
      row(dl, 'Veiklos forma', r.summary.legalForm);
      row(dl, 'Darbuotojai', String(r.summary.employees ?? '–'));
      row(dl, 'Sąskaitos per mėn.', String(r.summary.invoices ?? '–'));
      row(dl, 'Situacija', r.summary.situation);
      row(dl, 'Kliento mėnesio kaina', eur(r.priceEur) + ' be PVM');
      var commNote = r.summary && r.summary.commissionPromo
        ? ' (pasiūlymas iki sausio 31 d.' + (r.summary.commissionPromo.standardEur > r.commissionEur ? ', vietoje ' + eur(r.summary.commissionPromo.standardEur) : '') + ')'
        : ' (50 % skaičiuoklės mėn. kainos)';
      row(dl, 'Storno vienkartinis komisinis', eur(r.commissionEur) + commNote);
      row(dl, 'Sutarties tipas', r.contractMode === 'custom_pdf' ? 'Savo PDF + Storno užsakymo priedas' : 'Storno standartinė sutartis');
      if (r.status === 'laukia_apmokejimo') row(dl, 'Atsakyti iki', when(r.deadlineAt));
      if (r.refundDeadlineAt) row(dl, '30 d. grąžinimo garantija iki', when(r.refundDeadlineAt));
      if (r.refundStatus && r.refundStatus !== 'none') row(dl, 'Grąžinimo būsena', r.refundStatusLabel + (r.refundReason ? ' (' + r.refundReason + ')' : ''));

      var out = el('div', { class: 'msg' });
      if (r.unlocked && r.client) {
        if (pendingPay === 'ok') msg(out, 'ok', 'Mokėjimas gautas – kliento duomenys ir sutartis atrakinti.');
        box.appendChild(el('h3', { style: 'margin-top:16px' }, 'Kliento rekvizitai'));
        var c = el('dl', { class: 'kv-list' }); box.appendChild(c);
        row(c, 'Įmonė / asmuo', r.client.name);
        row(c, 'Kodas / IV pažyma', r.client.code);
        row(c, 'PVM kodas', r.client.vat);
        row(c, 'Adresas', r.client.address);
        row(c, 'Atstovas', r.client.representative + (r.client.position ? ', ' + r.client.position : ''));
        row(c, 'El. paštas', r.client.email);
        row(c, 'Telefonas', r.client.phone);

        var acts = el('div', { class: 'actions-row' }); box.appendChild(acts);
        if (r.hasContract) {
          var dlBtn = el('button', { type: 'button', class: 'btn' }, 'Atsisiųsti pasirašytą sutartį (PDF)');
          dlBtn.addEventListener('click', function () {
            dlBtn.disabled = true;
            api('/api/partner/requests/' + encodeURIComponent(id) + '/download-link', { method: 'POST' }).then(function (d) {
              if (d._status !== 200 || !d.url) { msg(out, 'bad', d.error || 'Klaida'); return; }
              return fetch(d.url, { headers: { Authorization: 'Bearer ' + getToken() } }).then(function (resp) {
                if (!resp.ok) { msg(out, 'bad', 'Nepavyko atsisiųsti sutarties'); return; }
                return resp.blob().then(function (blob) {
                  var url = URL.createObjectURL(blob);
                  var a = document.createElement('a');
                  a.href = url; a.download = 'storno-sutartis.pdf';
                  document.body.appendChild(a); a.click(); a.remove();
                  setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
                });
              });
            }).finally(function () { dlBtn.disabled = false; });
          });
          acts.appendChild(dlBtn);
        }

        if (r.canRequestRefund) {
          var refWrap = el('div', { class: 'notice-box', style: 'margin-top:16px' });
          refWrap.appendChild(el('strong', null, '30 dienų komisinio grąžinimo garantija'));
          refWrap.appendChild(el('p', { style: 'margin:6px 0 10px' }, 'Jei klientas pasitraukė per 30 dienų, galite pateikti prašymą grąžinti komisinį (' + eur(r.commissionEur) + ').'));
          var rf = el('form');
          var ri = el('input', { name: 'reason', placeholder: 'Trumpai nurodykite priežastį (pvz., klientas nutraukė bendradarbiavimą)', required: 'required' });
          rf.appendChild(ri);
          var rb = el('button', { type: 'submit', class: 'btn light sm', style: 'margin-top:8px' }, 'Pateikti 30 d. grąžinimo prašymą');
          rf.appendChild(rb);
          rf.addEventListener('submit', function (ev) {
            ev.preventDefault();
            rb.disabled = true;
            api('/api/partner/requests/' + encodeURIComponent(id) + '/refund-request', { method: 'POST', body: { reason: ri.value.trim() } }).then(function (d) {
              if (d._status !== 200) { msg(out, 'bad', d.error || 'Klaida'); rb.disabled = false; return; }
              msg(out, 'ok', '30 dienų grąžinimo prašymas išsiųstas Storno administratorei.');
              loadList();
              loadDetail(id);
            });
          });
          refWrap.appendChild(rf);
          box.appendChild(refWrap);
        }
      } else if (r.status === 'laukia_apmokejimo') {
        if (pendingPay === 'ok') {
          msg(out, 'warn', 'Mokėjimą gavome – sutartis atsirakins per kelias sekundes.');
          setTimeout(function () { if (currentReq === id) loadDetail(id); }, 2500);
        } else if (pendingPay === 'fail') {
          msg(out, 'bad', 'Mokėjimas nepavyko arba atšauktas. Galite bandyti iš naujo.');
        }
        box.appendChild(el('div', { class: 'notice-box' }, 'Kliento rekvizitai, kontaktai ir pasirašyta sutartis atrakinami iš karto apmokėjus vienkartinį Storno komisinį (' + eur(r.commissionEur) + '). Taikoma 30 dienų grąžinimo garantija.'));
        var pActs = el('div', { class: 'actions-row' }); box.appendChild(pActs);
        var payBtn = el('button', { type: 'button', class: 'btn' }, 'Apmokėti komisinį (' + eur(r.commissionEur) + ')');
        payBtn.addEventListener('click', function () {
          payBtn.disabled = true;
          api('/api/partner/requests/' + encodeURIComponent(id) + '/pay', { method: 'POST' }).then(function (d) {
            if (d._status !== 200 || !d.paymentUrl) { msg(out, 'bad', d.error || 'Nepavyko sukurti mokėjimo'); payBtn.disabled = false; return; }
            location.href = d.paymentUrl;
          });
        });
        var decBtn = el('button', { type: 'button', class: 'btn danger' }, 'Atsisakyti kliento');
        decBtn.addEventListener('click', function () {
          decBtn.disabled = true;
          api('/api/partner/requests/' + encodeURIComponent(id) + '/decline', { method: 'POST' }).then(function () { loadList(); loadDetail(id); });
        });
        pActs.appendChild(payBtn);
        pActs.appendChild(decBtn);
      }
      box.appendChild(out);
    });
  }

  // ---------- 2. Profilis, 3. Kainodara skaičiuoklėje, 4. Sutarties nustatymai ----------
  function profileBadgeClass(status) {
    if (status === 'published') return 'open';
    if (status === 'pending_review') return 'wait';
    if (status === 'rejected') return 'red';
    return 'off';
  }

  function renderProfileStatusBanner(p) {
    var banner = $('profileStatusBanner');
    var badgeEl = $('profileStatusBadge');
    var textEl = $('profileStatusText');
    var submitBtn = $('submitReviewBtn');
    var saveSubBtn = $('saveAndSubmitBtn');
    var contractSubBtn = $('submitFromContractBtn');
    if (!banner || !badgeEl || !textEl) return;
    var st = p.profileStatus || (p.active ? 'published' : 'draft');
    banner.hidden = false;
    badgeEl.className = 'badge ' + profileBadgeClass(st);
    badgeEl.textContent = p.profileStatusLabel || st;
    if (st === 'published') {
      textEl.textContent = 'Jūsų profilis patvirtintas administratoriaus ir viešai rodomas Storno sąraše bei skaičiuoklėje.';
      if (submitBtn) submitBtn.hidden = true;
      if (saveSubBtn) saveSubBtn.hidden = true;
      if (contractSubBtn) contractSubBtn.hidden = true;
    } else if (st === 'pending_review') {
      textEl.textContent = 'Profilis pateiktas administratoriaus patvirtinimui (pending_review). Kol vyksta peržiūra, profilis viešame sąraše ir skaičiuoklėje nerodomas.';
      if (submitBtn) submitBtn.hidden = true;
      if (saveSubBtn) saveSubBtn.hidden = true;
      if (contractSubBtn) contractSubBtn.hidden = true;
    } else if (st === 'rejected') {
      textEl.textContent = 'Profilis grąžintas pataisymams ir šiuo metu nerodomas viešai.' + (p.reviewNote ? ' Pastaba: ' + p.reviewNote : '');
      if (submitBtn) submitBtn.hidden = false;
      if (saveSubBtn) saveSubBtn.hidden = false;
      if (contractSubBtn) contractSubBtn.hidden = false;
    } else {
      textEl.textContent = 'Profilis yra juodraščio būsenoje (nerodomas viešai). Užpildykite rekvizitus, suveskite kainas skaičiuoklėje ir pateikite patvirtinimui.';
      if (submitBtn) submitBtn.hidden = false;
      if (saveSubBtn) saveSubBtn.hidden = false;
      if (contractSubBtn) contractSubBtn.hidden = false;
    }
  }

  function loadProfile() {
    api('/api/partner/profile').then(function (p) {
      if (p._status === 401) { setToken(''); return showLogin(); }
      if (p._status !== 200) return;
      profileData = p;
      var promoBanner = $('partnerPromoBanner');
      if (promoBanner) promoBanner.hidden = !(p.commissionPromo && p.commissionPromo.active);
      renderProfileStatusBanner(p);
      populateProfileForm(p);
      populatePricingForm(p);
      populateContractForm(p);
    });
  }

  function submitProfileForReview(feedbackEl, triggerBtn) {
    if ($('profileForm')) {
      if (!validateForm($('profileForm'), PROFILE_SUBMIT_RULES)) {
        var warnText = 'Prieš pateikdami patvirtinimui užpildykite pažymėtus profilio laukus.';
        switchTab('profile');
        msg($('profileMsg'), 'bad', warnText);
        msg($('reviewActionMsg'), 'bad', warnText);
        if (feedbackEl && feedbackEl !== $('profileMsg') && feedbackEl !== $('reviewActionMsg')) msg(feedbackEl, 'bad', warnText);
        var firstErr = $('profileForm').querySelector('.has-error input, .has-error textarea, .has-error select');
        if (firstErr) {
          firstErr.scrollIntoView({ behavior: 'smooth', block: 'center' });
          try { firstErr.focus(); } catch (e) {}
        }
        return;
      }
      saveProfileData(true, null, feedbackEl, triggerBtn);
      return;
    }
    var btn = triggerBtn || $('submitReviewBtn');
    if (btn) btn.disabled = true;
    api('/api/partner/profile', { method: 'POST', body: { submitForReview: true } }).then(function (d) {
      if (d._status !== 200) {
        showMissingFields(d.missingFields);
        msg($('reviewActionMsg'), 'bad', d.error || 'Nepavyko pateikti patvirtinimui');
        if (feedbackEl && feedbackEl !== $('reviewActionMsg')) msg(feedbackEl, 'bad', d.error || 'Nepavyko pateikti patvirtinimui');
        pricingMissingNotice(d.missingFields, $('reviewActionMsg'));
        return;
      }
      msg($('reviewActionMsg'), 'ok', 'Profilis pateiktas Storno administratoriaus patvirtinimui (pending_review).');
      if (feedbackEl && feedbackEl !== $('reviewActionMsg')) msg(feedbackEl, 'ok', 'Profilis pateiktas Storno administratoriaus patvirtinimui (pending_review).');
      loadProfile();
    }).finally(function () { if (btn) btn.disabled = false; });
  }

  if ($('submitReviewBtn')) {
    $('submitReviewBtn').addEventListener('click', function () {
      submitProfileForReview($('reviewActionMsg'), $('submitReviewBtn'));
    });
  }

  function populateProfileForm(p) {
    var f = $('profileForm');
    if (!f) return;
    var prof = p.profile || {};
    f.elements.name.value = p.name || '';
    f.elements.legalForm.value = p.legalForm || 'Individuali veikla';
    f.elements.companyCode.value = p.companyCode || '';
    f.elements.vatCode.value = p.vatCode || '';
    f.elements.address.value = p.address || '';
    f.elements.representative.value = p.representative || '';
    f.elements.position.value = p.position || '';
    f.elements.basis.value = p.basis || '';
    f.elements.phone.value = p.phone || '';
    f.elements.notifyEmails.value = (p.notifyEmails || []).join(', ');
    f.elements.tag.value = prof.tag || '';
    f.elements.desc.value = prof.desc || '';
    f.elements.summary.value = prof.summary || '';
    updateCharCounts();
    f.elements.features.value = (prof.features || []).join('\n');
    setSoftwareChecks(prof.software || []);
    setLegalFormsChecks(prof.legalForms || []);
    renderAvatarPreview(p.avatarUrl, prof.mark || (p.name || 'S').replace(/[^A-Za-zĄČĘĖĮŠŲŪŽąčęėįšųūž]/g, '').slice(0, 1).toUpperCase() || 'S');
  }

  function renderAvatarPreview(url, mark) {
    var box = $('avatarPreview');
    var rm = $('avatarRemoveBtn');
    var pick = $('avatarPickBtn');
    if (box) {
      box.textContent = '';
      if (url) {
        box.classList.add('has-avatar');
        var img = document.createElement('img');
        img.src = url;
        img.alt = 'Profilio nuotrauka';
        box.appendChild(img);
      } else {
        box.classList.remove('has-avatar');
        box.textContent = mark || 'S';
      }
    }
    if (rm) rm.hidden = !url;
    if (pick) pick.textContent = url ? 'Pakeisti nuotrauką / logotipą' : 'Įkelti nuotrauką / logotipą';
  }

  function resizeImageToDataUrl(file, maxSide) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Nepavyko nuskaityti failo.')); };
      reader.onload = function () {
        var rawUrl = String(reader.result || '');
        var img = new Image();
        img.onerror = function () { resolve(rawUrl); };
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width;
            var h = img.naturalHeight || img.height;
            if (!w || !h) { resolve(rawUrl); return; }
            var scale = Math.min(1, maxSide / Math.max(w, h));
            var tw = Math.max(1, Math.round(w * scale));
            var th = Math.max(1, Math.round(h * scale));
            var canvas = document.createElement('canvas');
            canvas.width = tw;
            canvas.height = th;
            var ctx = canvas.getContext('2d');
            if (!ctx) { resolve(rawUrl); return; }
            ctx.drawImage(img, 0, 0, tw, th);
            var out = canvas.toDataURL('image/webp', 0.88);
            if (out && out.indexOf('data:image/webp') === 0) { resolve(out); return; }
            var fallbackType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
            resolve(canvas.toDataURL(fallbackType, 0.88));
          } catch (e) {
            resolve(rawUrl);
          }
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  if ($('avatarPickBtn') && $('avatarFile')) {
    $('avatarPickBtn').addEventListener('click', function () { $('avatarFile').click(); });
    $('avatarFile').addEventListener('change', function () {
      var file = $('avatarFile').files && $('avatarFile').files[0];
      $('avatarFile').value = '';
      if (!file) return;
      if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
        msg($('avatarMsg'), 'bad', 'Palaikomi tik JPG, PNG arba WebP paveikslėliai.');
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        msg($('avatarMsg'), 'bad', 'Failas per didelis (iki 10 MB).');
        return;
      }
      var btn = $('avatarPickBtn');
      btn.disabled = true;
      msg($('avatarMsg'), '', 'Įkeliama…');
      resizeImageToDataUrl(file, 480).then(function (dataUrl) {
        return api('/api/partner/avatar', { method: 'POST', body: { contentBase64: dataUrl } });
      }).then(function (d) {
        if (d._status !== 201 && d._status !== 200) {
          msg($('avatarMsg'), 'bad', d.error || 'Nepavyko įkelti nuotraukos.');
          return;
        }
        renderAvatarPreview(d.avatarUrl, profileData && profileData.profile && profileData.profile.mark);
        if (profileData) profileData.avatarUrl = d.avatarUrl;
        msg($('avatarMsg'), 'ok', 'Nuotrauka įkelta ir išsaugota.');
      }).catch(function () {
        msg($('avatarMsg'), 'bad', 'Nepavyko apdoroti paveikslėlio.');
      }).finally(function () { btn.disabled = false; });
    });
  }

  if ($('avatarRemoveBtn')) {
    $('avatarRemoveBtn').addEventListener('click', function () {
      var btn = $('avatarRemoveBtn');
      btn.disabled = true;
      api('/api/partner/avatar', { method: 'DELETE' }).then(function (d) {
        if (d._status !== 200) {
          msg($('avatarMsg'), 'bad', d.error || 'Nepavyko pašalinti nuotraukos.');
          return;
        }
        var mark = (profileData && profileData.profile && profileData.profile.mark) || 'S';
        renderAvatarPreview(null, mark);
        if (profileData) profileData.avatarUrl = null;
        msg($('avatarMsg'), 'ok', 'Nuotrauka pašalinta.');
      }).finally(function () { btn.disabled = false; });
    });
  }

  function updateCharCounts() {
    var f = $('profileForm');
    if (!f) return;
    if ($('descCount') && f.elements.desc) $('descCount').textContent = '(' + f.elements.desc.value.length + ' / 260)';
    if ($('summaryCount') && f.elements.summary) $('summaryCount').textContent = '(' + f.elements.summary.value.length + ' / 1500)';
  }
  if ($('profileForm')) {
    if ($('profileForm').elements.desc) $('profileForm').elements.desc.addEventListener('input', updateCharCounts);
    if ($('profileForm').elements.summary) $('profileForm').elements.summary.addEventListener('input', updateCharCounts);
  }

  function syncSoftwareHidden() {
    var f = $('profileForm');
    var wrap = $('softwareChecks');
    if (!f || !wrap || !f.elements.software) return [];
    var selected = [];
    wrap.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
      if (cb.checked) selected.push(cb.value);
    });
    if (f.elements.softwareOther) {
      f.elements.softwareOther.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (x) {
        if (selected.indexOf(x) === -1) selected.push(x);
      });
    }
    f.elements.software.value = selected.join(', ');
    if (selected.length) {
      var field = wrap.closest('.field');
      if (field) {
        field.classList.remove('has-error');
        var err = field.querySelector('.field-error');
        if (err) err.textContent = '';
      }
    }
    return selected;
  }

  function setSoftwareChecks(list) {
    var f = $('profileForm');
    var wrap = $('softwareChecks');
    var items = (Array.isArray(list) ? list : []).map(function (x) { return String(x || '').trim(); }).filter(Boolean);
    if (wrap) {
      var known = [];
      wrap.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
        var matched = items.some(function (it) { return it.toLowerCase() === cb.value.toLowerCase(); });
        cb.checked = matched;
        if (matched) known.push(cb.value.toLowerCase());
      });
      var extras = items.filter(function (it) { return known.indexOf(it.toLowerCase()) === -1; });
      if (f && f.elements.softwareOther) f.elements.softwareOther.value = extras.join(', ');
      syncSoftwareHidden();
    } else if (f && f.elements.software) {
      f.elements.software.value = items.join(', ');
    }
  }

  if ($('softwareChecks')) {
    $('softwareChecks').addEventListener('change', syncSoftwareHidden);
  }
  if ($('profileForm') && $('profileForm').elements.softwareOther) {
    $('profileForm').elements.softwareOther.addEventListener('input', syncSoftwareHidden);
  }

  function normalizeLegalFormClient(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    var low = s.toLowerCase().replace(/\s+/g, ' ');
    if (low === 'iv' || low === 'idv' || low.indexOf('individuali veikla') === 0) return 'Individuali veikla';
    if (low === 'mb' || low.indexOf('mažoji bendrija') === 0 || low.indexOf('mazoji bendrija') === 0) return 'MB';
    if (low === 'uab' || low.indexOf('uždaroji akcinė') === 0 || low.indexOf('uzdaroji akcine') === 0) return 'UAB';
    if (low === 'iį' || low === 'ii' || low.indexOf('individuali įmon') === 0 || low.indexOf('individuali imon') === 0) return 'IĮ';
    if (low === 'všį' || low === 'vsi' || low.indexOf('viešoji įstaiga') === 0 || low.indexOf('viesoji istaiga') === 0) return 'VšĮ';
    return s;
  }

  function clearLegalFormsError(wrap) {
    if (!wrap) return;
    var field = wrap.closest('.field');
    if (!field) return;
    field.classList.remove('has-error');
    var err = field.querySelector('.field-error');
    if (err) err.remove();
  }

  function syncLegalFormsHidden(sourceWrap) {
    var f = $('profileForm');
    var profileWrap = $('legalFormsChecks');
    var pricingWrap = $('pricingLegalFormsChecks');
    var activeWrap = sourceWrap || profileWrap || pricingWrap;
    if (!activeWrap) return [];
    var selected = [];
    activeWrap.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
      if (cb.checked) selected.push(cb.value);
    });
    [profileWrap, pricingWrap].forEach(function (w) {
      if (!w || w === activeWrap) return;
      w.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
        cb.checked = selected.indexOf(cb.value) !== -1;
      });
    });
    if (f && f.elements.legalForms) {
      f.elements.legalForms.value = selected.join(', ');
    }
    if (selected.length) {
      clearLegalFormsError(profileWrap);
      clearLegalFormsError(pricingWrap);
    }
    return selected;
  }

  function setLegalFormsChecks(list) {
    var f = $('profileForm');
    var profileWrap = $('legalFormsChecks');
    var pricingWrap = $('pricingLegalFormsChecks');
    var normalized = (Array.isArray(list) ? list : []).map(normalizeLegalFormClient).filter(Boolean);
    [profileWrap, pricingWrap].forEach(function (wrap) {
      if (!wrap) return;
      wrap.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
        cb.checked = normalized.indexOf(cb.value) !== -1;
      });
    });
    if (profileWrap || pricingWrap) {
      syncLegalFormsHidden(profileWrap || pricingWrap);
    } else if (f && f.elements.legalForms) {
      f.elements.legalForms.value = normalized.join(', ');
    }
  }

  if ($('legalFormsChecks')) {
    $('legalFormsChecks').addEventListener('change', function () {
      syncLegalFormsHidden($('legalFormsChecks'));
      syncPricingVisibility();
      updatePricingPreview();
    });
  }
  if ($('pricingLegalFormsChecks')) {
    $('pricingLegalFormsChecks').addEventListener('change', function () {
      syncLegalFormsHidden($('pricingLegalFormsChecks'));
      syncPricingVisibility();
      updatePricingPreview();
    });
  }

  // ---------- Automatinis rekvizitų užpildymas iš Registrų centro (/api/company) ----------
  var lastPartnerLookupCode = '';
  function applyLegalFormDefaults(f, formVal) {
    if (!f) return;
    var defaults = {
      UAB: { position: 'direktorius (-ė)', basis: 'bendrovės įstatus' },
      MB: { position: 'vadovas (-ė)', basis: 'mažosios bendrijos nuostatus' },
      'IĮ': { position: 'savininkas (-ė)', basis: 'įmonės nuostatus' },
      'VšĮ': { position: 'direktorius (-ė)', basis: 'įstaigos įstatus' },
      'Individuali veikla': { position: 'buhalteris (-ė)', basis: 'individualios veiklos pažymą' },
    };
    var d = defaults[formVal];
    if (!d) return;
    if (f.elements.position && !f.elements.position.value.trim()) f.elements.position.value = d.position;
    if (f.elements.basis && !f.elements.basis.value.trim()) f.elements.basis.value = d.basis;
  }

  function clearFieldErrorFor(input) {
    if (!input) return;
    var wrap = input.closest('.field');
    if (!wrap) return;
    wrap.classList.remove('has-error');
    var err = wrap.querySelector('.field-error');
    if (err) err.remove();
  }

  function lookupPartnerCompany(manual) {
    var f = $('profileForm');
    var out = $('partnerLookupMsg');
    var btn = $('partnerLookupBtn');
    if (!f || !f.elements.companyCode) return;
    var code = f.elements.companyCode.value.replace(/\s+/g, '').trim();
    var vat = f.elements.vatCode ? f.elements.vatCode.value.replace(/\s+/g, '').trim() : '';
    if (!/^\d{9}$/.test(code)) {
      if (manual && out) msg(out, 'warn', 'Registrų centro paieškai įveskite 9 skaitmenų įmonės kodą (jei dirbate pagal IV – duomenis įrašykite ranka).');
      return;
    }
    if (!manual && code === lastPartnerLookupCode) return;
    lastPartnerLookupCode = code;
    if (btn) btn.disabled = true;
    if (out) msg(out, 'warn', 'Ieškoma Registrų centre...');
    fetch('/api/company?code=' + encodeURIComponent(code) + (vat ? '&vat=' + encodeURIComponent(vat) : ''), {
      headers: { Accept: 'application/json' },
    }).then(function (r) {
      return r.json().catch(function () { return {}; });
    }).then(function (d) {
      if (d.error) { if (out) msg(out, 'bad', d.error); return; }
      if (!d.found) {
        if (out) msg(out, 'warn', 'Įmonė Registrų centre nerasta. Jei įmonė nauja arba dirbate pagal IV – užpildykite duomenis ranka.');
        return;
      }
      if (d.name && f.elements.name) {
        f.elements.name.value = d.legalFormShort && d.name.indexOf(d.legalFormShort) === -1
          ? d.legalFormShort + ' „' + d.name + '“'
          : d.name;
        clearFieldErrorFor(f.elements.name);
      }
      if (d.legalFormShort && f.elements.legalForm) {
        var mapped = normalizeLegalFormClient(d.legalFormShort);
        var validForms = ['Individuali veikla', 'MB', 'UAB', 'IĮ', 'VšĮ'];
        if (validForms.indexOf(mapped) !== -1) {
          f.elements.legalForm.value = mapped;
          applyLegalFormDefaults(f, mapped);
        }
      }
      if (d.address && f.elements.address) {
        f.elements.address.value = d.address;
        clearFieldErrorFor(f.elements.address);
      }
      if (d.vatCode && f.elements.vatCode) {
        f.elements.vatCode.value = d.vatCode;
      }
      if (out) {
        if (d.active === false) {
          msg(out, 'bad', 'Dėmesio: pagal Registrų centrą ši įmonė yra išregistruota.');
        } else {
          msg(out, 'ok', 'Duomenys užpildyti iš Registrų centro.' + (d.address ? ' Liko įrašyti atstovo vardą ir telefoną.' : ' Adresą, atstovo vardą ir telefoną įrašykite ranka.'));
        }
      }
    }).catch(function () {
      if (out) msg(out, 'warn', 'Registrų centras šiuo metu nepasiekiamas. Įveskite duomenis ranka.');
    }).finally(function () {
      if (btn) btn.disabled = false;
    });
  }

  if ($('partnerLookupBtn')) {
    $('partnerLookupBtn').addEventListener('click', function () { lookupPartnerCompany(true); });
  }
  if ($('profileForm') && $('profileForm').elements.companyCode) {
    var partnerLookupTimer = null;
    $('profileForm').elements.companyCode.addEventListener('input', function () {
      clearTimeout(partnerLookupTimer);
      var val = this.value.replace(/\s+/g, '').trim();
      if (/^\d{9}$/.test(val)) {
        partnerLookupTimer = setTimeout(function () { lookupPartnerCompany(false); }, 350);
      }
    });
  }
  if ($('profileForm') && $('profileForm').elements.legalForm) {
    $('profileForm').elements.legalForm.addEventListener('change', function () {
      applyLegalFormDefaults($('profileForm'), this.value);
    });
  }

  function getPricingModel() {
    var f = $('pricingForm');
    if (!f) return 'package';
    var checked = f.querySelector('input[name="model"]:checked');
    return checked && checked.value === 'itemized' ? 'itemized' : 'package';
  }

  function getPricingBaseMode() {
    var f = $('pricingForm');
    if (!f) return 'by_form';
    var checked = f.querySelector('input[name="baseMode"]:checked');
    return checked && checked.value === 'uniform' ? 'uniform' : 'by_form';
  }

  function getPricingVatMode() {
    var f = $('pricingForm');
    if (!f) return 'fixed';
    var checked = f.querySelector('input[name="vatMode"]:checked');
    if (checked && (checked.value === 'percent' || checked.value === 'by_form')) return checked.value;
    return 'fixed';
  }

  function getPricingIncludedMode() {
    var f = $('pricingForm');
    if (!f) return 'split';
    var checked = f.querySelector('input[name="includedMode"]:checked');
    return checked && checked.value === 'combined' ? 'combined' : 'split';
  }

  var FORM_DEFS = [
    ['Individuali veikla', 'iv', 'IV'],
    ['MB', 'mb', 'MB'],
    ['UAB', 'uab', 'UAB'],
    ['IĮ', 'ii', 'IĮ'],
    ['VšĮ', 'vsi', 'VšĮ'],
  ];

  function getSelectedLegalForms() {
    var wrap = $('legalFormsChecks') || $('pricingLegalFormsChecks');
    if (wrap) {
      var list = [];
      wrap.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
        if (cb.checked) list.push(cb.value);
      });
      return list;
    }
    var profForms = profileData && profileData.profile && profileData.profile.legalForms;
    return Array.isArray(profForms) ? profForms : [];
  }

  function getActiveFormDefs() {
    var sel = getSelectedLegalForms();
    if (!sel.length) return [];
    return FORM_DEFS.filter(function (d) { return sel.indexOf(d[0]) !== -1; });
  }

  function syncPricingVisibility() {
    var f = $('pricingForm');
    if (!f) return;
    var model = getPricingModel();
    var isItemized = model === 'itemized';
    var baseMode = getPricingBaseMode();
    var isUniform = baseMode === 'uniform';
    var vatMode = getPricingVatMode();
    var incMode = getPricingIncludedMode();
    var isCombined = !isItemized && incMode === 'combined';
    var selForms = getSelectedLegalForms();
    var hasForms = selForms.length > 0;

    f.querySelectorAll('[data-form]').forEach(function (node) {
      var reqForm = node.getAttribute('data-form');
      node.hidden = selForms.indexOf(reqForm) === -1;
    });
    f.querySelectorAll('[data-any-form]').forEach(function (node) {
      var allowed = String(node.getAttribute('data-any-form') || '').split(',');
      node.hidden = !allowed.some(function (a) { return selForms.indexOf(a) !== -1; });
    });

    if ($('baseHeading')) {
      $('baseHeading').textContent = isItemized
        ? '1. Bazinė mėnesio dalis (ne PVM mokėtojui)'
        : '1. Bazinė mėnesio kaina (ne PVM mokėtojui)';
    }
    if ($('uniformBaseRow')) $('uniformBaseRow').hidden = !isUniform;
    if ($('byFormBaseRow')) $('byFormBaseRow').hidden = isUniform || !hasForms;
    if ($('noFormsBaseHint')) $('noFormsBaseHint').hidden = isUniform || hasForms;
    if ($('vatFixedRow')) $('vatFixedRow').hidden = vatMode !== 'fixed';
    if ($('vatPercentRow')) $('vatPercentRow').hidden = vatMode !== 'percent';
    if ($('vatByFormRow')) $('vatByFormRow').hidden = vatMode !== 'by_form' || !hasForms;
    if ($('noFormsVatHint')) $('noFormsVatHint').hidden = vatMode !== 'by_form' || hasForms;
    if ($('includedBlock')) $('includedBlock').hidden = isItemized;
    if ($('incSplitRow')) $('incSplitRow').hidden = isCombined;
    if ($('incCombinedRow')) $('incCombinedRow').hidden = !isCombined;
    if ($('opsSplitRow')) $('opsSplitRow').hidden = isCombined;
    if ($('opsCombinedRow')) $('opsCombinedRow').hidden = !isCombined;
    if ($('opsHeading')) {
      $('opsHeading').textContent = isItemized
        ? 'Kiekvienos operacijos įkainiai (nuo 1 vnt.)'
        : (isCombined
            ? 'Įkainiai virš bendro operacijų limito'
            : 'Įkainiai virš įskaičiuoto kiekio');
    }
    var annInc = f.elements.ann_included && f.elements.ann_included.checked;
    if ($('annualRatesRow')) $('annualRatesRow').hidden = annInc;
  }

  var OPTIONAL_RATE_KEYS = [
    'svs', 'cash', 'register', 'asset', 'vehicle', 'trip', 'fx',
    'euReport', 'oss', 'intrastat', 'stockSummary', 'stock',
    'bankPayment', 'bClass', 'access', 'hr', 'report'
  ];

  var ONE_OFF_KEYS = ['hireFire', 'interimReport', 'extraDeclaration', 'docPrep'];

  function syncOptionalRateStates() {
    var f = $('pricingForm');
    if (!f) return;
    var activeInDetails = 0;
    var totalInDetails = 0;
    OPTIONAL_RATE_KEYS.forEach(function (k) {
      var el = f.elements['rt_' + k];
      if (!el) return;
      var row = el.closest('.rate-row');
      var badge = row ? row.querySelector('.rate-state') : null;
      var raw = String(el.value || '').trim();
      var isEmpty = raw === '';
      var isZero = !isEmpty && Number(raw) === 0;
      if (el.closest('#extraRatesDetails')) {
        totalInDetails += 1;
        if (!isEmpty) activeInDetails += 1;
      }
      if (row) {
        row.classList.toggle('is-off', isEmpty);
        row.classList.toggle('is-included', isZero);
      }
      if (badge) {
        if (isEmpty) {
          badge.textContent = 'Neteikiu';
          badge.className = 'rate-state is-off';
        } else if (isZero) {
          badge.textContent = 'Įskaičiuota';
          badge.className = 'rate-state is-included';
        } else {
          badge.textContent = '';
          badge.className = 'rate-state';
        }
      }
    });
    if ($('extraRatesCount')) {
      $('extraRatesCount').textContent = '(teikiate ' + activeInDetails + ' iš ' + (totalInDetails || 16) + ' · tuščia = neteikiu)';
    }

    var oneOffCount = 0;
    ONE_OFF_KEYS.forEach(function (k) {
      var el = f.elements['oo_' + k];
      if (!el) return;
      var row = el.closest('.rate-row');
      var badge = row ? row.querySelector('.rate-state') : null;
      var raw = String(el.value || '').trim();
      var isEmpty = raw === '';
      var isZero = !isEmpty && Number(raw) === 0;
      if (!isEmpty) oneOffCount += 1;
      if (row) {
        row.classList.toggle('is-off', isEmpty);
        row.classList.toggle('is-included', isZero);
      }
      if (badge) {
        if (isEmpty) {
          badge.textContent = 'Nenurodyta';
          badge.className = 'rate-state is-off';
        } else if (isZero) {
          badge.textContent = 'Įskaičiuota';
          badge.className = 'rate-state is-included';
        } else {
          badge.textContent = '';
          badge.className = 'rate-state';
        }
      }
    });
    if ($('oneOffRatesCount')) {
      $('oneOffRatesCount').textContent = '(nurodyta ' + oneOffCount + ' iš ' + ONE_OFF_KEYS.length + ' · tuščia = nenurodyta)';
    }
  }

  function populatePricingForm(p) {
    var f = $('pricingForm');
    if (!f) return;
    var pr = p.pricing || {};
    var bf = pr.baseByForm || {};
    var inc = pr.included || {};
    var rt = pr.rates || {};
    var ann = pr.annual || {};
    var model = pr.model === 'itemized' ? 'itemized' : 'package';
    var includedMode = pr.includedMode === 'combined' ? 'combined' : 'split';
    var baseMode = pr.baseMode === 'uniform' ? 'uniform' : 'by_form';
    var vatMode = (pr.vatMode === 'percent' || pr.vatMode === 'by_form') ? pr.vatMode : (pr.customVatByForm ? 'by_form' : 'fixed');

    f.querySelectorAll('input[name="model"]').forEach(function (r) { r.checked = r.value === model; });
    f.querySelectorAll('input[name="includedMode"]').forEach(function (r) { r.checked = r.value === includedMode; });
    f.querySelectorAll('input[name="baseMode"]').forEach(function (r) { r.checked = r.value === baseMode; });
    f.querySelectorAll('input[name="vatMode"]').forEach(function (r) { r.checked = r.value === vatMode; });

    // Išvalome visus skaičių laukus – jokių numatytųjų pavyzdinių skaičių
    f.querySelectorAll('input[type="number"]').forEach(function (n) { n.value = ''; });
    f.elements.ann_included.checked = !!ann.included;

    if (p.pricingEntered) {
      var activeKeys = getActiveFormDefs().map(function (d) { return d[1]; });
      var firstBase = activeKeys.map(function (k) { return bf[k + '_no_vat']; }).filter(function (v) { return v != null; })[0];
      if (f.elements.uniform_base && (pr.base != null || firstBase != null)) {
        f.elements.uniform_base.value = firstBase != null ? firstBase : pr.base;
      }
      if (f.elements.vat_addon && pr.vatAddon != null) f.elements.vat_addon.value = pr.vatAddon;
      if (f.elements.vat_percent && pr.vatPercent != null) f.elements.vat_percent.value = pr.vatPercent;
      if (f.elements.minimum && pr.minimum != null) f.elements.minimum.value = pr.minimum;
      activeKeys.forEach(function (k) {
        if (f.elements['bf_' + k + '_no_vat'] && bf[k + '_no_vat'] != null) f.elements['bf_' + k + '_no_vat'].value = bf[k + '_no_vat'];
        if (f.elements['bf_' + k + '_vat'] && bf[k + '_vat'] != null) f.elements['bf_' + k + '_vat'].value = bf[k + '_vat'];
      });
      if (includedMode === 'combined') {
        if (f.elements.inc_totalOps && inc.totalOps != null) f.elements.inc_totalOps.value = inc.totalOps;
      } else {
        if (f.elements.inc_purchases && inc.purchases != null) f.elements.inc_purchases.value = inc.purchases;
        if (f.elements.inc_sales && inc.sales != null) f.elements.inc_sales.value = inc.sales;
        if (f.elements.inc_bank && inc.bank != null) f.elements.inc_bank.value = inc.bank;
      }
      if (f.elements.inc_employees && inc.employees != null) f.elements.inc_employees.value = inc.employees;
      ['purchaseInvoice', 'saleInvoice', 'extraOp', 'bankImport', 'bankPdf', 'employee', 'paidMember', 'hourly'].forEach(function (k) {
        if (f.elements['rt_' + k] && rt[k] != null) f.elements['rt_' + k].value = rt[k];
      });
      OPTIONAL_RATE_KEYS.forEach(function (k) {
        if (!f.elements['rt_' + k]) return;
        var v = rt[k];
        f.elements['rt_' + k].value = (v === null || v === undefined || v === '') ? '' : String(v);
      });
      if (f.elements.ann_iv_base && ann.ivBase != null) f.elements.ann_iv_base.value = ann.ivBase;
      if (f.elements.ann_zero_base) f.elements.ann_zero_base.value = (ann.zeroBase === null || ann.zeroBase === undefined || ann.zeroBase === '') ? '' : String(ann.zeroBase);
      ['base', 'member', 'employee', 'asset', 'vehicle'].forEach(function (k) {
        if (f.elements['ann_' + k] && ann[k] != null) f.elements['ann_' + k].value = ann[k];
      });
      var oo = pr.oneOff || {};
      ONE_OFF_KEYS.forEach(function (k) {
        if (!f.elements['oo_' + k]) return;
        var v = oo[k];
        f.elements['oo_' + k].value = (v === null || v === undefined || v === '') ? '' : String(v);
      });
    }
    syncPricingVisibility();
    syncOptionalRateStates();
    updatePricingPreview();
  }

  function readPricingFromForm() {
    var f = $('pricingForm');
    var model = getPricingModel();
    var includedMode = getPricingIncludedMode();
    var baseMode = getPricingBaseMode();
    var vatMode = getPricingVatMode();
    var activeKeys = getActiveFormDefs().map(function (d) { return d[1]; });
    var allKeys = ['iv', 'mb', 'uab', 'ii', 'vsi'];
    var baseByForm = {};
    var numOrNull = function (el, maxVal) {
      if (!el) return null;
      var raw = String(el.value || '').trim();
      if (raw === '') return null;
      var n = Number(raw);
      if (!Number.isFinite(n)) return null;
      var v = Math.max(0, n);
      return maxVal != null ? Math.min(maxVal, v) : v;
    };
    var vatAddon = numOrNull(f.elements.vat_addon);
    var vatPercent = numOrNull(f.elements.vat_percent, 200);
    var uBase = numOrNull(f.elements.uniform_base);

    allKeys.forEach(function (k) {
      if (activeKeys.indexOf(k) === -1) {
        baseByForm[k + '_no_vat'] = null;
        baseByForm[k + '_vat'] = null;
        return;
      }
      var nv = baseMode === 'uniform' ? uBase : numOrNull(f.elements['bf_' + k + '_no_vat']);
      baseByForm[k + '_no_vat'] = nv;
      if (nv === null) {
        baseByForm[k + '_vat'] = null;
      } else if (vatMode === 'by_form') {
        baseByForm[k + '_vat'] = numOrNull(f.elements['bf_' + k + '_vat']);
      } else if (vatMode === 'percent') {
        baseByForm[k + '_vat'] = vatPercent != null ? Math.round(nv * (1 + vatPercent / 100) * 100) / 100 : null;
      } else {
        baseByForm[k + '_vat'] = vatAddon != null ? Math.round((nv + vatAddon) * 100) / 100 : null;
      }
    });

    var posBases = activeKeys.map(function (k) { return baseByForm[k + '_no_vat']; }).filter(function (v) { return v != null && v > 0; });
    var minRaw = numOrNull(f.elements.minimum);
    var minimum = minRaw != null ? minRaw : (posBases.length ? Math.min.apply(null, posBases) : null);

    var incPurchases = model === 'itemized' ? 0 : Number(f.elements.inc_purchases && f.elements.inc_purchases.value || 0);
    var incSales = model === 'itemized' ? 0 : Number(f.elements.inc_sales && f.elements.inc_sales.value || 0);
    var incTotalOps = model === 'itemized' ? 0 : Number(f.elements.inc_totalOps && f.elements.inc_totalOps.value || 0);
    var included = model === 'itemized'
      ? { purchases: 0, sales: 0, invoices: 0, bank: 0, totalOps: 0, employees: 0 }
      : {
          purchases: incPurchases,
          sales: incSales,
          invoices: incPurchases + incSales,
          bank: Number(f.elements.inc_bank.value || 0),
          totalOps: incTotalOps,
          employees: Number(f.elements.inc_employees.value || 0),
        };
    var servesIv = activeKeys.indexOf('iv') !== -1;
    var servesMb = activeKeys.indexOf('mb') !== -1;
    var servesCo = ['mb', 'uab', 'ii', 'vsi'].some(function (k) { return activeKeys.indexOf(k) !== -1; });
    var isCombined = model === 'package' && includedMode === 'combined';
    var rates = {
      purchaseInvoice: isCombined ? null : numOrNull(f.elements.rt_purchaseInvoice),
      saleInvoice: isCombined ? null : numOrNull(f.elements.rt_saleInvoice),
      extraOp: isCombined ? numOrNull(f.elements.rt_extraOp) : null,
      bankImport: isCombined ? null : numOrNull(f.elements.rt_bankImport),
      bankPdf: isCombined ? null : numOrNull(f.elements.rt_bankPdf),
      employee: numOrNull(f.elements.rt_employee),
      paidMember: servesMb ? numOrNull(f.elements.rt_paidMember) : null,
      hourly: numOrNull(f.elements.rt_hourly),
    };
    OPTIONAL_RATE_KEYS.forEach(function (k) {
      rates[k] = numOrNull(f.elements['rt_' + k]);
    });
    rates.invoice = rates.purchaseInvoice;
    var annual = {
      included: f.elements.ann_included.checked,
      ivBase: servesIv ? numOrNull(f.elements.ann_iv_base) : null,
      base: servesCo ? numOrNull(f.elements.ann_base) : null,
      zeroBase: numOrNull(f.elements.ann_zero_base),
      member: servesMb ? numOrNull(f.elements.ann_member) : null,
      employee: numOrNull(f.elements.ann_employee),
      asset: numOrNull(f.elements.ann_asset),
      vehicle: numOrNull(f.elements.ann_vehicle),
    };
    var oneOff = {};
    ONE_OFF_KEYS.forEach(function (k) {
      oneOff[k] = numOrNull(f.elements['oo_' + k]);
    });
    return {
      model: model,
      includedMode: includedMode,
      baseMode: baseMode,
      vatMode: vatMode,
      vatAddon: vatAddon,
      vatPercent: vatPercent,
      customVatByForm: vatMode === 'by_form',
      base: posBases.length ? posBases[0] : null,
      minimum: minimum,
      baseByForm: baseByForm,
      included: included,
      rates: rates,
      annual: annual,
      oneOff: oneOff,
    };
  }

  function updatePricingPreview() {
    var box = $('pricingPreviewBar');
    if (!box || !$('pricingForm')) return;
    var activeDefs = getActiveFormDefs();
    if (!activeDefs.length) {
      box.innerHTML = '<div class="pricing-preview-item"><span>Veiklos formos</span><strong>Nepasirinkta</strong><small>Pažymėkite aptarnaujamas formas viršuje</small></div>';
      return;
    }
    var pr = readPricingFromForm();
    var bf = pr.baseByForm;
    var vatTag = pr.vatMode === 'percent' ? 'su PVM, +' + pr.vatPercent + ' %' : 'su PVM';
    var samples = [];
    if (pr.baseMode === 'uniform' && pr.vatMode !== 'by_form') {
      var firstKey = activeDefs[0][1];
      samples = [
        { label: 'Visoms formoms (be PVM)', fee: bf[firstKey + '_no_vat'] },
        { label: 'Visoms formoms (' + vatTag + ')', fee: bf[firstKey + '_vat'] },
      ];
    } else {
      activeDefs.slice(0, 3).forEach(function (d) {
        samples.push({ label: d[2] + ' (be PVM)', fee: bf[d[1] + '_no_vat'] });
        samples.push({ label: d[2] + ' (' + vatTag + ')', fee: bf[d[1] + '_vat'] });
      });
    }
    box.innerHTML = samples.map(function (s) {
      if (s.fee == null || !(s.fee > 0)) {
        return '<div class="pricing-preview-item"><span>' + s.label + '</span><strong>Neįvesta</strong><small>Įveskite bazinę kainą</small></div>';
      }
      var floorFee = Math.max(s.fee, pr.minimum || 0);
      var minComm = calcCommission(floorFee);
      var commText = 'Komisinis: nuo ' + eur(minComm) + (profileData && profileData.legacyCommission ? ' (iki 200 €)' : ' (50 %)');
      return '<div class="pricing-preview-item"><span>' + s.label + '</span><strong>nuo ' + eur(floorFee) + ' / mėn.</strong><small>' + commText + '</small></div>';
    }).join('');
  }

  if ($('pricingForm')) {
    $('pricingForm').addEventListener('change', function (e) {
      var f = $('pricingForm');
      var t = e.target;
      if (t && t.name === 'vatMode' && t.value === 'by_form') {
        var baseMode = getPricingBaseMode();
        var uBaseRaw = f.elements.uniform_base ? String(f.elements.uniform_base.value || '').trim() : '';
        var addon = Math.max(0, Number(f.elements.vat_addon && f.elements.vat_addon.value || 0));
        getActiveFormDefs().forEach(function (d) {
          var k = d[1];
          var nvRaw = baseMode === 'uniform' ? uBaseRaw : (f.elements['bf_' + k + '_no_vat'] ? String(f.elements['bf_' + k + '_no_vat'].value || '').trim() : '');
          if (nvRaw !== '' && f.elements['bf_' + k + '_vat'] && String(f.elements['bf_' + k + '_vat'].value || '').trim() === '') {
            f.elements['bf_' + k + '_vat'].value = Math.round((Number(nvRaw) + addon) * 100) / 100;
          }
        });
      }
      syncPricingVisibility();
      syncOptionalRateStates();
      updatePricingPreview();
    });
    $('pricingForm').addEventListener('input', function () {
      syncOptionalRateStates();
      updatePricingPreview();
    });
    function savePricingData(nextTab, triggerBtn) {
      var f = $('pricingForm');
      clearErrors(f);
      var firstBad = null;
      var missingCount = 0;
      var selectedForms = getSelectedLegalForms();
      if ($('pricingLegalFormsChecks') && !selectedForms.length) {
        var firstCb = $('pricingLegalFormsChecks').querySelector('input[type="checkbox"]');
        if (firstCb) {
          fieldError(firstCb, 'Pažymėkite bent vieną aptarnaujamą veiklos formą.');
          firstBad = firstCb;
          missingCount++;
        }
      }
      function needPos(name, label) {
        var inp = f.elements[name];
        if (!inp) return;
        var raw = String(inp.value || '').trim();
        if (raw === '' || !(Number(raw) > 0)) {
          fieldError(inp, label || 'Įveskite kainą (> 0)');
          if (!firstBad) firstBad = inp;
          missingCount++;
        }
      }
      var activeDefs = getActiveFormDefs();
      var activeForms = activeDefs.map(function (d) { return d[0]; });
      var activeKeys = activeDefs.map(function (d) { return d[1]; });
      var baseMode = getPricingBaseMode();
      var vatMode = getPricingVatMode();
      var model = getPricingModel();
      var incMode = getPricingIncludedMode();
      if (baseMode === 'uniform') {
        needPos('uniform_base', 'Įveskite bazinę kainą');
      } else {
        activeKeys.forEach(function (k) { needPos('bf_' + k + '_no_vat', 'Įveskite kainą'); });
      }
      if (vatMode === 'by_form') {
        activeKeys.forEach(function (k) { needPos('bf_' + k + '_vat', 'Įveskite PVM kainą'); });
      } else if (vatMode === 'percent') {
        needPos('vat_percent', 'Įveskite %');
      }
      if (model !== 'itemized' && incMode === 'combined') {
        needPos('rt_extraOp', 'Įveskite įkainį');
      } else {
        needPos('rt_purchaseInvoice', 'Įveskite įkainį');
        needPos('rt_saleInvoice', 'Įveskite įkainį');
        needPos('rt_bankImport', 'Įveskite įkainį');
        needPos('rt_bankPdf', 'Įveskite įkainį');
      }
      needPos('rt_employee', 'Įveskite įkainį');
      if (activeForms.indexOf('MB') !== -1) needPos('rt_paidMember', 'Įveskite įkainį');
      needPos('rt_hourly', 'Įveskite val. įkainį');

      if (firstBad) {
        msg($('pricingMsg'), 'bad', 'Užpildykite raudonai pažymėtus laukus (' + missingCount + ').');
        firstBad.scrollIntoView({ behavior: 'smooth', block: 'center' });
        try { firstBad.focus(); } catch (e) {}
        return;
      }

      var payload = { pricing: readPricingFromForm() };
      if ($('pricingLegalFormsChecks')) {
        var baseProfile = (profileData && profileData.profile && typeof profileData.profile === 'object')
          ? Object.assign({}, profileData.profile)
          : {};
        baseProfile.legalForms = selectedForms;
        payload.profile = baseProfile;
      }

      var btns = [$('savePricingBtn'), $('savePricingNextBtn'), triggerBtn].filter(Boolean);
      btns.forEach(function (b) { b.disabled = true; });
      api('/api/partner/profile', { method: 'POST', body: payload }).then(function (d) {
        if (d._status !== 200) {
          showMissingFields(d.missingFields);
          var fErr = d.fields ? ' ' + Object.values(d.fields).join('. ') : '';
          msg($('pricingMsg'), 'bad', (d.error || 'Nepavyko išsaugoti') + fErr);
          return;
        }
        var extra = d.profileStatus === 'pending_review'
          ? ' Profilis pateiktas administratoriaus patvirtinimui (pending_review) ir viešai bus matomas tik po patvirtinimo.'
          : ' Nauji įkainiai taikomi Storno skaičiuoklėje.';
        msg($('pricingMsg'), 'ok', 'Skaičiuoklės kainodara išsaugota.' + extra);
        loadProfile();
        if (nextTab) {
          switchTab(nextTab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }).finally(function () {
        btns.forEach(function (b) { b.disabled = false; });
      });
    }

    $('pricingForm').addEventListener('submit', function (e) {
      e.preventDefault();
      savePricingData(null, $('savePricingBtn'));
    });
    if ($('savePricingNextBtn')) {
      $('savePricingNextBtn').addEventListener('click', function () {
        savePricingData('contract', $('savePricingNextBtn'));
      });
    }
  }

  function getSelectedContractMode() {
    var cf = $('contractModeForm');
    if (!cf) return undefined;
    var checked = cf.querySelector('input[name="contractMode"]:checked');
    return checked ? checked.value : 'standard';
  }

  function saveProfileData(submitForReview, nextTab, feedbackEl, triggerBtn) {
    var f = $('profileForm');
    if (!f) return;
    var btns = [
      $('saveProfileBtn'),
      $('saveProfileNextBtn'),
      $('saveAndSubmitBtn'),
      submitForReview ? $('submitReviewBtn') : null,
      submitForReview ? $('submitFromContractBtn') : null,
      triggerBtn,
    ].filter(Boolean);
    btns.forEach(function (b) { b.disabled = true; });
    var body = {
      name: f.elements.name.value.trim(),
      legalForm: f.elements.legalForm.value,
      companyCode: f.elements.companyCode.value.trim(),
      vatCode: f.elements.vatCode.value.trim(),
      address: f.elements.address.value.trim(),
      representative: f.elements.representative.value.trim(),
      position: f.elements.position.value.trim(),
      basis: f.elements.basis.value.trim(),
      phone: f.elements.phone.value.trim(),
      notifyEmails: f.elements.notifyEmails.value,
      submitForReview: !!submitForReview,
      pricing: submitForReview && $('pricingForm') ? readPricingFromForm() : undefined,
      contractMode: submitForReview ? getSelectedContractMode() : undefined,
      profile: {
        tag: f.elements.tag.value.trim(),
        desc: f.elements.desc.value.trim(),
        summary: f.elements.summary.value.trim(),
        features: f.elements.features.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean),
        software: $('softwareChecks') ? syncSoftwareHidden() : f.elements.software.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean),
        legalForms: ($('legalFormsChecks') || $('pricingLegalFormsChecks'))
          ? syncLegalFormsHidden()
          : f.elements.legalForms.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean),
      },
    };
    api('/api/partner/profile', {
      method: 'POST',
      body: body,
    }).then(function (d) {
      if (d._status !== 200) {
        showMissingFields(d.missingFields);
        var fErr = d.fields ? ' ' + Object.values(d.fields).join('. ') : '';
        var errText = (d.error || 'Klaida') + fErr;
        msg($('profileMsg'), 'bad', errText);
        if (submitForReview) msg($('reviewActionMsg'), 'bad', errText);
        if (feedbackEl && feedbackEl !== $('profileMsg') && feedbackEl !== $('reviewActionMsg')) msg(feedbackEl, 'bad', errText);
        if (submitForReview) {
          var miss = d.missingFields || [];
          var onlyContract = miss.length > 0 && miss.every(function (k) { return k === 'contract_file'; });
          if (onlyContract) {
            switchTab('contract');
            msg($('contractMsg'), 'bad', errText);
          } else {
            pricingMissingNotice(miss, feedbackEl || $('profileMsg'));
            if ($('reviewActionMsg') && $('reviewActionMsg') !== feedbackEl && hasPricingMissing(miss)) {
              msg($('reviewActionMsg'), 'bad', errText);
            }
          }
        }
        return;
      }
      var okText = submitForReview
        ? 'Profilis išsaugotas ir pateiktas Storno administratoriaus patvirtinimui (pending_review).'
        : 'Profilis ir rekvizitai išsaugoti.';
      msg($('profileMsg'), 'ok', okText);
      if (submitForReview) {
        msg($('reviewActionMsg'), 'ok', 'Profilis pateiktas Storno administratoriaus patvirtinimui (pending_review).');
        if (feedbackEl && feedbackEl !== $('profileMsg') && feedbackEl !== $('reviewActionMsg')) msg(feedbackEl, 'ok', okText);
      }
      loadProfile();
      if (nextTab) {
        switchTab(nextTab);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (submitForReview) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }).finally(function () {
      btns.forEach(function (b) { b.disabled = false; });
    });
  }

  if ($('profileForm')) {
    $('profileForm').addEventListener('submit', function (e) {
      e.preventDefault();
      saveProfileData(false, null, $('profileMsg'), $('saveProfileBtn'));
    });
  }
  if ($('saveProfileNextBtn')) {
    $('saveProfileNextBtn').addEventListener('click', function () {
      if (!validateForm($('profileForm'), PROFILE_BASE_RULES)) {
        msg($('profileMsg'), 'bad', 'Patikrinkite pažymėtus laukus.');
        return;
      }
      saveProfileData(false, 'pricing', $('profileMsg'), $('saveProfileNextBtn'));
    });
  }
  if ($('saveAndSubmitBtn')) {
    $('saveAndSubmitBtn').addEventListener('click', function () {
      saveProfileData(true, null, $('profileMsg'), $('saveAndSubmitBtn'));
    });
  }

  function populateContractForm(p) {
    var mode = p.contractMode === 'custom_pdf' ? 'custom_pdf' : 'standard';
    var radios = document.querySelectorAll('#contractModeForm input[name="contractMode"]');
    radios.forEach(function (r) { r.checked = r.value === mode; });
    syncContractPanels(mode);
    var statusEl = $('uploadedPdfStatus');
    if (statusEl) {
      if (p.templateName) {
        statusEl.innerHTML = 'Įkeltas PDF: <strong>' + p.templateName + '</strong> (SHA-256: <code>' + String(p.templateSha256 || '').slice(0, 16) + '…</code>) · <a href="/api/providers/' + encodeURIComponent(p.id) + '/contract-template" target="_blank" rel="noopener" style="text-decoration:underline">Peržiūrėti PDF</a>';
        $('deletePdfBtn').hidden = false;
      } else {
        statusEl.textContent = 'PDF failas dar neįkeltas.';
        $('deletePdfBtn').hidden = true;
      }
    }
  }

  function syncContractPanels(mode) {
    if ($('standardPreviewBox')) $('standardPreviewBox').hidden = mode !== 'standard';
    if ($('customPdfBox')) $('customPdfBox').hidden = mode !== 'custom_pdf';
  }

  document.querySelectorAll('#contractModeForm input[name="contractMode"]').forEach(function (r) {
    r.addEventListener('change', function () { syncContractPanels(r.value); });
  });

  if ($('contractModeForm')) {
    $('contractModeForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var mode = getSelectedContractMode() || 'standard';
      $('saveContractModeBtn').disabled = true;
      api('/api/partner/profile', { method: 'POST', body: { contractMode: mode } }).then(function (d) {
        if (d._status !== 200) { msg($('contractMsg'), 'bad', d.error || 'Klaida'); return; }
        msg($('contractMsg'), 'ok', mode === 'standard'
          ? 'Pasirinkta Storno standartinė sutartis. Klientui užsakius, visi duomenys ir kaina bus įrašyti automatiškai.'
          : 'Pasirinktas jūsų sąlygų PDF režimas. Prie įkelto PDF sistema automatiškai pridės Storno užsakymo priedą.');
        loadProfile();
      }).finally(function () { $('saveContractModeBtn').disabled = false; });
    });
  }
  if ($('submitFromContractBtn')) {
    $('submitFromContractBtn').addEventListener('click', function () {
      submitProfileForReview($('contractMsg'), $('submitFromContractBtn'));
    });
  }

  if ($('uploadPdfBtn')) {
    $('uploadPdfBtn').addEventListener('click', function () {
      var input = $('pdfFileInput');
      var file = input && input.files && input.files[0];
      if (!file) { msg($('contractMsg'), 'warn', 'Pasirinkite PDF failą iš kompiuterio.'); return; }
      if (file.size > 5 * 1024 * 1024) { msg($('contractMsg'), 'bad', 'Failas negali viršyti 5 MB.'); return; }
      $('uploadPdfBtn').disabled = true;
      var reader = new FileReader();
      reader.onload = function () {
        var b64 = String(reader.result || '').split(',')[1] || '';
        api('/api/partner/contract-template', {
          method: 'POST',
          body: { filename: file.name, contentBase64: b64 },
        }).then(function (d) {
          if (d._status !== 201) { msg($('contractMsg'), 'bad', d.error || 'Nepavyko įkelti PDF'); return; }
          msg($('contractMsg'), 'ok', 'PDF failas „' + d.templateName + '“ įkeltas ir aktyvuotas. Prie jo bus automatiškai pridedamas Storno užsakymo priedas.');
          input.value = '';
          loadProfile();
        }).finally(function () { $('uploadPdfBtn').disabled = false; });
      };
      reader.readAsDataURL(file);
    });
  }

  if ($('deletePdfBtn')) {
    $('deletePdfBtn').addEventListener('click', function () {
      $('deletePdfBtn').disabled = true;
      api('/api/partner/contract-template', { method: 'DELETE' }).then(function (d) {
        if (d._status !== 200) { msg($('contractMsg'), 'bad', d.error || 'Klaida'); return; }
        msg($('contractMsg'), 'ok', 'Įkeltas PDF pašalintas. Grąžinta Storno standartinė sutartis.');
        loadProfile();
      }).finally(function () { $('deletePdfBtn').disabled = false; });
    });
  }

  function init() {
    fetch('/api/health').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (d && d.env === 'test') {
        document.querySelectorAll('.testbox').forEach(function (el) { el.hidden = false; });
      }
    }).catch(function () {});
    if (!getToken()) return showLogin();
    api('/api/partner/me').then(function (me) {
      if (me._status === 200) showApp(me);
      else { setToken(''); showLogin(); }
    });
  }
  init();
})();
