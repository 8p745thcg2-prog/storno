(function () {
  var form = document.getElementById('f');
  var F = function (n) { return form.elements[n]; };
  var data = null;
  try { data = JSON.parse(sessionStorage.getItem('storno-sign') || 'null'); } catch (e) { data = null; }

  function msg(el, kind, text) { el.className = 'msg ' + kind; el.textContent = text; }
  function eur(n) { return Number(n).toFixed(2).replace('.', ',') + ' €'; }
  function add(dl, k, v) { var dt = document.createElement('dt'); dt.textContent = k; var dd = document.createElement('dd'); dd.textContent = v || '–'; dl.appendChild(dt); dl.appendChild(dd); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  var positionSelect = document.getElementById('position-select');
  var positionOther = document.getElementById('position-other');
  var positionOtherWrap = document.getElementById('position-other-wrap');
  function syncPosition() { F('position').value = positionSelect.value === 'Kita' ? positionOther.value.trim() : positionSelect.value; }
  positionSelect.addEventListener('change', function () { positionOtherWrap.classList.toggle('hidden', positionSelect.value !== 'Kita'); syncPosition(); clearFieldError('position'); refreshPreview(); });
  positionOther.addEventListener('input', function () { syncPosition(); clearFieldError('position'); refreshPreview(); });

  function fieldInput(name) { return (name === 'position' ? positionSelect : form.elements[name]); }
  function markFieldError(name, text) { var el = fieldInput(name); if (el) el.classList.add('invalid'); var errEl = form.querySelector('[data-for=' + name + ']'); if (errEl) errEl.textContent = text; }
  function clearFieldError(name) { var el = fieldInput(name); if (el) el.classList.remove('invalid'); var errEl = form.querySelector('[data-for=' + name + ']'); if (errEl) errEl.textContent = ''; }
  function clearAllFieldErrors() { form.querySelectorAll('.err').forEach(function (x) { x.textContent = ''; }); form.querySelectorAll('.invalid').forEach(function (x) { x.classList.remove('invalid'); }); }

  function validateClientFields() {
    clearAllFieldErrors();
    var ok = true;
    if (!/^\d{6,11}$/.test(F('code').value.trim())) { markFieldError('code', 'Įmonės kodas (9 sk.) arba IV pažymos numeris.'); ok = false; }
    if (!F('name').value.trim()) { markFieldError('name', 'Nurodykite įmonės pavadinimą arba vardą, pavardę.'); ok = false; }
    if (!F('address').value.trim()) { markFieldError('address', 'Nurodykite buveinės / veiklos adresą.'); ok = false; }
    if (!F('representative').value.trim()) { markFieldError('representative', 'Nurodykite pasirašančio asmens vardą ir pavardę.'); ok = false; }
    if (!F('position').value.trim()) { markFieldError('position', 'Nurodykite pareigas.'); ok = false; }
    return ok;
  }
  function validateSignFields() {
    var ok = validateClientFields();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(F('email').value.trim())) { markFieldError('email', 'Nurodykite galiojantį el. paštą.'); ok = false; }
    if (!F('fullName').value.trim()) { markFieldError('fullName', 'Įrašykite vardą ir pavardę parašui.'); ok = false; }
    if (!F('consent').checked) { markFieldError('consent', 'Patvirtinkite sutikimą su sutarties sąlygomis.'); ok = false; }
    return ok;
  }

  function refreshPreview() {
    var box = document.getElementById('contractPreview');
    if (!box.classList.contains('show')) return;
    box.innerHTML = buildPreview();
  }
  function buildPreview() {
    if (!data || !data.providerName) return '';
    var isCustom = data.contractMode === 'custom_pdf';
    var parties = '' +
      '<h4>1. Šalys ir paslaugų apimtis</h4><p><strong>Klientas:</strong> ' + esc(F('name').value || '[pavadinimas]') + ', kodas / IV pažyma ' + esc(F('code').value || '[kodas]') +
      (F('vat').value.trim() ? ', PVM kodas ' + esc(F('vat').value.trim()) : '') + ', adresas: ' + esc(F('address').value || '[adresas]') + '.<br>' +
      'Atstovas: ' + esc(F('representative').value || '[vardas ir pavardė]') + ', pareigos: ' + esc(F('position').value || '[pareigos]') + ', veikia pagal ' + esc(F('basis').value) + '.<br>' +
      '<strong>Paslaugų teikėjas (buhalteris):</strong> ' + esc(data.providerName) + ' (' + (isCustom ? 'Buhalterio PDF + Storno užsakymo priedas' : 'Storno standartinė sutartis') + ').</p>';
    var rest = data.contractHtml || '';
    var idx = rest.indexOf('<h4>2.');
    if (idx !== -1) {
      rest = rest.slice(idx);
    } else {
      var s = data.summary || {};
      rest = '<h4>2. Kaina ir apimtis</h4><p>Apskaičiuota suma: <strong>' + eur(data.priceEur) + ' / mėn. be PVM</strong>. Veiklos forma: ' + esc(s.legalForm) + ', darbuotojai: ' + esc(s.employees) + ', sąskaitos: ' + esc(s.invoices) + '.</p>' +
        '<h4>7. Platformos vaidmuo</h4><p>Platforma Storno (Viktorija Andrulytė, IV pažyma Nr. 1455349, info@storno.lt) nėra šios buhalterinių paslaugų sutarties šalis.</p>';
    }
    return parties + rest;
  }

  document.getElementById('previewBtn').addEventListener('click', function () {
    validateClientFields();
    var box = document.getElementById('contractPreview');
    box.classList.add('show');
    box.innerHTML = buildPreview();
  });

  form.querySelectorAll('input[name], select[name]').forEach(function (el) {
    el.addEventListener('input', function () { clearFieldError(el.name); refreshPreview(); });
    el.addEventListener('change', function () { clearFieldError(el.name); refreshPreview(); });
  });

  var choice = document.getElementById('choice');
  if (!data || !data.providerName) {
    document.getElementById('nochoice').hidden = false;
    document.getElementById('signBtn').disabled = true;
  } else {
    var contractLabel = data.contractMode === 'custom_pdf'
      ? 'Buhalterio sutartis ir Priedas Nr. 1'
      : 'Standartinė paslaugų sutartis';
    add(choice, 'Pasirinktas buhalteris', data.providerName);
    add(choice, 'Sutarties tipas', contractLabel);
    add(choice, 'Apskaičiuota kaina', eur(data.priceEur) + ' / mėn. be PVM');
    add(choice, 'Veiklos forma', data.summary && data.summary.legalForm);
    add(choice, 'Situacija', data.summary && data.summary.situation);
    add(choice, 'Darbuotojai', data.summary && String(data.summary.employees ?? '0'));
    add(choice, 'Sąskaitos per mėn.', data.summary && String(data.summary.invoices ?? '0'));
    if (data.summary && data.summary.startDate) add(choice, 'Paslaugų pradžia', data.summary.startDate);
    if (data.contractMode === 'custom_pdf' && data.partnerId && data.hasTemplatePdf) {
      var tplNote = document.getElementById('customTemplateLink');
      if (tplNote) {
        tplNote.hidden = false;
        tplNote.href = '/api/providers/' + encodeURIComponent(data.partnerId) + '/contract-template';
      }
    }
  }

  function lookup() {
    var code = F('code').value.trim(), vat = F('vat').value.replace(/\s/g, '');
    var out = document.getElementById('lookupMsg');
    if (!/^\d{9}$/.test(code)) { msg(out, 'bad', 'JAR paieškai įveskite 9 skaitmenų įmonės kodą (IV pažymą įrašykite ranka).'); return; }
    msg(out, 'warn', 'Ieškoma registre...');
    fetch('/api/company?code=' + encodeURIComponent(code) + (vat ? '&vat=' + encodeURIComponent(vat) : ''))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.error) { msg(out, 'bad', d.error); return; }
        if (!d.found) { msg(out, 'warn', 'Įmonė registre nerasta. Įveskite duomenis ranka.'); return; }
        if (d.name) F('name').value = d.legalFormShort && d.name.indexOf(d.legalFormShort) === -1 ? d.legalFormShort + ' „' + d.name + '“' : d.name;
        if (d.address) F('address').value = d.address;
        if (d.vatCode) F('vat').value = d.vatCode;
        msg(out, d.active === false ? 'bad' : 'ok', d.active === false ? 'Dėmesio: įmonė išregistruota.' : 'Duomenys užpildyti iš registro.' + (d.address ? '' : ' Adresą įveskite ranka.'));
      })
      .catch(function () { msg(out, 'warn', 'Registras šiuo metu nepasiekiamas. Įveskite duomenis ranka.'); });
  }
  document.getElementById('lookup').addEventListener('click', lookup);
  F('code').addEventListener('change', function () { if (/^\d{9}$/.test(this.value.trim())) lookup(); });
  F('code').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); lookup(); } });

  function showDone(number, url) {
    sessionStorage.removeItem('storno-sign');
    document.getElementById('form-area').hidden = true;
    document.getElementById('qes').hidden = true;
    document.getElementById('doneText').textContent = 'Sutartis su ' + data.providerName + ' pasirašyta ir saugiai išsaugota Storno platformoje.';
    document.getElementById('doneNumber').textContent = number;
    document.getElementById('doneLink').href = url;
    document.getElementById('done').hidden = false;
    window.scrollTo(0, 0);
  }

  function startQes(d) {
    if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
    document.getElementById('form-area').hidden = true;
    document.getElementById('qes').hidden = false;
    document.getElementById('qesFrame').src = d.signUrl;
    window.scrollTo(0, 0);
    var tries = 0;
    (function poll() {
      fetch('/api/sign/status?t=' + encodeURIComponent(d.statusToken), { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (s) {
          if (s.signed) return showDone(s.number, s.downloadUrl);
          if (++tries > 400) { msg(document.getElementById('qesMsg'), 'bad', 'Parašo laukimo laikas baigėsi. Pradėkite iš naujo.'); return; }
          setTimeout(poll, 3000);
        })
        .catch(function () { setTimeout(poll, 5000); });
    })();
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!validateSignFields()) {
      var firstInvalid = form.querySelector('.invalid');
      if (firstInvalid) firstInvalid.focus();
      return;
    }
    var client = {};
    ['name', 'code', 'vat', 'address', 'representative', 'position', 'basis', 'email', 'phone'].forEach(function (k) { client[k] = F(k) ? F(k).value : ''; });
    var body = {
      partnerId: data.partnerId || null,
      providerName: data.providerName,
      contractMode: data.contractMode || 'standard',
      priceEur: data.priceEur,
      annualEur: data.annualEur || 0,
      quoteInput: data.quoteInput || null,
      summary: data.summary,
      client: client,
      signature: { fullName: F('fullName').value.trim(), consent: F('consent').checked },
      turnstile: (form.querySelector('[name="cf-turnstile-response"]') || {}).value || '',
    };
    var btn = document.getElementById('signBtn');
    btn.disabled = true;
    msg(document.getElementById('signMsg'), 'warn', 'Generuojama sutartis ir ruošiamas el. parašas...');
    fetch('/api/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { return { s: r.status, d: d }; }); })
      .then(function (x) {
        if (x.s !== 201) {
          var w = form.querySelector('.cf-turnstile'); if (window.turnstile && w) try { window.turnstile.reset(w); } catch (er) {}
          msg(document.getElementById('signMsg'), 'bad', x.d.error || 'Klaida');
          if (x.d.fields) Object.keys(x.d.fields).forEach(function (k) { var el = form.querySelector('[data-for=' + k + ']'); if (el) el.textContent = x.d.fields[k]; });
          btn.disabled = false;
          return;
        }
        if (x.d.signUrl) { startQes(x.d); return; }
        showDone(x.d.number, x.d.downloadUrl);
      })
      .catch(function () { msg(document.getElementById('signMsg'), 'bad', 'Nepavyko susisiekti su serveriu.'); btn.disabled = false; });
  });
})();
