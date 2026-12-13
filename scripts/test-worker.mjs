// Security and access tests for worker/worker.js. No network, no Cloudflare: the Worker runs here against an
// in-memory SQLite standing in for D1, a Map standing in for KV, and a fake AI service.
//   node scripts/test-worker.mjs        (Node 22.5 or later, for node:sqlite)
// Exit code 1 if any test fails. Run it before every push that touches the Worker.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url'; import { DatabaseSync } from 'node:sqlite';

const copy = path.join(os.tmpdir(), 'atlas-worker-under-test.mjs'); fs.copyFileSync('worker/worker.js', copy);
const W = (await import(pathToFileURL(copy).href + '?t=' + Date.now())).default;

const sql = new DatabaseSync(':memory:');
// the live review table predates the region column: start from that older shape
sql.exec('CREATE TABLE cand (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT, date TEXT, docs INTEGER, found INTEGER, score INTEGER, data TEXT)');
class Stmt { constructor(q, a = []) { this.q = q; this.a = a; } bind(...a) { return new Stmt(this.q, a); }
  exec() { const st = sql.prepare(this.q); return /^\s*(SELECT|WITH)/i.test(this.q) ? { results: st.all(...this.a) } : (st.run(...this.a), { results: [] }); }
  async run() { return this.exec(); } async all() { return this.exec(); } async first() { return this.exec().results[0] || null; } }
const D1 = { prepare: (q) => new Stmt(q), async batch(list) { return list.map((s) => s.exec()); } };
const store = new Map(); let kvWrites = 0;
const KV = { async get(k) { return store.has(k) ? store.get(k).v : null; }, async getWithMetadata(k) { const v = store.get(k); return v ? { value: v.v, metadata: v.m || null } : { value: null, metadata: null }; },
  async put(k, v, o = {}) { kvWrites++; store.set(k, { v, m: o.metadata }); }, async delete(k) { store.delete(k); }, async list() { return { keys: [...store.keys()].map((name) => ({ name })) }; } };

const mails = []; let mailDown = false;
let aiCalls = 0; const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  if (String(u).includes('api.anthropic.com')) { aiCalls++; return new Response(JSON.stringify({ content: [{ type: 'text', text: 'A test answer.' }], stop_reason: 'end_turn', usage: { input_tokens: 400000, output_tokens: 1000 } }), { status: 200, headers: { 'content-type': 'application/json' } }); }
  if (String(u).includes('api.resend.com')) { mails.push(JSON.parse((o && o.body) || '{}')); if (mailDown) return new Response('{"message":"domain not verified"}', { status: 403 }); }
  if (String(u).includes('api.resend.com')) return new Response('{"id":"x"}', { status: 200 });
  return realFetch(u, o);
};

const FAMILY = 'Fam-Test-Word', OWNER = 'Own-Test-Word', U = 'https://atlas.test';
const env = { ATLAS_KV: KV, STATS: D1, FAMILY_CODE: FAMILY, OWNER_CODE: OWNER, ANTHROPIC_API_KEY: 'test-key-not-real', DAILY_AI_LIMIT_USD: '1', ASSETS: { fetch: async () => new Response('ok') } };
const pending = [], ctx = { waitUntil: (p) => pending.push(p) };
let pass = 0, fail = 0; const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra && !cond ? '   ' + extra : '')); };
async function api(body, headers = {}, ip = '10.1.1.1', raw) {
  const r = await W.fetch(new Request(U + '/api', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: U, 'CF-Connecting-IP': ip, ...headers }, body: raw || JSON.stringify(body) }), env, ctx);
  const j = await r.json().catch(() => ({})); while (pending.length) await pending.shift(); return { s: r.status, j };
}
const fam = { 'X-Family-Code': FAMILY }, own = { 'X-Owner-Code': OWNER };

/* visitors: read only, no AI, no writes */
ok('visitor cannot ask the AI', (await api({ question: 'hi' })).s === 403 && aiCalls === 0);
ok('visitor cannot run the chat guide', (await api({ agent: true, messages: [{ role: 'user', content: 'hi' }] })).s === 403);
ok('visitor cannot add a report', (await api({ report: { title: 'x', text: 'y', lat: 32.85, lon: 13.12 } })).s === 403);
ok('visitor cannot upload media', (await api({ mediaPut: { type: 'image/png', data: 'aaaa' } })).s === 403);
ok('visitor cannot file a research request', (await api({ request: { title: 'x' } })).s === 403);
ok('visitor can read reports', (await api({ reports: true })).s === 200);
ok('request from another website is refused', (await api({ reports: true }, { Origin: 'https://evil.example' })).s === 403);
ok('oversized request is refused', (await api(null, fam, '10.1.1.2', '{"question":"' + 'a'.repeat(4600000) + '"}')).s === 413);

