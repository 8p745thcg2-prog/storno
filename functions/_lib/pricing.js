// ============================================================================
// STORNO SKAIČIUOKLĖS KINTAMIEJI, KAINODAROS SKAIČIAVIMAS IR KOMISINIO TAISYKLĖ
// ============================================================================
// Šiame faile vienoje vietoje aprašyti visi Storno skaičiuoklės kintamieji.
// Kai užsakovė pateiks galutinius skaičiuoklės kintamuosius, pakanka atnaujinti
// STORNO_CALCULATOR_VARIABLES ir DEFAULT_PRICING žemiau (ir atitinkamus laukus
// app.js bei assets/partneris.js).

// Storno komisinis naujiems buhalteriams = 50 % skaičiuoklėje apskaičiuotos kliento mėnesio kainos (be minimumo ir maksimumo).
// Buhalteriams, užsiregistravusiems PRIEŠ 2026-12-17 (Europe/Vilnius), paliekamos ankstesnės sąlygos:
// 1 mėnesio kaina, ne mažiau 50 € ir ne daugiau 200 €.
export const COMMISSION_RATE = 0.5;
export const COMMISSION_RATE_FROM_ISO = '2026-12-16T22:00:00.000Z';
const LEGACY_COMMISSION_MIN_EUR = 50;
const LEGACY_COMMISSION_MAX_EUR = 200;
export const REFUND_WINDOW_DAYS = 30;

// Ankstyvųjų buhalterių pasiūlymas: prisijungusiems iki 2026-12-31 23:59:59 (Europe/Vilnius, UTC+2)
// ir nurodytiems partneriams taikomas ne didesnis kaip 50 € komisinis už sutartis iki 2027-01-31 23:59:59 (Europe/Vilnius, UTC+2).
export const EARLY_PROMO_COMMISSION_EUR = 50;
export const EARLY_PROMO_JOIN_UNTIL_ISO = '2026-12-31T21:59:59.999Z';
export const EARLY_PROMO_VALID_UNTIL_ISO = '2027-01-31T21:59:59.999Z';
export const EARLY_PROMO_EXPLICIT_EMAILS = [
  'apskaita.spektras@gmail.com',
  'buhalterijadabar@gmail.com',
];
const EARLY_PROMO_EMAIL_SET = new Set(EARLY_PROMO_EXPLICIT_EMAILS.map((e) => e.toLowerCase()));

export function isLegacyCommissionPartner(partnerCreatedAt) {
  const createdMs = partnerCreatedAt ? Date.parse(partnerCreatedAt) : NaN;
  return Number.isFinite(createdMs) && createdMs < Date.parse(COMMISSION_RATE_FROM_ISO);
}

// Storno komisinio formulė: naujiems buhalteriams vienkartinis komisinis lygus 50 % skaičiuoklėje
// apskaičiuotos kliento mėnesio kainos (be minimumo ir maksimumo). Jei nurodyta partnerCreatedAt ir
// buhalteris užsiregistravo iki 2026-12-17, taikoma ankstesnė taisyklė (1 mėn. kaina, 50–200 €).
export function calculateCommissionEur(monthlyClientFee, partnerCreatedAt = null) {
  const fee = Number(monthlyClientFee);
  if (isLegacyCommissionPartner(partnerCreatedAt)) {
    if (!Number.isFinite(fee) || fee <= 0) return LEGACY_COMMISSION_MIN_EUR;
    return Math.round(Math.min(LEGACY_COMMISSION_MAX_EUR, Math.max(LEGACY_COMMISSION_MIN_EUR, fee)) * 100) / 100;
  }
  if (!Number.isFinite(fee) || fee <= 0) return 0;
  return Math.round(fee * COMMISSION_RATE * 100) / 100;
}

