// The old GitHub Pages address must forward to the site's own address, and must keep working if that address is down.
//   node scripts/test-redirect.mjs
import fs from 'node:fs'; import vm from 'node:vm';
const code = fs.readFileSync('public/moved.js', 'utf8');
let pass = 0, fail = 0; const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra && !cond ? '   ' + extra : '')); };
const OWN_SITE = 'https://gordonelnagar.dev/';
function run(url, newIsUp, referrer = OWN_SITE, stay = false) {
  const u = new URL(url), went = []; let probe = null, notice = null; const timers = [];
  const location = { hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash, replace: (to) => went.push(to) };
  class Image { set src(v) { probe = v; if (newIsUp) this.onload(); else if (this.onerror) this.onerror(); } }
  const els = {}, el = () => ({ style: {}, textContent: '', focus() {}, remove() {} });
  const body = { appendChild: (b) => { notice = b.innerHTML; for (const id of ['moved-count', 'moved-stay', 'moved-go']) els[id] = el(); } };
  const root = { setAttribute() {}, classList: { add() {} }, style: {} };
  const document = { documentElement: root, body, referrer, createElement: () => ({ ...el(), setAttribute() {} }), getElementById: (id) => els[id], addEventListener() {} };
  vm.runInNewContext(code, { location, Image, Date, JSON, URL, document, localStorage: { getItem: () => null },
    sessionStorage: { getItem: () => (stay ? '1' : null), setItem() {} }, setTimeout: (f, ms) => timers.push([f, ms]), clearTimeout() {}, setInterval: () => 0, clearInterval() {} });
  for (const [f] of timers) f();
  return { to: went[0] || null, probe, notice, wait: timers[0]?.[1] };
}
const N = 'https://tripoli.gordonelnagar.dev/', P = 'https://gordonelnagar.dev/projects.html';
// visitors from outside the personal site (the resume link carries no referrer) see the notice, then the projects page
for (const [name, from, ref] of [
  ['resume link on github.io, no referrer', 'https://gelnagar.github.io/libya-project/public/', ''],
  ['resume link after GitHub sends it on, no referrer', 'https://gordonelnagar.dev/libya-project/public/', ''],
  ['a shared pin link from an email', 'https://gordonelnagar.dev/libya-project/public/#p=sidi-salem', 'https://mail.google.com/'],
  ['the project root from a search', 'https://gordonelnagar.dev/libya-project/', 'https://www.google.com/'],
  ['an old subfolder', 'https://gordonelnagar.dev/libya-project/some/old/folder', ''],
]) {
  for (const up of [true, false]) {
    const r = run(from, up, ref);
    ok(name + (up ? '' : ' (new address down)') + ': notice, then the projects page', r.to === P && r.probe === null && /Go to Gordon’s projects page to find this updated\./.test(r.notice || '') && r.wait >= 5000, JSON.stringify(r).slice(0, 200));
  }
}
const stayed = run('https://gordonelnagar.dev/libya-project/public/', false, '', true);
ok('"open the archived map here" keeps the visitor on the map', stayed.to === null && stayed.notice === null);
const cases = [
  ['clicked from the personal site: the map, on the new address', 'https://gordonelnagar.dev/libya-project/public/', N],
  ['clicked from the personal site (github.io)', 'https://gelnagar.github.io/libya-project/public/', N],
  ['index.html', 'https://gordonelnagar.dev/libya-project/public/index.html', N],
  ['a shared view keeps its place', 'https://gordonelnagar.dev/libya-project/public/#v=32.85,13.19,12', N + '#v=32.85,13.19,12'],
  ['a shared pin and query are kept', 'https://gordonelnagar.dev/libya-project/public/index.html?a=1#p=sidi-salem', N + '?a=1#p=sidi-salem'],
  ['the project root', 'https://gordonelnagar.dev/libya-project/', N],
  ['the project root without a slash', 'https://gelnagar.github.io/libya-project', N],
  ['any other subfolder', 'https://gordonelnagar.dev/libya-project/some/old/folder', N],
  ['the workers.dev address', 'https://tripoli-atlas-ai.gsea2020.workers.dev/#p=sidi-salem', N + '#p=sidi-salem'],
  ['a workers.dev inner page', 'https://tripoli-atlas-ai.gsea2020.workers.dev/corrections', N + 'corrections'],
  ['the workers.dev sign-in page', 'https://tripoli-atlas-ai.gsea2020.workers.dev/login', N + 'login'],
  ['an inner page goes to the same page', 'https://gordonelnagar.dev/libya-project/public/corrections.html', N + 'corrections.html'],
];
for (const [name, from, want] of cases) { const r = run(from, true); ok(name, r.to === want, 'went to ' + r.to); }
const down = run('https://gordonelnagar.dev/libya-project/public/', false);
ok('if the new address is down, the old link stays on the old copy', down.to === null && !!down.probe);
for (const url of [N, 'http://localhost:8765/index.html', 'https://gordonelnagar.dev/', 'https://gordonelnagar.dev/projects.html', 'https://gordonelnagar.dev/libya-projects/', 'https://abc123-tripoli-atlas-ai.gsea2020.workers.dev/', 'https://notgordonelnagar.dev/libya-project/public/']) {
  const r = run(url, true); ok('no forwarding from ' + url, r.to === null && r.probe === null);
}
// map squares: only the address that has the cached route may use it; anywhere else a '/tile/' address is a blank map
const line = fs.readFileSync('public/app.js', 'utf8').match(/var OSM_BASE = [^;]+;/)[0];
for (const [host, want] of [['tripoli.gordonelnagar.dev', '/tile/'], ['gordonelnagar.dev', 'osm'], ['gelnagar.github.io', 'osm'], ['tripoli-atlas-ai.gsea2020.workers.dev', 'osm'], ['localhost', 'osm']]) {
  const got = vm.runInNewContext(line + ' OSM_BASE', { location: { hostname: host, protocol: 'https:' } });
  ok('map squares on ' + host, want === 'osm' ? got === 'https://tile.openstreetmap.org/' : got === want, got);
}
// every page that can be opened on an old address loads the redirect
for (const f of [...fs.readdirSync('public').filter((n) => n.endsWith('.html')).map((n) => 'public/' + n), 'index.html', '404.html', 'worker/worker.js']) ok(f + ' loads the redirect', /<script src="[^"]*moved\.js"><\/script>/.test(fs.readFileSync(f, 'utf8')));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