/* passwords */
ok('family password works whatever the letter case', (await api({ status: true }, { 'X-Family-Code': FAMILY.toUpperCase() })).s === 200);
ok('wrong family password is refused', (await api({ status: true }, { 'X-Family-Code': 'nope' }, '10.2.0.1')).s === 401);
let last; for (let i = 0; i < 9; i++) last = await api({ owner: true }, { 'X-Owner-Code': 'guess' + i }, '10.3.0.1');
ok('ninth wrong owner password in 15 minutes is locked out', last.s === 429, String(last.s));
ok('the lock-out also stops the right password from that address', (await api({ owner: true }, own, '10.3.0.1')).s === 429);
ok('another address is not locked out', (await api({ owner: true }, own, '10.3.0.2')).s === 200);
ok('wrong passwords use no KV writes', ![...store.keys()].some((k) => k.startsWith('fail:')));
const fr = sql.prepare('SELECT who FROM fails').all();
ok('failed attempts are stored by hash, never by address', fr.length >= 9 && fr.every((r) => /^[0-9a-f]{24}$/.test(r.who) && !r.who.includes('10.3')));
const login = async (code, ip) => W.fetch(new Request(U + '/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': ip }, body: 'code=' + encodeURIComponent(code) + '&next=%2F' }), env, ctx);
const lg = await login(FAMILY, '10.4.0.1'), cookies = lg.headers.getSetCookie ? lg.headers.getSetCookie() : [];
ok('sign-in sets an HttpOnly, Secure session cookie', lg.status === 303 && cookies.some((c) => /^tos_session=v1\./.test(c) && /HttpOnly/.test(c) && /Secure/.test(c) && /SameSite=Lax/.test(c)));
ok('wrong sign-in is refused', (await login('wrong', '10.4.0.2')).status === 401);
const sess = (cookies.find((c) => c.startsWith('tos_session=')) || '').split(';')[0];
ok('the session cookie alone unlocks family access', (await api({ status: true }, { Cookie: sess, Origin: '' })).s === 200);
ok('a forged session cookie is refused', (await api({ status: true }, { Cookie: 'tos_session=v1.9999999999999.' + '0'.repeat(64), Origin: '' })).s === 403);

/* family reports: held until the owner approves; visitors never learn who wrote one */
const rep = await api({ report: { title: 'Checkpoint on the airport road', text: 'Seen in 1988.', cat: 'checkpoint', lat: 32.8, lon: 13.15, by: 'Amal', how: 'saw', src: 'my aunt Salma' } }, fam);
ok('family report is saved and held', rep.s === 200 && rep.j.report && rep.j.report.held === true);
const id = rep.j.report.id;
ok('visitors do not see a held report', !(await api({ reports: true })).j.reports.some((r) => r.id === id));
ok('family see it at once', (await api({ reports: true }, fam)).j.reports.some((r) => r.id === id && r.by === 'Amal'));
ok('only the owner can approve', (await api({ owner: true, approveReport: id }, { 'X-Owner-Code': 'no' }, '10.5.0.1')).s === 401);
ok('owner approves', (await api({ owner: true, approveReport: id }, own, '10.5.0.2')).j.held === false);
const pub = (await api({ reports: true })).j.reports.find((r) => r.id === id);
ok('after approval visitors see the report', !!pub);
ok('visitors never see who added it or who told them', pub && !('by' in pub) && !('src' in pub) && !('tk' in pub), JSON.stringify(pub));
ok('owner can hold it back again', (await api({ owner: true, approveReport: id, hold: true }, own, '10.5.0.2')).j.held === true && !(await api({ reports: true })).j.reports.some((r) => r.id === id));
const home = await api({ report: { title: 'Our house', text: 'Family home.', cat: 'home', lat: 32.8, lon: 13.15 } }, fam);
await api({ owner: true, approveReport: home.j.report.id }, own, '10.5.0.2');
ok('a home is never shown to visitors, approved or not', !(await api({ reports: true })).j.reports.some((r) => r.cat === 'home'));

/* AI spending ceiling */
const before = aiCalls, a1 = await api({ question: 'What happened here?', place: { name: 'Test' }, search: false }, fam, '10.6.0.1');
ok('family can ask the AI', a1.s === 200 && aiCalls === before + 1, JSON.stringify(a1.j).slice(0, 120));
const spent = sql.prepare('SELECT COALESCE(SUM(cost),0) c FROM ai').get().c;
ok('the call is costed and logged', spent > 0.5, String(spent));
const a2 = await api({ question: 'And then?', place: { name: 'Test' }, search: false }, fam, '10.6.0.1');
ok('second call still allowed below the ceiling or stopped at it', a2.s === 200 || a2.s === 429);
let stopped = a2.s === 429 ? a2 : null; for (let i = 0; i < 3 && !stopped; i++) { const r = await api({ question: 'More?', place: {}, search: false }, fam, '10.6.0.1'); if (r.s === 429) stopped = r; }
const callsAtStop = aiCalls;
ok('AI is refused once the day reaches the ceiling', !!stopped && stopped.j.limit === true, stopped ? '' : 'never stopped');
ok('a refused request does not reach the AI service', (await api({ agent: true, messages: [{ role: 'user', content: 'hi' }] }, fam, '10.6.0.1')).s === 429 && aiCalls === callsAtStop);
ok('reading and reporting still work at the ceiling', (await api({ reports: true }, fam)).s === 200);
env.DAILY_AI_LIMIT_USD = '0';
ok('ceiling can be switched off', (await api({ question: 'Again?', place: {}, search: false }, fam, '10.6.0.1')).s === 200);
env.DAILY_AI_LIMIT_USD = '1';

/* owner pages */
ok('review queue needs the owner password', (await api({ owner: true, review: {} }, { 'X-Owner-Code': 'x' }, '10.7.0.1')).s === 401 && (await api({ review: {} })).s === 403);
ok('statistics need the owner password', (await api({ owner: true, stats: true }, { 'X-Owner-Code': 'x' }, '10.7.0.2')).s === 401);
ok('owner statistics load', (await api({ owner: true, stats: true }, own, '10.7.0.3')).s === 200);
ok('no raw address anywhere in the database', !JSON.stringify(['events', 'fails', 'ai', 'reqs', 'corrections'].map((t) => sql.prepare('SELECT * FROM ' + t).all())).includes('10.'));

