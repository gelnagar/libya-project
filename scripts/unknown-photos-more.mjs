// Second search for pictures in the Intelligence view (The Unknown), for nodes that still have none.
//   node scripts/unknown-photos-more.mjs   writes archive/unknown/photos-candidates.json (nothing public)
// Same rules as unknown-photos.mjs: a Wikipedia article that names Libya or Gaddafi for people, organisations and events,
// and only freely licensed files hosted on Wikimedia Commons. It adds what that script did not look at: the article's
// Wikidata item (image, logo, flag, coat of arms, locator map), and for nodes it already matched, the item's picture when
// the article has no lead image. Candidates are only proposals: each is looked at by a person and copied into
// archive/unknown/photos-approved.json, which scripts/apply-unknown-pics.mjs turns into public/data/unknown-pics.js.
import fs from 'node:fs'; import vm from 'node:vm';
const w = {}; vm.runInNewContext(fs.readFileSync('public/data/unknown.js', 'utf8'), { window: w });
const HINT = fs.existsSync('archive/unknown/photos-titles.json') ? JSON.parse(fs.readFileSync('archive/unknown/photos-titles.json', 'utf8')) : {};
const ONLY = process.argv.includes('--hinted');
const NODES = w.ATLAS_UNKNOWN.nodes, OLD = JSON.parse(fs.readFileSync('archive/unknown/photos.json', 'utf8'));
const UA = { 'User-Agent': 'TripoliOpenSource/1.0 (https://github.com/gelnagar/libya-project; family history map)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let i = 0; i < 4; i++) {
    try { const r = await fetch(url, { headers: UA }); if (r.status === 429) { await sleep(3000 * (i + 1)); continue; } return await r.json(); } catch { await sleep(1500); }
  }
  return null;
}
const WP = 'https://en.wikipedia.org/w/api.php?format=json&formatversion=2&';
const LIBYA = /Libya|Qadh?d?h?afi|Gaddafi|Gadhafi|Qaddafi|Lockerbie|Tripoli|Benghazi/i;
const strip = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
async function page(title) {
  const j = await get(WP + 'action=query&redirects=1&prop=pageimages|extracts|pageprops|info&inprop=url&piprop=name&exintro=1&explaintext=1&titles=' + encodeURIComponent(title));
  const p = j && j.query && j.query.pages && j.query.pages[0];
  if (!p || p.missing || p.invalid || (p.pageprops && 'disambiguation' in p.pageprops)) return null;
  return p;
}
async function search(q) { const j = await get(WP + 'action=query&list=search&srlimit=4&srsearch=' + encodeURIComponent(q)); return ((j && j.query && j.query.search) || []).map((x) => x.title); }
async function claims(qid) {
  const j = await get('https://www.wikidata.org/w/api.php?format=json&action=wbgetclaims&entity=' + qid);
  const c = (j && j.claims) || {}, one = (p) => ((c[p] || [])[0] || {}).mainsnak?.datavalue?.value;
  return { P18: one('P18'), P154: one('P154'), P41: one('P41'), P94: one('P94'), P242: one('P242') };
}
async function commons(file) {
  const j = await get('https://commons.wikimedia.org/w/api.php?format=json&formatversion=2&action=query&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=360&titles=' + encodeURIComponent('File:' + file));
  const p = j && j.query && j.query.pages && j.query.pages[0];
  if (!p || p.missing || !p.imageinfo) return null;
  const ii = p.imageinfo[0], m = ii.extmetadata || {};
  const lic = strip(m.LicenseShortName && m.LicenseShortName.value);
  if (!lic || /fair use|non-free/i.test(lic)) return null;
  return { thumb: ii.thumburl, file, url: ii.descriptionurl, lic, artist: strip(m.Artist && m.Artist.value).slice(0, 120) || 'Unknown author', desc: strip(m.ImageDescription && m.ImageDescription.value).slice(0, 300) };
}
const ORDER = { person: ['P18'], org: ['P154', 'P18', 'P41', 'P94'], state: ['P41', 'P18'], place: ['P18', 'P242'], event: ['P18'], unknown: ['P18'] };
const out = {};
for (const n of NODES) {
  if (n.img || n.kind === 'mapped') continue;
  if (ONLY && !HINT[n.name]) continue;
  const strict = !['state', 'place'].includes(n.kind);
  let p = null;
  const known = OLD[n.id] && OLD[n.id].title;
  const names = [HINT[n.name], known, n.name, ...(n.aka || [])].filter((x, i, a) => x && a.indexOf(x) === i).slice(0, 4);
  for (const t of names) { p = await page(t); await sleep(120); if (p && (!strict || t === HINT[n.name] || LIBYA.test(p.extract || ''))) break; p = null; }
  if (!p && n.kind !== 'unknown') {
    const key = n.name.replace(/\(.*?\)/g, '').trim().split(/\s+/).pop().toLowerCase();
    for (const t of await search(n.name + ' Libya')) {
      if (key.length > 2 && !t.toLowerCase().includes(key)) continue;
      p = await page(t); await sleep(120);
      if (p && (!strict || LIBYA.test(p.extract || ''))) break; p = null;
    }
  }
  if (!p) continue;
  const rec = { kind: n.kind, name: n.name, role: n.role, page: p.fullurl, title: p.title, extract: String(p.extract || '').slice(0, 240), options: [] };
  const files = [];
  if (p.pageimage) files.push(['lead', p.pageimage]);
  const qid = p.pageprops && p.pageprops.wikibase_item;
  if (qid) { rec.qid = qid; const c = await claims(qid); await sleep(120); for (const k of ORDER[n.kind] || ['P18']) if (c[k]) files.push([k, c[k]]); }
  for (const [via, f] of files.filter((x, i, a) => a.findIndex((y) => y[1] === x[1]) === i)) { const c = await commons(f); await sleep(120); if (c) rec.options.push({ via, ...c }); }
  out[n.id] = rec;
  console.log(n.kind.padEnd(7), n.name.slice(0, 40).padEnd(40), '->', p.title.slice(0, 40).padEnd(40), rec.options.map((o) => o.via).join(',') || '-');
}
const FILE = 'archive/unknown/photos-candidates.json', prev = ONLY && fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
fs.writeFileSync(FILE, JSON.stringify(Object.assign(prev, out), null, 1));
console.log(Object.keys(out).length, 'articles,', Object.values(out).filter((r) => r.options.length).length, 'with a free picture');
