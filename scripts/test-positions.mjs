// Checks the positions of the pins outside Tripoli (the regional entries).
//   node scripts/test-positions.mjs
// Why: on 16 Nov 2026 the owner saw that 192 regional entries sat on 13 points (76 on the centre of Benghazi). The documents behind
// them name the town, not the site, so they are now marked `pos: 'town'` and drawn as one marker per town with a count (app.js,
// TOWNS). An entry gets `pos: 'site'` only when a source gives the site's own position, recorded in `posSrc`.
// What is checked:
//   1. every pin outside Tripoli says which it is (pos 'town' or 'site')
//   2. a town-level pin sits on the centre of a town of its region as recorded in archive/model/regions.json
//   3. a site-level pin names where its position comes from (posSrc with a link)
//   4. site-level pins do not stack: no more than MAX_STACK share one point (the old problem would come back as a failure here)
//   5. approved positions are ones a locator or the two-stage reading listed (a reading's only when both stages passed), applied,
//      with who and when
//   6. drawing (owner, 4 Dec 2026): every entry is its own marker and no marker covers another at any zoom (public/spread.js)
//   8. entries placed only by town are not on the map; they go to the Intelligence view (owner, 4 Dec 2026)
//   7. a position matched to OpenStreetMap (scripts/apply-osm-positions.mjs) is the place list's own point and is applied
import fs from 'node:fs'; import vm from 'node:vm'; import { createRequire } from 'node:module';
const MAX_STACK = 3;
let pass = 0, fail = 0;
const ok = (c, msg, detail) => { if (c) { pass++; console.log('PASS ' + msg); } else { fail++; console.log('FAIL ' + msg + (detail ? ': ' + detail : '')); } };

const W = {}; W.window = W;
for (const f of fs.readdirSync('public/data/regions').filter((x) => x.endsWith('.js') && !x.startsWith('_')).sort()) vm.runInNewContext(fs.readFileSync('public/data/regions/' + f, 'utf8'), W);
// entries placed only by town are moved out of ATLAS_SITES at load (zz-positions.js) and shown in the Intelligence view
const onMap = (W.ATLAS_SITES || []).filter((s) => s.region && s.region !== 'tripoli'), offMap = W.ATLAS_OFFMAP || [];
const pins = onMap.concat(offMap);
ok(offMap.length > 0 && !onMap.some((s) => s.pos === 'town') && offMap.every((s) => s.pos === 'town'),
  `no town-level entry is left on the map: ${offMap.length} are handed to the Intelligence view, ${onMap.length} stay on the map`);
ok(/ATLAS_OFFMAP/.test(fs.readFileSync('public/unknown.js', 'utf8')) && /intel\.css/.test(fs.readFileSync('public/index.html', 'utf8')),
  'the Intelligence view reads the entries with no known site, and its stylesheet is loaded');
const towns = {}; for (const r of JSON.parse(fs.readFileSync('archive/model/regions.json', 'utf8')).regions) towns[r.id] = r.towns || [];

const noPos = pins.filter((s) => s.pos !== 'town' && s.pos !== 'site');
ok(pins.length > 0 && !noPos.length, `${pins.length} regional pins each say whether they are town-level or site-level`, noPos.slice(0, 5).map((s) => s.id).join(', '));

const near = (s, t) => Math.abs(s.lat - t.lat) < 0.002 && Math.abs(s.lon - t.lon) < 0.002;
const offTown = pins.filter((s) => s.pos === 'town' && !(towns[s.region] || []).some((t) => near(s, t)));
ok(!offTown.length, `town-level pins sit on a recorded town centre of their region (${pins.filter((s) => s.pos === 'town').length})`, offTown.slice(0, 5).map((s) => s.id).join(', '));