/* correction and removal requests */
const c1 = await api({ correction: { kind: 'removal', item: 'abu-salim', name: 'Abu Salim prison', text: 'My uncle is named in a source here; please remove his name.', contact: 'reply@example.test' } }, {}, '10.8.0.1');
ok('a visitor can send a correction or removal request', c1.s === 200 && /^c[0-9a-z]+$/.test(c1.j.id || ''), JSON.stringify(c1));
ok('an empty request is refused', (await api({ correction: { text: 'x' } }, {}, '10.8.0.1')).s === 400);
let c6; for (let i = 0; i < 5; i++) c6 = await api({ correction: { text: 'Another point about the same place.' } }, {}, '10.8.0.1');
ok('the sixth request in a day from one address is refused', c6.s === 429, String(c6.s));
ok('another address can still send one', (await api({ correction: { text: 'A date on this page is wrong.' } }, {}, '10.8.0.2')).s === 200);
ok('requests are stored by keyed hash, never by address', sql.prepare('SELECT who FROM corrections').all().every((r) => /^[0-9a-f]{24}$/.test(r.who)));
ok('visitors cannot read requests', !JSON.stringify((await api({ reports: true })).j).includes('My uncle') && (await api({ owner: true }, { 'X-Owner-Code': 'x' }, '10.8.0.3')).s === 401);
const ol = await api({ owner: true }, own, '10.8.0.4'), mine = (ol.j.corrections || []).find((x) => x.id === c1.j.id);
ok('the owner sees each request with its contact, but not the hash', !!mine && mine.kind === 'removal' && mine.contact === 'reply@example.test' && !('who' in mine));
ok('an older review table gets its region column', sql.prepare('PRAGMA table_info(cand)').all().some((c) => c.name === 'region'));
ok('the entry id sent with a request is kept, not stripped', !!mine && mine.item === 'abu-salim', JSON.stringify(mine && mine.item));
ok('the owner can mark a request answered', (await api({ owner: true, correctionDone: c1.j.id }, own, '10.8.0.4')).s === 200 && sql.prepare('SELECT done FROM corrections WHERE id = ?').get(c1.j.id).done === 1);

/* review report (F9): decisions by week, rejections with reasons, time per candidate */
for (const [id, kind, name] of [['c1', 'place', 'Place One'], ['c2', 'place', 'Place Two'], ['c3', 'event', 'Event Three'], ['c4', 'event', 'Event Four']]) sql.prepare('INSERT INTO cand (id, kind, region, name, date, docs, found, score, data) VALUES (?, ?, ?, ?, ?, 1, 1, 1, ?)').run(id, kind, 'tripoli', name, '1986', '{}');
const rv = (decide) => api({ owner: true, review: { decide } }, own, '10.9.0.1');
ok('a decision is saved with the time spent', (await rv({ id: 'c1', verdict: 'approve', ms: 20000 })).s === 200 && (await rv({ id: 'c2', verdict: 'reject', reason: 'Not in Tripoli', ms: 40000 })).s === 200 && (await rv({ id: 'c3', verdict: 'reject', reason: 'Not in Tripoli', ms: 9e9 })).s === 200 && (await rv({ id: 'c4', verdict: 'defer' })).s === 200);
ok('a time over ten minutes is capped, and a missing time is simply absent', sql.prepare('SELECT ms FROM rtime WHERE id = ?').get('c3').ms === 600000 && !sql.prepare('SELECT ms FROM rtime WHERE id = ?').get('c4'));
const rp = (await api({ owner: true, review: { report: true } }, own, '10.9.0.1')).j.report;
ok('the report counts decisions by week', rp && rp.decided === 4 && rp.weeks.length === 1 && /^[0-9]{4}-W[0-9]{2}$/.test(rp.weeks[0].week) && rp.weeks[0].reject === 2 && rp.weeks[0].approve === 1 && rp.weeks[0].defer === 1, JSON.stringify(rp && rp.weeks));
ok('the report lists each rejection with its reason', rp.rejected.length === 2 && rp.rejected.every((x) => x.reason === 'Not in Tripoli' && x.name) && rp.reasons[0].reason === 'Not in Tripoli' && rp.reasons[0].n === 2);
ok('the report gives the median time and says how many are unmeasured', rp.time.measured === 3 && rp.time.unmeasured === 1 && rp.time.medianMs === 40000 && rp.time.byVerdict.reject.n === 2, JSON.stringify(rp.time));
ok('the report needs the owner password', (await api({ owner: true, review: { report: true } }, { 'X-Owner-Code': 'x' }, '10.9.0.2')).s === 401);
ok('undoing a decision removes its time', (await rv({ id: 'c1', verdict: 'clear' })).s === 200 && !sql.prepare('SELECT ms FROM rtime WHERE id = ?').get('c1') && !sql.prepare('SELECT id FROM decision WHERE id = ?').get('c1'));

/* public analytics: counts only, small counts hidden, nothing a visitor typed, no family sessions */
{
  const ins = sql.prepare('INSERT INTO events (ts, day, vid, kind, item, name, country, region, city, org, device, ref, lang, family) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'), now = Date.now(), day = new Date(now).toISOString().slice(0, 10);
  for (let i = 0; i < 6; i++) { ins.run(now, day, 'pv' + i, 'visit', '', '', 'LY', 'x', 'Tripoli', 'SomeISP', 'mobile', '', 'en', 0); ins.run(now, day, 'pv' + i, 'open', 'site:abusalim', 'Typed <b>name</b>', 'LY', 'x', 'Tripoli', 'SomeISP', 'mobile', '', 'en', 0); }
  for (let i = 0; i < 3; i++) ins.run(now, day, 'pr' + i, 'open', 'site:rare-place', 'Rare', 'LY', 'x', 'Tripoli', 'SomeISP', 'mobile', '', 'en', 0);
  for (let i = 0; i < 8; i++) ins.run(now, day, 'pp' + i, 'open', 'person:someone', 'A person', 'LY', 'x', 'Tripoli', 'SomeISP', 'mobile', '', 'en', 0);
  for (let i = 0; i < 8; i++) ins.run(now, day, 'fam' + i, 'open', 'family-only', 'Fam', 'LY', 'x', 'Tripoli', 'SomeISP', 'mobile', '', 'en', 1);
  const pubs = await api({ publicStats: true }, {}, '10.10.0.1'), P = pubs.j;
  ok('the public statistics need no password', pubs.s === 200 && P.totals && P.totals.visitors === 6, JSON.stringify(P).slice(0, 200));
  ok('an entry opened by fewer than five visitors is not listed', P.top.length === 1 && P.top[0].item === 'site:abusalim' && P.top[0].visitors === 6, JSON.stringify(P.top));
  ok('family sessions are not counted', !JSON.stringify(P).includes('family-only'));
  ok('pages about people and family reports are never listed', !JSON.stringify(P).includes('person:'));
  ok('the public statistics carry no name, place, device, organisation or address', !/Typed|SomeISP|Tripoli|mobile|country|city|org|10\.10/.test(JSON.stringify(P)), JSON.stringify(P).slice(0, 300));
}

