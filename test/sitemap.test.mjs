// Dinaminio sitemap.xml testas: statiniai puslapiai + tik patvirtinti buhalterių /imone/[slug] profiliai.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestGet as sitemapGet } from '../functions/sitemap.xml.js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
sqlite.prepare(
  `INSERT INTO partners (id, name, profile, pricing, active, profile_status, reviewed_at)
   VALUES ('p1', 'MB Apskaita', '{"slug":"mb-apskaita"}', '{}', 1, 'published', '2026-12-15T10:00:00Z'),
          ('p2', 'Juodraštis', '{"slug":"juodrastis"}', '{}', 0, 'draft', NULL),
          ('p3', 'Laukiantis', '{"slug":"laukiantis"}', '{}', 0, 'pending_review', NULL)`
).run();

const DB = {
  prepare(sql) {
    return {
      async all() {
        return { results: sqlite.prepare(sql).all() };
      },
    };
  },
};

const res = await sitemapGet({ env: { DB } });
assert.equal(res.status, 200);
assert.match(res.headers.get('Content-Type') || '', /application\/xml/);
const xml = await res.text();
assert.ok(xml.includes('<loc>https://storno.lt/</loc>'));
assert.ok(xml.includes('<loc>https://storno.lt/mb-mokesciai.html</loc>'));
assert.ok(xml.includes('<loc>https://storno.lt/individualios-imones-apskaita.html</loc>'));
assert.ok(xml.includes('<loc>https://storno.lt/imone/mb-apskaita</loc>'));
assert.ok(!xml.includes('juodrastis'));
assert.ok(!xml.includes('laukiantis'));
console.log('Dinaminio sitemap.xml testas praėjo');
