// Automatinės sąskaitos faktūros už Storno komisinį: PDF su logotipu ir pardavėjo (individualios veiklos) rekvizitais,
// saugomos šifruotos R2 ir pasiekiamos administratoriaus paskyroje, siunčiamos buhalteriui el. paštu.
// Pardavėjo rekvizitai numatyti kode; galima perrašyti kintamaisiais SELLER_ADDRESS, SELLER_IBAN, SELLER_BANK, SELLER_VAT_CODE, SELLER_VAT_NOTE.
import { PdfDoc } from './pdf.js';
import { LOGO_JPEG_B64, LOGO_SIZE } from './logo-data.js';
import { encryptBytes } from './crypto.js';
import { sendMail, partnerRecipients, invoiceMail, creditNoteMail, formatEur } from './mail.js';
import { audit } from './http.js';

const SELLER = {
  name: 'Viktorija Andrulytė',
  code: 'IV pažymos Nr. 1455349',
  vat: 'LT100020936414',
  email: 'info@storno.lt',
  phone: '+370 630 56950',
  address: 'Ežero g. 65-29, Šiauliai',
  iban: 'LT677300010175290072',
  bank: 'Swedbank',
};

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256Hex(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function vilniusDate(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vilnius', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

// Nuoseklus numeris SF26-001 (atominis skaitiklis, naudojama esama contract_sequences lentelė).
export async function nextInvoiceNumber(env, now = new Date()) {
  const year = vilniusDate(now).slice(0, 4);
  const row = await env.DB.prepare(
    `INSERT INTO contract_sequences (day_key, last_seq) VALUES (?, 1)
     ON CONFLICT(day_key) DO UPDATE SET last_seq = last_seq + 1 RETURNING last_seq`
  ).bind(`SF${year}`).first();
  return `SF${year.slice(2)}-${String(Number((row && row.last_seq) || 1)).padStart(3, '0')}`;
}

export async function buildInvoicePdf(env, { number, issuedAt, buyer, description, amountEur, paidAt }) {
  const doc = new PdfDoc({ title: `PVM sąskaita faktūra ${number}`, footer: '' });
  const SIZE = 10.5; // vienodas teksto dydis visame dokumente (pavadinimas – 12 pt)
  const logoW = 100;
  const logoH = (logoW * LOGO_SIZE.h) / LOGO_SIZE.w;
  doc.image(b64ToBytes(LOGO_JPEG_B64), { ...LOGO_SIZE, x: doc.margin, y: doc.y - logoH, width: logoW });
  doc.space(logoH + 22);
  doc.paragraph('PVM SĄSKAITA FAKTŪRA', { bold: true, size: 12, align: 'center', spaceAfter: 4 });
  doc.paragraph(`Nr. ${number}`, { bold: true, size: SIZE, align: 'center', spaceAfter: 2 });
  doc.paragraph(`Išrašymo data: ${vilniusDate(new Date(issuedAt))}`, { size: SIZE, align: 'center', spaceAfter: 24 });

  const seller = [SELLER.name, SELLER.code, `PVM mokėtojo kodas: ${env.SELLER_VAT_CODE || SELLER.vat}`, env.SELLER_ADDRESS || SELLER.address, `El. paštas: ${SELLER.email}`, `Tel. ${SELLER.phone}`,
    `Bankas: ${env.SELLER_BANK || SELLER.bank}`, `Sąskaita: ${env.SELLER_IBAN || SELLER.iban}`];
  const buy = [buyer.name, buyer.company_code ? `Įm. kodas / IV pažyma: ${buyer.company_code}` : null,
    buyer.vat_code ? `PVM kodas: ${buyer.vat_code}` : null, buyer.address].filter(Boolean);
  const rows = [{ bold: true, cells: ['Pardavėjas', 'Pirkėjas'] }];
  for (let i = 0; i < Math.max(seller.length, buy.length); i++) rows.push({ cells: [seller[i] || '', buy[i] || ''], spaceBefore: i === 0 ? 4 : 0 });
  doc.columns(rows, { size: SIZE, lineHeight: 1.5 });

  doc.space(26);
  doc.table([
    { bold: true, cells: ['Paslauga', 'Suma'] },
    { cells: [description, formatEur(amountEur)] },
    { bold: true, cells: ['Iš viso apmokėti', formatEur(amountEur)] },
  ], { size: SIZE, split: 0.78, padY: 6 });
  doc.space(14);
  const note = { size: SIZE, align: 'left', spaceAfter: 6 };
  doc.paragraph(env.SELLER_VAT_NOTE || 'PVM neskaičiuojamas, taikoma smulkiojo verslo schema.', note);
  doc.paragraph(`Sąskaita apmokėta per Paysera ${vilniusDate(new Date(paidAt))}. Mokėti nereikia.`, note);
  return doc.save();
}

// Idempotentiška: viena sąskaita vienai užklausai (UNIQUE request_id). Niekada nemeta klaidų – apmokėjimo apdorojimas negali dėl to nutrūkti.
export async function issueInvoiceForPayment(env, { requestId, paymentId, amountCents, paidAt, origin = 'https://storno.lt' }) {
  try {
    const exists = await env.DB.prepare('SELECT id FROM commission_invoices WHERE request_id = ?').bind(requestId).first();
    if (exists) return { ok: true, id: exists.id, existing: true };

    const r = await env.DB.prepare(
      `SELECT r.partner_id, r.summary, p.name, p.company_code, p.vat_code, p.address
         FROM requests r LEFT JOIN partners p ON p.id = r.partner_id WHERE r.id = ?`
    ).bind(requestId).first();
    if (!r || !r.partner_id) return { ok: false, error: 'no_partner' };
    let summary = {};
    try { summary = JSON.parse(r.summary || '{}'); } catch { summary = {}; }

    const now = new Date();
    const issuedAt = now.toISOString();
    const amountEur = Math.round(amountCents) / 100;
    const number = await nextInvoiceNumber(env, now);
    const id = crypto.randomUUID().replace(/-/g, '');
    const description = `Storno komisinis (užsakymas ${summary.number || requestId})`;
    const pdf = await buildInvoicePdf(env, { number, issuedAt, buyer: r, description, amountEur, paidAt: paidAt || issuedAt });
    const sha256 = await sha256Hex(pdf);
    const fileKey = `invoices/${id}.bin`;
    const box = await encryptBytes(env, pdf, `invoice:${id}`);
    await env.CONTRACTS.put(fileKey, box.ciphertext, { customMetadata: { v: box.version } });
    await env.DB.prepare(
      `INSERT INTO commission_invoices (id, number, request_id, payment_id, partner_id, amount_cents, issued_at, file_key, wrapped_key, sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, number, requestId, paymentId || null, r.partner_id, Math.round(amountCents), issuedAt, fileKey, box.wrappedKey, sha256).run();
    await audit(env, { actorType: 'system', action: 'invoice_issued', objectType: 'invoice', objectId: id });

    const to = await partnerRecipients(env, r.partner_id);
    const sent = await sendMail(env, {
      to,
      idempotencyKey: `invoice-${id}`,
      ...invoiceMail({ number, amountEur, orderNumber: summary.number || requestId }),
      attachments: [{ filename: `${number}.pdf`, content: bytesToB64(pdf) }],
    });
    await env.DB.prepare('UPDATE commission_invoices SET email_status = ?, emailed_at = ? WHERE id = ?')
      .bind(sent.ok ? 'sent' : `failed:${sent.error}`, sent.ok ? new Date().toISOString() : null, id).run();
    await audit(env, { actorType: 'system', action: sent.ok ? 'mail_invoice_ok' : `mail_invoice_fail:${sent.error}`, objectType: 'invoice', objectId: id });
    return { ok: true, id, number, emailed: sent.ok };
  } catch (e) {
    console.error('Sąskaitos išrašymo klaida', e && e.message);
    await audit(env, { actorType: 'system', action: `invoice_fail:${String(e && e.message).slice(0, 80)}`, objectType: 'request', objectId: requestId }).catch(() => {});
    return { ok: false, error: 'invoice_error' };
  }
}

// Nuoseklus kreditinės sąskaitos numeris KR26-001 (atominis skaitiklis).
export async function nextCreditNoteNumber(env, now = new Date()) {
  const year = vilniusDate(now).slice(0, 4);
  const row = await env.DB.prepare(
    `INSERT INTO contract_sequences (day_key, last_seq) VALUES (?, 1)
     ON CONFLICT(day_key) DO UPDATE SET last_seq = last_seq + 1 RETURNING last_seq`
  ).bind(`KR${year}`).first();
  return `KR${year.slice(2)}-${String(Number((row && row.last_seq) || 1)).padStart(3, '0')}`;
}

export async function buildCreditNotePdf(env, { number, issuedAt, refNumber, refIssuedAt, buyer, description, amountEur, reason }) {
  const doc = new PdfDoc({ title: `Kreditinė PVM sąskaita faktūra ${number}`, footer: '' });
  const SIZE = 10.5;
  const logoW = 100;
  const logoH = (logoW * LOGO_SIZE.h) / LOGO_SIZE.w;
  doc.image(b64ToBytes(LOGO_JPEG_B64), { ...LOGO_SIZE, x: doc.margin, y: doc.y - logoH, width: logoW });
  doc.space(logoH + 22);
  doc.paragraph('KREDITINĖ PVM SĄSKAITA FAKTŪRA', { bold: true, size: 12, align: 'center', spaceAfter: 4 });
  doc.paragraph(`Nr. ${number}`, { bold: true, size: SIZE, align: 'center', spaceAfter: 2 });
  doc.paragraph(`Išrašymo data: ${vilniusDate(new Date(issuedAt))}`, { size: SIZE, align: 'center', spaceAfter: 2 });
  doc.paragraph(`Koreguojama PVM sąskaita faktūra Nr. ${refNumber} (${vilniusDate(new Date(refIssuedAt))})`, { size: SIZE, align: 'center', spaceAfter: 22 });

  const seller = [SELLER.name, SELLER.code, `PVM mokėtojo kodas: ${env.SELLER_VAT_CODE || SELLER.vat}`, env.SELLER_ADDRESS || SELLER.address, `El. paštas: ${SELLER.email}`, `Tel. ${SELLER.phone}`,
    `Bankas: ${env.SELLER_BANK || SELLER.bank}`, `Sąskaita: ${env.SELLER_IBAN || SELLER.iban}`];
  const buy = [buyer.name, buyer.company_code ? `Įm. kodas / IV pažyma: ${buyer.company_code}` : null,
    buyer.vat_code ? `PVM kodas: ${buyer.vat_code}` : null, buyer.address].filter(Boolean);
  const rows = [{ bold: true, cells: ['Pardavėjas', 'Pirkėjas'] }];
  for (let i = 0; i < Math.max(seller.length, buy.length); i++) rows.push({ cells: [seller[i] || '', buy[i] || ''], spaceBefore: i === 0 ? 4 : 0 });
  doc.columns(rows, { size: SIZE, lineHeight: 1.5 });

  const negEur = -Math.abs(Number(amountEur));
  doc.space(26);
  doc.table([
    { bold: true, cells: ['Paslauga', 'Suma'] },
    { cells: [description, formatEur(negEur)] },
    { bold: true, cells: ['Iš viso grąžinti', formatEur(negEur)] },
  ], { size: SIZE, split: 0.78, padY: 6 });
  doc.space(14);
  const note = { size: SIZE, align: 'left', spaceAfter: 6 };
  doc.paragraph(env.SELLER_VAT_NOTE || 'PVM neskaičiuojamas, taikoma smulkiojo verslo schema.', note);
  if (reason) doc.paragraph(`Grąžinimo priežastis: ${reason}`, note);
  return doc.save();
}

// Idempotentiška: viena kreditinė vienai sąskaitai / užklausai (UNIQUE invoice_id, request_id).
export async function issueCreditNoteForRefund(env, { requestId, reason = '' }) {
  try {
    const exists = await env.DB.prepare('SELECT id, number FROM commission_credit_notes WHERE request_id = ?').bind(requestId).first();
    if (exists) return { ok: true, id: exists.id, number: exists.number, existing: true };

    const inv = await env.DB.prepare(
      `SELECT i.id, i.number, i.amount_cents, i.issued_at, i.partner_id,
              r.summary, p.name, p.company_code, p.vat_code, p.address
         FROM commission_invoices i
         JOIN requests r ON r.id = i.request_id
         LEFT JOIN partners p ON p.id = i.partner_id
        WHERE i.request_id = ?`
    ).bind(requestId).first();
    if (!inv) return { ok: false, error: 'no_invoice' };
    let summary = {};
    try { summary = JSON.parse(inv.summary || '{}'); } catch { summary = {}; }

    const now = new Date();
    const issuedAt = now.toISOString();
    const negCents = -Math.abs(Math.round(inv.amount_cents));
    const negEur = negCents / 100;
    const number = await nextCreditNoteNumber(env, now);
    const id = crypto.randomUUID().replace(/-/g, '');
    const orderNumber = summary.number || requestId;
    const description = `Storno komisinio grąžinimas (užsakymas ${orderNumber})`;
    const cleanReason = String(reason || '').trim().slice(0, 300);
    const pdf = await buildCreditNotePdf(env, {
      number,
      issuedAt,
      refNumber: inv.number,
      refIssuedAt: inv.issued_at,
      buyer: inv,
      description,
      amountEur: negEur,
      reason: cleanReason,
    });
    const sha256 = await sha256Hex(pdf);
    const fileKey = `invoices/${id}.bin`;
    const box = await encryptBytes(env, pdf, `credit_note:${id}`);
    await env.CONTRACTS.put(fileKey, box.ciphertext, { customMetadata: { v: box.version } });
    await env.DB.prepare(
      `INSERT INTO commission_credit_notes (id, number, invoice_id, request_id, partner_id, amount_cents, reason, issued_at, file_key, wrapped_key, sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, number, inv.id, requestId, inv.partner_id, negCents, cleanReason || null, issuedAt, fileKey, box.wrappedKey, sha256).run();
    await audit(env, { actorType: 'system', action: 'credit_note_issued', objectType: 'credit_note', objectId: id });

    const to = await partnerRecipients(env, inv.partner_id);
    const sent = await sendMail(env, {
      to,
      idempotencyKey: `credit-note-${id}`,
      ...creditNoteMail({ number, refNumber: inv.number, amountEur: negEur, orderNumber }),
      attachments: [{ filename: `${number}.pdf`, content: bytesToB64(pdf) }],
    });
    await env.DB.prepare('UPDATE commission_credit_notes SET email_status = ?, emailed_at = ? WHERE id = ?')
      .bind(sent.ok ? 'sent' : `failed:${sent.error}`, sent.ok ? new Date().toISOString() : null, id).run();
    await audit(env, { actorType: 'system', action: sent.ok ? 'mail_credit_note_ok' : `mail_credit_note_fail:${sent.error}`, objectType: 'credit_note', objectId: id });
    return { ok: true, id, number, emailed: sent.ok };
  } catch (e) {
    console.error('Kreditinės sąskaitos išrašymo klaida', e && e.message);
    await audit(env, { actorType: 'system', action: `credit_note_fail:${String(e && e.message).slice(0, 80)}`, objectType: 'request', objectId: requestId }).catch(() => {});
    return { ok: false, error: 'credit_note_error' };
  }
}

export function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
