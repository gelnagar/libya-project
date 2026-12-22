// Many citations point to a catalogue page (archive.org/details, CIA reading room) that holds no document text. For each such page in
// archive/index.json this fetches the scan text from the Internet Archive and records it as text_file, which the checks then use.
//   node scripts/stage-scan-text.mjs
import fs from 'node:fs'; import { get, checksum } from './lib/fetcher.mjs';
const DIR = 'data/staging_sources', IDX = `${DIR}/index.json`, idx = JSON.parse(fs.readFileSync(IDX, 'utf8')); let ok = 0; const no = [];
for (const [s, v] of Object.entries(idx)) {
  const ia = /archive\.org\/details\/([^/?#]+)/.exec(v.url || ''), cia = /cia\.gov\/(?:library\/)?readingroom\/document\/([^/?#]+)/i.exec(v.url || '');
  if (v.text_file || (!ia && !cia)) continue;
  const id = ia ? decodeURIComponent(ia[1]) : `cia-readingroom-document-${cia[1].toLowerCase()}`;
  const m = await get(`https://archive.org/metadata/${id}`, { as: 'json' }), f = (m?.files || []).find((x) => x.name.endsWith('_djvu.txt')) || (m?.files || []).find((x) => /\.txt$/.test(x.name) && !/_meta|_files/.test(x.name));
  const url = f && `https://archive.org/download/${id}/${f.name.split('/').map(encodeURIComponent).join('/')}`, t = url && await get(url);
  if (!t || t.length < 200) { v.catalogue_page_only = true; no.push(v.url); continue; }
  const file = `cited-cache/${s}.ocr.txt`; fs.writeFileSync(`${DIR}/${file}`, t); Object.assign(v, { text_file: file, text_url: url, text_sha256: checksum(t), text_chars: t.length }); delete v.catalogue_page_only; ok++; }
fs.writeFileSync(IDX, JSON.stringify(idx, null, 1)); console.log(`scan text fetched ${ok}, still only a catalogue page ${no.length}`); no.forEach((u) => console.log('  ', u));
