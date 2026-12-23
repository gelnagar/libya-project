// scripts/test-docs.mjs (run from the repository root: node scripts/test-docs.mjs)
// Proves: every record the page offers "Read full text" for has a file; no restricted record has one; nothing stray is
// published; records.js is the committed one. Reads only local files; no network.
// Paths can be overridden for a dry run: RECORDS=<records.js> DOCS=<docs dir> INDEX=<docs-index.json> HOLD=<held list>
import fs from 'node:fs'; import vm from 'node:vm'; import crypto from 'node:crypto'; import { execSync } from 'node:child_process';
const P = { rec: process.env.RECORDS || 'public/data/records.js', docs: process.env.DOCS || 'public/data/docs', idx: process.env.INDEX || 'public/data/docs-index.json', hold: process.env.HOLD || 'archive/docs-held.json' };
let fail = 0; const ok = (name, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond || !extra ? '' : ' :: ' + extra)); if (!cond) fail++; };
const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(P.rec, 'utf8'), ctx); const R = ctx.window.ATLAS_RECORDS;
const byId = new Map(R.map((r) => [r.i, r]));
const index = JSON.parse(fs.readFileSync(P.idx, 'utf8')); const listed = new Set(index.ids);
const held = new Set(JSON.parse(fs.readFileSync(P.hold, 'utf8')).ids);
const files = new Set(fs.readdirSync(P.docs).filter((f) => f.endsWith('.txt')).map((f) => f.slice(0, -4)));
const OPEN = new Set(['public-domain', 'cc-by-sa', 'cc-by']);
const speech = (id) => id.startsWith('speech-'); // review-export.mjs writes these; they have no archive record
ok('records.js holds 4,290 records with unique ids', R.length === 4290 && byId.size === 4290, R.length + '/' + byId.size);
if (!process.env.RECORDS) { let clean = false; try { clean = execSync('git status --porcelain -- ' + P.rec).toString().trim() === ''; } catch {} ok('records.js is unchanged from the commit', clean); }
if (process.env.RECORDS_SHA256) ok('records.js matches the expected checksum', crypto.createHash('sha256').update(fs.readFileSync(P.rec)).digest('hex') === process.env.RECORDS_SHA256);
const a = [...listed].filter((i) => !files.has(i)); ok('every listed id has a file (the button never leads to a missing text)', !a.length, a.slice(0, 5).join(', '));
const b = [...files].filter((i) => !listed.has(i) && !speech(i)); ok('every file is listed (nothing published by accident)', !b.length, b.slice(0, 5).join(', '));
const c = [...listed].filter((i) => !byId.has(i)); ok('every listed id is an archive record', !c.length, c.slice(0, 5).join(', '));
const d = [...listed].filter((i) => byId.has(i) && !(byId.get(i).f && OPEN.has(byId.get(i).r))); ok('no link-only, excerpt or private record has a text', !d.length, d.slice(0, 5).join(', '));
const e = R.filter((r) => !OPEN.has(r.r) && files.has(r.i)).map((r) => r.i); ok('no file exists for a record whose rights are not open', !e.length, e.slice(0, 5).join(', '));
const f = [...held].filter((i) => files.has(i) || listed.has(i)); ok('no held-back text (press articles in CIA files) is published', !f.length, f.slice(0, 5).join(', '));
const g = R.filter((r) => r.f && !listed.has(r.i) && !held.has(r.i)).map((r) => r.i); ok('every record marked full-text is either published or on the held list with a reason', !g.length, g.length + ' e.g. ' + g.slice(0, 5).join(', '));
const hh = R.filter((r) => (held.has(r.i) || !listed.has(r.i)) && !(r.m && (r.u || r.a))).map((r) => r.i); ok('every record without a published text keeps a summary and a source link', !hh.length, hh.slice(0, 5).join(', '));
const big = [...files].filter((i) => fs.statSync(P.docs + '/' + i + '.txt').size > 25 * 1024 * 1024); ok('no file is over Cloudflare\'s 25 MiB', !big.length);
ok('listed count matches the index', index.n === index.ids.length && index.ids.length === listed.size);
console.log(fail ? fail + ' FAIL' : '0 FAIL', '| records', R.length, 'published texts', listed.size, 'held', held.size);
process.exit(fail ? 1 : 0);
