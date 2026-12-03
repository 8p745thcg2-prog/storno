// Buhalterio / buhalterinės įmonės duomenų tikrinimas administravimo ir paskyros formoms.
import { randomId } from './crypto.js';
import { sanitizePricing } from './pricing.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LEGAL_FORMS = ['UAB', 'MB', 'Individuali veikla', 'IĮ', 'VšĮ'];

export function emailList(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/);
  return [...new Set(arr.map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
}

function cleanStr(v, max = 160) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function stringArray(v, maxItems = 12, maxLen = 120) {
  const arr = Array.isArray(v) ? v : String(v || '').split(/\n|,/).map((x) => x.trim());
  return [...new Set(arr.map((x) => cleanStr(x, maxLen)).filter(Boolean))].slice(0, maxItems);
}

export function validatePartner(body) {
  const errors = {};
  const name = cleanStr(body.name, 120);
  const legalForm = LEGAL_FORMS.includes(body.legalForm) ? body.legalForm : 'UAB';
  const companyCode = cleanStr(body.companyCode, 20);
  const vatCode = cleanStr(body.vatCode, 16);
  const address = cleanStr(body.address, 250);
  const representative = cleanStr(body.representative, 120);
  const position = cleanStr(body.position, 80) || (legalForm === 'Individuali veikla' ? 'buhalteris (-ė)' : 'vadovas (-ė)');
  const basis = cleanStr(body.basis, 120) || (legalForm === 'Individuali veikla' ? 'individualios veiklos pažymą' : 'įstatus');
  const phone = cleanStr(body.phone, 30);
  const bankAccount = cleanStr(body.bankAccount, 40);
  const notifyEmails = emailList(body.notifyEmails);
  const userEmails = emailList(body.userEmails);
  const contractMode = body.contractMode === 'custom_pdf' ? 'custom_pdf' : 'standard';

  if (!name) errors.name = 'Įrašykite pavadinimą';
  if (companyCode && !/^\d{6,11}$/.test(companyCode)) errors.companyCode = 'Kodas arba IV pažymos Nr. – 6–11 skaitmenų';
  if (vatCode && !/^(LT)?(\d{9}|\d{12})$/i.test(vatCode.replace(/\s/g, ''))) errors.vatCode = 'Neteisingas PVM kodas';
  if (notifyEmails.some((e) => !EMAIL.test(e))) errors.notifyEmails = 'Patikrinkite el. pašto adresus';
  if (userEmails.some((e) => !EMAIL.test(e))) errors.userEmails = 'Patikrinkite el. pašto adresus';
  if (notifyEmails.length > 10 || userEmails.length > 20) errors.userEmails = 'Per daug adresų';

  const profIn = body.profile && typeof body.profile === 'object' ? body.profile : {};
  const profile = {
    slug: cleanStr(profIn.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), 48),
    mark: cleanStr(profIn.mark || name.replace(/[^A-Za-zĄČĘĖĮŠŲŪŽąčęėįšųūž]/g, '').slice(0, 1).toUpperCase() || 'S', 2),
    tag: cleanStr(profIn.tag || body.tag || 'Buhalterinė apskaita', 60),
    desc: cleanStr(profIn.desc || body.desc || '', 260),
    summary: cleanStr(profIn.summary || body.summary || '', 800),
    features: stringArray(profIn.features ?? body.features, 6, 140),
    highlights: stringArray(profIn.highlights ?? body.highlights, 4, 160),
    software: stringArray(profIn.software ?? body.software, 8, 40),
    legalForms: stringArray(profIn.legalForms ?? body.legalForms, 6, 40),
    workStyle: {
      focus: cleanStr((profIn.workStyle && profIn.workStyle.focus) || '', 200),
      documents: cleanStr((profIn.workStyle && profIn.workStyle.documents) || '', 240),
      communication: cleanStr((profIn.workStyle && profIn.workStyle.communication) || '', 240),
    },
  };

  const pricing = body.pricing !== undefined ? sanitizePricing(body.pricing) : undefined;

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
