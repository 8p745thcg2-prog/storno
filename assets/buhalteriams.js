// Buhalterių prisijungimas ir registracija vienkartiniu 6 skaitmenų kodu per Resend (be slapukų – Bearer žetonas).
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var currentEmail = '';

  function tsToken(form) {
    var i = form.querySelector('[name="cf-turnstile-response"]');
    return i ? i.value : '';
  }
  function tsReset(form) {
    var w = form.querySelector('.cf-turnstile');
    if (window.turnstile && w) try { window.turnstile.reset(w); } catch (e) {}
  }
  function msg(el, kind, text) {
    el.className = 'msg ' + kind;
    el.textContent = text;
  }
  function api(path, body) {
    return fetch(path, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { d._status = r.status; return d; });
    });
  }

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function clearErrors(form) {
    if (!form) return;
    form.querySelectorAll('.has-error').forEach(function (el) { el.classList.remove('has-error'); });
    form.querySelectorAll('.field-error').forEach(function (el) { el.remove(); });
  }
  function setFieldError(input, text) {
    if (!input) return;
    var wrap = input.closest('.field') || input.closest('.checkbox-row') || input.parentElement;
    if (!wrap) return;
    wrap.classList.add('has-error');
    var err = document.createElement('span');
    err.className = 'field-error';
    err.textContent = text;
    if (wrap.classList.contains('checkbox-row')) {
      wrap.insertAdjacentElement('afterend', err);
    } else {
      wrap.appendChild(err);
    }
  }
  function bindClearOnInput(form) {
    if (!form) return;
    form.addEventListener('input', function (e) {
      var wrap = e.target && (e.target.closest('.field') || e.target.closest('.checkbox-row'));
      if (!wrap) return;
      wrap.classList.remove('has-error');
      var next = wrap.classList.contains('checkbox-row') ? wrap.nextElementSibling : wrap.querySelector('.field-error');
      if (next && next.classList.contains('field-error')) next.remove();
    });
    form.addEventListener('change', function (e) {
      var wrap = e.target && (e.target.closest('.field') || e.target.closest('.checkbox-row'));
      if (!wrap) return;
      wrap.classList.remove('has-error');
      var next = wrap.classList.contains('checkbox-row') ? wrap.nextElementSibling : wrap.querySelector('.field-error');
      if (next && next.classList.contains('field-error')) next.remove();
    });
  }

  function setMode(mode) {
    $('tabLogin').classList.toggle('active', mode === 'login');
    $('tabRegister').classList.toggle('active', mode === 'register');
    $('loginForm').hidden = mode !== 'login';
    $('registerForm').hidden = mode !== 'register';
    $('codeForm').hidden = true;
    $('authMsg').className = 'msg';
    clearErrors($('loginForm'));
    clearErrors($('registerForm'));
  }

  if ($('tabLogin')) $('tabLogin').addEventListener('click', function () { setMode('login'); });
  if ($('tabRegister')) $('tabRegister').addEventListener('click', function () { setMode('register'); });
  bindClearOnInput($('loginForm'));
  bindClearOnInput($('registerForm'));

  if ($('loginForm')) {
    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = $('loginForm');
      clearErrors(f);
      currentEmail = $('loginEmail').value.trim();
      if (!currentEmail || !EMAIL_RE.test(currentEmail)) {
        setFieldError($('loginEmail'), !currentEmail ? 'Įrašykite el. pašto adresą.' : 'Neteisingas el. pašto formatas.');
        msg($('authMsg'), 'bad', 'Patikrinkite pažymėtus laukus.');
        $('loginEmail').focus();
        return;
      }
      $('loginBtn').disabled = true;
      api('/api/partner/login', { email: currentEmail, turnstile: tsToken(f) }).then(function (d) {
        tsReset(f);
        if (d._status !== 200) { msg($('authMsg'), 'bad', d.error || 'Nepavyko išsiųsti kodo'); return; }
        msg($('authMsg'), 'ok', d.message + (d.devCode ? ' (Testinis kodas: ' + d.devCode + ')' : ''));
        $('codeForm').hidden = false;
        $('otpCode').focus();
      }).finally(function () { $('loginBtn').disabled = false; });
    });
  }

  if ($('registerForm')) {
    $('registerForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = $('registerForm');
      clearErrors(f);
      var firstBad = null;
      function fail(input, text) {
        setFieldError(input, text);
        if (!firstBad) firstBad = input;
      }
      var nameVal = f.elements.name.value.trim();
      var codeVal = f.elements.companyCode.value.trim();
      var repVal = f.elements.representative.value.trim();
      currentEmail = f.elements.email.value.trim();
      var termsOk = !!(f.elements.termsAccepted && f.elements.termsAccepted.checked);

      if (!nameVal) fail(f.elements.name, 'Įrašykite buhalterio vardą arba įmonės pavadinimą.');
      if (!codeVal) fail(f.elements.companyCode, 'Įrašykite įmonės kodą arba IV pažymos Nr.');
      if (!repVal) fail(f.elements.representative, 'Įrašykite atstovo vardą ir pavardę.');
      if (!currentEmail) fail(f.elements.email, 'Įrašykite darbo el. pašto adresą.');
      else if (!EMAIL_RE.test(currentEmail)) fail(f.elements.email, 'Neteisingas el. pašto formatas.');
      if (!termsOk) fail(f.elements.termsAccepted, 'Pažymėkite sutikimą su taisyklėmis ir privatumo politika.');

      if (firstBad) {
        msg($('authMsg'), 'bad', 'Užpildykite visus privalomus laukus.');
        firstBad.scrollIntoView({ behavior: 'smooth', block: 'center' });
        firstBad.focus();
        return;
      }

      var contractRadio = f.querySelector('input[name="contractMode"]:checked');
      $('registerBtn').disabled = true;
      api('/api/partner/register', {
        email: currentEmail,
        name: nameVal,
        legalForm: f.elements.legalForm.value,
        companyCode: codeVal,
        phone: f.elements.phone.value.trim(),
        representative: repVal,
        contractMode: contractRadio ? contractRadio.value : 'standard',
        termsAccepted: termsOk,
        turnstile: tsToken(f),
      }).then(function (d) {
        tsReset(f);
        if (d._status !== 200 && d._status !== 201) { msg($('authMsg'), 'bad', d.error || 'Registracijos klaida'); return; }
        msg($('authMsg'), 'ok', d.message + (d.devCode ? ' (Testinis kodas: ' + d.devCode + ')' : ''));
        $('codeForm').hidden = false;
        $('otpCode').focus();
      }).finally(function () { $('registerBtn').disabled = false; });
    });
  }

  if ($('codeForm')) {
    $('codeForm').addEventListener('submit', function (e) {
      e.preventDefault();
      $('verifyBtn').disabled = true;
      api('/api/partner/verify', { email: currentEmail, code: $('otpCode').value.trim() }).then(function (d) {
        if (d._status !== 200 || !d.token) { msg($('authMsg'), 'bad', d.error || 'Neteisingas kodas'); return; }
        try { sessionStorage.setItem('storno_partner_token', d.token); } catch (err) {}
        location.href = 'partneris.html';
      }).finally(function () { $('verifyBtn').disabled = false; });
    });
  }
})();
