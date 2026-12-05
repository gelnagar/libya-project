/* Drawn plates for the Intelligence view: what an entry shows when no free picture of it was found (owner, 5 Dec 2026:
   "construct a caricature or find a picture online"). Pictures that were found are in data/unknown-pics.js.
   Rule: a drawing is never a likeness. People are a solid bust with no face, marked only by their role (an officer's cap,
   a tie, a hat), and their panel says "Drawing, not a likeness". Places are drawn by kind (a runway from above, a walled
   compound, a quay and crane, a facade, tanks, a mast, a landscape, a town). Organisations show their initials; events their
   year. Entries off the map use the map's own drawing for their class (layer-icons.js).
   Flat, one ink colour, 100-unit square; the hard frame and the type badge are drawn by unknown.js. Same input, same plate:
   the only variation comes from the entry's own seed. */
(function () {
  function rnd(seed) { var s = (seed >>> 0) || 1; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function f(v) { return Math.round(v * 10) / 10; }
  var R = function (x, y, w, h) { return 'M' + f(x) + ' ' + f(y) + 'h' + f(w) + 'v' + f(h) + 'h' + f(-w) + 'z'; };
  var C = function (cx, cy, r) { return 'M' + f(cx - r) + ' ' + f(cy) + 'a' + f(r) + ' ' + f(r) + ' 0 1 0 ' + f(2 * r) + ' 0a' + f(r) + ' ' + f(r) + ' 0 1 0 ' + f(-2 * r) + ' 0z'; };
  var E = function (cx, cy, rx, ry) { return 'M' + f(cx - rx) + ' ' + f(cy) + 'a' + f(rx) + ' ' + f(ry) + ' 0 1 0 ' + f(2 * rx) + ' 0a' + f(rx) + ' ' + f(ry) + ' 0 1 0 ' + f(-2 * rx) + ' 0z'; };
  // each part is its own path, so parts that overlap stay solid (one path with several overlapping parts would cut holes)
  var solid = function (d, cls) { return String(d).split(/(?=M)/).filter(Boolean).map(function (x) { return '<path class="dw' + (cls ? ' ' + cls : '') + '" d="' + x + '"/>'; }).join(''); };
  var line = function (d, w) { return '<path class="dl" d="' + d + '" stroke-width="' + (w || 5) + '"/>'; };
  var text = function (t, y, size) { return '<text class="dt" x="50" y="' + y + '" font-size="' + size + '" text-anchor="middle">' + t + '</text>'; };

  /* ---------- people: a bust with no face ---------- */
  function bust(r, role, cx, cy, k) {
    cx = cx || 50; cy = cy || 0; k = k || 1;
    var hw = (13.5 + r() * 3) * k, hh = (16.5 + r() * 3) * k, hy = cy + 40 * k + (r() - 0.5) * 3, sw = (34 + r() * 6) * k, sh = cy + 70 * k + r() * 4;
    var head = E(cx, hy, hw, hh), neck = R(cx - 6 * k, hy + hh - 4 * k, 12 * k, 12 * k);
    var bottom = cy + 100 * k;
    var body = 'M' + f(cx - sw) + ' ' + f(bottom) + 'C' + f(cx - sw) + ' ' + f(sh) + ' ' + f(cx - sw * 0.5) + ' ' + f(sh - 6 * k) + ' ' + f(cx) + ' ' + f(sh - 7 * k) + 'C' + f(cx + sw * 0.5) + ' ' + f(sh - 6 * k) + ' ' + f(cx + sw) + ' ' + f(sh) + ' ' + f(cx + sw) + ' ' + f(bottom) + 'z';
    var cut = '', add = '';
    if (role === 'official' || role === 'leader' || role === 'trader') {   // collar and tie: the shirt is cut out of the jacket, the tie left in
      cut = 'M' + f(cx - 10 * k) + ' ' + f(sh - 7 * k) + 'L' + f(cx) + ' ' + f(sh + 18 * k) + 'L' + f(cx + 10 * k) + ' ' + f(sh - 7 * k) + 'z';
      add = 'M' + f(cx - 3 * k) + ' ' + f(sh - 5 * k) + 'h' + f(6 * k) + 'l' + f(1.5 * k) + ' ' + f(15 * k) + 'l' + f(-4.5 * k) + ' ' + f(4 * k) + 'l' + f(-4.5 * k) + ' ' + f(-4 * k) + 'z';
    } else if (role === 'militant') {   // officer's peaked cap and shoulder boards
      add = R(cx - hw - 4 * k, hy - hh * 0.55, (hw + 4 * k) * 2, 6 * k) + 'M' + f(cx - hw - 1 * k) + ' ' + f(hy - hh * 0.55) + 'Q' + f(cx) + ' ' + f(hy - hh * 1.45) + ' ' + f(cx + hw + 1 * k) + ' ' + f(hy - hh * 0.55) + 'z'
        + R(cx - sw * 0.85, sh + 1 * k, 16 * k, 5 * k) + R(cx + sw * 0.85 - 16 * k, sh + 1 * k, 16 * k, 5 * k);
      cut = R(cx - hw - 4 * k, hy - hh * 0.55 + 6 * k, (hw + 4 * k) * 2, 2.5 * k);
    } else if (role === 'agent') {   // brimmed hat, open collar
      add = R(cx - hw - 9 * k, hy - hh * 0.5, (hw + 9 * k) * 2, 5 * k) + R(cx - hw * 0.8, hy - hh * 1.15, hw * 1.6, hh * 0.7);
      cut = R(cx - hw - 9 * k, hy - hh * 0.5 + 5 * k, (hw + 9 * k) * 2, 2.5 * k) + 'M' + f(cx - 7 * k) + ' ' + f(sh - 7 * k) + 'L' + f(cx) + ' ' + f(sh + 9 * k) + 'L' + f(cx + 7 * k) + ' ' + f(sh - 7 * k) + 'z';
    } else {   // open collar
      cut = 'M' + f(cx - 7 * k) + ' ' + f(sh - 7 * k) + 'L' + f(cx) + ' ' + f(sh + 9 * k) + 'L' + f(cx + 7 * k) + ' ' + f(sh - 7 * k) + 'z';
    }
    return { d: head + neck + body + add, cut: cut };
  }
  function person(n, r) {
    var role = n.pic === 'person' ? 'dissident' : n.pic, b = bust(r, role);
    return solid(b.d) + (b.cut ? '<path class="dc" d="' + b.cut + '"/>' : '');
  }
  function group(n, r) {   // several people: two behind, one in front, parted by a gap in the paper colour
    var a = bust(r, 'dissident', 27, 6, 0.6), c = bust(r, 'dissident', 73, 6, 0.6), b = bust(r, n.pic === 'agent' ? 'agent' : 'dissident', 50, 20, 0.72);
    return solid(a.d) + solid(c.d) + solid(b.d, 'sep') + (b.cut ? '<path class="dc" d="' + b.cut + '"/>' : '');
  }

  /* ---------- places, by what they are ---------- */
  var PLACE = [
    [/air ?(field|base|port)|airport|airstrip|\bbase\b.*air|flight information/i, airfield],
    [/port|naval|shipyard|harbou?r|maritime|fishing|tanker|transshipment/i, port],
    [/prison|barrack|camp\b|camp no|military|installation|facility|headquarters|garrison|\bsam\b|guard|school|sabotage|mobili[sz]ation/i, compound],
    [/oil ?field|oil|refiner|plant|production|tuna|industrial|cw |chemical|nuclear|power station|technology cent/i, works],
    [/radio|station|mast|broadcast/i, mast],
    [/universit|college|court|secretariat|ministry|office|bureau|embassy|mission|congress|liaison|palace|villa|hotel|square/i, facade],
    [/lake|plain|coast|oasis|strip|gulf|waters|line\b|valley|desert|circuit/i, land]
  ];
  function airfield(r) {
    var a = -35 + r() * 70, out = '';
    out += '<g transform="rotate(' + f(a) + ' 50 50)">' + solid(R(10, 43, 80, 14)) + '<path class="dc" d="' + [20, 32, 44, 56, 68].map(function (x) { return R(x, 48.5, 7, 3); }).join('') + '"/>'
      + solid(R(30, 57, 6, 16) + R(30, 70, 40, 5) + R(64, 57, 6, 16)) + solid([28, 42, 56].map(function (x) { return 'M' + x + ' 88a6 6 0 0 1 12 0z'; }).join('')) + '</g>';
    return out;
  }
  function port(r) {
    var h = 30 + r() * 12;
    return solid(R(8, 62, 50, 10) + R(14, 72, 8, 20) + R(42, 72, 8, 20)) + line('M30 62V' + f(62 - h) + 'L' + f(70 + r() * 10) + ' ' + f(62 - h + 6) + 'M30 ' + f(62 - h + 10) + 'L52 62M' + f(66 + r() * 8) + ' ' + f(62 - h + 6) + 'v18', 4)
      + solid(R(60 + r() * 6, 50, 14, 12)) + line('M58 80q6-5 12 0t12 0t12 0M58 90q6-5 12 0t12 0t12 0', 4);
  }
  function compound(r) {
    var n = 2 + Math.floor(r() * 3), inner = '';
    for (var i = 0; i < n; i++) inner += R(26 + i * (48 / n), 34 + r() * 8, 48 / n - 5, 18 + r() * 14);
    return line(R(18, 22, 64, 64), 5) + solid(R(12, 16, 13, 13) + R(75, 16, 13, 13) + R(12, 79, 13, 13) + R(75, 79, 13, 13) + inner);
  }
  function works(r) {
    var t = 2 + Math.floor(r() * 2), out = '';
    for (var i = 0; i < t; i++) out += 'M' + (16 + i * 24) + ' 90v-' + f(20 + r() * 14) + 'a11 5 0 0 1 22 0V90z';
    return solid(out + R(70, 26, 7, 64) + R(10, 88, 80, 6)) + line('M73.5 26v-10M66 40h18M66 58h18M27 60h50', 4);
  }
  function mast() {
    return solid('M47 16h6l10 76H37z') + '<path class="dc" d="M50 30 56 84H44z"/>' + line('M30 26a26 26 0 0 0 0 30M70 26a26 26 0 0 1 0 30M20 18a40 40 0 0 0 0 46M80 18a40 40 0 0 1 0 46', 4);
  }
  function facade(r) {
    var cols = 4 + Math.floor(r() * 3), w = 60 / cols, out = 'M12 34 50 12 88 34z' + R(12, 36, 76, 6) + R(10, 84, 80, 6) + R(14, 78, 72, 6);
    for (var i = 0; i < cols; i++) out += R(16 + i * w + w * 0.18, 44, w * 0.5, 34);
    return solid(out);
  }
  function land(r) {
    var y = 54 + r() * 10;
    return solid('M10 90V' + f(y + 8) + 'Q30 ' + f(y - 6) + ' 50 ' + f(y + 4) + 'T90 ' + f(y) + 'V90z') + line('M10 ' + f(y - 14) + 'H90', 3)
      + solid(C(70 + r() * 10, 26 + r() * 6, 8));
  }
  function town(r) {
    var out = '', x = 10;
    while (x < 86) {
      var w = Math.min(10 + r() * 10, 90 - x), h = 18 + r() * 26;
      if (w < 5) break;
      out += R(x, 90 - h, w, h);
      if (r() < 0.35) out += 'M' + f(x) + ' ' + f(90 - h) + 'a' + f(w / 2) + ' ' + f(w / 2) + ' 0 0 1 ' + f(w) + ' 0z';
      x += w + 2;
    }
    var mx = 20 + r() * 60;
    return solid(out + R(mx, 20, 5, 70) + 'M' + f(mx - 1) + ' 20l3.5-8 3.5 8z');
  }
  function place(n, r) {
    for (var i = 0; i < PLACE.length; i++) if (PLACE[i][0].test(n.name + ' ' + (n.role || ''))) return PLACE[i][1](r);
    return town(r);
  }

  /* ---------- organisations, events, objects ---------- */
  var STOP = /^(of|the|and|in|for|to|a|al|el|de|on|at|from|by|des|du)$/i;
  function initials(name) {
    var w = String(name).replace(/['’]s\b/g, '').replace(/\(.*?\)|[.,'’]/g, ' ').split(/[\s\-–/]+/).filter(function (x) { return x && !STOP.test(x) && /^[A-Za-z]/.test(x); });
    return w.slice(0, 3).map(function (x) { return x[0].toUpperCase(); }).join('') || '?';
  }
  function org(n) {
    var t = initials(n.name);
    return line(R(14, 14, 72, 72), 4) + solid(R(14, 70, 72, 16)) + text(t, t.length > 2 ? 56 : 58, t.length > 2 ? 26 : 34);
  }
  function event(n) {
    var y = n.y0 ? String(n.y0) : '—';
    return solid(R(12, 14, 76, 7) + R(12, 79, 76, 7) + R(12, 26, 10, 4) + R(78, 26, 10, 4)) + text(y, 62, y.length > 3 ? 27 : 34);
  }
  function thing(n, r) {   // a weapon, a vessel, a company, a country: a crate seen at an angle
    return solid('M50 14 84 30 50 46 16 30z') + solid('M16 34 48 50v38L16 72zM84 34 52 50v38l32-16z') + '<path class="dc" d="M50 18 76 30 50 42 24 30z"/>';
  }
  var MANY = /\b(dissidents|assassins|forces|officials|exiles|students)\b/i;   // groups of people (not "People's Bureau")

  function offEntry(n) {   // an entry from the map with no known site: the map's own drawing for its class
    var key = (n.off.icon || n.off.layer), ic = window.ATLAS_ICONS && (window.ATLAS_ICONS[key] || window.ATLAS_ICONS[n.off.layer]);
    if (!ic) return event(n);
    return '<g transform="translate(23 ' + (n.y0 ? 12 : 20) + ') scale(2.25)"><g class="io">' + ic[0] + '</g><path class="dw eo" d="' + ic[1] + '"/></g>' + (n.y0 ? solid(R(14, 70, 72, 3)) + text(String(n.y0), 87, 15) : '');
  }

  /* what the plate is, for the panel's caption */
  function draw(n) {
    var r = rnd(n.seed || 7), body, kind = n.kind;
    if (n.off) body = offEntry(n);
    else if (kind === 'person') body = person(n, r);
    else if ((kind === 'unknown' || kind === 'org') && MANY.test(n.name)) body = group(n, r);
    else if (kind === 'place' || kind === 'mapped' || n.pic === 'place' || n.pic === 'airfield') body = place(n, r);
    else if (kind === 'org' || kind === 'state') body = org(n);
    else if (kind === 'event') body = event(n);
    else body = thing(n, r);
    return body;
  }
  function caption(n) {
    if (n.kind === 'person') return 'Drawing, not a likeness: no free picture of this person was found.';
    if ((n.kind === 'unknown' || n.kind === 'org') && MANY.test(n.name)) return 'Drawing, not a likeness: no picture of these people was found.';
    return 'Drawing: no free picture was found.';
  }
  window.ATLAS_DRAW = { plate: draw, caption: caption };
})();
