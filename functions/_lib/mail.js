// El. laiškų siuntimas per Resend (ES regionas). Raktas – Cloudflare paslaptis RESEND_API_KEY.
// Siuntėjas: info@storno.lt (arba MAIL_FROM). Laiškuose niekada nesiunčiami kliento kontaktai.
import { calculateCommissionEur } from './pricing.js';

const ENDPOINT = 'https://api.resend.com/emails';
const FROM = 'Storno <info@storno.lt>';
const REPLY_TO = 'info@storno.lt';
const TIMEOUT_MS = 8000;

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Suformatuoja kainą laiškui (pvz. "90,00 €").
export function formatEur(n) {
  return `${Number(n).toFixed(2).replace('.', ',')} €`;
}

// Švarus Storno laiško šablonas (juoda + raudona linija).
export function layout({ title, lines = [], button = null, footer = '' }) {
  const body = lines.map((l) => `<p style="margin:0 0 12px">${esc(l)}</p>`).join('');
  const btn = button
    ? `<p style="margin:20px 0"><a href="${esc(button.url)}" style="background:#171717;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:600">${esc(button.label)}</a></p>`
    : '';
  const defaultFooter = 'Storno · Viktorija Andrulytė (Individuali veikla, pažyma Nr. 1455349) · info@storno.lt · +370 630 56950';
  const html = `<!doctype html><html lang="lt"><body style="margin:0;background:#f7f8fa;font-family:Arial,Helvetica,sans-serif;color:#171717">
<div style="max-width:540px;margin:0 auto;padding:24px">
<div style="font-weight:800;font-size:20px;letter-spacing:-0.03em;margin-bottom:14px;border-bottom:2px solid #e32636;padding-bottom:8px;display:inline-block">Storno</div>
<div style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:24px;line-height:1.55;font-size:15px">
<h1 style="font-size:18px;margin:0 0 16px;color:#171717">${esc(title)}</h1>${body}${btn}</div>
<p style="font-size:12px;color:#6e7681;margin:16px 4px">${esc(footer || defaultFooter)}</p>
</div></body></html>`;
  const text = [title, '', ...lines, ...(button ? ['', `${button.label}: ${button.url}`] : []), '', footer || 'storno.lt · info@storno.lt'].join('\n');
  return { html, text };
}

