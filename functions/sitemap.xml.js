// Dinaminis sitemap.xml – sujungia visus viešus Storno puslapius su patvirtintais buhalterių profiliais (/imone/[slug]).

const STATIC_PAGES = [
  { path: '/', priority: '1.0', lastmod: '2026-12-16' },
  { path: '/imones.html', priority: '0.9', lastmod: '2026-12-16' },
  { path: '/kaip-tai-veikia.html', priority: '0.8', lastmod: '2026-12-15' },
  { path: '/buhalteriams.html', priority: '0.8', lastmod: '2026-12-15' },
  { path: '/naudinga.html', priority: '0.8', lastmod: '2026-12-16' },
  { path: '/mb-apskaita-ir-buhalteris.html', priority: '0.9', lastmod: '2026-12-16' },
  { path: '/mb-mokesciai.html', priority: '0.9', lastmod: '2026-12-16' },
  { path: '/buhalterines-apskaitos-kainos.html', priority: '0.9', lastmod: '2026-12-16' },
  { path: '/individualios-veiklos-apskaita.html', priority: '0.8', lastmod: '2026-12-15' },
  { path: '/individualios-imones-apskaita.html', priority: '0.8', lastmod: '2026-12-16' },
  { path: '/buhalterija-internetu.html', priority: '0.8', lastmod: '2026-12-15' },
  { path: '/kaip-pasirinkti-buhalterine-imone.html', priority: '0.8', lastmod: '2026-12-15' },
  { path: '/kaip-pakeisti-buhalteri.html', priority: '0.7', lastmod: '2026-12-15' },
  { path: '/kada-reikia-tapti-pvm-moketoju.html', priority: '0.8', lastmod: '2026-12-15' },
  { path: '/apleista-apskaita-kaip-sutvarkyti.html', priority: '0.8', lastmod: '2026-12-15' },
  { path: '/e-prekybos-buhalterine-apskaita.html', priority: '0.8', lastmod: '2026-12-15' },
  { path: '/kaip-rasti-klientu-buhalteriams.html', priority: '0.8', lastmod: '2026-12-15' },
  { path: '/privatumo-politika.html', priority: '0.5', lastmod: '2026-12-10' },
  { path: '/naudojimosi-taisykles.html', priority: '0.5', lastmod: '2026-12-15' },
  { path: '/teisiniai-dokumentai.html', priority: '0.4', lastmod: '2026-12-15' },
];

function escXml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

function isoDate(raw) {
  if (!raw) return null;
  const s = String(raw).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

export async function onRequestGet({ env }) {
  const baseUrl = 'https://storno.lt';
  const urls = STATIC_PAGES.map((p) => ({
    loc: `${baseUrl}${p.path}`,
    lastmod: p.lastmod,
    priority: p.priority,
  }));

  if (env && env.DB) {
    try {
      const { results = [] } = await env.DB.prepare(
        `SELECT id, profile, reviewed_at, created_at
           FROM partners
          WHERE active = 1 AND profile_status = 'published'
          ORDER BY created_at ASC`
      ).all();
      const seen = new Set();
      for (const row of results) {
        let prof = {};
        try { prof = JSON.parse(row.profile || '{}'); } catch { prof = {}; }
        const slug = String(prof.slug || row.id || '').trim();
        if (!slug || seen.has(slug)) continue;
        seen.add(slug);
        urls.push({
          loc: `${baseUrl}/imone/${encodeURIComponent(slug)}`,
          lastmod: isoDate(row.reviewed_at) || isoDate(row.created_at) || '2026-12-16',
          priority: '0.8',
        });
      }
    } catch (e) {
      console.error('sitemap.xml D1 klaida:', e && e.message);
    }
  }

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((u) => `  <url><loc>${escXml(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.priority}</priority></url>`),
    '</urlset>',
  ].join('\n');

  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