export function getPartnerCommissionPromo({ partnerCreatedAt = null, partnerEmails = [], now = new Date() } = {}) {
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  const joinUntilMs = Date.parse(EARLY_PROMO_JOIN_UNTIL_ISO);
  const validUntilMs = Date.parse(EARLY_PROMO_VALID_UNTIL_ISO);
  const normalizedEmails = Array.isArray(partnerEmails)
    ? partnerEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
    : [];
  const matchesExplicit = normalizedEmails.some((e) => EARLY_PROMO_EMAIL_SET.has(e));
  const createdMs = partnerCreatedAt ? Date.parse(partnerCreatedAt) : NaN;
  const joinedInTime = Number.isFinite(createdMs) && createdMs <= joinUntilMs;
  const eligible = matchesExplicit || joinedInTime;
  const active = eligible && Number.isFinite(nowMs) && nowMs <= validUntilMs;
  return {
    active,
    eligible,
    fixedEur: EARLY_PROMO_COMMISSION_EUR,
    joinUntil: '2026-12-31',
    validUntil: '2027-01-31',
    label: 'Komisinis už pasirašytą sutartį – ne daugiau kaip 50 € iki sausio 31 d.',
  };
}

export function calculateEffectiveCommissionEur(monthlyClientFee, opts = {}) {
  const standardEur = calculateCommissionEur(monthlyClientFee, opts.partnerCreatedAt);
  const promo = getPartnerCommissionPromo(opts);
  const commissionEur = promo.active ? Math.min(standardEur, promo.fixedEur) : standardEur;
  return { commissionEur, standardEur, promo };
}

// 30 dienų grąžinimo garantijos pabaigos data nuo apmokėjimo / pasirašymo momento.
export function refundDeadlineIso(fromDate = new Date()) {
  const base = fromDate instanceof Date ? fromDate : new Date(fromDate);
  return new Date(base.getTime() + REFUND_WINDOW_DAYS * 864e5).toISOString();
}

export const OPTIONAL_RATE_KEYS = [
  'svs', 'cash', 'register', 'asset', 'vehicle', 'trip', 'fx',
  'euReport', 'oss', 'intrastat', 'stockSummary', 'stock',
  'bankPayment', 'bClass', 'access', 'hr', 'report',
];

const OPTIONAL_RATE_SET = new Set(OPTIONAL_RATE_KEYS);

