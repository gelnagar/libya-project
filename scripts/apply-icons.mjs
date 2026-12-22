// Gives every regional entry a class of its own and writes public/data/regions/zz-icons.js, which sets `icon` on each entry at
// load (owner, 4 Dec 2026: "they can't all be monuments"). The class decides only the drawing inside the marker; the layer,
// its colour and its shape are unchanged. Classes come from the rules below, read against the entry's name, then from OVERRIDE
// for the names the rules get wrong. Drawings: public/layer-icons.js. Run: node scripts/apply-icons.mjs [--list]
import fs from 'node:fs'; import vm from 'node:vm';
const W = {}; W.window = W; vm.createContext(W);
for (const f of fs.readdirSync('public/data/regions').filter((x) => x.endsWith('.js') && !/^zz-/.test(x)).sort()) vm.runInContext(fs.readFileSync('public/data/regions/' + f, 'utf8'), W);
const S = (W.ATLAS_SITES || []).filter((s) => s.region && s.region !== 'tripoli');

export const CLASSES = {
  speech: 'Speech or address', protest: 'Demonstration, rally or parade', diplomacy: 'Visit, meeting or talks', assembly: 'Congress, session, press conference or interview',
  decree: 'Ruling, order, arrest or contract', airfield: 'Airfield or air base', aircraft: 'Aircraft seen or deployed', port: 'Port, naval base or ship',
  radar: 'Radar site', industry: 'Plant, refinery, mill or works', education: 'University, school or institute', street: 'Street', locality: 'Town, oasis or stretch of coast', hospital: 'Hospital or clinic',
  military: 'Barracks, troops or military site', landmark: 'Monument or ruin', museum: 'Museum', battle: 'Attack, coup attempt or clash', massacre: 'Killing or repression', detention: 'Prison, detention or arrest', airstrike: 'Air strike'
};
const RULES = [
  ['aircraft', /Foxbat|Flogger|SF\.260|C-130|Mirage|warplane/i],
  ['radar', /radar/i],
  ['decree', /sentenced|\bcourt\b|arrested|closed the|expulsion|seized|signed a \$|contract to build/i],
  ['speech', /speech|address(ed|es)?\b|lecture|proclaim|proposes|announces at|comments on|vowing/i],
  ['assembly', /congress|session|conference/i],
  ['protest', /demonstrat|rally|march\b|protest|celebrat|parade|welcomed|equestrian|riot/i],
  ['diplomacy', /visit|arriv|receive[ds]|\bmet\b|\bmeet|talks|summit|delegation|treaty|quadripartite|meeting|statement issued/i],
  ['airfield', /airfield|airport|\bbase, Tobruk/i],
  ['port', /\bport\b|naval base|patrol boat|merchant ship/i],
  ['industry', /refinery|plant\b|petrochemical|oil port|power station/i],
  ['education', /universit|schools|institute/i],
  ['military', /barracks|military|SAM\b|APCs|Armed Forces|soldiers/i],
  ['museum', /museum/i],
  ['landmark', /fortress|Euhesperides/i],
  ['street', /avenue|street/i]
];
// names the rules read wrongly, each checked by hand against the entry
const OVERRIDE = {
  'c-9eed01386367': 'diplomacy',   // a former minister approached an embassy officer
  'c-e59cdb259b7d': 'protest',     // the university struggle of 1976
  'c-6fd606d1b778': 'speech',      // the equestrian show is where the cavalry division was announced
  'c-7d8c78ea3e23': 'assembly',    // a session of the revolutionary committees
  'c-fc2eec316e2e': 'port', 'c-b943d82cfa58': 'port',
  'c-4c6c95e07393': 'aircraft',
  'c-85083136ec68': 'military', 'c-e4c690a4027c': 'military', 'c-3ebac1bb4ddc': 'military',
  'fz-sebha-airfield-1983': 'airfield', 'st-brega': 'industry',
  'c-51e21ab48481': 'diplomacy', 'c-0d264be6cafb': 'diplomacy',
  'c-69054984a1c9': 'protest',     // welcomed home by crowds
  'c-2338a30e9cb9': 'protest', 'c-8194f48b580f': 'protest', 'c-b5aed7aebf81': 'protest',
  'c-093bc12f7ee3': 'battle', 'c-5b88ed61d44e': 'battle', 'bn-1969-coup': 'battle', 'c-08c31afe9210': 'battle',
  'c-cea80e3aa2d3': 'speech', 'c-4d1500bf2de5': 'speech',
  'c-81e4aad1d4ac': 'assembly', 'c-43e88a7cb387': 'assembly',   // interviews given to the press
  'c-e864d100b6bf': 'military', 'c-3d3058de2a45': 'military', 'c-9a3afa081f72': 'military', 'c-b9c458982651': 'military', 'c-3e9b13de7557': 'military',
  'c-972a6aeaa783': 'military', 'c-661fbef4d87e': 'military', 'c-32b07fb2cd50': 'military',
  'c-ca1f2c0781ae': 'aircraft', 'c-e6c71682104e': 'aircraft', 'c-b70d869b84b5': 'aircraft', 'c-3791a18a12e6': 'aircraft', 'c-a2aea422ce39': 'aircraft', 'c-d1b8ddbcc7f3': 'aircraft',
  'c-de63b2b34620': 'airstrike',
  'c-195be392fae6': 'industry', 'c-69bc7017e903': 'industry', 'c-2e05e9199930': 'industry', 'c-e91060594383': 'industry', 'fz-otrag-1981': 'industry',
  'c-be403bb39168': 'decree',
  'c-3a7820216de9': 'locality', 'c-744cf5dae5a8': 'locality', 'c-b650129bd457': 'locality', 'c-3a4f395a6309': 'locality', 'c-c3fb0df7cf66': 'locality',
  'c-c129e91c4563': 'diplomacy', 'c-6fd055e72693': 'diplomacy', 'c-2c0643671db7': 'diplomacy', 'c-a213475a7729': 'diplomacy', 'c-258c87f8bef8': 'diplomacy'
};
const KEEP = { battle: 1, massacre: 1, airstrike: 1 };   // these layers already say what happened
const out = {}, none = [];
for (const s of S) {
  let c = OVERRIDE[s.id] || (CLASSES[s.icon] && s.icon) || (KEEP[s.layer] ? s.layer : (RULES.find(([, re]) => re.test(s.name)) || [])[0]);
  if (!c) { none.push(s); c = s.layer; }
  out[s.id] = c;
}
if (process.argv.includes('--list')) for (const s of S) console.log(out[s.id].padEnd(10), s.id.padEnd(24), s.name.slice(0, 100));
fs.writeFileSync('public/data/regions/zz-icons.js', `/* Generated by scripts/apply-icons.mjs. Do not edit: change the rules or the overrides there and run it again.
   The class of each regional entry, which decides the drawing inside its marker. */
(function () {
  var C = ${JSON.stringify(out)};
  window.ATLAS_ICON_CLASSES = ${JSON.stringify(CLASSES)};
  (window.ATLAS_SITES || []).forEach(function (s) { if (C[s.id]) s.icon = C[s.id]; });
})();
`);
const n = {}; Object.values(out).forEach((c) => { n[c] = (n[c] || 0) + 1; });
console.log(`wrote public/data/regions/zz-icons.js: ${S.length} entries`, n);
if (none.length) console.log('no class found, layer drawing kept:\n' + none.map((s) => '  ' + s.id + '  ' + s.layer + '  ' + s.name.slice(0, 90)).join('\n'));
