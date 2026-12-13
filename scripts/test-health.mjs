// Checks the owner's health card (public/health.js): a line is "Fine" only when there is data saying so.
//   node scripts/test-health.mjs
import fs from 'node:fs'; import vm from 'node:vm';
const w = {}; vm.runInNewContext(fs.readFileSync('public/health.js', 'utf8'), { window: w, Date, Promise, fetch: () => Promise.reject(new Error('no network in tests')), document: {} });
const H = w.ATLAS_HEALTH; let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n); };
const now = Date.parse('2026-12-13T12:00:00Z'), day = 86400000, iso = (d) => new Date(now - d * day).toISOString();
const st = (rows, what) => (rows.find((r) => r.what.startsWith(what)) || {}).state;
// nothing could be read
let r = H.rows({}, now);
ok('with no data at all, no line says Fine', r.length >= 5 && r.every((x) => x.state !== 'ok'));
ok('with no data the summary does not say everything works', !/Everything is working/.test(H.summary(r)));
// all good
const run = (name, d, conclusion = 'success', status = 'completed') => ({ name, created_at: iso(d), conclusion, status, html_url: 'https://github.com/x' });
const good = { runs: [run('Find declassified satellite frames', 0), run('Refresh OpenStreetMap data', 12), run('Save Tripoli buildings', 10), run('Find declassified satellite frames', 1, 'failure')],
  checks: { at: iso(1), runs: [{ name: 'Workers Builds: libya-project', status: 'completed', conclusion: 'success' }, { name: 'Workers Builds: tripoli-atlas-ai', status: 'completed', conclusion: 'success' }] },
  records: [{ last: { script: 'collect-cables', at: iso(3), requests: 40, failed: 0, exit: 0, stores: { a: { added: 12 } } } }], backup: { at: iso(5), files: 1234, where: 'an encrypted file' }, email: { ts: now - day, ok: 1 }, emailSetUp: true };
good.model = { expected: { v: 'aaaa', counts: { subjects: 8, sources: 7, claims: 13 } }, loaded: { v: 'aaaa', counts: { subjects: 8, sources: 7, claims: 13 }, at: now - day } };
r = H.rows(good, now);
ok('all good: every line is Fine', r.every((x) => x.state === 'ok')); ok('all good: summary', H.summary(r) === 'Everything is working');
ok('only the newest run of a job counts', st(r, 'Find declassified') === 'ok');
ok('the collector line gives the new documents', /12 new documents/.test(r.find((x) => /collect-cables/.test(x.what)).detail));
ok('a collector with no counted store does not claim "0 new documents"', !/new documents/.test(H.rows({ ...good, records: [{ last: { script: 'collect-gov', at: iso(1), requests: 9, failed: 0, exit: 0, stores: {} } }] }, now).find((x) => /collect-gov/.test(x.what)).detail));
// failures
const bad = JSON.parse(JSON.stringify(good));
bad.runs.unshift(run('Haiku extraction (CREST/JPRS)', 0, 'failure')); bad.runs = bad.runs.filter((x) => x.name !== 'Refresh OpenStreetMap data').concat([run('Refresh OpenStreetMap data', 60)]);
bad.checks.runs[0].conclusion = 'failure'; bad.backup = null; bad.email = { ts: now - day, ok: 0, info: 'domain not verified' }; bad.records[0].last.exit = 1;
r = H.rows(bad, now);
ok('a failed job is Broken', st(r, 'Haiku extraction') === 'bad');
ok('a timetabled job that has not run in time is flagged', st(r, 'Refresh OpenStreetMap') === 'warn');
ok('a failed deploy is Broken and says the old version is still shown', st(r, 'Last update') === 'bad' && /version before/.test(r.find((x) => x.what.startsWith('Last update')).detail));
ok('no backup is Broken', st(r, 'Backup') === 'bad');
ok('a failed email is Broken and gives the reason', st(r, 'Emails') === 'bad' && /domain not verified/.test(r.find((x) => x.what.startsWith('Emails')).detail));
ok('a collector that stopped with an error is Broken', st(r, 'Collector') === 'bad');
ok('the summary counts what needs the owner', /^5 things need you/.test(H.summary(r)));
// partial knowledge
r = H.rows({ ...good, backup: undefined, records: [], email: null, checks: { at: iso(0), runs: [] } }, now);
ok('an unreadable backup record is Not known, not Fine', st(r, 'Backup') === 'unknown');
ok('email set up but never sent is Not known', st(r, 'Emails') === 'unknown');
ok('no deploy result is Not known', st(r, 'Last update') === 'unknown');
ok('one Cloudflare deploy missing is Not known, not Fine', st(H.rows({ ...good, checks: { at: iso(0), runs: [good.checks.runs[0]] } }, now), 'Last update') === 'unknown');
ok('email not set up is Broken', st(H.rows({ ...good, emailSetUp: false, email: null }, now), 'Emails') === 'bad');
ok('an old backup is flagged', st(H.rows({ ...good, backup: { at: iso(60), files: 3 } }, now), 'Backup') === 'warn');
ok('a missing timetabled job is flagged', H.rows({ ...good, runs: [] }, now).filter((x) => x.state === 'warn').length === 3);
// the claim database line
const exp = { v: 'aaaa', counts: { subjects: 8, sources: 7, claims: 13 } }, md = (m) => H.rows({ ...good, model: m }, now).find((x) => x.what === 'Claim database');
ok('claim database: unreadable is Not known', md(undefined).state === 'unknown' && md(null).state === 'unknown');
ok('claim database: not loaded is flagged and offers the load', md({ expected: exp, loaded: null }).state === 'warn' && md({ expected: exp, loaded: null }).action === 'model');
ok('claim database: an older version is flagged', md({ expected: exp, loaded: { v: 'bbbb', counts: exp.counts, at: now - day } }).state === 'warn');
ok('claim database: same version and same counts is Fine', md({ expected: exp, loaded: { ...exp, at: now - day } }).state === 'ok');
ok('claim database: same version with different counts is Broken', md({ expected: exp, loaded: { v: 'aaaa', counts: { ...exp.counts, claims: 12 }, at: now } }).state === 'bad');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
