// Positions for regional entries matched to a named OpenStreetMap feature (owner's instruction, 4 Dec 2026: match every entry
// outside Tripoli to its OpenStreetMap place where one can be found; the rest keep the town centre; nothing may stack).
//   node scripts/apply-osm-positions.mjs --import <dir>   check a reading's answers (JSON files, one array each) and record them
//   node scripts/apply-osm-positions.mjs                  write public/data/regions/zz-positions.js from the record
// The record is archive/model/positions-osm.json. A match is kept only when
//   - its feature is in archive/model/osm-places/<region>.tsv (scripts/osm-places.mjs): the position is that line's, never the reader's;
//   - the words it quotes are in the entry's text, a source title, or what its documents say (archive/review/positions-inputs.json);
//   - the reader put its chance at 50 in 100 or more, with a margin of 6 km or less (a wider one says no more than the town does).
// A match the reader inferred from the kind of event, or put below 70, is marked as estimated and says so on the map.
// The matches were made by a machine reading in the session and have not been checked by a person: the entry text says that too.
// zz-positions.js is loaded after the other region files and moves the matched entries; the entry files are not rewritten, so
// scripts/write-regional.mjs can be run again without losing a position.
import fs from 'node:fs';
import vm from 'node:vm';
const STORE = 'archive/model/positions-osm.json', OUT = 'public/data/regions/zz-positions.js';
const store = fs.existsSync(STORE) ? JSON.parse(fs.readFileSync(STORE, 'utf8')) : { note: 'Regional entries matched to a named OpenStreetMap feature by a machine reading. Written by scripts/apply-osm-positions.mjs --import; applied by the same script without arguments. "unmatched" lists what was read and found no place, with the reason.', matched: {}, unmatched: {} };
const W = { ATLAS_SITES: [] };
for (const f of fs.readdirSync('public/data/regions').filter((x) => x.endsWith('.js') && !x.startsWith('_') && !x.startsWith('zz-'))) vm.runInNewContext(fs.readFileSync('public/data/regions/' + f, 'utf8'), { window: W });
const pins = new Map(W.ATLAS_SITES.map((s) => [s.id, s]));
const squash = (t) => String(t || '').replace(/\s+/g, ' ').trim();

const i = process.argv.indexOf('--import');
if (i >= 0) {
  const dir = process.argv[i + 1], date = new Date().toISOString().slice(0, 10);
  const inputs = JSON.parse(fs.readFileSync('archive/review/positions-inputs.json', 'utf8')).entries;
  const places = {};
  for (const f of fs.readdirSync('archive/model/osm-places').filter((x) => x.endsWith('.tsv'))) { const m = places[f.replace('.tsv', '')] = new Map();
    for (const l of fs.readFileSync('archive/model/osm-places/' + f, 'utf8').split('\n')) { const c = l.split('\t'); if (c.length > 5 && c[0] !== 'id') m.set(c[0], { kind: c[2], lat: +c[3], lon: +c[4], name: c[5], en: c[6] }); } }
  let kept = 0, refused = 0, none = 0;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) for (const a of JSON.parse(fs.readFileSync(dir + '/' + f, 'utf8'))) {
    const s = pins.get(a.id); if (!s) { console.log('refused', a.id, 'not a regional entry'); refused++; continue; }
    delete store.matched[a.id]; delete store.unmatched[a.id];
    const no = (why) => { store.unmatched[a.id] = { region: s.region, basis: a.osm ? 'refused' : a.basis, reason: why, date }; };
    if (!a.osm) { no(squash(a.reason)); none++; continue; }
    const p = (places[s.region] || new Map()).get(a.osm);
    const c = inputs[a.id.replace(/^c-/, '')], hay = squash([s.name, s.text, s.relevance, ...(s.sources || []).map((x) => x.t), ...(c ? (c.items || []).flatMap((x) => [x.detail, x.passage]) : [])].join(' '));
    const why = !p ? 'feature ' + a.osm + ' is not in the place list of ' + s.region : !a.quote || !hay.includes(squash(a.quote)) ? 'the quoted words are not in the entry or its documents'
      : !(a.confidence >= 50) ? 'the reader put its chance below 50 in 100' : a.r_km > 6 ? 'a margin over 6 km says no more than the town centre does' : /^place=(city|town)$/.test(p.kind) ? 'the feature is the town itself' : null;
    if (why) { console.log('refused', a.id, why); no('Match refused: ' + why + '.'); refused++; continue; }
    const est = a.basis === 'inferred' || a.confidence < 70;
    store.matched[a.id] = { region: s.region, name: s.name, osm: a.osm, osmName: p.en && p.en !== p.name ? p.en + ' (' + p.name + ')' : p.name, kind: p.kind, lat: p.lat, lon: p.lon,
      r: est ? Math.max(a.r_km || 3, 3) : a.r_km >= 1 && a.r_km <= 6 ? a.r_km : 3, basis: est ? 'inferred' : a.basis === 'area' ? 'area' : 'named', confidence: a.confidence, quote: squash(a.quote), reason: squash(a.reason).replace(/^Estimated:\s*/i, ''), by: 'machine reading in the session, not checked by a person', date };
    kept++;
  }
  const sort = (o) => Object.fromEntries(Object.entries(o).sort());
  fs.writeFileSync(STORE, JSON.stringify({ note: store.note, matched: sort(store.matched), unmatched: sort(store.unmatched) }, null, 1) + '\n');
  console.log(`matched ${kept}, no place ${none}, refused ${refused}`);
}

