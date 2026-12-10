// Buhalterio / buhalterinės įmonės duomenų tikrinimas administravimo ir paskyros formoms.
import { randomId } from './crypto.js';
import { sanitizePricing } from './pricing.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LEGAL_FORMS = ['UAB', 'MB', 'Individuali veikla', 'IĮ', 'VšĮ'];
const LT_MAP = { ą: 'a', č: 'c', ę: 'e', ė: 'e', į: 'i', š: 's', ų: 'u', ū: 'u', ž: 'z' };

export function slugify(raw, maxLen = 48) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[ąčęėįšųūž]/g, (c) => LT_MAP[c] || c)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLen)
    .replace(/-$/g, '');
}

export function normalizeLegalForm(raw) {
  const s = cleanStr(raw, 60);
  if (!s) return '';
  const low = s.toLowerCase().replace(/\s+/g, ' ');
  if (low === 'iv' || low === 'idv' || low.startsWith('individuali veikla')) return 'Individuali veikla';
  if (low === 'mb' || low.startsWith('mažoji bendrija') || low.startsWith('mazoji bendrija')) return 'MB';
  if (low === 'uab' || low.startsWith('uždaroji akcinė') || low.startsWith('uzdaroji akcine')) return 'UAB';
  if (low === 'iį' || low === 'ii' || low.startsWith('individuali įmon') || low.startsWith('individuali imon')) return 'IĮ';
  if (low === 'všį' || low === 'vsi' || low.startsWith('viešoji įstaiga') || low.startsWith('viesoji istaiga')) return 'VšĮ';
  return s;
}

export function normalizeLegalForms(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/\n|,|;/);
  return [...new Set(arr.map(normalizeLegalForm).filter(Boolean))].slice(0, 6);
}

export function emailList(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/);
  return [...new Set(arr.map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
}

function cleanStr(v, max = 160) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function cleanMultiline(v, max = 4000) {
  return String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

function stringArray(v, maxItems = 12, maxLen = 120) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/\n|,/).map((x) => x.trim());
  return [...new Set(arr.map((x) => cleanStr(x, maxLen)).filter(Boolean))].slice(0, maxItems);
}

export function validatePartner(body, { allowEmptyName = false } = {}) {
  const errors = {};
  const name = cleanStr(body.name, 120);
  const normForm = normalizeLegalForm(body.legalForm);
  const legalForm = LEGAL_FORMS.includes(normForm) ? normForm : 'UAB';
  const companyCode = cleanStr(body.companyCode, 20);
  const vatCode = cleanStr(body.vatCode, 16);
  const address = cleanStr(body.address, 250);
  const representative = cleanStr(body.representative, 120);
  const position = cleanStr(body.position, 80);
  const basis = cleanStr(body.basis, 120);
  const phone = cleanStr(body.phone, 30);
  const bankAccount = cleanStr(body.bankAccount, 40);
  const notifyEmails = emailList(body.notifyEmails);
  const userEmails = emailList(body.userEmails);
  const contractMode = body.contractMode === 'custom_pdf' ? 'custom_pdf' : 'standard';

  if (!name && !allowEmptyName) errors.name = 'Įrašykite pavadinimą';
  if (companyCode && !/^\d{6,11}$/.test(companyCode)) errors.companyCode = 'Kodas arba IV pažymos Nr. – 6–11 skaitmenų';
  if (vatCode && !/^(LT)?(\d{9}|\d{12})$/i.test(vatCode.replace(/\s/g, ''))) errors.vatCode = 'Neteisingas PVM kodas';
  if (notifyEmails.some((e) => !EMAIL.test(e))) errors.notifyEmails = 'Patikrinkite el. pašto adresus';
  if (userEmails.some((e) => !EMAIL.test(e))) errors.userEmails = 'Patikrinkite el. pašto adresus';
  if (notifyEmails.length > 10 || userEmails.length > 20) errors.userEmails = 'Per daug adresų';

  const profIn = body.profile && typeof body.profile === 'object' ? body.profile : {};
  const profile = {
    slug: cleanStr(profIn.slug || slugify(name, 48), 48),
    mark: cleanStr(profIn.mark || name.replace(/[^A-Za-zĄČĘĖĮŠŲŪŽąčęėįšųūž]/g, '').slice(0, 1).toUpperCase() || 'S', 2),
    tag: cleanStr(profIn.tag ?? body.tag ?? '', 60),
    desc: cleanStr(profIn.desc ?? body.desc ?? '', 260),
    summary: cleanMultiline(profIn.summary ?? body.summary ?? '', 1500),
    features: stringArray(profIn.features ?? body.features, 6, 140),
    highlights: stringArray(profIn.highlights ?? body.highlights, 4, 160),
    software: stringArray(profIn.software ?? body.software, 20, 40),
    legalForms: normalizeLegalForms(profIn.legalForms ?? body.legalForms),
    workStyle: {
      focus: cleanStr((profIn.workStyle && profIn.workStyle.focus) || '', 200),
      documents: cleanStr((profIn.workStyle && profIn.workStyle.documents) || '', 240),
      communication: cleanStr((profIn.workStyle && profIn.workStyle.communication) || '', 240),
    },
  };

  const pricing = body.pricing !== undefined ? sanitizePricing(body.pricing, { servedLegalForms: profile.legalForms }) : undefined;

  return {
    ok: !Object.keys(errors).length,
    errors,
    data: {
      name, legalForm, companyCode, vatCode, address, representative, position, basis, phone, bankAccount,
      notifyEmails, userEmails, contractMode, profile, pricing, active: body.active ? 1 : 0,
    },
  };
}

// Sinchronizuoja buhalterio paskyros naudotojus: prideda naujus, pašalina išbrauktus (ir jų sesijas).
export async function syncUsers(env, partnerId, emails) {
  const { results: current = [] } = await env.DB.prepare('SELECT id, email FROM partner_users WHERE partner_id = ?').bind(partnerId).all();
  for (const e of emails) {
    const other = await env.DB.prepare('SELECT partner_id FROM partner_users WHERE email = ?').bind(e).first();
    if (other && other.partner_id !== partnerId) return { error: `${e} jau priskirtas kitai paskyrai` };
  }
  const stmts = [];
  for (const u of current) {
    if (!emails.includes(u.email)) {
      stmts.push(env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND role = 'partner'").bind(u.id));
      stmts.push(env.DB.prepare('DELETE FROM partner_users WHERE id = ?').bind(u.id));
    }
  }
  for (const e of emails) {
    if (!current.some((u) => u.email === e)) {
      const id = randomId(12);
      stmts.push(env.DB.prepare('INSERT INTO partner_users (id, partner_id, email) VALUES (?, ?, ?)').bind(id, partnerId, e));
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  return { ok: true };
}