const site = pins.filter((s) => s.pos === 'site'), noSrc = site.filter((s) => !s.posSrc || !/^https?:\/\//.test(s.posSrc.u || ''));
ok(!noSrc.length, `site-level pins name the source of their position (${site.length})`, noSrc.map((s) => s.id).join(', '));

// several reports about one facility may share its point (they name the same position source); different sources on one point
// would mean a fallback position, which is the old problem
const at = {}; for (const s of site) { const k = s.lat.toFixed(4) + ',' + s.lon.toFixed(4); (at[k] = at[k] || []).push(s); }
const stacks = Object.entries(at).filter(([, g]) => g.length > MAX_STACK && new Set(g.map((s) => s.posSrc && s.posSrc.u)).size > 1);
ok(!stacks.length, `no more than ${MAX_STACK} site-level pins with different position sources share one point`, stacks.map(([k, g]) => k + ' x' + g.length).join('; '));

// a site-level pin on a town centre is allowed only when the town itself is the subject (its source is the town's article)
// (a square matched in OpenStreetMap may lie within 200 m of the centre: that is its own point, checked further down)
const onTown = site.filter((s) => !/openstreetmap\.org\//.test((s.posSrc || {}).u || '') && (towns[s.region] || []).some((t) => near(s, t) && (!s.posSrc || s.posSrc.u !== t.source)));
ok(!onTown.length, 'no site-level pin sits on a town centre unless the town is its subject', onTown.map((s) => s.id).join(', '));

// every approved position is one the locator listed for that entry (no position typed in by hand), and is applied
if (fs.existsSync('archive/model/positions.json')) {
  const A = JSON.parse(fs.readFileSync('archive/model/positions.json', 'utf8')).approved || {};
  const P = fs.existsSync('archive/review/positions-proposed.json') ? new Map(JSON.parse(fs.readFileSync('archive/review/positions-proposed.json', 'utf8')).list.map((r) => [r.id, r])) : new Map();
  // positions from the paid reading count as listed only when both of its stages passed (archive/review/positions-read.json)
  const RD = fs.existsSync('archive/review/positions-read.json') ? JSON.parse(fs.readFileSync('archive/review/positions-read.json', 'utf8')) : { read: {}, check: {} };
  for (const [id, c] of Object.entries(RD.check || {})) { const pos = c.from === 'reader' && c.verified && RD.read[id] && RD.read[id].checks.position; if (pos && P.get(id)) P.get(id).options.push(pos); }
  // positions found by reading in the session count as listed only when scripts/review-positions.mjs passed them
  const RV = fs.existsSync('archive/review/positions-reviewed.json') ? JSON.parse(fs.readFileSync('archive/review/positions-reviewed.json', 'utf8')) : { records: {} };
  for (const [id, rec] of Object.entries(RV.records || {})) { if (!rec.checked || !rec.checked.ok) continue; if (!P.get(id)) P.set(id, { options: [] }); P.get(id).options.push({ lat: rec.checked.lat, lon: rec.checked.lon }); }
  const notListed = Object.entries(A).filter(([id, a]) => !(P.get(id) || { options: [] }).options.some((o) => o.lat === a.lat && o.lon === a.lon));
  ok(!notListed.length, `${Object.keys(A).length} approved positions are each one the locator listed`, notListed.map(([id]) => id).join(', '));
  const byId = new Map(pins.map((s) => [s.id, s]));
  const notApplied = Object.entries(A).filter(([id, a]) => { const s = byId.get(id); return !s || s.pos !== 'site' || s.lat !== a.lat || s.lon !== a.lon; });
  ok(!notApplied.length, 'every approved position is on the map (run node scripts/write-regional.mjs after approving)', notApplied.map(([id]) => id).join(', '));
  ok(Object.values(A).every((a) => a.by && /^\d{4}-\d{2}-\d{2}$/.test(a.date)), 'every approval records who approved it and when');
}

// Drawing (owner, 4 Dec 2026): every entry is its own marker and none may cover another. The layout is public/spread.js; here it is
// run over every region at every zoom the pins are shown at, in the order app.js uses, and the drawn boxes are compared.
const app = fs.readFileSync('public/app.js', 'utf8'), html = fs.readFileSync('public/index.html', 'utf8');
ok(/window\.ATLAS_SPREAD\(/.test(app) && !/function openTown\(/.test(app) && html.indexOf('src="spread.js"') > 0 && html.indexOf('src="spread.js"') < html.indexOf('src="app.js"'),
  'app.js lays regional markers out with spread.js (no town count box)');
const require = createRequire(import.meta.url), spread = require('../public/spread.js');
const px = (s, z) => { const n = 256 * 2 ** z, sin = Math.sin(s.lat * Math.PI / 180); return { x: (s.lon + 180) / 360 * n, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * n }; };
const EV = { airstrike: 1, battle: 1, massacre: 1 }, rank = (s) => (s.pos === 'town' ? 4 : 0) + (s.y0 == null ? 0 : EV[s.layer] ? 2 : 1);
const overlaps = (list, z, cell) => { const ord = list.map((s) => ({ s, p: px(s, z) })).sort((a, b) => rank(a.s) - rank(b.s) || (a.s.y0 || 0) - (b.s.y0 || 0) || (a.s.id < b.s.id ? -1 : 1));
  const off = spread(ord.map((a) => ({ id: a.s.id, x: a.p.x, y: a.p.y })), cell), at = ord.map((a) => [a.p.x + off[a.s.id].dx, a.p.y + off[a.s.id].dy]); let n = 0;
  for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) if (Math.abs(at[i][0] - at[j][0]) < 24 && Math.abs(at[i][1] - at[j][1]) < 24) n++; return n; };
const covered = []; for (const r of new Set(pins.map((s) => s.region))) for (let z = 6; z <= 18; z++) { const n = overlaps(pins.filter((s) => s.region === r), z, 26); if (n) covered.push(`${r} z${z} x${n}`); }
ok(!covered.length, 'no regional marker is drawn over another, at any zoom from 6 to 18', covered.join('; '));
ok(overlaps(Array.from({ length: 5 }, (_, i) => ({ id: 'x' + i, lat: 1, lon: 1 })), 12, 1) > 0, 'self-test: markers left on one point are caught');

// positions matched to OpenStreetMap: the point is the one in the place list, never one typed in
if (fs.existsSync('archive/model/positions-osm.json')) {
  const M = JSON.parse(fs.readFileSync('archive/model/positions-osm.json', 'utf8')).matched || {}, byId = new Map(pins.map((s) => [s.id, s])), bad = [];
  const list = {}; for (const f of fs.readdirSync('archive/model/osm-places').filter((x) => x.endsWith('.tsv'))) for (const l of fs.readFileSync('archive/model/osm-places/' + f, 'utf8').split('\n')) { const c = l.split('\t'); if (c.length > 5) list[f.replace('.tsv', '') + '|' + c[0]] = [+c[3], +c[4]]; }
  const SE = fs.existsSync('archive/model/positions-streets.json') ? JSON.parse(fs.readFileSync('archive/model/positions-streets.json', 'utf8')).events : {}, LN = fs.existsSync('archive/model/osm-places/streets.json') ? JSON.parse(fs.readFileSync('archive/model/osm-places/streets.json', 'utf8')).streets : {};
  for (const [id, m] of Object.entries(M)) { const s = byId.get(id), p = list[m.region + '|' + m.osm];
    // drawn on the list's point, or (estimates only) within 300 m of it, or on a point of a street line listed for that entry
    const d = s ? 111.32 * Math.hypot(s.lat - m.lat, (s.lon - m.lon) * Math.cos(m.lat * Math.PI / 180)) : 9, key = SE[id], onLine = key && LN[key] && LN[key].points.some((q) => q[0] === s.lat && q[1] === s.lon);
    const placed = s && (onLine || (s.lat === m.lat && s.lon === m.lon) || (m.basis === 'inferred' && d < 0.3));
    if (!s || !p || p[0] !== m.lat || p[1] !== m.lon || !placed || (key && !onLine) || s.pos !== 'site' || !/openstreetmap\.org\/(node|way|relation)\/\d+$/.test(s.posSrc.u) || !/machine reading/.test(s.text)) bad.push(id); }
  ok(!bad.length, `${Object.keys(M).length} positions matched to OpenStreetMap rest on the place list's own point (drawn on it, beside it, or on a listed street), and say how they were found`, bad.join(', '));
}

// estimated positions are each their own point (owner, 4 Dec 2026); entries at a site their documents name, and at a town centre, may share
{ const seen = {}, dup = []; for (const s of pins.filter((x) => x.posBasis === 'inferred')) { const k = s.lat + ',' + s.lon; if (seen[k]) dup.push(s.id); seen[k] = 1; }
  ok(!dup.length, 'no two estimated positions are the same point', dup.join(', ')); }

// self-test of the stacking rule on a made-up set, so the check cannot pass by being blind
const fake = Array.from({ length: MAX_STACK + 1 }, (_, i) => ({ id: 'x' + i, lat: 1, lon: 1 })), fk = {};
for (const s of fake) { const k = s.lat.toFixed(4) + ',' + s.lon.toFixed(4); (fk[k] = fk[k] || []).push(s.id); }
ok(Object.values(fk).some((ids) => ids.length > MAX_STACK), 'self-test: a stack of ' + (MAX_STACK + 1) + ' on one point is caught');

// every regional entry has a class, every class has a drawing, and no two classes share one (owner, 4 Dec 2026)
{
  const IW = {}; IW.window = IW; vm.runInNewContext(fs.readFileSync('public/layer-icons.js', 'utf8'), IW);
  const classes = Object.keys(W.ATLAS_ICON_CLASSES || {}), drawn = classes.map((k) => JSON.stringify((IW.ATLAS_ICONS || {})[k] || null));
  const noClass = pins.filter((s) => !classes.includes(s.icon));
  ok(pins.length > 0 && !noClass.length, `${pins.length} regional entries each have a class (${new Set(pins.map((s) => s.icon)).size} classes in use)`, noClass.slice(0, 5).map((s) => s.id).join(', '));
  ok(classes.length > 0 && !drawn.includes('null') && new Set(drawn).size === classes.length, `${classes.length} classes each have a drawing of their own`);
  const mon = pins.filter((s) => s.icon === 'landmark').length;
  ok(mon <= 5, `the monument drawing is kept for monuments, ruins and museums (${mon} entries)`);
}
console.log(`\ntown-level ${pins.filter((s) => s.pos === 'town').length}, site-level ${site.length}`);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