/* family reports in the database (F11): one row each; an older KV list is copied in once and left in place */
{
  ok('a family report is stored as a row, with its flags as columns', sql.prepare('SELECT COUNT(*) AS n FROM reports').get().n >= 1 && sql.prepare('SELECT held FROM reports WHERE id = ?').get(id) !== undefined);
  const legacy = { id: 'legacy1', at: 1700000000000, cat: 'landmark', title: 'Old KV report', when: '1990', text: 'Kept in the old single value.', how: 'family', src: '', by: 'Omar', lat: 32.9, lon: 13.2, target: '', targetName: '', media: [], tk: 'x'.repeat(64) };
  store.set('reports:v1', { v: JSON.stringify([legacy]) }); sql.prepare('DELETE FROM reports').run(); sql.prepare("DELETE FROM meta WHERE k = 'reports_migrated'").run();
  const rl = (await api({ reports: true }, fam)).j.reports;
  ok('reports found in the old KV value are copied into rows on first read', rl.some((r) => r.id === 'legacy1') && sql.prepare("SELECT id FROM reports WHERE id = 'legacy1'").get() !== undefined);
  ok('the old KV value is left in place as a backup', JSON.parse(store.get('reports:v1').v).length === 1);
  ok('the copy happens once: a later read does not bring back a removed report', (await api({ owner: true, removeReport: 'legacy1' }, own, '10.11.0.1')).s === 200 && !(await api({ reports: true }, fam)).j.reports.some((r) => r.id === 'legacy1') && !sql.prepare("SELECT id FROM reports WHERE id = 'legacy1'").get());
  ok('the removal token hash is never sent to anyone', !JSON.stringify((await api({ reports: true }, fam)).j).includes('"tk"') && !JSON.stringify((await api({ owner: true }, own, '10.11.0.2')).j.reports).includes('"tk"'));
}

/* map squares: cached copies of OpenStreetMap over Libya only, no counting, no open proxy */
{
  const tileStore = new Map(); let osmCalls = 0, osmUA = '';
  globalThis.caches = { default: { async match(k) { const r = tileStore.get(k.url); return r ? r.clone() : undefined; }, async put(k, r) { tileStore.set(k.url, r); } } };
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => { if (String(u).startsWith('https://tile.openstreetmap.org/')) { osmCalls++; osmUA = (o && o.headers && o.headers['User-Agent']) || ''; return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } }); } return prevFetch(u, o); };
  const get = async (p) => { const r = await W.fetch(new Request(U + p), env, ctx); while (pending.length) await pending.shift(); return r; };
  const pages = () => sql.prepare("SELECT COALESCE(SUM(n),0) AS n FROM reqs WHERE kind = ?").get("page").n; const before = pages();
  const r1 = await get('/tile/13/4394/3290.png');
  ok('a Tripoli map square is fetched from OpenStreetMap and served as an image', r1.status === 200 && r1.headers.get('Content-Type') === 'image/png' && osmCalls === 1);
  ok('the square says it may be cached for a week', /max-age=604800/.test(r1.headers.get('Cache-Control') || ''));
  ok('OpenStreetMap is asked with a named User-Agent', /TripoliOpenSource/.test(osmUA));
  const r2 = await get('/tile/13/4394/3290.png');
  ok('the second request for the same square comes from the cache', r2.status === 200 && osmCalls === 1);
  ok('a square far outside Libya is refused (no open proxy)', (await get('/tile/13/1205/1539.png')).status === 404 && osmCalls === 1);
  ok('zoom above 19 is refused', (await get('/tile/20/560000/421000.png')).status === 404);
  ok('a square number beyond the zoom grid is refused', (await get('/tile/3/9/1.png')).status === 404);
  ok('a world-scale square (zoom under 5) is allowed', (await get('/tile/2/2/1.png')).status === 200);
  ok('a malformed square path falls through to the site files', (await get('/tile/13/abc/1.png')).status === 200 && osmCalls === 2);
  ok("map squares are not counted as page views", pages() === before + 1);
  globalThis.fetch = prevFetch; delete globalThis.caches;
}