// Grąžina { ok, id } arba { ok:false, error }. Klaidos neišmetamos – kviečiantysis sprendžia, ką daryti.
export async function sendMail(env, { to, subject, html, text, idempotencyKey, attachments }) {
  const list = (Array.isArray(to) ? to : [to]).map((x) => String(x || '').trim()).filter(Boolean);
  if (!list.length) return { ok: false, error: 'no_recipients' };
  if (!env.RESEND_API_KEY) return { ok: false, error: 'not_configured' };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const headers = { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' };
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const r = await fetch(ENDPOINT, {
      method: 'POST', signal: ctrl.signal, headers,
      body: JSON.stringify({ from: env.MAIL_FROM || FROM, to: list, reply_to: REPLY_TO, subject, html, text, ...(attachments && attachments.length ? { attachments } : {}) }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error('Resend klaida', r.status, d && d.message);
      return { ok: false, error: `http_${r.status}` };
    }
    return { ok: true, id: d.id };
  } catch (e) {
    console.error('Resend nepasiekiamas', e && e.message);
    return { ok: false, error: 'network' };
  } finally {
    clearTimeout(t);
  }
}

export function loginCodeMail(code, { isRegistration = false } = {}) {
  return {
    subject: isRegistration ? `Storno registracijos patvirtinimo kodas: ${code}` : `Storno prisijungimo kodas: ${code}`,
    ...layout({
      title: isRegistration ? 'Patvirtinkite savo Storno paskyrą' : 'Prisijungimas prie Storno buhalterio paskyros',
      lines: [
        `Jūsų vienkartinis 6 skaitmenų patvirtinimo kodas: ${code}`,
        'Kodas galioja 10 minučių ir gali būti panaudotas tik vieną kartą.',
        'Jei šio kodo neprašėte, šį laišką galite ignoruoti.',
      ],
    }),
  };
}

// Buhalteriui: klientas pasirašė sutartį. Be kliento kontaktų – jie atrakinami apmokėjus vienkartinį Storno komisinį.
export function newRequestMail({ origin, requestId, summary, priceEur, commissionEur, deadlineAt }) {
  const comm = commissionEur != null ? commissionEur : calculateCommissionEur(priceEur);
  const when = new Date(deadlineAt).toLocaleString('lt-LT', { timeZone: 'Europe/Vilnius', dateStyle: 'long', timeStyle: 'short' });
  const facts = [
    summary.legalForm && `Teisinė forma: ${summary.legalForm}`,
    summary.employees !== undefined && summary.employees !== '' && `Darbuotojai: ${summary.employees}`,
    summary.invoices !== undefined && summary.invoices !== '' && `Sąskaitos per mėn.: ${summary.invoices}`,
    summary.vat && `PVM: ${summary.vat}`,
    summary.industry && `Veikla: ${summary.industry}`,
  ].filter(Boolean);
  return {
    subject: `Naujas klientas pasirašė sutartį (${summary.number}) – Storno`,
    ...layout({
      title: 'Klientas pasirašė sutartį per Storno',
      lines: [
        `Sutarties Nr. ${summary.number}. Kliento mėnesio kaina pagal skaičiuoklę: ${formatEur(priceEur)}.`,
        summary && summary.commissionPromo
          ? `Vienkartinis Storno komisinis (pasiūlymas iki sausio 31 d.): ${formatEur(comm)}${summary.commissionPromo.standardEur > comm ? ` (vietoje ${formatEur(summary.commissionPromo.standardEur)})` : ''}.`
          : `Vienkartinis Storno komisinis: ${formatEur(comm)}.`,
        ...facts,
        `Kliento kontaktai ir pasirašyta sutartis atrakinami apmokėjus komisinį. Atsakyti reikia iki ${when}.`,
      ],
      button: { label: 'Peržiūrėti užklausą Storno paskyroje', url: `${origin}/partneris.html?u=${encodeURIComponent(requestId)}` },
    }),
  };
}

// Gavėjai: buhalterio pranešimų adresai, o jei jų nėra – prisijungiančių naudotojų el. paštai.
export async function partnerRecipients(env, partnerId) {
  const p = await env.DB.prepare('SELECT notify_emails FROM partners WHERE id = ?').bind(partnerId).first();
  let list = [];
  try { list = JSON.parse((p && p.notify_emails) || '[]'); } catch { list = []; }
  if (!list.length) {
    const u = await env.DB.prepare('SELECT email FROM partner_users WHERE partner_id = ?').bind(partnerId).all();
    list = (u.results || []).map((x) => x.email);
  }
  return [...new Set(list.filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)))].slice(0, 10);
}

// Buhalteriui: priminimas, kad baigiasi atsakymo terminas.
export function reminderMail({ origin, requestId, summary, priceEur, commissionEur, deadlineAt }) {
  const comm = commissionEur != null ? commissionEur : calculateCommissionEur(priceEur);
  const when = new Date(deadlineAt).toLocaleString('lt-LT', { timeZone: 'Europe/Vilnius', dateStyle: 'long', timeStyle: 'short' });
  return {
    subject: `Primename: atsakymo terminas baigiasi ${when} (${summary.number || ''})`.replace(' ()', ''),
    ...layout({
      title: 'Baigiasi atsakymo terminas',
      lines: [
        `Klientas pasirašė sutartį Nr. ${summary.number || '–'} (mėnesio kaina ${formatEur(priceEur)}, vienkartinis komisinis ${formatEur(comm)}), tačiau komisinis dar neapmokėtas.`,
        `Atsakyti reikia iki ${when}.`,
      ],
      button: { label: 'Peržiūrėti užklausą', url: `${origin}/partneris.html?u=${encodeURIComponent(requestId)}` },
    }),
  };
}

