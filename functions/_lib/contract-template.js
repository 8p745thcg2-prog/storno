// ============================================================================
// STORNO SUTARČIŲ ŠABLONAI IR PDF GENERAVIMAS
// ============================================================================
// 1. STANDARTINĖ STORNO SUTARTIS (STANDARD_CONTRACT_TEMPLATE):
//    Storno standartinė buhalterinės apskaitos paslaugų sutartis su
//    automatiškai įrašomais šalių, apimties, kainos ir terminų duomenimis.
// 2. BUHALTERIO SAVO SĄLYGŲ PDF + STORNO UŽSAKYMO PRIEDAS:
//    renderCustomOrderAppendix sugeneruoja Storno užsakymo priedą (be
//    vidinės Storno komisinio sąlygos) ir per pdf-lib sujungia jo puslapius
//    su buhalterio įkeltu PDF failu į vieną vientisą pasirašomą PDF dokumentą
//    (o sugadinto seno PDF atveju saugiai įterpia kaip /EmbeddedFiles priedą).

import { PDFDocument } from 'pdf-lib';
import { PdfDoc } from './pdf.js';

export const STORNO_OPERATOR = {
  brand: 'Storno',
  name: 'Viktorija Andrulytė',
  legalForm: 'Individuali veikla, pažyma Nr. 1455349',
  email: 'info@storno.lt',
  phone: '+370 641 11306',
  domain: 'storno.lt',
};

export const DEMO_PARTNER = {
  name: 'UAB „Tiksli apskaita“ (pavyzdinis teikėjas)',
  legalForm: 'UAB',
  code: '300000000',
  vat: 'LT100000000000',
  address: 'Gedimino pr. 1, LT-01103 Vilnius',
  representative: 'Vardenis Pavardenis',
  position: 'direktorius',
  basis: 'įstatus',
  email: 'info@storno.lt',
  phone: '+370 641 11306',
  bank: 'LT00 0000 0000 0000 0000',
};

