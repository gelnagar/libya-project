/* Sets the theme before first paint, so the page never flashes the wrong one. */
(function () {
  var t = 'light';
  try { if (JSON.parse(localStorage.getItem('atlas.theme')) === 'dark') t = 'dark'; } catch (e) {}
  var d = document.documentElement;
  d.setAttribute('data-theme', t);
  if (t === 'dark') d.classList.add('dark');
})();

/* The old public copy (GitHub Pages, the link printed on the resume) forwards to the site's own address, keeping the page and
   the shared view. It forwards only after a picture from the new address has loaded: if that address is ever down or not yet
   connected, the old link keeps showing the map. Do not unpublish GitHub Pages or rename the repository. */
(function () {
  var NEW = 'https://tripoli.gordonelnagar.dev', OLD = /^(gordonelnagar\.dev|gelnagar\.github\.io)$/, BASE = '/libya-project/public/';
  if (!OLD.test(location.hostname) || location.pathname.indexOf(BASE) !== 0) return;
  var page = location.pathname.slice(BASE.length);
  if (page === 'index.html') page = '';
  var probe = new Image();
  probe.onload = function () { location.replace(NEW + '/' + page + location.search + location.hash); };
  probe.src = NEW + '/favicon-32.png?moved=' + Date.now();
})();
