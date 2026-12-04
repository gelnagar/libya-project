// Named OpenStreetMap features around every regional town: the list of real places an entry may be matched to.
//   node scripts/osm-places.mjs [region ...]     writes archive/model/osm-places/<region>.tsv
// One line per feature: id (n/w/r + OpenStreetMap id), town, kind, lat, lon, name, English name, Arabic name, other names.
// Streets are many short ways with one name: they are joined into one line (the middle of their pieces, the id of one piece).
// Positions are OpenStreetMap's (© OpenStreetMap contributors, ODbL); nothing here is typed in by hand.
import fs from 'node:fs';
const MIRRORS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter'];
const RADIUS_KM = 25;
const KEYS = ['aeroway', 'military', 'amenity', 'historic', 'tourism', 'leisure', 'office', 'government', 'man_made', 'industrial', 'harbour', 'landuse', 'place', 'railway', 'power', 'building', 'highway', 'natural', 'waterway', 'boundary', 'shop'];
const regions = JSON.parse(fs.readFileSync('archive/model/regions.json', 'utf8')).regions.filter((r) => r.id !== 'tripoli');
const want = process.argv.slice(2);
const clean = (t) => String(t || '').replace(/[\t\r\n]+/g, ' ').trim();
async function overpass(q) {
  let err;
  for (let round = 0; round < 3; round++) for (const m of MIRRORS) {
    try {
      const r = await fetch(m, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'atlas-research/1.0' }, signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error(m + ' ' + r.status);
      const j = await r.json(); if (!j.elements) throw new Error('no elements'); return j.elements;
    } catch (e) { err = e; await new Promise((s) => setTimeout(s, 3000)); }
  }
  throw err;
}
fs.mkdirSync('archive/model/osm-places', { recursive: true });
for (const reg of regions) {
  if (want.length && !want.includes(reg.id)) continue;
  const rows = new Map();
  for (const t of reg.towns) {
    const els = await overpass(`[out:json][timeout:170];nwr(around:${RADIUS_KM * 1000},${t.lat},${t.lon})[name];out center tags;`);
    for (const e of els) {
      const g = e.tags || {}, lat = e.lat ?? (e.center && e.center.lat), lon = e.lon ?? (e.center && e.center.lon); if (lat == null) continue;
      const k = KEYS.find((x) => g[x]); const kind = k ? k + '=' + g[k] : 'other';
      const names = [g.name, g['name:en'] || g.int_name || '', g['name:ar'] || '', [g.alt_name, g.old_name, g.official_name, g['old_name:en'], g['alt_name:en'], g.short_name, g.loc_name].filter(Boolean).join('; ')].map(clean);
      const key = k === 'highway' ? 'hw|' + t.name + '|' + names[0] : e.type[0] + e.id;
      const p = rows.get(key);
      if (p) { p.n++; p.lat += lat; p.lon += lon; } else rows.set(key, { id: e.type[0] + e.id, town: t.name, kind, lat, lon, n: 1, names });
    }
    console.log(reg.id, t.name, els.length);
  }
  const list = [...rows.values()].sort((a, b) => (a.town < b.town ? -1 : a.town > b.town ? 1 : a.names[0] < b.names[0] ? -1 : 1));
  fs.writeFileSync(`archive/model/osm-places/${reg.id}.tsv`, '# Named OpenStreetMap features within ' + RADIUS_KM + ' km of each town (© OpenStreetMap contributors, ODbL). Written by scripts/osm-places.mjs on ' + new Date().toISOString().slice(0, 10) + '.\n'
    + 'id\ttown\tkind\tlat\tlon\tname\tname_en\tname_ar\tother_names\n'
    + list.map((r) => [r.id, r.town, r.kind, (r.lat / r.n).toFixed(5), (r.lon / r.n).toFixed(5), ...r.names].join('\t')).join('\n') + '\n');
  console.log(reg.id, 'features', list.length);
}
