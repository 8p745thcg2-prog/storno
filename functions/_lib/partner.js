import { getPartnerSession } from './auth.js';
import { json, sameOrigin } from './http.js';
import { decryptField } from './crypto.js';
import { calculateCommissionEur, COMMISSION_MIN_EUR, COMMISSION_MAX_EUR } from './pricing.js';

export const UNLOCKED = ['apmoketa', 'pasirasyta'];

export const STATUS_LABELS = {
  laukia_kliento_paraso: 'Laukia kliento parašo',
  laukia_apmokejimo: 'Klientas pasirašė – laukia apmokėjimo',
  apmoketa: 'Apmokėta – sutartis atrakinta',
  pasirasyta: 'Pasirašyta abiejų šalių',
  grazinta: 'Komisinis grąžintas (30 d. garantija)',
  partneris_atsisake: 'Atsisakyta',
  pasibaige_terminas: 'Pasibaigė terminas',
  atsaukta: 'Atšaukta',
  uzdaryta: 'Uždaryta',
  juodrastis: 'Juodraštis',
};

export const REFUND_LABELS = {
  none: 'Nėra',
  requested: 'Prašoma grąžinimo',
  approved: 'Grąžinta',
  rejected: 'Atmesta',
};

export const PROFILE_STATUS_LABELS = {
  draft: 'Juodraštis (nerodomas)',
  pending_review: 'Laukia patvirtinimo',
  published: 'Patvirtintas ir paskelbtas',
  rejected: 'Grąžintas pataisymams',
};

export function unlockStatusLabel(status) {
  if (UNLOCKED.includes(status)) return 'Atrakinta – apmokėta';
  if (status === 'laukia_apmokejimo') return 'Užrakinta – laukia apmokėjimo';
  if (status === 'grazinta') return 'Grąžinta (30 d. garantija)';
  if (status === 'laukia_kliento_paraso') return 'Laukia kliento parašo';
  return STATUS_LABELS[status] || status;
}

// Grąžina sesiją arba atsakymą su klaida (401/403).
export async function requirePartner(request, env, { write = false } = {}) {
  if (write && !sameOrigin(request)) return { error: json({ error: 'Draudžiama' }, 403) };
  const s = await getPartnerSession(request, env);
  if (!s) return { error: json({ error: 'Reikia prisijungti' }, 401) };
  return { session: s };
}

// Storno komisinio dydis: 1 mėn. kliento mokesčio suma, min 50 €, max 200 €.
export function commissionEurForRequest(priceEur, storedCommissionEur = null) {
  const stored = Number(storedCommissionEur);
  if (Number.isFinite(stored) && stored >= COMMISSION_MIN_EUR && stored <= COMMISSION_MAX_EUR) return Math.round(stored * 100) / 100;
  return calculateCommissionEur(priceEur);
}

// Užklausa, priklausanti BŪTENT šiam buhalteriui ir jau pasirašyta kliento (kitaip – null).
export async function loadRequest(env, id, partnerId) {
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(String(id || ''))) return null;
  return env.DB.prepare(
    `SELECT r.id, r.status, r.summary, r.price_eur, r.commission_eur, r.contract_mode,
            r.refund_status, r.refund_reason, r.refund_requested_at, r.refund_resolved_at, r.refund_deadline_at,
            r.deadline_at, r.created_at, r.client_enc, r.partner_id,
            c.id AS contract_id, c.deleted_at AS contract_deleted, c.template_name AS contract_template_name
       FROM requests r LEFT JOIN contracts c ON c.request_id = r.id
      WHERE r.id = ? AND r.partner_id = ? AND c.client_signed_at IS NOT NULL
        AND r.status NOT IN ('juodrastis','laukia_kliento_paraso')`
  ).bind(id, partnerId).first();
}

// Iki apmokėjimo – tik santrauka ir 50–200 € komisinis; po apmokėjimo – ir kliento duomenys bei 30 d. grąžinimo galimybė.
export async function presentRequest(env, r) {
  const unlocked = UNLOCKED.includes(r.status);
  const commissionEur = commissionEurForRequest(r.price_eur, r.commission_eur);
  const nowIso = new Date().toISOString();
  const withinRefundWindow = !r.refund_deadline_at || r.refund_deadline_at >= nowIso;
  const canRequestRefund = unlocked && (r.refund_status === 'none' || !r.refund_status) && withinRefundWindow;
  const out = {
    id: r.id,
    status: r.status,
    statusLabel: STATUS_LABELS[r.status] || r.status,
    unlocked,
    summary: JSON.parse(r.summary || '{}'),
    priceEur: r.price_eur,
    commissionEur,
    contractMode: r.contract_mode || 'standard',
    contractTemplateName: r.contract_template_name || null,
    refundStatus: r.refund_status || 'none',
    refundStatusLabel: REFUND_LABELS[r.refund_status || 'none'] || r.refund_status,
    refundReason: r.refund_reason || null,
    refundDeadlineAt: r.refund_deadline_at || null,
    canRequestRefund,
    deadlineAt: r.deadline_at,
    createdAt: r.created_at,
    hasContract: !!r.contract_id && !r.contract_deleted,
  };
  if (unlocked && r.client_enc) out.client = JSON.parse(await decryptField(env, r.client_enc, `request:${r.id}`));
  return out;
}