/* the relay: the new address's Worker has no secrets and passes sign-in and /api to the first account's Worker */
{
  const K = 'k'.repeat(40), OLD = 'https://old-worker.test', NEWU = 'https://tripoli.example';
  const oldEnv = { ...env, RELAY_KEY: K, DAILY_AI_LIMIT_USD: '1000' }, assetsHit = [];   // earlier tests spend the $1 test limit
  const newEnv = { RELAY_TO: OLD, RELAY_KEY: K, ASSETS: { fetch: async (r) => { assetsHit.push(new URL(r.url).pathname); return new Response('site file'); } } };
  let relayed = 0, oldUp = true; const prevFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => { if (String(u).startsWith(OLD)) { if (!oldUp) throw new Error('down'); relayed++; return W.fetch(new Request(String(u), o), oldEnv, ctx); } return prevFetch(u, o); };
  const via = async (p, init = {}, ip = '10.9.0.1') => { const r = await W.fetch(new Request(NEWU + p, { ...init, headers: { 'CF-Connecting-IP': ip, ...(init.headers || {}) } }), newEnv, ctx); while (pending.length) await pending.shift(); return r; };
  const form = (code) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'code=' + encodeURIComponent(code) + '&next=%2F' });
  const lr = await via('/login', form(FAMILY), '10.9.0.2'), lc = lr.headers.getSetCookie();
  ok('relay: sign-in on the new address is checked by the old Worker', relayed === 1 && lr.status === 303 && lr.headers.get('Location') === '/' && lc.some((c) => /^tos_session=v1./.test(c) && !/Domain=/i.test(c)));
  const sess = lc.map((c) => c.split(';')[0]).join('; '), before = aiCalls;
  const q = await via('/api', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: NEWU, Cookie: sess }, body: JSON.stringify({ question: 'hi' }) }, '10.9.0.2');
  ok('relay: a signed-in family member can ask the AI on the new address', q.status === 200 && aiCalls === before + 1, String(q.status));
  const v = await via('/api', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: NEWU }, body: JSON.stringify({ question: 'hi' }) });
  ok('relay: a visitor still cannot use the AI', v.status === 403 && aiCalls === before + 1);
  ok('relay: a visitor can read reports from the new address', (await via('/api', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: NEWU }, body: '{"reports":true}' })).status === 200);
  let lastL; for (let i = 0; i < 9; i++) lastL = await via('/login', form('wrong' + i), '10.9.1.1');
  ok('relay: wrong passwords lock out only that visitor', lastL.status === 429 && (await via('/login', form(FAMILY), '10.9.1.2')).status === 303);
  const forged = await W.fetch(new Request(OLD + '/api', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: NEWU, 'CF-Connecting-IP': '10.9.2.1', 'X-Atlas-Relay': 'k'.repeat(39) + 'x', 'X-Atlas-Client-IP': '10.9.1.2' }, body: '{"reports":true}' }), oldEnv, ctx);
  ok('relay: a guessed relay key is not trusted (origin refused)', forged.status === 403);
  const before2 = relayed; const page = await via('/');
  ok('relay: map pages are served by the new Worker itself, not relayed', relayed === before2 && assetsHit.includes('/') && (await page.text()) === 'site file');
  oldUp = false;
  ok('relay: if the old Worker is unreachable the new address says so (502)', (await via('/api', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: NEWU }, body: '{"reports":true}' })).status === 502);
  globalThis.fetch = prevFetch;
}

/* the owner's passkey: a made-up authenticator signs as a real device would */
{
  const b64u = (buf) => Buffer.from(buf).toString('base64url'), sha = async (v) => new Uint8Array(await crypto.subtle.digest('SHA-256', v));
  const mk = async () => { const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); return { kp, spki: b64u(await crypto.subtle.exportKey('spki', kp.publicKey)) }; };
  const rawToDer = (raw) => { const int = (b) => { let v = [...b]; while (v.length > 1 && v[0] === 0 && !(v[1] & 0x80)) v.shift(); if (v[0] & 0x80) v.unshift(0); return [2, v.length, ...v]; }; const r = int(raw.slice(0, 32)), q = int(raw.slice(32)); return new Uint8Array([0x30, r.length + q.length, ...r, ...q]); };
  const cdOf = (type, challenge, origin = U) => new TextEncoder().encode(JSON.stringify({ type, challenge: b64u(new TextEncoder().encode(challenge)), origin, crossOrigin: false }));
  const assertion = async (dev, challenge, { origin = U, flags = 0x05, host = 'atlas.test' } = {}) => {
    const cd = cdOf('webauthn.get', challenge, origin), authData = new Uint8Array([...(await sha(new TextEncoder().encode(host))), flags, 0, 0, 0, 1]);
    const signed = new Uint8Array([...authData, ...(await sha(cd))]);
    const sig = rawToDer(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, dev.kp.privateKey, signed)));
    return { op: 'login', id: dev.id, authData: b64u(authData), clientData: b64u(cd), sig: b64u(sig) };
  };
  const chal = async () => (await api({ passkey: { op: 'challenge' } }, {}, '10.11.0.1')).j;
  const first = await chal();
  ok('passkey: a challenge is given to anyone, and no device is enrolled at first', /^\d{13}\.[0-9a-f]{32}\.[0-9a-f]{64}$/.test(first.challenge) && first.ids.length === 0);
  const dev = await mk(); dev.id = 'cred-' + 'a'.repeat(24);
  const reg = (h, c, extra = {}) => api({ passkey: { op: 'register', id: dev.id, spki: dev.spki, alg: -7, clientData: b64u(cdOf('webauthn.create', c)), ...extra } }, h, '10.11.0.2');
  ok('passkey: enrolling a device needs the owner password', (await reg({}, first.challenge)).s === 401 && (await reg({ 'X-Owner-Code': 'nope' }, first.challenge)).s === 401 && (await chal()).ids.length === 0);
  ok('passkey: enrolment refuses a challenge the Worker did not issue', (await reg(own, first.challenge.replace(/.$/, (x) => (x === '0' ? '1' : '0')))).s === 400);
  const done = await reg(own, first.challenge);
  ok('passkey: the owner enrols a device and gets an owner token', done.s === 200 && /^o1\./.test(done.j.token) && (await chal()).ids[0] === dev.id);
  const c2 = (await chal()).challenge, good = await api({ passkey: await assertion(dev, c2) }, {}, '10.11.0.3');
  ok('passkey: the enrolled device signs in without the password', good.s === 200 && /^o1\.\d{13}\.[0-9a-f]{64}$/.test(good.j.token));
  const tok = { 'X-Owner-Token': good.j.token };
  ok('passkey: the token opens the owner pages', (await api({ owner: true }, tok, '10.11.0.4')).s === 200 && (await api({ owner: true, stats: true, days: 7 }, tok, '10.11.0.4')).s === 200);
  ok('passkey: a changed or expired token is refused', (await api({ owner: true }, { 'X-Owner-Token': good.j.token.replace(/.$/, (x) => (x === '0' ? '1' : '0')) }, '10.11.0.5')).s === 401
    && (await api({ owner: true }, { 'X-Owner-Token': 'o1.1000000000000.' + 'a'.repeat(64) }, '10.11.0.5')).s === 401);
  const other = await mk(); other.id = dev.id;
  ok('passkey: another key using the same credential id is refused', (await api({ passkey: await assertion(other, (await chal()).challenge) }, {}, '10.11.0.6')).s === 401);
  ok('passkey: a signature over an old or invented challenge is refused', (await api({ passkey: await assertion(dev, '1000000000000.' + 'a'.repeat(32) + '.' + 'b'.repeat(64)) }, {}, '10.11.0.7')).s === 401);
  ok('passkey: a signature made for another site is refused', (await api({ passkey: await assertion(dev, (await chal()).challenge, { origin: 'https://evil.test', host: 'evil.test' }) }, {}, '10.11.0.8')).s === 401
    && (await api({ passkey: await assertion(dev, (await chal()).challenge, { host: 'evil.test' }) }, {}, '10.11.0.8')).s === 401);
  ok('passkey: a signature made without the device checking its user is refused', (await api({ passkey: await assertion(dev, (await chal()).challenge, { flags: 0x01 }) }, {}, '10.11.0.9')).s === 401);
  let lk; for (let i = 0; i < 9; i++) lk = await api({ passkey: await assertion(other, (await chal()).challenge) }, {}, '10.11.1.1');
  ok('passkey: repeated bad sign-ins lock that visitor out', lk.s === 429);
  ok('passkey: only the owner password can forget the devices', (await api({ passkey: { op: 'forget' } }, tok, '10.11.0.10')).s === 401 && (await api({ passkey: { op: 'forget' } }, own, '10.11.0.10')).s === 200 && (await chal()).ids.length === 0);
  ok('passkey: a forgotten device can no longer sign in', (await api({ passkey: await assertion(dev, (await chal()).challenge) }, {}, '10.11.0.11')).s === 401);
}

