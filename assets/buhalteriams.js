// Buhalterių prisijungimas ir registracija vienkartiniu 6 skaitmenų kodu per Resend (be slapukų – Bearer žetonas).
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var currentEmail = '';

  var promoEl = $('earlyPromoBanner');
  if (promoEl && Date.now() > Date.parse('2026-12-31T21:59:59.999Z')) {
    promoEl.hidden = true;
  }

  // Fiksuoja el. laiško nuorodos (?r=...) paspaudimą ir išvalo parametrą iš adreso juostos.
  try {
    var params = new URLSearchParams(window.location.search);
    var ref = (params.get('r') || '').trim();
    if (/^[a-zA-Z0-9_-]{1,120}$/.test(ref)) {
      fetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ r: ref }),
        keepalive: true,
      }).catch(function () {});
      params.delete('r');
      var cleanUrl = window.location.pathname + (params.toString() ? '?' + params.toString() : '') + window.location.hash;
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, '', cleanUrl);
      }
    }
  } catch (e) {}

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
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!d || typeof d !== 'object') d = {};
        d._status = r.status;
        return d;
      });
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

  var justRegistered = false;

  if ($('tabLogin')) $('tabLogin').addEventListener('click', function () { setMode('login'); });
  if ($('tabRegister')) $('tabRegister').addEventListener('click', function () { setMode('register'); });
  if (new URLSearchParams(location.search).get('mode') === 'login') setMode('login');
  bindClearOnInput($('loginForm'));
  bindClearOnInput($('registerForm'));

  if ($('loginForm')) {
    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = $('loginForm');
      clearErrors(f);
      currentEmail = $('loginEmail').value.trim();
      justRegistered = false;
      if (!currentEmail || !EMAIL_RE.test(currentEmail)) {
        setFieldError($('loginEmail'), !currentEmail ? 'Įrašykite el. pašto adresą.' : 'Neteisingas el. pašto formatas.');
        msg($('authMsg'), 'bad', 'Patikrinkite pažymėtus laukus.');
        $('loginEmail').focus();
        return;
      }
      var btn = $('loginBtn');
      var origText = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Siunčiamas kodas...';
      api('/api/partner/login', { email: currentEmail, turnstile: tsToken(f) }).then(function (d) {
        tsReset(f);
        if (d._status !== 200) {
          msg($('authMsg'), 'bad', d.error || 'Nepavyko išsiųsti kodo');
          $('authMsg').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return;
        }
        msg($('authMsg'), 'ok', d.message + (d.devCode ? ' (Testinis kodas: ' + d.devCode + ')' : ''));
        $('codeForm').hidden = false;
        $('codeForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        $('otpCode').focus();
      }).catch(function () {
        msg($('authMsg'), 'bad', 'Nepavyko susisiekti su serveriu. Pabandykite dar kartą.');
      }).finally(function () {
        btn.disabled = false;
        btn.textContent = origText;
      });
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
      currentEmail = f.elements.email.value.trim();
      var termsOk = !!(f.elements.termsAccepted && f.elements.termsAccepted.checked);

      if (!currentEmail) fail(f.elements.email, 'Įrašykite darbo el. pašto adresą.');
      else if (!EMAIL_RE.test(currentEmail)) fail(f.elements.email, 'Neteisingas el. pašto formatas.');
      if (!termsOk) fail(f.elements.termsAccepted, 'Pažymėkite sutikimą su taisyklėmis ir privatumo politika.');

      if (firstBad) {
        msg($('authMsg'), 'bad', 'Patikrinkite pažymėtus laukus.');
        firstBad.scrollIntoView({ behavior: 'smooth', block: 'center' });
        firstBad.focus();
        return;
      }

      var btn = $('registerBtn');
      var origText = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Siunčiamas kodas...';
      api('/api/partner/register', {
        email: currentEmail,
        termsAccepted: termsOk,
        turnstile: tsToken(f),
      }).then(function (d) {
        tsReset(f);
        if (d._status !== 200 && d._status !== 201) {
          msg($('authMsg'), 'bad', d.error || 'Registracijos klaida');
          $('authMsg').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return;
        }
        justRegistered = !!d.created;
        msg($('authMsg'), 'ok', d.message + (d.devCode ? ' (Testinis kodas: ' + d.devCode + ')' : ''));
        $('codeForm').hidden = false;
        $('codeForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        $('otpCode').focus();
      }).catch(function () {
        msg($('authMsg'), 'bad', 'Nepavyko susisiekti su serveriu. Pabandykite dar kartą.');
      }).finally(function () {
        btn.disabled = false;
        btn.textContent = origText;
      });
    });
  }

  if ($('codeForm')) {
    $('codeForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = $('verifyBtn');
      var origText = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Tikrinama...';
      api('/api/partner/verify', { email: currentEmail, code: $('otpCode').value.trim() }).then(function (d) {
        if (d._status !== 200 || !d.token) { msg($('authMsg'), 'bad', d.error || 'Neteisingas kodas'); return; }
        try { localStorage.setItem("storno_partner_token", d.token); } catch (err) {}
        location.href = justRegistered ? 'partneris.html?tab=profile' : 'partneris.html';
      }).catch(function () {
        msg($('authMsg'), 'bad', 'Nepavyko susisiekti su serveriu. Pabandykite dar kartą.');
      }).finally(function () {
        btn.disabled = false;
        btn.textContent = origText;
      });
    });
  }
})();
