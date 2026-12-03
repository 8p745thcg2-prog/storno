// „Turite pastabų?“ – lengvas atsiliepimų valdiklis puslapio apačioje dešinėje (be slapukų).
(function () {
  if (document.getElementById('storno-fb-wrap')) return;

  var wrap = document.createElement('div');
  wrap.id = 'storno-fb-wrap';
  wrap.className = 'fb-wrap';

  var panel = document.createElement('div');
  panel.id = 'storno-fb-panel';
  panel.className = 'fb-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'storno-fb-title');
  panel.hidden = true;
  panel.innerHTML =
    '<div class="fb-head">' +
      '<strong id="storno-fb-title">Turite pastabų apie svetainę?</strong>' +
      '<button type="button" class="fb-close" aria-label="Uždaryti">&times;</button>' +
    '</div>' +
    '<form class="fb-form" novalidate>' +
      '<label class="fb-label">Pastaba ar pasiūlymas' +
        '<textarea name="message" rows="3" maxlength="2000" required placeholder="Parašykite, ką galėtume pagerinti arba kokią klaidą pastebėjote..."></textarea>' +
      '</label>' +
      '<label class="fb-label">El. paštas (nebūtina)' +
        '<input name="email" type="email" maxlength="120" placeholder="Jei norite atsakymo">' +
      '</label>' +
      '<input name="website" type="text" tabindex="-1" autocomplete="off" class="fb-hp" aria-hidden="true">' +
      '<div class="fb-actions">' +
        '<button type="submit" class="btn accent sm fb-submit">Siųsti pastabą</button>' +
      '</div>' +
      '<div class="fb-msg" aria-live="polite"></div>' +
    '</form>';

  var fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'fb-fab';
  fab.setAttribute('aria-expanded', 'false');
  fab.setAttribute('aria-controls', 'storno-fb-panel');
  fab.textContent = 'Turite pastabų?';

  wrap.appendChild(panel);
  wrap.appendChild(fab);
  document.body.appendChild(wrap);

  var form = panel.querySelector('form');
  var msgEl = panel.querySelector('.fb-msg');
  var closeBtn = panel.querySelector('.fb-close');
  var submitBtn = panel.querySelector('.fb-submit');

  function setOpen(open) {
    panel.hidden = !open;
    fab.setAttribute('aria-expanded', String(open));
    if (open) {
      var ta = form.elements.message;
      if (ta) setTimeout(function () { ta.focus(); }, 30);
    }
  }

  fab.addEventListener('click', function () { setOpen(panel.hidden); });
  closeBtn.addEventListener('click', function () { setOpen(false); fab.focus(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !panel.hidden) { setOpen(false); fab.focus(); }
  });
  document.addEventListener('click', function (e) {
    if (!panel.hidden && !wrap.contains(e.target)) setOpen(false);
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var message = String(form.elements.message.value || '').trim();
    var email = String(form.elements.email.value || '').trim();
    var website = String(form.elements.website.value || '').trim();
    msgEl.className = 'fb-msg';
    if (message.length < 3) {
      msgEl.className = 'fb-msg bad';
      msgEl.textContent = 'Parašykite bent kelis žodžius.';
      form.elements.message.focus();
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      msgEl.className = 'fb-msg bad';
      msgEl.textContent = 'Patikrinkite el. pašto adresą.';
      form.elements.email.focus();
      return;
    }
    submitBtn.disabled = true;
    msgEl.textContent = 'Siunčiama...';
    fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message, email: email, website: website, page: location.pathname }),
    })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        if (!res.ok) {
          msgEl.className = 'fb-msg bad';
          msgEl.textContent = (res.d && res.d.error) || 'Nepavyko išsiųsti. Bandykite dar kartą.';
          submitBtn.disabled = false;
          return;
        }
        form.reset();
        msgEl.className = 'fb-msg ok';
        msgEl.textContent = 'Ačiū! Jūsų pastaba gauta.';
        submitBtn.disabled = false;
      })
      .catch(function () {
        msgEl.className = 'fb-msg bad';
        msgEl.textContent = 'Nepavyko susisiekti su serveriu.';
        submitBtn.disabled = false;
      });
  });
})();
