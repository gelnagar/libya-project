// Browser checks for the December 2026 review: what a reader can reach, not what the files hold.
//   node scripts/test-ui.mjs        (starts its own local server on a free port; needs Playwright, else it says so and skips)
// Reads only the local copy. No sign-in, no AI call, nothing written. About a minute.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
let chromium, devices; try { ({ chromium, devices } = createRequire(import.meta.url)('playwright')); } catch { console.log('SKIP Playwright is not installed here, so the browser checks did not run.\n0 passed, 0 failed (skipped)'); process.exit(0); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => { let f = path.join('public', decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/') || f === 'public') f = path.join(f, 'index.html');
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(b); } }); });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); const base = 'http://127.0.0.1:' + srv.address().port + '/index.html';
let pass = 0, fail = 0; const ok = (c, what, extra = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + what + (c || extra === '' ? '' : '  got: ' + JSON.stringify(extra))); };
const b = await chromium.launch(), errs = [];
async function open(hash = '', o = {}) { const p = await b.newPage(o.device ? { ...devices[o.device] } : { viewport: { width: o.w || 1440, height: o.h || 900 } }); p.on('pageerror', (e) => errs.push(e.message));
  if (o.lang) await p.addInitScript((l) => localStorage.setItem('atlas.lang', JSON.stringify(l)), o.lang);
  await p.goto(base + hash); await p.waitForTimeout(2200); const g = await p.$('#gate-visitor'); if (g && await g.isVisible()) await g.click(); await p.waitForTimeout(o.wait || 1500); return p; }