// Galimi {{...}} šablono kintamieji standartinei Storno sutarčiai:
// {{contract_number}}, {{contract_date}}, {{partner_party_line}}, {{client_party_line}},
// {{partner_name}}, {{client_name}}, {{scope_summary}}, {{monthly_price_eur}},
// {{annual_price_text}}, {{start_date}}, {{operator_full}}, {{operator_email}}, {{operator_phone}}
export const STANDARD_CONTRACT_TEMPLATE = {
  version: 'storno-standard-v2',
  title: 'BUHALTERINĖS APSKAITOS PASLAUGŲ SUTARTIS',
  preamble:
    '{{partner_party_line}} (toliau – Paslaugų teikėjas), ir {{client_party_line}} (toliau – Klientas), toliau kartu vadinamos Šalimis, sudarė šią buhalterinės apskaitos paslaugų sutartį (toliau – Sutartis).',
  sections: [
    {
      id: 'parties_and_scope',
      title: 'ŠALYS IR PASLAUGŲ APIMTIS',
      items: [
        'Paslaugų teikėjas įsipareigoja tvarkyti Kliento buhalterinę apskaitą, rengti ir teikti privalomas mokesčių deklaracijas bei finansines ataskaitas pagal Lietuvos Respublikos teisės aktus, o Klientas įsipareigoja laiku pateikti apskaitos dokumentus ir mokėti sutartą atlyginimą.',
        'Pradinė paslaugų apimtis nustatoma pagal Kliento platformoje storno.lt pateiktus duomenis: {{scope_summary}}. Pageidaujama paslaugų teikimo pradžia: {{start_date}}.',
        'Paslaugų teikėjas tvarko Kliento buhalterinę apskaitą nuo Sutartyje nurodytos paslaugų teikimo pradžios datos ({{start_date}}). Ankstesnių laikotarpių apskaitos patikrinimas, atstatymas, klaidų taisymas ar kitos į pradinę apimtį neįtrauktos papildomos paslaugos derinamos atskirai raštu tarp Kliento ir Paslaugų teikėjo.',
      ],
    },
    {
      id: 'price_and_changes',
      title: 'KAINA, ATSISKAITYMAI IR KADA KAINA GALI KEISTIS',
      items: [
        'Pradinė mėnesinė paslaugų kaina pagal Kliento skaičiuoklėje nurodytas apimtis – {{monthly_price_eur}} Eur per mėnesį (be PVM). Jei Paslaugų teikėjas yra PVM mokėtojas, prie nurodytų kainų papildomai pridedamas teisės aktuose nustatyto dydžio PVM. {{annual_price_text}}',
        'Kaina gali keistis, jei faktiškai pasikeičia Kliento mėnesinių dokumentų (pirkimo/pardavimo sąskaitų, banko operacijų, pavedimų), darbuotojų skaičius, PVM mokėtojo statusas ar atsiranda papildomos paslaugos (pvz., sandėlio, užsienio sandorių, OSS/IOSS, Intrastat apskaita), skaičiuojant pagal Paslaugų teikėjo skaičiuoklėje nurodytus kintamųjų įkainius.',
        'Apie planuojamą bazinių įkainių keitimą, nesusijusį su apimties padidėjimu, Paslaugų teikėjas praneša Klientui raštu ne vėliau kaip prieš 30 kalendorinių dienų. Klientas apmoka sąskaitą per 10 kalendorinių dienų nuo jos išrašymo.',
        'Klientui vėluojant apmokėti sąskaitą daugiau kaip 15 kalendorinių dienų, Paslaugų teikėjas, iš anksto raštu (el. paštu) įspėjęs Klientą, turi teisę sustabdyti paslaugų teikimą iki visiško skolos padengimo ir neatsako už tokio sustabdymo metu kilusius deklaracijų ar kitus vėlavimus.',
      ],
    },
    {
      id: 'documents_delivery',
      title: 'DOKUMENTŲ PATEIKIMO TERMINAI, ĮGALIOJIMAI IR BŪDAS',
      items: [
        'Klientas visus einamojo mėnesio pirminius apskaitos dokumentus (pirkimo ir pardavimo sąskaitas, banko išrašus, darbo užmokesčio ir personalo duomenis) pateikia Paslaugų teikėjui ne vėliau kaip iki kito mėnesio 5 darbo dienos.',
        'Klientas per 3 darbo dienas nuo Sutarties įsigaliojimo (arba iki paslaugų pradžios datos) suteikia Paslaugų teikėjui būtinus atstovavimo įgaliojimus valstybinėse elektroninėse sistemose (VMI EDS, i.MAS, Sodra EDAS, Registrų centras) ir, jei reikia, peržiūros prieigas prie banko sąskaitų išrašų.',
        'Dokumentai pateikiami elektroniniu būdu per Paslaugų teikėjo nurodytą apskaitos sistemą, savitarną arba suderintą saugų el. pašto kanalą. Apskaitos dokumentai per platformą Storno nesiunčiami.',
      ],
    },
    {
      id: 'liability',
      title: 'ATSAKOMYBĖ UŽ KLAIDAS IR VĖLAVIMUS',
      items: [
        'Paslaugų teikėjas atsako už buhalterinės apskaitos tvarkymo ir deklaracijų pateikimo teisingumą bei terminus, jei Klientas laiku ir tiksliai pateikė visus būtinus dokumentus, įgaliojimus ir informaciją.',
        'Paslaugų teikėjas neatsako už baudas, delspinigius ar kitas pasekmes, atsiradusias dėl to, kad Klientas pavėlavo pateikti dokumentus ar įgaliojimus, pateikė netikslius ar neišsamius duomenis arba nesilaikė Paslaugų teikėjo pateiktų rašytinių rekomendacijų.',
      ],
    },
    {
      id: 'confidentiality_gdpr',
      title: 'KONFIDENCIALUMAS IR ASMENS DUOMENŲ TVARKYMAS',
      items: [
        'Šalys įsipareigoja saugoti konfidencialią informaciją, gautą vykdant šią Sutartį, ir neatskleisti jos tretiesiems asmenims be kitos Šalies rašytinio sutikimo, išskyrus Lietuvos Respublikos teisės aktuose numatytus atvejus.',
        'Asmens duomenys (darbuotojų, vadovų, partnerių ir klientų duomenys) tvarkomi laikantis Bendrojo duomenų apsaugos reglamento (ES) 2016/679 (BDAR) reikalavimų tik apskaitos paslaugų vykdymo ir teisinių prievolių tikslais.',
      ],
    },
    {
      id: 'termination',
      title: 'SUTARTIES GALIOJIMAS, NUTRAUKIMAS IR DUOMENŲ PERDAVIMAS',
      items: [
        'Sutartis įsigalioja, kai ją kvalifikuotais elektroniniais parašais pasirašo abi Šalys, ir galioja neterminuotai.',
        'Kiekviena Šalis turi teisę nutraukti Sutartį, raštu (el. paštu) įspėjusi kitą Šalį ne vėliau kaip prieš 30 kalendorinių dienų. Nutraukus Sutartį ir Klientui visiškai atsiskaičius už faktiškai suteiktas paslaugas, Paslaugų teikėjas per 10 darbo dienų perduoda Klientui sukauptus apskaitos registrus (didžiąją knygą, likučius, finansines ataskaitas) ir pirminius dokumentus elektroniniu formatu.',
      ],
    },
    {
      id: 'platform_disclaimer',
      title: 'PLATFORMOS VAIDMUO (SVARBI PASTABA)',
      items: [
        'Šalys aiškiai patvirtina ir supranta, kad internetinė platforma Storno (storno.lt), kurią valdo {{operator_full}} (el. paštas {{operator_email}}, tel. {{operator_phone}}), yra tik informacinė ir techninė tarpininkavimo priemonė ir NĖRA šios buhalterinės apskaitos paslaugų sutarties šalis. Klientui platformos naudojimas yra nemokamas.',
        'Visos teisės, pareigos, atsakomybė už apskaitos paslaugų kokybę, kainos taikymą ir tarpusavio atsiskaitymus kyla išimtinai tarp Kliento ir Paslaugų teikėjo.',
      ],
    },
  ],
};