// Visi Storno skaičiuoklės kintamieji, kuriems buhalteris savo paskyroje nustato kainas.
export const STORNO_CALCULATOR_VARIABLES = {
  baseByForm: [
    { key: 'iv_no_vat', label: 'Individuali veikla (be PVM)', unit: '€ / mėn.', defaultValue: 40 },
    { key: 'iv_vat', label: 'Individuali veikla (PVM mokėtojas)', unit: '€ / mėn.', defaultValue: 65 },
    { key: 'mb_no_vat', label: 'MB (be PVM)', unit: '€ / mėn.', defaultValue: 90 },
    { key: 'mb_vat', label: 'MB (PVM mokėtojas)', unit: '€ / mėn.', defaultValue: 115 },
    { key: 'uab_no_vat', label: 'UAB (be PVM)', unit: '€ / mėn.', defaultValue: 110 },
    { key: 'uab_vat', label: 'UAB (PVM mokėtojas)', unit: '€ / mėn.', defaultValue: 135 },
    { key: 'ii_no_vat', label: 'IĮ (be PVM)', unit: '€ / mėn.', defaultValue: 75 },
    { key: 'ii_vat', label: 'IĮ (PVM mokėtojas)', unit: '€ / mėn.', defaultValue: 100 },
    { key: 'vsi_no_vat', label: 'VšĮ (be PVM)', unit: '€ / mėn.', defaultValue: 80 },
    { key: 'vsi_vat', label: 'VšĮ (PVM mokėtojas)', unit: '€ / mėn.', defaultValue: 105 },
  ],
  included: [
    { key: 'purchases', label: 'Į bazę įskaičiuota pirkimo sąskaitų', unit: 'vnt. / mėn.', defaultValue: 10 },
    { key: 'sales', label: 'Į bazę įskaičiuota pardavimo sąskaitų', unit: 'vnt. / mėn.', defaultValue: 10 },
    { key: 'bank', label: 'Į bazę įskaičiuota banko operacijų', unit: 'vnt. / mėn.', defaultValue: 20 },
    { key: 'totalOps', label: 'Bendras įskaičiuotų operacijų limitas (pirkimai + pardavimai + bankas)', unit: 'vnt. / mėn.', defaultValue: 50 },
    { key: 'employees', label: 'Į bazę įskaičiuota darbuotojų', unit: 'asm.', defaultValue: 1 },
  ],
  rates: [
    { key: 'purchaseInvoice', label: 'Pirkimo sąskaita', unit: '€ / vnt.', defaultValue: 1.5 },
    { key: 'saleInvoice', label: 'Pardavimo sąskaita', unit: '€ / vnt.', defaultValue: 1.0 },
    { key: 'extraOp', label: 'Papildoma operacija virš bendro limito', unit: '€ / vnt.', defaultValue: 0.7 },
    { key: 'bankImport', label: 'Banko operacija (XML importas)', unit: '€ / vnt.', defaultValue: 0.3 },
    { key: 'bankPdf', label: 'Banko operacija (PDF išrašas)', unit: '€ / vnt.', defaultValue: 0.65 },
    { key: 'employee', label: 'Darbuotojo apskaita', unit: '€ / mėn.', defaultValue: 18 },
    { key: 'paidMember', label: 'MB nario išmokų apskaita', unit: '€ / mėn.', defaultValue: 8 },
    { key: 'hourly', label: 'Papildomi darbai / konsultacijos', unit: '€ / val.', defaultValue: 60 },
    { key: 'svs', label: 'SVS Lietuvoje PVM priežiūra', unit: '€ / mėn.', defaultValue: null, optional: true },
    { key: 'cash', label: 'Kasos pajamų / išlaidų orderis', unit: '€ / vnt.', defaultValue: null, optional: true },
    { key: 'register', label: 'Kasos aparato priežiūra', unit: '€ / vnt.', defaultValue: null, optional: true },
    { key: 'asset', label: 'Ilgalaikio turto vienetas', unit: '€ / vnt.', defaultValue: null, optional: true },
    { key: 'vehicle', label: 'Transporto priemonės kuro apskaita', unit: '€ / vnt.', defaultValue: null, optional: true },
    { key: 'trip', label: 'Komandiruotės apskaita', unit: '€ / vnt.', defaultValue: null, optional: true },
    { key: 'fx', label: 'Priemoka už sąskaitą ne EUR', unit: '+ € / vnt.', defaultValue: null, optional: true },
    { key: 'euReport', label: 'ES pardavimų deklaravimas (i.SAF / FR0564)', unit: '€ / mėn.', defaultValue: null, optional: true },
    { key: 'oss', label: 'OSS / IOSS deklaravimas', unit: '€ / mėn.', defaultValue: null, optional: true },
    { key: 'intrastat', label: 'Intrastat ataskaita', unit: '€ / mėn.', defaultValue: null, optional: true },
    { key: 'stockSummary', label: 'Suminė prekių apskaita', unit: '€ / mėn.', defaultValue: null, optional: true },
    { key: 'stock', label: 'Kiekinė prekių apskaita', unit: '€ / mėn.', defaultValue: null, optional: true },
    { key: 'bankPayment', label: 'Bankinio pavedimo suvedimas', unit: '€ / vnt.', defaultValue: null, optional: true },
    { key: 'bClass', label: 'Išmokos fiz. asmenims (nuoma, autorinės, pajamos natūra)', unit: '€ / vnt.', defaultValue: null, optional: true },
    { key: 'access', label: 'Papildoma apskaitos programos prieiga', unit: '€ / mėn.', defaultValue: null, optional: true },
    { key: 'hr', label: 'Personalo dokumentas (priėmimas, atleidimas, atostogos)', unit: '€ / vnt.', defaultValue: null, optional: true },
    { key: 'report', label: 'Papildoma valdymo ataskaita', unit: '€ / vnt.', defaultValue: null, optional: true },
  ],
  annual: [
    { key: 'ivBase', label: 'Metinė deklaracija IV (GPM311)', unit: '€ / m.', defaultValue: 45 },
    { key: 'base', label: 'Metinės ataskaitos įmonėms (MB / UAB / IĮ / VšĮ)', unit: '€ / m.', defaultValue: 150 },
    { key: 'zeroBase', label: 'Nulinės (0) metinės deklaracijos ir ataskaitos', unit: '€ / m.', defaultValue: null, optional: true },
    { key: 'member', label: 'MB nario metinės paslaugos', unit: '€ / asm.', defaultValue: 8 },
    { key: 'employee', label: 'Darbuotojo metinės paslaugos', unit: '€ / asm.', defaultValue: 4 },
    { key: 'asset', label: 'Ilgalaikio turto metinės paslaugos', unit: '€ / vnt.', defaultValue: 2 },
    { key: 'vehicle', label: 'Transporto metinės paslaugos', unit: '€ / vnt.', defaultValue: 15 },
  ],
  oneOff: [
    { key: 'hireFire', label: 'Darbuotojo priėmimas / atleidimas (su dokumentais)', unit: '€ / vnt.', defaultValue: null, optional: true },
    { key: 'interimReport', label: 'Tarpinis balansas ir pelno (nuostolių) ataskaita', unit: '€ / vnt.', defaultValue: null, optional: true },
    { key: 'extraDeclaration', label: 'Papildoma ar tikslinama deklaracija (NT, tarša, paskolos, FR0600)', unit: '€ / vnt.', defaultValue: null, optional: true },
    { key: 'docPrep', label: 'Sutarties ar įsakymo paruošimas', unit: '€ / vnt.', defaultValue: null, optional: true },
  ],
};