// Klientui: pasirinktas buhalteris laiku neatsakė.
export function expiredClientMail({ origin, partnerName, number }) {
  return {
    subject: 'Pasirinktas buhalteris laiku neatsakė – Storno',
    ...layout({
      title: 'Pasirinkite kitą buhalterį Storno platformoje',
      lines: [
        `Deja, ${partnerName} per nustatytą terminą neatsakė į jūsų užklausą, todėl sutartis Nr. ${number} su šiuo teikėju nebus vykdoma.`,
        'Galite iš karto pasirinkti kitą buhalterį ar buhalterinę įmonę Storno palyginime.',
      ],
      button: { label: 'Pasirinkti kitą buhalterį', url: `${origin}/` },
    }),
  };
}

// Buhalteriui: užklausa nebegalioja.
export function expiredPartnerMail({ origin, requestId, number }) {
  return {
    subject: `Užklausa nebegalioja (${number}) – Storno`,
    ...layout({
      title: 'Atsakymo terminas pasibaigė',
      lines: [`Per nustatytą terminą komisinis už užklausą Nr. ${number} neapmokėtas, todėl ji nebegalioja. Klientui pasiūlyta pasirinkti kitą buhalterį.`],
      button: { label: 'Atidaryti paskyrą', url: `${origin}/partneris.html?u=${encodeURIComponent(requestId)}` },
    }),
  };
}

// Administratorei: kuris buhalteris neatsakė ir kiek kartų per 30 d. (bei ar profilis automatiškai paslėptas).
export function expiredAdminMail({ origin = 'https://storno.lt', partnerName, number, lateCount30d, autoHidden = false }) {
  const lines = [
    `${partnerName} laiku neatsakė į užklausą Nr. ${number}.`,
    'Klientui išsiųstas pasiūlymas pasirinkti kitą buhalterį.',
    `Šio teikėjo nepasirašytų / praleistų užklausų skaičius per 30 dienų: ${lateCount30d}.`,
  ];
  if (autoHidden) {
    lines.push('Pasiekus 3 nepasirašytų sutarčių ribą, šio buhalterio profilis buvo AUTOMATIŠKAI PASLĖPTAS iš viešo Storno sąrašo ir skaičiuoklės.');
  } else if (lateCount30d >= 3) {
    lines.push('Rekomenduojama peržiūrėti paskyros aktyvumą Storno administratoriaus skydelyje.');
  }
  return {
    subject: autoHidden
      ? `Profilis automatiškai paslėptas: ${partnerName} (${number})`
      : `Praleistas terminas: ${partnerName} (${number})`,
    ...layout({
      title: autoHidden ? 'Buhalterio profilis automatiškai paslėptas' : 'Buhalteris neatsakė laiku',
      lines,
      ...(autoHidden ? { button: { label: 'Atidaryti administratoriaus skydelį', url: `${origin}/admin.html` } } : {}),
    }),
  };
}

// Klientui: pasirinktas buhalteris atsisakė priimti užsakymą.
export function declinedClientMail({ origin, partnerName, number }) {
  return {
    subject: 'Pasirinktas buhalteris negali priimti užsakymo – Storno',
    ...layout({
      title: 'Pasirinkite kitą buhalterį Storno platformoje',
      lines: [
        `Deja, ${partnerName} pranešė, kad šiuo metu negali priimti naujo kliento, todėl sutartis Nr. ${number} su šiuo teikėju nebus vykdoma.`,
        'Galite iš karto pasirinkti kitą buhalterį ar buhalterinę įmonę Storno palyginime.',
      ],
      button: { label: 'Pasirinkti kitą buhalterį', url: `${origin}/` },
    }),
  };
}

// Administratorei: buhalteris pats atsisakė užsakymo (ir ar profilis automatiškai paslėptas po 3 atvejų).
export function declinedAdminMail({ origin = 'https://storno.lt', partnerName, number, missedCount30d, autoHidden = false }) {
  const lines = [
    `${partnerName} atsisakė kliento pasirašytos užklausos Nr. ${number}.`,
    'Klientui automatiškai išsiųstas pranešimas su pasiūlymu pasirinkti kitą buhalterį.',
    `Šio teikėjo nepasirašytų / praleistų užklausų skaičius per 30 dienų: ${missedCount30d}.`,
  ];
  if (autoHidden) {
    lines.push('Pasiekus 3 nepasirašytų sutarčių ribą, šio buhalterio profilis buvo AUTOMATIŠKAI PASLĖPTAS iš viešo Storno sąrašo ir skaičiuoklės.');
  }
  return {
    subject: autoHidden
      ? `Profilis automatiškai paslėptas: ${partnerName} (${number})`
      : `Buhalteris atsisakė sutarties: ${partnerName} (${number})`,
    ...layout({
      title: autoHidden ? 'Buhalterio profilis automatiškai paslėptas' : 'Buhalteris atsisakė užklausos',
      lines,
      button: { label: 'Atidaryti administratoriaus skydelį', url: `${origin}/admin.html` },
    }),
  };
}

