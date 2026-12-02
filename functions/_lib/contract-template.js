// ============================================================================
// STORNO SUTARČIŲ ŠABLONAI IR PDF GENERAVIMAS
// ============================================================================
// 1. STANDARTINĖ STORNO SUTARTIS (STANDARD_CONTRACT_TEMPLATE):
//    Kai užsakovė parengs galutinį standartinės sutarties tekstą, jį galima
//    tiesiogiai įstatyti į STANDARD_CONTRACT_TEMPLATE.sections žemiau,
//    išlaikant {{...}} kintamųjų žymas.
// 2. BUHALTERIO SAVO SĄLYGŲ PDF + STORNO UŽSAKYMO PRIEDAS:
//    renderCustomOrderAppendix sugeneruoja oficialų Storno užsakymo priedą su
//    apimtimi, kaina, komisinio/grąžinimo ir platformos sąlygomis bei įterpia
//    buhalterio įkeltą PDF failą (/EmbeddedFiles) pasirašymui el. parašu.

import { PdfDoc } from './pdf.js';
import { calculateCommissionEur } from './pricing.js';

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
  version: 'storno-standard-v1',
  title: 'BUHALTERINĖS APSKAITOS PASLAUGŲ SUTARTIS',
  preamble:
    '{{partner_party_line}} (toliau – Paslaugų teikėjas), ir {{client_party_line}} (toliau – Klientas), toliau kartu vadinamos Šalimis, sudarė šią buhalterinės apskaitos paslaugų sutartį (toliau – Sutartis).',
  // >>> VIETA GALUTINIAM UŽSAKOVĖS STANDARTINĖS SUTARTIES TEKSTUI <<<
  sections: [
    {
      id: 'parties_and_scope',
      title: 'ŠALYS IR PASLAUGŲ APIMTIS',
      items: [
        'Paslaugų teikėjas įsipareigoja tvarkyti Kliento buhalterinę apskaitą, rengti ir teikti privalomas mokesčių deklaracijas bei finansines ataskaitas pagal Lietuvos Respublikos teisės aktus, o Klientas įsipareigoja laiku pateikti apskaitos dokumentus ir mokėti sutartą atlyginimą.',
        'Pradinė paslaugų apimtis nustatoma pagal Kliento platformoje storno.lt pateiktus duomenis: {{scope_summary}}. Pageidaujama paslaugų teikimo pradžia: {{start_date}}.',
        'Papildomos ar individualios paslaugos (pvz., ankstesnių laikotarpių apskaitos sutvarkymas, nestandartinės ataskaitos), kurios nėra įtrauktos į pradinę apimtį, derinamos atskirai raštu tarp Kliento ir Paslaugų teikėjo.',
      ],
    },
    {
      id: 'price_and_changes',
      title: 'KAINA IR KADA JI GALI KEISTIS',
      items: [
        'Pradinė mėnesinė paslaugų kaina pagal Kliento skaičiuoklėje nurodytas apimtis – {{monthly_price_eur}} Eur per mėnesį (be PVM). {{annual_price_text}}',
        'Kaina gali keistis, jei faktiškai pasikeičia Kliento mėnesinių dokumentų (pirkimo/pardavimo sąskaitų, banko operacijų), darbuotojų skaičius, PVM mokėtojo statusas ar atsiranda papildomos paslaugos (pvz., sandėlio, užsienio sandorių, OSS/IOSS apskaita), skaičiuojant pagal Paslaugų teikėjo skaičiuoklėje nurodytus kintamųjų įkainius.',
        'Apie planuojamą bazinių įkainių keitimą, nesusijusį su apimties padidėjimu, Paslaugų teikėjas praneša Klientui raštu ne vėliau kaip prieš 30 kalendorinių dienų. Klientas apmoka sąskaitą per 10 kalendorinių dienų nuo jos išrašymo.',
      ],
    },
    {
      id: 'documents_delivery',
      title: 'DOKUMENTŲ PATEIKIMO TERMINAI IR BŪDAS',
      items: [
        'Klientas visus einamojo mėnesio pirminius apskaitos dokumentus (pirkimo ir pardavimo sąskaitas, banko išrašus, darbo užmokesčio ir personalo duomenis) pateikia Paslaugų teikėjui ne vėliau kaip iki kito mėnesio 5 darbo dienos.',
        'Dokumentai pateikiami elektroniniu būdu per Paslaugų teikėjo nurodytą apskaitos sistemą, savitarną arba suderintą saugų el. pašto kanalą. Dokumentai per platformą Storno nesiunčiami.',
      ],
    },
    {
      id: 'liability',
      title: 'ATSAKOMYBĖ UŽ KLAIDAS IR VĖLAVIMUS',
      items: [
        'Paslaugų teikėjas atsako už buhalterinės apskaitos tvarkymo ir deklaracijų pateikimo teisingumą bei terminus, jei Klientas laiku ir tiksliai pateikė visus būtinus dokumentus ir informaciją.',
        'Paslaugų teikėjas neatsako už baudas, delspinigius ar kitas pasekmes, atsiradusias dėl to, kad Klientas pavėlavo pateikti dokumentus, pateikė netikslius ar neišsamius duomenis arba nesilaikė Paslaugų teikėjo pateiktų rašytinių rekomendacijų.',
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
      title: 'SUTARTIES GALIOJIMAS IR NUTRAUKIMAS',
      items: [
        'Sutartis įsigalioja, kai ją kvalifikuotais elektroniniais parašais pasirašo abi Šalys, ir galioja neterminuotai.',
        'Kiekviena Šalis turi teisę nutraukti Sutartį, raštu (el. paštu) įspėjusi kitą Šalį ne vėliau kaip prieš 30 kalendorinių dienų. Nutraukus Sutartį, Šalys pilnai atsiskaito už faktiškai suteiktas paslaugas, o Paslaugų teikėjas perduoda Klientui sukauptą apskaitos bazę ir dokumentus.',
      ],
    },
    {
      id: 'platform_disclaimer',
      title: 'PLATFORMOS VAIDMUO (SVARBI PASTABA)',
      items: [
        'Šalys aiškiai patvirtina ir supranta, kad internetinė platforma Storno (storno.lt), kurią valdo {{operator_full}} (el. paštas {{operator_email}}, tel. {{operator_phone}}), yra tik informacinė ir techninė tarpininkavimo priemonė ir NĖRA šios buhalterinės apskaitos paslaugų sutarties šalis.',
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
  if (summary.invoices !== undefined && summary.invoices !== '') parts.push(`sąskaitų per mėn. – ${summary.invoices}`);
  return parts.length ? parts.join('; ') : 'pagal Kliento Storno skaičiuoklėje pateiktas apimtis';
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
  const hourlyRate = Number((summary && summary.hourlyRate) || (partner && partner.pricing && partner.pricing.rates && partner.pricing.rates.hourly) || 0);
  const oo = (summary && summary.oneOff) || (partner && partner.pricing && partner.pricing.oneOff) || {};
  const ooParts = [];
  if (Number(oo.hireFire) > 0) ooParts.push(`darbuotojo priėmimas / atleidimas – ${Number(oo.hireFire).toFixed(2).replace('.', ',')} Eur`);
  if (Number(oo.interimReport) > 0) ooParts.push(`tarpinis balansas – ${Number(oo.interimReport).toFixed(2).replace('.', ',')} Eur`);
  if (Number(oo.extraDeclaration) > 0) ooParts.push(`papildoma deklaracija – ${Number(oo.extraDeclaration).toFixed(2).replace('.', ',')} Eur`);
  if (Number(oo.docPrep) > 0) ooParts.push(`sutarties / įsakymo paruošimas – ${Number(oo.docPrep).toFixed(2).replace('.', ',')} Eur`);
  const vars = {
    contract_number: number,
    contract_date: ltDate(date),
    partner_party_line: partyLine(partner),
    client_party_line: partyLine(client),
    partner_name: partner.name,
    client_name: client.name,
    scope_summary: buildScopeSummary(summary),
    monthly_price_eur: Number(priceEur).toFixed(2).replace('.', ','),
    annual_price_text: (annualEur > 0
      ? `Metinių deklaracijų mokestis – ${Number(annualEur).toFixed(2).replace('.', ',')} Eur (be PVM).`
      : 'Metinių deklaracijų parengimas įskaičiuotas arba derinamas pagal Paslaugų teikėjo skaičiuoklėje nurodytas sąlygas.') +
      (hourlyRate > 0 ? ` Papildomų darbų ir konsultacijų valandinis įkainis – ${hourlyRate.toFixed(2).replace('.', ',')} Eur/val. (be PVM).` : '') +
      (ooParts.length ? ` Vienkartiniai įkainiai (be PVM): ${ooParts.join('; ')}.` : ''),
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

// 2 variantas: Buhalterio įkeltos sąlygos (PDF) + Storno platformos užsakymo priedas.
export async function renderCustomOrderAppendix({
  number,
  date = new Date(),
  client,
  partner = DEMO_PARTNER,
  priceEur = 90,
  annualEur = 0,
  summary = {},
  commissionEur = null,
  templateName = 'buhalterio-salygos.pdf',
  templateSha256 = '',
  templatePdfBytes = null,
  demo = false,
}) {
  const comm = commissionEur != null ? Number(commissionEur) : calculateCommissionEur(priceEur);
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

  const sections = [
    ['PASIRINKTA PASLAUGŲ APIMTIS IR KAINA', [
      `Kliento Storno skaičiuoklėje nurodyta apimtis: ${buildScopeSummary(summary)}. Pageidaujama pradžios data: ${summary.startDate || 'derinama atskirai'}.`,
      `Apskaičiuota mėnesinė paslaugų kaina: ${Number(priceEur).toFixed(2).replace('.', ',')} Eur / mėn. (be PVM). ${annualEur > 0 ? `Metinės deklaracijos: ${Number(annualEur).toFixed(2).replace('.', ',')} Eur (be PVM).` : ''}`,
      'Kaina tikslinama pasikeitus faktiniam dokumentų ar darbuotojų kiekiui pagal Paslaugų teikėjo Storno skaičiuoklėje paskelbtus kintamųjų įkainius.',
    ]],
    ['PRIDĖTAS PASLAUGŲ TEIKĖJO SĄLYGŲ DOKUMENTAS (PDF)', [
      `Failo pavadinimas: ${templateName}.` + (templateSha256 ? ` Kontrolinė suma (SHA-256): ${templateSha256}.` : ''),
      templatePdfBytes
        ? 'Originalus Paslaugų teikėjo PDF dokumentas yra įterptas šiame pasirašomame PDF faile kaip neatskiriamas priedas (/EmbeddedFiles) ir užantspauduojamas tuo pačiu kvalifikuotu el. parašu.'
        : 'Klientas prieš pasirašydamas susipažino su Paslaugų teikėjo įkeltu sąlygų dokumentu platformoje storno.lt.',
    ]],
    ['PLATFORMOS SĄLYGOS, KOMISINIS IR 30 DIENŲ GRĄŽINIMAS', [
      `Platformos Storno (${STORNO_OPERATOR.name}, ${STORNO_OPERATOR.legalForm}, ${STORNO_OPERATOR.email}, ${STORNO_OPERATOR.phone}) vienkartinis komisinis mokestis Paslaugų teikėjui už šį pasirašytą klientą sudaro ${comm.toFixed(2).replace('.', ',')} Eur (1 mėnesio kliento mokesčio dydis, ribojamas 30–200 Eur rėžiu; Klientui platforma yra nemokama).`,
      'Platformoje nėra mėnesinio abonemento mokesčio. Jei Klientas pasitraukia per 30 kalendorinių dienų nuo sutarties pasirašymo / komisinio apmokėjimo, Paslaugų teikėjas gali pasinaudoti 30 dienų komisinio grąžinimo garantija pagal Storno naudojimosi taisykles.',
      'SVARBI PASTABA: Platforma Storno (Viktorija Andrulytė, IV pažyma Nr. 1455349) NĖRA buhalterinių paslaugų sutarties šalis ir neatsako už Paslaugų teikėjo vykdomų apskaitos paslaugų kokybę ar tarpusavio atsiskaitymus tarp Šalių.',
    ]],
  ];

  sections.forEach(([title, items], i) => {
    doc.paragraph(`${i + 1}. ${title}`, { bold: true, spaceBefore: 6, spaceAfter: 4 });
    items.forEach((t, j) => doc.paragraph(t, { indent: 28, label: `${i + 1}.${j + 1}.` }));
  });

  appendSignatureBlock(doc, partner, client);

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