export const CLIENT_FIELDS = [
  'name', 'code', 'vat', 'address', 'representative', 'position', 'basis', 'email', 'phone', 'bank',
];

export const LIMITS = {
  name: 200, code: 20, vat: 16, address: 250, representative: 120, position: 80, basis: 120, email: 120, phone: 30, bank: 40,
};

// Kliento duomenų patikra serveryje (tinka ir įmonėms su 9 sk. kodu, ir IV pažymos Nr.).
export function validateClient(input) {
  const errors = {};
  const c = {};
  for (const f of CLIENT_FIELDS) {
    const v = String((input && input[f]) ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    if (v.length > LIMITS[f]) errors[f] = 'Per ilga reikšmė';
    c[f] = v;
  }
  for (const f of ['name', 'code', 'address', 'representative', 'position', 'email']) {
    if (!c[f]) errors[f] = 'Privalomas laukas';
  }
  if (c.code && !/^\d{6,11}$/.test(c.code)) errors.code = 'Įmonės kodas (9 sk.) arba IV pažymos numeris';
  if (c.vat && !/^(LT)?(\d{9}|\d{12})$/i.test(c.vat.replace(/\s/g, ''))) errors.vat = 'Neteisingas PVM kodas';
  if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email)) errors.email = 'Neteisingas el. paštas';
  if (!c.basis) c.basis = 'įstatus';
  return { ok: Object.keys(errors).length === 0, errors, client: c };
}