await Promise.all([
  (async () => { const p = await open();   // every eligible entry has its own marker; selection status; record fields
    const cov = await p.evaluate(() => ATLAS_SITES.filter((s) => ATLAS_API.visible(s)).filter((s) => { const el = ATLAS_API.marker(s.id).getElement(), r = el.querySelector('.mk').getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false; const t = document.elementFromPoint(x, y), w = t && t.closest('.leaflet-marker-icon'); return w && w !== el; }).map((s) => s.id));
    ok(cov.length === 0, 'at the opening zoom no Tripoli pin lies under another pin', cov.slice(0, 5));
    const stay = await p.evaluate(async () => { const before = {}; ATLAS_SITES.forEach((s) => { before[s.id] = [s.dx || 0, s.dy || 0]; }); document.getElementById('tg-landmark').click(); await new Promise((r) => setTimeout(r, 600)); const moved = ATLAS_SITES.filter((s) => ATLAS_API.visible(s) && (before[s.id][0] !== (s.dx || 0) || before[s.id][1] !== (s.dy || 0))).length; document.getElementById('tg-landmark').click(); await new Promise((r) => setTimeout(r, 400)); return moved; });
    ok(stay === 0, 'switching a layer off does not move the pins that stay', stay);
    const pins = await p.evaluate(() => { const S = ATLAS_SITES.filter((s) => ATLAS_API.visible(s)); return [S.length, S.filter((s) => { const m = ATLAS_API.marker(s.id); return m && m.getElement(); }).length, new Set(ATLAS_SITES.map((s) => s.id)).size, ATLAS_SITES.length]; });
    ok(pins[0] > 0 && pins[0] === pins[1], 'every entry the filters allow has its own marker on the map', pins); ok(pins[2] === pins[3], 'no entry id appears twice');
    await p.evaluate(() => ATLAS_API.openPlace('abusalim')); await p.waitForTimeout(1300);
    ok(/^SEL 1/.test(await p.evaluate(() => document.getElementById('sb-sel').textContent)), 'the status bar counts the selection on the first open');
    const s = await p.evaluate(() => { const x = ATLAS_SITES.find((s) => s.id === 'abusalim'), t = document.getElementById('sheet-body').innerText; return [t.includes(x.period), t.includes(x.text.slice(0, 60)) || !!document.querySelector('#sheet-body details.pp-full'), x.sources.every((q) => t.includes(q.t))]; });
    ok(s[0], 'the dates as the record gives them are on the sheet'); ok(s[1], 'the record text is on the sheet'); ok(s[2], 'every source of the record is listed');
    const g = await p.$('#sheet-body button.grade'); await g.focus(); await p.keyboard.press('Enter');
    ok(/Source: .+/.test(await p.evaluate(() => (document.querySelector('.grade-exp') || {}).textContent || '')), 'a grade explains itself from the keyboard');
    await p.evaluate(() => ATLAS_API.closeSheet()); await p.waitForTimeout(300);
    ok(/^SEL 0/.test(await p.evaluate(() => document.getElementById('sb-sel').textContent)), 'closing the record clears the selection count');
    const id = await p.evaluate(() => { const s = ATLAS_SITES.find((s) => ATLAS_API.visible(s)); ATLAS_API.marker(s.id).getElement().focus(); return s.id; }); await p.keyboard.press('Enter'); await p.waitForTimeout(900);
    ok(await p.evaluate(() => ATLAS_API.selected()) === id, 'Enter on a focused marker opens it');
    await p.evaluate(() => ATLAS_API.closeSheet()); await p.waitForTimeout(900);
    for (const [la, lo] of [[32.8925, 13.18], [29.20971, 17.3584]]) { await p.evaluate(([la, lo]) => ATLAS_API.openSpot(L.latLng(la, lo)), [la, lo]); await p.waitForTimeout(400);
      const r = await p.evaluate(([la, lo]) => { const n = ATLAS_SITES.filter((s) => ATLAS_API.map.distance([la, lo], [s.lat, s.lon]) < 3000).length, t = document.getElementById('sheet-body').innerText; const m = document.querySelector('#sheet-body .pp-more'); if (m) m.click(); return [n, n ? t.includes(n + ' mapped place') : t.includes('No mapped places'), document.querySelectorAll('#sheet-body .sec .links button').length >= n, /\nDistrict\n/.test(t)]; }, [la, lo]);
      ok(r[1] && r[2], 'a spot states the true number of mapped places within 3 km and lists them all (' + r[0] + ')', r); if (!r[0]) ok(!r[3], 'a desert spot is not given a Tripoli district'); await p.waitForTimeout(900); }
    await p.close(); })(),
  (async () => { const p = await open('', { wait: 600 });   // Encyclopedia
    await p.evaluate(() => ATLAS_API.openTerm()); await p.waitForTimeout(3500);
    const run = async (k, q) => { await p.click('#term-kinds button[data-k="' + k + '"]'); await p.fill('#term-q', q); await p.waitForTimeout(700); return p.evaluate(() => ({ rows: document.querySelectorAll('#term-list .trow').length, tags: [...document.querySelectorAll('#term-list .trow .tk')].map((x) => x.textContent), meta: document.getElementById('term-meta').textContent, more: !!document.querySelector('.term-more'), group: !!document.querySelector('.term-group') })); };
    let r = await run('people', ''); ok(r.rows === await p.evaluate(() => ATLAS_PEOPLE.length) && r.tags.every((t) => t === 'Person'), 'People, with nothing typed, lists the people and only them', r.rows);
    r = await run('people', 'Gaddafi'); ok(r.group && /^\d+ found for/.test(r.meta) && r.tags.indexOf('Person') === 0 && r.tags.filter((t) => t === 'Person').length === +r.meta.match(/^(\d+)/)[1], 'People counts people first and groups related documents apart', r.meta);
    r = await run('event', 'Battle'); const evs = await p.evaluate(() => [...document.querySelectorAll('#term-list .trow small')].filter((x) => /^On the map · /.test(x.textContent)).length); ok(evs > 0, 'Events finds mapped events', evs);
    r = await run('event', 'Student rally'); const occ = await p.evaluate(() => [...document.querySelectorAll('#term-list .trow')].filter((x) => /listed under Places as/.test(x.querySelector('small').textContent)).map((x) => x.querySelector('.tk').textContent)); ok(occ.length > 0 && occ.every((t) => t !== 'Event'), 'a dated rally is found under Events and keeps its own type', occ);
    r = await run('place', 'Student rally'); ok(r.rows > 0, 'and it is still found under Places');
    r = await run('doc', 'Gaddafi'); const total = +(r.meta.match(/^(\d+) found/) || [])[1]; let n = 0; while (await p.$('.term-more') && n++ < 30) await p.click('.term-more');
    ok(total > 200 && await p.evaluate(() => document.querySelectorAll('#term-list .trow').length) === total, 'every result beyond the first 200 can be reached (' + total + ')');
    r = await run('area', 'Student rally'); ok(r.rows > 0 || await p.evaluate(() => document.querySelectorAll('.term-empty button').length) > 0, 'an empty tab points to the tabs that do have matches');
    await p.close(); })(),
  (async () => { let p = await open('#p=bn-1969-coup', { wait: 3500 });   // links
    ok(await p.evaluate(() => location.hash === '#p=bn-1969-coup' && document.body.classList.contains('unknown-on') && !!document.querySelector('#sheet-body .d-title')), 'an old link to an entry moved off the map opens it in the Intelligence view and keeps its address'); await p.close();
    p = await open('#p=not-a-real-id'); ok(await p.evaluate(() => location.hash) === '#p=not-a-real-id', 'an unknown id in a link is not silently erased'); await p.close();
    p = await open('#r=sirte', { wait: 2500 }); ok(await p.evaluate(() => ATLAS_SITES.filter((s) => ATLAS_API.regionOf(s) === 'sirte' && ATLAS_API.map.getBounds().contains([s.lat, s.lon])).length) > 0, 'a link that names only a region opens that region'); await p.close(); })(),
  (async () => { const p = await open('', { w: 1022, h: 664 });   // regions and country view
    await p.keyboard.press('0'); await p.waitForTimeout(1800);
    ok(await p.evaluate(() => [...document.querySelectorAll('.leaflet-marker-icon')].filter((m) => { if (!m.querySelector('.mk,.district,.osm-ic,.rep,.hood')) return false; const r = m.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false; const t = document.elementFromPoint(x, y); return t && m.contains(t); }).length) === 0, 'in the country view no hidden pin takes a click');
    for (const r of await p.evaluate(() => ATLAS_REGIONS.filter((r) => r.status === 'published' && r.lat != null).map((r) => r.id))) { await p.keyboard.press('0'); await p.waitForTimeout(1400);
      await p.evaluate((r) => { const R = ATLAS_REGIONS.find((x) => x.id === r), pt = ATLAS_API.map.latLngToContainerPoint([R.lat, R.lon]), mb = document.getElementById('map').getBoundingClientRect(), t = document.elementFromPoint(mb.x + pt.x, mb.y + pt.y), w = t && t.closest('.leaflet-marker-icon'); if (w) w.click(); }, r); await p.waitForTimeout(2000);
      const v = await p.evaluate((r) => { const S = ATLAS_SITES.filter((s) => ATLAS_API.regionOf(s) === r && ATLAS_API.visible(s)); return [S.length, S.filter((s) => { const el = ATLAS_API.marker(s.id).getElement(), mk = el && el.querySelector('.mk'); return mk && mk.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden'; }).length]; }, r);
      ok(v[0] > 0 && v[0] === v[1], 'opening ' + r + ' shows all its pins', v); }
    await p.close(); })(),
  (async () => { const p = await open('#p=abusalim', { lang: 'ar', wait: 2500 });   // Arabic
    const r = await p.evaluate(() => { const first = (el) => { const t = [...el.childNodes].find((n) => n.nodeType === 3 && /\d\s?[–-]\s?\d/.test(n.data)); if (!t) return null; const g = document.createRange(), i = t.data.search(/\d/), j = t.data.search(/\d(?!.*\d)/); g.setStart(t, i); g.setEnd(t, i + 1); const a = g.getBoundingClientRect().x; g.setStart(t, j); g.setEnd(t, j + 1); return a < g.getBoundingClientRect().x; };
      return { range: [...document.querySelectorAll('#sheet-body dd')].map(first).filter((x) => x != null), title: document.querySelector('.pp-title').textContent, second: document.querySelector('.pp-ar').textContent, ref: getComputedStyle(document.querySelector('.pp-ref')).direction }; });
    ok(r.range.length > 0 && r.range.every(Boolean), 'in Arabic a year range reads 1984–2011, not reversed', r.range); ok(r.title !== r.second && /[A-Za-z]/.test(r.second), 'in Arabic the title is not printed twice and the English name is kept', [r.title, r.second]); ok(r.ref === 'ltr', 'coordinates keep latitude before longitude');
    await p.close(); })(),
  (async () => { const p = await open('#p=dt-gurji-2003', { device: 'iPhone 13', wait: 2500 });   // phone
    await p.evaluate(() => document.getElementById('btn-layers').click()); await p.waitForTimeout(600); const mid = await p.evaluate(() => [ATLAS_API.selected(), location.hash]);
    await p.evaluate(() => ATLAS_API.closeDrawer()); await p.waitForTimeout(600);
    ok(mid[0] === 'dt-gurji-2003' && /p=dt-gurji-2003/.test(mid[1]) && await p.evaluate(() => document.getElementById('sheet').classList.contains('open')), 'on a phone, opening Layers or the Table keeps the record and brings it back', mid);
    await p.evaluate(() => document.querySelector('#sheet-body .pp-acts button').click()); await p.waitForTimeout(1500);
    const ring = await p.evaluate(() => { const s = ATLAS_SITES.find((x) => x.id === 'dt-gurji-2003'), m = ATLAS_API.map, mb = document.getElementById('map').getBoundingClientRect(); let free = 0; for (let i = 0; i < 72; i++) { const a = i * Math.PI / 36, pt = m.latLngToContainerPoint([s.lat + (s.r / 111.32) * Math.cos(a), s.lon + (s.r / (111.32 * Math.cos(s.lat * Math.PI / 180))) * Math.sin(a)]), t = document.elementFromPoint(mb.x + pt.x, mb.y + pt.y); if (t && t.closest('#map')) free++; } return free; });
    ok(ring >= 65, 'Zoom to area shows the whole uncertainty ring clear of the record sheet', ring + ' of 72 points'); await p.close(); })(),
]);
ok(!errs.length, 'no page error in any check', errs.slice(0, 3));
await b.close(); srv.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