export function defaultPricing() {
  const baseByForm = {};
  for (const item of STORNO_CALCULATOR_VARIABLES.baseByForm) baseByForm[item.key] = item.defaultValue;
  const included = {};
  for (const item of STORNO_CALCULATOR_VARIABLES.included) included[item.key] = item.defaultValue;
  included.invoices = included.purchases + included.sales;
  const rates = {};
  for (const item of STORNO_CALCULATOR_VARIABLES.rates) rates[item.key] = item.optional ? null : item.defaultValue;
  rates.invoice = rates.purchaseInvoice;
  const annual = { included: false };
  for (const item of STORNO_CALCULATOR_VARIABLES.annual) annual[item.key] = item.optional ? null : item.defaultValue;
  const oneOff = {};
  for (const item of STORNO_CALCULATOR_VARIABLES.oneOff) oneOff[item.key] = null;
  return {
    model: 'package',
    includedMode: 'split',
    baseMode: 'by_form',
    vatMode: 'fixed',
    vatAddon: 25,
    vatPercent: 20,
    customVatByForm: false,
    base: 90,
    minimum: 40,
    baseByForm,
    included,
    rates,
    annual,
    oneOff,
  };
}

function num(v, fallback, min = 0, max = 100000) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(max, Math.max(min, n)) * 100) / 100;
}

// Papildomų paslaugų skaičius: null / '' / undefined = paslaugos neteikia (null),
// 0 = teikia (įskaičiuota į bazinę kainą), > 0 = teikia už nurodytą įkainį.
function optNum(v, min = 0, max = 10000) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.round(Math.min(max, Math.max(min, n)) * 100) / 100;
}

function formPrefix(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  if (s === 'iv' || s === 'idv' || s.startsWith('individuali veikla')) return 'iv';
  if (s === 'mb' || s.startsWith('mažoji bendrija') || s.startsWith('mazoji bendrija')) return 'mb';
  if (s === 'uab' || s.startsWith('uždaroji akcinė') || s.startsWith('uzdaroji akcine')) return 'uab';
  if (s === 'iį' || s === 'ii' || s.startsWith('individuali įmon') || s.startsWith('individuali imon')) return 'ii';
  if (s === 'všį' || s === 'vsi' || s.startsWith('viešoji įstaiga') || s.startsWith('viesoji istaiga')) return 'vsi';
  return null;
}

