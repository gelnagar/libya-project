/* Intelligence: a link-analysis graph of the people, groups and outside places that the declassified files connect.
   Data: data/unknown.js (scripts/build-unknown.py). Each object shows a free photograph (data/unknown.js, data/unknown-pics.js) or a drawn plate (unknown-draw.js); never a likeness.
   Regional entries whose documents name only the town (window.ATLAS_OFFMAP, set by data/regions/zz-positions.js) are not on the
   map; they are drawn here, one ring of entries per town. Styles: intel.css. */
(function () {
  'use strict';
  var API = window.ATLAS_API, h = API.h;
  var NS = 'http://www.w3.org/2000/svg';
  var D = null, root = null, svg = null, vp = null, edgeEls = [], nodeEls = [], adj = [], sel = null, hover = null, typeFilter = null, GROUPS = [], tip = null, mini = null;
  var view = { x: 0, y: 0, k: 1 };

  /* ---------- object types ---------- */
  var PICS = { person: 1, agent: 1, official: 1, leader: 1, dissident: 1, militant: 1, trader: 1, org: 1, state: 1, place: 1, airfield: 1, mapped: 1, event: 1, unknown: 1, nosite: 1 };
  var PIC_LABEL = {
    agent: 'Person in intelligence, covert or security work', official: 'Person: official or officer', leader: 'Person: head of state', dissident: 'Person: dissident, exile or student',
    militant: 'Person: gunman or militant', trader: 'Person in business or the arms trade', person: 'Person', org: 'Organisation', state: 'Country', place: 'Place outside the Tripoli map',
    airfield: 'Airfield or air base outside the map', mapped: 'Place on the Tripoli map', event: 'Event', unknown: 'Not identified', nosite: 'Entry with no known site'
  };
  var LEGEND = [['agent', 'Covert work'], ['official', 'Officials'], ['dissident', 'Dissidents'], ['militant', 'Gunmen'], ['trader', 'Trade'], ['org', 'Organisations'], ['state', 'Countries'],
    ['place', 'Places'], ['mapped', 'On the map'], ['event', 'Events'], ['nosite', 'Site not known'], ['unknown', 'Unidentified']];
  function picOf(n) { return n.pic === 'place' && /air ?field|air ?base|airport/i.test(n.name) ? 'airfield' : (PICS[n.pic] ? n.pic : 'unknown'); }
  function famOf(p) { return { leader: 'official', person: 'unknown', airfield: 'place' }[p] || p; }
  function caseNo(i) { return 'OBJ-' + String(i + 1).padStart(4, '0'); }

  function size(n) { return Math.round(11 + Math.min(17, Math.sqrt(n.n) * 3.4)); }  // half the side of the node's square

  /* Type glyphs, brutal and minimal (owner, 4 Dec 2026): one solid primitive per object type on a 20x20 grid, in ink, with no
     disc, ring or colour. Holes are cut with fill-rule evenodd. A photograph is a square in a hard frame. No glyph is a likeness. */
  var GLYPH = {
    agent: '<path d="M10 1 19 10 10 19 1 10z"/>',
    official: '<path d="M2.5 2.5h15v15h-15z"/>',
    dissident: '<circle cx="10" cy="10" r="8.2"/>',
    militant: '<path d="M10 1.5 19 17.5H1z"/>',
    trader: '<path d="M2 3.5h16v5H2zM2 11.5h16v5H2z"/>',
    org: '<path d="M2.5 2.5h15v15h-15zM6.5 6.5v7h7v-7z"/>',
    state: '<path d="M10 1.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 1 0 0-16.4zM10 5.8a4.2 4.2 0 1 1 0 8.4 4.2 4.2 0 1 1 0-8.4z"/>',
    place: '<path d="M1 2.5h18L10 18.5z"/>',
    airfield: '<path d="M7.5 2h5v5.5H18v5h-5.5V18h-5v-5.5H2v-5h5.5z"/>',
    mapped: '<path d="M2.5 2.5h15v15h-15zM5.5 5.5v9h9v-9zM8 8h4v4H8z"/>',
    event: '<path d="M4.2 1.5 10 7.3l5.8-5.8 2.7 2.7L12.7 10l5.8 5.8-2.7 2.7L10 12.7l-5.8 5.8-2.7-2.7L7.3 10 1.5 4.2z"/>',
    nosite: '<path d="M3 3h5.5v5.5H3zM11.5 3H17v5.5h-5.5zM3 11.5h5.5V17H3zM11.5 11.5H17V17h-5.5z"/>',
    unknown: '<path d="M10 1 19 10 10 19 1 10zM10 6.4 6.4 10 10 13.6 13.6 10z"/>'
  };
  function glyphOf(p) { return GLYPH[{ leader: 'official', person: 'dissident' }[p] || p] || GLYPH.unknown; }

  /* a drawn plate when no free picture was found (unknown-draw.js): the drawing, the hard frame, and the type glyph as a
     corner badge so the legend still reads. Legend chips (no kind) keep the bare glyph. */
  function drawable(n) { return (!n.img || n.imgFailed) && (n.kind || n.off) && window.ATLAS_DRAW; }
  function hasImg(n) { return n.img && !n.imgFailed; }
  // a logo, flag, map or plan is shown whole on light paper (it may be transparent, or wide); a photograph fills its square
  function isArt(n) { return !!(n.img && (n.img.art || /\.svg/i.test(n.img.thumb))); }
  function photo(n, x, w) {
    var u = n.img.thumb.replace(/"/g, '&quot;');
    return isArt(n) ? '<rect class="paper" x="' + x + '" y="' + x + '" width="' + w + '" height="' + w + '"/><image class="ph art" href="' + u + '" x="' + (x + w * 0.06) + '" y="' + (x + w * 0.06) + '" width="' + w * 0.88 + '" height="' + w * 0.88 + '" preserveAspectRatio="xMidYMid meet"/>'
      : '<image class="ph" href="' + u + '" x="' + x + '" y="' + x + '" width="' + w + '" height="' + w + '" preserveAspectRatio="xMidYMin slice"/>';
  }
  function plate(n, p) {
    return '<rect class="pbg" x="6" y="6" width="88" height="88"/><g class="dr">' + window.ATLAS_DRAW.plate(n) + '</g><rect class="frame" x="6" y="6" width="88" height="88"/>'
      + '<g class="badge"><rect x="70" y="70" width="24" height="24"/><g transform="translate(72.5 72.5) scale(0.95)">' + glyphOf(p) + '</g></g>';
  }
  /* a small picture for lists, legend chips and the panel header: the type disc, or the free photograph in the disc */
  var clipN = 0;
  function picSvg(n, px) {
    var p = picOf(n), f = famOf(p), id = 'unc' + (++clipN);
    var body = hasImg(n)
      ? photo(n, 6, 88) + '<rect class="frame" x="6" y="6" width="88" height="88"/>'
      : drawable(n) ? plate(n, p) : '<g class="gl" transform="translate(8 8) scale(4.2)">' + glyphOf(p) + '</g>';
    var ni = D && D.nodes ? D.nodes.indexOf(n) : -1;
    return '<svg class="un-pic t-' + f + (hasImg(n) ? ' real' : drawable(n) ? ' drawn' : '') + '"' + (ni >= 0 ? ' data-i="' + ni + '"' : '') + ' viewBox="0 0 100 100" width="' + px + '" height="' + px + '" aria-hidden="true">' + body + '</svg>';
  }
  function el(tag, attrs) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }

  /* ---------- entries with no known site: one ring per town ---------- */
  var SAME = { Benghazi: 'benghazi', Sabha: 'sebha', Sirte: 'surt (sirte)', Misrata: 'misratah', Tarhuna: 'tarhunah', Bayda: 'al bayda', Brega: 'brega', Kufra: 'kufra oasis' };
  function augment() {
    var off = window.ATLAS_OFFMAP || []; if (D._aug) return; D._aug = 1;
    var REG = window.ATLAS_REGIONS || [], by = {}, order = [];
    off.forEach(function (s) {
      var k = s.region + '|' + s.lat + ',' + s.lon;
      if (!by[k]) {
        var r = REG.filter(function (x) { return x.id === s.region; })[0] || { name: s.region, towns: [] };
        var t = r.towns.filter(function (x) { return Math.abs(x.lat - s.lat) < 0.01 && Math.abs(x.lon - s.lon) < 0.01; })[0] || { name: r.name };
        by[k] = { key: k, town: t.name, region: r, lat: s.lat, lon: s.lon, list: [] }; order.push(by[k]);
      }
      by[k].list.push(s);
    });
    order.sort(function (a, b) { return b.list.length - a.list.length || (a.town < b.town ? -1 : 1); });
    var nc = 0; D.nodes.forEach(function (n) { nc = Math.max(nc, n.c + 1); });
    var byName = {}; D.nodes.forEach(function (n, i) { byName[n.name.toLowerCase()] = i; });
    order.forEach(function (g) {
      var N = g.list.length, C = 27, hub = D.nodes.length;
      g.list.sort(function (a, b) { return (a.y0 == null ? 9999 : a.y0) - (b.y0 == null ? 9999 : b.y0) || (a.id < b.id ? -1 : 1); });
      g.c = nc++; g.hub = hub; g.R = C * Math.sqrt(N + 3.4) + 30; g.twin = byName[SAME[g.town]]; g.nodes = [hub];
      D.nodes.push({ id: 'town:' + g.key, name: g.town, kind: 'place', pic: 'place', roles: [N + (N === 1 ? ' entry' : ' entries') + ' with no known site'], aka: [], n: N, c: g.c, x: 0, y: 0, grp: g, hub: true });
      adj.push([]);
      g.list.forEach(function (s, i) {
        var a = i * 2.39996 + 0.6, r = C * Math.sqrt(i + 3.4), idx = D.nodes.length, src = s.sources || [];
        D.nodes.push({ id: 'off:' + s.id, name: s.name, kind: 'event', pic: 'nosite', roles: [], aka: [], n: 1, y0: s.y0, y1: s.y1, c: g.c, x: Math.cos(a) * r, y: Math.sin(a) * r, grp: g, off: s });
        adj.push([]); g.nodes.push(idx);
        D.edges.push({ s: hub, t: idx, n: src.length, spoke: true, why: ['The documents place this in or near ' + g.town + ' and do not name the site.'],
          docs: src.map(function (x) { return { id: x.u, t: x.t, u: x.u, d: '' }; }) });
        adj[hub].push(D.edges.length - 1); adj[idx].push(D.edges.length - 1);
      });
      GROUPS.push(g);
    });
    if (!GROUPS.length) return;
    /* pack again: the main group stays where it is, the town rings go round it, the small groups after them */
    var comps = {}; D.nodes.forEach(function (n, i) { (comps[n.c] = comps[n.c] || []).push(i); });
    var placed = [];   // nodes already in their final position
    function bound(ids) {
      var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      ids.forEach(function (i) { var n = D.nodes[i]; x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
      var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = 0; ids.forEach(function (i) { var n = D.nodes[i]; r = Math.max(r, Math.hypot(n.x - cx, n.y - cy)); });
      return { cx: cx, cy: cy, r: r + 34 };
    }
    var main = bound(comps[0]), mx0 = Infinity; comps[0].forEach(function (i) { placed.push(D.nodes[i]); mx0 = Math.min(mx0, D.nodes[i].x); });
    /* the town rings stand together in rows to the left of the main group, largest first */
    var rows = [[]], roww = [0], LAB = 46, GAPX = 56, MAXW = 980, circles = [];
    GROUPS.forEach(function (g) { var r = rows.length - 1; if (rows[r].length && roww[r] + g.R * 2 + GAPX > MAXW) { rows.push([]); roww.push(0); r++; } rows[r].push(g); roww[r] += g.R * 2 + GAPX; });
    var rowh = rows.map(function (r) { return Math.max.apply(null, r.map(function (g) { return g.R; })) * 2 + LAB + 26; });
    var toth = rowh.reduce(function (a, b) { return a + b; }, 0), blockW = Math.max.apply(null, roww), y = -toth / 2;
    rows.forEach(function (r, ri) {   // positions inside the block, its right edge at x = 0 and its middle at y = 0
      var x = -blockW + (blockW - roww[ri]) / 2;
      r.forEach(function (g) { g.x = x + g.R; g.y = y + LAB + (rowh[ri] - LAB - 26) / 2; x += g.R * 2 + GAPX; });
      y += rowh[ri];
    });
    function clear(dx, dy) {
      return GROUPS.every(function (g) { return placed.every(function (n) { return Math.hypot(g.x + dx - n.x, g.y - LAB / 2 + dy - n.y) > g.R + LAB / 2 + 70; }); });
    }
    var best = null;
    for (var oy = -500; oy <= 500; oy += 100) {
      var dx = mx0 - 150; while (dx < main.cx && clear(dx + 20, main.cy + oy)) dx += 20;
      var score = dx - Math.abs(oy) * 0.6; if (!best || score > best.s) best = { s: score, dx: dx, dy: main.cy + oy };
    }
    GROUPS.forEach(function (g) {
      g.x = Math.round(g.x + best.dx); g.y = Math.round(g.y + best.dy);
      g.nodes.forEach(function (i) { var n = D.nodes[i]; n.x = Math.round((n.x + g.x) * 10) / 10; n.y = Math.round((n.y + g.y) * 10) / 10; });
      circles.push({ x: g.x, y: g.y - LAB / 2, r: g.R + LAB / 2 });
    });
    var all = bound(comps[0].concat.apply(comps[0], GROUPS.map(function (g) { return g.nodes; })));
    var rest = Object.keys(comps).map(Number).filter(function (c) { return c > 0 && c < GROUPS[0].c; }).sort(function (a, b) { return a - b; }).map(function (c) { return { ids: comps[c], b: bound(comps[c]), gap: 80 }; });
    rest.forEach(function (it) {
      var t, ox = 0, oy = 0, R = it.b.r, ok;
      for (t = 0; t < 9000; t++) {
        var ang = t * 0.31, rad = 200 + t * 2.6; ox = all.cx + Math.cos(ang) * rad * 1.3; oy = all.cy + Math.sin(ang) * rad * 0.78; ok = true;
        for (var j = 0; j < circles.length && ok; j++) if (Math.hypot(ox - circles[j].x, oy - circles[j].y) < R + circles[j].r + it.gap) ok = false;
        for (j = 0; j < placed.length && ok; j++) if (Math.hypot(ox - placed[j].x, oy - placed[j].y) < R + it.gap) ok = false;
        if (ok) break;
      }
      it.ids.forEach(function (i) { var n = D.nodes[i]; n.x = Math.round((n.x - it.b.cx + ox) * 10) / 10; n.y = Math.round((n.y - it.b.cy + oy) * 10) / 10; });
      circles.push({ x: ox, y: oy, r: R });
    });
  }

  /* ---------- build the plane ---------- */
  function curve(a, b, e, i) {
    if (e.spoke) return 'M' + a.x + ' ' + a.y + 'L' + b.x + ' ' + b.y;
    var dx = b.x - a.x, dy = b.y - a.y, bend = ((i % 2) ? 1 : -1) * 0.11;
    return 'M' + a.x + ' ' + a.y + 'Q' + ((a.x + b.x) / 2 - dy * bend).toFixed(1) + ' ' + ((a.y + b.y) / 2 + dx * bend).toFixed(1) + ' ' + b.x + ' ' + b.y;
  }
  function years(n) { return n.y0 ? (n.y1 && n.y1 !== n.y0 ? n.y0 + '–' + n.y1 : String(n.y0)) : ''; }
  function build() {
    D = window.ATLAS_UNKNOWN; if (!D) return;
    adj = D.nodes.map(function () { return []; });
    D.edges.forEach(function (e, i) { adj[e.s].push(i); adj[e.t].push(i); });
    augment();
    var nOff = (window.ATLAS_OFFMAP || []).length;
    root = h('div', { id: 'unknown', class: 'iv', role: 'region', 'aria-label': 'Intelligence: people and groups linked in the files', hidden: '' });
    var head = h('div', { class: 'iv-head' }, [
      h('div', { class: 'iv-title' }, [h('h2', { text: 'Intelligence' }),
        h('span', { class: 'iv-stat' }, [h('b', { text: String(D.nodes.length) }), ' objects']), h('span', { class: 'iv-stat' }, [h('b', { text: String(D.edges.length) }), ' links']),
        nOff ? h('span', { class: 'iv-stat t-nosite' }, [h('b', { text: String(nOff) }), ' with no known site']) : null,
        h('p', { text: 'People, groups, places and events linked in declassified CIA, FBIS, JPRS and State Department files.' })]),
      h('div', { class: 'iv-tools' }, [
        h('input', { type: 'search', id: 'un-q', placeholder: 'Search objects', 'aria-label': 'Search objects in Intelligence', autocomplete: 'off' }),
        h('span', { id: 'un-n', class: 'iv-count', role: 'status', 'aria-live': 'polite' }),
        h('button', { class: 'btn primary', type: 'button', id: 'un-back', text: 'Return to map' })])
    ]);
    svg = el('svg', { class: 'iv-svg', role: 'img', 'aria-label': D.nodes.length + ' objects and ' + D.edges.length + ' links' });
    var defs = el('defs', {});
    defs.innerHTML = '<pattern id="iv-dots" width="28" height="28" patternUnits="userSpaceOnUse"><circle class="d1" cx="14" cy="14" r="1.1"/></pattern>';
    svg.appendChild(defs);
    vp = el('g', {}); svg.appendChild(vp);
    vp.appendChild(el('rect', { class: 'iv-bg', x: -9000, y: -9000, width: 18000, height: 18000, fill: 'url(#iv-dots)' }));
    var gg = el('g', { class: 'iv-groups' }), eg = el('g', { class: 'iv-edges' }), ng = el('g', { class: 'iv-nodes' });
    vp.appendChild(gg); vp.appendChild(eg); vp.appendChild(ng);
    GROUPS.forEach(function (g) {
      var G = el('g', { class: 'iv-grp', transform: 'translate(' + g.x.toFixed(1) + ' ' + g.y.toFixed(1) + ')' });
      G.innerHTML = '<circle class="gf" r="' + g.R.toFixed(1) + '"/><circle class="gr" r="' + g.R.toFixed(1) + '"/><g transform="translate(0 ' + (-g.R - 9).toFixed(1) + ')"><g class="iv-lab"><text class="gt" y="-16"></text><text class="gs" y="0"></text></g></g>';
      G.querySelector('.gt').textContent = g.town + ' · ' + g.list.length;
      G.querySelector('.gs').textContent = 'site not known';
      gg.appendChild(G);
    });
    D.edges.forEach(function (e, i) {
      var ln = el('path', { d: curve(D.nodes[e.s], D.nodes[e.t], e, i), 'stroke-width': e.spoke ? 0.8 : (0.8 + Math.log(1 + e.n) * 0.6).toFixed(2), class: 'iv-e' + (e.spoke ? ' spoke' : e.n >= 3 ? ' strong' : '') });
      eg.appendChild(ln); edgeEls.push(ln);
    });
    D.edges.forEach(function (e, i) {
      var a = D.nodes[e.s], b = D.nodes[e.t];
      var hit = el('path', { d: curve(a, b, e, i), class: 'iv-hit' }); hit._e = i;
      hit.appendChild(el('title', {})); hit.firstChild.textContent = a.name + ' ↔ ' + b.name + ': click to see why';
      eg.appendChild(hit);
    });
    D.nodes.forEach(function (n, i) {
      var r = size(n), p = picOf(n), f = famOf(p), short = n.off ? 30 : 34;
      var g = el('g', { class: 'iv-n t-' + f + (n.n >= 4 ? ' big' : '') + (n.n >= 12 ? ' top' : '') + (n.hub ? ' hub' : '') + (hasImg(n) ? ' photo' : drawable(n) ? ' drawn' : ''), 'data-i': i, transform: 'translate(' + n.x + ' ' + n.y + ')', tabindex: '0', role: 'button', 'aria-label': n.name + ', ' + PIC_LABEL[p] });
      g.innerHTML = '<rect class="halo" x="' + (-r - 5) + '" y="' + (-r - 5) + '" width="' + (r * 2 + 10) + '" height="' + (r * 2 + 10) + '"/><rect class="hitbox" x="' + (-r) + '" y="' + (-r) + '" width="' + r * 2 + '" height="' + r * 2 + '"/>' +
        (hasImg(n) ? photo(n, -r, r * 2) + '<rect class="frame" x="' + (-r) + '" y="' + (-r) + '" width="' + r * 2 + '" height="' + r * 2 + '"/>'
          : drawable(n) ? '<g class="pl" transform="translate(' + (-r) + ' ' + (-r) + ') scale(' + (r * 0.02).toFixed(4) + ')">' + plate(n, p) + '</g>'
          : '<g class="gl" transform="translate(' + (-r) + ' ' + (-r) + ') scale(' + (r * 0.1).toFixed(3) + ')">' + glyphOf(p) + '</g>') +
        '<g transform="translate(0 ' + (r + 5) + ')"><g class="iv-lab"><text class="nm" y="0"></text></g></g>';
      g.querySelector('.nm').textContent = n.name.length > short ? n.name.slice(0, short - 2) + '…' : n.name;
      g.addEventListener('pointerenter', function (ev) { if (ev.pointerType === 'touch') return; hover = i; paint(); showTip(i); });
      g.addEventListener('pointerleave', function () { if (hover === i) { hover = null; paint(); } hideTip(); });
      g.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(i, true); } });
      g._i = i; nodeEls.push(g);
    });
    nodeEls.slice().sort(function (a, b) { return D.nodes[a._i].n - D.nodes[b._i].n; }).forEach(function (g) { ng.appendChild(g); });   // best-documented drawn last, so on top
    var legend = h('div', { class: 'iv-legend', role: 'group', 'aria-label': 'Object types: click one to filter' }, [h('div', { class: 'iv-lg-h' }, [h('span', { text: 'Object types' }), h('small', { text: 'Click to filter' })])]);
    var counts = {}, most = 1; D.nodes.forEach(function (n) { var f = famOf(picOf(n)); counts[f] = (counts[f] || 0) + 1; most = Math.max(most, counts[f]); });
    LEGEND.forEach(function (l) {
      if (!counts[l[0]]) return;
      var b = h('button', { type: 'button', 'aria-pressed': 'false', title: PIC_LABEL[l[0]] }, [h('span', { class: 'lg-pic', html: picSvg({ pic: l[0], seed: 0, name: '' }, 18) }), h('span', { class: 'lg-l', text: l[1] }), h('small', { text: String(counts[l[0]]) }), h('i', { class: 'lg-bar t-' + l[0], 'aria-hidden': 'true' })]);
      b.querySelector('.lg-bar').style.width = (counts[l[0]] / most * 100).toFixed(1) + '%';
      b.addEventListener('click', function () { typeFilter = typeFilter === l[0] ? null : l[0]; legend.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); }); if (typeFilter) b.setAttribute('aria-pressed', 'true'); paint(); });
      legend.appendChild(b);
    });
    var note = h('p', { class: 'iv-note', text: 'Names and links were read from the files by AI (Claude Haiku) and can be wrong: open an object to see the documents behind it. Entries in a dashed ring are ones whose documents name the town but not the site, so they are not on the map.' });
    /* zoom buttons and the overview */
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    D.nodes.forEach(function (n) { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
    x0 -= 120; x1 += 120; y0 -= 120; y1 += 120;
    var ms = el('svg', { class: 'iv-mini-svg', viewBox: x0 + ' ' + y0 + ' ' + (x1 - x0) + ' ' + (y1 - y0), preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true' });
    var dots = ''; D.nodes.forEach(function (n) { var q = n.hub || n.n >= 12 ? 34 : 22; dots += '<rect x="' + (n.x - q) + '" y="' + (n.y - q) + '" width="' + q * 2 + '" height="' + q * 2 + '"/>'; });
    ms.innerHTML = dots + '<rect class="vr" x="0" y="0" width="10" height="10"/>';
    mini = { svg: ms, rect: ms.querySelector('.vr') };
    var nav = h('div', { class: 'iv-nav' }, [
      h('div', { class: 'iv-zoom', role: 'group', 'aria-label': 'Zoom' }, [
        h('button', { type: 'button', id: 'un-in', 'aria-label': 'Zoom in', title: 'Zoom in', text: '+' }),
        h('button', { type: 'button', id: 'un-out', 'aria-label': 'Zoom out', title: 'Zoom out', text: '−' }),
        h('button', { type: 'button', id: 'un-fit', 'aria-label': 'Fit everything', title: 'Fit everything', html: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M1 1h5v1.6H2.6V6H1zm9 0h5v5h-1.6V2.6H10zM1 10h1.6v3.4H6V15H1zm12.4 0H15v5h-5v-1.6h3.4z"/></svg>' })]),
      h('div', { class: 'iv-mini', title: 'Overview: click to move' }, [])]);
    nav.querySelector('.iv-mini').appendChild(ms);
    tip = h('div', { class: 'iv-tip', hidden: '' });
    root.appendChild(svg); root.appendChild(head); root.appendChild(legend); root.appendChild(note); root.appendChild(nav); root.appendChild(tip);
    document.body.appendChild(root);
    $id('un-back').onclick = close;
    $id('un-fit').onclick = function () { fit(true); };
    $id('un-in').onclick = function () { var b = box(); zoomTo(b.w / 2, b.h / 2, 1.5); };
    $id('un-out').onclick = function () { var b = box(); zoomTo(b.w / 2, b.h / 2, 1 / 1.5); };
    var q = $id('un-q');
    /* Search highlights, it does not filter: every object stays drawn. The count is shown; Enter steps through the matches
       (Shift+Enter back); Escape or an emptied box returns to the view the reader had before searching. */
    var mi = -1, viewBefore = null;
    function count() {
      var v = (q.value || '').trim(), m = matches(), el = $id('un-n'); if (!el) return;
      el.textContent = v.length < 2 ? '' : !m.length ? 'No object matches “' + v + '”. Places on the map are found in the Encyclopedia.' : (mi >= 0 ? (mi + 1) + ' of ' : '') + m.length + (m.length === 1 ? ' match' : ' matches') + ' highlighted' + (mi < 0 && m.length > 1 ? ' · Enter steps through them' : '');
    }
    q.addEventListener('input', function () { mi = -1; if ((q.value || '').trim().length >= 2 && !viewBefore) viewBefore = { k: view.k, x: view.x, y: view.y }; if (!(q.value || '').trim() && viewBefore) { view = viewBefore; viewBefore = null; apply(); } paint(); count(); });
    q.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { var m = matches(); if (m.length) { mi = (mi + (ev.shiftKey ? m.length - 1 : 1)) % m.length; if (mi < 0) mi = 0; select(m[mi], true); count(); } }
      if (ev.key === 'Escape') { q.value = ''; mi = -1; if (viewBefore) { view = viewBefore; viewBefore = null; apply(); } paint(); count(); }
    });
    function miniGo(ev) {
      var r = ms.getBoundingClientRect(), w = x1 - x0, hh = y1 - y0, s = Math.min(r.width / w, r.height / hh);
      var wx = x0 + w / 2 + (ev.clientX - r.left - r.width / 2) / s, wy = y0 + hh / 2 + (ev.clientY - r.top - r.height / 2) / s, b = box();
      view = { k: view.k, x: b.w / 2 - wx * view.k, y: b.h / 2 - wy * view.k }; apply();
    }
    var miniDown = false;
    ms.addEventListener('pointerdown', function (ev) { miniDown = true; ms.setPointerCapture(ev.pointerId); cancelAnimationFrame(raf); miniGo(ev); });
    ms.addEventListener('pointermove', function (ev) { if (miniDown) miniGo(ev); });
    ms.addEventListener('pointerup', function () { miniDown = false; }); ms.addEventListener('pointercancel', function () { miniDown = false; });
    wire();
  }
  function $id(x) { return document.getElementById(x); }
  function matches() {
    var fold = API.fold || function (x) { return String(x).toLowerCase(); }, v = fold(($id('un-q').value || '').trim()); if (v.length < 2) return [];   // the Encyclopedia's folding: accents, case and Arabic letter forms
    var out = []; D.nodes.forEach(function (n, i) { if (fold(n.name + ' ' + (n.aka || []).join(' ') + (n.grp ? ' ' + n.grp.town : '')).indexOf(v) >= 0) out.push(i); }); return out;
  }

  /* ---------- hover card ---------- */
  function showTip(i) {
    if (!tip || root.classList.contains('dragging')) return;
    var n = D.nodes[i], p = picOf(n), b = box(), r = size(n) * view.k;
    var bits = [n.off ? (n.off.period || 'undated') : n.n + ' document' + (n.n === 1 ? '' : 's'), n.off ? n.grp.town : adj[i].length + ' link' + (adj[i].length === 1 ? '' : 's')];
    if (!n.off && years(n)) bits.push(years(n));
    tip.textContent = '';
    tip.appendChild(h('b', { text: n.name })); tip.appendChild(h('span', { class: 't-' + famOf(p), text: n.hub ? 'Town · ' + n.roles[0] : PIC_LABEL[p] })); tip.appendChild(h('small', { text: n.hub ? 'Click to list them' : bits.join(' · ') }));
    tip.hidden = false;
    var x = n.x * view.k + view.x, y = n.y * view.k + view.y, w = tip.offsetWidth, hh = tip.offsetHeight;
    var top = y - r - hh - 10; if (top < 44) top = y + r + 10;
    tip.style.left = Math.max(8, Math.min(b.w - w - 8, x - w / 2)) + 'px'; tip.style.top = top + 'px';
  }
  function hideTip() { if (tip) tip.hidden = true; }

  /* ---------- highlight state ---------- */
  function paint() {
    var focus = sel != null ? sel : hover;
    var hot = {}, hotE = {};
    if (focus != null) { hot[focus] = 1; adj[focus].forEach(function (ei) { hotE[ei] = 1; hot[D.edges[ei].s] = 1; hot[D.edges[ei].t] = 1; }); }
    var m = matches(), mm = {}; m.forEach(function (i) { mm[i] = 1; });
    var filtering = focus != null || m.length || typeFilter;
    root.classList.toggle('dim', !!filtering);
    nodeEls.forEach(function (g, i) {
      var on = focus != null ? hot[i] : m.length ? mm[i] : typeFilter ? famOf(picOf(D.nodes[i])) === typeFilter : false;
      g.classList.toggle('hot', !!on); g.classList.toggle('sel', i === sel); g.classList.toggle('me', i === focus);
    });
    edgeEls.forEach(function (e, i) {
      var on = focus != null ? hotE[i] : false;
      if (!on && typeFilter && focus == null) { var a = D.nodes[D.edges[i].s], b = D.nodes[D.edges[i].t]; on = famOf(picOf(a)) === typeFilter && famOf(picOf(b)) === typeFilter; }
      e.classList.toggle('hot', !!on);
    });
  }

  /* ---------- pan and zoom ---------- */
  function apply() {
    vp.setAttribute('transform', 'translate(' + view.x.toFixed(1) + ' ' + view.y.toFixed(1) + ') scale(' + view.k.toFixed(3) + ')');
    root.classList.toggle('near', view.k > 1.15); root.classList.toggle('far', view.k < 0.42);
    root.style.setProperty('--k', view.k.toFixed(3)); root.style.setProperty('--ls', (1 / Math.max(0.5, Math.min(1.5, view.k))).toFixed(3));
    if (mini) { var b = box(); mini.rect.setAttribute('x', (-view.x / view.k).toFixed(0)); mini.rect.setAttribute('y', (-view.y / view.k).toFixed(0)); mini.rect.setAttribute('width', (b.w / view.k).toFixed(0)); mini.rect.setAttribute('height', (b.h / view.k).toFixed(0)); }
    hideTip();
  }
  function box() { var r = svg.getBoundingClientRect(); return { w: r.width, h: r.height, l: r.left, t: r.top }; }
  function fit(anim, onlyMain) {
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    D.nodes.forEach(function (n) { if (onlyMain && n.c !== 0 && !n.grp) return; var m = n.hub ? n.grp.R + 30 : 0; x0 = Math.min(x0, n.x - m); x1 = Math.max(x1, n.x + m); y0 = Math.min(y0, n.y - m); y1 = Math.max(y1, n.y + m); });
    var b = box(), wide = b.w >= 900, padT = wide ? 60 : 150, padB = wide ? 40 : 90, padL = wide ? 250 : 20, padR = wide ? 30 : 20;
    var k = Math.min((b.w - padL - padR) / (x1 - x0 + 80), (b.h - padT - padB) / (y1 - y0 + 80));
    if (onlyMain && k < 0.5 && !wide) {  // small screens: start close enough to read, on the most-documented card
      var n0 = D.nodes[0]; k = 0.5;
      return go({ k: k, x: b.w / 2 - n0.x * k, y: padT + (b.h - padT - padB) / 2 - n0.y * k }, anim);
    }
    go({ k: k, x: padL + (b.w - padL - padR) / 2 - (x0 + x1) / 2 * k, y: padT + (b.h - padT - padB) / 2 - (y0 + y1) / 2 * k }, anim);
  }
  var raf = null;
  function go(t, anim) {
    cancelAnimationFrame(raf);
    if (!anim || matchMedia('(prefers-reduced-motion: reduce)').matches) { view = t; apply(); return; }
    var f = Object.assign({}, view), t0 = performance.now();
    (function step(now) { var u = Math.min(1, (now - t0) / 450), e = 1 - Math.pow(1 - u, 3); view = { x: f.x + (t.x - f.x) * e, y: f.y + (t.y - f.y) * e, k: f.k + (t.k - f.k) * e }; apply(); if (u < 1) raf = requestAnimationFrame(step); })(t0);
  }
  function zoomAt(px, py, factor) {
    var k = Math.max(0.1, Math.min(4, view.k * factor)); factor = k / view.k;
    view = { k: k, x: px - (px - view.x) * factor, y: py - (py - view.y) * factor }; apply();
  }
  function zoomTo(px, py, factor) {
    var k = Math.max(0.1, Math.min(4, view.k * factor)); factor = k / view.k;
    go({ k: k, x: px - (px - view.x) * factor, y: py - (py - view.y) * factor }, true);
  }
  function centerOn(i) {
    var n = D.nodes[i], b = box(), wide = window.matchMedia('(min-width: 900px)').matches, k = Math.max(view.k, n.hub ? Math.min(1.1, (b.h - 220) / (n.grp.R * 2 + 80)) : 1.1), side = wide ? 220 : 0;
    go({ k: k, x: (b.w - side * 2) / 2 - n.x * k, y: b.h * (wide ? 0.52 : 0.3) - n.y * k }, true);
  }
  function wire() {
    var pts = {}, start = null, moved = 0, pinch = null;
    svg.addEventListener('wheel', function (ev) { ev.preventDefault(); cancelAnimationFrame(raf); var b = box(); zoomAt(ev.clientX - b.l, ev.clientY - b.t, Math.exp(-ev.deltaY * 0.0015)); }, { passive: false });
    svg.addEventListener('pointerdown', function (ev) {
      pts[ev.pointerId] = { x: ev.clientX, y: ev.clientY }; svg.setPointerCapture(ev.pointerId); cancelAnimationFrame(raf);
      var ids = Object.keys(pts);
      if (ids.length === 1) { start = { x: ev.clientX, y: ev.clientY, vx: view.x, vy: view.y, target: ev.target }; moved = 0; }
      if (ids.length === 2) { var a = pts[ids[0]], c = pts[ids[1]]; pinch = { d: Math.hypot(a.x - c.x, a.y - c.y), k: view.k }; }
    });
    svg.addEventListener('pointermove', function (ev) {
      if (!pts[ev.pointerId]) return; pts[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      var ids = Object.keys(pts), b = box();
      if (ids.length === 2 && pinch) { var a = pts[ids[0]], c = pts[ids[1]], d = Math.hypot(a.x - c.x, a.y - c.y); zoomAt((a.x + c.x) / 2 - b.l, (a.y + c.y) / 2 - b.t, (pinch.k * d / pinch.d) / view.k); moved = 99; return; }
      if (start) { var dx = ev.clientX - start.x, dy = ev.clientY - start.y; moved = Math.max(moved, Math.abs(dx) + Math.abs(dy)); if (moved > 4) { view.x = start.vx + dx; view.y = start.vy + dy; apply(); root.classList.add('dragging'); } }
    });
    function up(ev) {
      var wasTap = start && moved <= 4 && Object.keys(pts).length === 1;
      delete pts[ev.pointerId]; if (Object.keys(pts).length < 2) pinch = null;
      root.classList.remove('dragging');
      if (wasTap) {
        var g = start.target.closest ? start.target.closest('.iv-n') : null, hl = start.target.closest ? start.target.closest('.iv-hit') : null;
        if (g) select(g._i, false); else if (hl) why(hl._e); else if (sel != null) { sel = null; paint(); }
      }
      if (!Object.keys(pts).length) start = null;
    }
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
    window.addEventListener('resize', function () { if (root && !root.hidden && sel == null) fit(false, true); });
  }

  /* ---------- a connection ---------- */
  function why(ei) {
    var e = D.edges[ei], a = D.nodes[e.s], b = D.nodes[e.t];
    sel = null; hover = null; paint(); edgeEls.forEach(function (x, k) { x.classList.toggle('on', k === ei); });
    API.conn({ key: e.k || 'u:' + a.id + '|' + b.id, kicker: 'Link', ends: [{ name: a.name, pic: picSvg(a, 64), open: function () { select(e.s, true); } }, { name: b.name, pic: picSvg(b, 64), open: function () { select(e.t, true); } }],
      level: e.n + ' document' + (e.n === 1 ? '' : 's'), why: e.why, docs: e.docs, same: 'person' });
  }

  /* ---------- the panel ---------- */
  function townOnMap(g) { close(); API.setRegion(g.region.id); API.map.flyTo([g.lat, g.lon], 12, { duration: 0.8 }); }
  /* an entry with no known site: what the record says, why it has no place, and its sources */
  function entrySheet(i) {
    var n = D.nodes[i], s = n.off, g = n.grp, L = (API.layers || {})[s.layer] || {};
    var text = String(s.text || '').replace(/\s*Mapped at the centre of [^:]+: the document names the town, not the site\./, '').replace(/; it is mapped at the centre of [^,.]+, not at a specific building\./, '.');
    API.sheet('No map position', picSvg(n, 40), function (body) {
      body.appendChild(h('div', {}, [h('h1', { class: 'd-title', text: s.name })]));
      body.appendChild(API.facts([['Kind', L.label || s.layer], ['Evidence', (API.levels || {})[s.level] || s.level || ''], ['Date', s.period || ''], ['Town', g.town + (g.region.name !== g.town ? ' · ' + g.region.name : '')],
        ['Position', 'Not known. The documents name the town, not the site, so this entry is not drawn on the map.'], ['Object ID', caseNo(i)]]));
      if (s.relevance && s.relevance !== s.name && text.indexOf(s.relevance) < 0) body.appendChild(h('p', { class: 'd-text', text: s.relevance }));
      body.appendChild(h('p', { class: 'd-text', text: text }));
      if (s.offWhy) body.appendChild(API.section('Why no site', [h('p', { class: 'd-text', text: s.offWhy }),
        h('p', { class: 'd-text muted small', text: 'This note was written by a machine reading on ' + s.offDate + ' that looked for a named place in OpenStreetMap. It has not been checked by a person.' })]));
      if (API.sources) API.sources(body, s.sources || [], s.id);   // the same list as on the map: grades, stored passages, level and approval
      else { var list = h('ol', { class: 'srcs un-docs' });
        (s.sources || []).forEach(function (d) { list.appendChild(h('li', {}, [d.u ? h('a', { href: d.u, target: '_blank', rel: 'noopener', text: d.t }) : h('span', { text: d.t })])); });
        body.appendChild(API.section('Source documents', [list])); }
      body.appendChild(h('div', { class: 'row-btns' }, [h('button', { class: 'btn', text: 'All ' + g.list.length + ' in ' + g.town, onclick: function () { select(g.hub, true); } }),
        h('button', { class: 'btn', text: 'Show ' + g.town + ' on the map', onclick: function () { townOnMap(g); } })]));
    });
  }
  function about(n, docs) {
    var a = (window.ATLAS_UNKNOWN_ABOUT || {})[n.id], d = a && docs[a.d], box = h('div', {});
    if (!a) { box.appendChild(h('p', { class: 'd-text muted', text: 'The documents do not say what this is.' })); return box; }
    box.appendChild(h('p', { class: 'd-text', text: a.t }));
    if (d) box.appendChild(h('p', { class: 'un-credit' }, [h('span', { text: 'From' }), ' ', h('a', { href: d.u, target: '_blank', rel: 'noopener', text: d.t })]));
    return box;
  }
  function tabs(body, first, second) {
    var list = h('div', { class: 'un-tabs', role: 'tablist' }), panes = [first, second];
    var btns = ['Description', 'Details'].map(function (name, k) {
      var b = h('button', { type: 'button', role: 'tab', id: 'un-tab-' + k, 'aria-controls': 'un-pane-' + k, text: name, onclick: function () { show(k); },
        onkeydown: function (ev) { if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); show(1 - k); btns[1 - k].focus(); } } });
      list.appendChild(b); panes[k].id = 'un-pane-' + k; panes[k].setAttribute('role', 'tabpanel'); panes[k].setAttribute('aria-labelledby', 'un-tab-' + k); return b;
    });
    function show(k) { btns.forEach(function (b, j) { b.setAttribute('aria-selected', String(j === k)); b.tabIndex = j === k ? 0 : -1; panes[j].hidden = j !== k; }); }
    body.appendChild(list); body.appendChild(first); body.appendChild(second); show(0);
  }
  function select(i, center) {
    sel = i; paint(); if (center) centerOn(i);
    var n = D.nodes[i], p = picOf(n);
    if (n.off) return entrySheet(i);
    var docs = {}, links = adj[i].map(function (ei) { var e = D.edges[ei]; e.docs.forEach(function (d) { docs[d.id] = d; }); return { e: e, other: e.s === i ? e.t : e.s }; });
    if (n.hub) links.sort(function (a, b) { return a.other - b.other; }); else links.sort(function (a, b) { return b.e.n - a.e.n; });
    API.sheet('Object', picSvg(n, 40), function (body) {
      body.appendChild(h('div', {}, [h('h1', { class: 'd-title', text: n.name })]));
      body.appendChild(h('div', { class: 'un-portrait', html: picSvg(n, 132) }, [h('span', { class: 'un-case', text: caseNo(i) })]));
      var more = h('div', {});   // everything about the object's record; behind the "Details" tab where there is a description
      more.appendChild(API.facts([['Object type', n.hub ? 'Town' : PIC_LABEL[p]], ['Roles', n.hub ? '' : (n.roles || []).join('; ')], ['Aliases', (n.aka || []).join(', ')],
        [n.hub ? 'Entries' : 'Documents', n.n], ['Date range', years(n)], ['Links', n.hub ? '' : links.length], ['Object ID', caseNo(i)]]));
      if (drawable(n)) more.appendChild(h('p', { class: 'un-credit', text: window.ATLAS_DRAW.caption(n) }));
      if (hasImg(n) || n.wiki) more.appendChild(h('p', { class: 'un-credit' }, [
        hasImg(n) && n.img.why ? h('span', { text: n.img.why + ' ' }) : null,
        hasImg(n) ? h('span', { text: 'Picture: ' + n.img.artist + ', ' + n.img.lic + ', ' }) : null, hasImg(n) ? h('a', { href: n.img.url, target: '_blank', rel: 'noopener', text: 'Wikimedia Commons' }) : null,
        hasImg(n) && n.wiki ? h('span', { text: '. ' }) : null, n.wiki ? h('a', { href: n.wiki, target: '_blank', rel: 'noopener', text: 'Wikipedia article' }) : null]));
      if (n.hub) body.appendChild(more); else tabs(body, about(n, docs), more);
      if (n.hub) body.appendChild(h('p', { class: 'd-text', text: 'These entries happened in or near ' + n.name + ', but their documents name the town and not the site. They have no place of their own to be drawn at, so they are kept here and not on the map.' }));
      if (n.hub) body.appendChild(h('div', { class: 'row-btns' }, [h('button', { class: 'btn primary', text: 'Show ' + n.name + ' on the map', onclick: function () { townOnMap(n.grp); } }),
        n.grp.twin != null ? h('button', { class: 'btn', text: 'Its links in the files', onclick: function () { select(n.grp.twin, true); } }) : null]));
      if (n.map) body.appendChild(h('div', { class: 'row-btns' }, [h('button', { class: 'btn primary', text: 'Open on map', onclick: function () { close(); API.openPlace(n.map); } })]));
      var box = h('div', { class: 'links un-links' });
      links.forEach(function (x) {
        var o = D.nodes[x.other];
        box.appendChild(h('div', { class: 'un-lrow' }, [h('button', { onclick: function () { select(x.other, true); } }, [h('span', { class: 'un-mini', html: picSvg(o, 30) }), h('span', {}, [o.name, h('small', { text: n.hub && o.off ? (o.off.period || 'undated') : x.e.why[0] || '' })])]),
          n.hub ? null : h('button', { class: 'un-why', type: 'button', title: 'Why are these connected?', 'aria-label': 'Why are ' + n.name + ' and ' + o.name + ' connected?', text: 'Why?', onclick: function () { why(D.edges.indexOf(x.e)); } })]));
      });
      body.appendChild(API.section(n.hub ? 'Entries with no known site' : 'Links', [box]));
      var list = h('ol', { class: 'srcs un-docs' });
      Object.keys(docs).map(function (k) { return docs[k]; }).sort(function (a, b) { return String(a.d).localeCompare(String(b.d)); }).forEach(function (d) {
        var li = h('li', {}, [h('a', { href: d.u, target: '_blank', rel: 'noopener', text: d.t }), d.d ? h('small', { text: ' ' + String(d.d).slice(0, 10) }) : null]);
        if (d.r) API.recordExists(d.r).then(function (ok) { if (ok) li.appendChild(h('button', { class: 'linkish', type: 'button', text: 'Open in archive', onclick: function () { API.openRecordById(d.r); } })); });
        list.appendChild(li);
      });
      body.appendChild(API.section('Source documents', [list]));
    });
  }

  /* ---------- open and close ---------- */
  var loading = null;
  function load() {
    if (window.ATLAS_UNKNOWN) return Promise.resolve();
    if (loading) return loading;
    var add = function (src) { return new Promise(function (ok, bad) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); }); };
    // pictures found after the data was built (data/unknown-pics.js, scripts/apply-unknown-pics.mjs); a missing file costs nothing
    // and the merges and map links a person approved (data/unknown-links.js, unknown-merge.js); also optional
    var opt = function (src) { return function () { return add(src).catch(function () {}); }; };
    loading = add('data/unknown.js').then(opt('data/unknown-pics.js')).then(opt('data/unknown-about.js')).then(opt('data/unknown-links.js')).then(opt('unknown-merge.js')).then(function () {
      var P = window.ATLAS_UNKNOWN_PICS || {};
      (window.ATLAS_UNKNOWN.nodes || []).forEach(function (n) { if (!n.img && P[n.id]) n.img = P[n.id]; });
      if (window.ATLAS_UNKNOWN_MERGE && window.ATLAS_UNKNOWN_LINKS) window.ATLAS_UNKNOWN_MERGE(window.ATLAS_UNKNOWN, window.ATLAS_UNKNOWN_LINKS);
    });
    return loading;
  }
  function open() {
    load().then(function () {
      if (!root) build();
      if (!root) return;
      root.hidden = false; root.classList.remove('intro'); void root.offsetWidth; root.classList.add('intro');
      document.body.classList.add('unknown-on');
      API.markBase('unknown'); API.closeDrawer();
      if (API.closeSheet) API.closeSheet();   // a place left open on the map would sit over this view with nothing to do with it
      fit(false, true);
    });
  }
  function close() {
    if (!root || root.hidden) return;
    root.hidden = true; document.body.classList.remove('unknown-on'); sel = null; hover = null; paint();
    API.markBase(null);
  }
  // If a picture cannot load (offline, blocked), fall back to the drawn stand-in underneath it.
  // a picture that does not load (Wikimedia down or refusing) is replaced by the object's drawing, never left as an empty frame
  document.addEventListener('error', function (ev) {
    var t = ev.target; if (!t || !t.tagName || t.tagName.toLowerCase() !== 'image' || !t.closest) return;
    var host = t.closest('.iv-n') || t.closest('.un-pic'); if (!host || !D) return;
    var n = D.nodes[+host.getAttribute('data-i')]; if (!n) { t.remove(); return; }
    // Wikimedia refuses bursts of requests; one retry a few seconds later, at a slightly different address, usually loads
    if (!t.getAttribute('data-retry')) {
      t.setAttribute('data-retry', '1');
      var u = t.getAttribute('href'), again = u.replace(/\?utm_[^#]*$/, '') + (/\?utm_/.test(u) ? '' : '?retry=1');
      setTimeout(function () { t.setAttribute('href', again); }, 2500 + Math.random() * 3000);
      return;
    }
    n.imgFailed = true;
    var p = picOf(n);
    if (host.classList.contains('iv-n')) {
      var r = size(n); ['.frame', '.paper'].forEach(function (q) { var x = host.querySelector(q); if (x) x.remove(); }); t.remove();
      var g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'pl'); g.setAttribute('transform', 'translate(' + (-r) + ' ' + (-r) + ') scale(' + (r * 0.02).toFixed(4) + ')');
      g.innerHTML = plate(n, p); host.insertBefore(g, host.querySelector('.hitbox').nextSibling);
      host.classList.remove('photo'); host.classList.add('drawn');
    } else { host.innerHTML = plate(n, p); host.classList.remove('real'); host.classList.add('drawn'); }
  }, true);
  window.ATLAS_UNKNOWN_PIC = picSvg;
  window.ATLAS_UNKNOWN_OPEN = open;
  /* an old link to an entry that has since moved off the map: open this view on that entry */
  window.ATLAS_UNKNOWN_SELECT = function (id) {
    open(); var tries = 0;
    (function go() { var i = D && D.nodes ? D.nodes.findIndex(function (n) { return n.off && n.off.id === id; }) : -1;
      if (i >= 0 && root && !root.hidden) select(i, true); else if (tries++ < 40) setTimeout(go, 150); })();
  };
  window.ATLAS_UNKNOWN_CLOSE = close;
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && root && !root.hidden && document.activeElement && document.activeElement.id !== 'un-q' && sel != null) { sel = null; paint(); } });
})();