function ltDate(d) {
  const months = ['sausio', 'vasario', 'kovo', 'balandžio', 'gegužės', 'birželio', 'liepos', 'rugpjūčio', 'rugsėjo', 'spalio', 'lapkričio', 'gruodžio'];
  return `${d.getFullYear()} m. ${months[d.getMonth()]} ${d.getDate()} d.`;
}

function partyLine(p) {
  const vat = p.vat ? `, PVM mokėtojo kodas ${p.vat}` : '';
  const codeLabel = p.legalForm && String(p.legalForm).toLowerCase().includes('individuali')
    ? `individualios veiklos pažymos Nr. ${p.code || 'nenurodytas'}`
    : `juridinio asmens kodas ${p.code || 'nenurodytas'}`;
  return `${p.name}, ${codeLabel}${vat}, buveinės / veiklos adresas ${p.address || 'nenurodytas'}, atstovaujamas (-a) ${p.position || 'atstovo'} ${p.representative || p.name}, veikiančio (-ios) pagal ${p.basis || 'įstatus'}`;
}

function fillPlaceholders(text, vars) {
  return String(text).replace(/\{\{([a-z0-9_]+)\}\}/gi, (_, key) => (vars[key] !== undefined ? String(vars[key]) : `{{${key}}}`));
}

function buildScopeSummary(summary = {}) {
  const parts = [];
  if (summary.legalForm) parts.push(`veiklos forma – ${summary.legalForm}`);
  if (summary.vat) parts.push(`PVM statusas – ${summary.vat}`);
  if (summary.industry) parts.push(`veiklos sritis – ${summary.industry}`);
  if (summary.situation) parts.push(`situacija – ${summary.situation}`);
  if (summary.employees !== undefined && summary.employees !== '') parts.push(`darbuotojų skaičius – ${summary.employees}`);
  const hasSplitInvoices = (summary.purchases !== undefined && summary.purchases !== '') || (summary.sales !== undefined && summary.sales !== '');
  if (hasSplitInvoices) {
    if (summary.purchases !== undefined && summary.purchases !== '') parts.push(`pirkimo sąskaitos / mėn. – ${summary.purchases}`);
    if (summary.sales !== undefined && summary.sales !== '') parts.push(`pardavimo sąskaitos / mėn. – ${summary.sales}`);
  } else if (summary.invoices !== undefined && summary.invoices !== '') {
    parts.push(`sąskaitų per mėn. – ${summary.invoices}`);
  }
  if (summary.bank !== undefined && summary.bank !== '') parts.push(`banko išrašo operacijos / mėn. – ${summary.bank}`);
  if (summary.bankPayments !== undefined && summary.bankPayments !== '' && Number(summary.bankPayments) > 0) {
    parts.push(`banko pavedimų suvedimas / mėn. – ${summary.bankPayments}`);
  }
  if (summary.extraScope) parts.push(`papildomos paslaugos – ${summary.extraScope}`);
  return parts.length ? parts.join('; ') : 'pagal Kliento Storno skaičiuoklėje pateiktas apimtis';
}

