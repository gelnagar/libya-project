// Proposes, and never applies: (1) entries in the Intelligence view that look like the same thing under two spellings, and
// (2) Intelligence places that look like a place already on the map but carry no link to it.
// A person decides. Approved proposals go in archive/unknown/links-approved.json (scripts/apply-unknown-links.mjs applies them).
//   node scripts/propose-links.mjs          write archive/review/link-proposals.json and link-proposals.md
//   node scripts/propose-links.mjs --check  fail if the files on disk are out of date
import fs from 'node:fs'; import vm from 'node:vm';
const win = {}; const ctx = { window: win };
for (const f of ['public/name-fold.js', 'public/data/unknown.js']) vm.runInNewContext(fs.readFileSync(f, 'utf8'), ctx);
const fold = win.ATLAS_NAMEFOLD, N = win.ATLAS_UNKNOWN.nodes, E = win.ATLAS_UNKNOWN.edges;
const names = JSON.parse(fs.readFileSync('archive/model/names.json', 'utf8')).entries;
const done = JSON.parse(fs.readFileSync('archive/unknown/links-approved.json', 'utf8'));
const settled = new Set([...done.merge.flatMap((m) => m.drop.map((d) => [m.keep, d].sort().join(' | '))), ...done.map.map((m) => m.node + ' > ' + m.map), ...done.refused]);

// words that say what kind of thing it is, not which one: two names that differ only by these are the same candidate
const GENERIC = new Set('the of al el a an in at near and air airfield airbase airport base field strip military camp complex facility site plant factory centre center prison barracks port harbour harbor town city village oasis area region province district headquarters hq building office compound installation'.split(' '));
const CLASS = { person: 'person', org: 'org', state: 'org', place: 'place', mapped: 'place', event: 'event', unknown: 'thing' };
const words = (s, keepBrackets) => fold(String(s).replace(keepBrackets ? /[()]/g : /\(.*?\)/g, ' ').replace(/[’']s\b/g, '').replace(/s[’']/g, 's ').replace(/\bno\.?\s*\d+/gi, ' ')).split(/[^a-z0-9؀-ۿ]+/).filter(Boolean);
const core = (s, kb) => words(s, kb).filter((w) => !GENERIC.has(w)).map((w) => w.replace(/^(.)\1/, '$1')); // Maatan = Matan
const key = (s, kb) => core(s, kb).sort().join(' ');
const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
/** how alike two names are: 'same words', 'one spelling apart', 'one extra word', or null */
// keepBrackets: words in brackets count ("People's Bureau (Ankara)" is not "People's Bureau"); used when comparing two Intelligence entries
function alike(a, b, keepBrackets) {
  const ka = key(a, keepBrackets), kb = key(b, keepBrackets); if (!ka || !kb) return null;
  if (ka === kb) return 'same words';
  if (ka.length >= 7 && kb.length >= 7 && lev(ka, kb) === 1 && !/\d/.test(ka + kb)) return 'one spelling apart';
  const A = new Set(ka.split(' ')), B = new Set(kb.split(' ')), [S, L] = A.size <= B.size ? [A, B] : [B, A];
  if (S.size >= 2 && L.size === S.size + 1 && [...S].every((w) => L.has(w))) return 'one extra word';
  return null;
}
const deg = N.map(() => 0); E.forEach((e) => { deg[e.s]++; deg[e.t]++; });
const linked = (i, j) => E.some((e) => (e.s === i && e.t === j) || (e.s === j && e.t === i));

