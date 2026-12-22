// Checks the claim model against the stored source texts.
//   node scripts/check-model.mjs
// For every claim that carries a passage, finds the stored copy of its source and confirms the passage is in it,
// word for word (spacing aside). Reports claims whose source has no stored copy, and claims with no passage.
// Exit code 1 if any passage is missing from its stored source: that would be a quotation the archive cannot back.
import fs from 'node:fs'; import { storedCopies } from './lib/provenance.mjs';

const claims = JSON.parse(fs.readFileSync('archive/model/claims.json', 'utf8')), sources = new Map(JSON.parse(fs.readFileSync('archive/model/sources.json', 'utf8')).map((s) => [s.id, s]));
const norm = (t) => String(t || '').normalize('NFKC').replace(/[‎‏­]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

// stored texts, by the address they were fetched from (one address can have several, e.g. a whole volume and the Libya section cut from it)
const stored = storedCopies(), textsOf = (u) => (u && stored.get(u) || []).map((x) => x.text);

// approved facts are checked more strictly: same letters, case and marks as the staged or stored source; only spacing and line breaks may differ
const SD = 'data/staging_sources', staged = fs.existsSync(`${SD}/index.json`) ? JSON.parse(fs.readFileSync(`${SD}/index.json`, 'utf8')) : {}, sp = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const res = { withPassage: 0, confirmed: 0, noStoredCopy: 0, missing: [] };
for (const c of claims) {
  if (!c.passage) continue; res.withPassage++;
  if (c.field === 'fact') { const x = staged[c.source], f = x && (x.text_file || x.file), p = f && `${SD}/${f}`;
    const own = sources.get(c.source), texts = p && fs.existsSync(p) ? [fs.readFileSync(p, 'utf8')] : textsOf(own && own.url);
    if (!texts.length) { res.noStoredCopy++; continue; }
    if (c.passage.text && texts.some((t) => sp(t).includes(sp(c.passage.text)))) res.confirmed++; else res.missing.push({ claim: c.id, subject: c.subject, url: own && own.url, passage: String(c.passage.text).slice(0, 90) });
    continue; }
  const s = sources.get(c.source), u = (s && s.url) || '', text = textsOf(u);
  if (!text.length) { res.noStoredCopy++; continue; }
  if (text.some((t) => norm(t).includes(norm(c.passage.text)))) res.confirmed++; else res.missing.push({ claim: c.id, subject: c.subject, url: u, passage: c.passage.text.slice(0, 90) });
}
const pins = claims.filter((c) => c.field === 'account' && c.subject.startsWith('site:'));
console.log(`claims ${claims.length}; with a passage ${res.withPassage}; passage confirmed in the stored source ${res.confirmed}; source has no stored copy ${res.noStoredCopy}; passage NOT in the stored source ${res.missing.length}`);
console.log(`pin claims without a recorded passage: ${pins.filter((c) => !c.passage).length} of ${pins.length} (these cite a source but the supporting words were never stored)`);
res.missing.slice(0, 10).forEach((m) => console.log('  MISSING', m.subject, m.url, '|', m.passage));
fs.writeFileSync('archive/model/check.json', JSON.stringify({ at: new Date().toISOString(), ...res, missing: res.missing }, null, 1));
if (res.missing.length) process.exit(1);