export function sanitizePricing(input, { servedLegalForms } = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const model = src.model === 'itemized' ? 'itemized' : 'package';
  const includedMode = src.includedMode === 'combined' ? 'combined' : 'split';

  const servedPrefixes = Array.isArray(servedLegalForms) && servedLegalForms.length
    ? new Set(servedLegalForms.map(formPrefix).filter(Boolean))
    : null;
  const serves = (prefix) => !servedPrefixes || servedPrefixes.size === 0 || servedPrefixes.has(prefix);
  const servesCompany = ['mb', 'uab', 'ii', 'vsi'].some(serves);

  const rawVatAddon = optNum(src.vatAddon, 0, 50000);
  const rawVatPercent = optNum(src.vatPercent, 0, 200);
  const explicitVatMode = src.vatMode === 'fixed' || src.vatMode === 'percent' || src.vatMode === 'by_form'
    ? src.vatMode
    : (typeof src.customVatByForm === 'boolean' ? (src.customVatByForm ? 'by_form' : 'fixed') : null);

  const baseByForm = {};
  const hasBbf = !!(src.baseByForm && typeof src.baseByForm === 'object');
  const round2 = (v) => Math.round(Number(v) * 100) / 100;
  for (const prefix of ['iv', 'mb', 'uab', 'ii', 'vsi']) {
    const kNo = `${prefix}_no_vat`;
    const kVat = `${prefix}_vat`;
    if (!serves(prefix)) {
      baseByForm[kNo] = null;
      baseByForm[kVat] = null;
      continue;
    }
    const noVat = hasBbf ? optNum(src.baseByForm[kNo], 0, 50000) : null;
    let vatVal = hasBbf ? optNum(src.baseByForm[kVat], 0, 50000) : null;
    if (vatVal === null && noVat !== null) {
      if (explicitVatMode === 'percent' && rawVatPercent !== null) {
        vatVal = round2(noVat * (1 + rawVatPercent / 100));
      } else if (explicitVatMode !== 'by_form' && rawVatAddon !== null) {
        vatVal = round2(noVat + rawVatAddon);
      }
    }
    baseByForm[kNo] = noVat;
    baseByForm[kVat] = vatVal;
  }

  const srcInc = src.included && typeof src.included === 'object' ? src.included : {};
  const hasSplitInc = srcInc.purchases != null || srcInc.sales != null;
  const legacyInvInc = srcInc.invoices != null ? Math.round(num(srcInc.invoices, 0, 0, 10000)) : null;
  const included = {};
  for (const item of STORNO_CALCULATOR_VARIABLES.included) {
    let fallback = 0;
    if (!hasSplitInc && legacyInvInc != null) {
      if (item.key === 'purchases') fallback = Math.ceil(legacyInvInc / 2);
      if (item.key === 'sales') fallback = Math.floor(legacyInvInc / 2);
    }
    included[item.key] = model === 'itemized' ? 0 : Math.round(num(srcInc[item.key], fallback, 0, 10000));
  }
  included.invoices = model === 'itemized' ? 0 : (included.purchases + included.sales);

  const srcRates = src.rates && typeof src.rates === 'object' ? src.rates : {};
  const legacyInvRate = optNum(srcRates.invoice, 0, 10000);
  const rates = {};
  for (const item of STORNO_CALCULATOR_VARIABLES.rates) {
    if (OPTIONAL_RATE_SET.has(item.key)) {
      rates[item.key] = optNum(srcRates[item.key], 0, 10000);
    } else if (item.key === 'paidMember' && !serves('mb')) {
      rates[item.key] = null;
    } else if (item.key === 'purchaseInvoice' || item.key === 'saleInvoice') {
      rates[item.key] = optNum(srcRates[item.key], 0, 10000) ?? legacyInvRate;
    } else {
      rates[item.key] = optNum(srcRates[item.key], 0, 10000);
    }
  }
  rates.invoice = legacyInvRate != null && srcRates.purchaseInvoice == null ? legacyInvRate : rates.purchaseInvoice;

  const annual = { included: Boolean(src.annual && src.annual.included) };
  for (const item of STORNO_CALCULATOR_VARIABLES.annual) {
    if (item.key === 'ivBase' && !serves('iv')) {
      annual[item.key] = null;
    } else if (item.key === 'base' && !servesCompany) {
      annual[item.key] = null;
    } else if (item.key === 'member' && !serves('mb')) {
      annual[item.key] = null;
    } else {
      annual[item.key] = optNum(src.annual && src.annual[item.key], 0, 50000);
    }
  }
  const oneOff = {};
  for (const item of STORNO_CALCULATOR_VARIABLES.oneOff) {
    oneOff[item.key] = optNum(src.oneOff && src.oneOff[item.key], 0, 50000);
  }
  const noVatVals = ['iv_no_vat', 'mb_no_vat', 'uab_no_vat', 'ii_no_vat', 'vsi_no_vat']
    .map((k) => baseByForm[k])
    .filter((v) => v !== null && Number.isFinite(v));
  const minNoVat = noVatVals.length ? Math.min(...noVatVals) : null;
  const base = optNum(src.base, 0, 50000) ?? (baseByForm.mb_no_vat ?? noVatVals[0] ?? null);
  const minimum = optNum(src.minimum, 0, 50000) ?? (minNoVat !== null && base !== null ? Math.min(minNoVat, base) : (minNoVat ?? base));
  const allSameNoVat = noVatVals.length > 0 && noVatVals.every((v) => v === noVatVals[0]);
  const baseMode = src.baseMode === 'uniform' || src.baseMode === 'by_form'
    ? src.baseMode
    : (allSameNoVat ? 'uniform' : 'by_form');
  const diffs = ['iv', 'mb', 'uab', 'ii', 'vsi']
    .filter((k) => baseByForm[`${k}_no_vat`] !== null && baseByForm[`${k}_vat`] !== null)
    .map((k) => baseByForm[`${k}_vat`] - baseByForm[`${k}_no_vat`]);
  const allSameDiff = diffs.length > 0 && diffs.every((d) => Math.abs(d - diffs[0]) < 0.01);
  const vatAddon = rawVatAddon ?? (diffs.length ? Math.max(0, round2(diffs[0])) : null);
  const vatPercent = rawVatPercent;
  let vatMode = explicitVatMode || (diffs.length ? (allSameDiff ? 'fixed' : 'by_form') : 'fixed');
  const customVatByForm = vatMode === 'by_form';
  return { model, includedMode, baseMode, vatMode, vatAddon, vatPercent, customVatByForm, base, minimum, baseByForm, included, rates, annual, oneOff };
}