function buildAnnualAndExtraPriceText(annualEur, summary, partner) {
  const hourlyRate = Number((summary && summary.hourlyRate) || (partner && partner.pricing && partner.pricing.rates && partner.pricing.rates.hourly) || 0);
  const oo = (summary && summary.oneOff) || (partner && partner.pricing && partner.pricing.oneOff) || {};
  const ooParts = [];
  const addOneOff = (val, label) => {
    if (val === null || val === undefined || val === '') return;
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return;
    ooParts.push(n === 0 ? `${label} – įskaičiuota` : `${label} – ${n.toFixed(2).replace('.', ',')} Eur`);
  };
  addOneOff(oo.hireFire, 'darbuotojo priėmimas / atleidimas');
  addOneOff(oo.interimReport, 'tarpinis balansas');
  addOneOff(oo.extraDeclaration, 'papildoma deklaracija');
  addOneOff(oo.docPrep, 'sutarties / įsakymo paruošimas');

  return (annualEur > 0
    ? `Metinių deklaracijų mokestis – ${Number(annualEur).toFixed(2).replace('.', ',')} Eur (be PVM).`
    : 'Metinių deklaracijų parengimas įskaičiuotas arba derinamas pagal Paslaugų teikėjo skaičiuoklėje nurodytas sąlygas.') +
    (hourlyRate > 0 ? ` Papildomų darbų ir konsultacijų valandinis įkainis – ${hourlyRate.toFixed(2).replace('.', ',')} Eur/val. (be PVM).` : '') +
    (ooParts.length ? ` Vienkartiniai įkainiai (be PVM): ${ooParts.join('; ')}.` : '');
}

function appendSignatureBlock(doc, partner, client) {
  doc.ensure(240);
  doc.paragraph('ŠALIŲ REKVIZITAI IR PARAŠAI', { bold: true, align: 'center', spaceBefore: 14, spaceAfter: 8 });
  const req = (p) => [
    p.name,
    p.code ? `Kodas / IV pažyma: ${p.code}` : '',
    p.vat ? `PVM mokėtojo kodas ${p.vat}` : 'Ne PVM mokėtojas',
    p.address || '',
    p.bank ? `A. s. ${p.bank}` : '',
    p.email ? `El. paštas ${p.email}` : '',
    p.phone ? `Tel. ${p.phone}` : '',
  ].filter(Boolean);
  const L = req(partner);
  const R = req(client);
  const rows = [{ cells: ['Paslaugų teikėjas (buhalteris)', 'Klientas'], bold: true }];
  for (let i = 0; i < Math.max(L.length, R.length); i++) rows.push({ cells: [L[i] || '', R[i] || ''] });
  rows.push({ cells: [cap(partner.position || 'Atstovas'), cap(client.position || 'Atstovas')], spaceBefore: 18 });
  rows.push({ cells: [partner.representative || partner.name, client.representative || client.name] });
  rows.push({ cells: ['Pasirašyta kvalifikuotu el. parašu', 'Pasirašyta kvalifikuotu el. parašu'], spaceBefore: 6 });
  doc.columns(rows);
}

// Tikras puslapis-po-puslapio dviejų PDF dokumentų sujungimas (pdf-lib).
export async function mergePdfBytes(firstPdfBytes, secondPdfBytes) {
  const merged = await PDFDocument.load(firstPdfBytes);
  const second = await PDFDocument.load(secondPdfBytes);
  const copiedPages = await merged.copyPages(second, second.getPageIndices());
  for (const page of copiedPages) merged.addPage(page);
  return new Uint8Array(await merged.save());
}