// Where each matched entry is drawn (owner, 4 Dec 2026: no two entries on one point, carefully).
//   - a street demonstration listed in archive/model/positions-streets.json: its own point on that street's line, in date order;
//   - other estimated entries that share one feature: the earliest on the feature's point, the rest a few dozen metres around it;
//   - entries whose documents name the site keep the site's own point, shared or not: they did happen there.
const SCFG = fs.existsSync('archive/model/positions-streets.json') ? JSON.parse(fs.readFileSync('archive/model/positions-streets.json', 'utf8')) : { streets: {}, events: {} };
const LINES = fs.existsSync('archive/model/osm-places/streets.json') ? JSON.parse(fs.readFileSync('archive/model/osm-places/streets.json', 'utf8')).streets : {};
const when = (id) => (pins.get(id).y0 || 9999) + '|' + id, AT = {};
for (const key of Object.keys(SCFG.streets)) { const line = LINES[key]; if (!line) continue;
  const ids = Object.keys(SCFG.events).filter((id) => SCFG.events[id] === key && store.matched[id] && pins.has(id)).sort((a, b) => (when(a) < when(b) ? -1 : 1));
  ids.forEach((id, i) => { const p = line.points[Math.round((i + 1) * (line.points.length - 1) / (ids.length + 1))]; AT[id] = { lat: p[0], lon: p[1], street: key }; }); }
const shared = {};
for (const [id, m] of Object.entries(store.matched)) if (pins.has(id) && m.basis === 'inferred' && !AT[id]) (shared[m.region + '|' + m.osm] = shared[m.region + '|' + m.osm] || []).push(id);
for (const [k, ids] of Object.entries(shared)) { // an entry whose documents name this site has the point itself; estimates then all go beside it
  const taken = Object.entries(store.matched).some(([id, m]) => pins.has(id) && m.basis !== 'inferred' && m.region + '|' + m.osm === k) ? 1 : 0;
  if (ids.length + taken < 2) continue; ids.sort((a, b) => (when(a) < when(b) ? -1 : 1));
  ids.forEach((id, j) => { const i = j + taken; if (!i) return; const m = store.matched[id], d = 45 * Math.sqrt(i), a = i * 2.399963; // metres out, golden angle round
    AT[id] = { lat: +(m.lat + d * Math.cos(a) / 111320).toFixed(6), lon: +(m.lon + d * Math.sin(a) / (111320 * Math.cos(m.lat * Math.PI / 180))).toFixed(6), beside: true }; }); }