/* people with access: an email and a code from the owner take the place of the shared password */
{
  const acc = (q, h = own, ip = '10.12.0.1') => api({ owner: true, accounts: q }, h, ip);
  const signIn = async (email, code, ip) => W.fetch(new Request(U + '/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': ip }, body: 'email=' + encodeURIComponent(email) + '&code=' + encodeURIComponent(code) + '&next=%2F' }), env, ctx);
  const cookieOf = (r) => ((r.headers.getSetCookie() || []).find((c) => c.startsWith('tos_session=')) || '').split(';')[0];
  const famCall = (ck, ip) => api({ status: true }, { Cookie: ck, Origin: U }, ip);
  const oldSess = cookieOf(await login(FAMILY, '10.12.0.2'));
  ok('accounts: before anyone is added the shared password still signs in', /=v1\./.test(oldSess) && (await famCall(oldSess, '10.12.0.2')).s === 200 && (await acc({ op: 'list' })).j.sharedPassword === true);
  ok('accounts: only the owner can see or change the list', (await acc({ op: 'list' }, {})).s === 401 && (await acc({ op: 'add', email: 'x@example.org' }, { 'X-Owner-Code': 'no' })).s === 401);
  ok('accounts: a bad email or a short code is refused', (await acc({ op: 'add', email: 'not-an-email' })).s === 400 && (await acc({ op: 'add', email: 'a@example.org', code: 'short' })).s === 400);
  const made = await acc({ op: 'add', email: 'Amal@Example.org', name: 'Amal' }), code = made.j.code;
  ok('accounts: adding a person returns a code once and lists them', made.s === 200 && /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/.test(code) && made.j.people.length === 1 && made.j.people[0].email === 'amal@example.org');
  const stored = store.get('accounts').v;
  ok('accounts: the code is stored only hashed and sealed, never readable, and the list never returns its hash', !stored.includes(code) && !stored.includes(code.replace(/-/g, '')) && /"hash":"[0-9a-f]{64}"/.test(stored) && !JSON.stringify(made.j.people).includes('hash'));
  ok('accounts: the owner\u2019s list shows each person\u2019s code, and nobody else\u2019s request does', (await acc({ op: 'list' })).j.people[0].code === code && (await acc({ op: 'list' }, {})).s === 401 && /"sealed":"[0-9a-f]{24}\.[0-9a-f]+"/.test(stored));
  ok('accounts: the shared password stops working once a person is on the list', (await login(FAMILY, '10.12.0.3')).status === 401 && (await famCall(oldSess, '10.12.0.3')).s === 403);
  ok('accounts: the right email with a wrong code, or an unknown email, is refused', (await signIn('amal@example.org', 'wrong-code-here', '10.12.0.4')).status === 401 && (await signIn('nobody@example.org', code, '10.12.0.4')).status === 401);
  const good = await signIn('  AMAL@example.org ', code.toUpperCase().replace(/-/g, ' '), '10.12.0.5'), ck = cookieOf(good);
  ok('accounts: email and code sign in (case and spacing forgiven) with a session of their own', good.status === 303 && /=v2\.\d+\.[0-9a-f]{16}\.[0-9a-f]{64}$/.test(ck) && (await famCall(ck, '10.12.0.5')).s === 200);
  ok('accounts: the sign-in page asks for an email once people are listed', /name="email"/.test(await (await W.fetch(new Request(U + '/login'), env, ctx)).text()));
  const imp = await acc({ op: 'import', people: [{ email: 'amal@example.org', name: 'Amal A.' }, { email: 'bashir@example.org', name: 'Bashir', code: 'olive-tree-1986' }, { email: 'nocode@example.org' }, { email: 'bad' }] });
  ok('accounts: a file adds people, keeps the code of a person listed without one, and reports what it skipped', imp.s === 200 && imp.j.people.length === 2 && imp.j.skipped.length === 2 && (await famCall(ck, '10.12.0.6')).s === 200
    && (await signIn('bashir@example.org', 'olive-tree-1986', '10.12.0.6')).status === 303);
  const re = await acc({ op: 'add', email: 'amal@example.org', code: 'a-new-code-2026' });
  ok('accounts: a new code ends that person’s old sessions', re.s === 200 && re.j.code === undefined && (await famCall(ck, '10.12.0.7')).s === 403 && (await signIn('amal@example.org', 'a-new-code-2026', '10.12.0.7')).status === 303);
  const ck2 = cookieOf(await signIn('bashir@example.org', 'olive-tree-1986', '10.12.0.8'));
  await acc({ op: 'remove', email: 'bashir@example.org' });
  ok('accounts: removing a person ends their access at once', (await famCall(ck2, '10.12.0.8')).s === 403 && (await signIn('bashir@example.org', 'olive-tree-1986', '10.12.0.8')).status === 401);
  {
    const off = await acc({ op: 'add', email: 'dalia@example.org', name: 'Dalia' });
    env.RESEND_API_KEY = 'test-key-not-real'; mails.length = 0;
    const sent = await acc({ op: 'add', email: 'dalia@example.org' }), m = mails[0] || {};
    ok('accounts: the code is emailed to the person, and only to them', off.j.mailed === 'off' && sent.j.mailed === 'sent' && mails.length === 1 && m.to.length === 1 && m.to[0] === 'dalia@example.org' && m.text.includes(sent.j.code) && m.text.includes(U + '/login') && /Hello Dalia/.test(m.text));
    ok('accounts: the emailed code signs that person in', (await signIn('dalia@example.org', sent.j.code, '10.12.0.11')).status === 303);
    mailDown = true; const failed = await acc({ op: 'add', email: 'dalia@example.org' }); mailDown = false;
    ok('accounts: when the email cannot be sent the owner is told and still gets the code', failed.s === 200 && /not verified/.test(failed.j.mailed) && !!failed.j.code);
    delete env.RESEND_API_KEY; await acc({ op: 'remove', email: 'dalia@example.org' });
  }
  ok('accounts: a made-up admin token cannot open the list', (await acc({ op: 'list' }, { 'X-Owner-Token': (await api({ passkey: { op: 'challenge' } })).j.challenge }, '10.12.0.9')).s === 401);
  await acc({ op: 'import', people: [], replace: true });
  ok('accounts: with the list emptied the shared password works again', (await acc({ op: 'list' })).j.people.length === 0 && (await login(FAMILY, '10.12.0.10')).status === 303);
}

