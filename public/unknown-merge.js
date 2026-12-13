/* Lays a person's approved decisions (data/unknown-links.js) over the Intelligence data: entries approved as the same thing
   are shown as one, with their mentions, other names and connections added together, and approved entries open their place on
   the map. Decisions that name something no longer in the data are skipped. Loaded with the Intelligence data, not at start. */
window.ATLAS_UNKNOWN_MERGE = function (D, L) {
  if (!D || !L || D._merged) return D; D._merged = 1;
  var at = {}; D.nodes.forEach(function (n, i) { at[n.id] = i; });
  var uniq = function (a) { var s = {}; return a.filter(function (x) { if (!x || s[x]) return false; s[x] = 1; return true; }); };
  var to = D.nodes.map(function (_, i) { return i; }), gone = {};
  Object.keys(L.merge || {}).forEach(function (d) {
    var i = at[d], k = at[L.merge[d]]; if (i == null || k == null || i === k || gone[k]) return;
    var a = D.nodes[k], b = D.nodes[i];
    a.aka = uniq((a.aka || []).concat([b.name], b.aka || [])).filter(function (x) { return x !== a.name; });
    a.roles = uniq((a.roles || []).concat(b.roles || [])); if (!a.role) a.role = b.role || '';
    a.n = (a.n || 0) + (b.n || 0);
    if (b.y0 != null) a.y0 = a.y0 == null ? b.y0 : Math.min(a.y0, b.y0);
    if (b.y1 != null) a.y1 = a.y1 == null ? b.y1 : Math.max(a.y1, b.y1);
    ['img', 'map', 'wiki'].forEach(function (f) { if (!a[f] && b[f]) a[f] = b[f]; });
    to[i] = k; gone[i] = 1;
  });
  if (Object.keys(gone).length) {
    var idx = [], nodes = []; D.nodes.forEach(function (n, i) { if (!gone[i]) { idx[i] = nodes.length; nodes.push(n); } });
    // a connection keeps the key its written note was stored under (data/connection-notes.js: 'u:<id>|<id>'), whichever entry it now belongs to
    D.edges.forEach(function (e) { if (!e.k && D.nodes[e.s] && D.nodes[e.t]) e.k = 'u:' + D.nodes[e.s].id + '|' + D.nodes[e.t].id; });
    var pair = {}, edges = [];
    D.edges.forEach(function (e) {
      var s = idx[to[e.s]], t = idx[to[e.t]]; if (s == null || t == null || s === t) return;
      var key = Math.min(s, t) + '-' + Math.max(s, t), had = pair[key];
      if (!had) { e.s = s; e.t = t; pair[key] = e; edges.push(e); return; }
      had.why = uniq((had.why || []).concat(e.why || []));
      var seen = {}; had.docs = (had.docs || []).concat(e.docs || []).filter(function (d) { if (seen[d.id]) return false; seen[d.id] = 1; return true; });
      had.n = Math.max(had.docs.length, had.n || 0, e.n || 0);
    });
    D.nodes = nodes; D.edges = edges;
  }
  Object.keys(L.map || {}).forEach(function (id) { D.nodes.forEach(function (n) { if (n.id === id && !n.map) n.map = L.map[id]; }); });
  return D;
};