const URLS = { n: 'node', w: 'way', r: 'relation' }, P = {};
for (const [id, m] of Object.entries(store.matched)) {
  if (!pins.has(id)) continue;
  const up = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const at = AT[id], st = at && at.street ? SCFG.streets[at.street] : null;
  if (st) { P[id] = { lat: at.lat, lon: at.lon, r: Math.max(m.r, 3), basis: 'inferred', posSrc: { t: 'OpenStreetMap: ' + st.en + ' (' + st.name + ')', u: `https://www.openstreetmap.org/way/${st.osm.slice(1)}` },
    where: `Estimated position: on ${st.en}, ${st.why}, as mapped by OpenStreetMap, ${Math.max(m.r, 3)} km margin. The documents place this demonstration in the streets of ${st.town} and name no street, so this is a best estimate; it is drawn at its own point along the street so that entries do not sit on top of each other. The estimate was made by a machine reading on ${m.date} and has not been checked by a person.` }; continue; }
  P[id] = { lat: at ? at.lat : m.lat, lon: at ? at.lon : m.lon, r: m.r, basis: m.basis, posSrc: { t: 'OpenStreetMap: ' + m.osmName, u: `https://www.openstreetmap.org/${URLS[m.osm[0]]}/${m.osm.slice(1)}` }, beside: at ? 1 : 0,
    where: (m.basis === 'inferred' ? `Estimated position: ${m.osmName}, as mapped by OpenStreetMap, ${m.r} km margin. ${up(m.reason).replace(/\.?$/, '.')} The documents do not settle the site, so this is a best estimate.`
      : `Mapped at ${m.osmName}, as mapped by OpenStreetMap, ${m.r} km margin. ${up(m.reason).replace(/\.?$/, '.')}`) + (at ? ' Several entries are estimated at this place; this one is drawn a few dozen metres from it so that none covers another.' : '') + ` The match was made by a machine reading on ${m.date} and has not been checked by a person.` };
}
fs.writeFileSync(OUT, `/* GENERATED by scripts/apply-osm-positions.mjs from archive/model/positions-osm.json: do not edit by hand.
   Regional entries matched to a named OpenStreetMap feature (© OpenStreetMap contributors). Loaded after the other region files:
   it moves each matched entry from its town centre to the feature and says in the entry text how the position was found. */
(function () {
  var P = ${JSON.stringify(P, null, 1)};
  (window.ATLAS_SITES || []).forEach(function (s) {
    var p = P[s.id]; if (!p) return;
    s.lat = p.lat; s.lon = p.lon; s.r = p.r; s.pos = 'site'; s.posBasis = p.basis; s.posSrc = p.posSrc;
    var t = String(s.text || ''), re = /Mapped at the centre of [^:]+: the document names the town, not the site\\./;
    s.text = re.test(t) ? t.replace(re, p.where) : t + ' ' + p.where;
  });
  // Entries whose documents name only the town have no place of their own to be drawn at. They leave the map and are shown in
  // the Intelligence view, grouped by town (owner, 4 Dec 2026). The region files keep them; this only moves them at load.
  var S = window.ATLAS_SITES || [], off = [], i;
  for (i = S.length - 1; i >= 0; i--) if (S[i].region && S[i].region !== 'tripoli' && S[i].pos === 'town') off.unshift(S.splice(i, 1)[0]);
  var W = ${JSON.stringify(Object.fromEntries(Object.entries(store.unmatched).filter(([, u]) => u.basis !== 'refused').map(([id, u]) => [id, { why: u.reason, date: u.date }])), null, 1)};
  off.forEach(function (s) { if (W[s.id]) { s.offWhy = W[s.id].why; s.offDate = W[s.id].date; } });
  window.ATLAS_OFFMAP = off;
})();
`);
console.log(`wrote ${OUT}: ${Object.keys(P).length} entries moved`);
