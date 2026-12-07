(() => {
  const $ = (id) => document.getElementById(id);
  const LABELS = ['', '1 / 5 – Prastai', '2 / 5 – Patenkinamai', '3 / 5 – Vidutiniškai', '4 / 5 – Gerai', '5 / 5 – Puikiai'];

  const params = new URLSearchParams(location.search);
  const token = (params.get('t') || '').trim();
  let selectedRating = 0;

  function showError(msg) {
    $('rev-loading').hidden = true;
    $('rev-form').hidden = true;
    $('rev-done').hidden = true;
    $('rev-error-msg').textContent = msg;
    $('rev-error').hidden = false;
  }

  function setRating(n) {
    selectedRating = n;
    document.querySelectorAll('#star-picker .star-btn').forEach((btn) => {
      const val = Number(btn.dataset.rating);
      const active = val <= n;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(val === n));
    });
    $('star-label').textContent = LABELS[n] || 'Nepasirinkta';
  }

  document.querySelectorAll('#star-picker .star-btn').forEach((btn) => {
    btn.addEventListener('click', () => setRating(Number(btn.dataset.rating)));
  });

  document.querySelectorAll('input[name="rev-anon"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      const isCustom = radio.value === '0' && radio.checked;
      $('rev-custom-wrap').hidden = !isCustom;
      if (isCustom) $('rev-author-label').focus();
    });
  });

  async function init() {
    if (!token) {
      showError('Atsiliepimo nuoroda neteisinga arba nepilna. Atsiliepimus galima pateikti tik per el. paštu gautą vienkartinę nuorodą.');
      return;
    }
    try {
      const res = await fetch(`/api/reviews?t=${encodeURIComponent(token)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.valid) {
        showError(data.error || 'Atsiliepimo nuoroda negalioja.');
        return;
      }
      if (data.kind === 'partner') {
        $('rev-eyebrow').textContent = 'Patvirtinto kliento atsiliepimas apie buhalterį';
        $('rev-title').textContent = `Įvertinkite bendradarbiavimą su ${data.partnerName || 'buhalteriu'}`;
        $('rev-subtitle').textContent = data.number
          ? `Sutartis Nr. ${data.number}. Jūsų įvertinimas padės kitiems verslams pasirinkti patikimą buhalterį.`
          : 'Jūsų įvertinimas padės kitiems verslams pasirinkti patikimą buhalterį.';
      } else {
        $('rev-eyebrow').textContent = 'Patvirtinto kliento atsiliepimas apie Storno';
        $('rev-title').textContent = 'Kaip vertinate Storno platformą?';
        $('rev-subtitle').textContent = data.number
          ? `Sutartis Nr. ${data.number}. Įvertinkite skaičiuoklės aiškumą, buhalterių palyginimą ir pasirašymo el. parašu patogumą.`
          : 'Įvertinkite Storno skaičiuoklės aiškumą ir sutarties pasirašymo patogumą.';
      }
      const defLabel = data.legalForm ? `Patvirtintas klientas (${data.legalForm})` : 'Patvirtintas klientas';
      $('rev-default-label').textContent = defLabel;
      $('rev-loading').hidden = true;
      $('rev-form').hidden = false;
    } catch {
      showError('Nepavyko patikrinti nuorodos. Pabandykite dar kartą vėliau.');
    }
  }

  $('rev-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('rev-form-err');
    errEl.hidden = true;
    errEl.textContent = '';

    if (selectedRating < 1 || selectedRating > 5) {
      errEl.textContent = 'Pasirinkite įvertinimą nuo 1 iki 5 žvaigždučių.';
      errEl.hidden = false;
      return;
    }
    if (!$('rev-consent').checked) {
      errEl.textContent = 'Pažymėkite sutikimą publikuoti atsiliepimą.';
      errEl.hidden = false;
      return;
    }

    const anonChecked = document.querySelector('input[name="rev-anon"]:checked');
    const anonymous = !anonChecked || anonChecked.value !== '0';
    const authorLabel = anonymous ? '' : $('rev-author-label').value.trim();

    const btn = $('rev-submit');
    btn.disabled = true;
    btn.textContent = 'Siunčiama…';
    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          rating: selectedRating,
          comment: $('rev-comment').value.trim(),
          anonymous,
          authorLabel,
          consent: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        errEl.textContent = data.error || 'Nepavyko išsaugoti atsiliepimo.';
        errEl.hidden = false;
        btn.disabled = false;
        btn.textContent = 'Pateikti atsiliepimą';
        return;
      }
      $('rev-form').hidden = true;
      $('rev-done-msg').textContent = `Jūsų ${data.rating}/5 įvertinimas išsaugotas (rodomas kaip „${data.authorLabel}“). Jei ateityje norėsite jį pašalinti, parašykite adresu info@storno.lt.`;
      $('rev-done').hidden = false;
    } catch {
      errEl.textContent = 'Ryšio klaida. Pabandykite dar kartą.';
      errEl.hidden = false;
      btn.disabled = false;
      btn.textContent = 'Pateikti atsiliepimą';
    }
  });

  init();
})();
