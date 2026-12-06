-- Migracija 0009: Storno buhalterių profilių, sutarčių režimo, 30–100 € komisinio ir 30 d. grąžinimų laukai.
ALTER TABLE partners ADD COLUMN legal_form TEXT NOT NULL DEFAULT 'UAB';
ALTER TABLE partners ADD COLUMN vat_code TEXT;
ALTER TABLE partners ADD COLUMN address TEXT;
ALTER TABLE partners ADD COLUMN representative TEXT;
ALTER TABLE partners ADD COLUMN position TEXT DEFAULT 'buhalteris (-ė)';
ALTER TABLE partners ADD COLUMN basis TEXT DEFAULT 'įstatus';
ALTER TABLE partners ADD COLUMN phone TEXT;
ALTER TABLE partners ADD COLUMN bank_account TEXT;
ALTER TABLE partners ADD COLUMN profile TEXT NOT NULL DEFAULT '{}';
ALTER TABLE partners ADD COLUMN contract_mode TEXT NOT NULL DEFAULT 'standard';
ALTER TABLE partners ADD COLUMN template_name TEXT;
ALTER TABLE partners ADD COLUMN template_sha256 TEXT;

ALTER TABLE requests ADD COLUMN commission_eur REAL;
ALTER TABLE requests ADD COLUMN contract_mode TEXT NOT NULL DEFAULT 'standard';
ALTER TABLE requests ADD COLUMN refund_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE requests ADD COLUMN refund_reason TEXT;
ALTER TABLE requests ADD COLUMN refund_requested_at TEXT;
ALTER TABLE requests ADD COLUMN refund_resolved_at TEXT;
ALTER TABLE requests ADD COLUMN refund_deadline_at TEXT;

ALTER TABLE contracts ADD COLUMN contract_mode TEXT NOT NULL DEFAULT 'standard';
ALTER TABLE contracts ADD COLUMN template_name TEXT;
ALTER TABLE contracts ADD COLUMN template_sha256 TEXT;
