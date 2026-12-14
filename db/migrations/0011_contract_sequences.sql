-- Migracija 0011: nuoseklių nesidubliuojančių sutarčių numerių (ST-YYMMDD-001) skaitiklių lentelė.
CREATE TABLE IF NOT EXISTS contract_sequences (
  day_key  TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0
);
