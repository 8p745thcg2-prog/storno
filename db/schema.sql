-- Storno (storno.lt) duomenų bazės schema (Cloudflare D1)
-- Vykdytoja: Viktorija Andrulytė (Individuali veikla, pažyma Nr. 1455349, info@storno.lt).
-- Laukai su priesaga _enc saugomi užšifruoti (functions/_lib/crypto.js).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS partners (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  legal_form      TEXT NOT NULL DEFAULT 'UAB',  -- UAB, MB, Individuali veikla, IĮ, VšĮ
  company_code    TEXT,                         -- Įmonės kodas arba IV pažymos numeris
  vat_code        TEXT,
  address         TEXT,
  representative  TEXT,
  position        TEXT DEFAULT 'buhalteris (-ė)',
  basis           TEXT DEFAULT 'įstatus',
  phone           TEXT,
  bank_account    TEXT,
  notify_emails   TEXT NOT NULL DEFAULT '[]',   -- JSON masyvas
  profile         TEXT NOT NULL DEFAULT '{}',   -- JSON: tag, desc, summary, features, software, legalForms, workStyle, slug, mark
  criteria        TEXT NOT NULL DEFAULT '{}',   -- JSON: kokių klientų neaptarnauja
  pricing         TEXT NOT NULL DEFAULT '{}',   -- JSON: Storno skaičiuoklės kintamųjų kainodara
  contract_mode   TEXT NOT NULL DEFAULT 'standard' CHECK (contract_mode IN ('standard','custom_pdf')),
  template_key        TEXT,                         -- R2 kelias iki buhalterio įkelto PDF
  template_name       TEXT,                         -- Originalus įkelto PDF failo pavadinimas
  template_sha256     TEXT,                         -- Įkelto PDF SHA-256 kontrolinė suma
  profile_status      TEXT NOT NULL DEFAULT 'draft' CHECK (profile_status IN ('draft','pending_review','published','rejected')),
  review_submitted_at TEXT,
  reviewed_at         TEXT,
  review_note         TEXT,
  active              INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS partner_users (
  id              TEXT PRIMARY KEY,
  partner_id      TEXT NOT NULL REFERENCES partners(id),
  email           TEXT NOT NULL UNIQUE,
  totp_secret_enc TEXT,
  failed_logins   INTEGER NOT NULL DEFAULT 0,
  locked_until    TEXT,
  last_login_at   TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Sesijos: tik Authorization: Bearer žetonai (slapukai nenaudojami).
CREATE TABLE IF NOT EXISTS sessions (
  id              TEXT PRIMARY KEY,             -- saugomas tik maišos (hash) pavidalu
  user_id         TEXT NOT NULL,
  role            TEXT NOT NULL CHECK (role IN ('partner','admin')),
  expires_at      TEXT NOT NULL,
  mfa_ok          INTEGER NOT NULL DEFAULT 1,   -- administratoriui: 0, kol nepatvirtintas antras žingsnis
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Administratoriai (teisės – aplinkos kintamasis ADMIN_EMAILS, numatytoji reikšmė info@storno.lt).
CREATE TABLE IF NOT EXISTS admin_users (
  id               TEXT PRIMARY KEY,
  email            TEXT NOT NULL UNIQUE,
  totp_secret_enc  TEXT,
  totp_pending_enc TEXT,
  totp_last_step   INTEGER,
  failed_logins    INTEGER NOT NULL DEFAULT 0,
  locked_until     TEXT,
  last_login_at    TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS requests (
  id                  TEXT PRIMARY KEY,         -- atsitiktinis, naudojamas nuorodose
  status              TEXT NOT NULL DEFAULT 'juodrastis' CHECK (status IN (
                        'juodrastis','laukia_kliento_paraso','laukia_apmokejimo','apmoketa',
                        'pasirasyta','grazinta','partneris_atsisake','pasibaige_terminas',
                        'atsaukta','uzdaryta')),
  partner_id          TEXT REFERENCES partners(id),
  client_enc          TEXT,                     -- pavadinimas, kodas, kontaktai (užšifruota)
  answers_enc         TEXT,                     -- klausimyno atsakymai (užšifruota)
  summary             TEXT NOT NULL DEFAULT '{}', -- tik tai, ką buhalteris mato iki apmokėjimo
  price_eur           REAL,                     -- kliento mėnesio paslaugų kaina (be PVM)
  commission_eur      REAL,                     -- Storno vienkartinis komisinis: naujiems buhalteriams 50 % price_eur; užsiregistravusiems iki 2026-12-17 – min(200, max(50, price_eur))
  contract_mode       TEXT NOT NULL DEFAULT 'standard',
  refund_status       TEXT NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none','requested','approved','rejected')),
  refund_reason       TEXT,
  refund_requested_at TEXT,
  refund_resolved_at  TEXT,
  refund_deadline_at  TEXT,                     -- 30 dienų grąžinimo garantijos terminas
  deadline_at         TEXT,
  reminder_sent_at    TEXT,                     -- kada išsiųstas termino priminimas
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_requests_partner ON requests(partner_id, status);

CREATE TABLE IF NOT EXISTS contracts (
  id                 TEXT PRIMARY KEY,
  request_id         TEXT NOT NULL UNIQUE REFERENCES requests(id),
  contract_mode      TEXT NOT NULL DEFAULT 'standard',
  template_name      TEXT,
  template_sha256    TEXT,
  file_key           TEXT,                      -- R2 kelias iki užšifruoto PDF
  wrapped_key        TEXT,                      -- failo raktas, užšifruotas pagrindiniu raktu
  sha256             TEXT,                      -- originalaus PDF maiša
  signing_provider   TEXT,                      -- 'internal', 'signa' arba 'dokobit'
  signing_ref        TEXT,
  signing_lookup     TEXT,                      -- tiekėjo pasirašymo žetono maiša (paieškai)
  client_status_hash TEXT,                      -- kliento būsenos žetono maiša (laukiant parašo)
  client_signed_at   TEXT,
  partner_signed_at  TEXT,
  delete_after       TEXT,
  deleted_at         TEXT
);

CREATE INDEX IF NOT EXISTS idx_contracts_signing_lookup ON contracts(signing_lookup);
CREATE INDEX IF NOT EXISTS idx_contracts_client_status ON contracts(client_status_hash);

CREATE TABLE IF NOT EXISTS payments (
  id                  TEXT PRIMARY KEY,
  request_id          TEXT NOT NULL REFERENCES requests(id),
  provider            TEXT NOT NULL DEFAULT 'paysera',
  provider_order_id   TEXT NOT NULL UNIQUE,      -- apsauga nuo dvigubo įskaitymo
  provider_payment_id TEXT,
  amount_cents        INTEGER NOT NULL,
  currency            TEXT NOT NULL DEFAULT 'EUR',
  status              TEXT NOT NULL DEFAULT 'pradeta' CHECK (status IN ('pradeta','apmoketa','nepavyko','grazinta')),
  refund_reason       TEXT,
  paid_at             TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS invoices (
  id              TEXT PRIMARY KEY,
  partner_id      TEXT NOT NULL REFERENCES partners(id),
  month           TEXT NOT NULL,                -- 'YYYY-MM'
  amount_cents    INTEGER NOT NULL,
  file_key        TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (partner_id, month)
);

-- Žurnalas: tik įrašoma, niekada nekeičiama; trinami tik senesni nei 365 d. įrašai (saugojimo terminas).
CREATE TABLE IF NOT EXISTS audit_log (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actor_type      TEXT NOT NULL CHECK (actor_type IN ('client','partner','admin','system','provider')),
  actor_id        TEXT,
  action          TEXT NOT NULL,
  object_type     TEXT,
  object_id       TEXT,
  ip              TEXT
);
CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log yra nekeičiamas'); END;
CREATE TRIGGER IF NOT EXISTS audit_log_no_delete_recent BEFORE DELETE ON audit_log
WHEN OLD.at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-365 days')
BEGIN SELECT RAISE(ABORT, 'audit_log yra nekeičiamas'); END;

-- Vienkartinės atsisiuntimo nuorodos (saugoma tik žetono maiša).
CREATE TABLE IF NOT EXISTS download_tokens (
  token_hash      TEXT PRIMARY KEY,
  contract_id     TEXT NOT NULL REFERENCES contracts(id),
  expires_at      TEXT NOT NULL,
  used_at         TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Vienkartiniai prisijungimo kodai per Resend (saugoma tik kodo maiša).
CREATE TABLE IF NOT EXISTS login_codes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  email           TEXT NOT NULL,
  code_hash       TEXT NOT NULL,
  expires_at      TEXT NOT NULL,
  used_at         TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_login_codes_email ON login_codes(email, created_at);

-- Laukiančiųjų sąrašas („Netrukus“ puslapis): el. paštas patvirtinamas nuoroda (dvigubas patvirtinimas).
CREATE TABLE IF NOT EXISTS waitlist (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  email            TEXT NOT NULL UNIQUE,
  token_hash       TEXT,
  token_expires_at TEXT,
  last_mail_at     TEXT,
  confirmed_at     TEXT,
  unsubscribed_at  TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_waitlist_token ON waitlist(token_hash);

-- Lankytojų pastabos ir pasiūlymai apie svetainę („Turite pastabų?“ valdiklis).
CREATE TABLE IF NOT EXISTS feedback (
  id              TEXT PRIMARY KEY,
  message         TEXT NOT NULL,
  email           TEXT,
  page_url        TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Vienkartiniai kvietimai pateikti patvirtintą atsiliepimą (tik sutartis pasirašiusiems klientams; saugoma tik žetono maiša).
CREATE TABLE IF NOT EXISTS review_invites (
  id              TEXT PRIMARY KEY,
  request_id      TEXT NOT NULL REFERENCES requests(id),
  partner_id      TEXT REFERENCES partners(id),
  kind            TEXT NOT NULL CHECK (kind IN ('platform','partner')),
  token_hash      TEXT NOT NULL UNIQUE,
  expires_at      TEXT NOT NULL,
  sent_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  used_at         TEXT,
  UNIQUE (request_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_review_invites_token ON review_invites(token_hash);

-- Patvirtinti klientų atsiliepimai apie Storno platformą (po 3 d.) ir buhalterius (po 30 d.).
-- Viešai nesaugomi ir nerodomi asmens duomenys – tik kliento pasirinktas arba anoniminis įrašas (pvz. „Patvirtintas klientas (MB)“).
CREATE TABLE IF NOT EXISTS reviews (
  id              TEXT PRIMARY KEY,
  request_id      TEXT NOT NULL REFERENCES requests(id),
  partner_id      TEXT REFERENCES partners(id),
  kind            TEXT NOT NULL CHECK (kind IN ('platform','partner')),
  rating          INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment         TEXT,
  author_label    TEXT NOT NULL,
  visible         INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (request_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_reviews_kind_partner ON reviews(kind, partner_id, visible);

-- Nuoseklių sutarčių numerių (ST-YYMMDD-001) atominis dienos skaitiklis.
CREATE TABLE IF NOT EXISTS contract_sequences (
  day_key  TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0
);




-- Automatinės sąskaitos faktūros už apmokėtą komisinį (migracija 0012).
CREATE TABLE IF NOT EXISTS commission_invoices (
  id            TEXT PRIMARY KEY,
  number        TEXT NOT NULL UNIQUE,
  request_id    TEXT NOT NULL UNIQUE REFERENCES requests(id),
  payment_id    TEXT,
  partner_id    TEXT NOT NULL REFERENCES partners(id),
  amount_cents  INTEGER NOT NULL,
  issued_at     TEXT NOT NULL,
  file_key      TEXT NOT NULL,
  wrapped_key   TEXT NOT NULL,
  sha256        TEXT NOT NULL,
  email_status  TEXT,
  emailed_at    TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_cinv_issued ON commission_invoices(issued_at);

-- Automatinės kreditinės PVM sąskaitos faktūros už grąžintą komisinį (migracija 0013).
CREATE TABLE IF NOT EXISTS commission_credit_notes (
  id            TEXT PRIMARY KEY,
  number        TEXT NOT NULL UNIQUE,
  invoice_id    TEXT NOT NULL UNIQUE REFERENCES commission_invoices(id),
  request_id    TEXT NOT NULL UNIQUE REFERENCES requests(id),
  partner_id    TEXT NOT NULL REFERENCES partners(id),
  amount_cents  INTEGER NOT NULL,
  reason        TEXT,
  issued_at     TEXT NOT NULL,
  file_key      TEXT NOT NULL,
  wrapped_key   TEXT NOT NULL,
  sha256        TEXT NOT NULL,
  email_status  TEXT,
  emailed_at    TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_ccn_issued ON commission_credit_notes(issued_at);