// Buhalteriui: profilis automatiškai paslėptas pasiekus 3 nepasirašytų / praleistų sutarčių ribą.
export function partnerAutoHiddenMail({ origin = 'https://storno.lt', partnerName, missedCount }) {
  return {
    subject: 'Jūsų Storno profilis laikinai paslėptas – Storno',
    ...layout({
      title: 'Profilis laikinai paslėptas iš viešo sąrašo',
      lines: [
        `Per pastarąsias 30 dienų ${partnerName} nepatvirtino arba atsisakė ${missedCount} kliento pasirašytų sutarčių.`,
        'Kad Storno klientai matytų tik aktyviai naujus užsakymus priimančius buhalterius, jūsų profilis buvo automatiškai paslėptas iš viešo palyginimo ir skaičiuoklės.',
        'Kai vėl galėsite priimti naujus klientus, parašykite mums el. paštu info@storno.lt – peržiūrėsime ir atkursime profilio matomumą.',
      ],
      button: { label: 'Atidaryti Storno paskyrą', url: `${origin}/partneris.html` },
    }),
  };
}

// Buhalteriui: komisinis apmokėtas per Paysera – kliento duomenys ir sutartis atrakinti.
export function paymentPaidMail({ origin, requestId, summary }) {
  return {
    subject: `Komisinis apmokėtas – sutartis atrakinta (${summary.number || ''})`.replace(' ()', ''),
    ...layout({
      title: 'Komisinis apmokėtas',
      lines: [
        `Mokėjimas už užklausą Nr. ${summary.number || '–'} gautas. Kliento rekvizitai, kontaktai ir pasirašyta sutartis atrakinti jūsų Storno paskyroje.`,
        'Taip pat įsigaliojo 30 dienų komisinio grąžinimo garantija, jei klientas pasitrauktų per pirmąsias 30 dienų.',
      ],
      button: { label: 'Atidaryti užklausą', url: `${origin}/partneris.html?u=${encodeURIComponent(requestId)}` },
    }),
  };
}

// Buhalteriui: automatinė sąskaita faktūra už apmokėtą komisinį (PDF pridedamas kaip priedas).
export function invoiceMail({ number, amountEur, orderNumber }) {
  return {
    subject: `Storno sąskaita faktūra ${number}`,
    ...layout({
      title: `Sąskaita faktūra ${number}`,
      lines: [
        `Dėkojame už apmokėtą Storno komisinį (${formatEur(amountEur)}) už užsakymą ${orderNumber}.`,
        'Sąskaita faktūra pridėta PDF priede. Sąskaita jau apmokėta – papildomai mokėti nereikia.',
      ],
    }),
  };
}

// Buhalteriui: automatinė kreditinė PVM sąskaita faktūra patvirtinus 30 d. komisinio grąžinimą.
export function creditNoteMail({ number, refNumber, amountEur, orderNumber }) {
  return {
    subject: `Storno kreditinė PVM sąskaita faktūra ${number}`,
    ...layout({
      title: `Kreditinė PVM sąskaita faktūra ${number}`,
      lines: [
        `Patvirtinus komisinio grąžinimą už užsakymą ${orderNumber}, išrašyta kreditinė PVM sąskaita faktūra ${number} (${formatEur(amountEur)}), koreguojanti sąskaitą Nr. ${refNumber}.`,
        'Kreditinė PVM sąskaita faktūra pridėta PDF priede.',
      ],
    }),
  };
}

