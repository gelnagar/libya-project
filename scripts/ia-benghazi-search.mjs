// Searches the Internet Archive catalogue for Benghazi texts (docs/claims-plan.md, Track B). Catalogue details only, no documents.
//   node scripts/ia-benghazi-search.mjs            writes data/work/ia-hits.json (git-ignored)
// One request at a time through lib/fetcher.mjs. Drops items the archive already cites or holds.
import fs from 'node:fs'; import { get } from './lib/fetcher.mjs';
const N = '(Benghazi OR Banghazi OR "Ben Ghazi")', d = (a, b) => `date:[${a}-01-01 TO ${b}-12-31]`;
const Q = { '1911-1942': `(Benghazi OR Bengasi OR Berenice) AND (Cirenaica OR Cyrenaica) AND ${d(1911, 1942)}`, '1943-1951': `(Benghazi OR Bengasi OR Cyrenaica) AND ${d(1943, 1951)}`,
  '1952-1968': `Benghazi AND (Libya OR Idris OR consulate OR university) AND ${d(1952, 1968)}`, '1969-1979': `${N} AND (Qadhafi OR Qadhdhafi OR Gaddafi OR students) AND ${d(1969, 1979)}`,
  '1980-1989': `${N} AND (JPRS OR FBIS OR raid OR executions) AND ${d(1980, 1989)}`, '1990-2010': `(Benghazi OR Banghazi) AND ${d(1990, 2010)}`,
  '2011-present': `Benghazi AND (uprising OR consulate OR Haftar OR "Operation Dignity") AND ${d(2011, 2026)}`, 'arabic': '(بنغازي OR بنغازى) AND (ليبيا OR برقة)' };
const known = new Set(JSON.parse(fs.readFileSync('archive/model/sources.json', 'utf8')).map((s) => (/archive\.org\/details\/([^/?#]+)/.exec(s.url || '') || [])[1]).filter(Boolean));
const out = {}, seen = new Set();
for (const [k, q] of Object.entries(Q)) { let page = 1, total = 0, rows = [];
  do { const u = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q + ' AND mediatype:texts')}&${['identifier', 'title', 'date', 'creator', 'language', 'collection', 'description', 'imagecount'].map((f) => 'fl[]=' + f).join('&')}&rows=200&page=${page}&output=json`;
    const j = await get(u, { as: 'json', gap: 1500 }); if (!j?.response) { console.log(k, 'no answer on page', page); break; } total = j.response.numFound; rows.push(...j.response.docs); page++; } while (rows.length < total && page <= 5);
  const fresh = rows.filter((r) => !known.has(r.identifier) && !seen.has(r.identifier) && seen.add(r.identifier));
  out[k] = { query: q, total, read: rows.length, fresh }; console.log(k.padEnd(13), 'found', total, 'listed', rows.length, 'new to us', fresh.length); }
fs.writeFileSync('data/work/ia-hits.json', JSON.stringify(out, null, 1));
