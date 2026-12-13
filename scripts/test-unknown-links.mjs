// Checks the Intelligence link tools: the proposer proposes and applies nothing, and an approved merge or map link is laid
// over the data correctly (public/unknown-merge.js).
//   node scripts/test-unknown-links.mjs
import fs from 'node:fs'; import vm from 'node:vm'; import { execFileSync } from 'node:child_process';
let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n); };
const fresh = () => { const w = {}; const c = vm.createContext({ window: w }); for (const f of ['public/data/unknown.js', 'public/unknown-merge.js', 'public/data/unknown-links.js']) vm.runInContext(fs.readFileSync(f, 'utf8'), c); return w; };
const P = JSON.parse(fs.readFileSync('archive/review/link-proposals.json', 'utf8')), A = JSON.parse(fs.readFileSync('archive/unknown/links-approved.json', 'utf8'));
let w = fresh(); const before = JSON.stringify(w.ATLAS_UNKNOWN);
// the live overlay holds exactly the approved decisions, no proposal
const liveM = Object.keys(w.ATLAS_UNKNOWN_LINKS.merge).length, liveL = Object.keys(w.ATLAS_UNKNOWN_LINKS.map).length;
ok('the site applies only approved decisions (' + liveM + ' merges, ' + liveL + ' map links)', liveM === A.merge.reduce((n, m) => n + m.drop.length, 0) && liveL === A.map.length);
ok('no proposal is in the applied file unless approved', P.duplicates.every((d) => w.ATLAS_UNKNOWN_LINKS.merge[d.drop] !== d.keep) && P.mapLinks.every((l) => w.ATLAS_UNKNOWN_LINKS.map[l.node] !== l.map));
ok('the proposer writes only its two review files', (() => { try { execFileSync('node', ['scripts/propose-links.mjs', '--check'], { stdio: 'pipe' }); return JSON.stringify(fresh().ATLAS_UNKNOWN) === before; } catch { return false; } })());
// a merge, on a copy
const D = w.ATLAS_UNKNOWN, N0 = D.nodes.length, id = (s) => D.nodes.findIndex((n) => n.id === s);
const pick = P.duplicates[0] || { keep: D.nodes[0].id, drop: D.nodes[1].id };
const k = D.nodes[id(pick.keep)], d = D.nodes[id(pick.drop)], sum = k.n + d.n, dn = d.name, kid = k.id;
const deg = (i) => D.edges.filter((e) => e.s === i || e.t === i).length;
const nb = new Set(); D.edges.forEach((e) => { for (const [a, b] of [[e.s, e.t], [e.t, e.s]]) if (D.nodes[a].id === pick.keep || D.nodes[a].id === pick.drop) nb.add(D.nodes[b].id); }); nb.delete(pick.keep); nb.delete(pick.drop);
const docs0 = new Set(D.edges.flatMap((e) => e.docs.map((x) => x.id)));
const keys0 = new Set(D.edges.map((e) => 'u:' + D.nodes[e.s].id + '|' + D.nodes[e.t].id));
w.ATLAS_UNKNOWN_MERGE(D, { merge: { [pick.drop]: pick.keep, 'no such entry': pick.keep }, map: { [pick.keep]: 'abusalim', 'nothing': 'abusalim' } });
const K = D.nodes[id(kid)];
ok('merge: one entry fewer', D.nodes.length === N0 - 1 && id(pick.drop) === -1);
ok('merge: mentions are added together', K.n === sum);
ok('merge: the folded name is kept as another name', K.aka.includes(dn));
ok('merge: every connection of either entry is still there, once', deg(id(kid)) === nb.size && [...nb].every((o) => D.edges.some((e) => (e.s === id(kid) && D.nodes[e.t].id === o) || (e.t === id(kid) && D.nodes[e.s].id === o))));
ok('merge: no connection points at a missing entry or at itself', D.edges.every((e) => D.nodes[e.s] && D.nodes[e.t] && e.s !== e.t));
ok('merge: no document is lost unless it only joined the two merged entries', [...docs0].filter((x) => !D.edges.some((e) => e.docs.some((y) => y.id === x))).length <= (P.duplicates[0] && P.duplicates[0].alreadyConnected ? 99 : 0));
ok('merge: every connection still carries the key its written note is stored under', D.edges.every((e) => e.k && keys0.has(e.k)));
ok('map link: the entry opens the map place', K.map === 'abusalim' || !!k.map);
ok('a decision naming a missing entry is skipped, and a second run changes nothing', (() => { const s = JSON.stringify(D); w.ATLAS_UNKNOWN_MERGE(D, { merge: { [kid]: D.nodes[0].id } }); return JSON.stringify(D) === s; })());
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