// Klientui: pasirinktas buhalteris priėmė užsakymą ir netrukus susisieks tiesiogiai (be jokios info apie komisinį).
export function partnerAcceptedClientMail({ partnerName, number, partnerEmail, partnerPhone }) {
  const contactParts = [
    partnerEmail && `el. paštas: ${partnerEmail}`,
    partnerPhone && `tel.: ${partnerPhone}`,
  ].filter(Boolean);
  const lines = [
    `Informuojame, kad ${partnerName} peržiūrėjo ir priėmė jūsų užsakymą (sutartis Nr. ${number}).`,
    'Artimiausiu metu buhalteris su jumis susisieks tiesiogiai dėl tolimesnių žingsnių ir sutarties pasirašymo iš savo pusės.',
  ];
  if (contactParts.length) {
    lines.push(`Paslaugų teikėjo kontaktai: ${contactParts.join(', ')}.`);
  }
  return {
    subject: `Buhalteris priėmė jūsų užsakymą (${number}) – Storno`,
    ...layout({
      title: 'Užsakymas priimtas',
      lines,
    }),
  };
}

// Administratorei: gautas 30 dienų grąžinimo prašymas.
export function refundRequestedAdminMail({ partnerName, number, commissionEur, reason }) {
  return {
    subject: `30 d. grąžinimo prašymas: ${partnerName} (${number})`,
    ...layout({
      title: 'Gautas 30 dienų komisinio grąžinimo prašymas',
      lines: [
        `Buhalteris / įmonė: ${partnerName}`,
        `Sutarties Nr.: ${number}`,
        `Komisinio suma: ${formatEur(commissionEur)}`,
        `Priežastis: ${reason || 'Nenurodyta'}`,
        'Peržiūrėkite ir patvirtinkite arba atmeskite prašymą Storno administratoriaus skydelyje.',
      ],
    }),
  };
}

// Buhalteriui: administratorė išnagrinėjo 30 d. grąžinimo prašymą.
export function refundResolvedPartnerMail({ origin, requestId, number, approved, commissionEur, note }) {
  return {
    subject: approved
      ? `Komisinio grąžinimas patvirtintas (${number}) – Storno`
      : `Komisinio grąžinimo prašymo atsakymas (${number}) – Storno`,
    ...layout({
      title: approved ? 'Komisinio grąžinimas patvirtintas' : 'Grąžinimo prašymas atmestas',
      lines: [
        approved
          ? `Jūsų komisinio grąžinimo prašymas už sutartį Nr. ${number} (${formatEur(commissionEur)}) buvo patvirtintas. Lėšos per Paysera bus grąžintos per 1–3 darbo dienas.`
          : `Jūsų grąžinimo prašymas už sutartį Nr. ${number} nebuvo patvirtintas.`,
        ...(note ? [`Administratoriaus pastaba: ${note}`] : []),
      ],
      button: { label: 'Peržiūrėti paskyroje', url: `${origin}/partneris.html?u=${encodeURIComponent(requestId)}` },
    }),
  };
}

// Administratorei: buhalteris apmokėjo komisinį jau pasibaigus terminui (arba atšauktai užklausai) – reikia grąžinti per Paysera.
export function latePaymentAdminMail({ origin = 'https://storno.lt', partnerName, number, amountEur, orderId, requestStatus }) {
  return {
    subject: `SKUBU: mokėjimas po termino (${number}) – reikalingas grąžinimas`,
    ...layout({
      title: 'Gautas mokėjimas pasibaigus užklausos terminui',
      lines: [
        `Buhalteris / įmonė: ${partnerName}`,
        `Sutarties Nr.: ${number}`,
        `Gauta suma: ${formatEur(amountEur)}`,
        `Paysera užsakymo ID: ${orderId}`,
        `Užklausos būsena sistemoje: ${requestStatus}`,
        'Kliento duomenys ir sutartis NEBUVO atrakinti, nes užklausa nebebuvo aktyvi. Užklausa pažymėta kaip laukianti grąžinimo – grąžinkite pinigus per Paysera savitarną ir patvirtinkite grąžinimą administratoriaus skydelyje.',
      ],
      button: { label: 'Atidaryti administratoriaus skydelį', url: `${origin}/admin.html` },
    }),
  };
}

