// Prints every pin on the map as [id, region, lon, lat], read from the site's own data files in the order index.html loads them. Reads only.
// --towns: the site's towns instead, with the published source of each coordinate.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const root = new URL('../../public/', import.meta.url).pathname, w = {}; w.window = w; vm.createContext(w);
const src = [...readFileSync(root + 'index.html', 'utf8').matchAll(/<script src="(data\/[^"?]+\.js)/g)].map((m) => m[1]);
for (const f of src) { try { vm.runInContext(readFileSync(root + f, 'utf8'), w); } catch (e) { process.stderr.write(f + ': ' + e.message + '\n'); } }
const at = (s) => s.coords || s.latlng || s.ll || (s.lat != null ? [s.lat, s.lng ?? s.lon] : null);
if (process.argv.includes('--towns')) console.log(JSON.stringify((w.ATLAS_REGIONS || []).flatMap((r) => (r.towns || []).map((t) => ({ name: t.name, lat: t.lat, lon: t.lon, source: t.source })))));
else console.log(JSON.stringify((w.ATLAS_SITES || []).map((s) => { const c = at(s); return c ? [s.id, s.region || 'tripoli', +c[1], +c[0]] : null; }).filter(Boolean)));
