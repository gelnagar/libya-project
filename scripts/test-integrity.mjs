// Proves that a code change left the research untouched.   node scripts/test-integrity.mjs [git-ref]   (default origin/main)
// 1. every protected file (archive, data, maps, place pages, fonts, pictures, vendored libraries) is byte-for-byte the same as
//    in the reference commit, with none added or removed;
// 2. the data scripts, run in the order index.html loads them, give the same globals with the same records in the same order.
// Writes nothing. A deliberate data change is published separately and is expected to fail here: name the new reference.
import fs from 'node:fs'; import vm from 'node:vm'; import { execFileSync } from 'node:child_process';
const args = process.argv.slice(2), ref = args.find((a) => !a.startsWith('--')) || 'origin/main'; let pass = 0, fail = 0;
// --expect=path,path  files a named, owner-approved data change is known to touch (a prefix ending in / covers a folder). They are
// listed in the output instead of failing; everything else must still be identical.
const EXPECT = (args.find((a) => a.startsWith('--expect=')) || '').slice(9).split(',').filter(Boolean), expected = (f) => EXPECT.some((e) => f === e || (e.endsWith('/') && f.startsWith(e)));
const ok = (c, what, extra = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + what + (c || !extra ? '' : '  ' + extra)); };
const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=false', ...a], { encoding: 'utf8', maxBuffer: 1 << 30 });
const PROTECTED = ['archive', 'public/data', 'public/maps', 'public/place', 'public/fonts', 'public/img', 'public/vendor', 'public/sitemap.xml'];

const changedAll = git('diff', '--name-status', ref, '--', ...PROTECTED).split('\n').filter(Boolean), changed = changedAll.filter((l) => !expected(l.split('\t').pop()));
if (EXPECT.length) console.log('NOTE  expected to differ (approved data change): ' + (Object.entries(changedAll.filter((l) => expected(l.split('\t').pop())).map((l) => l.split('\t').pop()).reduce((o, f) => { const e = EXPECT.find((e) => f === e || (e.endsWith('/') && f.startsWith(e))); o[e] = (o[e] || 0) + 1; return o; }, {})).map(([e, n]) => e + (e.endsWith('/') ? ' (' + n + ' files)' : '')).join(', ') || 'none did'));
const untracked = git('ls-files', '--others', '--exclude-standard', '--', ...PROTECTED).split('\n').filter(Boolean);
ok(!changed.length, `protected files identical to ${ref} (${git('ls-files', '--', ...PROTECTED).split('\n').filter(Boolean).length} files)`, changed.slice(0, 8).join('; '));
ok(!untracked.length, 'no new file inside a protected folder', untracked.slice(0, 8).join('; '));

const order = (html) => [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1].replace(/\?.*$/, ''));
function load(read) {
  const w = {}; w.window = w; w.self = w; vm.createContext(w); const list = order(read('public/index.html')).filter((s) => /^data\//.test(s));
  for (const s of list) { try { vm.runInContext(read('public/' + s), w, { timeout: 20000 }); } catch (e) { /* a data file that needs the page is compared by bytes above */ } }
  const out = {}; for (const k of Object.keys(w)) if (/^ATLAS_/.test(k)) { try { out[k] = JSON.stringify(w[k]); } catch { out[k] = '[not serialisable]'; } }
  return { list, out };
}
const now = load((f) => fs.readFileSync(f, 'utf8')), was = load((f) => git('show', ref + ':' + f));
ok(JSON.stringify(now.list) === JSON.stringify(was.list), `data scripts load in the same order (${now.list.length})`, 'now: ' + now.list.filter((x, i) => x !== was.list[i]).slice(0, 4).join(', '));
const keys = [...new Set([...Object.keys(now.out), ...Object.keys(was.out)])].sort(), diff = keys.filter((k) => now.out[k] !== was.out[k] && !(k === 'ATLAS_GRADES' && expected('public/data/grades.js')));
ok(!diff.length, `${keys.length} data globals equal, records and order included`, diff.join(', '));
const ids = (j) => { try { const v = JSON.parse(j); return Array.isArray(v) ? v.map((x) => x && (x.id || x.i || x.name)).join('\n') : ''; } catch { return ''; } };
for (const k of ['ATLAS_SITES', 'ATLAS_OFFMAP', 'ATLAS_UNPLACED']) if (was.out[k]) ok(ids(now.out[k]) === ids(was.out[k]), `${k}: ${JSON.parse(now.out[k] || '[]').length} entries, same ids in the same order`);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