/* robots.txt: search engines in at the site's own address, AI-training crawlers and every other address out */
{
  const robots = async (host) => (await W.fetch(new Request('https://' + host + '/robots.txt'), env, ctx)).text();
  const own = await robots('tripoli.gordonelnagar.dev'), other = await robots('tripoli-atlas-ai.gsea2020.workers.dev');
  const block = (txt, bot) => { const g = txt.split(/\n\n/).find((x) => new RegExp('^User-agent: ' + bot + '$', 'm').test(x)) || ''; return /^Disallow: \/$/m.test(g); };
  ok('robots: the site address lets search engines read the map and names the sitemap', /User-agent: \*\n[^]*Allow: \/\n/.test(own) && !block(own, '\\*') && /Sitemap: https:\/\/tripoli\.gordonelnagar\.dev\/sitemap\.xml/.test(own) && /Disallow: \/api/.test(own));
  ok('robots: AI-training crawlers are told to stay out, Google search is not', block(own, 'GPTBot') && block(own, 'CCBot') && block(own, 'ClaudeBot') && block(own, 'Google-Extended') && !block(own, 'Googlebot') && /ai-train=no/.test(own));
  ok('robots: any other address of the Worker stays closed to every crawler', other === 'User-agent: *\nDisallow: /\n');
}

