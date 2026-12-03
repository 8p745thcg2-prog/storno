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

  function setMode(mode) {
    $('tabLogin').classList.toggle('active', mode === 'login');
    $('tabRegister').classList.toggle('active', mode === 'register');
    $('loginForm').hidden = mode !== 'login';
    $('registerForm').hidden = mode !== 'register';
    $('codeForm').hidden = true;
    $('authMsg').className = 'msg';
  }

  if ($('tabLogin')) $('tabLogin').addEventListener('click', function () { setMode('login'); });
  if ($('tabRegister')) $('tabRegister').addEventListener('click', function () { setMode('register'); });

  if ($('loginForm')) {
    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      currentEmail = $('loginEmail').value.trim();
      $('loginBtn').disabled = true;
      api('/api/partner/login', { email: currentEmail, turnstile: tsToken($('loginForm')) }).then(function (d) {
        tsReset($('loginForm'));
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
      currentEmail = f.elements.email.value.trim();
      var contractRadio = f.querySelector('input[name="contractMode"]:checked');
      $('registerBtn').disabled = true;
      api('/api/partner/register', {
        email: currentEmail,
        name: f.elements.name.value.trim(),
        legalForm: f.elements.legalForm.value,
        companyCode: f.elements.companyCode.value.trim(),
        phone: f.elements.phone.value.trim(),
        representative: f.elements.representative.value.trim(),
        contractMode: contractRadio ? contractRadio.value : 'standard',
        termsAccepted: !!(f.elements.termsAccepted && f.elements.termsAccepted.checked),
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
