# Storno (storno.lt) – kūrimo aplinka

Platformos valdytoja: **Viktorija Andrulytė** (Individuali veikla, pažyma Nr. 1455349, `info@storno.lt`, `+370 641 11306`).

## Svarbiausi failai ir kur įstatyti galutinius tekstus / kintamuosius

- **`functions/_lib/contract-template.js`** → `STANDARD_CONTRACT_TEMPLATE` – čia įstatykite galutinį užsakovės standartinės sutarties šablono tekstą su `{{...}}` žymomis.
- **`functions/_lib/pricing.js`** → `STORNO_CALCULATOR_VARIABLES` ir `calculateCommissionEur` (30–100 €) – čia vienoje vietoje aprašyti Storno skaičiuoklės kintamieji (bei atitinkami laukai `app.js` ir `partneris.html` / `assets/partneris.js`).
- **`functions/_middleware.js`** – saugumo antraštės (CSP be `unsafe-inline` skriptams, be PostHog), testinės aplinkos slaptažodis, uždaryti vidiniai keliai.
- **`functions/_lib/auth.js` ir `functions/_lib/admin-auth.js`** – prisijungimas 6 skaitmenų Resend kodu su `Authorization: Bearer` sesijų žetonais (slapukai nenaudojami).
- **`db/schema.sql` ir `db/migrations/0009_storno.sql`** – Cloudflare D1 duomenų bazės schema.
- **`test/`** – automatiniai testai (`node --test test/*.test.mjs`).

## Cloudflare Pages aplinkos nustatymai

| Tipas | Pavadinimas | Reikšmė |
| --- | --- | --- |
| Kintamasis | `APP_ENV` | `test` (Production: `production`) |
| Kintamasis | `ADMIN_EMAILS` | `info@storno.lt` |
| Kintamasis | `MAIL_FROM` | `Storno <info@storno.lt>` |
| Paslaptis | `RESEND_API_KEY` | Resend API raktas |
| Paslaptis | `MASTER_KEY` | 32 atsitiktiniai baitai base64url |
| Paslaptis | `TEST_ACCESS_PASSWORD` | testinės aplinkos slaptažodis |
| D1 | `DB` | `storno-dev` / `storno-prod` |
| R2 | `CONTRACTS` | `storno-contracts` (ES jurisdikcija) |
