/* Health card on the owner's board (stats.html): is everything still working? Each line has a real source, read when the
   board opens: GitHub's public record of the automatic jobs and of the last update to the site, the run records collectors
   leave in archive/runs, the backup marker archive/backup.json, and the Worker's own log of emails. A line with no data says
   "not known" and is never shown as fine. Nothing here is secret: the repository is public and no sign-in is sent to GitHub. */
(function () {
  'use strict';
  var REPO = 'gelnagar/libya-project', API = 'https://api.github.com/repos/' + REPO, RAW = 'https://raw.githubusercontent.com/' + REPO + '/main/';
  var DAY = 86400000;
  // jobs that run on a timetable, and how many days may pass before a missing run is worth a look
  var EVERY = { 'Find declassified satellite frames': 3, 'Refresh OpenStreetMap data': 40, 'Save Tripoli buildings': 40 };
  function ago(t, now) { var d = Math.floor((now - t) / DAY); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; }
  function row(state, what, detail, link) { return { state: state, what: what, detail: detail, link: link || '' }; }

  /** d: { runs, checks, records, backup, email, emailSetUp, errors }. Any part may be missing: that line then reads "not known". */
  function rows(d, now) {
    var out = []; d = d || {};
    // 1. the last update to the site
    if (!d.checks) out.push(row('unknown', 'Last update to the site', 'Not known: GitHub did not answer.'));
    else {
      var cs = d.checks.runs || [], failed = cs.filter(function (c) { return c.conclusion && !/^(success|neutral|skipped)$/.test(c.conclusion); }), going = cs.filter(function (c) { return c.status !== 'completed'; });
      var when = d.checks.at ? ago(Date.parse(d.checks.at), now) : '';
      out.push(!cs.length ? row('unknown', 'Last update to the site', 'Not known: no deploy result is recorded for the latest change' + (when ? ' (' + when + ')' : '') + '.')
        : failed.length ? row('bad', 'Last update to the site', 'Failed to go live (' + failed.map(function (c) { return c.name; }).join(', ') + '), ' + when + '. The site still shows the version before it.', failed[0].html_url)
        : going.length ? row('warn', 'Last update to the site', 'Going live now (' + when + ').')
        : cs.filter(function (c) { return /^Workers Builds/.test(c.name); }).length < 2 ? row('unknown', 'Last update to the site', 'Not known for certain: the latest change (' + when + ') shows fewer than the two Cloudflare deploys.')
        : row('ok', 'Last update to the site', 'Went live on both Cloudflare addresses, ' + when + '.'));
    }
    // 2. automatic jobs
    if (!d.runs) out.push(row('unknown', 'Automatic jobs', 'Not known: GitHub did not answer.'));
    else {
      var latest = {}; d.runs.forEach(function (r) { if (!latest[r.name] || Date.parse(r.created_at) > Date.parse(latest[r.name].created_at)) latest[r.name] = r; });
      Object.keys(EVERY).forEach(function (n) { if (!latest[n]) out.push(row('warn', n, 'No run in GitHub’s recent record; it should run every ' + EVERY[n] + ' days or sooner.')); });
      Object.keys(latest).sort().forEach(function (n) {
        var r = latest[n], t = Date.parse(r.created_at), w = ago(t, now);
        if (r.status !== 'completed') out.push(row('warn', n, 'Running now.', r.html_url));
        else if (r.conclusion === 'failure' || r.conclusion === 'timed_out' || r.conclusion === 'startup_failure') out.push(row('bad', n, 'The last run failed, ' + w + '.', r.html_url));
        else if (r.conclusion !== 'success') out.push(row('warn', n, 'The last run ended as “' + r.conclusion + '”, ' + w + '.', r.html_url));
        else if (EVERY[n] && now - t > EVERY[n] * DAY) out.push(row('warn', n, 'Last ran ' + w + '; it should run every ' + EVERY[n] + ' days or sooner.', r.html_url));
        else out.push(row('ok', n, 'Last ran ' + w + ' and finished.', r.html_url));
      });
    }
    // 3. collections run by hand
    if (d.records == null) out.push(row('unknown', 'Collections run by hand', 'Not known: the run records could not be read.'));
    else if (!d.records.length) out.push(row('unknown', 'Collections run by hand', 'No run recorded yet. The next time a collector runs it leaves a record here.'));
    else d.records.forEach(function (x) {
      var r = x.last || {}, added = Object.keys(r.stores || {}).reduce(function (a, k) { return a + (r.stores[k].added || 0); }, 0), w = r.at ? ago(Date.parse(r.at), now) : 'at an unknown time';
      var counted = Object.keys(r.stores || {}).some(function (k) { return r.stores[k].added != null; });
      var text = 'Last ran ' + w + ': ' + (r.requests || 0) + ' requests' + (counted ? ', ' + added + ' new documents' : '') + (r.failed ? ', ' + r.failed + ' failed' : '') + '.';
      out.push(row(r.exit ? 'bad' : r.failed ? 'warn' : 'ok', 'Collector: ' + (r.script || '?'), r.exit ? 'Stopped with an error. ' + text : text));
    });
    // 4. backup of the source texts
    if (d.backup === undefined) out.push(row('unknown', 'Backup of the source texts', 'Not known: the backup record could not be read.'));
    else if (!d.backup || !d.backup.at) out.push(row('bad', 'Backup of the source texts', 'No backup is recorded. The texts behind the site exist on one computer only. Run scripts/backup-sources.sh on it.'));
    else { var bt = Date.parse(d.backup.at), old = now - bt > 45 * DAY;
      out.push(row(old ? 'warn' : 'ok', 'Backup of the source texts', 'Last backup ' + ago(bt, now) + ': ' + (d.backup.files || 0).toLocaleString() + ' files' + (d.backup.where ? ', kept in ' + d.backup.where : '') + (old ? '. That is more than 45 days: run it again.' : '.'))); }
    // 5. emails
    if (d.emailSetUp === false) out.push(row('bad', 'Emails (sign-in codes and alerts)', 'Not set up: no email can be sent until the email key is added in Cloudflare.'));
    else if (!d.email) out.push(row('unknown', 'Emails (sign-in codes and alerts)', d.emailSetUp ? 'Set up, but no email has been sent yet, so it is not known whether sending works.' : 'Not known.'));
    else out.push(row(d.email.ok ? 'ok' : 'bad', 'Emails (sign-in codes and alerts)', 'The last email (' + ago(d.email.ts, now) + ') ' + (d.email.ok ? 'was sent.' : 'failed: ' + (d.email.info || 'no reason given') + '.')));
    // 6. the claim database behind the Sources search
    var m = d.model;
    if (!m || !m.expected) out.push(row('unknown', 'Claim database', 'Not known: the site\u2019s model file or the database could not be read.'));
    else if (!m.loaded) out.push(Object.assign(row('warn', 'Claim database', 'Not loaded yet. The Sources search works from its file meanwhile, without grades and quoted words.'), { action: 'model' }));
    else if (m.loaded.v !== m.expected.v) out.push(Object.assign(row('warn', 'Claim database', 'Holds an older version than the site (loaded ' + ago(m.loaded.at, now) + '). Load it again to bring it up to date.'), { action: 'model' }));
    else { var lc = m.loaded.counts || {}, ec = m.expected.counts || {}, full = lc.subjects === ec.subjects && lc.sources === ec.sources && lc.claims === ec.claims;
      out.push(full ? row('ok', 'Claim database', 'Up to date: ' + (lc.claims || 0).toLocaleString() + ' claims, ' + (lc.sources || 0).toLocaleString() + ' sources, ' + (lc.subjects || 0).toLocaleString() + ' entries, loaded ' + ago(m.loaded.at, now) + '.')
        : Object.assign(row('bad', 'Claim database', 'The row counts do not match the site\u2019s file. Load it again.'), { action: 'model' })); }
    return out;
  }
  function summary(list) {
    var n = { ok: 0, warn: 0, bad: 0, unknown: 0 }; list.forEach(function (r) { n[r.state]++; });
    return n.bad ? n.bad + (n.bad === 1 ? ' thing needs' : ' things need') + ' you' : n.warn ? 'Nothing broken; ' + n.warn + ' to keep an eye on' : n.unknown ? 'Nothing broken that can be seen; ' + n.unknown + ' not known' : 'Everything is working';
  }

  function getJson(u) { return fetch(u, { headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit' }).then(function (r) { if (r.status === 404) return { __missing: true }; if (!r.ok) throw new Error(r.status); return r.json(); }); }
  function gather(j) {
    var safe = function (p) { return p.catch(function () { return undefined; }); };
    return Promise.all([
      safe(getJson(API + '/actions/runs?per_page=100').then(function (x) { return x.workflow_runs; })),
      safe(getJson(API + '/commits/main').then(function (c) { return getJson(API + '/commits/' + c.sha + '/check-runs').then(function (x) { return { at: c.commit && c.commit.committer && c.commit.committer.date, runs: x.check_runs || [] }; }); })),
      safe(getJson(API + '/contents/archive/runs?ref=main').then(function (x) { if (x.__missing) return []; return Promise.all(x.filter(function (f) { return /\.json$/.test(f.name); }).slice(0, 20).map(function (f) { return getJson(RAW + 'archive/runs/' + f.name); })); })),
      safe(getJson(RAW + 'archive/backup.json').then(function (x) { return x.__missing ? null : x; }))
    ]).then(function (r) { return { runs: r[0], checks: r[1], records: r[2] === undefined ? null : r[2], backup: r[3], email: j && j.lastEmail, emailSetUp: j && j.email ? !!j.email.configured : undefined, model: j && j.model }; });
  }
  var LABEL = { ok: 'Fine', warn: 'Look', bad: 'Broken', unknown: 'Not known' };
  var actions = {};   // name -> function (button), set by the page (stats.js)
  function draw(box, head, list) {
    box.innerHTML = ''; head.textContent = summary(list);
    var order = { bad: 0, warn: 1, unknown: 2, ok: 3 };
    list.slice().sort(function (a, b) { return order[a.state] - order[b.state]; }).forEach(function (r) {
      var li = document.createElement('li'); li.className = 'h-' + r.state;
      var tag = document.createElement('span'); tag.className = 'h-tag'; tag.textContent = LABEL[r.state];
      var b = document.createElement('b'); b.textContent = r.what;
      var p = document.createElement('span'); p.className = 'h-detail'; p.textContent = r.detail;
      li.appendChild(tag); li.appendChild(b); li.appendChild(p);
      if (r.action && actions[r.action]) { var bt = document.createElement('button'); bt.type = 'button'; bt.textContent = 'Load it now'; bt.onclick = function () { actions[r.action](bt, p); }; li.appendChild(bt); }
      if (r.link) { var a = document.createElement('a'); a.href = r.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Details'; li.appendChild(a); }
      box.appendChild(li);
    });
  }
  var cache = null, cacheAt = 0;
  function show(j, box, head) {
    if (cache && Date.now() - cacheAt < 5 * 60000) { cache.email = j && j.lastEmail; cache.model = j && j.model; draw(box, head, rows(cache, Date.now())); return Promise.resolve(); }
    head.textContent = 'Checking…';
    return gather(j).then(function (d) { cache = d; cacheAt = Date.now(); draw(box, head, rows(d, Date.now())); });
  }
  window.ATLAS_HEALTH = { rows: rows, summary: summary, show: show, actions: actions };
})();
