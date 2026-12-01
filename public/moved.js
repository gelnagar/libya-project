/* Old addresses forward to the site's own address, keeping the page, query and shared view:
     gordonelnagar.dev/libya-project/…  and  gelnagar.github.io/libya-project/…  (GitHub Pages; one is printed on a sent resume)
     tripoli-atlas-ai.gsea2020.workers.dev/…  (the Worker's first address)
   They forward only after a picture from the new address has loaded: if that address is ever down or not yet connected, the old
   address keeps showing the map. Do not unpublish GitHub Pages or rename the repository. Every page loads this file, as do the
   sign-in page (worker.js) and the repository's own index.html and 404.html. Checked by scripts/test-redirect.mjs. */
(function () {
  var NEW = 'https://tripoli.gordonelnagar.dev', host = location.hostname, path = location.pathname, to;
  if (/^(gordonelnagar\.dev|gelnagar\.github\.io)$/.test(host)) {
    if (path !== '/libya-project' && path.indexOf('/libya-project/') !== 0) return;
    to = path.indexOf('/libya-project/public/') === 0 ? path.slice('/libya-project/public'.length) : '/';
  } else if (host === 'tripoli-atlas-ai.gsea2020.workers.dev') to = path;
  else return;
  to = to.replace(/\/index(\.html)?$/, '/');
  var probe = new Image();
  probe.onload = function () { location.replace(NEW + to + location.search + location.hash); };
  probe.src = NEW + '/favicon-32.png?moved=' + Date.now();
})();