/* the claim model in the database: loaded by the owner in parts, read by anyone, never half-visible */
{
  const real = JSON.parse(fs.readFileSync('public/data/model.json', 'utf8')); let file = real;
  const menv = { ...env, DAILY_AI_LIMIT_USD: '1000', ASSETS: { fetch: async (r) => (new URL(r.url).pathname === '/data/model.json' && file ? new Response(JSON.stringify(file)) : new Response('no', { status: 404 })) } };
  const call = async (body, headers = {}, ip = '10.20.0.1') => { const r = await W.fetch(new Request(U + '/api', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: U, 'CF-Connecting-IP': ip, ...headers }, body: JSON.stringify(body) }), menv, ctx); const j = await r.json().catch(() => ({})); while (pending.length) await pending.shift(); return { s: r.status, j }; };
  const count = (t, v) => sql.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE v = ?`).get(v).n, total = (t) => sql.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  const src = real.claims.find((c) => c[3])[3], subj = real.claims[0][1];
  const loadAll = async (skip = -1) => { let part = 0, v, r, calls = 0; do { if (part === skip) part++; r = await call({ owner: true, model: { op: 'load', part, v } }, own); if (r.s !== 200) return r; v = r.j.v; part = r.j.part; calls++; } while (!r.j.done && calls < 100); return r; };

  ok('model: before any load a lookup says it is not ready', (await call({ claims: { source: src } })).j.ready === false && (await call({ claims: { status: true } })).j.ready === false);
  const visitor = await call({ model: { op: 'load', part: 0 } }), family = await call({ model: { op: 'load', part: 0 } }, fam), wrong = await call({ owner: true, model: { op: 'load', part: 0 } }, { 'X-Owner-Code': 'nope' }, '10.20.0.9');
  ok('model: a visitor, a family member and a wrong owner password cannot load it', visitor.s === 403 && !family.j.part && wrong.s === 401 && total('m_claim') === 0, [visitor.s, family.s, wrong.s, total('m_claim')].join(' '));
  const one = await call({ owner: true, model: { op: 'load', part: 0 } }, own);
  ok('model: the owner loads one part per call', one.s === 200 && one.j.part === 1 && one.j.parts === Math.ceil((real.subjects.length + real.sources.length + real.claims.length) / 250) && one.j.done === false && count('m_subject', real.v) === 250);
  ok('model: a load in progress is not shown to readers', (await call({ claims: { subject: subj } })).j.ready === false);
  const bad = await loadAll(3);
  ok('model: a load with a part missing is refused and nothing is switched', bad.s === 400 && /incomplete/.test(bad.j.error) && (await call({ claims: { status: true } })).j.ready === false, JSON.stringify(bad.j).slice(0, 200));
  const done = await loadAll();
  ok('model: a full load ends with every row counted', done.s === 200 && done.j.done === true && count('m_subject', real.v) === real.subjects.length && count('m_source', real.v) === real.sources.length && count('m_claim', real.v) === real.claims.length, JSON.stringify(done.j).slice(0, 200));
  const st = (await call({ claims: { status: true } })).j, ost = (await call({ owner: true, model: { op: 'status' } }, own)).j;
  ok('model: status names the version and the counts', st.ready === true && st.v === real.v && st.counts.claims === real.claims.length && ost.loaded.v === real.v);
  const bySrc = (await call({ claims: { source: src } })).j, want = real.claims.filter((c) => c[3] === src);
  ok('model: the claims resting on a source come back with the entry each is about', bySrc.ready && bySrc.claims.length === want.length && bySrc.claims.every((c) => c.name && c.subject && c.source === src), bySrc.claims && bySrc.claims.length + ' of ' + want.length);
  const bySub = (await call({ claims: { subject: subj } })).j, wantS = real.claims.filter((c) => c[1] === subj);
  ok('model: the claims about an entry come back with their sources', bySub.claims.length === wantS.length && bySub.claims.filter((c) => c.source).every((c) => c.title != null));
  const withP = real.claims.find((c) => c[8]); const gotP = (await call({ claims: { subject: withP[1] } })).j.claims.find((c) => c.id === withP[0]);
  ok('model: a quoted passage with quotes and line breaks survives the load exactly', gotP && gotP.passage === withP[8] && real.claims.some((c) => c[8] && /["'\n]/.test(c[8])));
  const inj = await call({ claims: { source: "x' OR '1'='1" } });
  ok('model: a made-up or hostile source name finds nothing and breaks nothing', inj.s === 200 && inj.j.claims.length === 0 && total('m_claim') === real.claims.length && (await call({ claims: {} })).s === 400);
  ok('model: loading the same version again changes nothing', (await loadAll()).j.done === true && total('m_claim') === real.claims.length && total('m_subject') === real.subjects.length);
  // a new version of the file
  const v2 = { ...real, v: 'a'.repeat(16), claims: real.claims.slice(0, 500) }; file = v2;
  await call({ owner: true, model: { op: 'load', part: 0 } }, own);
  ok('model: while a new version loads, readers keep the old one', (await call({ claims: { status: true } })).j.v === real.v && (await call({ claims: { source: src } })).j.claims.length === want.length);
  file = real; const changed = await call({ owner: true, model: { op: 'load', part: 1, v: v2.v } }, own); file = v2;
  ok('model: if the file changes mid-load the owner is told to start again', changed.s === 400 && /Start again/.test(changed.j.error));
  const d2 = await loadAll();
  ok('model: when the new version is complete readers switch and the old rows are removed', d2.j.done && (await call({ claims: { status: true } })).j.v === v2.v && count('m_claim', real.v) === 0 && total('m_claim') === 500 && total('m_subject') === real.subjects.length);
  file = { v: 'zz', subjects: [] }; const broken = await call({ owner: true, model: { op: 'load', part: 0 } }, own); file = null; const missing = await call({ owner: true, model: { op: 'load', part: 0 } }, own);
  ok('model: a damaged or missing file is refused and the version in use stays', broken.s === 400 && missing.s === 400 && (await call({ claims: { status: true } })).j.v === v2.v);
  file = real; await loadAll();
  let last; for (let i = 0; i < 45; i++) last = await call({ claims: { status: true } }, {}, '10.20.5.5');
  ok('model: lookups are limited per address', last.s === 429 && (await call({ claims: { status: true } }, {}, '10.20.5.6')).s === 200);
  const before = aiCalls; await call({ claims: { source: src } }, fam, '10.20.0.3');
  ok('model: a lookup never reaches the paid AI', aiCalls === before);
  // through the relay (the public address has no database of its own)
  const K = 'k'.repeat(40), OLD = 'https://old-worker.test', NEWU = 'https://tripoli.example', prevFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => (String(u).startsWith(OLD) ? W.fetch(new Request(String(u), o), { ...menv, RELAY_KEY: K }, ctx) : prevFetch(u, o));
  const rr = await W.fetch(new Request(NEWU + '/api', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: NEWU, 'CF-Connecting-IP': '10.20.7.7' }, body: JSON.stringify({ claims: { source: src } }) }), { RELAY_TO: OLD, RELAY_KEY: K, ASSETS: { fetch: async () => new Response('site file') } }, ctx);
  const rj = await rr.json().catch(() => ({})); while (pending.length) await pending.shift(); globalThis.fetch = prevFetch;
  ok('model: a lookup from the public address is answered through the relay', rr.status === 200 && rj.ready === true && rj.claims.length === want.length, rr.status + ' ' + JSON.stringify(rj).slice(0, 120));
}

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
