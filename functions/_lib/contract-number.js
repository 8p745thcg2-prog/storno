// Nuoseklių, nesidubliuojančių trumpų sutarčių numerių generavimas: ST-YYMMDD-001, ST-YYMMDD-002, ...
// Data skaičiuojama Lietuvos laiko juostoje (Europe/Vilnius), o skaitiklis atominis D1/SQLite lentelėje.

function vilniusYyMmDd(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Vilnius',
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const byType = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${byType.year}${byType.month}${byType.day}`;
}

export async function nextContractNumber(env, now = new Date()) {
  const dayKey = vilniusYyMmDd(now);
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS contract_sequences (day_key TEXT PRIMARY KEY, last_seq INTEGER NOT NULL DEFAULT 0)'
  ).run();

  const row = await env.DB.prepare(
    `INSERT INTO contract_sequences (day_key, last_seq)
     VALUES (?, 1)
     ON CONFLICT(day_key) DO UPDATE SET last_seq = last_seq + 1
     RETURNING last_seq`
  ).bind(dayKey).first();

  const seq = Number((row && row.last_seq) || 1);
  return `ST-${dayKey}-${String(seq).padStart(3, '0')}`;
}