// 1 variantas: Storno standartinė sutartis (automatiškai įrašomi buhalterio, kliento ir kainos duomenys).
export async function renderStandardContract({
  number,
  date = new Date(),
  client,
  partner = DEMO_PARTNER,
  priceEur = 90,
  annualEur = 0,
  summary = {},
  demo = false,
}) {
  const doc = new PdfDoc({ title: `Storno apskaitos paslaugų sutartis Nr. ${number}`, footer: `Storno sutartis Nr. ${number}` });
  const vars = {
    contract_number: number,
    contract_date: ltDate(date),
    partner_party_line: partyLine(partner),
    client_party_line: partyLine(client),
    partner_name: partner.name,
    client_name: client.name,
    scope_summary: buildScopeSummary(summary),
    monthly_price_eur: Number(priceEur).toFixed(2).replace('.', ','),
    annual_price_text: buildAnnualAndExtraPriceText(annualEur, summary, partner),
    start_date: summary.startDate || 'suderinama su Paslaugų teikėju',
    operator_full: `${STORNO_OPERATOR.name} (${STORNO_OPERATOR.legalForm})`,
    operator_email: STORNO_OPERATOR.email,
    operator_phone: STORNO_OPERATOR.phone,
  };

  if (demo) doc.paragraph('DEMONSTRACINĖ VERSIJA – TEISINĖS GALIOS NETURI', { bold: true, size: 9, align: 'center', spaceAfter: 10 });
  doc.paragraph(STANDARD_CONTRACT_TEMPLATE.title, { bold: true, size: 14, align: 'center', spaceAfter: 2 });
  doc.paragraph(`Nr. ${number} (Storno standartinė sutartis)`, { size: 11, align: 'center', spaceAfter: 2 });
  doc.paragraph(ltDate(date), { size: 11, align: 'center', spaceAfter: 16 });
  doc.paragraph(fillPlaceholders(STANDARD_CONTRACT_TEMPLATE.preamble, vars), { spaceAfter: 12 });

  STANDARD_CONTRACT_TEMPLATE.sections.forEach((sec, i) => {
    doc.paragraph(`${i + 1}. ${sec.title}`, { bold: true, spaceBefore: 6, spaceAfter: 4 });
    sec.items.forEach((item, j) => {
      doc.paragraph(fillPlaceholders(item, vars), { indent: 28, label: `${i + 1}.${j + 1}.` });
    });
  });

  appendSignatureBlock(doc, partner, client);
  return doc.save();
}

