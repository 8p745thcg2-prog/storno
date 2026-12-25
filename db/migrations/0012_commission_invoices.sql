-- Migracija 0012: automatinės sąskaitos faktūros už apmokėtą komisinį (PDF šifruotas R2, atsisiunčiamas admin paskyroje).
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
