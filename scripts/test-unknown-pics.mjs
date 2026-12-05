// Pictures in the Intelligence view: every object shows a free picture or a drawn plate, and nothing else.
//   node scripts/test-unknown-pics.mjs
import fs from 'node:fs'; import vm from 'node:vm';
let pass = 0, fail = 0; const ok = (name, c, info) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + name + (c || !info ? '' : '  ' + info)); };
const w = {}; const ctx = vm.createContext({ window: w });
for (const f of ['public/data/unknown.js', 'public/data/unknown-pics.js', 'public/layer-icons.js', 'public/unknown-draw.js']) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx);
const N = w.ATLAS_UNKNOWN.nodes, P = w.ATLAS_UNKNOWN_PICS;
N.forEach((n) => { if (!n.img && P[n.id]) n.img = P[n.id]; });
const imgs = N.filter((n) => n.img);
const free = (i) => /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(i.thumb) && /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(i.url) && i.lic && !/fair use|non-free/i.test(i.lic) && i.artist;
ok('every picture is a free Commons file with its page, licence and credit', imgs.every((n) => free(n.img)), imgs.filter((n) => !free(n.img)).map((n) => n.name).join(', '));
ok('the overlay names only objects that exist and had no picture', Object.keys(P).every((id) => N.some((n) => n.id === id)));
const plates = N.filter((n) => !n.img).map((n) => ({ n, svg: w.ATLAS_DRAW.plate(n) }));
ok('every object without a picture gets a drawn plate', plates.every((p) => p.svg && /<path|<text/.test(p.svg)), plates.filter((p) => !p.svg).map((p) => p.n.name).join(', '));
ok('every person drawing is captioned as not a likeness', N.filter((n) => n.kind === 'person' && !n.img).every((n) => /not a likeness/.test(w.ATLAS_DRAW.caption(n))));
ok('the same object always gets the same drawing', N.slice(0, 40).every((n) => w.ATLAS_DRAW.plate(n) === w.ATLAS_DRAW.plate(n)));
const groups = N.filter((n) => /People's|Peoples'/.test(n.name)).map((n) => w.ATLAS_DRAW.caption(n));
ok("a People's Bureau or Congress is drawn as an organisation, not as people", groups.length > 0 && groups.every((c) => !/people|person/.test(c)));
ok('every picture states why it was chosen when it was approved after the build', Object.values(P).every((i) => i.why));
const off = [{ off: { icon: 'speech', layer: 'landmark' }, y0: 1980, kind: 'event' }, { off: { layer: 'battle' }, kind: 'event' }];
ok('entries off the map are drawn with their class drawing from the map', off.every((n) => /class="io"/.test(w.ATLAS_DRAW.plate(n))));
console.log(`\n${pass} passed, ${fail} failed  (${imgs.length} pictures, ${plates.length} drawings)`); process.exit(fail ? 1 : 0);