// Buhalteriui: mokėjimas gautas jau pasibaigus terminui, todėl duomenys neatrakinti ir lėšos bus grąžintos.
export function latePaymentPartnerMail({ origin, requestId, number, amountEur }) {
  return {
    subject: `Mokėjimas gautas po termino (${number}) – lėšos bus grąžintos`,
    ...layout({
      title: 'Mokėjimas gautas pasibaigus atsakymo terminui',
      lines: [
        `Gavome jūsų ${formatEur(amountEur)} komisinio mokėjimą už užklausą Nr. ${number}, tačiau atsakymo terminas jau buvo pasibaigęs (klientui buvo pasiūlyta pasirinkti kitą buhalterį).`,
        'Kliento kontaktai ir sutartis nebuvo atrakinti. Storno administracija jau informuota ir artimiausiu metu grąžins sumokėtą komisinį per Paysera.',
      ],
      button: { label: 'Atidaryti paskyrą', url: `${origin}/partneris.html?u=${encodeURIComponent(requestId)}` },
    }),
  };
}

// Administratorei: Paysera pranešė status=paid, bet suma ar valiuta nesutampa su tikėtina.
export function paymentMismatchAdminMail({ origin = 'https://storno.lt', number, orderId, paidRaw, expectedCents, currency }) {
  return {
    subject: `SKUBU: Paysera mokėjimo sumos neatitikimas (${number})`,
    ...layout({
      title: 'Paysera mokėjimo sumos arba valiutos neatitikimas',
      lines: [
        `Sutarties Nr.: ${number}`,
        `Paysera užsakymo ID: ${orderId}`,
        `Paysera grąžino: ${paidRaw} (${currency || '–'}), o tikėtasi: ${expectedCents} ct (EUR).`,
        'Užklausa nebuvo automatiškai atrakinta. Patikrinkite mokėjimą Paysera savitarnoje ir Storno administratoriaus skydelyje.',
      ],
      button: { label: 'Atidaryti administratoriaus skydelį', url: `${origin}/admin.html` },
    }),
  };
}

// Administratorei: kažkas pradėjo naują buhalterio registraciją.
export function partnerRegisteredAdminMail({ origin = 'https://storno.lt', email, partnerName, phone, legalForm, companyCode }) {
  const details = [
    `El. paštas: ${email}`,
    partnerName ? `Pavadinimas / vardas: ${partnerName}` : null,
    legalForm ? `Veiklos forma: ${legalForm}` : null,
    companyCode ? `Kodas: ${companyCode}` : null,
    phone ? `Telefonas: ${phone}` : null,
    'Naujam vartotojui išsiųstas 6 skaitmenų patvirtinimo kodas. Sukurtas juodraščio profilis (draft), viešame sąraše dar nerodomas.',
  ].filter(Boolean);
  return {
    subject: `Nauja buhalterio registracija: ${partnerName || email} – Storno`,
    ...layout({
      title: 'Pradėta nauja buhalterio registracija',
      lines: details,
      button: { label: 'Atidaryti administratoriaus skydelį', url: `${origin}/admin.html` },
    }),
  };
}

// Administratorei: buhalteris pateikė profilį ir kainodarą tvirtinimui (pending_review).
export function profileSubmittedAdminMail({ origin = 'https://storno.lt', partnerName, email }) {
  return {
    subject: `Naujas profilis laukia patvirtinimo: ${partnerName} – Storno`,
    ...layout({
      title: 'Buhalterio profilis pateiktas patvirtinimui',
      lines: [
        `Buhalteris / įmonė: ${partnerName}`,
        `El. paštas: ${email}`,
        'Profilis šiuo metu turi būseną „Laukia patvirtinimo“ (pending_review) ir viešame sąraše nerodomas.',
        'Peržiūrėkite profilį, kainodarą bei sutarties pasirinkimą Storno administratoriaus skydelyje ir paskelbkite (published).',
      ],
      button: { label: 'Atidaryti administratoriaus skydelį', url: `${origin}/admin.html` },
    }),
  };
}