// 2 variantas: Storno užsakymo priedas + tiesiogiai prijungti buhalterio įkeltų sąlygų PDF puslapiai.
export async function renderCustomOrderAppendix({
  number,
  date = new Date(),
  client,
  partner = DEMO_PARTNER,
  priceEur = 90,
  annualEur = 0,
  summary = {},
  templateName = 'buhalterio-salygos.pdf',
  templateSha256 = '',
  templatePdfBytes = null,
  demo = false,
}) {
  // Patikriname, ar buhalterio PDF tinkamas tikram puslapių sujungimui per pdf-lib.
  let canMergePages = false;
  let customPageCount = 0;
  if (templatePdfBytes && templatePdfBytes.length) {
    try {
      const parsed = await PDFDocument.load(templatePdfBytes);
      customPageCount = parsed.getPageCount();
      canMergePages = customPageCount > 0;
    } catch {
      canMergePages = false;
    }
  }

  const doc = new PdfDoc({
    title: `Storno užsakymo priedas Nr. ${number}`,
    footer: `Storno užsakymo priedas Nr. ${number}`,
  });

  if (demo) doc.paragraph('DEMONSTRACINĖ VERSIJA – TEISINĖS GALIOS NETURI', { bold: true, size: 9, align: 'center', spaceAfter: 10 });
  doc.paragraph('STORNO PLATFORMOS UŽSAKYMO PRIEDAS', { bold: true, size: 14, align: 'center', spaceAfter: 2 });
  doc.paragraph(`Prie Paslaugų teikėjo sąlygų dokumento („${templateName}“)` , { size: 10, align: 'center', spaceAfter: 2 });
  doc.paragraph(`Užsakymo Nr. ${number} · ${ltDate(date)}`, { size: 11, align: 'center', spaceAfter: 14 });

  doc.paragraph(
    `Šis Storno užsakymo priedas (toliau – Priedas) yra neatskiriama buhalterinių paslaugų sutarties, sudaromos tarp ${partyLine(partner)} (toliau – Paslaugų teikėjas) ir ${partyLine(client)} (toliau – Klientas) pagal Paslaugų teikėjo įkeltas sąlygas „${templateName}“, dalis.`,
    { spaceAfter: 10 }
  );

  const attachedNote = canMergePages
    ? `Originalus Paslaugų teikėjo PDF dokumentas (${customPageCount} psl.) yra tiesiogiai prijungtas tolesniuose šio bendro PDF dokumento puslapiuose ir užantspauduojamas tuo pačiu kvalifikuotu el. parašu.`
    : templatePdfBytes && templatePdfBytes.length
      ? 'Originalus Paslaugų teikėjo PDF dokumentas yra įterptas šiame pasirašomame PDF faile kaip neatskiriamas priedas (/EmbeddedFiles) ir užantspauduojamas tuo pačiu kvalifikuotu el. parašu.'
      : 'Klientas prieš pasirašydamas susipažino su Paslaugų teikėjo įkeltu sąlygų dokumentu platformoje storno.lt.';

  const sections = [
    ['PASIRINKTA PASLAUGŲ APIMTIS IR KAINA', [
      `Kliento Storno skaičiuoklėje nurodyta apimtis: ${buildScopeSummary(summary)}. Pageidaujama pradžios data: ${summary.startDate || 'derinama atskirai'}.`,
      `Apskaičiuota mėnesinė paslaugų kaina: ${Number(priceEur).toFixed(2).replace('.', ',')} Eur / mėn. (be PVM). Jei Paslaugų teikėjas yra PVM mokėtojas, prie nurodytų kainų papildomai pridedamas teisės aktuose nustatyto dydžio PVM. ${buildAnnualAndExtraPriceText(annualEur, summary, partner)}`,
      'Kaina tikslinama pasikeitus faktiniam dokumentų ar darbuotojų kiekiui pagal Paslaugų teikėjo Storno skaičiuoklėje paskelbtus kintamųjų įkainius. Ankstesnių laikotarpių apskaitos sutvarkymas derinamas atskirai raštu.',
    ]],
    ['PRIDĖTAS PASLAUGŲ TEIKĖJO SĄLYGŲ DOKUMENTAS (PDF)', [
      `Failo pavadinimas: ${templateName}.` + (templateSha256 ? ` Kontrolinė suma (SHA-256): ${templateSha256}.` : ''),
      attachedNote,
    ]],
    ['PLATFORMOS VAIDMUO (SVARBI PASTABA)', [
      `Šalys aiškiai patvirtina ir supranta, kad internetinė platforma Storno (storno.lt), kurią valdo ${STORNO_OPERATOR.name} (${STORNO_OPERATOR.legalForm}, el. paštas ${STORNO_OPERATOR.email}, tel. ${STORNO_OPERATOR.phone}), yra tik informacinė ir techninė tarpininkavimo priemonė ir NĖRA šios buhalterinių paslaugų sutarties šalis. Klientui platformos naudojimas yra nemokamas.`,
      'Visos teisės, pareigos, atsakomybė už apskaitos paslaugų kokybę, kainos taikymą ir tarpusavio atsiskaitymus kyla išimtinai tarp Kliento ir Paslaugų teikėjo.',
    ]],
  ];

  sections.forEach(([title, items], i) => {
    doc.paragraph(`${i + 1}. ${title}`, { bold: true, spaceBefore: 6, spaceAfter: 4 });
    items.forEach((t, j) => doc.paragraph(t, { indent: 28, label: `${i + 1}.${j + 1}.` }));
  });

  appendSignatureBlock(doc, partner, client);

  if (canMergePages) {
    const appendixBytes = await doc.save();
    try {
      return await mergePdfBytes(appendixBytes, templatePdfBytes);
    } catch {
      // Saugus atsarginis variantas, jei pdf-lib negalėtų perrašyti konkretaus PDF objekto.
    }
  }

  if (templatePdfBytes && templatePdfBytes.length) {
    doc.attachFile({
      filename: templateName,
      bytes: templatePdfBytes,
      description: 'Buhalterio (Paslaugų teikėjo) sutarties sąlygos (PDF)',
    });
  }
  return doc.save();
}

// Atgalinio suderinamumo pseudonimas esamiems testams / demo maršrutams.
export const renderDemoContract = renderStandardContract;

function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