// 1. the same thing twice
const dup = [];
for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
  const a = N[i], b = N[j]; if (CLASS[a.kind] !== CLASS[b.kind] || a.kind === 'event') continue;
  let how = null; for (const x of [a.name, ...(a.aka || [])]) { for (const y of [b.name, ...(b.aka || [])]) { how = alike(x, y, true); if (how) break; } if (how) break; }
  if (!how) continue;
  // keep the one already linked to the map, else the one mentioned more, else the one with more connections, else the first
  const pref = ((a.map ? 1 : 0) - (b.map ? 1 : 0)) || (a.n - b.n) || (deg[i] - deg[j]);
  const [keep, drop] = pref >= 0 ? [a, b] : [b, a];
  const id = [keep.id, drop.id].sort().join(' | '); if (settled.has(id)) continue;
  dup.push({ id, keep: keep.id, drop: drop.id, names: [keep.name, drop.name], kind: CLASS[a.kind], how, mentions: [keep.n, drop.n], alreadyConnected: linked(i, j) });
}
// 2. an Intelligence place that is on the map
// only places "Open on map" can open: not the entries with no known site (those are shown in the Intelligence view itself)
const pw = {}; const pc = vm.createContext({ window: pw });
for (const f of ['public/data/sites.js', 'public/data/areas.js', ...fs.readdirSync('public/data/regions').filter((f) => /\.js$/.test(f) && !f.startsWith('_')).sort().map((f) => 'public/data/regions/' + f)]) vm.runInContext(fs.readFileSync(f, 'utf8'), pc);
const offMap = new Set((pw.ATLAS_OFFMAP || []).map((x) => x.id)), openable = new Set([...(pw.ATLAS_SITES || []), ...(pw.ATLAS_AREAS || [])].map((x) => x.id).filter((id) => !offMap.has(id)));
const onMap = names.filter((n) => n.from === 'map' && /^(site|area):/.test(n.id) && openable.has(n.id.split(':')[1]));
const link = [];
N.forEach((n) => {
  if (CLASS[n.kind] !== 'place' || n.map) return;
  const hits = [];
  for (const m of onMap) { let how = null; for (const x of [n.name, ...(n.aka || [])]) { for (const y of [m.en, ...(m.variants || [])]) { how = y && alike(x, y); if (how) break; } if (how) break; } if (how) hits.push({ map: m.id.split(':')[1], set: m.id.split(':')[0], mapName: m.en, region: m.region, how }); }
  for (const h of hits) { const id = n.id + ' > ' + h.map; if (!settled.has(id)) link.push({ id, node: n.id, name: n.name, mentions: n.n, ...h, choices: hits.length }); }
});
const rank = { 'same words': 0, 'one spelling apart': 1, 'one extra word': 2 };
dup.sort((a, b) => rank[a.how] - rank[b.how] || a.id.localeCompare(b.id)); link.sort((a, b) => rank[a.how] - rank[b.how] || a.id.localeCompare(b.id));

const out = { note: 'Proposals only. Nothing here is shown on the site until a person approves it in archive/unknown/links-approved.json.', duplicates: dup, mapLinks: link };
const md = ['# Link proposals', '', 'Made by `scripts/propose-links.mjs`. Nothing here is live. To approve one, name the two entries (the numbers change as proposals are settled); it moves to', '`archive/unknown/links-approved.json`. To refuse one for good, say so and it will not be proposed again.', '',
  `## The same thing twice in the Intelligence view (${dup.length})`, '', '| # | Keep | Fold into it | Kind | Why proposed | Mentions |', '|---|---|---|---|---|---|',
  ...dup.map((d, i) => `| D${i + 1} | ${d.names[0]} | ${d.names[1]} | ${d.kind} | ${d.how} | ${d.mentions.join(' + ')} |`), '',
  `## Intelligence places that look like a place on the map (${link.length})`, '', '| # | Intelligence entry | Map entry | Region | Why proposed |', '|---|---|---|---|---|',
  ...link.map((l, i) => `| M${i + 1} | ${l.name} | ${l.mapName} (${l.set} ${l.map}) | ${l.region} | ${l.how}${l.choices > 1 ? ', one of ' + l.choices + ' possible' : ''} |`), ''].join('\n');
const J = 'archive/review/link-proposals.json', M = 'archive/review/link-proposals.md', jt = JSON.stringify(out, null, 1) + '\n';
console.log(`link proposals: ${dup.length} possible duplicates, ${link.length} possible map links (${settled.size} already settled)`);
if (process.argv.includes('--check')) { const ok = fs.existsSync(J) && fs.readFileSync(J, 'utf8') === jt && fs.readFileSync(M, 'utf8') === md; if (!ok) console.log('link proposals are out of date: run node scripts/propose-links.mjs'); process.exit(ok ? 0 : 1); }
fs.writeFileSync(J, jt); fs.writeFileSync(M, md);
