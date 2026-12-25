-- Migracija 0013: automatinės kreditinės PVM sąskaitos faktūros už grąžintą komisinį (PDF šifruotas R2).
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
