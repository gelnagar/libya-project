// Checks the run record the shared downloader leaves behind (scripts/lib/fetcher.mjs): counts only, no addresses, no text,
// nothing written when a script fetched nothing.
//   node scripts/test-runlog.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runs-')), F = path.resolve('scripts/lib/fetcher.mjs');
const node = (code, env = {}) => execFileSync('node', ['--input-type=module', '-e', code], { env: { ...process.env, ATLAS_RUNS_DIR: dir + '/out', ...env }, stdio: 'pipe' }).toString();
const body = `import { loadDocs, saveDocs, stats, record } from ${JSON.stringify(F)};
const f = ${JSON.stringify(dir + '/docs.jsonl.gz')}; const m = loadDocs(f);
m.set('a' + m.size, record({ id: 'a' + m.size, src: 't', title: 'T', url: 'https://example.org/secret-path', text: 'the words of the document' })); saveDocs(f, m);`;
node(body); ok('a script that fetched nothing leaves no record', !fs.existsSync(dir + '/out'));
node(body + 'stats.requests = 3; stats.failed = 1;');
const file = dir + '/out/[eval1].json', any = fs.existsSync(dir + '/out') ? fs.readdirSync(dir + '/out') : [];
ok('a script that fetched leaves one record', any.length === 1);
const raw = any.length ? fs.readFileSync(dir + '/out/' + any[0], 'utf8') : '{}', j = JSON.parse(raw);
ok('the record counts requests and failures', j.last && j.last.requests === 3 && j.last.failed === 1 && j.last.exit === 0);
ok('the record says how many documents were added', j.last && Object.values(j.last.stores)[0].before === 1 && Object.values(j.last.stores)[0].added === 1);
ok('the record holds no address and no text', !/example\.org|secret-path|words of the document/.test(raw));
node(body + 'stats.requests = 2;'); const j2 = JSON.parse(fs.readFileSync(dir + '/out/' + any[0], 'utf8'));
ok('earlier runs are kept as history', j2.history.length === 2 && j2.last.requests === 2);
node(body + 'stats.requests = 2;', { ATLAS_NO_RUNLOG: '1' }); ok('ATLAS_NO_RUNLOG switches it off', JSON.parse(fs.readFileSync(dir + '/out/' + any[0], 'utf8')).history.length === 2);
fs.rmSync(dir, { recursive: true, force: true });
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