// Buhalteriui: administratorė patvirtino (published) arba grąžino pataisymams (rejected) profilį.
export function profileReviewedPartnerMail({ origin, partnerName, status, note }) {
  const published = status === 'published';
  return {
    subject: published
      ? 'Jūsų Storno profilis patvirtintas ir paskelbtas'
      : 'Storno profilio peržiūros pastabos',
    ...layout({
      title: published ? 'Profilis patvirtintas ir rodomas klientams' : 'Reikalingi profilio patikslinimai',
      lines: [
        published
          ? `Sveikiname, ${partnerName}! Jūsų profilis patvirtintas ir dabar rodomas klientams Storno skaičiuoklėje bei buhalterių sąraše.`
          : `Jūsų profilis (${partnerName}) šiuo metu dar nepaskelbtas.`,
        ...(note ? [`Administratoriaus pastaba: ${note}`] : []),
      ],
      button: { label: 'Atidaryti Storno paskyrą', url: `${origin}/partneris.html` },
    }),
  };
}

// Laukiančiųjų sąrašas: el. pašto patvirtinimas.
export function waitlistConfirmMail(url) {
  return {
    subject: 'Patvirtinkite el. paštą – Storno',
    ...layout({
      title: 'Patvirtinkite, kad norite gauti naujienas apie Storno',
      lines: [
        'Ačiū, kad domitės Storno (storno.lt). Patvirtinę el. paštą, gausite pranešimą apie naujoves.',
        'Nuoroda galioja 48 valandas. Jei šio laiško neužsakėte, tiesiog jį ignoruokite.',
      ],
      button: { label: 'Patvirtinti el. paštą', url },
    }),
  };
}

// Klientui (po 3 d. nuo sutarties pasirašymo): kvietimas įvertinti Storno platformą.
export function platformReviewInviteMail({ origin, token, number }) {
  return {
    subject: 'Kaip sekėsi naudotis Storno? Palikite trumpą įvertinimą',
    ...layout({
      title: 'Įvertinkite Storno platformą',
      lines: [
        `Prieš 3 dienas per Storno pasirašėte sutartį Nr. ${number}. Mums labai svarbi jūsų patirtis naudojantis skaičiuokle ir el. pasirašymu.`,
        'Atsiliepimus gali pateikti tik realiai sutartis pasirašę klientai. Galėsite pasirinkti publikuoti įvertinimą anonimiškai (be jūsų vardo ar įmonės pavadinimo).',
        'Jei atsiliepimo palikti nenorite, tiesiog ignoruokite šį laišką.',
      ],
      button: { label: 'Palikti įvertinimą (1 min.)', url: `${origin}/atsiliepimas.html?t=${encodeURIComponent(token)}` },
    }),
  };
}

// Klientui (po 30 d. nuo sutarties priėmimo): kvietimas įvertinti pasirinktą buhalterį.
export function partnerReviewInviteMail({ origin, token, partnerName, number }) {
  return {
    subject: `Įvertinkite bendradarbiavimą su ${partnerName} – Storno`,
    ...layout({
      title: `Kaip vertinate ${partnerName}?`,
      lines: [
        `Praėjo mėnuo nuo jūsų sutarties Nr. ${number} sudarymo su ${partnerName}. Jūsų įvertinimas padės kitiems verslams pasirinkti patikimą buhalterį.`,
        'Atsiliepimas yra visiškai savanoriškas ir pagal nutylėjimą rodomas anonimiškai (tik veiklos forma, be jūsų vardo ar įmonės duomenų).',
      ],
      button: { label: 'Įvertinti buhalterį', url: `${origin}/atsiliepimas.html?t=${encodeURIComponent(token)}` },
    }),
  };
}

// Administratorei: gautas naujas patvirtinto kliento atsiliepimas.
export function newReviewAdminMail({ origin = 'https://storno.lt', kind, partnerName, rating, comment, authorLabel }) {
  const target = kind === 'partner' ? `buhalterį ${partnerName || ''}`.trim() : 'Storno platformą';
  return {
    subject: `Naujas atsiliepimas (${rating}/5 ★) apie ${target} – Storno`,
    ...layout({
      title: `Gautas naujas ${rating}/5 ★ atsiliepimas`,
      lines: [
        `Apie: ${target}`,
        `Įvertinimas: ${rating} / 5`,
        `Rodomas autorius: ${authorLabel}`,
        `Komentaras: ${comment || '(be teksto)'}`,
      ],
      button: { label: 'Atidaryti administratoriaus skydelį', url: `${origin}/admin.html` },
    }),
  };
}
