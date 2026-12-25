// Writes public/data/overlays.js: the historical maps and satellite images the map can lay over Tripoli.
// Sources: archive/maps/overlays.json (scanned maps, tiled by build-overlays.sh), public/maps/*/meta.json (Landsat) and
// archive/imagery/layers/<region>/*.json (film layers made by scripts/imagery; only those that passed their checks).
// `have` lists the tiles that exist and show something, so the map never asks for one that does not and can say where there is no picture.
import { readFile, writeFile, readdir, access, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const ROOT = new URL('..', import.meta.url).pathname;
const exists = async (p) => { try { await access(ROOT + p); return true; } catch { return false; } };
const out = [];
for (const m of JSON.parse(await readFile(ROOT + 'archive/maps/overlays.json', 'utf8'))) {
  if (!(await exists(`public/maps/${m.id}/done`))) continue;
  let ext = null; try { ext = JSON.parse(await readFile(ROOT + `public/maps/${m.id}/extent.json`, 'utf8')); } catch {}
  const ring = ext && ext.coordinates ? ext.coordinates[0] : null;
  const lons = ring ? ring.map((p) => p[0]) : [m.bbox[0], m.bbox[2]], lats = ring ? ring.map((p) => p[1]) : [m.bbox[1], m.bbox[3]];
  const zmax = +String(m.zooms).split('-')[1], ts = m.tilesize || 256;
  const files = await readdir(ROOT + `public/maps/${m.id}/${zmax}`).catch(() => []);
  const sample = files.length ? (await readdir(ROOT + `public/maps/${m.id}/${zmax}/${files[0]}`))[0] : 'x.webp';
  out.push({ id: m.id, kind: m.kind || 'map', title: m.title, year: m.year, note: m.note || '', source: m.source, page: m.page, license: m.license,
    tiles: `maps/${m.id}/{z}/{x}/{y}.` + sample.split('.').pop(),
    ...(ts === 512 ? { tileSize: 512, zoomOffset: -1 } : {}),
    ...((ts === 512 ? files.length > 0 : (zmax < 17 && (await exists(`public/maps/${m.id}/17`)))) ? { tilesHi: `maps/${m.id}/{z}/{x}/{y}.` + sample.split('.').pop() } : {}), bounds: [[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]], maxZoom: zmax,
    attribution: `${m.title.split('(')[0].trim()} — ${m.source}` });
}
for (const d of (await readdir(ROOT + 'public/maps').catch(() => [])).sort()) {
  if (!d.startsWith('landsat-') || !(await exists(`public/maps/${d}/meta.json`))) continue;
  const m = JSON.parse(await readFile(ROOT + `public/maps/${d}/meta.json`, 'utf8'));
  out.push({ id: m.id, kind: 'satellite', title: `Satellite, ${m.date.slice(0, 4)}`, year: +m.date.slice(0, 4), note: `${m.note}. Taken ${m.date}. About 30 m detail${m.id.includes('1970') ? ' (60 m)' : ''}: it shows how far the city had spread, not individual buildings.`, source: m.source, license: m.license,
    tiles: `maps/${m.id}/{z}/{x}/{y}.${m.ext || 'png'}`, bounds: [[m.bbox[1], m.bbox[0]], [m.bbox[3], m.bbox[2]]], maxZoom: m.maxZoom, attribution: `Landsat ${m.date.slice(0, 4)} (USGS)` });
}
const CAMERAS = { 'KH-7 GAMBIT': 'KH-7 GAMBIT surveillance camera, declassified 2002', 'KH-9 HEXAGON': 'KH-9 HEXAGON panoramic camera, declassified 2011', CORONA: 'CORONA panoramic camera, declassified 1995' };
const up = (v, to) => Math.ceil(v / to - 1e-9) * to;   // measured errors are rounded up for readers, never down
const MONTHS = 'January February March April May June July August September October November December'.split(' '), longDate = (d) => `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
for (const r of (await readdir(ROOT + 'archive/imagery/layers').catch(() => [])).sort()) {
  const { name: place, layers: planned } = JSON.parse(await readFile(ROOT + `archive/imagery/regions/${r}.json`, 'utf8'));
  for (const f of (await readdir(ROOT + `archive/imagery/layers/${r}`)).sort()) {
    const m = JSON.parse(await readFile(ROOT + `archive/imagery/layers/${r}/${f}`, 'utf8'));
    if (!m.checks || !m.checks.passed || !(await exists(`public/maps/${m.id}/index.json`))) continue;
    const b = m.bbox, cam = CAMERAS[m.camera], err = m.checks.error_for_readers, remark = planned.find((l) => l.id === m.id)?.remark; if (!cam) throw new Error(`${m.id}: no description for the camera "${m.camera}"; add it to CAMERAS`);
    out.push({ id: m.id, kind: 'satellite', region: place, date: m.date, title: m.title, year: +m.date.slice(0, 4),
      note: `${cam}. Taken ${longDate(m.date)}. Black and white film scan, about ${Math.min(...m.film_pixel_m).toFixed(1)} m a pixel. Lines up with today’s picture to about ${up(err.median_m, .5)} m, 95% of checked places within ${up(err.p95_m, 1)} m.${remark ? ' ' + remark : ''}`,
      source: `USGS EarthExplorer, declassified satellite imagery, frame${m.scenes.length > 1 ? 's' : ''} ${m.scenes.join(' and ')}`, page: 'https://www.usgs.gov/centers/eros/science/usgs-eros-archive-declassified-data', license: m.licence,
      tiles: `maps/${m.id}/{z}/{x}/{y}.webp?v=${m.picture.sha256.slice(0, 8)}`, tileSize: 512, zoomOffset: -1, bounds: [[b[1], b[0]], [b[3], b[2]]], maxZoom: m.levels[1] + 1,
      attribution: `${place}, ${longDate(m.date)} — USGS EarthExplorer, declassified satellite imagery, frame${m.scenes.length > 1 ? 's' : ''} ${m.scenes.join(', ')}` });
  }
}
/* which tiles exist: {level: {column: [[first row, last row], ...]}}, and the coarsest map zoom that has tiles. About a third of the older
   layers' tiles are fully transparent (three different files, over and over): they show nothing, so they do not count as a picture. */
const BLANK = new Set(['43045e24a5b88de3a5e087080132604b4cf10ef7', 'ba58ed00c3cf92c5b9371c0d0e0cfc6a8f9e1d39', '0099f5e76bdbc0e0b8e83e59f90c6987bf9a85e9']), sha1 = (b) => createHash('sha1').update(b).digest('hex');
for (const o of out) {
  const have = {}, all = createHash('sha1'); let low = 99;
  for (const z of (await readdir(ROOT + `public/maps/${o.id}`)).filter((d) => /^\d+$/.test(d)).sort((a, b) => a - b)) {
    low = Math.min(low, +z); have[z] = {};
    for (const x of (await readdir(ROOT + `public/maps/${o.id}/${z}`)).sort((a, b) => a - b)) {
      const rows = [], runs = [];
      for (const f of (await readdir(ROOT + `public/maps/${o.id}/${z}/${x}`)).filter((f) => parseInt(f, 10) >= 0).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
        const p = ROOT + `public/maps/${o.id}/${z}/${x}/${f}`, size = (await stat(p)).size; all.update(`${z}/${x}/${f}:${size};`);
        if (!((size === 214 || size === 582) && BLANK.has(sha1(await readFile(p))))) rows.push(parseInt(f, 10));
      }
      for (const y of rows) { const l = runs[runs.length - 1]; if (l && l[1] === y - 1) l[1] = y; else runs.push([y, y]); }
      if (runs.length) have[z][x] = runs;
    }
  }
  o.minNative = low - (o.zoomOffset || 0); o.have = have;
  const v = '?v=' + all.digest('hex').slice(0, 8);   // a rebuilt older layer gets a new address, so browsers do not mix it with tiles they kept; film layers have theirs from the picture
  if (!o.tiles.includes('?')) { o.tiles += v; if (o.tilesHi) o.tilesHi += v; }
}
out.sort((a, b) => a.year - b.year);
await writeFile(ROOT + 'public/data/overlays.js', '/* Generated by scripts/build-overlays-index.mjs. Historical maps and satellite images. */\nwindow.ATLAS_OVERLAYS = ' + JSON.stringify(out.map(({ have, ...o }) => o), null, 1) + ';\n/* tiles that exist, by layer, level and column: runs of rows */\nwindow.ATLAS_OVERLAY_TILES = ' + JSON.stringify(Object.fromEntries(out.map((o) => [o.id, o.have]))) + ';\n');
console.log(out.map((o) => o.id + ' ' + o.year).join(', ') || 'none yet');
