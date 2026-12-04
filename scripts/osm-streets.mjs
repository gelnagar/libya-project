// The line of each street named in archive/model/positions-streets.json, from OpenStreetMap.
//   node scripts/osm-streets.mjs      writes archive/model/osm-places/streets.json
// A street is many short ways with one name; all pieces within 12 km of the town centre are fetched and their points put in
// order along the street. Positions are OpenStreetMap's (© OpenStreetMap contributors, ODbL).
import fs from 'node:fs';
const MIRRORS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter'];
const cfg = JSON.parse(fs.readFileSync('archive/model/positions-streets.json', 'utf8')), out = {};
async function overpass(q) { let err;
  for (let round = 0; round < 3; round++) for (const m of MIRRORS) { try {
    const r = await fetch(m, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'atlas-research/1.0' }, signal: AbortSignal.timeout(90000) });
    if (!r.ok) throw new Error(m + ' ' + r.status); return (await r.json()).elements; } catch (e) { err = e; await new Promise((s) => setTimeout(s, 3000)); } }
  throw err; }
const km = (a, b) => 6371 * Math.hypot((b[1] - a[1]) * Math.PI / 180 * Math.cos(a[0] * Math.PI / 180), (b[0] - a[0]) * Math.PI / 180);
for (const [key, s] of Object.entries(cfg.streets)) {
  const ways = await overpass(`[out:json][timeout:60];way(around:12000,${s.lat},${s.lon})[highway]["name"="${s.name}"];out geom;`);
  if (!ways.some((w) => 'w' + w.id === s.osm)) throw new Error(key + ': the listed way ' + s.osm + ' is not among the pieces found');
  // keep the pieces joined (directly or through other pieces) to the listed one: another street of the same name elsewhere is left out
  const ends = (w) => [w.geometry[0], w.geometry[w.geometry.length - 1]].map((p) => p.lat + ',' + p.lon), touch = (a, b) => a.geometry.some((p) => b.geometry.some((q) => km([p.lat, p.lon], [q.lat, q.lon]) < 0.06));
  const keep = new Set([ways.find((w) => 'w' + w.id === s.osm)]); let grew = true;
  while (grew) { grew = false; for (const w of ways) if (!keep.has(w) && [...keep].some((k) => touch(k, w))) { keep.add(w); grew = true; } }
  // order the points along the street: by their place on the line through its two farthest points
  const pts = [...new Map([...keep].flatMap((w) => w.geometry.map((p) => [p.lat + ',' + p.lon, [p.lat, p.lon]]))).values()];
  let A = pts[0], B = pts[0], far = 0; for (const p of pts) for (const q of pts) { const d = km(p, q); if (d > far) { far = d; A = p; B = q; } }
  const t = (p) => ((p[0] - A[0]) * (B[0] - A[0]) + (p[1] - A[1]) * (B[1] - A[1]) * Math.cos(A[0] * Math.PI / 180) ** 2);
  pts.sort((p, q) => t(p) - t(q));
  out[key] = { osm: s.osm, name: s.name, pieces: [...keep].map((w) => 'w' + w.id).sort(), km: +far.toFixed(2), points: pts.map((p) => [+p[0].toFixed(6), +p[1].toFixed(6)]) };
  console.log(key, 'pieces', keep.size, 'of', ways.length, 'points', pts.length, 'length', far.toFixed(2), 'km', pts[0], pts[pts.length - 1]);
}
fs.writeFileSync('archive/model/osm-places/streets.json', JSON.stringify({ note: 'Lines of the streets in archive/model/positions-streets.json (© OpenStreetMap contributors, ODbL). Written by scripts/osm-streets.mjs on ' + new Date().toISOString().slice(0, 10) + '.', streets: out }) + '\n');
