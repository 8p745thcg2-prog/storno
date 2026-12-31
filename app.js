// ============================================================================
// Storno – skaičiuoklės, 4 stulpelių buhalterių palyginimo ir sutarties peržiūros logika
// ============================================================================
// Kai užsakovė pateiks galutinius skaičiuoklės kintamuosius, atnaujinkite
// functions/_lib/pricing.js ir žemiau esančią quoteData() / quote() funkciją.

(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = (n) => new Intl.NumberFormat('lt-LT', { style: 'currency', currency: 'EUR' }).format(n);
  const amount = (id) => Math.max(0, Number(($(id) && $(id).value) || 0));
  const yes = (id) => {
    const el = $(id);
    if (!el) return false;
    return el.type === 'checkbox' ? el.checked : el.value === 'yes';
  };

  let providers = [];
  let selected = 0;
  let selectedProviderId = null;
  let hasQuote = false;
  let hasLiveInput = false;

  const historyOnly = () => false;
  const hasPast = () => $('situation').value === 'backlog';
  const historicalYears = () => 1;

  function calculateCommissionEur(monthlyFee) {
    const n = Number(monthlyFee);
    if (!Number.isFinite(n) || n <= 0) return 50;
    return Math.round(Math.min(200, Math.max(50, n)) * 100) / 100;
  }

  function baseFormKey(legalForm, vatStatus) {
    const isVat = vatStatus === 'Taip';
    const f = String(legalForm || '').toLowerCase();
    if (f.includes('individuali')) return isVat ? 'iv_vat' : 'iv_no_vat';
    if (f === 'mb') return isVat ? 'mb_vat' : 'mb_no_vat';
    if (f === 'uab') return isVat ? 'uab_vat' : 'uab_no_vat';
    if (f === 'iį' || f === 'ii') return isVat ? 'ii_vat' : 'ii_no_vat';
    if (f === 'všį' || f === 'vsi') return isVat ? 'vsi_vat' : 'vsi_no_vat';
    return null;
  }

  function normalizeProvider(p, idx) {
    const pr = p.pricing || {};
    const rates = pr.rates || {};
    // Numatytosios reikšmės sutampa su functions/_lib/pricing.js (STORNO_CALCULATOR_VARIABLES),
    // kad klientas ekrane matytų tą pačią kainą, kurią serveris įrašys į sutartį.
    const inc = pr.included || {};
    const ann = pr.annual || { included: false };
    const optRate = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const normForm = (raw) => {
      const s = String(raw || '').trim();
      if (!s) return '';
      const low = s.toLowerCase().replace(/\s+/g, ' ');
      if (low === 'iv' || low === 'idv' || low.startsWith('individuali veikla')) return 'Individuali veikla';
      if (low === 'mb' || low.startsWith('mažoji bendrija') || low.startsWith('mazoji bendrija')) return 'MB';
      if (low === 'uab' || low.startsWith('uždaroji akcinė') || low.startsWith('uzdaroji akcine')) return 'UAB';
      if (low === 'iį' || low === 'ii' || low.startsWith('individuali įmon') || low.startsWith('individuali imon')) return 'IĮ';
      if (low === 'všį' || low === 'vsi' || low.startsWith('viešoji įstaiga') || low.startsWith('viesoji istaiga')) return 'VšĮ';
      return s;
    };
    const normForms = Array.isArray(p.legalForms) ? [...new Set(p.legalForms.map(normForm).filter(Boolean))] : [];
    const serves = (formName) => !normForms.length || normForms.includes(formName);
    const rawBf = (pr.baseByForm && typeof pr.baseByForm === 'object') ? pr.baseByForm : {};
    const bf = {};
    [
      ['Individuali veikla', 'iv'],
      ['MB', 'mb'],
      ['UAB', 'uab'],
      ['IĮ', 'ii'],
      ['VšĮ', 'vsi'],
    ].forEach(([formName, k]) => {
      if (!serves(formName)) {
        bf[`${k}_no_vat`] = null;
        bf[`${k}_vat`] = null;
      } else {
        bf[`${k}_no_vat`] = optRate(rawBf[`${k}_no_vat`]);
        bf[`${k}_vat`] = optRate(rawBf[`${k}_vat`]);
      }
    });
    const servesIv = serves('Individuali veikla');
    const servesMb = serves('MB');
    const servesCo = ['MB', 'UAB', 'IĮ', 'VšĮ'].some(serves);
    return {
      ...p,
      id: p.id || `storno-cat-${idx + 1}`,
      contractMode: p.contractMode === 'custom_pdf' ? 'custom_pdf' : 'standard',
      software: Array.isArray(p.software) ? p.software : [],
      legalForms: normForms,
      features: Array.isArray(p.features) ? p.features : [],
      pricing: {
        model: pr.model === 'itemized' ? 'itemized' : 'package',
        includedMode: pr.includedMode === 'combined' ? 'combined' : 'split',
        vatMode: pr.vatMode === 'percent' || pr.vatMode === 'by_form' ? pr.vatMode : 'fixed',
        vatAddon: optRate(pr.vatAddon),
        vatPercent: optRate(pr.vatPercent),
        base: optRate(pr.base),
        minimum: optRate(pr.minimum),
        baseByForm: bf,
        included: {
          purchases: pr.model === 'itemized' ? 0 : Number(inc.purchases ?? (inc.invoices != null ? Math.ceil(Number(inc.invoices) / 2) : 0)),
          sales: pr.model === 'itemized' ? 0 : Number(inc.sales ?? (inc.invoices != null ? Math.floor(Number(inc.invoices) / 2) : 0)),
          invoices: pr.model === 'itemized' ? 0 : Number(inc.invoices ?? 0),
          bank: pr.model === 'itemized' ? 0 : Number(inc.bank ?? 0),
          totalOps: pr.model === 'itemized' ? 0 : Number(inc.totalOps ?? 0),
          employees: pr.model === 'itemized' ? 0 : Number(inc.employees ?? 0),
        },
        rates: {
          purchaseInvoice: optRate(rates.purchaseInvoice ?? rates.invoice ?? pr.invoiceRate),
          saleInvoice: optRate(rates.saleInvoice ?? rates.invoice ?? pr.invoiceRate),
          extraOp: optRate(rates.extraOp),
          invoice: optRate(rates.invoice ?? rates.purchaseInvoice ?? pr.invoiceRate),
          bankImport: optRate(rates.bankImport ?? pr.bankImportRate),
          bankPdf: optRate(rates.bankPdf ?? pr.bankPdfRate),
          employee: optRate(rates.employee ?? pr.employeeRate),
          paidMember: servesMb ? optRate(rates.paidMember) : null,
          hourly: optRate(rates.hourly),
          svs: optRate(rates.svs),
          cash: optRate(rates.cash),
          register: optRate(rates.register),
          asset: optRate(rates.asset),
          vehicle: optRate(rates.vehicle),
          trip: optRate(rates.trip),
          fx: optRate(rates.fx),
          euReport: optRate(rates.euReport),
          oss: optRate(rates.oss),
          intrastat: optRate(rates.intrastat),
          stock: optRate(rates.stock),
          stockSummary: optRate(rates.stockSummary),
          bankPayment: optRate(rates.bankPayment),
          bClass: optRate(rates.bClass),
          access: optRate(rates.access),
          hr: optRate(rates.hr),
          report: optRate(rates.report),
        },
        annual: {
          included: Boolean(ann.included),
          ivBase: servesIv ? optRate(ann.ivBase) : null,
          base: servesCo ? optRate(ann.base) : null,
          zeroBase: optRate(ann.zeroBase),
          member: servesMb ? optRate(ann.member) : null,
          employee: optRate(ann.employee),
          asset: optRate(ann.asset),
          vehicle: optRate(ann.vehicle),
        },
        oneOff: {
          hireFire: optRate(pr.oneOff && pr.oneOff.hireFire),
          interimReport: optRate(pr.oneOff && pr.oneOff.interimReport),
          extraDeclaration: optRate(pr.oneOff && pr.oneOff.extraDeclaration),
          docPrep: optRate(pr.oneOff && pr.oneOff.docPrep),
        },
      },
    };
  }

  const quantityFields = [
    'purchases', 'sales', 'bank', 'employees', 'members', 'paid-members', 'cash',
    'registers', 'assets', 'vehicles', 'trips', 'fx-purchases', 'eu-sales', 'bank-payments', 'b-class', 'access', 'hr-docs', 'reports',
  ];
  let quantityScope = 'monthly';
  const quantityDrafts = { monthly: {}, history: {} };

  function switchQuantityScope() {
    const next = historyOnly() ? 'history' : 'monthly';
    if (next === quantityScope) return;
    for (const id of quantityFields) {
      if (!$(id)) continue;
      quantityDrafts[quantityScope][id] = $(id).value;
      $(id).value = quantityDrafts[next][id] ?? '';
    }
    quantityScope = next;
  }

  function quoteData() {
    return {
      purchases: amount('purchases'),
      sales: amount('sales'),
      invoices: amount('purchases') + amount('sales'),
      bank: amount('bank'),
      employees: amount('employees'),
      cash: yes('has-cash') ? amount('cash') : 0,
      register: yes('has-cash') ? amount('registers') : 0,
      asset: yes('has-assets') ? amount('assets') : 0,
      vehicle: yes('has-vehicles') && $('fuel').value === 'yes' ? amount('vehicles') : 0,
      trip: yes('has-trips') ? amount('trips') : 0,
      fx: yes('has-foreign') ? amount('fx-purchases') : 0,
      euReport: yes('has-foreign') && amount('eu-sales') > 0 ? 1 : 0,
      oss: yes('has-foreign') && $('oss').value === 'yes' ? 1 : 0,
      intrastat: yes('has-foreign') && $('intrastat') && $('intrastat').value === 'yes' ? 1 : 0,
      stock: yes('has-stock') && $('stock').value === 'Reikalinga' ? 1 : 0,
      stockSummary: yes('has-stock') && $('stock').value === 'Suvestinė' ? 1 : 0,
      bankPayment: amount('bank-payments'),
      bClass: yes('has-extra') ? amount('b-class') : 0,
      access: yes('has-extra') ? amount('access') : 0,
      hr: yes('has-extra') ? amount('hr-docs') : 0,
      report: yes('has-extra') ? amount('reports') : 0,
      paidMember: $('type').value === 'MB' && yes('member-payments') ? amount('paid-members') : 0,
      svs: $('vat').value === 'SVS' ? 1 : 0,
    };
  }

  const round2 = (n) => Math.round(Number(n) * 100) / 100;

  function quote(i) {
    const p = providers[i];
    const original = p.pricing;
    const t = historyOnly()
      ? { ...original, model: 'historical', included: { purchases: 0, sales: 0, invoices: 0, bank: 0, totalOps: 0, employees: 0 }, annual: { ...original.annual, included: false } }
      : original;
    const d = quoteData();
    const isVatPercent = !historyOnly() && $('vat').value === 'Taip' && t.vatMode === 'percent';
    const formKey = baseFormKey($('type').value, isVatPercent ? 'Ne' : $('vat').value);
    const basePrice = round2(!historyOnly() && formKey && t.baseByForm[formKey] != null && Number.isFinite(t.baseByForm[formKey])
      ? t.baseByForm[formKey]
      : (t.base ?? 0));

    const baseLabel = historyOnly()
      ? 'Ankstesnio laikotarpio tvarkymo bazinis mokestis'
      : formKey
        ? (isVatPercent
            ? `Bazinis mokestis (${$('type').value})`
            : `Bazinis mokestis (${$('type').value}${$('vat').value === 'Taip' ? ', su PVM' : ', be PVM'})`)
        : (t.model === 'package' ? 'Bazinė plano kaina' : 'Bazinis mokestis');

    const rows = [{ label: baseLabel, value: basePrice }];
    const add = (key, label, rate, included = 0, isOptional = false) => {
      if (rate === null || rate === undefined) return;
      const units = Math.max(0, d[key] - included);
      if (units <= 0) return;
      if (rate > 0) {
        rows.push({ label: `${label} (${units} × ${eur(rate)})`, value: round2(units * rate) });
      } else if (isOptional && rate === 0) {
        rows.push({ label: `${label} (įskaičiuota)`, value: 0 });
      }
    };

    if (t.model === 'package' && t.includedMode === 'combined') {
      const totalOps = d.purchases + d.sales + d.bank;
      const extraOps = Math.max(0, totalOps - (t.included.totalOps || 0));
      if (extraOps > 0 && t.rates.extraOp != null && t.rates.extraOp > 0) {
        rows.push({ label: `Papildomos operacijos virš limito (${extraOps} × ${eur(t.rates.extraOp)})`, value: round2(extraOps * t.rates.extraOp) });
      }
    } else {
      add('purchases', 'Pirkimo sąskaitos', t.rates.purchaseInvoice, t.included.purchases);
      add('sales', 'Pardavimo sąskaitos', t.rates.saleInvoice, t.included.sales);
      add('bank', 'Banko operacijos', $('bank-format').value === 'pdf' ? t.rates.bankPdf : t.rates.bankImport, t.included.bank);
    }
    add('employees', 'Darbuotojų apskaita', t.rates.employee, t.included.employees);
    add('paidMember', 'MB narių išmokų apskaita', t.rates.paidMember);

    [
      ['cash', 'Kasos orderiai'],
      ['register', 'Kasos aparatai'],
      ['asset', 'Ilgalaikis turtas'],
      ['vehicle', 'Kuro apskaita'],
      ['trip', 'Komandiruotės'],
      ['fx', 'Priemoka už pirkimus ne eurais'],
      ['euReport', 'ES pardavimų deklaravimas'],
      ['oss', 'OSS / IOSS paslauga'],
      ['intrastat', 'Intrastat ataskaita'],
      ['stock', 'Kiekinė prekių apskaita'],
      ['stockSummary', 'Suminė prekių apskaita'],
      ['bankPayment', 'Banko pavedimų suvedimas'],
      ['bClass', 'Išmokos fiz. asmenims / pajamos natūra'],
      ['access', 'Papildomos prieigos'],
      ['hr', 'Personalo dokumentai'],
      ['report', 'Papildomos ataskaitos'],
      ['svs', 'SVS Lietuvoje PVM priežiūra'],
    ].forEach(([key, label]) => add(key, label, t.rates[key], 0, true));

    if (isVatPercent && t.vatPercent != null && t.vatPercent > 0) {
      const beforeVat = round2(rows.reduce((s, r) => s + r.value, 0));
      const vatExtra = round2(beforeVat * (t.vatPercent / 100));
      if (vatExtra > 0) rows.push({ label: `PVM mokėtojo priedas (+${t.vatPercent} %)`, value: vatExtra });
    }

    const subtotal = round2(rows.reduce((s, r) => s + r.value, 0));
    if (t.minimum != null && subtotal < t.minimum) rows.push({ label: 'Priedas iki minimalaus mokesčio', value: round2(t.minimum - subtotal) });

    const isIv = $('type').value.toLowerCase().includes('individuali');
    const annBaseRaw = isIv ? t.annual.ivBase : t.annual.base;
    const annBaseVal = annBaseRaw != null ? round2(annBaseRaw) : 0;
    const annBaseLabel = isIv
      ? 'Metinė deklaracija (IV, GPM311)'
      : (historyOnly() ? `Metinių ataskaitų bazė (${historicalYears()} m.)` : 'Metinių finansinių ataskaitų bazė');

    const annualRows = t.annual.included || annBaseRaw == null
      ? []
      : [{ label: annBaseLabel, value: round2(annBaseVal * (historyOnly() ? historicalYears() : 1)) }];

    if (!t.annual.included) {
      const parts = [
        ['MB narių metinės paslaugos', $('type').value === 'MB' ? amount('members') : 0, t.annual.member],
        ['Darbuotojų metinės paslaugos', d.employees, t.annual.employee],
        ['Turto metinės paslaugos', d.asset, t.annual.asset],
        ['Transporto metinės paslaugos', yes('has-vehicles') ? amount('vehicles') : 0, t.annual.vehicle],
      ];
      parts.forEach(([label, n, rate]) => {
        if (n > 0 && rate != null && rate > 0) annualRows.push({ label: `${label} (${n} × ${eur(rate)})`, value: round2(n * rate) });
      });
    }

    const monthly = round2(rows.reduce((s, r) => s + r.value, 0));
    const annual = round2(annualRows.reduce((s, r) => s + r.value, 0));
    return { monthly, annual, rows, annualRows, annualSpecified: t.annual.included || annBaseRaw != null || annualRows.length > 0, tariff: t };
  }

  function estimate(i = 0) {
    const q = quote(i);
    return round2(q.monthly + (historyOnly() ? q.annual : 0));
  }

  function quoteIssues() {
    const notes = [];
    const need = (id, label) => {
      const el = $(id);
      if (!el || el.value === '' || el.value === 'unknown') {
        const title = document.querySelector(`label[for="${id}"]`)?.textContent;
        notes.push(title ? `Užpildykite: ${title}.` : label);
      }
    };
    ['type', 'vat', 'industry', 'situation', 'bank-format'].forEach((id) => need(id, 'Užpildykite pagrindinius verslo laukus.'));
    ['purchases', 'sales', 'bank', 'employees'].forEach((id) => need(id, 'Nurodykite pagrindines mėnesio apimtis (0, jei nėra).'));
    const requireNumbers = (gate, ids) => {
      if (yes(gate)) ids.forEach((id) => need(id, 'Nurodykite pasirinktos paslaugos kiekius (0, jei nėra).'));
    };
    requireNumbers('has-cash', ['cash', 'registers']);
    requireNumbers('has-assets', ['assets']);
    requireNumbers('has-vehicles', ['vehicles']);
    requireNumbers('has-trips', ['trips']);
    requireNumbers('has-foreign', ['fx-purchases', 'eu-sales']);
    requireNumbers('has-extra', ['access', 'hr-docs', 'reports']);
    if ($('type').value === 'MB') {
      if (amount('members') < 1) notes.push('Nurodykite MB narių skaičių.');
      need('member-payments', 'Patikslinkite išmokas MB nariams.');
      if (yes('member-payments')) {
        need('paid-members', 'Nurodykite išmokas gaunančius MB narius.');
        need('member-payment-type', 'Patikslinkite MB išmokų rūšį.');
        if (amount('paid-members') > amount('members')) notes.push('Išmokas gaunančių narių negali būti daugiau nei MB narių.');
      }
    }
    if (yes('has-foreign')) {
      need('foreign', 'Patikslinkite užsienio sandorius.');
      need('oss', 'Patikslinkite OSS / IOSS poreikį.');
      if (amount('fx-purchases') > amount('purchases')) notes.push('Pirkimų ne eurais negali būti daugiau už visus pirkimus.');
      if (amount('eu-sales') > amount('sales')) notes.push('ES pardavimų negali būti daugiau už visus pardavimus.');
    }
    if (yes('has-vehicles')) need('fuel', 'Patikslinkite kuro apskaitos poreikį.');
    if (yes('has-stock')) need('stock', 'Patikslinkite prekių apskaitos būdą (suminė ar kiekinė).');
    if (!historyOnly()) need('service-start', 'Nurodykite paslaugų pradžios datą.');
    if (hasPast() && $('backlog-from') && $('backlog-to') && $('backlog-from').value && $('backlog-to').value && $('backlog-from').value > $('backlog-to').value) {
      notes.push('Laikotarpio pabaiga turi būti ne ankstesnė už pradžią.');
    }
    document.querySelectorAll('#business input[type="number"]').forEach((el) => {
      if (!el.closest('.hidden') && el.value !== '' && (!Number.isInteger(Number(el.value)) || Number(el.value) < 0)) {
        notes.push('Kiekiai turi būti sveiki neneigiami skaičiai.');
      }
    });
    return [...new Set(notes)];
  }

  function quoteNotices() {
    const notes = [];
    if (yes('has-vehicles')) notes.push('Specialių deklaracijų poreikis derinamas atskirai.');
    if (hasPast()) {
      notes.push('Ankstesnių laikotarpių apskaitos sutvarkymas derinamas atskirai su pasirinkta buhalterine kompanija.');
    }
    if (['Gamyba', 'Kita'].includes($('industry').value)) notes.push('Nestandartinių darbų apimtis derinama atskirai.');
    return notes;
  }

  function annualMarkup(i) {
    const q = quote(i);
    const issues = quoteIssues();
    const showPrice = hasLiveInput || hasQuote;
    const label = historyOnly()
      ? 'Metinės deklaracijos (įtrauktos į sumą)'
      : q.tariff.annual.included
        ? 'Metinės deklaracijos'
        : 'Metinės deklaracijos (vienkartinis)';
    const val = q.tariff.annual.included
      ? 'Įskaičiuota į mėnesio kainą'
      : !showPrice
        ? '–'
        : !q.annualSpecified
          ? 'Derinama atskirai'
          : eur(q.annual) + (historyOnly() ? ' už laikotarpį' : ' / metus');
    return `<div class="annual-price"><span>${label}</span><b>${val}</b></div>` +
      (hasQuote && issues.length ? `<div class="quote-note">${issues.slice(0, 2).map(esc).join('<br>')}</div>` : '');
  }

  function breakdownContent(i) {
    const q = quote(i);
    const total = estimate(i);
    const incDesc = q.tariff.model !== 'package'
      ? 'Bazinis mokestis ir kintamųjų įkainiai.'
      : (q.tariff.includedMode === 'combined'
          ? `Planas su bendru operacijų limitu. Įskaičiuota: iki ${q.tariff.included.totalOps} op. kartu, ${q.tariff.included.employees} darb.`
          : `Planas su įskaičiuotais kiekiais. Įskaičiuota: ${q.tariff.included.purchases} pirk., ${q.tariff.included.sales} pard., ${q.tariff.included.bank} banko op., ${q.tariff.included.employees} darb.`);
    const periodLabel = historyOnly() ? 'Iš viso už laikotarpį' : 'Iš viso / mėn.';
    const annText = q.tariff.annual.included
      ? 'įskaičiuotos'
      : (q.annualSpecified ? eur(q.annual) : 'derinamos atskirai');
    return `<p>${incDesc}</p>` +
      `<table>${q.rows.map((r) => `<tr><td>${esc(r.label)}</td><td>${eur(r.value)}</td></tr>`).join('')}` +
      `<tr class="price-breakdown-total"><td><strong>${periodLabel}</strong></td><td><strong>${eur(total)}</strong></td></tr></table>` +
      `<p>Metinės deklaracijos: ${annText}.</p>` +
      `<p>Visi įkainiai nurodyti be PVM.</p>`;
  }

  function breakdownMarkup(i) {
    return `<details class="price-breakdown"><summary>Kaip apskaičiuota kaina?</summary>${breakdownContent(i)}</details>`;
  }

  function syncConditionalFields() {
    const historical = historyOnly();
    document.querySelectorAll('[data-branch]').forEach((el) => el.classList.toggle('hidden', !yes(el.dataset.branch)));
    if ($('members-field')) $('members-field').classList.toggle('hidden', $('type').value !== 'MB');
    if ($('transfer-fields')) $('transfer-fields').classList.toggle('hidden', !$('situation').value || $('situation').value === 'new');
    if ($('backlog-fields')) $('backlog-fields').classList.toggle('hidden', !hasPast());
    if ($('backlog-note')) $('backlog-note').classList.toggle('hidden', !hasPast());
    if ($('service-start-fields')) $('service-start-fields').classList.toggle('hidden', historical);
    const startLabel = document.querySelector('label[for="startdate"]');
    if (startLabel) startLabel.parentElement.classList.toggle('hidden', historical);
    const pLbl = document.querySelector('label[for="purchases"]');
    const sLbl = document.querySelector('label[for="sales"]');
    const bLbl = document.querySelector('label[for="bank"]');
    if (pLbl) pLbl.textContent = historical ? 'Gaunamos sąskaitos (laikotarpiu)' : 'Gaunamos sąskaitos / mėn.';
    if (sLbl) sLbl.textContent = historical ? 'Išrašomos sąskaitos (laikotarpiu)' : 'Išrašomos sąskaitos / mėn.';
    if (bLbl) bLbl.textContent = historical ? 'Banko operacijos (laikotarpiu)' : 'Banko operacijos / mėn.';
  }

  function isMobilePdfViewerLimited() {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const isIOS = /iP(hone|ad|od)/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isNarrowTouch = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 768px) and (pointer: coarse)').matches;
    return isIOS || isAndroid || isNarrowTouch;
  }

  function view(step) {
    const showContract = step === 2;
    $('formview').classList.toggle('hidden', showContract);
    $('resultview').classList.toggle('hidden', showContract);
    $('step1head').classList.toggle('hidden', showContract);
    $('step2head').classList.toggle('hidden', showContract);
    $('contractview').classList.toggle('hidden', !showContract);
    try {
      const target = showContract ? $('contractview') : $('skaiciuokle');
      target.scrollIntoView({ behavior: isMobilePdfViewerLimited() ? 'auto' : 'smooth', block: 'start' });
    } catch {}
  }

  const OPTIONAL_SERVICES = [
    ['svs', 'SVS PVM priežiūra'],
    ['cash', 'Kasos orderiai'],
    ['register', 'Kasos aparatai'],
    ['asset', 'Ilgalaikis turtas'],
    ['vehicle', 'Kuro apskaita'],
    ['trip', 'Komandiruotės'],
    ['fx', 'Pirkimai ne eurais'],
    ['euReport', 'ES pardavimų deklaravimas'],
    ['oss', 'OSS / IOSS deklaravimas'],
    ['intrastat', 'Intrastat ataskaita'],
    ['stockSummary', 'Suminė prekių apskaita'],
    ['stock', 'Kiekinė prekių apskaita'],
    ['bankPayment', 'Banko pavedimų suvedimas'],
    ['bClass', 'Išmokos fiz. asmenims / pajamos natūra'],
    ['access', 'Papildomos programos prieigos'],
    ['hr', 'Personalo dokumentai'],
    ['report', 'Papildomos valdymo ataskaitos'],
  ];

  function missingServicesForProvider(p, d) {
    const rates = (p && p.pricing && p.pricing.rates) || {};
    const missing = [];
    OPTIONAL_SERVICES.forEach(([key, label]) => {
      if ((d[key] || 0) > 0 && (rates[key] === null || rates[key] === undefined)) {
        missing.push(label);
      }
    });
    return missing;
  }

  function normSw(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[ąčęėįšųūž]/g, (c) => ({ ą: 'a', č: 'c', ę: 'e', ė: 'e', į: 'i', š: 's', ų: 'u', ū: 'u', ž: 'z' }[c] || c))
      .replace(/\s+/g, ' ')
      .trim();
  }

  function matchesSoftware(list, wanted) {
    const w = normSw(wanted);
    if (!w || w === 'nezinau' || w === 'kita') return true;
    const items = (Array.isArray(list) ? list : []).map(normSw).filter(Boolean);
    return items.some((s) => {
      if (s === w) return true;
      if (w === 'rivile' && s.startsWith('rivile')) return true;
      if (w.startsWith('rivile ') && s === 'rivile') return true;
      if (w === 'b1' && (s === 'b1.lt' || s.startsWith('b1 '))) return true;
      return false;
    });
  }

  function filteredProviders() {
    const contractFilter = $('filter-contract') ? $('filter-contract').value : '';
    const formVal = $('type').value;
    const vatVal = $('vat').value;
    const d = quoteData();
    let list = providers.map((p, i) => ({ ...p, i })).filter((p) => {
      if ($('situation').value !== 'new' && $('keep-software').value === 'keep' && $('software').value) {
        if (!matchesSoftware(p.software, $('software').value)) return false;
      }
      if (formVal) {
        if (Array.isArray(p.legalForms) && p.legalForms.length && !p.legalForms.includes(formVal)) {
          return false;
        }
        const isVatPct = vatVal === 'Taip' && p.pricing && p.pricing.vatMode === 'percent';
        const fk = baseFormKey(formVal, isVatPct ? 'Ne' : (vatVal || 'Ne'));
        if (fk && p.pricing && p.pricing.baseByForm && p.pricing.baseByForm[fk] == null) {
          return false;
        }
      }
      if (contractFilter && p.contractMode !== contractFilter) return false;
      if (missingServicesForProvider(p, d).length > 0) return false;
      return true;
    });

    const sortBy = $('sort').value;
    if (sortBy === 'price-asc' || sortBy === 'price-desc') {
      const dir = sortBy === 'price-asc' ? 1 : -1;
      list.sort((a, b) => dir * (estimate(a.i) - estimate(b.i)) || a.i - b.i);
    } else if (sortBy === 'rating') {
      list.sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.reviews || 0) - (a.reviews || 0));
    } else if (sortBy === 'clients') {
      list.sort((a, b) => (b.clients || 0) - (a.clients || 0));
    } else if (sortBy === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name, 'lt'));
    }
    return list;
  }

  const INITIAL_VISIBLE_PROVIDERS = 8;
  let showAllProviders = false;

  function render() {
    const grid = $('cards');
    const moreBar = $('cards-more-bar');
    const moreBtn = $('toggle-all-providers');
    if (!providers.length) {
      if ($('providers-count')) $('providers-count').textContent = 'Rasta buhalterių ir įmonių: 0';
      if (moreBar) moreBar.hidden = true;
      if (grid) {
        grid.innerHTML = '<div class="card"><p>Šiuo metu tvirtiname pirmuosius Storno buhalterius ir buhalterines įmones. Esate buhalteris? <a href="buhalteriams.html" style="text-decoration:underline">Prisijunkite be mėnesinio abonemento</a>.</p></div>';
      }
      return;
    }
    const list = filteredProviders();
    if ($('providers-count')) {
      $('providers-count').textContent = `Rasta buhalterių ir įmonių: ${list.length}`;
    }

    if (!list.length) {
      if (moreBar) moreBar.hidden = true;
      const d = quoteData();
      const requested = OPTIONAL_SERVICES.filter(([k]) => (d[k] || 0) > 0).map(([, l]) => l);
      const hint = requested.length
        ? `Pasirinktos specialiosios paslaugos (${requested.join(', ')}) – šiuo metu nėra buhalterių, kurie teiktų visas šias paslaugas kartu su jūsų pasirinktais filtrais.`
        : 'Pagal pasirinktus filtrus (programą, veiklos formą ar sutarties tipą) pasiūlymų nerasta.';
      grid.innerHTML = `<div class="card"><p>${esc(hint)} Pabandykite pakeisti pasirinkimus.</p></div>`;
      return;
    }

    const hasMore = list.length > INITIAL_VISIBLE_PROVIDERS;
    const visibleList = (!hasMore || showAllProviders) ? list : list.slice(0, INITIAL_VISIBLE_PROVIDERS);
    if (moreBar && moreBtn) {
      moreBar.hidden = !hasMore;
      if (hasMore) {
        const remaining = list.length - INITIAL_VISIBLE_PROVIDERS;
        moreBtn.textContent = showAllProviders
          ? `Rodyti mažiau (pirmus ${INITIAL_VISIBLE_PROVIDERS})`
          : `Rodyti visus buhalterius (dar ${remaining})`;
        moreBtn.setAttribute('aria-expanded', String(showAllProviders));
      }
    }

    function fmtReviewsWord(n) {
      const m10 = n % 10, m100 = n % 100;
      if (m10 === 1 && m100 !== 11) return `${n} atsiliepimas`;
      if (m10 >= 2 && m10 <= 9 && (m100 < 12 || m100 > 19)) return `${n} atsiliepimai`;
      return `${n} atsiliepimų`;
    }
    function fmtClientsWord(n) {
      const m10 = n % 10, m100 = n % 100;
      if (m10 === 1 && m100 !== 11) return `${n} klientas`;
      if (m10 >= 2 && m10 <= 9 && (m100 < 12 || m100 > 19)) return `${n} klientai`;
      return `${n} klientų`;
    }
    function cardReviewStats(p) {
      const revs = Number(p.reviews || 0);
      const clients = Number(p.clients || 0);
      const parts = [];
      if (revs > 0 && p.rating != null) {
        parts.push(`<span class="star" aria-hidden="true">★</span> <strong>${Number(p.rating).toFixed(1).replace('.', ',')}</strong> · ${fmtReviewsWord(revs)}`);
      }
      if (clients > 0) parts.push(fmtClientsWord(clients));
      return parts.length ? `<div class="review-stats">${parts.join(' · ')}</div>` : '';
    }

    const FORM_PRICE_META = [
      ['Individuali veikla', 'iv_no_vat', 'IV'],
      ['MB', 'mb_no_vat', 'MB'],
      ['UAB', 'uab_no_vat', 'UAB'],
      ['IĮ', 'ii_no_vat', 'IĮ'],
      ['VšĮ', 'vsi_no_vat', 'VšĮ'],
    ];
    function basePriceInfo(p) {
      const bf = p.pricing && p.pricing.baseByForm;
      const served = Array.isArray(p.legalForms) && p.legalForms.length
        ? FORM_PRICE_META.filter(([form]) => p.legalForms.includes(form))
        : FORM_PRICE_META;
      const entries = (bf ? served : [])
        .filter(([, key]) => bf[key] != null)
        .map(([, key, short]) => ({ short, val: Number(bf[key]) }))
        .filter((x) => Number.isFinite(x.val) && x.val > 0);
      if (!entries.length) {
        if (p.pricing && p.pricing.base != null && p.pricing.base > 0) {
          return { min: p.pricing.base, hint: `Nuo ${p.pricing.base} € / mėn.` };
        }
        return { min: null, hint: 'Kaina nenurodyta' };
      }
      const min = Math.min(...entries.map((x) => x.val));
      const hint = entries.slice(0, 2).map((x) => `${x.short} nuo ${x.val} €`).join(' · ');
      return { min, hint };
    }

    function avatarMarkup(p, cls = 'monogram') {
      return p.avatarUrl
        ? `<div class="${cls} has-avatar"><img src="${esc(p.avatarUrl)}" alt="${esc(p.name)}" loading="lazy"></div>`
        : `<div class="${cls} is-default-logo"><img src="/assets/favicon.svg" alt="${esc(p.name)}" loading="lazy"></div>`;
    }

    const showPrice = hasLiveInput || hasQuote;
    grid.innerHTML = visibleList.map((p) => {
      const priceVal = estimate(p.i);
      const isSelected = hasQuote && selectedProviderId === p.id;
      const baseInfo = basePriceInfo(p);
      const priceCaption = hasQuote
        ? 'Apskaičiuota kaina be PVM'
        : hasLiveInput
          ? 'Preliminari kaina be PVM'
          : baseInfo.hint;
      const cardText = String(p.summary || p.desc || '').replace(/\s+/g, ' ').trim();
      return `<article class="provider${isSelected ? ' is-selected' : ''}" data-provider="${p.i}">
        <div class="providerhead">
          ${avatarMarkup(p, 'monogram')}
          <h3>${esc(p.name)}</h3>
        </div>
        <div class="provider-badges">
          ${p.isSample ? '<span class="tag sample-tag">Pavyzdinis profilis</span>' : ''}
          <span class="tag">${esc(p.tag)}</span>
        </div>
        ${cardReviewStats(p)}
        ${cardText ? `<p class="provider-desc">${esc(cardText)}</p>` : ''}
        <ul>${p.features.slice(0, 3).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
        <div class="price">
          <div class="price-main">
            <strong>${showPrice ? eur(priceVal) : (baseInfo.min != null ? `nuo ${baseInfo.min} €` : '–')}</strong>
            <span>${showPrice ? (historyOnly() ? ' už laikotarpį' : ' / mėn.') : (baseInfo.min != null ? ' / mėn.' : '')}</span>
          </div>
          <small>${esc(priceCaption)}</small>
          ${annualMarkup(p.i)}
        </div>
        <div class="cardactions">
          <button type="button" class="btn" data-select="${p.i}">Pasirinkti buhalterį</button>
        </div>
        ${showPrice ? `<button type="button" class="provider-more-btn" data-price-breakdown="${p.i}"><span>Kaip apskaičiuota kaina?</span><span aria-hidden="true">→</span></button>` : ''}
        <button type="button" class="provider-more-btn" data-provider-info="${p.i}">
          <span>Apie buhalterį ir kainas</span><span aria-hidden="true">+</span>
        </button>
      </article>`;
    }).join('');

    grid.querySelectorAll('[data-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const missing = missingPriceFields();
        if (missing.length) {
          missing.forEach(({ id }) => { const el = $(id); if (el) el.classList.add('invalid'); });
          const missingNames = missing.map((f) => f.label).join(', ');
          const text = `Norėdami pasirinkti buhalterį ir peržiūrėti sutartį, užpildykite privalomus (*) laukus – trūksta: ${missingNames}.`;
          const banner = $('calc-missing-msg');
          if (banner) {
            banner.textContent = text;
            banner.hidden = false;
          }
          if ($('profile')) $('profile').textContent = text;
          const scrollTarget = banner || $(missing[0].id);
          if (scrollTarget) {
            try { scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
          }
          const firstEl = $(missing[0].id);
          if (firstEl) {
            try { firstEl.focus({ preventScroll: true }); } catch { firstEl.focus(); }
          }
          return;
        }
        const banner = $('calc-missing-msg');
        if (banner) banner.hidden = true;
        hasQuote = true;
        selected = Number(btn.dataset.select);
        selectedProviderId = providers[selected].id;
        render();
        updateContract();
        view(2);
      });
    });
  }

  function buildExtraScopeSummary() {
    const qd = quoteData();
    const items = [];
    if (qd.cash > 0) items.push(`kasos orderiai (${qd.cash})`);
    if (qd.register > 0) items.push(`kasos aparatai (${qd.register})`);
    if (qd.asset > 0) items.push(`ilgalaikis turtas (${qd.asset})`);
    if (qd.vehicle > 0) items.push(`transportas su kuro apskaita (${qd.vehicle})`);
    if (qd.trip > 0) items.push(`komandiruotės (${qd.trip})`);
    if (yes('has-foreign')) {
      const fParts = [];
      if ($('foreign') && $('foreign').value) fParts.push($('foreign').value);
      if (qd.fx > 0) fParts.push(`pirkimai kita valiuta: ${qd.fx}`);
      if (qd.euReport > 0) fParts.push('ES pardavimų ataskaita');
      if (qd.oss > 0) fParts.push('OSS/IOSS');
      if (qd.intrastat > 0) fParts.push('Intrastat');
      items.push(`užsienio sandoriai (${fParts.join(', ') || 'Taip'})`);
    }
    if (qd.stock > 0) items.push('prekių kiekinė apskaita');
    if (qd.stockSummary > 0) items.push('prekių suminė apskaita');
    if (qd.bClass > 0) items.push(`B klasės išmokos (${qd.bClass})`);
    if (qd.access > 0) items.push(`papildomos prieigos (${qd.access})`);
    if (qd.hr > 0) items.push(`personalo dokumentai (${qd.hr})`);
    if (qd.report > 0) items.push(`papildomos ataskaitos (${qd.report})`);
    if (qd.paidMember > 0) items.push(`MB nariai su išmokomis (${qd.paidMember})`);
    return items.join(', ');
  }

  function updateContract() {
    const p = providers[selected];
    if (!p) return;
    const q = quote(selected);
    const qd = quoteData();
    const totalPrice = estimate(selected);
    const isCustom = p.contractMode === 'custom_pdf';
    const extraScope = buildExtraScopeSummary();
    const startVal = $('startdate').value || 'suderinama atskiru rašytiniu Šalių susitarimu';
    const contractTitle = $('contract-doc-title');
    if (contractTitle) {
      contractTitle.textContent = isCustom
        ? 'Buhalterinės apskaitos paslaugų užsakymo specifikacija (Priedas Nr. 1)'
        : 'Buhalterinės apskaitos paslaugų sutartis';
    }

    const scopeLine = `veiklos forma – ${esc($('type').value || 'nenurodyta')}; PVM statusas – ${esc($('vat').value || 'nenurodytas')}; veiklos sritis – ${esc($('industry').value || 'nenurodyta')}; darbuotojai – ${qd.employees}; pirkimo sąskaitos – ${qd.purchases}, pardavimo sąskaitos – ${qd.sales}, banko išrašo operacijos – ${qd.bank}${qd.bankPayment > 0 ? `, banko pavedimų suvedimas – ${qd.bankPayment}` : ''} ${historyOnly() ? 'per visą laikotarpį' : 'per mėnesį'}${extraScope ? `; papildomos paslaugos – ${esc(extraScope)}` : ''}`;
    const annualLine = q.tariff.annual.included
      ? 'Metinių finansinių ataskaitų ir deklaracijų parengimas įskaičiuotas į mėnesio mokestį.'
      : q.annualSpecified
        ? `Metinių finansinių ataskaitų ir deklaracijų parengimo mokestis – ${eur(q.annual)} (be PVM).`
        : 'Metinių finansinių ataskaitų ir deklaracijų parengimas derinamas atskirai.';
    const hourlyRate = Number(p.pricing && p.pricing.rates && p.pricing.rates.hourly || 0);
    const hourlyLine = hourlyRate > 0 ? ` Papildomų darbų ir konsultacijų valandinis įkainis – ${eur(hourlyRate)}/val. (be PVM).` : '';

    if (isCustom) {
      const tplLink = p.hasTemplatePdf
        ? ` <a href="/api/providers/${encodeURIComponent(p.id)}/contract-template" target="_blank" rel="noopener" style="text-decoration:underline;font-weight:600">Peržiūrėti pagrindinę sutartį (PDF)</a>`
        : '';
      $('contracttext').innerHTML = `
        <div class="notice-box" style="margin-bottom:14px"><strong>Pagrindinė Paslaugų teikėjo sutartis (PDF):</strong> ${esc(p.templateName || 'buhalterio-salygos.pdf')}. Pasirašant kvalifikuotu el. parašu, šis Priedas Nr. 1 (su jūsų apimtimi ir sutarties sudarymo dieną galiojančiais fiksuotais įkainiais) bei Paslaugų teikėjo sutarties puslapiai sudaro vieną bendrą pasirašomą PDF dokumentą.${tplLink}</div>
        <h4>1. Priedo paskirtis ir nuostatų pirmenybė</h4>
        <p><strong>1.1.</strong> Šiuo Priedu Nr. 1 Šalys – <strong>${esc(p.name)}</strong> (${esc(p.legalForm || 'UAB')}, toliau – Paslaugų teikėjas) ir <strong>Klientas</strong> (rekvizitai įvedami pasirašymo žingsnyje) – patvirtina individualius paslaugų apimties, pradžios datos ir kainodaros parametrus prie Pagrindinės sutarties („${esc(p.templateName || 'buhalterio-salygos.pdf')}“).</p>
        <p><strong>1.2.</strong> Esant prieštaravimams tarp šio Priedo Nr. 1 komercinių sąlygų ir Pagrindinės sutarties bendrųjų nuostatų ar neužpildytų šablono vietų, pirmenybė teikiama šio Priedo Nr. 1 nuostatoms. Visoms kitoms Šalių teisėms, pareigoms, atsakomybei, konfidencialumui, BDAR ir nutraukimo tvarkai taikomos Pagrindinės sutarties nuostatos.</p>

        <h4>2. Suderinta paslaugų apimtis, pradžia ir kaina</h4>
        <p><strong>2.1.</strong> Pradinė paslaugų apimtis: ${scopeLine}. Apskaičiuota pradinė paslaugų kaina: <strong>${eur(totalPrice)}${historyOnly() ? ' už nurodytą laikotarpį' : ' / mėn.'} (be PVM)</strong>.</p>
        <p><strong>2.2.</strong> Suderinta paslaugų teikimo pradžios data: <strong>${esc(startVal)}</strong>. Ankstesnių laikotarpių apskaitos patikrinimas ar atstatymas derinamas atskiru rašytiniu Šalių susitarimu.</p>
        <p><strong>2.3.</strong> Jei Paslaugų teikėjas yra PVM mokėtojas, prie nurodytų kainų papildomai pridedamas teisės aktuose nustatytas PVM (Lietuvos Respublikos klientams – nepriklausomai nuo Kliento PVM mokėtojo statuso); jei nėra – PVM neskaičiuojamas. ${annualLine}${hourlyLine}</p>
        <p><strong>2.4.</strong> Faktiškai pasikeitus dokumentų, darbuotojų ar kitų kintamųjų kiekiui arba PVM statusui, mėnesinė kaina perskaičiuojama pagal šio Priedo Nr. 1 fiksuotų įkainių lentelę (įtraukiamą į galutinį PDF) bei Pagrindinės sutarties sąlygas.</p>
        ${breakdownMarkup(selected)}

        <h4>3. Pagrindinė sutartis ir bendras dokumentas</h4>
        <p>Šis Priedas Nr. 1 yra neatskiriama Paslaugų teikėjo sutarties („${esc(p.templateName || 'buhalterio-salygos.pdf')}“) dalis. Paslaugų teikėjo sutarties tekstas pateikiamas iškart po Priedo Nr. 1 tolesniuose bendro elektroninio dokumento puslapiuose ir pasirašomas tais pačiais kvalifikuotais el. parašais (eIDAS).</p>

        <h4>4. Platformos „Storno“ teisinis statusas</h4>
        <p><strong>Internetinė platforma „Storno“ (Viktorija Andrulytė, Individuali veikla, pažyma Nr. 1455349, info@storno.lt, +370 630 56950) yra tik techninė tarpininkavimo priemonė ir NĖRA šios sutarties šalis.</strong> Klientui platformos naudojimas yra nemokamas.</p>
      `;
    } else {
      $('contracttext').innerHTML = `
        <h4>1. Sutarties dalykas ir paslaugų apimtis</h4>
        <p><strong>1.1.</strong> Paslaugų teikėjas – <strong>${esc(p.name)}</strong> (${esc(p.legalForm || 'UAB')}) – įsipareigoja už sutartą atlygį nuolat tvarkyti Kliento finansinę ir mokestinę apskaitą pagal LR finansinės apskaitos įstatymą, VAS ir mokesčių teisės aktus, rengti ir teikti privalomas deklaracijas bei finansines ataskaitas, o Klientas įsipareigoja laiku teikti pirminius dokumentus ir mokėti sutartą kainą.</p>
        <p><strong>1.2.</strong> Suderinta pradinė Paslaugų apimtis ir kaina nurodytos Priede Nr. 1 (automatiškai įtraukiamame į galutinį PDF): ${scopeLine}. Paslaugų teikimo pradžios data: <strong>${esc(startVal)}</strong>.</p>
        <p><strong>1.3.</strong> Apskaita tvarkoma išimtinai nuo ${esc(startVal)}. Ankstesnių laikotarpių apskaitos patikrinimas, atstatymas, pirminių likučių koregavimas ar kitos papildomos paslaugos derinamos atskiru rašytiniu susitarimu. Ši Sutartis neapima audito, teisinio atstovavimo teismuose, fizinės inventorizacijos ar mokėjimo pavedimų tvirtinimo banke.</p>

        <h4>2. Paslaugų teikėjo teisės ir pareigos</h4>
        <p>Paslaugų teikėjas registruoja pateiktus dokumentus, skaičiuoja darbo užmokestį, laiku teikia privalomas deklaracijas VMI, „Sodrai“, Valstybės duomenų agentūrai bei finansines ataskaitas Registrų centrui; ne vėliau kaip likus 3 darbo dienoms iki mokesčių mokėjimo termino el. paštu informuoja Klientą apie mokėtinų mokesčių sumas ir kodus; praneša apie dokumentų trūkumus, tačiau neprivalo tikrinti ūkinių operacijų faktinio atlikimo.</p>

        <h4>3. Kliento teisės ir pareigos</h4>
        <p>Klientas per 5 darbo dienas nuo Sutarties įsigaliojimo suteikia atstovavimo įgaliojimus valstybinėse sistemose (VMI EDS, „Mano VMI“, i.MAS, „Sodros“ EDAS, Registrų centras) ir, jei reikia, peržiūros prieigas prie banko išrašų. Vadovaujantis LR finansinės apskaitos įstatymu, už ūkinių operacijų teisėtumą ir pirminių dokumentų tikrumą atsako Kliento vadovas (arba IV vykdytojas). Klientas laiku apmoka Paslaugų teikėjo sąskaitas faktūras ir per 5 darbo dienas praneša apie esminius veiklos ar PVM statuso pasikeitimus (apie skubius VMI/Sodros pranešimus – nedelsiant).</p>

        <h4>4. Dokumentų ir personalo duomenų pateikimo tvarka</h4>
        <p>Ataskaitinio mėnesio pirminiai dokumentai pateikiami iki kito mėnesio 5 darbo dienos elektroniniu būdu per teikėjo sistemą arba suderintą el. pašto kanalą (ne per „Storno“). Personalo pranešimai: priėmimas – prieš 1 darbo dieną (pagal „Sodros“ reikalavimus); atleidimas – prieš 1 darbo dieną iki atleidimo; atostogos ar nedarbingumas – per 2 darbo dienas; darbo laiko žiniaraščiai – iki kito mėnesio 3 darbo dienos. Pavėlavus pateikti dokumentus, deklaracijų tikslinimas apmokamas pagal Priede Nr. 1 nurodytus įkainius.</p>

        <h4>5. Paslaugų kaina, kainos perskaičiavimas ir atsiskaitymo tvarka</h4>
        <p><strong>5.1.</strong> Pradinė kaina: <strong>${eur(totalPrice)}${historyOnly() ? ' už nurodytą laikotarpį' : ' / mėn.'} (be PVM)</strong>. Jei teikėjas yra PVM mokėtojas, prie kainų pridedamas PVM (Lietuvos klientams – nepriklausomai nuo Kliento PVM statuso); jei nėra – PVM neskaičiuojamas. ${annualLine}${hourlyLine}</p>
        <p><strong>5.2.</strong> Mėnesinė kaina perskaičiuojama pasikeitus faktiniam dokumentų, darbuotojų kiekiui, PVM statusui ar papildomoms paslaugoms pagal šios Sutarties Priede Nr. 1 užfiksuotus teikėjo įkainius. Apie bazinių įkainių keitimą įspėjama prieš 30 kalendorinių dienų.</p>
        <p><strong>5.3.</strong> Sąskaitos išrašomos iki kito mėnesio 10 d. ir apmokamos per 10 kalendorinių dienų (delspinigiai – 0,02 %/d.). Vėluojant apmokėti daugiau kaip 15 kalendorinių dienų ir gavus rašytinį įspėjimą prieš 5 kalendorines dienas, paslaugų teikimas gali būti sustabdytas iki visiško skolos padengimo.</p>
        ${breakdownMarkup(selected)}

        <h4>6. Šalių atsakomybė ir žalos atlyginimas</h4>
        <p>Paslaugų teikėjas atlygina tiesioginius dokumentais pagrįstus nuostolius (VMI / „Sodros“ baudas ir delspinigius), kilusius išimtinai dėl teikėjo kaltės, kai Klientas laiku pateikė dokumentus ir įgaliojimus. Netiesioginiai nuostoliai ir negautos pajamos neatlyginami; išskyrus tyčios ar didelio neatsargumo atvejus (LR CK 6.252 str.), bendra civilinė atsakomybė ribojama per paskutinius 12 mėnesių Kliento sumokėta Paslaugų kainos suma.</p>

        <h4>7. Konfidencialumas</h4>
        <p>Šalys saugo visą vykdant Sutartį sužinotą konfidencialią informaciją visą Sutarties galiojimo laikotarpį ir 5 metus po jos pasibaigimo, išskyrus LR teisės aktų nustatytus atvejus.</p>

        <h4>8. Asmens duomenų tvarkymo sąlygos (BDAR 28 str.)</h4>
        <p>Klientas veikia kaip duomenų valdytojas, o Paslaugų teikėjas – kaip duomenų tvarkytojas pagal BDAR 28 str. Teikėjas taiko BDAR 32 str. saugumo priemones, apie saugumo pažeidimą praneša per 48 val., gali pasitelkti pagalbinius IT/apskaitos tvarkytojus su lygiaverčiais įsipareigojimais, o pasibaigus Sutarčiai duomenis grąžina arba saugiai ištrina (išskyrus teisės aktų nustatytą saugojimo pareigą).</p>

        <h4>9. Nenugalima jėga (Force Majeure)</h4>
        <p>Šalys atleidžiamos nuo atsakomybės dėl nenugalimos jėgos aplinkybių pagal LR CK 6.212 str. ir LRV nutarimą Nr. 840, raštu pranešus per 5 darbo dienas.</p>

        <h4>10. Sutarties galiojimas, nutraukimas ir apskaitos perdavimas</h4>
        <p>Sutartis įsigalioja abiem Šalims pasirašius kvalifikuotais el. parašais (eIDAS) ir galioja neterminuotai. Nutraukimas be kaltės – įspėjus raštu prieš 30 kalendorinių dienų; dėl esminio pažeidimo (>30 k. d. nemokėjimo ar sistemingo dokumentų neteikimo) – prieš 5 darbo dienas. Per 10 darbo dienų po nutraukimo ir pilno atsiskaitymo teikėjas elektroniniu būdu (PDF/Excel/CSV) perduoda visus apskaitos registrus ir dokumentus pagal perdavimo–priėmimo aktą.</p>

        <h4>11. Platformos „Storno“ teisinis statusas</h4>
        <p><strong>Internetinė platforma „Storno“ (Viktorija Andrulytė, Individuali veikla, pažyma Nr. 1455349, info@storno.lt, +370 630 56950) yra tik techninė tarpininkavimo priemonė ir NĖRA šios Sutarties šalis.</strong> Klientui platformos naudojimas yra nemokamas.</p>

        <h4>12. Baigiamosios nuostatos, pranešimai ir ginčų sprendimas</h4>
        <p>Taikoma Lietuvos Respublikos teisė; ginčai sprendžiami derybomis per 30 kalendorinių dienų, o nesusitarus – LR teismuose pagal LR CPK. Pranešimai el. paštu laikomi gautais kitą darbo dieną; apie rekvizitų pasikeitimą pranešama per 5 darbo dienas. Neatskiriama Sutarties dalis yra Priedas Nr. 1 (Paslaugų apimties ir įkainių specifikacija). Kvalifikuotu el. parašu pasirašyta Sutartis turi tokią pačią teisinę galią kaip popierinis dokumentas.</p>
      `;
    }

    if (p.isSample) {
      $('contracttext').innerHTML =
        `<div class="notice-box" style="margin-bottom:14px"><strong>Pavyzdinis profilis:</strong> šis profilis rodomas susipažinimui su Storno skaičiuokle ir sutarties forma. Tikros sutarties su pavyzdiniu profiliu pasirašyti negalima.</div>` +
        $('contracttext').innerHTML;
    }

    const signBtn = $('sign');
    if (signBtn) {
      signBtn.disabled = Boolean(p.isSample);
      signBtn.textContent = p.isSample
        ? 'Pavyzdinis profilis – pasirašymas išjungtas'
        : 'Tęsti ir pasirašyti sutartį';
    }

    const sideStatus = $('contract-side-info');
    if (sideStatus) {
      sideStatus.innerHTML = `
        <p><strong>Teikėjas:</strong> ${esc(p.name)}${p.isSample ? ' (pavyzdys)' : ''}</p>
        <p><strong>Mėnesio kaina:</strong> ${eur(totalPrice)} be PVM</p>
        <p><strong>Klientui Storno:</strong> 0,00 € (nemokama)</p>
      `;
    }

    loadContractPdfPreview(p, q, qd, totalPrice);
  }

  let contractPdfBlobUrl = null;
  let contractPdfReqSeq = 0;

  function loadContractPdfPreview(p, q, qd, totalPrice) {
    const pdfBox = $('contractPdfBox');
    const pdfStatus = $('contractPdfStatus');
    const htmlFallback = $('contracttext');
    if (!pdfBox || !pdfStatus) return;

    const seq = ++contractPdfReqSeq;
    const historical = historyOnly();
    const situationOpt = document.querySelector('#situation option:checked');
    const startDateVal = $('startdate') ? $('startdate').value.trim() : '';

    pdfStatus.className = 'msg warn';
    pdfStatus.textContent = 'Ruošiamas pilnas sutarties PDF dokumentas (su Priedu Nr. 1)...';
    if (htmlFallback) htmlFallback.hidden = true;

    const payload = {
      partnerId: p.source === 'db' ? p.id : null,
      providerName: p.name,
      contractMode: p.contractMode || 'standard',
      templateName: p.templateName || null,
      priceEur: totalPrice,
      annualEur: q.annual || 0,
      quoteInput: {
        ...qd,
        legalForm: $('type').value,
        vat: $('vat').value,
        bankFormat: $('bank-format').value,
        members: $('type').value === 'MB' ? amount('members') : 0,
        assets: qd.asset,
        vehicles: yes('has-vehicles') ? amount('vehicles') : 0,
      },
      summary: {
        legalForm: $('type').value,
        vat: $('vat').value,
        industry: $('industry').value,
        situation: situationOpt ? situationOpt.textContent : $('situation').value,
        employees: amount('employees'),
        invoices: amount('purchases') + amount('sales'),
        purchases: amount('purchases'),
        sales: amount('sales'),
        bank: amount('bank'),
        bankPayments: amount('bank-payments'),
        extraScope: buildExtraScopeSummary(),
        hourlyRate: p.pricing && p.pricing.rates ? p.pricing.rates.hourly : 0,
        oneOff: p.pricing && p.pricing.oneOff ? p.pricing.oneOff : null,
        startDate: historical ? '' : startDateVal,
      },
      client: {},
    };

    fetch('/api/contract-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then((r) => {
        if (!r.ok) throw new Error('PDF klaida');
        return r.blob();
      })
      .then((blob) => {
        if (seq !== contractPdfReqSeq) return;
        if (contractPdfBlobUrl) {
          try { URL.revokeObjectURL(contractPdfBlobUrl); } catch {}
        }
        contractPdfBlobUrl = URL.createObjectURL(blob);
        pdfBox.textContent = '';

        if (p.isSample) {
          const sampleNote = document.createElement('div');
          sampleNote.className = 'notice-box';
          sampleNote.style.marginBottom = '12px';
          sampleNote.innerHTML = '<strong>Pavyzdinis profilis:</strong> rodoma pilna sutarties forma susipažinimui. Tikros sutarties su pavyzdiniu profiliu pasirašyti negalima.';
          pdfBox.appendChild(sampleNote);
        }

        const bar = document.createElement('div');
        bar.className = 'pdf-preview-bar';
        const openLink = document.createElement('a');
        openLink.className = 'btn light sm';
        openLink.href = contractPdfBlobUrl;
        openLink.target = '_blank';
        openLink.rel = 'noopener';
        openLink.textContent = 'Atidaryti PDF naujame lange';
        const dlLink = document.createElement('a');
        dlLink.className = 'btn light sm';
        dlLink.href = contractPdfBlobUrl;
        dlLink.download = 'Storno_sutarties_projektas.pdf';
        dlLink.textContent = 'Atsisiųsti PDF';
        bar.appendChild(openLink);
        bar.appendChild(dlLink);

        const mobileLimited = isMobilePdfViewerLimited();
        pdfBox.appendChild(bar);
        if (mobileLimited) {
          const note = document.createElement('p');
          note.className = 'pdf-preview-mobile-note';
          note.textContent = 'Telefone PDF peržiūrai naudokite mygtuką „Atidaryti PDF naujame lange“ arba „Atsisiųsti PDF“. Žemiau pateiktas visas sutarties tekstas.';
          pdfBox.appendChild(note);
          if (htmlFallback) htmlFallback.hidden = false;
          pdfStatus.className = 'msg ok';
          pdfStatus.textContent = 'Sutarties PDF paruoštas (jūsų įmonės / IV rekvizitai bus įrašyti kitame pasirašymo žingsnyje).';
        } else {
          const frame = document.createElement('iframe');
          frame.className = 'pdf-preview-frame';
          frame.title = 'Pilnas sutarties projektas (PDF)';
          frame.src = contractPdfBlobUrl + '#view=FitH';
          pdfBox.appendChild(frame);
          pdfStatus.className = 'msg ok';
          pdfStatus.textContent = 'Rodoma pilna sutartis su Priedu Nr. 1 (jūsų įmonės / IV rekvizitai bus įrašyti kitame pasirašymo žingsnyje).';
        }
      })
      .catch(() => {
        if (seq !== contractPdfReqSeq) return;
        pdfStatus.className = 'msg warn';
        pdfStatus.textContent = 'Nepavyko užkrauti PDF peržiūros – rodoma sutarties teksto santrauka.';
        pdfBox.textContent = '';
        if (htmlFallback) htmlFallback.hidden = false;
      });
  }

  window.addEventListener('beforeunload', () => {
    if (contractPdfBlobUrl) { try { URL.revokeObjectURL(contractPdfBlobUrl); } catch {} }
  });

  function validLtDate(v) {
    const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return y >= 1000 && dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }

  const PRICE_REQUIRED_FIELDS = [
    { id: 'type', label: 'Veiklos forma', numeric: false },
    { id: 'vat', label: 'PVM statusas', numeric: false },
    { id: 'purchases', label: 'Gaunamos sąskaitos', numeric: true },
    { id: 'sales', label: 'Išrašomos sąskaitos', numeric: true },
    { id: 'bank', label: 'Banko operacijos', numeric: true },
    { id: 'employees', label: 'Darbuotojai', numeric: true },
    { id: 'bank-format', label: 'Banko išrašai', numeric: false },
  ];

  function missingPriceFields() {
    return PRICE_REQUIRED_FIELDS.filter(({ id, numeric }) => {
      const el = $(id);
      if (!el) return true;
      const v = String(el.value ?? '').trim();
      if (v === '') return true;
      if (numeric) {
        const n = Number(v);
        return !Number.isInteger(n) || n < 0;
      }
      return false;
    });
  }

  function hasAnyCalculatorInput() {
    const form = $('business');
    if (!form) return false;
    const fields = form.querySelectorAll('input, select');
    for (const el of fields) {
      if (el.type === 'checkbox') {
        if (el.checked) return true;
      } else if (String(el.value ?? '').trim() !== '') {
        return true;
      }
    }
    return false;
  }

  function refreshPrices() {
    switchQuantityScope();
    if ($('startdate') && $('service-start')) $('startdate').value = $('service-start').value;
    syncConditionalFields();
    PRICE_REQUIRED_FIELDS.forEach(({ id, numeric }) => {
      const el = $(id);
      if (!el) return;
      const v = String(el.value ?? '').trim();
      const ok = v !== '' && (!numeric || (Number.isInteger(Number(v)) && Number(v) >= 0));
      if (ok) el.classList.remove('invalid');
    });
    const missing = missingPriceFields();
    hasLiveInput = hasAnyCalculatorInput();
    hasQuote = missing.length === 0;
    const banner = $('calc-missing-msg');
    if (banner && !banner.hidden) {
      if (hasQuote) {
        banner.hidden = true;
      } else {
        banner.textContent = `Norėdami pasirinkti buhalterį ir peržiūrėti sutartį, užpildykite privalomus (*) laukus – trūksta: ${missing.map((f) => f.label).join(', ')}.`;
      }
    }
    const invoices = amount('purchases') + amount('sales');
    if ($('profile')) {
      $('profile').textContent = hasQuote
        ? `${$('type').value} · PVM: ${$('vat').value} · Darbuotojai: ${amount('employees')} · Sąskaitos: ${invoices} / mėn. · Banko op.: ${amount('bank')}`
        : hasLiveInput
          ? `Preliminarios kainos skaičiuojamos iš karto. Norėdami pasirinkti buhalterį, užpildykite privalomus (*) laukus (trūksta: ${missing.map((f) => f.label).join(', ')}).`
          : 'Vedant duomenis kainos skaičiuojasi iš karto. Pasirinkti buhalterį galėsite užpildę privalomus (*) laukus.';
    }
    render();
  }

  // Modalas „Apie buhalterį ir kainas“
  let modalEl = null, modalBodyEl = null, modalCardEl = null, modalCloseEl = null, lastTriggerEl = null;

  function ensureModal() {
    if (modalEl) return modalEl;
    modalEl = document.createElement('div');
    modalEl.className = 'provider-modal-backdrop';
    modalEl.id = 'provider-modal';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    modalEl.setAttribute('aria-labelledby', 'provider-modal-title');
    modalEl.hidden = true;
    modalEl.innerHTML = '<div class="provider-modal-card" tabindex="-1"><div class="provider-modal-header"><div class="pm-head"></div><button type="button" class="provider-modal-close" aria-label="Uždaryti">×</button></div><div class="provider-modal-body"></div></div>';
    document.body.appendChild(modalEl);
    modalCardEl = modalEl.querySelector('.provider-modal-card');
    modalCloseEl = modalEl.querySelector('.provider-modal-close');
    modalBodyEl = modalEl.querySelector('.provider-modal-body');
    modalCloseEl.addEventListener('click', closeModal);
    modalEl.addEventListener('click', (e) => { if (e.target === modalEl) closeModal(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modalEl && !modalEl.hidden) { e.preventDefault(); closeModal(); }
    });
    return modalEl;
  }

  function openModal(index, triggerEl) {
    const p = providers[index];
    if (!p) return;
    lastTriggerEl = triggerEl || null;
    ensureModal();
    const pr = p.pricing;
    const bf = pr.baseByForm || {};
    const ann = pr.annual || {};

    modalCardEl.querySelector('.pm-head').innerHTML = `
      ${p.avatarUrl ? `<div class="pm-monogram has-avatar"><img src="${esc(p.avatarUrl)}" alt="${esc(p.name)}"></div>` : `<div class="pm-monogram is-default-logo"><img src="/assets/favicon.svg" alt="${esc(p.name)}"></div>`}
      <div>
        <h2 id="provider-modal-title">${esc(p.name)}</h2>
        <span class="tag">${esc(p.tag)}</span>
      </div>`;

    const offeredChips = OPTIONAL_SERVICES
      .filter(([k]) => pr.rates && pr.rates[k] !== null && pr.rates[k] !== undefined)
      .map(([k, label]) => `<span class="pm-chip">${esc(label)} (${pr.rates[k] === 0 ? 'įskaičiuota' : eur(pr.rates[k])})</span>`)
      .join('');

    const revs = Number(p.reviews || 0);
    const clients = Number(p.clients || 0);
    const statsParts = [];
    if (revs > 0 && p.rating != null) {
      statsParts.push(`<span>★ <b>${Number(p.rating).toFixed(1).replace('.', ',')}</b> (${revs})</span>`);
    }
    if (clients > 0) {
      statsParts.push(`<span>Pasirinko <b>${clients}</b></span>`);
    }

    const fullBio = String(p.summary || p.desc || '').trim();
    const modalProfileHref = p.slug ? `imone/${encodeURIComponent(p.slug)}` : '';

    modalBodyEl.innerHTML = `
      ${statsParts.length ? `<div class="pm-stats">${statsParts.join('')}</div>` : ''}
      <div>
        <div class="eyebrow">Apie buhalterį</div>
        ${fullBio ? `<p class="pm-bio">${esc(fullBio)}</p>` : ''}
        <ul class="pm-features">${(p.features || []).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      </div>
      <div class="pm-specs-grid">
        <div class="pm-spec-item">
          <h4>Apskaitos programos</h4>
          <div class="pm-chips">${(p.software || []).map((s) => `<span class="pm-chip">${esc(s)}</span>`).join('')}</div>
          <p class="pm-footnote">Aptarnaujamos formos: ${esc((p.legalForms || []).join(', '))}</p>
        </div>
        <div class="pm-spec-item">
          <h4>Darbo tvarka</h4>
          <p class="pm-footnote">${esc((p.workStyle && p.workStyle.documents) || 'Elektroninis dokumentų pateikimas.')}</p>
          <p class="pm-footnote">${esc((p.workStyle && p.workStyle.communication) || 'Atsakymas per 3 darbo dienas.')}</p>
        </div>
      </div>
      <div class="pm-pricing-grid">
        <div class="pm-panel">
          <h4>Baziniai tarifai pagal veiklos formą</h4>
          <dl class="pm-rates">
            ${(() => {
              const isVatPct = pr.vatMode === 'percent' && pr.vatPercent != null && pr.vatPercent > 0;
              return [
                ['Individuali veikla', 'iv', 'IV'],
                ['MB', 'mb', 'MB'],
                ['UAB', 'uab', 'UAB'],
                ['IĮ', 'ii', 'IĮ'],
                ['VšĮ', 'vsi', 'VšĮ'],
              ].filter(([form]) => !Array.isArray(p.legalForms) || !p.legalForms.length || p.legalForms.includes(form))
                .filter(([, key]) => bf[`${key}_no_vat`] != null || bf[`${key}_vat`] != null)
                .map(([, key, short]) => {
                  const noV = bf[`${key}_no_vat`];
                  const vatV = bf[`${key}_vat`];
                  if (isVatPct) return `<div><dt>${short} be PVM</dt><dd>${noV != null ? `${noV} €` : '–'} (su PVM +${pr.vatPercent} %)</dd></div>`;
                  return `<div><dt>${short} be PVM / su PVM</dt><dd>${noV != null ? `${noV} €` : '–'} / ${vatV != null ? `${vatV} €` : '–'}</dd></div>`;
                }).join('');
            })()}
          </dl>
        </div>
        <div class="pm-panel">
          <h4>Kintamųjų įkainiai (be PVM)</h4>
          <dl class="pm-rates">
            ${pr.model === 'package' && pr.includedMode === 'combined'
              ? `${pr.included.totalOps > 0 ? `<div><dt>Įskaičiuota op. (kartu)</dt><dd>iki ${pr.included.totalOps} vnt.</dd></div>` : ''}
                 ${pr.rates.extraOp != null ? `<div><dt>Papildoma operacija</dt><dd>${eur(pr.rates.extraOp)}</dd></div>` : ''}`
              : `${(pr.rates.purchaseInvoice != null || pr.rates.saleInvoice != null) ? `<div><dt>Pirkimo / pardavimo sąskaita</dt><dd>${pr.rates.purchaseInvoice != null ? eur(pr.rates.purchaseInvoice) : '–'} / ${pr.rates.saleInvoice != null ? eur(pr.rates.saleInvoice) : '–'}</dd></div>` : ''}
                 ${(pr.rates.bankImport != null || pr.rates.bankPdf != null) ? `<div><dt>Banko op. (XML / PDF)</dt><dd>${pr.rates.bankImport != null ? eur(pr.rates.bankImport) : '–'} / ${pr.rates.bankPdf != null ? eur(pr.rates.bankPdf) : '–'}</dd></div>` : ''}`}
            ${pr.rates.employee != null ? `<div><dt>Darbuotojas / mėn.</dt><dd>${eur(pr.rates.employee)}</dd></div>` : ''}
            ${(!Array.isArray(p.legalForms) || !p.legalForms.length || p.legalForms.includes('MB')) && pr.rates.paidMember != null ? `<div><dt>MB nario išmokos / mėn.</dt><dd>${eur(pr.rates.paidMember)}</dd></div>` : ''}
            ${(() => {
              if (ann.included) return '<div><dt>Metinės deklaracijos</dt><dd>Įskaičiuota</dd></div>';
              const servesIv = !Array.isArray(p.legalForms) || !p.legalForms.length || p.legalForms.includes('Individuali veikla');
              const servesCo = !Array.isArray(p.legalForms) || !p.legalForms.length || ['MB', 'UAB', 'IĮ', 'VšĮ'].some((f) => p.legalForms.includes(f));
              const parts = [];
              if (servesIv && ann.ivBase != null) parts.push(['IV', `${ann.ivBase} €`]);
              if (servesCo && ann.base != null) parts.push(['įmonėms', `${ann.base} €`]);
              if (!parts.length) return '';
              return `<div><dt>Metinės (${parts.map((x) => x[0]).join(' / ')})</dt><dd>${parts.map((x) => x[1]).join(' / ')}</dd></div>`;
            })()}
            ${pr.rates.hourly != null && pr.rates.hourly > 0 ? `<div><dt>Papildomi darbai</dt><dd>${eur(pr.rates.hourly)} / val.</dd></div>` : ''}
            ${pr.oneOff && pr.oneOff.hireFire != null ? `<div><dt>Priėmimas / atleidimas</dt><dd>${pr.oneOff.hireFire === 0 ? 'Įskaičiuota' : eur(pr.oneOff.hireFire)}</dd></div>` : ''}
            ${pr.oneOff && pr.oneOff.interimReport != null ? `<div><dt>Tarpinis balansas</dt><dd>${pr.oneOff.interimReport === 0 ? 'Įskaičiuota' : eur(pr.oneOff.interimReport)}</dd></div>` : ''}
            ${pr.oneOff && pr.oneOff.extraDeclaration != null ? `<div><dt>Papildoma deklaracija</dt><dd>${pr.oneOff.extraDeclaration === 0 ? 'Įskaičiuota' : eur(pr.oneOff.extraDeclaration)}</dd></div>` : ''}
            ${pr.oneOff && pr.oneOff.docPrep != null ? `<div><dt>Sutarties / įsakymo paruošimas</dt><dd>${pr.oneOff.docPrep === 0 ? 'Įskaičiuota' : eur(pr.oneOff.docPrep)}</dd></div>` : ''}
          </dl>
        </div>
      </div>
      ${offeredChips ? `<div class="pm-spec-item"><h4>Teikiamos papildomos paslaugos</h4><div class="pm-chips">${offeredChips}</div></div>` : ''}
      ${revs > 0 && p.source === 'db' ? '<div id="pm-reviews-box" class="pm-reviews-box"></div>' : ''}
      ${modalProfileHref ? `<div class="pm-profile-actions"><a class="btn light" href="${modalProfileHref}">Atidaryti profilio puslapį →</a></div>` : ''}
    `;

    modalEl.hidden = false;
    modalCloseEl.focus({ preventScroll: true });

    if (revs > 0 && p.source === 'db') {
      const box = modalBodyEl.querySelector('#pm-reviews-box');
      if (box) {
        fetch(`/api/reviews?type=partner&partnerId=${encodeURIComponent(p.id)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (!d || !Array.isArray(d.reviews) || !d.reviews.length) return;
            box.innerHTML = `
              <h4>Patvirtintų klientų atsiliepimai</h4>
              <div class="pm-reviews-list">
                ${d.reviews.slice(0, 6).map((rv) => {
                  const stars = '★'.repeat(Math.max(1, Math.min(5, rv.rating || 5))) + '☆'.repeat(5 - Math.max(1, Math.min(5, rv.rating || 5)));
                  return `<article class="review-card">
                    <div class="review-card-head">
                      <span class="review-stars">${stars}</span>
                      <span class="review-date">${esc(String(rv.createdAt || '').slice(0, 10))}</span>
                    </div>
                    ${rv.comment ? `<p class="review-text">${esc(rv.comment)}</p>` : ''}
                    <div class="review-author">${esc(rv.authorLabel || 'Patvirtintas klientas')}</div>
                  </article>`;
                }).join('')}
              </div>`;
          })
          .catch(() => {});
      }
    }
  }

  function closeModal() {
    if (!modalEl || modalEl.hidden) return;
    modalEl.hidden = true;
    if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') lastTriggerEl.focus({ preventScroll: true });
    lastTriggerEl = null;
  }

  function openBreakdownModal(index, triggerEl) {
    const p = providers[index];
    if (!p) return;
    lastTriggerEl = triggerEl || null;
    ensureModal();
    modalCardEl.querySelector('.pm-head').innerHTML = `
      ${p.avatarUrl ? `<div class="pm-monogram has-avatar"><img src="${esc(p.avatarUrl)}" alt="${esc(p.name)}"></div>` : `<div class="pm-monogram is-default-logo"><img src="/assets/favicon.svg" alt="${esc(p.name)}"></div>`}
      <div>
        <h2 id="provider-modal-title">${esc(p.name)}</h2>
        <span class="tag">Kaip apskaičiuota kaina</span>
      </div>`;
    modalBodyEl.innerHTML = `
      <div class="pm-breakdown">
        <div class="price-breakdown">${breakdownContent(index)}</div>
        <div class="pm-breakdown-actions">
          <button type="button" class="btn light sm" id="pm-open-full-info">Apie buhalterį ir visus įkainius</button>
          <button type="button" class="btn sm" id="pm-select-from-breakdown">Pasirinkti buhalterį</button>
        </div>
      </div>`;
    const fullBtn = modalBodyEl.querySelector('#pm-open-full-info');
    if (fullBtn) fullBtn.addEventListener('click', () => openModal(index, lastTriggerEl));
    const selBtn = modalBodyEl.querySelector('#pm-select-from-breakdown');
    if (selBtn) {
      selBtn.addEventListener('click', () => {
        closeModal();
        const cardBtn = document.querySelector(`[data-select="${index}"]`);
        if (cardBtn) cardBtn.click();
      });
    }
    modalEl.hidden = false;
    modalCloseEl.focus({ preventScroll: true });
  }

  // Lietuviškas datos įvedimo formatuotojas ir kalendoriaus dialogas (išorinis kodas be inline script)
  function initDatePickers() {
    document.querySelectorAll('[data-lt-date]').forEach((el) => {
      el.addEventListener('input', () => {
        const day = el.dataset.ltDate === 'date';
        const digits = el.value.replace(/\D/g, '').slice(0, day ? 8 : 6);
        let formatted = digits.slice(0, 4);
        if (digits.length >= 4) formatted += '-' + digits.slice(4, 6);
        if (day && digits.length >= 6) formatted += '-' + digits.slice(6, 8);
        if (formatted !== el.value) {
          el.value = formatted;
          el.setSelectionRange(formatted.length, formatted.length);
        }
        const v = el.value;
        const match = v.match(day ? /^(\d{4})-(\d{2})-(\d{2})$/ : /^(\d{4})-(\d{2})$/);
        let valid = !v;
        if (match) {
          const y = Number(match[1]), m = Number(match[2]), d = day ? Number(match[3]) : 1;
          const dt = new Date(Date.UTC(y, m - 1, d));
          valid = y >= 1000 && dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
        }
        el.setCustomValidity(valid ? '' : day ? 'Įveskite galiojančią datą formatu MMMM-MM-DD.' : 'Įveskite galiojantį laikotarpį formatu MMMM-MM.');
      }, true);
    });

    const months = ['Sausis', 'Vasaris', 'Kovas', 'Balandis', 'Gegužė', 'Birželis', 'Liepa', 'Rugpjūtis', 'Rugsėjis', 'Spalis', 'Lapkritis', 'Gruodis'];
    const dialog = document.createElement('dialog');
    dialog.id = 'lt-calendar';
    dialog.lang = 'lt';
    dialog.setAttribute('aria-label', 'Pasirinkite datą');
    document.body.append(dialog);
    let target, year, month;
    const pad = (n) => String(n).padStart(2, '0');
    function choose(value) {
      target.value = value;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      dialog.close();
      target.focus();
    }
    function renderCal() {
      const monthOnly = target.dataset.ltDate === 'month';
      dialog.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center"><h3 style="font-size:16px">' + (monthOnly ? 'Pasirinkite mėnesį' : 'Pasirinkite datą') + '</h3><button type="button" class="calendar-close" aria-label="Uždaryti kalendorių">Uždaryti</button></div>' +
        '<div class="calendar-head"><button type="button" data-nav="-1" aria-label="Ankstesnis">‹</button><div>' +
        (!monthOnly ? '<select aria-label="Mėnuo" id="calendar-month">' + months.map((v, i) => `<option value="${i}" ${i === month ? 'selected' : ''}>${v}</option>`).join('') + '</select> ' : '') +
        '<select aria-label="Metai" id="calendar-year">' + Array.from({ length: 61 }, (_, i) => 2000 + i).map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('') +
        '</select></div><button type="button" data-nav="1" aria-label="Kitas">›</button></div><div class="calendar-grid ' + (monthOnly ? 'months' : '') + '"></div>';
      const grid = dialog.querySelector('.calendar-grid');
      if (monthOnly) {
        months.forEach((name, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = name;
          b.setAttribute('aria-pressed', String(target.value === `${year}-${pad(i + 1)}`));
          b.onclick = () => choose(`${year}-${pad(i + 1)}`);
          grid.append(b);
        });
      } else {
        ['Pr', 'An', 'Tr', 'Kt', 'Pn', 'Št', 'Sk'].forEach((v) => { const e = document.createElement('span'); e.textContent = v; grid.append(e); });
        const offset = (new Date(year, month, 1).getDay() + 6) % 7;
        for (let i = 0; i < offset; i++) grid.append(document.createElement('span'));
        for (let d = 1; d <= new Date(year, month + 1, 0).getDate(); d++) {
          const value = `${year}-${pad(month + 1)}-${pad(d)}`;
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = d;
          b.setAttribute('aria-pressed', String(target.value === value));
          b.onclick = () => choose(value);
          grid.append(b);
        }
      }
      dialog.querySelector('.calendar-close').onclick = () => dialog.close();
      dialog.querySelector('#calendar-year').onchange = (e) => { year = Number(e.target.value); renderCal(); };
      const ms = dialog.querySelector('#calendar-month');
      if (ms) ms.onchange = (e) => { month = Number(e.target.value); renderCal(); };
      dialog.querySelectorAll('[data-nav]').forEach((b) => {
        b.onclick = () => {
          const step = Number(b.dataset.nav);
          if (monthOnly) year += step;
          else { const dt = new Date(year, month + step, 1); year = dt.getFullYear(); month = dt.getMonth(); }
          year = Math.max(2000, Math.min(2060, year));
          renderCal();
        };
      });
    }
    document.querySelectorAll('[data-lt-date]').forEach((input) => {
      const wrap = document.createElement('div');
      wrap.className = 'date-entry';
      input.before(wrap);
      wrap.append(input);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'date-toggle';
      button.setAttribute('aria-label', 'Atidaryti kalendorių');
      button.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg>';
      wrap.append(button);
      button.onclick = () => {
        target = input;
        const now = new Date();
        const parts = input.value.split('-');
        year = Number(parts[0]) || now.getFullYear();
        month = parts[1] ? Number(parts[1]) - 1 : now.getMonth();
        if (month < 0 || month > 11) month = now.getMonth();
        renderCal();
        dialog.showModal();
      };
    });
  }

  async function loadProviders() {
    let list = null;
    try {
      const res = await fetch('/api/providers');
      if (res.ok) {
        const d = await res.json();
        if (d && Array.isArray(d.providers)) list = d.providers;
      }
    } catch {}
    if (list === null) {
      try {
        const res2 = await fetch('data/providers.json');
        if (res2.ok) list = await res2.json();
      } catch {}
    }
    providers = (Array.isArray(list) ? list : []).map(normalizeProvider);
    if ($('profile') && !hasQuote && !hasLiveInput) {
      $('profile').textContent = 'Vedant duomenis kainos skaičiuojasi iš karto. Pasirinkti buhalterį galėsite užpildę privalomus (*) laukus.';
    }
    render();
  }

  if ($('business')) {
    $('business').addEventListener('input', refreshPrices);
    $('business').addEventListener('change', refreshPrices);
    $('business').addEventListener('submit', (e) => { e.preventDefault(); refreshPrices(); });
    $('sort').addEventListener('change', render);
    if ($('filter-contract')) $('filter-contract').addEventListener('change', render);
    if ($('toggle-all-providers')) {
      $('toggle-all-providers').addEventListener('click', () => {
        showAllProviders = !showAllProviders;
        render();
        if (!showAllProviders && $('resultview')) {
          try { $('resultview').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch {}
        }
      });
    }
    $('back').addEventListener('click', () => view(1));
    $('back-bottom').addEventListener('click', () => view(1));
    if ($('contract-close')) $('contract-close').addEventListener('click', () => view(1));
    $('startdate').addEventListener('input', () => {
      const v = $('startdate').value.trim();
      $('service-start').value = v;
      $('startdate').classList.remove('invalid');
      $('startdate-msg').textContent = '';
      if (!v || validLtDate(v)) updateContract();
    });

    $('sign').addEventListener('click', () => {
      const currentProv = providers[selected];
      if (!currentProv || currentProv.isSample) return;
      const historical = historyOnly();
      const startVal = $('startdate').value.trim();
      if (!historical && !startVal) {
        $('startdate').classList.add('invalid');
        $('startdate-msg').textContent = 'Nurodykite pageidaujamą pradžios datą.';
        $('startdate').focus();
        return;
      }
      if (!historical && !validLtDate(startVal)) {
        $('startdate').classList.add('invalid');
        $('startdate-msg').textContent = 'Įveskite galiojančią datą formatu MMMM-MM-DD.';
        $('startdate').focus();
        return;
      }
      $('startdate').classList.remove('invalid');
      $('startdate-msg').textContent = '';
      // Sutartis pasirašoma tik užpildžius visus skaičiuoklės laukus, kad kaina ir apimtis būtų teisingos.
      const issues = quoteIssues();
      if (issues.length) {
        $('startdate-msg').textContent = `Grįžkite į skaičiuoklę ir užpildykite trūkstamus laukus. ${issues.slice(0, 2).join(' ')}`;
        return;
      }
      updateContract();
      const p = providers[selected];
      const q = quote(selected);
      const situationOpt = document.querySelector('#situation option:checked');
      const payload = {
        partnerId: p.source === 'db' ? p.id : null,
        providerName: p.name,
        contractMode: p.contractMode,
        templateName: p.templateName || null,
        hasTemplatePdf: !!p.hasTemplatePdf,
        priceEur: estimate(selected),
        annualEur: q.annual,
        // Kliento įvesti duomenys, pagal kuriuos serveris pats perskaičiuoja kainą (functions/_lib/pricing.js).
        quoteInput: (() => {
          const d = quoteData();
          return {
            ...d,
            legalForm: $('type').value,
            vat: $('vat').value,
            bankFormat: $('bank-format').value,
            members: $('type').value === 'MB' ? amount('members') : 0,
            assets: d.asset,
            vehicles: yes('has-vehicles') ? amount('vehicles') : 0,
          };
        })(),
        contractHtml: $('contracttext').innerHTML,
        summary: {
          legalForm: $('type').value,
          vat: $('vat').value,
          industry: $('industry').value,
          situation: situationOpt ? situationOpt.textContent : $('situation').value,
          employees: amount('employees'),
          invoices: amount('purchases') + amount('sales'),
          purchases: amount('purchases'),
          sales: amount('sales'),
          bank: amount('bank'),
          bankPayments: amount('bank-payments'),
          extraScope: buildExtraScopeSummary(),
          hourlyRate: p.pricing && p.pricing.rates ? p.pricing.rates.hourly : 0,
          oneOff: p.pricing && p.pricing.oneOff ? p.pricing.oneOff : null,
          startDate: historical ? '' : $('startdate').value,
        },
      };
      try { sessionStorage.setItem('storno-sign', JSON.stringify(payload)); } catch {}
      location.href = 'pasirasymas.html';
    });

    $('cards').addEventListener('click', (e) => {
      const breakBtn = e.target.closest('[data-price-breakdown]');
      if (breakBtn) {
        e.preventDefault();
        openBreakdownModal(Number(breakBtn.dataset.priceBreakdown), breakBtn);
        return;
      }
      const btn = e.target.closest('[data-provider-info]');
      if (!btn) return;
      e.preventDefault();
      openModal(Number(btn.dataset.providerInfo), btn);
    });

    async function loadPlatformReviews() {
      const section = $('platform-reviews');
      const grid = $('platform-reviews-grid');
      const summaryEl = $('platform-reviews-summary');
      if (!section || !grid) return;
      try {
        const res = await fetch('/api/reviews?type=platform');
        if (!res.ok) return;
        const d = await res.json();
        if (!d || !d.count || !Array.isArray(d.reviews) || !d.reviews.length) return;
        if (summaryEl && d.average != null) {
          summaryEl.textContent = `Vidurkis: ★ ${Number(d.average).toFixed(1).replace('.', ',')} (${d.count}). Atsiliepimus pateikia tik sutartis pasirašę klientai.`;
        }
        grid.innerHTML = d.reviews.slice(0, 6).map((rv) => {
          const v = Math.max(1, Math.min(5, Math.round(Number(rv.rating) || 5)));
          const stars = '★'.repeat(v) + '☆'.repeat(5 - v);
          return `<article class="review-card">
            <div class="review-card-head">
              <span class="review-stars" aria-label="${v} iš 5">${stars}</span>
              <span class="review-date">${esc(String(rv.createdAt || '').slice(0, 10))}</span>
            </div>
            ${rv.comment ? `<p class="review-text">${esc(rv.comment)}</p>` : ''}
            <div class="review-author">${esc(rv.authorLabel || 'Patvirtintas klientas')}</div>
          </article>`;
        }).join('');
        section.hidden = false;
      } catch {}
    }

    initDatePickers();
    syncConditionalFields();
    loadProviders();
    loadPlatformReviews();
  }
})();
