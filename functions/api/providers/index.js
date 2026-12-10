import catalogProviders from '../../_lib/providers-catalog.js';
import { sanitizePricing } from '../../_lib/pricing.js';
import { isProduction } from '../../_lib/http.js';
import { normalizeLegalForms } from '../../_lib/partner-admin.js';
import { avatarUrlFor } from '../../_lib/avatar.js';

// GET /api/providers – aktyvūs Storno buhalteriai ir buhalterinės įmonės iš D1 (+ katalogo pavyzdžiai tik testinėje aplinkoje).
export async function onRequestGet({ env }) {
  const dbList = [];
  if (env && env.DB) {
    try {
      const { results = [] } = await env.DB.prepare(
        `SELECT id, name, legal_form, company_code, vat_code, address, representative, position, basis, phone,
                profile, pricing, contract_mode, template_name, template_sha256
           FROM partners
          WHERE active = 1 AND profile_status = 'published'
          ORDER BY created_at DESC`
      ).all();
      // Tikri patvirtintų klientų atsiliepimai ir sutarčių skaičius iš D1 (atskirai, kad schema migracija netrukdytų sąrašui).
      const reviewStats = new Map();
      const clientCounts = new Map();
      try {
        const { results: rRows = [] } = await env.DB.prepare(
          `SELECT partner_id, COUNT(*) AS cnt, AVG(rating) AS avg_rating
             FROM reviews
            WHERE kind = 'partner' AND visible = 1 AND partner_id IS NOT NULL
            GROUP BY partner_id`
        ).all();
        for (const r of rRows) {
          reviewStats.set(r.partner_id, {
            reviews: Number(r.cnt || 0),
            rating: Number(r.cnt || 0) > 0 ? Math.round(Number(r.avg_rating) * 10) / 10 : null,
          });
        }
      } catch {}
      try {
        const { results: cRows = [] } = await env.DB.prepare(
          `SELECT partner_id, COUNT(*) AS cnt
             FROM requests
            WHERE status IN ('apmoketa', 'pasirasyta') AND partner_id IS NOT NULL
            GROUP BY partner_id`
        ).all();
        for (const c of cRows) clientCounts.set(c.partner_id, Number(c.cnt || 0));
      } catch {}

      for (const p of results) {
        let prof = {};
        let pr = {};
        try { prof = JSON.parse(p.profile || '{}'); } catch { prof = {}; }
        try { pr = JSON.parse(p.pricing || '{}'); } catch { pr = {}; }
        const normForms = normalizeLegalForms(prof.legalForms);
        const pricing = sanitizePricing(pr, { servedLegalForms: normForms });
        const mark = prof.mark || p.name.replace(/[^A-Za-zĄČĘĖĮŠŲŪŽąčęėįšųūž]/g, '').slice(0, 1).toUpperCase() || 'S';
        const rev = reviewStats.get(p.id) || { rating: null, reviews: 0 };
        dbList.push({
          id: p.id,
          slug: prof.slug || p.id,
          mark,
          avatarUrl: avatarUrlFor(p.id, prof),
          name: p.name,
          legalForm: p.legal_form || 'UAB',
          companyCode: p.company_code || '',
          tag: prof.tag || 'Buhalterinė apskaita',
          desc: prof.desc || `${p.name} – buhalterinės apskaitos paslaugos per Storno.`,
          summary: prof.summary || prof.desc || '',
          features: Array.isArray(prof.features) && prof.features.length
            ? prof.features
            : ['Aiški kainodara pagal Storno kintamuosius', 'Atsakymas ir sutarties patvirtinimas per 3 d. d.'],
          highlights: Array.isArray(prof.highlights) ? prof.highlights : [],
          software: Array.isArray(prof.software) && prof.software.length ? prof.software : [],
          legalForms: normForms,
          workStyle: prof.workStyle || {
            focus: 'Lietuvos įmonių ir individualios veiklos buhalterinė apskaita',
            documents: 'Elektroninis dokumentų pateikimas pagal suderintą grafiką',
            communication: 'Tiesioginis ryšys su priskirtu buhalteriu darbo dienomis',
          },
          pricing,
          contractMode: p.contract_mode === 'custom_pdf' ? 'custom_pdf' : 'standard',
          templateName: p.template_name || null,
          hasTemplatePdf: p.contract_mode === 'custom_pdf' && !!p.template_sha256,
          rating: rev.rating,
          reviews: rev.reviews,
          clients: clientCounts.get(p.id) || 0,
          source: 'db',
        });
      }
    } catch (e) {
      console.error('Nepavyko užkrauti D1 buhalterių:', e && e.message);
    }
  }

  if (isProduction(env)) {
    if (dbList.length > 0) {
      return new Response(JSON.stringify({ providers: dbList }), {
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    const samples = catalogProviders.slice(0, 3).map((p) => ({
      ...p,
      rating: null,
      reviews: 0,
      clients: 0,
      pricing: sanitizePricing(p.pricing, { servedLegalForms: p.legalForms }),
      source: 'sample',
      isSample: true,
    }));
    return new Response(JSON.stringify({ providers: samples }), {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const seenNames = new Set(dbList.map((x) => x.name.toLowerCase()));
  const fallback = catalogProviders
    .filter((p) => !seenNames.has(String(p.name || '').toLowerCase()))
    .map((p) => ({ ...p, rating: null, reviews: 0, clients: 0, pricing: sanitizePricing(p.pricing, { servedLegalForms: p.legalForms }), source: 'catalog' }));

  return new Response(JSON.stringify({ providers: [...dbList, ...fallback] }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
