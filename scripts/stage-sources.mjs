// Fetches the text of cited sources into archive/cited-cache on the libya-cables branch (reached through the data/staging_sources link),
//   node scripts/stage-sources.mjs ids.json        ids.json: a list of source ids from archive/model/sources.json
// Obeys robots.txt and per-site delays (lib/fetcher.mjs); sites run side by side, pages of one site one at a time.
// archive/index.json there records, per source: file, sha256, the earlier checksum, and checksum_changed: true when the
// text differs from the one recorded before (a flag, not a failure). Sources already staged are skipped. Stops at 500 MB.
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
import { get, strip, checksum } from './lib/fetcher.mjs';
const DIR = 'data/staging_sources', IDX = `${DIR}/index.json`, CAP = 500e6;
const want = new Set(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
const sources = JSON.parse(fs.readFileSync('archive/model/sources.json', 'utf8')).filter((s) => want.has(s.id) && s.url);
const idx = fs.existsSync(IDX) ? JSON.parse(fs.readFileSync(IDX, 'utf8')) : {}; let bytes = Object.values(idx).reduce((n, x) => n + (x.bytes || 0), 0);
fs.mkdirSync(`${DIR}/cited-cache`, { recursive: true });
const save = () => { fs.writeFileSync(IDX + '.part', JSON.stringify(idx, null, 1)); fs.renameSync(IDX + '.part', IDX); };
const byHost = {}; for (const s of sources) if (idx[s.id]?.status !== 'ok') (byHost[new URL(s.url).host] ||= []).push(s);
await Promise.all(Object.values(byHost).map(async (list) => { for (const s of list) {
  if (bytes > CAP) { console.log('STOP: 500 MB reached'); return; }
  const buf = await get(s.url, { as: 'buf', gap: 2000 }), at = new Date().toISOString().slice(0, 10);
  if (!buf?.length) { idx[s.id] = { url: s.url, fetched: at, status: 'not retrievable' }; save(); continue; }
  bytes += buf.length; let text = '';
  if (buf.subarray(0, 4).toString() === '%PDF') { const t = `${DIR}/cited-cache/${s.id}.pdf`; fs.writeFileSync(t, buf); try { text = execFileSync('pdftotext', ['-layout', t, '-'], { encoding: 'utf8', maxBuffer: 1 << 28 }); } catch {} fs.rmSync(t, { force: true }); }
  else text = strip(buf.toString('utf8'));
  text = text.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim(); // the same tidy-up collect-cited.mjs checksums
  if (text.length < 200) { idx[s.id] = { url: s.url, fetched: at, bytes: buf.length, status: 'no readable text' }; save(); continue; }
  const file = `cited-cache/${s.id}.txt`, sha = checksum(text); fs.writeFileSync(`${DIR}/${file}`, text);
  idx[s.id] = { url: s.url, fetched: at, file, bytes: buf.length, chars: text.length, sha256: sha, earlier_sha256: s.sha256 || null, ...(s.sha256 && s.sha256 !== sha ? { checksum_changed: true } : {}), status: 'ok' }; save();
} }));
const t = Object.values(idx); console.log(`staged ${t.filter((x) => x.status === 'ok').length}, checksum changed ${t.filter((x) => x.checksum_changed).length}, failed ${t.filter((x) => x.status !== 'ok').length}, downloaded ${(bytes / 1e6).toFixed(1)} MB`);