export function baseFormKey(legalForm, vatStatus) {
  const isVat = vatStatus === 'Taip';
  const f = String(legalForm || '').toLowerCase();
  if (f.includes('individuali')) return isVat ? 'iv_vat' : 'iv_no_vat';
  if (f === 'mb') return isVat ? 'mb_vat' : 'mb_no_vat';
  if (f === 'uab') return isVat ? 'uab_vat' : 'uab_no_vat';
  if (f === 'iį' || f === 'ii') return isVat ? 'ii_vat' : 'ii_no_vat';
  if (f === 'všį' || f === 'vsi') return isVat ? 'vsi_vat' : 'vsi_no_vat';
  return null;
}

export function calculateQuote(pricingRaw, input = {}, { servedLegalForms } = {}) {
  const round2 = (v) => Math.round(Number(v) * 100) / 100;
  const p = sanitizePricing(pricingRaw, { servedLegalForms });
  const isVatPercent = input.vat === 'Taip' && p.vatMode === 'percent';
  const key = baseFormKey(input.legalForm, isVatPercent ? 'Ne' : input.vat);

  const servedPrefixes = Array.isArray(servedLegalForms) && servedLegalForms.length
    ? new Set(servedLegalForms.map(formPrefix).filter(Boolean))
    : null;
  const reqPrefix = formPrefix(input.legalForm);
  let unsupportedForm = false;
  if (servedPrefixes && servedPrefixes.size > 0 && reqPrefix && !servedPrefixes.has(reqPrefix)) {
    unsupportedForm = true;
  }
  if (key && p.baseByForm[key] == null) {
    unsupportedForm = true;
  }

  const basePrice = round2(key && p.baseByForm[key] != null ? p.baseByForm[key] : (p.base ?? 0));
  const hasSplitInput = input.purchases != null || input.sales != null;
  const purchases = Math.max(0, Number(input.purchases) || 0);
  const sales = Math.max(0, Number(input.sales) || 0);
  const invoices = Math.max(0, Number(input.invoices) || 0);
  const bank = Math.max(0, Number(input.bank) || 0);
  const employees = Math.max(0, Number(input.employees) || 0);
  const paidMember = String(input.legalForm || '').toLowerCase() === 'mb'
    ? Math.max(0, Number(input.paidMember) || 0)
    : 0;
  const rows = [{ label: 'Bazinis mėnesio mokestis pagal veiklos formą ir PVM statusą', value: basePrice }];
  const missingServices = [];

  const add = (label, count, rate, inc = 0) => {
    if (rate == null) return;
    const billable = Math.max(0, count - inc);
    if (billable > 0 && rate > 0) {
      rows.push({ label: `${label} (${billable} × ${rate.toFixed(2).replace('.', ',')} €)`, value: round2(billable * rate) });
    }
  };

  if (p.model === 'package' && p.includedMode === 'combined') {
    const totalOps = (hasSplitInput ? purchases + sales : invoices) + bank;
    add('Papildomos operacijos virš bendro limito', totalOps, p.rates.extraOp, p.included.totalOps);
  } else {
    if (hasSplitInput) {
      add('Pirkimo sąskaitos', purchases, p.rates.purchaseInvoice, p.included.purchases);
      add('Pardavimo sąskaitos', sales, p.rates.saleInvoice, p.included.sales);
    } else {
      add('Sąskaitos virš įskaičiuoto kiekio', invoices, p.rates.invoice, p.included.invoices);
    }
    add('Banko operacijos', bank, input.bankFormat === 'pdf' ? p.rates.bankPdf : p.rates.bankImport, p.included.bank);
  }
  add('Darbuotojų apskaita', employees, p.rates.employee, p.included.employees);
  add('MB narių išmokų apskaita', paidMember, p.rates.paidMember, 0);

  const optionalInputs = {
    svs: input.vat === 'SVS' ? 1 : Math.max(0, Number(input.svs) || 0),
    cash: Math.max(0, Number(input.cash) || 0),
    register: Math.max(0, Number(input.register) || 0),
    asset: Math.max(0, Number(input.asset ?? input.assets) || 0),
    vehicle: Math.max(0, Number(input.vehicle ?? input.vehicles) || 0),
    trip: Math.max(0, Number(input.trip ?? input.trips) || 0),
    fx: Math.max(0, Number(input.fx) || 0),
    euReport: Math.max(0, Number(input.euReport) || 0),
    oss: Math.max(0, Number(input.oss) || 0),
    intrastat: Math.max(0, Number(input.intrastat) || 0),
    stockSummary: Math.max(0, Number(input.stockSummary) || 0),
    stock: Math.max(0, Number(input.stock) || 0),
    bankPayment: Math.max(0, Number(input.bankPayment) || 0),
    bClass: Math.max(0, Number(input.bClass) || 0),
    access: Math.max(0, Number(input.access) || 0),
    hr: Math.max(0, Number(input.hr) || 0),
    report: Math.max(0, Number(input.report) || 0),
  };

  for (const item of STORNO_CALCULATOR_VARIABLES.rates) {
    if (!item.optional) continue;
    const count = optionalInputs[item.key] || 0;
    if (count <= 0) continue;
    const rate = p.rates[item.key];
    if (rate === null) {
      missingServices.push(item.label);
    } else if (rate > 0) {
      rows.push({
        label: count === 1 ? item.label : `${item.label} (${count} × ${rate.toFixed(2).replace('.', ',')} €)`,
        value: round2(count * rate),
      });
    }
  }

  if (isVatPercent && p.vatPercent != null && p.vatPercent > 0) {
    const beforeVat = round2(rows.reduce((sum, r) => sum + r.value, 0));
    const vatExtra = round2(beforeVat * (p.vatPercent / 100));
    if (vatExtra > 0) rows.push({ label: `PVM mokėtojo priedas (+${p.vatPercent} %)`, value: vatExtra });
  }

  const subtotal = round2(rows.reduce((sum, r) => sum + r.value, 0));
  if (p.minimum != null && subtotal < p.minimum) rows.push({ label: 'Priedas iki minimalaus mokesčio', value: round2(p.minimum - subtotal) });
  const monthly = round2(rows.reduce((sum, r) => sum + r.value, 0));

  let annual = 0;
  if (!p.annual.included) {
    const isIv = String(input.legalForm || '').toLowerCase().includes('individuali');
    const annBase = isIv ? (p.annual.ivBase ?? 0) : (p.annual.base ?? 0);
    const isMb = String(input.legalForm || '').toLowerCase() === 'mb';
    const members = isMb ? Math.max(0, Number(input.members) || 0) : 0;
    const assets = Math.max(0, Number(input.assets ?? input.asset) || 0);
    const vehicles = Math.max(0, Number(input.vehicles ?? input.vehicle) || 0);
    annual = round2(
      round2(annBase) +
      round2(members * (p.annual.member ?? 0)) +
      round2(employees * (p.annual.employee ?? 0)) +
      round2(assets * (p.annual.asset ?? 0)) +
      round2(vehicles * (p.annual.vehicle ?? 0))
    );
  }

  return {
    eligible: !unsupportedForm && missingServices.length === 0,
    unsupportedForm,
    missingServices,
    monthly,
    annual,
    commissionEur: calculateCommissionEur(monthly),
    rows,
  };
}
