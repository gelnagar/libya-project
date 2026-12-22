// Writes public/data/model.json and public/data/model-version.json from the claim model (archive/model): the rows the Worker
// loads into its database (worker.js, "claim model"), and a small file saying which version that is and how many rows.
// Only what is already public in archive/model goes in: no source text beyond the short quoted passages already stored there.
//   node scripts/build-model-file.mjs          write them
//   node scripts/build-model-file.mjs --check  fail if they are out of date
import fs from 'node:fs'; import crypto from 'node:crypto';
const rd = (f) => JSON.parse(fs.readFileSync('archive/model/' + f + '.json', 'utf8'));
const S = rd('subjects'), R = rd('sources'), C = rd('claims'), n = (v) => (v == null ? null : v), site = Object.fromEntries(S.filter((u) => u.set === 'sites').map((u) => [u.id, u.name])), area = Object.fromEntries(S.filter((u) => u.set === 'areas').map((u) => [u.id, u.name]));
const label = (u) => u.name || (u.class === 'connection' ? (site[u.a] || area[u.a] || u.a) + ' ↔ ' + (site[u.b] || area[u.b] || u.b) : u.id);
const subjects = S.map((u) => [u.uid, u.class === 'connection' ? u.a : u.id, u.class, u.region || '', label(u), n(u.lat), n(u.lon), n(u.r), n(u.y0), n(u.y1), n(u.level || u.confidence), u.set || '']);
const sources = R.map((s) => [s.id, n(s.url), s.title || '', s.origin || '', n(s.fetched), n(s.archived)]);
const uids = new Set(S.map((u) => u.uid)), sids = new Set(R.map((s) => s.id));
// a checked statement (field "fact") goes to the public search only if its source supports it: the rows carry no outcome, so a
// contradicted or unsupported statement would read as a real claim there
const claims = C.filter((c) => c.field !== 'fact' || c.outcome === 'supported').filter((c) => uids.has(c.subject) && (!c.source || sids.has(c.source))).map((c) => [c.id, c.subject, c.field, n(c.source), c.cite || '', n(c.statement), n(c.date), n(c.level), c.passage ? String(c.passage.text || '').slice(0, 1200) : null, n(c.reliability), n(c.credibility), n(c.reviewed)]);
const body = { subjects, sources, claims }, v = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);
const counts = { subjects: subjects.length, sources: sources.length, claims: claims.length };
const full = JSON.stringify({ v, counts, ...body }) + '\n', small = JSON.stringify({ v, counts }) + '\n';
const F = 'public/data/model.json', V = 'public/data/model-version.json', same = fs.existsSync(F) && fs.readFileSync(F, 'utf8') === full && fs.existsSync(V) && fs.readFileSync(V, 'utf8') === small;
console.log(`claim model file: version ${v}, ${counts.subjects} subjects, ${counts.sources} sources, ${counts.claims} claims, ${Math.round(full.length / 1024)} KB`);
if (process.argv.includes('--check')) { if (!same) console.log('out of date: run node scripts/build-model-file.mjs'); process.exit(same ? 0 : 1); }
fs.writeFileSync(F, full); fs.writeFileSync(V, small);
