/* What the old addresses do.
     gordonelnagar.dev/libya-project/…  and  gelnagar.github.io/libya-project/…  (GitHub Pages; one is printed on a sent resume):
       a visitor arriving from outside the personal site (the resume, an email, a search) sees a notice pointing to the projects
       page, and is taken there after a few seconds. A visitor who clicked through from the personal site itself, or who moves
       between the map's own pages, gets the map (forwarded to the new address once that answers).
     tripoli-atlas-ai.gsea2020.workers.dev/…  (the Worker's first address): forwarded to the new address once that answers.
   Forwarding to the new address waits for a picture from it to load, so if it is down the old address keeps showing the map.
   Do not unpublish GitHub Pages or rename the repository. Every page loads this file, as do the sign-in page (worker.js) and
   the repository's own index.html and 404.html. Checked by scripts/test-redirect.mjs. */
(function () {
  var NEW = 'https://tripoli.gordonelnagar.dev', PROJECTS = 'https://gordonelnagar.dev/projects.html', WAIT = 8;
  var host = location.hostname, path = location.pathname, to, OWN = /^(gordonelnagar\.dev|gelnagar\.github\.io)$/;
  if (OWN.test(host)) {
    if (path !== '/libya-project' && path.indexOf('/libya-project/') !== 0) return;
    var from = ''; try { from = new URL(document.referrer).hostname; } catch (e) {}
    var stay = false; try { stay = sessionStorage.getItem('atlas-stay') === '1'; } catch (e) {}
    if (!OWN.test(from) && !stay) return notice();
    to = path.indexOf('/libya-project/public/') === 0 ? path.slice('/libya-project/public'.length) : '/';
  } else if (host === 'tripoli-atlas-ai.gsea2020.workers.dev') to = path;
  else return;
  to = to.replace(/\/index(\.html)?$/, '/');
  var probe = new Image();
  probe.onload = function () { location.replace(NEW + to + location.search + location.hash); };
  probe.src = NEW + '/favicon-32.png?moved=' + Date.now();

  function notice() {
    var timer = setTimeout(function () { location.replace(PROJECTS); }, WAIT * 1000);
    function show() {
      var box = document.createElement('div');
      box.id = 'moved-notice';
      box.setAttribute('role', 'alertdialog');
      box.setAttribute('aria-labelledby', 'moved-title');
      box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;' +
        'background:#0e1116;color:#e8e6e1;font:16px/1.5 Georgia,"Times New Roman",serif';
      box.innerHTML =
        '<div style="max-width:30rem;text-align:center">' +
        '<p style="margin:0 0 .4rem;font:600 12px/1 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#a39e93">Tripoli: Open Source</p>' +
        '<h1 id="moved-title" style="margin:0 0 1rem;font-size:1.5rem;font-weight:normal">This map has moved.</h1>' +
        '<p style="margin:0 0 1.5rem">Go to Gordon’s projects page to find this updated.</p>' +
        '<a id="moved-go" href="' + PROJECTS + '" style="display:inline-block;padding:.6rem 1.2rem;border:1px solid #e8e6e1;border-radius:4px;color:#0e1116;background:#e8e6e1;text-decoration:none;font:600 15px/1.2 system-ui,sans-serif">Go to the projects page</a>' +
        '<p id="moved-count" style="margin:1rem 0 0;font:13px/1.4 system-ui,sans-serif;color:#a39e93">Taking you there in ' + WAIT + ' seconds.</p>' +
        '<p style="margin:.5rem 0 0;font:13px/1.4 system-ui,sans-serif"><a id="moved-stay" href="#" style="color:#a39e93">Open the archived map here instead</a></p>' +
        '</div>';
      document.body.appendChild(box);
      document.documentElement.style.overflow = 'hidden';
      var left = WAIT, count = document.getElementById('moved-count');
      var tick = setInterval(function () { left--; if (left > 0) count.textContent = 'Taking you there in ' + left + ' second' + (left === 1 ? '' : 's') + '.'; else clearInterval(tick); }, 1000);
      document.getElementById('moved-stay').onclick = function (e) {
        e.preventDefault(); clearTimeout(timer); clearInterval(tick);
        try { sessionStorage.setItem('atlas-stay', '1'); } catch (x) {}
        box.remove(); document.documentElement.style.overflow = '';
      };
      document.getElementById('moved-go').focus();
    }
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }
})();
