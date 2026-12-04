// Plain pages for search engines: one per entry, a list of all of them, and the sitemap.
//   node scripts/build-pages.mjs          writes public/place/<id>.html, public/place/index.html, public/sitemap.xml
//   node scripts/build-pages.mjs --check  writes nothing; fails if any of those differ from what the data gives (preflight)
// The map itself lives in one address and draws its places with JavaScript, and a link to a place sits after the "#",
// which search engines ignore; so without these pages Google can see only the front page. Each page carries the entry's
// own words, date, evidence level and sources exactly as the map shows them, and a link that opens it on the map.
// Nothing is added that the map does not already publish. Robots rules: worker.js (robots.txt) and public/_headers.
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path';

const SITE = 'https://tripoli.gordonelnagar.dev', NAME = 'Tripoli: Open Source';
const TAG = 'A sourced map of Libya under Gaddafi, 1969–2011. Every pin says what happened, when, and exactly which document says so.';
const OUT = 'public/place', check = process.argv.includes('--check');

const w = {}; const ctx = vm.createContext({ window: w });
const run = (f) => vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
run('public/data/sites.js'); run('public/data/regions.js');
fs.readdirSync('public/data/regions').filter((f) => f.endsWith('.js')).sort().forEach((f) => run('public/data/regions/' + f));
const LAYERS = w.ATLAS_LAYERS, LEVELS = w.ATLAS_LEVELS, CLASSES = w.ATLAS_ICON_CLASSES || {};
const REGION = Object.fromEntries((w.ATLAS_REGIONS || []).map((r) => [r.id, r]));
const onMap = w.ATLAS_SITES.map((s) => ({ s, off: false })), offMap = (w.ATLAS_OFFMAP || []).map((s) => ({ s, off: true }));
const all = onMap.concat(offMap).filter(({ s }) => /^[a-z0-9-]+$/.test(s.id));

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const cut = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; const c = t.slice(0, n - 1); return c.slice(0, Math.max(c.lastIndexOf(' '), n * 0.6)).replace(/[\s,;:.–-]+$/, '') + '…'; };
const regionOf = (s) => REGION[s.region || 'tripoli'] || { id: 'tripoli', name: 'Tripoli' };
const kindOf = (s) => (CLASSES[s.icon] && (CLASSES[s.icon].label || CLASSES[s.icon])) || (LAYERS[s.layer] && LAYERS[s.layer].label) || s.layer;
const townOf = (s) => (s.posSrc && /^Wikipedia: /.test(s.posSrc.t) ? s.posSrc.t.replace(/^Wikipedia: /, '') : regionOf(s).name);
function paras(t) {   // the map's own text, in paragraphs of a few sentences, never reworded
  const out = [];
  for (const p of String(t).split(/\n{2,}/)) {
    const ss = p.split(/(?<=[.!?]["”’)]?)\s+(?=[A-Z"“(‘'0-9])/); let cur = '';
    for (const s of ss) { cur += (cur ? ' ' : '') + s; if (cur.length > 420) { out.push(cur.trim()); cur = ''; } }
    if (cur.trim()) out.push(cur.trim());
  }
  const flat = (x) => String(x).replace(/\s+/g, ' ').trim();
  if (flat(out.join(' ')) !== flat(t)) throw new Error('paragraphs would change the text');
  return out;
}
const head = (title, desc, url, extra = '') => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<script src="../moved.js"></script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:site_name" content="${NAME}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/img/share.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="../favicon.svg" type="image/svg+xml">
<link rel="icon" href="../favicon.ico" sizes="any">
<link rel="stylesheet" href="../fonts/fonts.css">
<link rel="stylesheet" href="place.css">
${extra}</head>
<body>
<header class="top"><a class="brand" href="../">${NAME}</a><a href="./">All places</a></header>
<main>
`;
const foot = `</main>
<footer><p>${esc(TAG)}</p><p><a href="../">Open the map</a> · <a href="./">All places</a> · <a href="../corrections.html">Ask for a correction or removal</a></p></footer>
</body>
</html>
`;

function page({ s, off }) {
  const r = regionOf(s), url = `${SITE}/place/${s.id}`, name = String(s.name).replace(/…$/, '');
  const title = cut(name, 64) + (r.id === 'tripoli' || name.includes(r.name) ? '' : ', ' + r.name) + ' · ' + NAME;
  const desc = cut([s.period, s.relevance || s.text].filter(Boolean).join('. '), 158);
  const facts = [
    ['Kind', kindOf(s)], ['Date', s.period], ['Evidence', LEVELS[s.level] || s.level], ['Region', r.name],
    ['Position', off ? `Not on the map: the documents name the town (${townOf(s)}), not the site` : s.pos === 'town' ? `Town centre of ${townOf(s)}` : s.r ? `Within about ${s.r} km` : '']
  ].filter((x) => x[1]);
  const geo = !off && s.pos !== 'town' && s.lat != null ? { geo: { '@type': 'GeoCoordinates', latitude: s.lat, longitude: s.lon } } : {};
  const ld = { '@context': 'https://schema.org', '@type': 'Place', name, description: desc, url, ...geo, isPartOf: { '@type': 'WebSite', name: NAME, url: SITE + '/' },
    subjectOf: (s.sources || []).filter((x) => x.u).slice(0, 12).map((x) => ({ '@type': 'CreativeWork', name: x.t, url: x.u })) };
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: NAME, item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: 'All places', item: SITE + '/place/' }, { '@type': 'ListItem', position: 3, name: cut(name, 80), item: url }] };
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
  const open = off ? `<a class="btn" href="../#r=${r.id}">${esc(r.name)} on the map</a>` : `<a class="btn" href="../#p=${s.id}">Open on the map</a>`;
  return head(title, desc, url, `<script type="application/ld+json">${json(ld)}</script>\n<script type="application/ld+json">${json(crumbs)}</script>\n`)
    + `<article>
<p class="kicker">${esc(kindOf(s))}${s.period ? ' · ' + esc(s.period) : ''}</p>
<h1>${esc(name)}</h1>
${s.ar ? `<p class="ar" lang="ar" dir="rtl">${esc(s.ar)}</p>\n` : ''}<dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
${paras(s.text).map((p) => `<p>${esc(p)}</p>`).join('\n')}
${(s.sources || []).length ? `<h2>Sources</h2>\n<ol class="sources">${s.sources.map((x) => `<li>${x.u ? `<a href="${esc(x.u)}" rel="noopener">${esc(x.t || x.u)}</a>` : esc(x.t)}</li>`).join('')}</ol>\n` : ''}<p class="go">${open}</p>
</article>
` + foot;
}

function listPage() {
  const byRegion = {};
  for (const e of all) (byRegion[regionOf(e.s).id] = byRegion[regionOf(e.s).id] || []).push(e);
  const order = (w.ATLAS_REGIONS || []).map((r) => r.id).filter((id) => byRegion[id]);
  const yr = (s) => s.y0 || 9999;
  const desc = `Every place and event on ${NAME}, by region: ${all.length} entries with their dates and sources.`;
  return head('All places · ' + NAME, desc, SITE + '/place/')
    + `<h1>All places</h1>
<p class="lede">${esc(TAG)} ${all.length} entries, by region and date.</p>
${order.map((id) => `<section>
<h2>${esc(REGION[id].name)} <span>${byRegion[id].length}</span></h2>
<ul class="list">${byRegion[id].sort((a, b) => yr(a.s) - yr(b.s) || String(a.s.name).localeCompare(b.s.name)).map(({ s }) => `<li><a href="${s.id}">${esc(cut(String(s.name).replace(/…$/, ''), 110))}</a><span>${esc([s.y0, kindOf(s)].filter(Boolean).join(' · '))}</span></li>`).join('')}</ul>
</section>`).join('\n')}
` + foot;
}

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[SITE + '/', SITE + '/place/'].concat(all.map(({ s }) => `${SITE}/place/${s.id}`)).map((u) => `  <url><loc>${u}</loc></url>`).join('\n')}
</urlset>
`;

const want = new Map(all.map((e) => [path.join(OUT, e.s.id + '.html'), page(e)]));
want.set(path.join(OUT, 'index.html'), listPage());
want.set('public/sitemap.xml', sitemap);
const have = fs.existsSync(OUT) ? fs.readdirSync(OUT).filter((f) => f.endsWith('.html')).map((f) => path.join(OUT, f)) : [];
const stale = have.filter((f) => !want.has(f)), differ = [...want].filter(([f, t]) => !fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== t).map(([f]) => f);
if (check) {
  console.log(`pages: ${want.size - 1} expected, ${differ.length} differ, ${stale.length} stale`);
  if (differ.length || stale.length) { console.log([...differ, ...stale].slice(0, 10).join('\n')); console.log('run: node scripts/build-pages.mjs'); process.exit(1); }
} else {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of differ) fs.writeFileSync(f, want.get(f));
  for (const f of stale) fs.unlinkSync(f);
  console.log(`pages: ${all.length} entries (${onMap.length} on the map, ${offMap.length} off it), ${differ.length} written, ${stale.length} removed`);
}
