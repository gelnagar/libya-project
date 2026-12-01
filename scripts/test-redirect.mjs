// The old GitHub Pages address must forward to the site's own address, and must keep working if that address is down.
//   node scripts/test-redirect.mjs
import fs from 'node:fs'; import vm from 'node:vm';
const code = fs.readFileSync('public/moved.js', 'utf8');
let pass = 0, fail = 0; const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra && !cond ? '   ' + extra : '')); };
function run(url, newIsUp) {
  const u = new URL(url), went = []; let probe = null;
  const location = { hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash, replace: (to) => went.push(to) };
  class Image { set src(v) { probe = v; if (newIsUp) this.onload(); else if (this.onerror) this.onerror(); } }
  const root = { setAttribute() {}, classList: { add() {} } };
  vm.runInNewContext(code, { location, Image, Date, JSON, localStorage: { getItem: () => null }, document: { documentElement: root } });
  return { to: went[0] || null, probe };
}
const N = 'https://tripoli.gordonelnagar.dev/';
const cases = [
  ['the resume link, after GitHub sends it to the personal domain', 'https://gordonelnagar.dev/libya-project/public/', N],
  ['the resume link on github.io', 'https://gelnagar.github.io/libya-project/public/', N],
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
