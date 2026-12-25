(function () {
  'use strict';

  var CFG = window.ATLAS_CONFIG || {};
  var LAYERS = window.ATLAS_LAYERS, LEVELS = window.ATLAS_LEVELS, SITES = window.ATLAS_SITES;
  var QS = window.ATLAS_QUESTIONS || {}, SPOTQ = window.ATLAS_SPOT_QUESTIONS || [], FEATQ = window.ATLAS_FEATURE_QUESTIONS || {};
  var LINKS = window.ATLAS_LINKS || [], UNPLACED = (window.ATLAS_UNPLACED || []).concat(window.ATLAS_UNPLACED_MORE || []), DISTRICTS = window.ATLAS_DISTRICTS;
  var OWNER = CFG.ownerName || 'the person who shared this map';
  var HOME = L.latLngBounds([32.79, 13.08], [32.91, 13.30]);
  var DESKTOP = window.matchMedia('(min-width: 900px)');
  var BY_ID = {};
  SITES.forEach(function (s, i) { BY_ID[s.id] = s; s.ref = 'TRP-' + LAYERS[s.layer].code + '-' + String(i + 1).padStart(3, '0'); });

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (attrs[k] == null) continue;
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function add(parent, child) { if (child) parent.appendChild(child); }
  /* On Cloudflare the map is open to anyone with the link, read-only. Family members sign in at /login
     for the AI and for adding to the map; the server checks that (worker.js), and the readable
     atlas_family cookie only tells this page which buttons to show. The old GitHub Pages copy still uses the relay. */
  var GATED = location.protocol !== 'file:' && !/github\.io$/.test(location.hostname);
  if (GATED) CFG.aiEndpoint = '/api';
  // the GitHub Pages copy has no sign-in of its own (/login is a missing page there): send it to the Worker's
  var LOGIN_URL = /^(gordonelnagar\.dev|gelnagar\.github\.io)$/.test(location.hostname) ? 'https://tripoli-atlas-ai.gsea2020.workers.dev/login' : '/login';
  var FAMILY = !GATED || /(?:^|;\s*)atlas_family=1/.test(document.cookie);
  var PUBLIC_VIEW = GATED && !FAMILY;      // visitors: read the map and family notes, no AI, no adding
  var AI_ON = !!CFG.aiEndpoint && !PUBLIC_VIEW;
  if (PUBLIC_VIEW) document.documentElement.classList.add('public-view');

  /* Visitor statistics for the owner dashboard (stats.html). Visits and what people open are queued and sent
     to /api in a few small batches per visit (no AI is involved). The server derives place and network from
     the connection and never stores the IP address itself. Only on the online map. */
  var TRACK = GATED ? [] : null, trackTimer = null;
  function track(k, id, name) {
    if (!TRACK) return;
    TRACK.push({ k: k, id: String(id || '').slice(0, 120), name: String(name || '').slice(0, 140), at: Date.now() });
    if (TRACK.length >= 30) flushTrack(); else if (!trackTimer) trackTimer = setTimeout(flushTrack, 60000);
  }
  function flushTrack(leaving) {
    clearTimeout(trackTimer); trackTimer = null;
    if (!TRACK || !TRACK.length) return;
    var now = Date.now(), data = JSON.stringify({ track: TRACK.splice(0, 40).map(function (e) {
      var o = { k: e.k, id: e.id, name: e.name, ago: now - e.at }; if (e.ref) o.ref = e.ref; if (e.lang) o.lang = e.lang; return o; }) });
    try {
      if (leaving && navigator.sendBeacon && navigator.sendBeacon('/api', new Blob([data], { type: 'text/plain' }))) return;
      fetch('/api', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: data }).catch(function () {});
    } catch (e) {}
  }
  if (TRACK) {
    var ref0 = document.referrer && document.referrer.indexOf(location.origin) !== 0 ? document.referrer : '';
    TRACK.push({ k: 'visit', id: location.pathname, name: '', at: Date.now(), ref: ref0, lang: (navigator.language || '').slice(0, 16) });
    trackTimer = setTimeout(flushTrack, 4000);
    addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flushTrack(true); });
    addEventListener('pagehide', function () { flushTrack(true); });
  }
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('atlas.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('atlas.' + k, JSON.stringify(v)); } catch (e) {} }
  };
  var session = {
    get: function (k) { try { return sessionStorage.getItem('atlas.' + k); } catch (e) { return null; } },
    set: function (k, v) { try { sessionStorage.setItem('atlas.' + k, v); } catch (e) {} }
  };
  var statusTimer;
  function status(msg, ms) {
    var s = $('status');
    clearTimeout(statusTimer);
    if (!msg) { s.hidden = true; return; }
    s.textContent = msg; s.hidden = false;
    if (ms) statusTimer = setTimeout(function () { s.hidden = true; }, ms);
  }
  // one drawing per layer, from layer-icons.js (rules: archive/design/not-claude-style.md); a layer without one falls back to its code letter
  var LAYER_ICON = {}; Object.keys(window.ATLAS_ICONS || {}).forEach(function (k) { LAYER_ICON[k] = window.ATLAS_ICON_SVG(k); });
  // Lighter tone of a layer colour for thin lines on the dark theme (markers keep the full colour and a white outline).
  function lt(c) { return c; }
  /* Flat marker shapes. Each layer has a shape and a colour, so no category is told apart by colour alone. */
  var SHAPE = { circle: '<circle cx="7" cy="7" r="5.4"/>', square: '<rect x="1.6" y="1.6" width="10.8" height="10.8"/>', diamond: '<path d="M7 .7 13.3 7 7 13.3.7 7z"/>', triangle: '<path d="M7 1.1 13.4 12.6H.6z"/>', tridown: '<path d="M.6 1.4h12.8L7 12.9z"/>' };
  function shapeSvg(shape, color, cls) { return '<svg class="shp' + (cls ? ' ' + cls : '') + '" viewBox="0 0 14 14" aria-hidden="true" style="--c:' + color + '">' + (SHAPE[shape] || SHAPE.square) + '</svg>'; }
  function codeHtml(k) { return LAYER_ICON[k] || LAYERS[k].code; }
  // an entry may carry a class of its own (`icon`, set by data/regions/zz-icons.js): it decides the drawing, never the shape or colour
  var SITE_ICON = Object.assign({}, LAYER_ICON, { university: LAYER_ICON.education });
  function siteCode(s) { return SITE_ICON[s.icon] || codeHtml(s.layer); }
  function glyph(layerKey) { var lay = LAYERS[layerKey]; return h('span', { class: 'glyph g-shp', html: shapeSvg(lay.shape, lay.color) }); }
  function km(m) { return m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1) + ' km'; }

  /* ---------- map ---------- */
  var map = L.map('map', { zoomControl: false, preferCanvas: true, maxZoom: 19, minZoom: 9 });
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);
  map.fitBounds(HOME);

  var OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  var ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  /* Light and Dark are OpenStreetMap tiles with a grey or night filter (see .tiles-light / .tiles-dark in index.html).
     CARTO's grey maps now show an "API key required" watermark, Esri's were unreliable, and OSM needs no key. */
  // On the site's own domain the Worker keeps these squares in Cloudflare's cache (/tile/, worker.js). Only that address uses it:
  // the GitHub Pages copy and the local test server have no Worker, and the cache does not work on workers.dev. Name each host
  // that has the route; every other host asks OpenStreetMap directly, so an unknown address never gets a blank map.
  var OSM_BASE = location.hostname === 'tripoli.gordonelnagar.dev' ? '/tile/' : 'https://tile.openstreetmap.org/';
  var OSM_URL = OSM_BASE + '{z}/{x}/{y}.png';
  // keepBuffer: rows of tiles kept and loaded beyond the edge of the view, so panning shows map instead of grey (Leaflet default 2)
  var TILE_OPT = { keepBuffer: 6, updateWhenIdle: false };
  var BASEMAPS = {
    light: { name: 'Light', note: 'Neutral', layers: [L.tileLayer(OSM_URL, L.extend({ maxZoom: 19, className: 'tiles-light', attribution: OSM_ATTR }, TILE_OPT))] },
    dark: { name: 'Dark', note: 'Low light', layers: [L.tileLayer(OSM_URL, L.extend({ maxZoom: 19, className: 'tiles-dark', attribution: OSM_ATTR }, TILE_OPT))] },
    satellite: { name: 'Satellite', note: 'Aerial imagery', layers: [
      L.tileLayer(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', L.extend({ maxNativeZoom: 18, maxZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' }, TILE_OPT)),
      L.tileLayer(ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 18, maxZoom: 19 })
    ] },
    street: { name: 'Streets', note: 'Road network', layers: [L.tileLayer(OSM_URL, L.extend({ maxZoom: 19, attribution: OSM_ATTR }, TILE_OPT))] },
    terrain: { name: 'Terrain', note: 'Relief', layers: [L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { subdomains: 'abc', maxNativeZoom: 17, maxZoom: 19, attribution: OSM_ATTR + ', SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a>' })] }
  };
  var currentBase = null;
  function setBase(key) {
    if (window.ATLAS_UNKNOWN_CLOSE) window.ATLAS_UNKNOWN_CLOSE();
    if (!BASEMAPS[key]) key = 'light';
    if (currentBase) BASEMAPS[currentBase].layers.forEach(function (l) { map.removeLayer(l); });
    BASEMAPS[key].layers.forEach(function (l) { l.addTo(map); });
    currentBase = key; store.set('base2', key);
    document.querySelectorAll('#basemaps button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.key === key ? 'true' : 'false'); });
  }
  var THUMB_Z = 12, THUMB_X = Math.floor((13.19 + 180) / 360 * Math.pow(2, THUMB_Z)), THUMB_LA = 32.885 * Math.PI / 180,
      THUMB_Y = Math.floor((1 - Math.log(Math.tan(THUMB_LA) + 1 / Math.cos(THUMB_LA)) / Math.PI) / 2 * Math.pow(2, THUMB_Z));
  Object.keys(BASEMAPS).forEach(function (k) {
    var tz = THUMB_Z, tx = THUMB_X, ty = THUMB_Y;
    var tile = { light: OSM_BASE + tz + '/' + tx + '/' + ty + '.png', dark: OSM_BASE + tz + '/' + tx + '/' + ty + '.png',
      satellite: ESRI + 'World_Imagery/MapServer/tile/' + tz + '/' + ty + '/' + tx,
      street: OSM_BASE + tz + '/' + tx + '/' + ty + '.png',
      terrain: 'https://a.tile.opentopomap.org/' + tz + '/' + tx + '/' + ty + '.png' }[k];
    $('basemaps').appendChild(h('button', { 'data-key': k, 'aria-pressed': 'false', onclick: function () { setBase(k); } },
      [h('span', { class: 'thumb' + (k === 'light' || k === 'dark' ? ' tiles-' + k : ''), style: 'background-image:url(' + tile + ')' }), h('span', { class: 'nm', text: BASEMAPS[k].name }), h('small', { text: BASEMAPS[k].note })]));
  });

  $('basemaps').appendChild(h('button', { 'data-key': 'unknown', 'aria-pressed': 'false', title: 'Entity graph of people, groups and places linked in the declassified files', onclick: function () { if (window.ATLAS_UNKNOWN_OPEN) window.ATLAS_UNKNOWN_OPEN(); } },
    [h('span', { class: 'thumb un-thumb', html: '<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M14 44 38 18 62 40 86 14M38 18 50 50M62 40 86 46" stroke="#5a5650" stroke-width="1.6" fill="none"/><rect x="8" y="38" width="12" height="12" fill="#26262a" stroke="#4a4a50"/><rect x="32" y="12" width="12" height="12" fill="#26262a" stroke="#4a4a50"/><rect x="56" y="34" width="12" height="12" fill="#26262a" stroke="#4a4a50"/><rect x="80" y="8" width="12" height="12" fill="#26262a" stroke="#b0405c"/><rect x="44" y="44" width="12" height="12" fill="#26262a" stroke="#4a4a50"/><rect x="80" y="40" width="12" height="12" fill="#26262a" stroke="#4a4a50"/></svg>' }),
     h('span', { class: 'nm', text: 'Intelligence' }), h('small', { text: 'Entity graph: people, groups, places' })]));

  /* ---------- state ---------- */
  var DEFAULT_ON = { detention: true, security: true, military: true, airstrike: true, battle: true, massacre: true, power: true, landmark: true, districts: true, rings: true, labels: true, grid: true, timeline: false };
  var active = Object.assign({}, DEFAULT_ON, store.get('layers3', {}));
  active.timeline = store.get('timeline2', false);   // hidden by default; an older saved 'on' is ignored, only the Settings switch turns it on
  var PERIODS = { pre: 'Before 1969', main: '1969–2011', post: 'After 2011' };
  var periods = Object.assign({ pre: true, main: true, post: true }, store.get('periods', {}));
  function save() { store.set('layers3', active); store.set('periods', periods); store.set('timeline2', !!active.timeline); }

  function span(s) {
    var a = s.y0 == null ? 1969 : s.y0, b = s.y1 == null ? (s.y0 == null ? 2011 : s.y0) : s.y1;
    return [a, b];
  }
  var whenRange = store.get('when', [1969, 2011]), sure = 'all'; // the “how sure” filter was removed; every pin shows its own evidence tag
  var SURE_OK = { doc: { documented: 1 }, testimony: { documented: 1, testimony: 1, context: 1 }, all: null };
  function inPeriod(s) { var r = span(s); return r[1] >= whenRange[0] && r[0] <= whenRange[1]; }
  function sureOk(s) { var ok = SURE_OK[sure]; return !ok || !!ok[s.level]; }
  /* Every pin belongs to a region ("tripoli" unless its data file says otherwise, see public/data/regions/). The regions in view
     are drawn, listed and counted together: the one in the middle of the screen and every other one that fits on it whole.
     A region the reader has just clicked open counts alone until they move the map. curRegion is the open one (title, share link). */
  var curRegion = 'tripoli', inView = { tripoli: 1 }, opened = null, REGS = (window.ATLAS_REGIONS || []).filter(function (r) { return r.status === 'published' && r.box; });
  function regionOf(s) { return s.region || 'tripoli'; }
  function visible(s) { return !!inView[regionOf(s)] && !!active[s.layer] && inPeriod(s) && sureOk(s); }
  // the region a point lies in; where regions overlap (Tripoli inside Greater Tripolitania) the smaller one wins
  function regionAt(lat, lon) {
    var best = null, bestA = Infinity;
    REGS.forEach(function (r) { var b = r.box, a = (b[1][0] - b[0][0]) * (b[1][1] - b[0][1]); if (a < bestA && lat >= b[0][0] && lat <= b[1][0] && lon >= b[0][1] && lon <= b[1][1]) { best = r.id; bestA = a; } });
    return best;
  }
  function regionsInView() {
    var o = {}, b = map.getBounds(), c = map.getCenter(), mid = regionAt(c.lat, c.lng);
    if (opened) { o[opened.id] = 1; return o; }
    REGS.forEach(function (r) { if (b.contains(r.box)) o[r.id] = 1; });
    if (mid) o[mid] = 1;
    if (map.getZoom() >= 9 || !Object.keys(o).length) o[curRegion] = 1;   // 9: closer in than the country view, where the open region's pins are drawn
    return o;
  }
  function inViewNames() {
    var on = REGS.filter(function (r) { return inView[r.id]; });
    return on.length > 1 && on.length === REGS.length ? 'All regions' : on.map(function (r) { return window.ATLAS_LANG === 'ar' ? r.ar : r.name; }).join(' + ');
  }
  var openedZ = null;   // the zoom a region was opened at: its pins stay drawn at that zoom and closer
  function openRegion(id) { curRegion = id; opened = { id: id, at: null }; }
  map.on('moveend', function () {
    var c = map.getCenter(), z = map.getZoom(), was = Object.keys(inView).sort().join();
    if (opened && !opened.at) openedZ = z; else if (openedZ != null && z < openedZ) openedZ = null;
    if (opened) { if (!opened.at) opened.at = { c: c, z: z }; else if (z !== opened.at.z || map.project(c, z).distanceTo(map.project(opened.at.c, z)) > 40) opened = null; }
    if (Object.keys(regionsInView()).sort().join() !== was) refresh();
  });

  /* ---------- historical markers ---------- */
  var siteLayer = L.layerGroup().addTo(map), ringLayer = L.layerGroup().addTo(map), linkLayer = L.layerGroup().addTo(map);
  var markers = {}, rings = {};

  // Spread markers that share a spot so each stays tappable (screen offset only; position unchanged).
  var spots = {};
  SITES.forEach(function (s) { var k = s.lat.toFixed(3) + ',' + s.lon.toFixed(3); (spots[k] = spots[k] || []).push(s); });
  Object.keys(spots).forEach(function (k) {
    var g = spots[k];
    g.forEach(function (s, i) {
      if (g.length < 2) { s.dx = 0; s.dy = 0; return; }
      var a = -Math.PI / 2 + i * 2 * Math.PI / g.length;
      s.dx = Math.round(Math.cos(a) * 20); s.dy = Math.round(Math.sin(a) * 20);
    });
  });

  // prisons, security, seats of power and landmarks keep their drawing at every zoom, larger than the rest and drawn on top
  var PRI = { detention: 1, security: 1, power: 1, landmark: 1 };
  function siteIcon(s) {
    var lay = LAYERS[s.layer];
    return L.divIcon({ className: '', iconSize: [24, 24], iconAnchor: [12 - s.dx, 12 - s.dy],
      html: '<div class="mk ' + lay.shape + (PRI[s.layer] ? ' pri' : '') + ' v-' + s.level + '" style="--c:' + lay.color + '">' + shapeSvg(lay.shape, lay.color) + '<span class="mkI">' + (SITE_ICON[s.icon] || LAYER_ICON[s.layer] || '') + '</span></div>' });
  }
  SITES.forEach(function (s) {
    var lay = LAYERS[s.layer];
    var icon = siteIcon(s);
    markers[s.id] = L.marker([s.lat, s.lon], { icon: icon, title: s.name, keyboard: true, riseOnHover: true, zIndexOffset: PRI[s.layer] ? 600 : 0 })
      .bindTooltip(s.name, { permanent: true, direction: 'right', offset: [9 + s.dx, s.dy], className: 'site-label', interactive: false })
      .on('click', function () { openSite(s); })
      .on('mouseover', function () { hoverCard([s.lat, s.lon], lay.color, siteCode(s), s.name, [['When', s.period], ['Type', (window.ATLAS_ICON_CLASSES || {})[s.icon] || lay.label], ['Evidence', LEVELS[s.level]], ['Accuracy', locLabel(s)]], [s.dx, -8 + s.dy]); })
      .on('mouseout', hideCard);
    rings[s.id] = L.circle([s.lat, s.lon], { radius: s.r * 1000, color: lt(lay.color), weight: 1.2, dashArray: '5 5', fillColor: lt(lay.color), fillOpacity: 0.03, interactive: false }); rings[s.id]._base = lay.color;
  });

  /* Since 4 Dec 2026 entries whose sources name only the town are moved off the map at load (ATLAS_OFFMAP, shown in the
     Intelligence view), so normally none reaches this code; it stays for any that do.
     Entries whose sources name only the town (pos 'town') keep the town centre as their position. Each is still drawn as its own
     marker: spreadMarkers() below lays the markers of a region out so that none covers another, with a thin line back to the true
     point. A dashed ring around the town centre shows how wide "somewhere in this town" is. */
  var townLayer = L.layerGroup().addTo(map), TOWNS = {};
  SITES.forEach(function (s) {
    if (s.pos !== 'town') return;
    var k = regionOf(s) + '|' + s.lat.toFixed(3) + ',' + s.lon.toFixed(3);
    var g = TOWNS[k] || (TOWNS[k] = { lat: s.lat, lon: s.lon, r: 0, list: [] });
    g.list.push(s); g.r = Math.max(g.r, s.r || 0);
  });
  Object.keys(TOWNS).forEach(function (k) {
    var g = TOWNS[k];
    g.ring = L.circle([g.lat, g.lon], { radius: g.r * 1000, color: '#738091', weight: 1, dashArray: '4 4', fill: false, interactive: false });
  });
  function syncTowns() {
    Object.keys(TOWNS).forEach(function (k) {
      var g = TOWNS[k], on = g.list.some(function (s) { return siteLayer.hasLayer(markers[s.id]); });
      if (on) { if (!townLayer.hasLayer(g.ring)) townLayer.addLayer(g.ring); } else townLayer.removeLayer(g.ring);
    });
  }
  function locLabel(s) { return (s.pos === 'town' ? 'Town centre (site not known), ± ' : s.posBasis === 'inferred' ? 'Estimated, ± ' : s.posBasis === 'named' ? 'Named place, ± ' : '± ') + s.r + ' km'; }


  /* Spread icons that sit on top of each other (Bab al-Aziziya, Abu Salim, the airfield...). Done in screen pixels at the current zoom:
     icons closer than one icon width are fanned out around their middle, each keeps a thin line back to its true position.
     Below zoom 13 nothing moves (a whole-city view); above ~17 the places separate on their own. */
  var leaderLayer = L.layerGroup().addTo(map);
  /* A thin line and a dot tie each moved icon to its true point at every zoom; the selected entry's line is drawn stronger. */
  var lastOff = {}, lastVis = [];
  function drawLeaders() {
    var z = map.getZoom(), close = z >= 15; leaderLayer.clearLayers();
    if (REGS.length && z < 9 && !(openedZ != null && z >= openedZ)) return;   // country view: the pins are not drawn, so neither are their lines
    lastVis.forEach(function (s) {
      var o = lastOff[s.id]; if (!o || (o.hub && Math.abs(o.dx) < 4 && Math.abs(o.dy) < 4) || !siteLayer.hasLayer(markers[s.id])) return;
      var lay = LAYERS[s.layer], from = map.unproject(o.p, z), to = map.unproject(L.point(o.p.x + o.dx, o.p.y + o.dy), z), sel = s.id === selected;
      L.polyline([from, to], { color: sel ? lay.color : '#738091', weight: sel ? 2 : 1, opacity: sel ? 1 : close ? .9 : .5, interactive: false }).addTo(leaderLayer);
      L.circleMarker(from, { radius: sel ? 3.5 : close ? 2 : 1.5, color: sel ? '#fff' : '#738091', weight: 1, fillColor: lay.color, fillOpacity: 1, opacity: sel || close ? 1 : .7, interactive: false }).addTo(leaderLayer);
    });
  }
  function spreadMarkers() {
    var z = map.getZoom(), vis = SITES.filter(function (s) { return siteLayer.hasLayer(markers[s.id]); }), changed = [];
    leaderLayer.clearLayers();
    var pts = vis.map(function (s) { return { s: s, p: map.project([s.lat, s.lon], z), g: -1 }; }), groups = [];
    var city = pts.filter(function (a) { return regionOf(a.s) === 'tripoli'; }), rest = pts.filter(function (a) { return regionOf(a.s) !== 'tripoli'; });
    /* The layout is worked out over every entry, shown or not, so switching a layer or a year never moves the pins that stay
       (owner, 23 Dec 2026). Only what is on the map is drawn; positions in the data are never changed. */
    var allPts = SITES.map(function (s) { return { s: s, p: map.project([s.lat, s.lon], z) }; });
    city = SITES.filter(function (x) { return regionOf(x) === 'tripoli'; }).map(function (x) { return { s: x, p: map.project([x.lat, x.lon], z), g: -1 }; });   // Tripoli's fans are worked out over every entry too
    if (z >= 13) city.forEach(function (a, i) {
      if (a.g >= 0) return; var g = groups.length; groups.push([a]); a.g = g;
      city.forEach(function (b) { if (b.g < 0 && Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y) < (PRI[a.s.layer] || PRI[b.s.layer] ? 20 : 15)) { b.g = g; groups[g].push(b); } });
    });
    var off = {};
    /* Outside Tripoli every entry is its own marker at every zoom and none may cover another (owner, Dec 2026): entries with a
       position of their own are placed first, places before events, so they keep their point; the rest take the nearest free spot. */
    /* Outside Tripoli every entry is its own marker at every zoom and none may cover another (owner, Dec 2026): entries with a
       position of their own are placed first, places before events, so they keep their point; the rest take the nearest free spot.
       Tripoli is laid out the same way below zoom 13, where its pins used to sit on top of each other; from zoom 13 it keeps its fans.
       The grid follows the size the icons are drawn at, so no pin moves further than it must. */
    if (z >= (REGS.length ? 9 : 0) || (openedZ != null && z >= openedZ) || z < 13) {
      var EV = { airstrike: 1, battle: 1, massacre: 1 }, cell = z <= 10 ? 20 : z <= 12 ? 24 : 26;
      var rank = function (s) { return (s.pos === 'town' ? 4 : 0) + (s.y0 == null ? 0 : EV[s.layer] ? 2 : 1); };
      var lay = allPts.filter(function (a) { var tri = regionOf(a.s) === 'tripoli'; return tri ? z < 13 : (z >= (REGS.length ? 9 : 0) || (openedZ != null && z >= openedZ)); });
      var ord = lay.sort(function (a, b) { return rank(a.s) - rank(b.s) || (a.s.y0 || 0) - (b.s.y0 || 0) || (a.s.id < b.s.id ? -1 : 1); });
      var sp = window.ATLAS_SPREAD(ord.map(function (a) { return { id: a.s.id, x: a.p.x, y: a.p.y }; }), cell);
      ord.forEach(function (a) { var o = sp[a.s.id]; if (o.dx || o.dy) off[a.s.id] = { dx: o.dx, dy: o.dy, p: a.p }; });
    }
    groups.forEach(function (g) {
      if (g.length < 2) return;
      var cx = 0, cy = 0; g.forEach(function (a) { cx += a.p.x; cy += a.p.y; }); cx /= g.length; cy /= g.length;
      g.sort(function (a, b) { return Math.atan2(a.p.y - cy, a.p.x - cx) - Math.atan2(b.p.y - cy, b.p.x - cx) || (a.s.id < b.s.id ? -1 : 1); });
      // a place with events on it (the compound with its attacks and strikes) stays in the middle; the events fan out around it
      var EVT = { airstrike: 1, battle: 1, massacre: 1 }, hubs = g.filter(function (a) { return !EVT[a.s.layer]; }), hub = hubs.length === 1 && g.length > 2 ? hubs[0] : (hubs.length === 1 && g.length === 2 ? hubs[0] : null);
      if (hub) { off[hub.s.id] = { dx: Math.round(cx - hub.p.x), dy: Math.round(cy - hub.p.y), p: hub.p, hub: true }; g = g.filter(function (a) { return a !== hub; }); }
      var n = g.length, rings = n <= 8 ? [n] : [6, n - 6], k = 0, wide = g.some(function (a) { return PRI[a.s.layer]; }) || hub ? 1.35 : 1;
      rings.forEach(function (m, ri) {
        var R = ri ? 38 + Math.max(0, m - 12) * 2 : (hub ? Math.max(22, 14 / Math.sin(Math.PI / Math.max(m, 3))) : Math.max(14, 11 / Math.sin(Math.PI / Math.max(m, 3))));
        if (ri === 0 && n > 8) R = 21;
        R *= wide;
        for (var j = 0; j < m; j++, k++) {
          var ang = -Math.PI / 2 + (j + (ri ? .5 : 0)) * 2 * Math.PI / m, a = g[k];
          off[a.s.id] = { dx: Math.round(cx + Math.cos(ang) * R - a.p.x), dy: Math.round(cy + Math.sin(ang) * R - a.p.y), p: a.p };
        }
      });
    });
    SITES.forEach(function (s) {
      var o = off[s.id], dx = o ? o.dx : 0, dy = o ? o.dy : 0;
      if (s.dx !== dx || s.dy !== dy) { s.dx = dx; s.dy = dy; changed.push(s); }
    });
    changed.forEach(function (s) {
      var m = markers[s.id], on = siteLayer.hasLayer(m);
      m.setIcon(siteIcon(s));
      var left = s.dx < -4;   // icons fanned to the left keep their name on the left, so labels do not cover the neighbours
      m.unbindTooltip().bindTooltip(s.name, { permanent: true, direction: left ? 'left' : 'right', offset: [(left ? -9 : 9) + s.dx, s.dy], className: 'site-label', interactive: false });
    });
    lastOff = off; lastVis = vis; drawLeaders();
    if (selected && markers[selected]) markSelected(selected);
  }
  map.on('zoomend', spreadMarkers);
  map.on('zoomend', function () { syncRings(); });
  /* Uncertainty rings: only for the selected place and the places connected to it. */
  function ringIds() { var o = {}; if (!selected) return o; o[selected] = 1; if (typeof CONN !== 'undefined') CONN.forEach(function (c) { if (c.a === selected) o[c.b] = 1; else if (c.b === selected) o[c.a] = 1; }); return o; }
  function syncRings() { var ids = ringIds(); SITES.forEach(function (s) { var r = rings[s.id], want = siteLayer.hasLayer(markers[s.id]) && active.rings && !!ids[s.id]; if (want) r.setStyle(s.id === selected ? { weight: 2.2, dashArray: '6 4', fillOpacity: 0.06 } : { weight: 1.4, dashArray: '2 5', fillOpacity: 0.02 }); if (want && !ringLayer.hasLayer(r)) ringLayer.addLayer(r); else if (!want) ringLayer.removeLayer(r); }); }

  var districtLayer = L.layerGroup();
  DISTRICTS.forEach(function (d) {
    L.marker([d[2], d[3]], { keyboard: false, zIndexOffset: -2000, title: 'About ' + d[0],
      icon: L.divIcon({ className: '', iconSize: [160, 34], iconAnchor: [80, 17], html: '<div class="district">' + d[0] + '<span>' + d[1] + '</span></div>' }) })
      .on('click', function () { var a = areaByName(d[0]) || areaByName(d[1]); if (a) openArea(a); else openSpot(L.latLng(d[2], d[3])); }).addTo(districtLayer);
  });

  var gridLayer = L.layerGroup();
  (function () {
    var st = { color: '#4c90f0', weight: 1, opacity: 0.16, interactive: false };
    for (var lat = 32.55; lat <= 33.0001; lat += 0.05) L.polyline([[lat, 12.8], [lat, 13.6]], st).addTo(gridLayer);
    for (var lon = 12.8; lon <= 13.6001; lon += 0.05) L.polyline([[32.5, lon], [33.05, lon]], st).addTo(gridLayer);
  })();

  /* opacity by time: drag the timeline cursor; places appear when they occur, are bright while active and fade after */
  var timeYear = null, playTimer = null;
  function activeAt(s, y) { var r = span(s); return y >= r[0] && y <= r[1] + (r[1] === r[0] ? 1 : 0); }
  var cardTip = null;
  function hoverCard(ll, color, code, title, rows, off) {
    if (!DESKTOP.matches) return;
    var html = '<div class="fy-card" style="--c:' + color + '"><div class="ch"><i>' + (/^<svg/.test(code) ? code : esc(code)) + '</i>' + esc(title) + '</div>' +
      rows.filter(function (r) { return r[1]; }).map(function (r) { return '<div class="cr"><span>' + esc(r[0]) + '</span><span>' + esc(r[1]) + '</span></div>'; }).join('') + '</div>';
    if (!cardTip) cardTip = L.tooltip({ direction: 'top', className: 'fy-tip', opacity: 1, interactive: false });
    cardTip.options.offset = off || [0, -20];
    cardTip.setLatLng(ll).setContent(html); map.openTooltip(cardTip);
  }
  function hideCard() { if (cardTip) map.closeTooltip(cardTip); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  // the Places list holds every pin; only those of the regions in view are shown
  function syncPlaces() { var b = $('places').children, i; for (i = 0; i < b.length; i++) b[i].hidden = !inView[b[i].getAttribute('data-r')]; }
  function refresh() {
    inView = regionsInView();
    syncPlaces();
    if (typeof shareSync === "function") shareSync();
    SITES.forEach(function (s) {
      var on = visible(s) && (timeYear == null || span(s)[0] <= timeYear) && (!timeRange || (span(s)[1] >= timeRange[0] && span(s)[0] <= timeRange[1]));
      if (on) { if (!siteLayer.hasLayer(markers[s.id])) siteLayer.addLayer(markers[s.id]); markers[s.id].setOpacity(timeYear == null || activeAt(s, timeYear) ? 1 : 0.3); }
      else siteLayer.removeLayer(markers[s.id]);
      if (on && active.rings && ringIds()[s.id]) { if (!ringLayer.hasLayer(rings[s.id])) ringLayer.addLayer(rings[s.id]); }
      else ringLayer.removeLayer(rings[s.id]);
    });
    syncTowns();
    if (active.districts) districtLayer.addTo(map); else map.removeLayer(districtLayer);
    if (active.grid) gridLayer.addTo(map); else map.removeLayer(gridLayer);
    $('timeline').hidden = !active.timeline;
    document.body.classList.toggle('no-timeline', !active.timeline);
    zoomClasses();
    drawTimeline();
    spreadMarkers();
    declutter();
    if (typeof syncEraChips === 'function') syncEraChips();
    if (selected) markSelected(selected);
    save();
    if (typeof syncHoods === 'function' && hoodLayer) { clearHoodHide(); syncHoods(); }
    if (typeof syncFilters === 'function') syncFilters();
    syncLegends();
  }
  // both legends (the box on the map and the Legend tab) follow the regions in view and the layers switched on
  function syncLegends() { if (!$('legend-body').hidden) drawLegend(); if (typeof API !== 'undefined' && API && API.onRefresh) API.onRefresh(); }
  /* keep map labels from overlapping: place labels in priority order and hide any that would collide */
  var declutterTimer;
  function declutter() {
    clearTimeout(declutterTimer);
    declutterTimer = setTimeout(function () {
      var c = map.getContainer();
      var els = [].slice.call(c.querySelectorAll('.leaflet-tooltip.site-label')).concat([].slice.call(c.querySelectorAll('.district')));
      els.forEach(function (e) { e.classList.remove('lbl-hide'); });
      var placed = [], marks = [].slice.call(c.querySelectorAll('.leaflet-marker-icon .mk')).map(function (m) { return m.getBoundingClientRect(); });
      var hit = function (r, list, pad) { return list.some(function (q) { return r.left < q.right + pad && r.right > q.left - pad && r.top < q.bottom + pad && r.bottom > q.top - pad; }); };
      els.forEach(function (e) {
        var r = e.getBoundingClientRect(); if (!r.width) return;
        var isDistrict = e.classList.contains('district');
        if (hit(r, placed, 3) || (isDistrict && hit(r, marks, 0)) || (!isDistrict && hit(r, marks, -3))) e.classList.add('lbl-hide'); else placed.push(r);
      });
    }, 60);
  }
  map.on('zoomend moveend', declutter);
  function zoomClasses() {
    var z = map.getZoom(), el = map.getContainer();
    el.classList.toggle('hide-labels', !active.labels || z < 14);
    el.classList.toggle('hide-districts', z < 12);
    el.classList.toggle('hide-osm-icons', z < 13);
    el.classList.toggle('z-icons', z >= 15); // close in, markers show the layer's drawing as well as its shape
    el.classList.toggle('z-far', z <= 10); el.classList.toggle('z-mid', z === 11 || z === 12); // sizes of the priority icons
  }
  map.on('zoomend', zoomClasses);

  /* ---------- layer panel ---------- */
  var inputs = {};
  function toggleRow(key, label, note, checked, onchange, lead, count) {
    var input = h('input', { type: 'checkbox', id: 'tg-' + key });
    input.checked = !!checked;
    input.addEventListener('change', function () { onchange(input.checked); });
    inputs[key] = input;
    return h('label', { class: 'toggle', for: 'tg-' + key }, [input, lead || null, h('span', { class: 't' }, [label, note ? h('small', { text: note }) : null]), count != null ? h('span', { class: 'n', text: String(count) }) : null]);
  }
  var NOTES = {
    detention: 'Prisons and interrogation sites', security: 'Security service and police buildings',
    military: 'Bases and training sites', airstrike: 'The April 1986 US raid, 2011 NATO strikes and 2014 raids', battle: 'Gun battles, coup attempts and attacks, 1979–2025', massacre: 'Killings, executions and crackdowns',
    power: 'Bab al-Aziziya and the old royal palace', landmark: 'Squares, campuses and events'
  };
  Object.keys(LAYERS).forEach(function (k) {
    var n = SITES.filter(function (s) { return s.layer === k; }).length;
    $('hist-toggles').appendChild(toggleRow(k, LAYERS[k].label, NOTES[k], active[k], function (v) { active[k] = v; refresh(); }, glyph(k), n));
  });
  [['districts', 'District names', 'English and Arabic, approximate'],
   ['rings', 'Uncertainty rings', 'Dashed ring: the selected place is somewhere inside it. Dotted rings: the places connected to it. A ring marks an area, not a building'],
   ['labels', 'Place names on markers', 'Shown when zoomed in'],
   ['grid', 'Coordinate grid', 'Lines every 0.05°'],
   ['timeline', 'Timeline bar', 'Computer screens only']].forEach(function (d) {
    $('display-toggles').appendChild(toggleRow(d[0], d[1], d[2], active[d[0]], function (v) { active[d[0]] = v; refresh(); }));
  });
  /* historical map overlays (see archive/maps/overlays.json) */
  var OVERLAYS = window.ATLAS_OVERLAYS || [], overlayLayers = {}, overlayOn = store.get('omaps', {}), overlayOpacity = store.get('omapsOp', {});
  /* Tiles that exist, by layer (data/overlays.js). The map asks only for those, and the year label can tell "still loading" from
     "no picture was taken here". A layer without a list is asked for everywhere, as before. */
  var TILES = window.ATLAS_OVERLAY_TILES || {}, overlayBusy = {};
  function hasTile(id, z, x, y) {
    var t = TILES[id], c = t && t[z] && t[z][x];
    return !t || !!c && c.some(function (r) { return y >= r[0] && y <= r[1]; });
  }
  var OVERLAY_Z = 9;   // the layers are drawn from this zoom on
  function overlayInView(o) {
    if (map && map.getZoom() < OVERLAY_Z) return false;
    var t = TILES[o.id]; if (!t || !map) return true;
    var z = Math.max(o.minNative || 0, Math.min(o.maxZoom, Math.round(map.getZoom()))), size = o.tileSize || 256, b = map.getPixelBounds(), k = Math.pow(2, z - map.getZoom()), lv = z + (o.zoomOffset || 0);
    var x0 = Math.floor(b.min.x * k / size), x1 = Math.floor(b.max.x * k / size), y0 = Math.floor(b.min.y * k / size), y1 = Math.floor(b.max.y * k / size);
    for (var x = x0; x <= x1; x++) for (var y = y0; y <= y1; y++) if (hasTile(o.id, lv, x, y)) return true;
    return false;
  }
  /* listed pictures that could not be fetched (no connection): asked for again when the connection is back or the map is moved */
  var overlayMissed = {};
  function missed(id) { return overlayMissed[id] = (overlayMissed[id] || []).filter(function (t) { return t.parentNode && !t.naturalWidth; }); }
  function askAgain() { Object.keys(overlayMissed).forEach(function (id) { var T = missed(id); overlayMissed[id] = []; T.forEach(function (t) { t.src = t.src; }); }); }
  window.addEventListener('online', askAgain);
  var badgeWas = '';
  function syncYearBadge() {
    var el = $('yearbadge'), parts = [];   // [city, its years, state]: layers of one city that are in the same state share one entry
    OVERLAYS.filter(function (o) { return overlayOn[o.id]; }).forEach(function (o) {
      var l = overlayLayers[o.id], state = map && map.getZoom() < OVERLAY_Z ? 'zoom in to see it' : !overlayInView(o) ? 'no picture here' : overlayBusy[o.id] && !(l && l._noTilesToLoad()) ? 'loading' : missed(o.id).length ? 'could not load' : '';
      var p = parts.filter(function (p) { return p[0] === (o.region || 'Tripoli') && p[2] === state; })[0];
      if (p) p[1].push(o.year + ' map'); else parts.push([o.region || 'Tripoli', [o.year + ' map'], state]);
    });
    var named = parts.some(function (p) { return p[0] !== 'Tripoli'; });   // Tripoli's own maps are named only beside another city's
    el.hidden = !parts.length;
    if (JSON.stringify(parts) === badgeWas) return;   // it is read aloud on every change, so only on a change
    badgeWas = JSON.stringify(parts); el.innerHTML = '';
    parts.forEach(function (p, i) {   // pieces of their own, so each can be translated
      if (i) el.append(' · '); if (named) el.append(h('span', { text: p[0] }), ' ');
      p[1].forEach(function (y, j) { if (j) el.append(parts.length > 1 ? ', ' : ' · '); el.append(h('span', { text: y })); });
      if (p[2]) el.append(': ', h('span', { text: p[2] }));
    });
  }
  /* how far a layer's picture is from what the map shows (0: in view), and the way there if it cannot be seen from here */
  function overlayAway(o) { return overlayInView(o) ? 0 : 1 + map.distance(map.getCenter(), L.latLngBounds(o.bounds).getCenter()); }
  function showOverlayArea(o) { if (map.getZoom() < OVERLAY_Z || !map.getBounds().intersects(o.bounds)) map.flyToBounds(o.bounds, { duration: 0.8 }); }
  function markHistButton() { var b = document.querySelector('#basemaps [data-key="historical"]'); if (b) b.setAttribute('aria-pressed', OVERLAYS.some(function (o) { return overlayOn[o.id]; }) ? 'true' : 'false'); }
  /* some old layers have zoom-17 tiles only near the pinned sites (the site's file limit); this keeps the zoom-16 layer everywhere
     and draws the sharper tiles over it at zoom 17+, so the layer never goes blank where those tiles are missing */
  var BLANK_TILE = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  var OldTiles = L.TileLayer.extend({
    _isValidTile: function (c) { return L.TileLayer.prototype._isValidTile.call(this, c) && hasTile(this.options.layerId, c.z + (this.options.zoomOffset || 0), c.x, c.y); }
  });
  var HiLayer = OldTiles.extend({
    initialize: function (url, hiUrl, opts) {
      L.TileLayer.prototype.initialize.call(this, url, opts);
      this._hi = new OldTiles(hiUrl, L.extend({}, opts, { minZoom: 17, minNativeZoom: 17, maxNativeZoom: 17, errorTileUrl: BLANK_TILE, zIndex: (opts.zIndex || 50) + 1 }));
    },
    onAdd: function (m) { L.TileLayer.prototype.onAdd.call(this, m); this._hi.addTo(m); },
    onRemove: function (m) { m.removeLayer(this._hi); L.TileLayer.prototype.onRemove.call(this, m); },
    setOpacity: function (v) { L.TileLayer.prototype.setOpacity.call(this, v); this._hi.setOpacity(v); }
  });
  /* The old-map pictures can be served from a file store instead of the site's own folder: set tileBase in data/config.js to
     its address (docs: CLAUDE.md, "Map pictures"). Empty, the default, means the site's own maps/ folder, as before. A picture the
     store cannot give is asked for once more from the site's own folder, so a store with gaps never blanks the map. */
  var TILE_BASE = String((window.ATLAS_CONFIG || {}).tileBase || '').replace(/\/+$/, '');
  function tileUrl(u) { return TILE_BASE && /^maps\//.test(u) ? TILE_BASE + '/' + u : u; }
  function tileFallback(layer) {
    if (!TILE_BASE) return;
    layer.on('tileerror', function (e) {
      if (!e.tile || e.tile._local) return; var u = layer.getTileUrl(e.coords);
      if (u.indexOf(TILE_BASE + '/') === 0) { e.tile._local = 1; e.tile.src = u.slice(TILE_BASE.length + 1); }
    });
  }
  function setOverlay(id, on) {
    var o = OVERLAYS.filter(function (x) { return x.id === id; })[0]; if (!o) return false;
    overlayOn[id] = !!on; store.set('omaps', overlayOn);
    if (!overlayLayers[id]) {
      var lopt = { layerId: o.id, bounds: L.latLngBounds(o.bounds), minZoom: OVERLAY_Z, minNativeZoom: o.minNative, maxNativeZoom: o.maxZoom, maxZoom: 19, opacity: overlayOpacity[id] != null ? overlayOpacity[id] : 0.85, attribution: o.attribution, zIndex: 50, tileSize: o.tileSize || 256, zoomOffset: o.zoomOffset || 0 };   // 512 px tiles: tile zoom = map zoom - 1
      overlayLayers[id] = o.tilesHi ? new HiLayer(tileUrl(o.tiles), tileUrl(o.tilesHi), lopt) : new OldTiles(tileUrl(o.tiles), lopt);
      overlayLayers[id].on('loading', function () { overlayBusy[id] = setTimeout(syncYearBadge, 400); }).on('load remove', function (e) { if (e.type === 'remove') this._loading = false; clearTimeout(overlayBusy[id]); delete overlayBusy[id]; syncYearBadge(); });   // a fast load shows nothing; a layer taken off while loading would never say "loading" again
      if (TILES[id]) overlayLayers[id].on('tileerror', function (e) { missed(id).push(e.tile); });
      tileFallback(overlayLayers[id]); if (overlayLayers[id]._hi) tileFallback(overlayLayers[id]._hi);
    }
    if (on) overlayLayers[id].addTo(map); else map.removeLayer(overlayLayers[id]);
    if (inputs['om-' + id]) inputs['om-' + id].checked = !!on;
    syncYearBadge(); markHistButton();
    if (typeof setSwipe === 'function' && swipeOn) setSwipe(true);
    return true;
  }
  /* swipe: drag a handle across the map to compare an old map with today */
  var swipeOn = false, swipeX = 0.5, swipeEl = null;
  function clipOverlays() {
    Object.keys(overlayLayers).forEach(function (id) {
      var c = overlayLayers[id].getContainer && overlayLayers[id].getContainer(); if (!c) return;
      var hi = overlayLayers[id]._hi && overlayLayers[id]._hi.getContainer && overlayLayers[id]._hi.getContainer(), clip = '';
      if (swipeOn && overlayOn[id]) {
        var nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(map.getSize());
        var x = nw.x + map.getSize().x * swipeX;
        clip = 'rect(' + [nw.y, x, se.y, nw.x].join('px,') + 'px)';
      }
      c.style.clip = clip; if (hi) hi.style.clip = clip;
    });
    if (swipeEl) swipeEl.style.left = (swipeX * 100) + '%';
  }
  var swipeExit = null;
  function setSwipe(on) {
    swipeOn = on && OVERLAYS.some(function (o) { return overlayOn[o.id]; });
    if (swipeOn && !swipeEl) {
      swipeEl = h('div', { class: 'swipe', role: 'slider', 'aria-label': 'Compare old map with today', 'aria-valuemin': '0', 'aria-valuemax': '100', tabindex: '0' }, [h('span', { class: 'swipe-l', text: 'Then' }), h('span', { class: 'swipe-r', text: 'Now' })]);
      map.getContainer().appendChild(swipeEl);
      var leave = function () { OVERLAYS.forEach(function (o) { if (overlayOn[o.id]) setOverlay(o.id, false); }); setSwipe(false); };
      swipeExit = h('button', { class: 'btn swipe-exit', type: 'button', text: 'Exit comparison', title: 'Leave the old-map comparison; the map stays where it is', onclick: leave });
      map.getContainer().appendChild(swipeExit); L.DomEvent.disableClickPropagation(swipeExit);
      swipeEl.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); leave(); } });
      L.DomEvent.disableClickPropagation(swipeEl);
      var drag = function (e) { var r = map.getContainer().getBoundingClientRect(), cx = (e.touches ? e.touches[0].clientX : e.clientX); swipeX = Math.max(0.02, Math.min(0.98, (cx - r.left) / r.width)); swipeEl.setAttribute('aria-valuenow', Math.round(swipeX * 100)); clipOverlays(); };
      var stop = function () { document.removeEventListener('pointermove', drag); document.removeEventListener('pointerup', stop); map.dragging.enable(); };
      swipeEl.addEventListener('pointerdown', function (e) { e.preventDefault(); map.dragging.disable(); document.addEventListener('pointermove', drag); document.addEventListener('pointerup', stop); });
      swipeEl.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { swipeX = Math.max(0.02, Math.min(0.98, swipeX + (e.key === 'ArrowLeft' ? -0.05 : 0.05))); clipOverlays(); e.preventDefault(); } });
    }
    if (swipeEl) { swipeEl.hidden = !swipeOn; if (swipeExit) swipeExit.hidden = !swipeOn; swipeEl.setAttribute('aria-valuenow', Math.round(swipeX * 100)); }
    if (inputs['swipe']) inputs['swipe'].checked = swipeOn;
    clipOverlays();
  }
  map.on('move zoom resize viewreset zoomend moveend', clipOverlays);
  map.on('moveend', function () { askAgain(); syncYearBadge(); });
  if (OVERLAYS.length) {
    var hb = h('button', { 'data-key': 'historical', style: 'grid-column:1 / -1', 'aria-pressed': 'false', 'aria-haspopup': 'dialog', onclick: function () { $('hist-modal').hidden = false; $('hist-close').focus(); showPlaceLayers(); } },
      [h('span', { class: 'thumb', style: 'background:#14171c url(img/federation-1971.jpg) 60% 40% / cover no-repeat;height:170px' }), h('span', { class: 'nm', text: 'Historical Satellite Data' }), h('small', { text: 'Declassified film and old maps, 1943–1990' })]);
    $('basemaps').appendChild(hb);
    var closeHist = function () { $('hist-modal').hidden = true; };
    $('hist-close').onclick = closeHist;
    (function () {
      var box = $('hist-modal').querySelector('.modal-box'), head = box.querySelector('.panel-head'), dx = 0, dy = 0, sx, sy, ox, oy;
      var move = function (e) { dx = ox + e.clientX - sx; dy = oy + e.clientY - sy; box.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; };
      var up = function () { head.classList.remove('dragging'); document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
      head.addEventListener('pointerdown', function (e) { if (e.target.closest('button')) return; e.preventDefault(); sx = e.clientX; sy = e.clientY; ox = dx; oy = dy; head.classList.add('dragging'); document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); });
    })();
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('hist-modal').hidden) { e.stopPropagation(); closeHist(); hb.focus(); } }, true);   // only the list closes, not the Layers panel behind it, and the keyboard is back where it was
    /* one heading per city, so two cities' 1976 pictures cannot be taken for each other; the dialog opens at the city in view */
    var placeOf = function (o) { return o.region || 'Tripoli'; }, placeHead = {};
    var showPlaceLayers = function () {
      var el = placeHead[placeOf(OVERLAYS.slice().sort(function (a, b) { return overlayAway(a) - overlayAway(b); })[0])];
      if (el && el !== $('old-maps').firstChild && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); else $('hist-modal').querySelector('.modal-box').scrollTop = 0;
    };
    OVERLAYS.map(placeOf).filter(function (p, i, a) { return a.indexOf(p) === i; }).sort(function (a, b) { return (b === 'Tripoli') - (a === 'Tripoli') || (a < b ? -1 : 1); }).forEach(function (place, i, all) {
      if (all.length > 1) $('old-maps').appendChild(placeHead[place] = h('h3', { class: 'omap-place', text: place }));
      OVERLAYS.filter(function (o) { return placeOf(o) === place; }).forEach(addOverlayRow);
    });
    function addOverlayRow(o) {
      var cb = h('input', { type: 'checkbox', id: 'om-' + o.id }); inputs['om-' + o.id] = cb;
      var rng = h('input', { type: 'range', min: '0.2', max: '1', step: '0.05', value: String(overlayOpacity[o.id] != null ? overlayOpacity[o.id] : 0.85), 'aria-label': 'Opacity: ' + o.title });
      cb.addEventListener('change', function () { setOverlay(o.id, cb.checked); if (cb.checked) showOverlayArea(o); });
      rng.addEventListener('input', function () { overlayOpacity[o.id] = +rng.value; store.set('omapsOp', overlayOpacity); if (overlayLayers[o.id]) overlayLayers[o.id].setOpacity(+rng.value); });
      $('old-maps').appendChild(h('div', { class: 'omap' }, [
        h('label', { class: 'row', for: 'om-' + o.id }, [cb, h('span', { class: 't' }, [o.title, h('small', { text: o.note || o.source })]), h('span', { class: 'yr', text: String(o.year) })]),
        h('div', { class: 'op' }, [h('span', { text: 'Opacity' }), rng])
      ]));
      if (overlayOn[o.id]) setOverlay(o.id, true);
    }
    $('old-maps').appendChild(toggleRow('swipe', 'Swipe against current imagery', 'Drag the handle: historical layer left, current imagery right', false, function (v) { setSwipe(v); }));
  }
  // Time period: the same historical periods as the timeline; one at a time, or all years
  periods.pre = periods.main = periods.post = true;
  function buildEraChips() {
    var box = $('periods'); box.innerHTML = '';
    box.appendChild(h('button', { 'data-era': 'all', 'aria-pressed': 'true', text: 'All years', onclick: function () { stopPlay(); timeRange = null; timeYear = null; refresh(); } }));
    ERAS.forEach(function (e) {
      box.appendChild(h('button', { 'data-era': e[0] + '-' + e[1], 'aria-pressed': 'false', title: e[2] + ', ' + e[0] + '–' + e[1], onclick: function () { stopPlay(); timeYear = null; timeRange = timeRange && timeRange[0] === e[0] && timeRange[1] === e[1] ? null : [e[0], e[1]]; refresh(); } },
        [e[2], h('small', { text: e[0] + '–' + (e[1] === 2026 ? 'today' : e[1]) })]));
    });
  }
  function syncEraChips() {
    var key = timeRange ? timeRange[0] + '-' + timeRange[1] : 'all';
    document.querySelectorAll('#periods button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.era === key ? 'true' : 'false'); });
  }
  setTimeout(buildEraChips, 0);
  function ensureVisible(s) {
    var changed = false, said = [];   // what had to change to show the record is said, not done silently
    if (regionOf(s) !== curRegion || !inView[regionOf(s)]) { openRegion(regionOf(s)); changed = true; }
    if ((timeRange && !(span(s)[1] >= timeRange[0] && span(s)[0] <= timeRange[1])) || (timeYear != null && span(s)[0] > timeYear)) { said.push('the timeline’s ' + (timeYear != null ? 'year ' + timeYear : 'years ' + timeRange.join('–')) + ' was cleared'); timeRange = null; timeYear = null; stopPlay(); changed = true; }
    if (!active[s.layer]) { said.push('the layer “' + LAYERS[s.layer].label + '” was switched on'); active[s.layer] = true; inputs[s.layer].checked = true; changed = true; if (typeof syncGroups === 'function') setTimeout(syncGroups, 0); }
    if (!inPeriod(s)) { var r = span(s), was = whenRange.join('–'); setWhen([Math.min(whenRange[0], r[0]), Math.max(whenRange[1], r[1])], true); said.push('the date range was widened from ' + was + ' to ' + whenRange.join('–') + ' (change it back under Layers)'); changed = true; }
    if (!sureOk(s)) { setSure('all', true); changed = true; }
    if (changed) refresh();
    if (said.length) status('To show this record, ' + said.join('; ') + '.', 9000);
  }

  SITES.slice().sort(function (a, b) { return (a.y0 == null ? 9999 : a.y0) - (b.y0 == null ? 9999 : b.y0); }).forEach(function (s) {
    $('places').appendChild(h('button', { 'data-r': regionOf(s), onclick: function () { focusSite(s); } }, [h('span', { class: 'yr', text: s.y0 == null ? '—' : String(s.y0) }), glyph(s.layer), h('span', { text: s.name })]));
  });
  /* ---------- "No coordinates found": every record with no map position, in one box in the Layers panel, for sorting by hand.
     Nothing here is placed on the map. Marks and notes are kept in this browser only. ---------- */
  // records that are the same place or event under different names (identical names group by themselves)
  var NC_SAME = [
    ['Central Bank of Libya headquarters', 'Central Bank of Libya'],
    ['Libyan state TV headquarters (Al-Jamahiriya TV)', 'Libyan Jamahiriya Broadcasting Corporation / Al-Jamahiriya TV'],
    ['Hammam Dragut (Darghouth Turkish Bath)', 'Darghouth Turkish Bath (Hammam Darghut)'],
    ['Ahmed Pasha Karamanli Mosque', 'Karamanli Mosque (Ahmed Pasha Karamanli Mosque)'],
    ['Royal Miramare Theatre', 'Royal Miramare Theatre (demolished)'],
    ['Tripoli Central Station and the Tripoli-Tajura line', 'Tripoli Central Railway Station (demolished)'],
    ['Coup seizures in Tripoli, 1 September 1969', '1 September 1969 coup in Tripoli (radio station and barracks)']
  ];
  // records whose subject already has a pin
  var NC_PIN = {
    'Piazza Italia / Independence Square / Green Square / Martyrs\' Square': 'green',
    'University of Libya, Tripoli faculties (1957)': 'fateh',
    'Rixos Al Nasr Hotel and Convention Centre': 'bt-2011-rixos',
    'Sidi Salem Mosque': 'sidi-salem',
    'Central Bank of Libya headquarters': 'cbl-hq',
    'Tripoli International Fair': 'tripoli-fair'
  };
  var NC_MARKS = [['', 'To sort'], ['known', 'I know where'], ['dup', 'Duplicate'], ['notplace', 'Not a place']];
  var ncItems = (function () {
    var alias = {}, by = {}, out = [];
    NC_SAME.forEach(function (g) { g.forEach(function (n) { alias[n] = g[0]; }); });
    UNPLACED.forEach(function (u) {
      var k = alias[u.name] || u.name, it = by[k];
      if (!it) { it = by[k] = { key: k, recs: [], pin: null, year: 9999 }; out.push(it); }
      it.recs.push(u);
      if (NC_PIN[u.name] && BY_ID[NC_PIN[u.name]]) it.pin = NC_PIN[u.name];
      var y = String(u.when || '').match(/(1[5-9]|20)\d\d/); if (y) it.year = Math.min(it.year, +y[0]);
    });
    return out;
  })();
  var ncState = { q: '', sort: 'list', show: 'all' };
  function ncMarks() { return store.get('ncMarks', {}); }
  function ncSave(key, field, value) {
    var m = ncMarks(), e = m[key] || {}; e[field] = value;
    if (!e.mark && !e.note) delete m[key]; else m[key] = e;
    store.set('ncMarks', m);
  }
  function ncSources(u) {
    var list = [].concat(u.src || []);
    return list.length ? h('p', { class: 'nc-src' }, list.map(function (sr, i) { return h('a', { href: sr.u, target: '_blank', rel: 'noopener', title: sr.t || '', text: sr.t || ('Source ' + (i + 1)) }); })) : null;
  }
  function ncCard(it) {
    var e = ncMarks()[it.key] || {}, first = it.recs[0];
    var note = h('input', { type: 'text', class: 'nc-note', placeholder: 'Your note: address, landmark or coordinates', 'aria-label': 'Your note' });
    note.value = e.note || ''; note.hidden = !(e.mark || e.note);
    note.oninput = function () { ncSave(it.key, 'note', note.value.trim()); };
    var marks = h('div', { class: 'chips nc-marks', role: 'group', 'aria-label': 'Your sorting' }, NC_MARKS.map(function (mk) {
      return h('button', { type: 'button', 'data-m': mk[0], 'aria-pressed': String((e.mark || '') === mk[0]), text: mk[1], onclick: function () {
        ncSave(it.key, 'mark', mk[0]);
        marks.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.m === mk[0])); });
        note.hidden = !(mk[0] || note.value); ncCounts();
      } });
    }));
    return h('article', { class: 'nc-card' }, [
      h('b', { dir: 'auto', 'data-noi18n': '', text: first.name }),
      h('p', { class: 'nc-tags' }, [
        first.when ? h('span', { 'data-noi18n': '', text: first.when }) : h('span', { text: 'No date' }),
        it.recs.length > 1 ? h('span', { class: 'nc-tag', text: it.recs.length + ' records, same subject' }) : null,
        it.pin ? h('button', { type: 'button', class: 'nc-tag nc-pin', text: 'Already on the map: show', onclick: function () { focusSite(BY_ID[it.pin]); } }) : null
      ]),
      h('details', {}, [h('summary', { text: 'Text and sources' })].concat(it.recs.map(function (u) {
        return h('div', { class: 'nc-rec', 'data-noi18n': '' }, [it.recs.length > 1 ? h('em', { dir: 'auto', text: u.name + (u.when ? ' · ' + u.when : '') }) : null, h('p', { dir: 'auto', text: u.text }), ncSources(u)]);
      }))),
      marks, note
    ]);
  }
  function ncShown(it) {
    var m = (ncMarks()[it.key] || {}).mark || '';
    if (ncState.q) { // fold() is defined further down the file, so it is applied on first search, not at load
      it.hay = it.hay || fold(it.recs.map(function (u) { return u.name + ' ' + u.when + ' ' + u.text; }).join(' '));
      if (ncState.q.split(' ').some(function (w) { return it.hay.indexOf(w) < 0; })) return false;
    }
    if (ncState.show === 'all') return true;
    if (ncState.show === 'map') return !!it.pin;
    return m === (ncState.show === 'sort' ? '' : ncState.show);
  }
  function ncCounts() {
    var box = $('nc-filter'); if (!box) return;
    var m = ncMarks();
    box.querySelectorAll('button').forEach(function (b) {
      var k = b.dataset.f, n = ncItems.filter(function (it) { var v = (m[it.key] || {}).mark || ''; return k === 'all' || (k === 'map' ? !!it.pin : v === (k === 'sort' ? '' : k)); }).length;
      b.querySelector('small').textContent = String(n);
    });
  }
  function ncList() {
    var list = $('nc-list'); if (!list) return;
    var rows = ncItems.filter(ncShown);
    if (ncState.sort === 'name') rows.sort(function (a, b) { return a.key.localeCompare(b.key); });
    if (ncState.sort === 'year') rows.sort(function (a, b) { return a.year - b.year; });
    list.innerHTML = '';
    rows.forEach(function (it) { list.appendChild(ncCard(it)); });
    if (!rows.length) list.appendChild(h('p', { class: 'grp-help', text: 'Nothing matches.' }));
  }
  function ncCopy(btn) {
    var m = ncMarks(), label = {}; NC_MARKS.forEach(function (x) { label[x[0]] = x[1]; });
    var lines = ncItems.filter(function (it) { return m[it.key]; }).map(function (it) { return it.key + ' | ' + label[m[it.key].mark || ''] + (m[it.key].note ? ' | ' + m[it.key].note : ''); });
    var say = function (t) { btn.textContent = t; setTimeout(function () { btn.textContent = 'Copy my sorting'; }, 2500); };
    if (!lines.length) return say('Nothing sorted yet');
    if (!navigator.clipboard) return say('Copy is not available here');
    navigator.clipboard.writeText(lines.join('\n')).then(function () { say('Copied'); }, function () { say('Copy is not available here'); });
  }
  function ncOpen(on) {
    $('nc-body').hidden = !on; $('layers-body').hidden = on;
    if (on) { ncCounts(); ncList(); $('nc-body').scrollTop = 0; }
  }
  (function () {
    var body = $('nc-body'); if (!body) return;
    var search = h('input', { type: 'search', class: 'nc-search', placeholder: 'Search these records', 'aria-label': 'Search these records' });
    search.oninput = function () { ncState.q = fold(search.value).trim(); ncList(); };
    var sort = h('select', { 'aria-label': 'Order' }, [['list', 'As listed'], ['name', 'Name A to Z'], ['year', 'Oldest first']].map(function (o) { return h('option', { value: o[0], text: o[1] }); }));
    sort.onchange = function () { ncState.sort = sort.value; ncList(); };
    var filter = h('div', { class: 'chips', id: 'nc-filter' }, [['all', 'All'], ['sort', 'To sort'], ['known', 'I know where'], ['dup', 'Duplicate'], ['notplace', 'Not a place'], ['map', 'Already on the map']].map(function (f) {
      return h('button', { type: 'button', 'data-f': f[0], 'aria-pressed': String(f[0] === 'all'), onclick: function () {
        ncState.show = f[0]; filter.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.f === f[0])); }); ncList();
      } }, [h('span', { text: f[1] }), h('small', {})]);
    }));
    var copy = h('button', { type: 'button', class: 'btn', text: 'Copy my sorting', onclick: function () { ncCopy(copy); } });
    [h('div', { class: 'nc-head' }, [h('button', { type: 'button', class: 'btn', id: 'nc-back', text: 'Back to layers', onclick: function () { ncOpen(false); } }), copy]),
      h('h3', { text: 'No coordinates found' }),
      h('p', { class: 'grp-help', text: 'These records have no confirmed position of their own, so they are listed here and not drawn on the map. Your sorting is saved in this browser only.' }),
      h('div', { class: 'nc-tools' }, [search, sort]), filter, h('div', { id: 'nc-list' })].forEach(function (el) { body.appendChild(el); });
  })();

  /* on phones the place panel covers the lower part of the map: aim the map so the pin sits in the visible strip above it */
  function aimAbovePanel(lat, lon, z) {
    if (DESKTOP.matches) return L.latLng(lat, lon);
    var mapEl = $('map').getBoundingClientRect(), panel = Math.min(innerHeight * 0.66, mapEl.height * 0.7);
    var p = map.project([lat, lon], z).add([0, panel / 2]);
    return map.unproject(p, z);
  }
  var aiming = false;
  function focusSite(s) {
    ensureVisible(s);
    var z = Math.max(map.getZoom(), 14);
    aiming = true; map.flyTo(aimAbovePanel(s.lat, s.lon, z), z, { duration: 0.8 });
    openSite(s); aiming = false;
  }

  /* ---------- timeline (desktop) ---------- */
  /* timeline: one lane per subject, years run left to right; spans show how long a place was in use */
  /* Time scale: 1969-2011 runs at an even rate, one year the same width as the next. Earlier and later years sit in two
     narrow end sections, each with its own even scale and set apart by a gap, so nothing in the main run is stretched. */
  var TL_A = 1905, TL_B = 1969, TL_C = 2012, TL_D = 2026, TL_F = [0, 0.085, 0.10, 0.925, 0.94, 1];
  function tx(y) {
    if (y < TL_B) return TL_F[0] + (TL_F[1] - TL_F[0]) * Math.max(0, y - TL_A) / (TL_B - TL_A);
    if (y <= TL_C) return TL_F[2] + (TL_F[3] - TL_F[2]) * (y - TL_B) / (TL_C - TL_B);
    return TL_F[4] + (TL_F[5] - TL_F[4]) * (Math.min(y, TL_D) - TL_C) / (TL_D - TL_C);
  }
  function txInv(f) {
    f = Math.max(0, Math.min(1, f));
    if (f < (TL_F[1] + TL_F[2]) / 2) return Math.min(TL_B - 1, Math.round(TL_A + (f - TL_F[0]) / (TL_F[1] - TL_F[0]) * (TL_B - TL_A)));
    if (f <= (TL_F[3] + TL_F[4]) / 2) return Math.max(TL_B, Math.min(TL_C, Math.round(TL_B + (f - TL_F[2]) / (TL_F[3] - TL_F[2]) * (TL_C - TL_B))));
    return Math.max(TL_C, Math.round(TL_C + (f - TL_F[4]) / (TL_F[5] - TL_F[4]) * (TL_D - TL_C)));
  }
  var ERAS = [[1905, 1911, 'Ottoman rule', 'Ottoman'], [1911, 1943, 'Italian colonial rule', 'Italian'], [1943, 1951, 'British Military Administration', 'BMA'], [1951, 1969, 'Kingdom of Libya', 'Kingdom'],
    [1969, 1977, 'Revolutionary Command Council', 'RCC'], [1977, 1986, 'Jamahiriya', 'Jamahiriya'], [1986, 1992, 'US air strikes; Lockerbie', '1986–92'],
    [1992, 2003, 'UN sanctions', 'Sanctions'], [2003, 2011, 'Rapprochement with the West', 'Rapprochement'], [2011, 2012, 'Uprising and civil war', '2011'], [2012, 2026, 'After Gaddafi', 'Post-2011']];
  var timeRange = null;
  /* Records with no map position (ATLAS_UNPLACED) are dated from their own "when" text by when-years.js, which reads only
     what the text says, and drawn in a lane of their own. Those whose text gives no drawable date, and pins with no year,
     are listed under "Not drawn" in the header, so nothing is dropped without being counted. */
  var UN_ALL = UNPLACED.map(function (u) { return { u: u, d: window.ATLAS_WHEN ? window.ATLAS_WHEN(u.when, TL_A, TL_D) : { kind: 'none' } }; });
  var UN_LANE = ['No map position', ['__un']];
  function srcLinks(src) { var out = []; [].concat(src || []).forEach(function (x, i) { if (!x || !/^https?:/i.test(x.u || '')) return; if (out.length) out.push(' · '); out.push(h('a', { href: x.u, target: '_blank', rel: 'noopener', title: x.t || '', text: x.t || 'Source ' + (i + 1) })); }); return out; }
  function pos(f) { return 'calc(14px + ' + f.toFixed(4) + ' * (100% - 28px))'; }
  var TL_ALL = [['Detention & security', ['detention', 'security']], ['Military & armed action', ['military', 'airstrike', 'battle']], ['Killings & repression', ['massacre']], ['Seats of power', ['power']], ['Landmarks & events', ['landmark']]];
  var TL_ONE = [['All records', ['massacre', 'airstrike', 'battle', 'detention', 'security', 'military', 'power', 'landmark']]];
  var tlAll = store.get('tlAll', true), TL_LANES = tlAll ? TL_ALL : TL_ONE;
  var tlPop = null;
  function tlClosePop() { if (tlPop) { tlPop.remove(); tlPop = null; } }
  function tlCount(y) { var n = 0; SITES.forEach(function (s) { if (visible(s) && activeAt(s, y)) n++; }); return n; }
  function tlStep(d) { stopPlay(); setYear(timeYear == null ? (d > 0 ? 1969 : 2011) : Math.max(1905, Math.min(2026, timeYear + d))); }
  function tlPopup(anchor, list) {
    tlClosePop();
    var tl = $('timeline'), r = anchor.getBoundingClientRect(), t = tl.getBoundingClientRect();
    tlPop = h('div', { class: 'tl-pop', role: 'menu', style: 'left:' + Math.max(4, Math.min(t.width - 304, r.left - t.left - 8)).toFixed(0) + 'px;bottom:' + (t.bottom - r.top + 4).toFixed(0) + 'px' },
      list.map(function (s) { var lay = LAYERS[s.layer]; return h('button', { type: 'button', role: 'menuitem', onclick: function () { tlClosePop(); focusSite(s); } },
        [h('span', { class: 'g-shp v-' + s.level, html: shapeSvg(lay.shape, lay.color) }), h('span', { class: 'yr', text: yrs(s) }), h('span', { class: 'nm', text: s.name })]); }));
    tl.appendChild(tlPop);
  }
  /* the list for records with no map position, and for the ones the timeline cannot draw: each row opens to its text and sources */
  function tlPopupUn(anchor, entries) {
    tlClosePop();
    var tl = $('timeline'), r = anchor.getBoundingClientRect(), t = tl.getBoundingClientRect();
    tlPop = h('div', { class: 'tl-pop tl-pop-un', role: 'menu', style: 'left:' + Math.max(4, Math.min(t.width - 424, r.left - t.left - 8)).toFixed(0) + 'px;bottom:' + (t.bottom - r.top + 4).toFixed(0) + 'px' },
      entries.map(function (e) {
        if (e.s) { var lay = LAYERS[e.s.layer]; return h('button', { type: 'button', role: 'menuitem', onclick: function () { tlClosePop(); focusSite(e.s); } },
          [h('span', { class: 'g-shp v-' + e.s.level, html: shapeSvg(lay.shape, lay.color) }), h('span', { class: 'yr', text: 'no year' }), h('span', { class: 'nm', text: e.s.name })]); }
        var u = e.u, body = h('div', { class: 'un-body', hidden: '' }, [h('p', { text: u.text || '' }), h('p', { class: 'un-src' }, srcLinks(u.src))]);
        var row = h('button', { type: 'button', role: 'menuitem', 'aria-expanded': 'false', onclick: function () { var open = body.hidden; body.hidden = !open; row.setAttribute('aria-expanded', String(open)); } },
          [h('span', { class: 'g-shp', html: shapeSvg('square', '#738091') }), h('span', { class: 'yr', text: u.when || 'no date' }), h('span', { class: 'nm', text: u.name })]);
        return h('div', { class: 'un-item' }, [row, body]);
      }));
    tl.appendChild(tlPop);
  }
  document.addEventListener('click', function (e) { if (tlPop && !tlPop.contains(e.target) && !(e.target.closest && e.target.closest('.tl-n'))) tlClosePop(); });
  /* The strip, top to bottom: header (readout and controls), new places per year, periods, lanes, year axis.
     Click a year to step to it; drag for a range; places that fall on the same few pixels fold into one numbered box. */
  function drawTimeline() {
    var tl = $('timeline');
    tl.innerHTML = ''; tlPop = null;
    var unReg = UN_ALL.filter(function (x) { return !!inView[x.u.region || 'tripoli']; });
    var UN_DRAW = unReg.filter(function (x) { return x.d.kind === 'point' || x.d.kind === 'range' || x.d.kind === 'decade'; })
      .map(function (x) { return { u: x.u, y0: x.d.y0, y1: x.d.y1, approx: x.d.approx, kind: x.d.kind, also: x.d.also }; }).filter(function (x) { return inPeriod(x); });
    var UN_OFF = unReg.filter(function (x) { return x.d.kind === 'none' || x.d.kind === 'outside'; });
    var PIN_OFF = SITES.filter(function (s) { return s.y0 == null && !!inView[regionOf(s)] && !!active[s.layer]; });
    TL_LANES = (tlAll ? TL_ALL : TL_ONE).concat(UN_DRAW.length ? [UN_LANE] : []);
    var L0 = 148, R0 = 12, W = Math.max(200, tl.clientWidth - L0 - R0);
    var HEAD = 24, HIST = 20, ERA = 16, LH = tlAll ? 18 : 22, AX = 18;
    var yHist = HEAD + 3, yEra = yHist + HIST + 3, yLanes = yEra + ERA + 3, lanesH = TL_LANES.length * LH, yAxis = yLanes + lanesH + 2, tlH = yAxis + AX;
    tl.style.height = tlH + 'px'; document.documentElement.style.setProperty('--tl-h', tlH + 'px');
    var X = function (y) { return L0 + tx(y) * W; };
    var yearAt = function (cx) { var r = tl.getBoundingClientRect(); return txInv((cx - r.left - L0) / W); };
    var shown = SITES.filter(function (s) { return s.y0 != null && visible(s); });
    var inSel = function (s) { var r = span(s); return timeRange ? (r[1] >= timeRange[0] && r[0] <= timeRange[1]) : timeYear != null ? r[0] <= timeYear : true; };
    var px = function (v) { return v.toFixed(1) + 'px'; };

    /* header */
    var readText = (timeRange ? timeRange[0] + '–' + timeRange[1] : timeYear != null ? String(timeYear) : TL_A + '–' + TL_D) + '   ' +
      (timeYear != null ? tlCount(timeYear) + ' in use' : shown.filter(inSel).length + ' of ' + shown.length + ' mapped') +
      (UN_DRAW.length ? '  ·  ' + (timeYear != null ? UN_DRAW.filter(function (x) { return timeYear >= x.y0 && timeYear <= x.y1; }).length + ' unmapped' : UN_DRAW.filter(inSel).length + ' of ' + UN_DRAW.length + ' unmapped') : '');
    var readEl = h('span', { class: 'tl-read', text: readText });
    var btn = function (label, title, fn, pressed, off) { return h('button', { type: 'button', title: title, 'aria-label': title, 'aria-pressed': pressed == null ? null : String(!!pressed), disabled: off ? '' : null, text: label, onclick: fn }); };
    var offN = PIN_OFF.length + UN_OFF.length, offBtn = offN ? btn('Not plotted on timeline ' + offN, 'Records that cannot be placed on the timeline: pins with no year, and records with no map position whose date text gives no year, or a year before ' + TL_A + '. Select to list them.', function (e) {
      e.stopPropagation(); tlPopupUn(e.currentTarget, PIN_OFF.map(function (s) { return { s: s }; }).concat(UN_OFF.map(function (x) { return { u: x.u }; }))); }) : null;
    tl.appendChild(h('div', { class: 'tl-head' }, [h('span', { class: 'tl-title', text: 'Timeline' }), readEl,
      h('span', { class: 'tl-hint', title: 'Click a year to step to it. Drag across years for a range; Shift+click extends. Left and right arrows step one year.' }, [
        h('span', { class: 'g-shp', html: shapeSvg('circle', '#738091') }), 'Documented', h('span', { class: 'g-shp v-testimony', html: shapeSvg('circle', '#738091') }), 'Reported', h('span', { class: 'g-shp v-suspected', html: shapeSvg('circle', '#738091') }), 'Suspected']),
      h('div', { class: 'tl-ctrl' }, [
        btn('◀ Year', 'Previous year (Left arrow)', function () { tlStep(-1); }),
        btn(playTimer ? 'Pause' : 'Play', 'Play 1969 to 2011 (Space)', function () { playTimer ? stopPlay() : startPlay(); }, !!playTimer),
        btn('Year ▶', 'Next year (Right arrow)', function () { tlStep(1); }),
        btn('Reset', 'Clear the time filter and show all years (Esc)', function () { stopPlay(); timeRange = null; setYear(null); }, null, timeYear == null && !timeRange),
        btn('By subject', 'One lane per subject, with a bar for the years each place was in use', function () { tlAll = !tlAll; store.set('tlAll', tlAll); drawTimeline(); }, tlAll)
      ].concat(offBtn ? [offBtn] : []))]));

    /* new places per year */
    var counts = {}, maxC = 1;
    shown.forEach(function (s) { counts[s.y0] = (counts[s.y0] || 0) + 1; maxC = Math.max(maxC, counts[s.y0]); });
    tl.appendChild(h('div', { class: 'tl-lab', style: 'top:' + (yHist + 3) + 'px', text: 'Records by first year' }));
    tl.appendChild(h('div', { class: 'tl-max', style: 'top:' + (yHist - 1) + 'px;left:' + (L0 - 26) + 'px', text: String(maxC), title: 'Most in one year' }));
    Object.keys(counts).forEach(function (k) {
      var y = +k, x = X(y), w = Math.max(2, Math.min(X(y + 1) - x - 1, W * (TL_F[3] - TL_F[2]) / (TL_C - TL_B) - 1)), hh = Math.max(2, Math.round(counts[k] / maxC * HIST));
      var dim = timeRange ? (y < timeRange[0] || y > timeRange[1]) : timeYear != null && y > timeYear;
      tl.appendChild(h('div', { class: 'tl-bar' + (dim ? ' dim' : ''), style: 'left:' + px(x) + ';width:' + px(w) + ';top:' + (yHist + HIST - hh) + 'px;height:' + hh + 'px' }));
    });

    /* periods */
    tl.appendChild(h('div', { class: 'tl-lab', style: 'top:' + (yEra + 1) + 'px', text: 'Period' }));
    ERAS.forEach(function (e, i) {
      var x0 = X(e[0]), w = X(e[1]) - x0, sel = timeRange && timeRange[0] === e[0] && timeRange[1] === e[1];
      var label = w > e[2].length * 6.2 + 12 ? e[2] : w > e[3].length * 6.2 + 12 ? e[3] : '';
      tl.appendChild(h('button', { type: 'button', class: 'tl-era' + (i % 2 ? ' alt' : '') + (sel ? ' sel' : ''), style: 'left:' + px(x0) + ';width:' + px(Math.max(2, w - 1)) + ';top:' + yEra + 'px;height:' + ERA + 'px',
        title: e[2] + ', ' + e[0] + '–' + e[1] + '. Click to show only this period.', 'aria-pressed': sel ? 'true' : 'false', text: label,
        onclick: function () { stopPlay(); timeYear = null; timeRange = sel ? null : [e[0], e[1]]; refresh(); } }));
      if (i) tl.appendChild(h('div', { class: 'tl-grid', style: 'left:' + px(x0) + ';top:' + yLanes + 'px;height:' + lanesH + 'px' }));
    });

    /* the lane of records with no map position: a tick at the first year, a bar where the text gives a range or a decade
       (hollow tick when approximate), neutral grey because they belong to no layer; same folding as the other lanes */
    function unLane(mid) {
      var items = UN_DRAW.slice().sort(function (a, b) { return a.y0 - b.y0; });
      if (tlAll) items.forEach(function (x) {
        if (x.y1 <= x.y0) return;
        var x0 = X(x.y0);
        tl.appendChild(h('div', { class: 'tl-span un' + (inSel(x) ? '' : ' dim'), title: x.u.name + ', ' + x.u.when, style: 'left:' + px(x0) + ';width:' + px(Math.max(2, X(x.y1) - x0)) + ';top:' + (mid - 1) + 'px' }));
      });
      var buckets = [];
      items.forEach(function (x) { var xx = Math.min(X(x.y0), L0 + W - 6), b = buckets[buckets.length - 1]; if (b && xx - b.x < 13) b.list.push(x); else buckets.push({ x: xx, list: [x] }); });
      buckets.forEach(function (b) {
        var one = b.list.length === 1, x = b.list[0];
        var label = one ? x.u.name + '. ' + x.u.when + (x.kind === 'decade' ? ' (decade only)' : '') + '. No map position. Select to read it.'
          : b.list.length + ' records with no map position, ' + b.list[0].y0 + (b.list[b.list.length - 1].y0 !== b.list[0].y0 ? '–' + b.list[b.list.length - 1].y0 : '') + '. Select to list them.';
        var el = h('button', { type: 'button', class: 'tl-dot tl-un' + (one ? (x.approx ? ' approx' : '') : ' tl-n') + (b.list.some(inSel) ? '' : ' dim'), title: label, 'aria-label': label,
          style: 'left:' + px(b.x) + ';top:' + (mid - 7) + 'px', html: one ? '<i></i>' : '<b>' + b.list.length + '</b>' });
        el.addEventListener('click', function (e) { e.stopPropagation(); tlPopupUn(el, b.list.map(function (z) { return { u: z.u }; })); });
        tl.appendChild(el);
      });
    }

    /* lanes */
    TL_LANES.forEach(function (lane, li) {
      var mid = yLanes + li * LH + LH / 2;
      tl.appendChild(h('div', { class: 'tl-lab', style: 'top:' + (mid - 7) + 'px', text: lane[0] }));
      tl.appendChild(h('div', { class: 'tl-lane', style: 'top:' + mid + 'px;left:' + L0 + 'px;right:' + R0 + 'px' }));
      if (lane[1][0] === '__un') { unLane(mid); return; }
      var items = shown.filter(function (s) { return lane[1].indexOf(s.layer) >= 0; }).sort(function (a, b) { return a.y0 - b.y0; });
      if (tlAll) items.forEach(function (s) {
        if (s.y1 == null || s.y1 <= s.y0) return;
        var x0 = X(s.y0);
        tl.appendChild(h('div', { class: 'tl-span' + (inSel(s) ? '' : ' dim'), title: s.name + ', ' + s.y0 + '–' + s.y1, style: 'left:' + px(x0) + ';width:' + px(Math.max(2, X(s.y1) - x0)) + ';top:' + (mid - 1) + 'px;--c:' + LAYERS[s.layer].color }));
      });
      var buckets = [];
      items.forEach(function (s) { var x = Math.min(X(s.y0), L0 + W - 6), b = buckets[buckets.length - 1]; if (b && x - b.x < 13) b.list.push(s); else buckets.push({ x: x, list: [s] }); });
      buckets.forEach(function (b) {
        var one = b.list.length === 1, s = b.list[0], lay = LAYERS[s.layer], ids = b.list.map(function (q) { return q.id; });
        var ya = s.y0, yb = b.list[b.list.length - 1].y0;
        var label = one ? yrs(s) + '  ' + s.name + '. ' + lay.label + '. ' + LEVELS[s.level] + '.' : b.list.length + ' records, ' + ya + (yb !== ya ? '–' + yb : '') + '. Select to list them.';
        var el = h('button', { type: 'button', class: 'tl-dot' + (one ? ' v-' + s.level : ' tl-n') + (selected && ids.indexOf(selected) >= 0 ? ' sel' : '') + (b.list.some(inSel) ? '' : ' dim'),
          'data-ids': ids.join(' '), title: label, 'aria-label': label, style: 'left:' + px(b.x) + ';top:' + (mid - 7) + 'px',
          html: one ? shapeSvg(lay.shape, lay.color) : '<b>' + b.list.length + '</b>' });
        el.addEventListener('click', function (e) { e.stopPropagation(); if (one) { tlClosePop(); focusSite(s); } else tlPopup(el, b.list); });
        tl.appendChild(el);
      });
    });

    /* year axis; the scale is wider for 1969–2011, so the two joins are marked */
    tl.appendChild(h('div', { class: 'tl-axis', style: 'top:' + yAxis + 'px;left:' + L0 + 'px;right:' + R0 + 'px' }));
    for (var yr = TL_B; yr <= TL_C - 1; yr++) {
      var major = yr % 5 === 0 || yr === TL_B || yr === TL_C - 1, x = X(yr);
      tl.appendChild(h('div', { class: 'tl-tk' + (major ? ' major' : ''), style: 'left:' + px(x) + ';top:' + yAxis + 'px' }));
      if (!major || (yr === 1970) || (yr === 2010)) continue;
      (function (y) { tl.appendChild(h('button', { type: 'button', class: 'tl-tick', style: 'left:' + px(x) + ';top:' + (yAxis + 3) + 'px', text: String(y), title: 'Show ' + y + ' in Tripoli', onclick: function () { showYear(y); } })); })(yr);
    }
    [[TL_A, TL_B - 1, 'Before 1969'], [TL_C, TL_D, 'After 2011']].forEach(function (c) {
      var x0 = X(c[0]), x1 = X(c[1]);
      tl.appendChild(h('div', { class: 'tl-cap', style: 'left:' + px(x0) + ';width:' + px(x1 - x0) + ';top:' + yAxis + 'px', title: c[2] + ', ' + c[0] + '–' + c[1] + ', on a compressed scale' }, [h('span', { text: c[0] + '–' + String(c[1]).slice(2) })]));
    });
    [[TL_F[1], TL_F[2]], [TL_F[3], TL_F[4]]].forEach(function (g) { tl.appendChild(h('div', { class: 'tl-gap', style: 'left:' + px(L0 + g[0] * W + 1) + ';width:' + px((g[1] - g[0]) * W - 2) + ';top:' + yHist + 'px;height:' + (yAxis - yHist + AX) + 'px', title: 'Change of scale' })); });

    /* pointer: hover readout, click for a year, drag for a range, Shift+click to extend */
    var bandTop = 'top:' + yHist + 'px;height:' + (yAxis - yHist) + 'px';
    var hit = h('div', { class: 'tl-hit', style: 'left:' + L0 + 'px;width:' + W + 'px;' + bandTop });
    var hov = h('div', { class: 'tl-hover', hidden: '', style: bandTop }, [h('b')]);
    var drag = false;
    hit.addEventListener('pointermove', function (e) { if (drag) return; var y = yearAt(e.clientX); hov.hidden = false; hov.style.left = px(X(y)); hov.firstChild.textContent = String(y); readEl.textContent = y + '   ' + tlCount(y) + ' in use'; });
    hit.addEventListener('pointerleave', function () { if (drag) return; hov.hidden = true; readEl.textContent = readText; });
    hit.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      e.preventDefault(); stopPlay(); tlClosePop(); try { tl.focus({ preventScroll: true }); } catch (err) {}
      var x0 = e.clientX, ya = yearAt(x0), moved = false, band = null, r = null;
      if (e.shiftKey && timeYear != null && ya !== timeYear) { timeRange = [Math.min(timeYear, ya), Math.max(timeYear, ya)]; timeYear = null; refresh(); return; }
      drag = true; hov.hidden = true;
      var mv = function (ev) {
        if (!moved && Math.abs(ev.clientX - x0) < 5) return; moved = true;
        var yb = yearAt(ev.clientX); r = [Math.min(ya, yb), Math.max(ya, yb)];
        if (!band) { band = h('div', { class: 'tl-brush', style: bandTop }); tl.appendChild(band); }
        band.style.left = px(X(r[0])); band.style.width = px(Math.max(2, X(r[1]) - X(r[0]))); readEl.textContent = r[0] + '–' + r[1];
      };
      var up = function () { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); drag = false;
        if (moved && r && r[1] > r[0]) { timeYear = null; timeRange = r; refresh(); } else setYear(ya); };
      document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
    });
    tl.insertBefore(hit, tl.firstChild); tl.appendChild(hov);
    if (timeRange) {
      var br = h('div', { class: 'tl-brush', style: bandTop + ';left:' + px(X(timeRange[0])) + ';width:' + px(Math.max(2, X(timeRange[1]) - X(timeRange[0]))) }, [h('i', { class: 'tl-hd l', title: 'Drag to change the first year' }), h('i', { class: 'tl-hd r', title: 'Drag to change the last year' })]);
      [0, 1].forEach(function (side) {
        br.children[side].addEventListener('pointerdown', function (e) {
          e.preventDefault(); e.stopPropagation(); var r = timeRange.slice();
          var mv = function (ev) { r[side] = yearAt(ev.clientX); var a = Math.min(r[0], r[1]), b = Math.max(r[0], r[1]); br.style.left = px(X(a)); br.style.width = px(Math.max(2, X(b) - X(a))); readEl.textContent = a + '–' + b; };
          var up = function () { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); var a = Math.min(r[0], r[1]), b = Math.max(r[0], r[1]); if (b > a) timeRange = [a, b]; refresh(); };
          document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
        });
      });
      tl.appendChild(br);
    }
    if (timeYear != null) tl.appendChild(h('div', { class: 'tl-cursor', style: bandTop + ';left:' + px(X(timeYear)) }, [h('b', { text: String(timeYear) })]));
  }
  $('timeline').tabIndex = 0;
  $('timeline').addEventListener('keydown', function (e) {
    if (e.target !== this) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); tlStep(e.key === 'ArrowLeft' ? -1 : 1); this.focus(); }
    else if (e.key === ' ') { e.preventDefault(); playTimer ? stopPlay() : startPlay(); }
    else if (e.key === 'Escape' && (timeYear != null || timeRange)) { e.stopPropagation(); stopPlay(); timeRange = null; setYear(null); }
  });
  function setYear(y) { timeYear = y; if (y != null) timeRange = null; refresh(); }
  function startPlay() { if (timeYear == null || timeYear >= 2011) timeYear = 1968; playTimer = setInterval(function () { if (timeYear >= 2011) { stopPlay(); return; } setYear(timeYear + 1); }, 700); setYear(timeYear + 1); }
  function stopPlay() { if (playTimer) { clearInterval(playTimer); playTimer = null; drawTimeline(); } }
  window.addEventListener('resize', function () { clearTimeout(drawTimeline.t); drawTimeline.t = setTimeout(drawTimeline, 150); });

  /* ---------- HUD ---------- */
  function hud(ll) {
    if (!$('sb-pos')) return;
    $('sb-pos').textContent = ll.lat.toFixed(5) + '°N  ' + ll.lng.toFixed(5) + '°E';
    $('sb-zoom').textContent = 'Z' + map.getZoom();
  }
  map.on('mousemove', function (e) { hud(e.latlng); });
  map.on('moveend', function () { hud(map.getCenter()); });

  /* ---------- present-day OpenStreetMap layers ----------
     Zones, military, water and oil come from files saved monthly in data/osm (fast).
     Buildings, and any layer whose file is missing, are fetched live from Overpass,
     racing several public servers and using whichever answers first. */
  var OSM = {
    landuse: { label: 'Residential, commercial & industrial zones', minZoom: 11, note: 'Grey homes, blue shops, orange industry', saved: true,
      q: function (b) { return '(way["landuse"~"^(residential|commercial|retail|industrial)$"](' + b + ');relation["landuse"~"^(residential|commercial|retail|industrial)$"](' + b + '););out geom 4000;'; },
      style: function (t) { var c = { residential: '#8f99a8', commercial: '#3f6f95', retail: '#3f6f95', industrial: '#55603a' }[t.landuse] || '#8f99a8'; return { color: c, weight: 1, fillColor: c, fillOpacity: 0.18 }; }, swatch: '#8f99a8' },
    buildings: { label: 'Buildings', minZoom: 16, note: 'Zoom in close; appears area by area', saved: false,
      q: function (b) { return 'way["building"](' + b + ');out geom 2500;'; },
      style: function () { return { color: '#c5cbd3', weight: 0.6, fillColor: '#8f99a8', fillOpacity: 0.35 }; }, swatch: '#c5cbd3' },
    military: { label: 'Military areas (today)', minZoom: 9, note: 'Tagged military now; many are older Gaddafi-era bases, undated', saved: true,
      q: function (b) { return '(way["landuse"="military"](' + b + ');relation["landuse"="military"](' + b + ');way["military"](' + b + ');node["military"](' + b + '););out geom 1500;'; },
      style: function () { return { color: '#55603a', weight: 2, dashArray: '6 4', fillColor: '#55603a', fillOpacity: 0.08 }; }, point: '#55603a' },
    water: { label: 'Water wells, towers & reservoirs', minZoom: 9, note: 'Water infrastructure', saved: true,
      q: function (b) { return '(node["man_made"~"^(water_well|water_tower|water_works|reservoir_covered)$"](' + b + ');way["man_made"~"^(water_tower|water_works|reservoir_covered)$"](' + b + ');way["landuse"="reservoir"](' + b + '););out geom 1500;'; },
      style: function () { return { color: '#4c90f0', weight: 1.5, fillColor: '#4c90f0', fillOpacity: 0.3 }; }, point: '#4c90f0' },
    oil: { label: 'Oil & gas wells, depots, refineries', minZoom: 9, note: 'Few in Tripoli itself', saved: true,
      q: function (b) { return '(node["man_made"="petroleum_well"](' + b + ');way["man_made"="petroleum_well"](' + b + ');way["industrial"~"^(oil|refinery|fuel)$"](' + b + ');node["industrial"~"^(oil|refinery)$"](' + b + ');way["man_made"="storage_tank"]["content"~"oil|fuel|petrol|gas"](' + b + '););out geom 1500;'; },
      style: function () { return { color: '#d0b090', weight: 1.5, fillColor: '#d0b090', fillOpacity: 0.3 }; }, point: '#d0b090' }
  };
  var OSM_ICONS = {
    military: '<path d="M12 2 4 5v6c0 5.2 3.4 9.4 8 11 4.6-1.6 8-5.8 8-11V5z"/>',
    water: '<path d="M12 2s-7 8-7 12.5a7 7 0 0 0 14 0C19 10 12 2 12 2z"/>',
    oil: '<path fill-rule="evenodd" d="M12 2 5 22h3l1.5-5h5l1.5 5h3zm-1.8 12.5L12 8.5l1.8 6z"/>'
  };
  function osmIconHtml(k) { return '<div class="osm-ic" style="--c:' + OSM[k].point + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + OSM_ICONS[k] + '</svg></div>'; }
  function osmIcon(k) { return L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: osmIconHtml(k) }); }
  var ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

  /* more present-day places, saved from OpenStreetMap: hospitals, campuses, government offices, police, embassies, mosques, sights, cemeteries */
  var EXTRA = [['hospitals', 'Hospitals & clinics', 11, 'Public and private hospitals', '#9c3a4c', '<path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z"/>', function (t) { return t.healthcare === 'clinic' ? 'Clinic' : 'Hospital'; }, 'A hospital or clinic mapped today. Many of these were rebuilt or reopened after 2011; during the 2011 fighting and the 2019–2020 war some received the dead and wounded.'],
   ['schools', 'Universities & colleges', 11, 'University of Tripoli, institutes, colleges', '#4f7a43', '<path d="M12 3 1 9l11 6 9-4.9V17h2V9zM5 13.2v4L12 21l7-3.8v-4L12 17z"/>', function () { return 'University or college'; }, 'A university or college site mapped today. Under Gaddafi, the University of Tripoli was called Al-Fateh University and student opposition was often crushed there.'],
   ['govt', 'Government offices & courts', 13, 'Ministries, courts, civil registries, offices', '#6b5a8e', '<path d="M12 2 2 7v2h20V7zM4 11v8H2v3h20v-3h-2v-8h-3v8h-2v-8h-4v8H9v-8z"/>', function (t) { return t.amenity === 'courthouse' ? 'Court' : t.amenity === 'townhall' ? 'Town hall' : 'Government office'; }, 'A government office or court mapped today. Many ministries moved or changed name after 2011, so the use of a building may differ from the Gaddafi era.'],
   ['police', 'Police stations', 12, 'Police stations and checkpoints', '#31607a', '<path fill-rule="evenodd" d="M12 2 4 5v6c0 5.2 3.4 9.4 8 11 4.6-1.6 8-5.8 8-11V5zm0 5 1.2 2.6 2.8.3-2.1 1.9.6 2.8L12 13l-2.5 1.6.6-2.8L8 9.9l2.8-.3z"/>', function () { return 'Police station'; }, 'A police station mapped today. Policing in Tripoli is now shared between the Interior Ministry and armed groups, and the Gaddafi-era security network was organised differently.'],
   ['embassies', 'Embassies & consulates', 11, 'Foreign embassies, today', '#8a7330', '<path d="M5 2h2v20H5zm3 1h11l-3 4 3 4H8z"/>', function () { return 'Embassy or diplomatic office'; }, 'A diplomatic site mapped today. Many embassies closed in 2011 or 2014 and some reopened later, so the building may not match the Gaddafi-era embassy.'],
   ['mosques', 'Mosques & places of worship', 14, 'Hundreds of mosques; zoom in', '#6a7a52', '<path d="M12 2c-.8 1-1.5 2-1.5 3.2 0 .6.2 1.1.5 1.6C7.8 7.7 6 10 6 12.5V14H4v8h16v-8h-2v-1.5c0-2.5-1.8-4.8-5-5.7.3-.5.5-1 .5-1.6C13.5 4 12.8 3 12 2z"/>', function (t) { return t.religion === 'christian' ? 'Church' : 'Mosque or place of worship'; }, 'A place of worship mapped today.'],
   ['sights', 'Monuments, sights & stadiums', 11, 'Castle, memorials, museums, stadiums, airports', '#3f6f95', '<path d="m12 2 3 6.5 7 .8-5.2 4.8 1.4 7L12 17.5 5.8 21l1.4-7L2 9.3l7-.8z"/>', function (t) { return t.aeroway ? 'Airport' : t.leisure === 'stadium' ? 'Stadium' : t.tourism === 'museum' ? 'Museum' : t.historic ? 'Historic site' : 'Sight'; }, 'A historic site, memorial, museum, stadium or sight mapped today.'],
   ['cemeteries', 'Cemeteries', 12, 'Muslim, Christian and war cemeteries', '#6a727f', '<path d="M9 2h6v4h4v4h-4v12H9V10H5V6h4z"/>', function (t) { return 'Cemetery'; }, 'A cemetery mapped today. Tripoli has Muslim, Italian-era Christian and Commonwealth war cemeteries.']
  ];
  EXTRA.forEach(function (d) {
    var k = d[0];
    OSM[k] = { label: d[1], minZoom: d[2], note: d[3], saved: true, q: function () { return ''; }, point: d[4],
      style: function () { return { color: d[4], weight: 1.5, fillColor: d[4], fillOpacity: 0.15 }; } };
    OSM_ICONS[k] = d[5];
  });
  var osmActive = store.get('osm', {});
  var osmGroups = {}, osmCache = {}, osmAbort = {}, savedData = {}, savedState = {};
  var canvas = L.canvas({ padding: 0.4 });
  Object.keys(OSM).forEach(function (k) {
    osmGroups[k] = L.layerGroup();
    var o = OSM[k];
    var sw = OSM_ICONS[k] ? h('span', { class: 'glyph', html: osmIconHtml(k) }) : h('span', { class: 'glyph square', style: 'background:' + (o.point || o.swatch) });
    $('osm-toggles').appendChild(toggleRow('osm-' + k, o.label, o.note, osmActive[k], function (v) {
      osmActive[k] = v; store.set('osm', osmActive);
      if (!v) { map.removeLayer(osmGroups[k]); if (osmAbort[k]) osmAbort[k].abort(); if (k !== 'buildings' && (!o.saved || savedState[k] === 'missing')) osmGroups[k].clearLayers(); }
      refreshOSM(true);
      if (typeof syncHoods === 'function' && hoodLayer) { clearHoodHide(); syncHoods(); }
    }, sw));
  });
  function bboxKey() {
    var b = map.getBounds().pad(0.1);
    function r(n) { return Math.round(n * 200) / 200; }
    return [r(b.getSouth()), r(b.getWest()), r(b.getNorth()), r(b.getEast())].join(',');
  }
  function overpass(query, signal) {
    var ctrls = ENDPOINTS.map(function () { return new AbortController(); });
    function stopAll(except) { ctrls.forEach(function (c, i) { if (i !== except) c.abort(); }); }
    if (signal) signal.addEventListener('abort', function () { stopAll(-1); });
    var timer = setTimeout(function () { stopAll(-1); }, 30000);
    var tries = ENDPOINTS.map(function (url, i) {
      return fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent('[out:json][timeout:25];' + query), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctrls[i].signal })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (j) { stopAll(i); return j; });
    });
    return Promise.any(tries)
      .then(function (j) { clearTimeout(timer); return j; })
      .catch(function () { clearTimeout(timer); var e = new Error('All map servers failed'); if (signal && signal.aborted) e.name = 'AbortError'; throw e; });
  }
  // Expand the compact saved format into the same shape Overpass returns.
  function expand(f) {
    var id = f.i, tags = f.t || {};
    if (f.k === 'n') return { type: 'node', id: id, tags: tags, lat: f.p[0], lon: f.p[1] };
    var minlat = 90, maxlat = -90, minlon = 180, maxlon = -180;
    f.g.forEach(function (ring) { ring.forEach(function (p) { if (p[0] < minlat) minlat = p[0]; if (p[0] > maxlat) maxlat = p[0]; if (p[1] < minlon) minlon = p[1]; if (p[1] > maxlon) maxlon = p[1]; }); });
    var bounds = { minlat: minlat, maxlat: maxlat, minlon: minlon, maxlon: maxlon };
    var geo = function (ring) { return ring.map(function (p) { return { lat: p[0], lon: p[1] }; }); };
    if (f.k === 'w') return { type: 'way', id: id, tags: tags, geometry: geo(f.g[0]), bounds: bounds };
    return { type: 'relation', id: id, tags: tags, bounds: bounds, members: f.g.map(function (ring) { return { role: 'outer', geometry: geo(ring) }; }) };
  }
  function loadSaved(k) {
    if (savedState[k]) return savedState[k] === 'loading' ? null : savedData[k];
    savedState[k] = 'loading';
    status('Loading ' + OSM[k].label.toLowerCase() + '…');
    fetch('data/osm/' + k + '.json', { cache: 'force-cache' })
      .then(function (r) { if (!r.ok) throw new Error('missing'); return r.json(); })
      .then(function (j) {
        savedData[k] = { elements: (j.features || []).map(expand), generated: j.generated };
        savedState[k] = 'ready';
        drawOSM(k, savedData[k]);
        if (hoodLayer && map.hasLayer(hoodLayer)) { clearHoodHide(); syncHoods(); }
        status(savedData[k].elements.length ? null : 'No ' + OSM[k].label.toLowerCase() + ' mapped around Tripoli.', 3000);
        refreshOSM(true);
      })
      .catch(function () { savedState[k] = 'missing'; refreshOSM(true); });
    return null;
  }
  function drawOSM(k, data) {
    var o = OSM[k], g = osmGroups[k];
    g.clearLayers();
    (data.elements || []).forEach(function (el) {
      var t = el.tags || {}, shape = null;
      var center = null;
      if (el.type === 'node') {
        shape = OSM_ICONS[k] ? L.marker([el.lat, el.lon], { icon: osmIcon(k), keyboard: false, title: KIND[k](t) })
          : L.circleMarker([el.lat, el.lon], { renderer: canvas, radius: 7, color: '#111418', weight: 2, fillColor: o.point || '#fff', fillOpacity: 1 });
      } else if (el.type === 'way' && el.geometry) {
        var pts = el.geometry.map(function (p) { return [p.lat, p.lon]; });
        var closed = pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
        shape = closed ? L.polygon(pts, Object.assign({ renderer: canvas }, o.style(t))) : L.polyline(pts, Object.assign({ renderer: canvas }, o.style(t), { fill: false }));
      } else if (el.type === 'relation' && el.members) {
        var rs = el.members.filter(function (m) { return m.geometry && m.role !== 'inner'; }).map(function (m) { return m.geometry.map(function (p) { return [p.lat, p.lon]; }); });
        if (rs.length) shape = L.polygon(rs, Object.assign({ renderer: canvas }, o.style(t)));
      }
      if (shape) {
        var open = function (ev) { L.DomEvent.stop(ev); if (picking) { openSpot(ev.latlng); return; } openFeature(k, el); };
        shape.on('click', open); shape.addTo(g);
        if (OSM_ICONS[k] && el.type !== 'node') {
          var pts2 = el.type === 'way' ? el.geometry : [].concat.apply([], el.members.filter(function (m) { return m.geometry; }).map(function (m) { return m.geometry; }));
          if (pts2.length) {
            center = L.latLngBounds(pts2.map(function (p) { return [p.lat, p.lon]; })).getCenter();
            L.marker(center, { icon: osmIcon(k), keyboard: false, title: KIND[k](t), zIndexOffset: -500 }).on('click', open).addTo(g);
          }
        }
      }
    });
  }
  var osmTimer;
  function refreshOSM(now) {
    clearTimeout(osmTimer);
    osmTimer = setTimeout(function () {
      var z = map.getZoom(), key = bboxKey(), loading = false, tooFar = [];
      Object.keys(OSM).forEach(function (k) {
        var o = OSM[k], g = osmGroups[k];
        if (k === 'buildings') { if (refreshBuildings()) loading = true; else if (osmActive[k] && z < o.minZoom) tooFar.push('buildings'); return; }
        if (!osmActive[k]) { map.removeLayer(g); return; }
        if (z < o.minZoom) { map.removeLayer(g); tooFar.push(o.label.split(',')[0].split(' (')[0].toLowerCase()); return; }
        if (!map.hasLayer(g)) g.addTo(map);
        if (o.saved && savedState[k] !== 'missing') { var d = loadSaved(k); if (!d) loading = true; else if (!g.getLayers().length) drawOSM(k, d); return; }
        var ck = k + '|' + key;
        if (osmCache[ck]) { drawOSM(k, osmCache[ck]); return; }
        if (osmAbort[k]) osmAbort[k].abort();
        var ac = new AbortController(); osmAbort[k] = ac;
        loading = true;
        status('Loading ' + o.label.toLowerCase() + '… this can take up to 20 seconds.');
        overpass(o.q(key), ac.signal).then(function (data) {
          osmCache[ck] = data;
          if (osmActive[k]) drawOSM(k, data);
          status((data.elements || []).length ? null : 'No ' + o.label.toLowerCase() + ' mapped in this area.', 3000);
        }).catch(function (e) {
          if (e.name === 'AbortError') return;
          status('The OpenStreetMap servers are busy, so ' + o.label.toLowerCase() + ' could not load. Move the map a little to try again.', 6000);
        });
      });
      if (!loading && tooFar.length) status('Zoom in to see ' + tooFar.join(', ') + '.', 3500);
    }, now === true ? 0 : 120);
  }
  map.on('moveend', function () { refreshOSM(); });
  /* ---------- buildings: loaded in ~1 km squares, drawn as each arrives ---------- */
  var TILE = 0.01, bTiles = {}, bQueue = [], bRunning = 0, bTotal = 0, bDone = 0, bCacheName = 'atlas-buildings-v1';
  function tileKey(i, j) { return i + '_' + j; }
  function tileBox(i, j) { var s = i * TILE, w = j * TILE; return [s.toFixed(3), w.toFixed(3), (s + TILE).toFixed(3), (w + TILE).toFixed(3)].join(','); }
  function cacheGet(key) {
    if (!window.caches) return Promise.resolve(null);
    return caches.open(bCacheName).then(function (c) { return c.match('https://atlas.local/b/' + key); }).then(function (r) { return r ? r.json() : null; }).catch(function () { return null; });
  }
  function cachePut(key, data) {
    if (!window.caches) return;
    try { caches.open(bCacheName).then(function (c) { return c.put('https://atlas.local/b/' + key, new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })); }).catch(function () {}); } catch (e) {}
  }
  function slimBuildings(data) {
    return { elements: (data.elements || []).filter(function (e) { return e.type === 'way' && e.geometry; }).map(function (e) {
      var t = {}; ['building', 'name', 'name:en', 'name:ar', 'building:levels', 'amenity'].forEach(function (k) { if (e.tags && e.tags[k]) t[k] = e.tags[k]; });
      return { type: 'way', id: e.id, tags: t, bounds: e.bounds, geometry: e.geometry.map(function (p) { return { lat: Math.round(p.lat * 1e5) / 1e5, lon: Math.round(p.lon * 1e5) / 1e5 }; }) };
    }) };
  }
  function drawTile(key) {
    var t = bTiles[key];
    if (!t || !t.data || t.layer) return;
    var o = OSM.buildings, g = L.layerGroup();
    t.data.elements.forEach(function (el) {
      var pts = el.geometry.map(function (p) { return [p.lat, p.lon]; });
      if (pts.length < 3) return;
      L.polygon(pts, Object.assign({ renderer: canvas }, o.style(el.tags || {}))).on('click', function (ev) { L.DomEvent.stop(ev); if (picking) { openSpot(ev.latlng); return; } openFeature('buildings', el); }).addTo(g);
    });
    t.layer = g;
  }
  // Saved building tiles (public/data/buildings, refreshed monthly) load first; Overpass is only a fallback.
  var bIndex = null, bBox = null, bIndexWait = fetch('data/buildings/index.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { bIndex = j ? new Set(j.tiles) : new Set(); bBox = j ? j.bbox : null; }).catch(function () { bIndex = new Set(); });
  function savedTile(key) {
    return bIndexWait.then(function () {
      var ij = key.split('_').map(Number), inside = bBox && (ij[0] + 0.5) * TILE > bBox[0] && (ij[0] + 0.5) * TILE < bBox[2] && (ij[1] + 0.5) * TILE > bBox[1] && (ij[1] + 0.5) * TILE < bBox[3];
      if (!inside) return null;
      if (!bIndex.has(key)) return { elements: [], saved: true };
      return fetch('data/buildings/' + key + '.json').then(function (r) { if (!r.ok) throw new Error('missing'); return r.json(); }).then(function (j) {
        return { saved: true, elements: j.b.map(function (b) { var c = b[2], x = 0, y = 0, g = []; for (var k = 0; k < c.length; k += 2) { x += c[k]; y += c[k + 1]; g.push({ lat: x / 1e5, lon: y / 1e5 }); } return { type: 'way', id: b[0], tags: b[1] || { building: 'yes' }, geometry: g }; }) };
      });
    });
  }
  function fetchTile(key, i, j, race) {
    return savedTile(key).catch(function () { return null; }).then(function (s) {
      if (s) return s;
      return cacheGet(key);
    }).then(function (hit) {
      if (hit) return hit;
      var q = 'way["building"](' + tileBox(i, j) + ');out geom;';
      var p = race ? overpass(q) : fetch(ENDPOINTS[0], { method: 'POST', body: 'data=' + encodeURIComponent('[out:json][timeout:25];' + q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
      return p.then(function (d) { var s = slimBuildings(d); cachePut(key, s); return s; });
    });
  }
  function pumpBuildings() {
    while (bRunning < 3 && bQueue.length) {
      (function (job) {
        var t = bTiles[job.key];
        if (t.state !== 'queued') return;
        t.state = 'loading'; bRunning++;
        fetchTile(job.key, job.i, job.j, true).then(function (d) {
          t.data = d; t.state = 'ready'; drawTile(job.key);
          if (osmActive.buildings && map.getZoom() >= OSM.buildings.minZoom && t.wanted) osmGroups.buildings.addLayer(t.layer);
        }).catch(function () { t.state = 'failed'; }).then(function () {
          bRunning--; bDone++;
          if (bQueue.length || bRunning) status('Loading buildings… ' + bDone + ' of ' + bTotal + ' areas');
          else {
            var failed = Object.keys(bTiles).filter(function (k) { return bTiles[k].wanted && bTiles[k].state === 'failed'; }).length;
            status(failed ? 'Some areas could not load because the map servers are busy. Move the map a little to try again.' : null, failed ? 6000 : 0);
          }
          pumpBuildings();
        });
      })(bQueue.shift());
    }
  }
  function refreshBuildings() {
    var g = osmGroups.buildings;
    if (!osmActive.buildings || map.getZoom() < OSM.buildings.minZoom) { map.removeLayer(g); return false; }
    if (!map.hasLayer(g)) g.addTo(map);
    var b = map.getBounds().pad(0.15), c = map.getCenter();
    var i0 = Math.floor(b.getSouth() / TILE), i1 = Math.floor(b.getNorth() / TILE), j0 = Math.floor(b.getWest() / TILE), j1 = Math.floor(b.getEast() / TILE);
    var want = {}, jobs = [];
    for (var i = i0; i <= i1; i++) for (var j = j0; j <= j1; j++) {
      var key = tileKey(i, j); want[key] = 1;
      var t = bTiles[key] || (bTiles[key] = { state: 'new' });
      t.wanted = true;
      if (t.state === 'ready') { drawTile(key); if (!g.hasLayer(t.layer)) g.addLayer(t.layer); }
      else if (t.state === 'new' || t.state === 'failed') { t.state = 'queued'; jobs.push({ key: key, i: i, j: j, d: Math.pow((i + 0.5) * TILE - c.lat, 2) + Math.pow((j + 0.5) * TILE - c.lng, 2) }); }
    }
    Object.keys(bTiles).forEach(function (k) { if (!want[k]) { bTiles[k].wanted = false; if (bTiles[k].layer) g.removeLayer(bTiles[k].layer); if (bTiles[k].state === 'queued') bTiles[k].state = 'new'; } });
    bQueue = bQueue.filter(function (q) { return want[q.key] && bTiles[q.key].state === 'queued'; });
    jobs.sort(function (a, b2) { return a.d - b2.d; }).forEach(function (q) { bQueue.push(q); });
    if (bQueue.length) { bTotal = bQueue.length + bRunning; bDone = 0; status('Loading buildings… 0 of ' + bTotal + ' areas'); pumpBuildings(); return true; }
    return bRunning > 0;
  }
  // Quietly fetch central Tripoli's buildings and the saved layers after the page settles.
  function preload() {
    var conn = navigator.connection || {};
    if (conn.saveData || /2g/.test(conn.effectiveType || '')) return;
    ['landuse', 'military', 'water', 'oil', 'hospitals', 'embassies'].forEach(function (k) {
      if (savedState[k]) return;
      fetch('data/osm/' + k + '.json', { cache: 'force-cache' }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
        .then(function (j) { if (!savedState[k]) { savedData[k] = { elements: (j.features || []).map(expand), generated: j.generated }; savedState[k] = 'ready'; } }).catch(function () {});
    });
    var c = L.latLng(32.888, 13.185), ci = Math.floor(c.lat / TILE), cj = Math.floor(c.lng / TILE), list = [];
    for (var di = -1; di <= 1; di++) for (var dj = -1; dj <= 1; dj++) list.push([ci + di, cj + dj]);
    (function next() {
      var x = list.shift(); if (!x) return;
      var key = tileKey(x[0], x[1]), t = bTiles[key] || (bTiles[key] = { state: 'new' });
      if (t.state !== 'new') { next(); return; }
      t.state = 'preloading';
      fetchTile(key, x[0], x[1], false).then(function (d) { t.data = d; t.state = 'ready'; if (t.wanted) refreshBuildings(); })
        .catch(function () { t.state = 'new'; }).then(function () { setTimeout(next, 1500); });
    })();
  }
  setTimeout(function () { (window.requestIdleCallback || function (f) { f(); })(preload); }, 4000);

  /* ---------- panels ---------- */
  var selected = null;
  function syncBody() {
    document.body.classList.toggle('drawer-open', $('drawer').classList.contains('open'));
    document.body.classList.toggle('sheet-open', $('sheet').classList.contains('open'));
  }
  var sheetParked = false;
  function openPanel(id) {
    $(id).classList.add('open');
    if (id === 'drawer' && DESKTOP.matches) store.set('drawerOpen', true);
    if (id === 'sheet') { decorateSheet(); $('sheet-body').scrollTop = 0; requestAnimationFrame(function () { $('sheet-body').scrollTop = 0; }); }
    if (id === 'drawer') { $('btn-layers').setAttribute('aria-expanded', 'true'); syncGroups(); }
    if (!DESKTOP.matches) {
      if (id === 'sheet') { sheetParked = false; closePanel('drawer'); }
      /* on a phone the two panels cannot share the screen: an open record steps aside without losing the selection or its
         address, and comes back when the drawer closes */
      if (id === 'drawer') { if (selected && $('sheet').classList.contains('open')) { sheetParked = true; $('sheet').classList.remove('open'); } else closePanel('sheet'); }
      if (!$('chat-panel').hidden) closeChat();
    }
    syncBody();
  }
  function closePanel(id) {
    $(id).classList.remove('open');
    if (id === 'drawer' && DESKTOP.matches) store.set('drawerOpen', false);
    if (id === 'drawer') $('btn-layers').setAttribute('aria-expanded', 'false');
    if (id === 'drawer' && sheetParked) { sheetParked = false; if (selected && !DESKTOP.matches) $('sheet').classList.add('open'); }
    if (id === 'sheet') { sheetParked = false; $('sheet').classList.remove('tall'); document.body.classList.remove('sheet-tall'); markSelected(null); linkLayer.clearLayers(); if (spotMarker) { map.removeLayer(spotMarker); spotMarker = null; } }
    syncBody();
  }
  function markSelected(id) {
    document.querySelectorAll('.mk.sel').forEach(function (e) { e.classList.remove('sel'); });
    document.querySelectorAll('#timeline [data-ids]').forEach(function (e) { e.classList.toggle('sel', !!id && (' ' + e.getAttribute('data-ids') + ' ').indexOf(' ' + id + ' ') >= 0); });
    if (id !== selected && typeof drawLeaders === 'function') { selected = id; try { drawLeaders(); } catch (e) {} }
    selected = id;   // set before the observers run: the status bar and the table read API.selected() inside onSelect
    if (typeof API !== 'undefined' && API && API.onSelect) API.onSelect(id);
    if (typeof shareSync === 'function') shareSync();
    if (typeof syncRings === 'function') syncRings();
    if (typeof applyFocus === 'function') applyFocus();
    if (!id) return;
    var el = markers[id] && markers[id].getElement();
    if (el) el.querySelector('.mk').classList.add('sel');
  }
  function newSheet(kind) {
    if (spotMarker && kind !== 'Selected spot') { map.removeLayer(spotMarker); spotMarker = null; }
    linkLayer.clearLayers();
    $('sheet-kind').textContent = kind;
    var body = $('sheet-body'); body.innerHTML = ''; body.scrollTop = 0; $('sheet').classList.remove('tall'); document.body.classList.remove('sheet-tall');
    return body;
  }

  /* ---------- site details ---------- */
  function linksFor(id) {
    return LINKS.filter(function (l) { return l[0] === id || l[1] === id; }).map(function (l) { return { other: BY_ID[l[0] === id ? l[1] : l[0]], why: l[2] }; }).filter(function (x) { return x.other; });
  }
  function facts(rows) {
    var kids = [];
    rows.forEach(function (r) { if (r[1] == null || r[1] === '') return; kids.push(h('dt', { text: r[0] })); kids.push(h('dd', { text: String(r[1]) })); });
    return h('dl', { class: 'meta facts' }, kids);
  }
  function section(title, kids) { return h('div', { class: 'sec' }, [h('h3', { text: title })].concat(kids)); }
  /* A pin's record text as plain paragraphs. There is deliberately no year column here: the text is written source by source,
     not in date order, and labelling each sentence with the first year it mentions made unchecked text look like a dated
     chronology. Dated timelines come only from data/panels.js, where every line has its own date and source. */
  function sentencesOf(t) {
    // a sentence runs to the first . ! or ? followed by a space and a capital, digit or quote (or the end). Fixed 19 Nov 2026: the
    // old pattern stopped at any full stop, so a decimal inside a sentence ("1.5 km", "5.5") dropped the text before it unseen
    var sents = t.match(/[\s\S]+?(?:[.!?]+(?=\s+[A-Z0-9“"(]|\s*$)|$)/g) || [t], fixed = [];
    // re-join pieces split after abbreviations like "U.S." or "St."
    sents.forEach(function (x) { if (fixed.length && /\b(?:U\.S|U\.N|St|Mr|Dr|Col|Gen|Lt|No|al)\.$/.test(fixed[fixed.length - 1].trim())) fixed[fixed.length - 1] += x; else fixed.push(x); });
    return fixed.map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function plainText(text) {
    var t = String(text || ''), paras = [], cur = '';
    if (t.length < 420) return h('p', { class: 'd-text', text: t });
    sentencesOf(t).forEach(function (x) { cur = cur ? cur + ' ' + x : x; if (cur.length > 380) { paras.push(cur); cur = ''; } });
    if (cur) paras.push(cur);
    return h('div', { class: 'pp-text' }, paras.map(function (x) { return h('p', { class: 'd-text', text: x }); }));
  }
  /* source reader: the supporting passage from our archived copy of each source, key sentence highlighted */
  var quotesP = null;
  function loadQuotes() {
    if (window.ATLAS_QUOTES) return Promise.resolve(window.ATLAS_QUOTES);
    if (!quotesP) quotesP = new Promise(function (res) { var sc = document.createElement('script'); sc.src = 'data/quotes.js'; sc.onload = function () { res(window.ATLAS_QUOTES || {}); }; sc.onerror = function () { quotesP = null; sc.remove(); res(null); }; document.head.appendChild(sc); });
    return quotesP;
  }
  function addPassages(list, Q) {
    list.querySelectorAll('li').forEach(function (li) {
      var q = Q[li.dataset.u]; if (!q || li.querySelector('.qr-btn')) return;
      var box = h('blockquote', { class: 'qr', hidden: '' }, [
        h('p', {}, [q.pre ? q.pre + ' ' : '', h('mark', { text: q.hi }), q.post ? ' ' + q.post : '']),
        h('small', { text: (q.d ? String(q.d).slice(0, 10) + ' · ' : '') + 'From our archived copy. The highlighted sentence is the one that best matches this place; read the original to check the context.' })
      ]);
      box.setAttribute('dir', 'auto');
      var btn = h('button', { class: 'qr-btn', type: 'button', text: 'Read the passage', 'aria-expanded': 'false', onclick: function () { var open = box.hidden; box.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false'); btn.textContent = open ? 'Hide the passage' : 'Read the passage'; } });
      li.appendChild(btn); li.appendChild(box);
    });
    list.querySelectorAll('li').forEach(function (li) { if (li.dataset.u && !li.querySelector('.qr-btn') && !li.querySelector('.no-qr')) li.appendChild(h('small', { class: 'no-qr', text: 'No supporting passage stored for this source.' })); });
  }
  /* ---------- panels: one shape for every kind ----------
     Header (name, Arabic, type) · Status fields · Actions · Assessment · Reporting · Connected · Sources · Further research.
     Sites, events, geographies and records share it; only the status fields, the time structure and what counts as connected change.
     Hand-added detail lives in data/panels.js (see the notes at the top of that file). */
  var PANELS = window.ATLAS_PANELS || {};
  var EXIST = { documented: 'Confirmed', testimony: 'Reported', suspected: 'Unconfirmed', context: 'Context' };
  var EVENT_LAYERS = { airstrike: 1, battle: 1, massacre: 1 };
  var GEO_KINDS = { neighbourhood: 1, district: 1, town: 1 };
  function siteKind(s) { var P = PANELS[s.id] || {}; return P.kind || s.kind || (EVENT_LAYERS[s.layer] ? 'event' : 'site'); }
  function ppField(label, val, o) {
    o = o || {};
    var dd = val == null || val === '' ? h('dd', { class: 'nr', text: o.empty || 'Not recorded' }) : typeof val === 'object' ? h('dd', {}, [val]) : h('dd', { dir: 'auto', text: String(val) });
    return h('div', { class: o.wide ? 'wide' : '' }, [h('dt', { text: label }), dd]);
  }
  function ppPill(text, tone) { return h('span', { class: 'pp-pill' + (tone ? ' ' + tone : ''), text: text }); }
  function existPill(level) { return ppPill(EXIST[level] || LEVELS[level] || level, { documented: '', testimony: 'rep', suspected: 'unc' }[level] != null ? { documented: '', testimony: 'rep', suspected: 'unc' }[level] : 'ctx'); }
  function ppHead(body, o) {
    body.appendChild(h('div', { class: 'pp-head' }, [o.icon || null, h('div', { class: 'pp-tt' }, [
      h('h1', { class: 'pp-title', text: o.title }),
      o.ar ? (window.ATLAS_LANG === 'ar' ? h('div', { class: 'pp-ar', lang: 'en', dir: 'ltr', 'data-noi18n': '', text: o.title }) : h('div', { class: 'pp-ar', lang: 'ar', dir: 'rtl', text: o.ar })) : null,
      h('span', { class: 'pp-type', text: o.type })])]));
  }
  function ppStatus(body, fields) { body.appendChild(h('dl', { class: 'pp-status' }, fields.filter(Boolean))); }
  function ppActs(body, btns) { btns = btns.filter(Boolean); if (btns.length) body.appendChild(h('div', { class: 'pp-acts' }, btns)); }
  function ppSec(parent, title, kids, cls) { var d = h('div', { class: 'pp-sec' + (cls ? ' ' + cls : '') }, [h('h3', { text: title })].concat((kids || []).filter(Boolean))); parent.appendChild(d); return d; }
  function ppSlot(parent, cls) { var d = h('div', { class: 'pp-slot ' + cls }); parent.appendChild(d); return d; }
  // footnotes: a number jumps to its line in the source list and flashes it; a line with no source says so
  function footnotes(srcs, getList) {
    return function (nums) {
      if (!nums || !nums.length) return [h('span', { class: 'pp-un', text: 'source?', title: 'No source given for this line yet' })];
      return nums.map(function (n) {
        if (!(n >= 1 && n <= srcs.length)) return h('span', { class: 'pp-un', text: 'source?' });
        return h('button', { class: 'pp-fn', type: 'button', text: String(n), title: srcs[n - 1].t, 'aria-label': 'Source ' + n + ': ' + srcs[n - 1].t, onclick: function () {
          var l = getList(), li = l && l.children[n - 1]; if (!li) return;
          var from = this, sb = $('sheet-body'), top = sb ? sb.scrollTop : 0;
          li.scrollIntoView({ behavior: 'smooth', block: 'center' }); li.classList.add('pp-hit'); setTimeout(function () { li.classList.remove('pp-hit'); }, 1600);
          var old = l.querySelector('.pp-back'); if (old) old.remove();
          var back = h('button', { class: 'pp-more pp-back', type: 'button', text: '↩ Back to the text', onclick: function () { back.remove(); if (sb) sb.scrollTo({ top: top, behavior: 'smooth' }); if (from && from.focus) from.focus({ preventScroll: true }); } });
          li.appendChild(back); back.focus({ preventScroll: true });
        } });
      });
    };
  }
  function ppAccounts(list, fn) {
    var rep = h('div', { class: 'pp-rep' }), SHOW = 3;
    list.forEach(function (r, i) { var d = h('div', { class: 'pp-acct' }, [h('div', { class: 'who', text: r.who || 'Account' }), h('p', {}, [r.t].concat(fn ? fn(r.src) : []))]); if (i >= SHOW) d.hidden = true; rep.appendChild(d); });
    if (list.length > SHOW) { var more = h('button', { class: 'pp-more', type: 'button', text: '+ ' + (list.length - SHOW) + ' more account' + (list.length - SHOW > 1 ? 's' : ''), onclick: function () { Array.prototype.forEach.call(rep.children, function (c) { c.hidden = false; }); more.remove(); } }); rep.appendChild(more); }
    return rep;
  }
  /* analyst grades beside each citation: source reliability A-F, and for a pin's own sources the entry's credibility 1-6 */
  var GRADES = window.ATLAS_GRADES || { rel: {}, cred: {} };
  var REL_TEXT = { A: 'Completely reliable', B: 'Usually reliable', C: 'Fairly reliable', D: 'Not usually reliable', E: 'Unreliable', F: 'Reliability cannot be judged' };
  var CRED_TEXT = { 1: 'Confirmed by other sources', 2: 'Probably true', 3: 'Possibly true', 4: 'Doubtful', 5: 'Improbable', 6: 'Truth cannot be judged' };
  /* One publisher: when every source on an entry comes from the same organisation (registered domain), say so, next to the sources.
     Same rule as scripts/check-evidence.mjs and scripts/lib/provenance.mjs (publisherOf). Applies to every entry with sources. */
  function publisherOf(u) { var h = ''; try { h = new URL(u).hostname.toLowerCase(); } catch (e) { return ''; } var p = h.split('.'); if (p.length <= 2) return h; var t2 = p.slice(-2).join('.'); return /^(co|com|org|gov|ac|net).[a-z]{2}$/.test(t2) ? p.slice(-3).join('.') : t2; }
  function onePublisher(srcs) { var set = {}, n = 0; (srcs || []).forEach(function (x) { var p = x && x.u ? publisherOf(x.u) : ''; if (p && !set[p]) { set[p] = 1; n++; } }); return n === 1 ? Object.keys(set)[0] : null; }
  function pubNote(srcs) { var p = onePublisher(srcs); return p ? h('p', { class: 'one-pub', title: 'Every source listed here comes from ' + p + '. Another organisation repeating the same report would still count as separate, so even two publishers is a floor, not proof.', text: 'One publisher only: ' + p + '. Not yet backed by a second, independent source.' }) : null; }
  function gradeTag(x, key) {
    var g = x && x.u && GRADES.rel[x.u]; if (!g) return null;
    var c = key && GRADES.cred[key] ? GRADES.cred[key][x.u] : null;
    var tip = 'Source: ' + REL_TEXT[g[0]] + ' (' + g[1] + ').' + (c ? ' This entry: ' + CRED_TEXT[c] + '.' : '') + (g[2] ? '' : ' Default grade by type of source, not an individual assessment.');
    var b = h('button', { type: 'button', class: 'grade g-' + g[0], text: g[0] + (c ? c : ''), title: tip, 'aria-expanded': 'false', 'aria-label': 'Grade ' + g[0] + (c ? c : '') + '. ' + tip });
    b.addEventListener('click', function (e) {
      e.stopPropagation(); var li = b.parentNode, ex = li && li.querySelector('.grade-exp');
      if (ex) { ex.remove(); b.setAttribute('aria-expanded', 'false'); } else if (li) { li.appendChild(h('small', { class: 'grade-exp', role: 'note', text: tip })); b.setAttribute('aria-expanded', 'true'); }
    });
    b.addEventListener('keydown', function (e) { if (e.key === 'Escape' && b.getAttribute('aria-expanded') === 'true') { e.stopPropagation(); b.click(); } });
    return b;
  }
  /* Per entry: its evidence level, and who approved it and when (PRD s10, evidence rule 9). Says "not recorded" rather than leaving it out. */
  var LEVEL_WORDS = { documented: 'Documented', testimony: 'Testimony', suspected: 'Suspected', context: 'Context' };
  function evidenceLine(key) {
    var s = key && (BY_ID[key] || (window.ATLAS_OFFMAP || []).filter(function (x) { return x.id === key; })[0]), lv = s && s.level; if (!lv) return null;
    var rv = GRADES.rev && GRADES.rev[key];
    return h('p', { class: 'evi', text: 'Level: ' + (LEVEL_WORDS[lv] || lv) + '. ' + (rv ? 'Approved by ' + rv[0] + ' on ' + rv[1] + '.' : 'Approval: no reviewer or date is on record for this entry.') });
  }
  function ppSources(body, srcs, quoteKey) {
    if (!srcs || !srcs.length) { if (quoteKey && evidenceLine(quoteKey)) ppSec(body, 'Sources', [evidenceLine(quoteKey), h('p', { class: 'pp-note', text: 'No sources are recorded for this entry.' })]); return null; }
    var list = h('ol', { class: 'srcs' }, srcs.map(function (x) { var li = h('li', {}, [gradeTag(x, quoteKey), x.u ? h('a', { href: x.u, target: '_blank', rel: 'noopener', text: x.t }) : x.t]); if (x.u) li.dataset.u = x.u; return li; }));
    ppSec(body, 'Sources', [pubNote(srcs), evidenceLine(quoteKey), list, list.querySelector('.grade') ? h('p', { class: 'grade-key', text: 'Letter: reliability of the source, A to F. Number: how well this entry is corroborated, 1 to 6. Select a grade for its meaning.' }) : null]);
    if (quoteKey) (function fetchPassages() {
      loadQuotes().then(function (Q) {
        if (Q) return addPassages(list, Q[quoteKey] || {});
        var note = h('p', { class: 'pp-note load-failed', role: 'status' }, ['The stored passages could not be loaded' + (navigator.onLine === false ? ' (you are offline). ' : '. '),
          h('button', { class: 'pp-more', type: 'button', text: 'Try again', onclick: function () { note.remove(); fetchPassages(); } })]);
        if (list.parentNode) list.parentNode.insertBefore(note, list.nextSibling);
      });
    })();
    return list;
  }
  function linkBtn(icon, name, sub, go) { return h('button', { onclick: go }, [icon, h('span', {}, [name, sub ? h('small', { text: sub }) : null])]); }
  function areaGlyph(a) { return h('span', { class: 'glyph circle', style: 'background:#738091' }, [h('span', { html: areaIcon(a) })]); }
  function goArea(a) { openArea(a); map.flyTo([a.lat, a.lon], a.kind === 'town' ? 14 : 15, { duration: 0.8 }); }
  function areasHolding(s) {
    var P = PANELS[s.id] || {};
    if (P.area && AREA_BY_ID[P.area]) return [AREA_BY_ID[P.area]];
    return AREAS.filter(function (a) { return GEO_KINDS[a.kind] && a.r && map.distance([a.lat, a.lon], [s.lat, s.lon]) <= a.r * 1000; }).sort(function (x, y) { return x.r - y.r; });
  }
  function sitesInside(a) { return SITES.filter(function (s) { var P = PANELS[s.id] || {}; return P.area ? P.area === a.id : map.distance([a.lat, a.lon], [s.lat, s.lon]) <= a.r * 1000; }); }
  function yrs(s) { return s.y0 ? (s.y1 && s.y1 !== s.y0 ? s.y0 + '–' + s.y1 : String(s.y0)) : ''; }
  function furtherResearch(body, ai, docOpts, docMore, elder) {
    var fr = ppSec(body, 'Further research', [], 'pp-fr');
    add(fr, ai);
    if (docOpts) docsSection(fr, docOpts, 'In the archive', docMore);
    if (elder) fr.appendChild(elder);
    if (fr.children.length < 2) fr.remove();
    return fr;
  }
  function freePad() {   // the part of the map a phone's record sheet covers
    if (DESKTOP.matches) return [24, 24];
    var mapEl = $('map').getBoundingClientRect(); return [24, Math.round(Math.min(innerHeight * 0.66, mapEl.height * 0.7)) + 12];
  }
  function zoomBtn(lat, lon, z, rKm) {
    var b = h('button', { class: 'btn', text: rKm ? 'Zoom to area' : 'Zoom', title: rKm ? 'Show the whole area the place lies in (± ' + rKm + ' km). Press again for street level.' : null, onclick: function () {
      var street = z || 16;
      if (!rKm) { map.flyTo(aimAbovePanel(lat, lon, street), street, { duration: 0.8 }); return; }
      var box = L.latLng(lat, lon).toBounds(rKm * 2000), pad = freePad(), fit = Math.min(street, map.getBoundsZoom(box, false, L.point(48, 24 + pad[1])));
      var atFit = map.getZoom() === fit && map.getBounds().contains(box);
      if (atFit && fit < street) { map.flyTo(aimAbovePanel(lat, lon, street), street, { duration: 0.8 }); b.textContent = 'Zoom to area'; }
      else { map.flyToBounds(box, { paddingTopLeft: [24, 24], paddingBottomRight: pad, maxZoom: street, duration: 0.8 }); if (fit < street) b.textContent = 'Zoom to street'; }
    } });
    return b;
  }
  function showBtn(lat, lon) { return h('button', { class: 'btn', text: 'Show on map', title: 'Bring this place back into view without changing the zoom', onclick: function () { map.panTo(aimAbovePanel(lat, lon, map.getZoom()), { duration: 0.5 }); } }); }
  function streetBtn(lat, lon, name) { return h('button', { class: 'btn', text: 'Street 3D', onclick: function () { openStreet(lat, lon, name || ''); } }); }

  function openSite(s) {
    track('open', 'site:' + s.id, s.name);
    var lay = LAYERS[s.layer], P = PANELS[s.id] || {}, ev = siteKind(s) === 'event';
    var body = newSheet(ev ? 'Event' : 'Site');
    markSelected(s.id);
    var srcs = s.sources || [], srcList = null, fn = footnotes(srcs, function () { return srcList; });
    ppHead(body, { icon: glyph(s.layer), title: s.name, ar: s.ar, type: lay.label });
    if (ev) ppStatus(body, [ppField('Occurrence', existPill(s.level)), ppField('Date', P.date || s.period || yrs(s)), ppField('Location', locLabel(s)), P.toll ? ppField('Toll', P.toll) : null, (window.ATLAS_ICON_CLASSES || {})[s.icon] && s.region ? ppField('Kind', window.ATLAS_ICON_CLASSES[s.icon]) : null]);
    else ppStatus(body, [ppField('Existence', existPill(s.level)), ppField('In use', yrs(s) || s.period), s.period && yrs(s) && s.period !== yrs(s) ? ppField('Dates as recorded', s.period) : null, ppField('Location', locLabel(s)), s.posSrc && s.posSrc.t ? ppField('Position taken from', s.posSrc.u ? h('a', { href: s.posSrc.u, target: '_blank', rel: 'noopener', text: s.posSrc.t }) : s.posSrc.t) : null, ppField('Present condition', P.condition), (window.ATLAS_ICON_CLASSES || {})[s.icon] && s.region ? ppField('Kind', window.ATLAS_ICON_CLASSES[s.icon]) : null]);
    ppActs(body, [zoomBtn(s.lat, s.lon, null, s.r), showBtn(s.lat, s.lon), thenNowButton(s.lat, s.lon), streetBtn(s.lat, s.lon, s.name)]);

    // assessment: bottom line, then the hand-written chronology (sites, by year) or sequence (events, by day or hour), else the record text.
    // Site rows are sorted by year (same-year rows keep the order they were written in, so write them in date order);
    // rows with no year go in their own list rather than getting a guessed date. Event sequences keep the order written;
    // scripts/check-panels.mjs checks that order against each line's "at" date.
    var rows = ((ev ? P.sequence : P.events) || []).filter(function (e) { return e && e.t; }), chron = null, undated = [];
    if (!ev) { undated = rows.filter(function (e) { return !+e.y; }); rows = rows.filter(function (e) { return +e.y; }).sort(function (a, b) { return +a.y - +b.y; }); }
    var rowLi = function (e, label) { return h('li', {}, [h('span', { class: 'y', text: label }), h('span', {}, [!ev && e.d ? h('span', { class: 'd', text: e.d + ' · ' }) : null, e.t].concat(fn(e.src)))]); };
    if (rows.length || undated.length) chron = h('div', { class: 'pp-chron-wrap' }, [
      rows.length ? h('ol', { class: 'pp-chron' + (ev ? ' seq' : '') }, rows.map(function (e) { return rowLi(e, ev ? (e.w || '—') : String(e.y)); })) : null,
      undated.length ? h('h4', { class: 'pp-sub pp-undated', text: 'Not dated in the sources' }) : null,
      undated.length ? h('ul', { class: 'pp-chron pp-nodate' }, undated.map(function (e) { return h('li', {}, [h('span', {}, [e.t].concat(fn(e.src)))]); })) : null]);
    var bl = P.bottom || s.relevance, same = function (a, b) { return String(a || '').trim().replace(/[.\s]+$/, '').toLowerCase() === String(b || '').trim().replace(/[.\s]+$/, '').toLowerCase(); };
    var blDup = !P.bottom && (same(bl, s.name) || (!chron && String(s.text || '').trim().indexOf(String(bl || '').trim()) === 0));   // the words stay on the page: in the title or in the text right below
    var asmt = ppSec(body, 'Assessment', [blDup ? null : h('p', { class: 'pp-bl' }, [bl].concat(P.bottomSrc ? fn(P.bottomSrc) : []))]);
    if (span(s)[1] < 1969 || span(s)[0] > 2011) asmt.appendChild(h('p', { class: 'pp-note', text: 'Outside the Gaddafi era (1969–2011).' }));
    if (chron) { asmt.appendChild(chron); asmt.appendChild(h('details', { class: 'pp-full' }, [h('summary', { text: 'Full record' }), plainText(s.text)])); }
    else asmt.appendChild(plainText(s.text));
    if ((P.conflicts || []).length) asmt.appendChild(h('div', { class: 'pp-conflict' }, [h('b', { text: 'Conflicting reporting' })].concat(P.conflicts.map(function (c) { return h('p', {}, [c.t].concat(fn(c.src))); }))));
    ppSlot(asmt, 'pp-slot-prof');

    // reporting: accounts from people who were there; family notes join it below
    var accts = P.reporting || [];
    if (accts.length || canRead) {
      var rep = ppSec(body, 'Reporting', [accts.length ? ppAccounts(accts, fn) : h('p', { class: 'pp-empty', text: 'No witness accounts recorded for this ' + (ev ? 'event' : 'site') + ' yet.' })], 'pp-reporting');
      ppSlot(rep, 'pp-slot-rep');
    }

    // connected: the area it belongs to, then linked places; documented connections join below
    var conn = ppSec(body, 'Connected', [], 'pp-connected'), box = h('div', { class: 'links' });
    areasHolding(s).slice(0, 1).forEach(function (a) { box.appendChild(linkBtn(areaGlyph(a), a.name, (KIND_LABEL[a.kind] || 'Area') + (ev ? ' · where it happened' : ' · the area it is in'), function () { goArea(a); })); });
    linksFor(s.id).forEach(function (x) {
      if (visible(x.other)) L.polyline([[s.lat, s.lon], [x.other.lat, x.other.lon]], { color: '#4c90f0', weight: 2, opacity: 0.85, dashArray: '6 6', interactive: false }).addTo(linkLayer);
      box.appendChild(linkBtn(glyph(x.other.layer), x.other.name, x.why, function () { focusSite(x.other); }));
    });
    if (box.children.length) conn.appendChild(box);
    ppSlot(conn, 'pp-slot-conn');

    srcList = ppSources(body, srcs, s.id);
    furtherResearch(body,
      aiBox({ kind: ev ? 'historical event' : 'historical site', name: s.name, arabic: s.ar, category: lay.label, evidence: LEVELS[s.level], period: s.period, summary: s.relevance + ' ' + s.text, lat: s.lat, lon: s.lon }, QS[s.id] || [],
        function () { return contextFor({ lat: s.lat, lon: s.lon, places: [s.id], words: [s.name].concat(s.ar ? [s.ar] : []).concat(s.aliases || []) }); }),
      { places: [s.id], words: [s.name].concat(s.aliases || []) }, s.name, elderSection(s));
    /* Where pins sit on top of each other at this zoom (the city below zoom 13), the ones under this pin are listed here, so
       each can be opened by pointer or keyboard without zooming. Nothing is hidden or merged on the map. */
    var underSlot = h('div', { class: 'pp-under-slot' }); body.appendChild(underSlot);
    var underFill = function () {
      if (selected !== s.id || !underSlot.parentNode) return; underSlot.innerHTML = '';
      var z = map.getZoom(), at = function (o) { return map.project([o.lat, o.lon], z).add([o.dx || 0, o.dy || 0]); }, p0 = at(s);
      var under = SITES.filter(function (o) { if (o === s || !siteLayer.hasLayer(markers[o.id])) return false; var q = at(o); return Math.abs(q.x - p0.x) < 12 && Math.abs(q.y - p0.y) < 12; });
      if (!under.length) return;
      var box = h('div', { class: 'links' }); under.forEach(function (o) { box.appendChild(linkBtn(glyph(o.layer), o.name, (siteKind(o) === 'event' ? 'Event' : 'Site') + (yrs(o) ? ' · ' + yrs(o) : ''), function () { focusSite(o); })); });
      ppSec(underSlot, 'Under the same spot at this zoom (' + under.length + ')', [h('p', { class: 'pp-note', text: 'These pins overlap this one on the map as it is drawn now. Zooming in separates them.' }), box], 'pp-under');
    };
    setTimeout(underFill, 1200); map.on('zoomend', function uz() { if (selected !== s.id) { map.off('zoomend', uz); return; } setTimeout(underFill, 50); });
    body.appendChild(h('p', { class: 'pp-ref', dir: 'ltr', text: s.lat.toFixed(4) + ', ' + s.lon.toFixed(4) + (s.ref ? ' · ' + s.ref : '') }));
    openPanel('sheet');
    drawTimeline();
    if (!DESKTOP.matches && !aiming) { var pt = map.latLngToContainerPoint([s.lat, s.lon]), mh = $('map').clientHeight; if (pt.y > mh * 0.3 || pt.y < 40) map.panTo(aimAbovePanel(s.lat, s.lon, map.getZoom()), { duration: 0.5 }); }
  }

  /* ---------- present-day feature details ---------- */
  var KIND = {
    landuse: function (t) { return ({ residential: 'Residential zone', commercial: 'Commercial zone', retail: 'Shopping / retail zone', industrial: 'Industrial zone' })[t.landuse] || 'Land use zone'; },
    buildings: function (t) { return t.building && t.building !== 'yes' ? 'Building (' + t.building.replace(/_/g, ' ') + ')' : 'Building'; },
    military: function (t) { return t.military ? 'Military: ' + t.military.replace(/_/g, ' ') : 'Military area'; },
    water: function (t) { return ({ water_well: 'Water well', water_tower: 'Water tower', water_works: 'Water works', reservoir_covered: 'Covered reservoir' })[t.man_made] || (t.landuse === 'reservoir' ? 'Reservoir' : 'Water facility'); },
    oil: function (t) { return t.man_made === 'petroleum_well' ? 'Oil or gas well' : t.man_made === 'storage_tank' ? 'Fuel storage tank' : t.industrial === 'refinery' ? 'Refinery' : 'Oil & gas facility'; }
  };
  var EXPLAIN = {
    landuse: 'This is how the area is used today. Land use under Gaddafi may have been different, since Tripoli grew a great deal after the 1980s.',
    buildings: 'A building as it stands today. It may not have existed under Gaddafi.',
    military: 'An area marked as military in today’s map data. Many of these are Gaddafi-era bases that later forces took over, but the map data does not say when a site was built or who used it under Gaddafi. Only the researched camp profiles date a site, so being on this layer does not mean a site existed in 1969–2011.',
    water: 'Part of the water supply as mapped today. Before the Great Man-Made River reached the city, Tripoli depended heavily on local groundwater wells.',
    oil: 'An oil or gas facility mapped today. Tripoli has no major oil fields; Libya’s main fields lie far to the south and east.'
  };
  EXTRA.forEach(function (d) { KIND[d[0]] = d[6]; EXPLAIN[d[0]] = d[7]; });
  function openFeature(k, el) {
    var t = el.tags || {};
    var body = newSheet('Present-day map data');
    markSelected(null);
    var name = t['name:en'] || t.name || KIND[k](t);
    var lat = el.lat || (el.bounds ? (el.bounds.minlat + el.bounds.maxlat) / 2 : null);
    var lon = el.lon || (el.bounds ? (el.bounds.minlon + el.bounds.maxlon) / 2 : null);
    body.appendChild(h('div', { class: 'idrow' }, [h('span', { text: 'OSM ' + el.type.toUpperCase() + ' ' + el.id }), lat ? h('span', { text: lat.toFixed(4) + ', ' + lon.toFixed(4) }) : null]));
    body.appendChild(h('div', { class: 'tags' }, [h('span', { class: 'tag', style: '--c:#4c90f0', text: 'OpenStreetMap, today' })]));
    body.appendChild(h('div', {}, [h('h1', { class: 'd-title', text: name }), t.name && t.name !== name ? h('div', { class: 'd-ar', text: t.name }) : null]));
    var kb = (t['name:en'] && areaByName(t['name:en'])) || (t.name && areaByName(t.name)) || (t['name:ar'] && areaByName(t['name:ar']));
    if (kb && (k === 'military' || k === 'water' || k === 'oil' || kb.kind === 'military' || kb.kind === 'landmark' || kb.kind === 'prison' || kb.kind === 'government')) {
      body.appendChild(h('p', { class: 'brief', text: kb.summary }));
      [['History', kb.history], ['Under Gaddafi, 1969–2011', kb.era], ['Today', kb.today], ['Still unclear', kb.uncertain]].forEach(function (x) { if (x[1]) body.appendChild(h('div', { class: 'sec' }, [h('h3', { text: x[0] }), h('p', { class: 'd-text', text: x[1] })])); });
      if ((kb.sources || []).length) body.appendChild(sourcesList(kb.sources));
    } else {
      body.appendChild(h('p', { class: 'brief', text: KIND[k](t) + '. ' + EXPLAIN[k] }));
      var inA = lat ? areaAt(L.latLng(lat, lon)) : null;
      if (inA) body.appendChild(h('div', { class: 'links' }, [h('button', { onclick: function () { openArea(inA.a); } }, [h('span', { class: 'dtag', text: KIND_LABEL[inA.a.kind] }), h('span', {}, ['In ' + inA.a.name, h('small', { text: inA.a.summary ? inA.a.summary.slice(0, 120) + '…' : '' })])])]));
    }
    var rows = Object.keys(t).filter(function (x) { return !/^(source|note|fixme|wikidata|created_by)/.test(x); }).slice(0, 12);
    if (rows.length) body.appendChild(h('div', { class: 'sec' }, [h('h3', { text: 'Map details' }), h('table', { class: 'kv' }, [h('tbody', {}, rows.map(function (x) { return h('tr', {}, [h('td', { text: x.replace(/_/g, ' ') }), h('td', { text: t[x] })]); }))])]));
    add(body, aiBox({ kind: 'present-day map feature (OpenStreetMap)', type: KIND[k](t), name: name, tags: t, lat: lat, lon: lon }, kb ? areaQuestions(kb) : (FEATQ[k] || []).map(function (x) { return x.replace(/\{x\}/g, name); }),
      function () { return contextFor({ areas: kb ? [kb] : [], lat: lat, lon: lon, places: kb ? [kb.id] : [], words: [name, t.name, t['name:en']].filter(Boolean) }); }));
    if (kb) docsSection(body, { places: [kb.id], words: areaNames(kb).filter(function (x) { return x && x.length > 3; }) }, 'In the archive', kb.name);
    body.appendChild(h('p', { class: 'd-text', style: 'font-size:.8em', html: '<a href="https://www.openstreetmap.org/' + el.type + '/' + el.id + '" target="_blank" rel="noopener">View on OpenStreetMap</a>' }));
    openPanel('sheet');
  }

  /* ---------- ask about any spot ---------- */
  var spotMarker = null, lastSpot = 0, picking = false;
  function nearestDistrict(ll) {
    var best = null;
    DISTRICTS.forEach(function (d) { var m = map.distance(ll, [d[2], d[3]]); if (!best || m < best.m) best = { name: d[0], ar: d[1], m: m }; });
    return best;
  }
  function openSpot(ll) {
    var now = Date.now(); if (now - lastSpot < 800) return; lastSpot = now;
    setPicking(false);
    var body = newSheet('Selected spot');
    markSelected(null);
    if (spotMarker) spotMarker.setLatLng(ll);
    else spotMarker = L.marker(ll, { interactive: false, keyboard: false, zIndexOffset: 1000, icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="spot"><div class="ping"></div></div>' }) }).addTo(map);
    var dist = nearestDistrict(ll);
    var near = SITES.map(function (s) { return { s: s, m: map.distance(ll, [s.lat, s.lon]) }; }).filter(function (x) { return x.m < 3000; }).sort(function (a, b) { return a.m - b.m; });
    var nearAll = near; near = nearAll.slice(0, 5);
    var place = { kind: 'spot on the map', lat: +ll.lat.toFixed(5), lon: +ll.lng.toFixed(5), nearestDistrict: dist.name + ' (' + km(dist.m) + ' away' + (dist.m < 2500 ? ')' : '; a Tripoli reference point, not this spot’s district)'), nearbySites: near.map(function (x) { return x.s.name + ' (' + km(x.m) + ')'; }), address: null };

    body.appendChild(h('div', { class: 'idrow' }, [h('span', { text: 'SPOT' }), h('span', { text: ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5) })]));
    var title = h('h1', { class: 'd-title', text: (areaAt(ll) || {}).a ? areaAt(ll).a.name : dist.m < 2500 ? dist.name : 'Selected spot' });
    var addr = h('div', { class: 'd-ar', text: 'Looking up the address…' });
    body.appendChild(h('div', {}, [title, addr]));
    body.appendChild(h('dl', { class: 'meta' }, [
      h('dt', { text: dist.m < 2500 ? 'District' : 'Nearest Tripoli reference point' }), h('dd', { text: dist.name + ' · ' + dist.ar + ' · ' + km(dist.m) + (dist.m < 2500 ? '' : ' away (not this spot’s district)') }),
      h('dt', { text: 'Nearby' }), h('dd', { text: nearAll.length ? nearAll.length + ' mapped place' + (nearAll.length > 1 ? 's' : '') + ' within 3 km, all layers and years' + (nearAll.length > near.length ? ' · nearest ' + near.length + ' listed below' : '') : 'No mapped places within 3 km' })
    ]));
    if (near.length) {
      var box = h('div', { class: 'links' });
      var nearBtn = function (x) { return h('button', { onclick: function () { focusSite(x.s); } }, [glyph(x.s.layer), h('span', {}, [x.s.name, h('small', { text: km(x.m) + ' away' })])]); };
      near.forEach(function (x) { box.appendChild(nearBtn(x)); });
      var moreNear = nearAll.length > near.length ? h('button', { class: 'pp-more', type: 'button', text: 'Show the other ' + (nearAll.length - near.length) + ' within 3 km', onclick: function () { nearAll.slice(near.length).forEach(function (x) { box.appendChild(nearBtn(x)); }); moreNear.remove(); } }) : null;
      body.appendChild(h('div', { class: 'sec' }, [h('h3', { text: 'Mapped places nearby' }), box, moreNear]));
    }
    var inArea = areaAt(ll);
    if (inArea) {
      var A = inArea.a;
      body.appendChild(h('div', { class: 'sec' }, [h('h3', { text: 'About ' + A.name }), h('p', { class: 'd-text', text: A.summary || '' }), A.era ? h('p', { class: 'd-text', text: A.era.length > 420 ? A.era.slice(0, 420).replace(/\s\S*$/, '') + '…' : A.era }) : null,
        h('button', { class: 'btn', text: 'Read the full profile of ' + A.name, onclick: function () { openArea(A); } })]));
    }
    var nearMil = areasNear(ll, ['military', 'prison', 'government', 'landmark'], 2000, 4);
    if (nearMil.length) {
      var mb = h('div', { class: 'links' });
      nearMil.forEach(function (x) { mb.appendChild(h('button', { onclick: function () { openArea(x.a); } }, [h('span', { class: 'dtag', text: KIND_LABEL[x.a.kind] }), h('span', {}, [x.a.name, h('small', { text: km(x.m) + ' away' })])])); });
      body.appendChild(h('div', { class: 'sec' }, [h('h3', { text: 'Known sites nearby' }), mb]));
    }
    var nearName = near.length ? near[0].s.name : null;
    var spotQs = SPOTQ.filter(function (x) { return nearName || x.indexOf('{n}') < 0; }).map(function (x) { return x.replace(/\{d\}/g, inArea ? inArea.a.name : dist.m < 2500 ? dist.name : 'this area').replace(/\{n\}/g, nearName); });
    if (inArea) place.area = inArea.a.name;
    add(body, aiBox(place, spotQs, function () { return contextFor({ lat: ll.lat, lon: ll.lng, words: place.address ? [place.address.split(',')[0]] : [] }); }));
    body.appendChild(h('div', { class: 'row-btns' }, [h('button', { class: 'btn', text: 'Ask about another spot', onclick: function () { setPicking(true); } })]));
    openPanel('sheet');

    var ac = new AbortController(); setTimeout(function () { ac.abort(); }, 8000);
    fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&accept-language=en&lat=' + ll.lat + '&lon=' + ll.lng, { signal: ac.signal })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (j) {
        var a = j.address || {};
        var area = a.neighbourhood || a.suburb || a.quarter || a.city_district || a.village || a.town;
        if (area && !inArea) title.textContent = area;
        addr.textContent = j.display_name || 'No address found for this spot.';
        place.address = j.display_name || null;
      })
      .catch(function () { addr.textContent = 'Address lookup is unavailable right now.'; });
  }
  function setPicking(on) {
    picking = on;
    document.body.classList.toggle('picking', on);
    if (pickBtn) pickBtn.classList.toggle('on', on);
    if (on) { status('Tap anywhere on the map to ask about that spot.'); if (!DESKTOP.matches) closePanel('sheet'); }
    else if ($('status').textContent.indexOf('Tap anywhere') === 0) status(null);
  }
  var pickBtn = null;
  var PickControl = L.Control.extend({
    options: { position: 'topright' },
    onAdd: function () {
      var wrap = L.DomUtil.create('div', 'leaflet-bar');
      pickBtn = L.DomUtil.create('a', '', wrap);
      pickBtn.href = '#'; pickBtn.innerHTML = '◎'; pickBtn.title = 'Ask about a spot'; pickBtn.setAttribute('role', 'button'); pickBtn.setAttribute('aria-label', 'Ask about a spot on the map');
      L.DomEvent.on(pickBtn, 'click', function (e) { L.DomEvent.stop(e); setPicking(!picking); });
      L.DomEvent.disableClickPropagation(wrap);
      return wrap;
    }
  });
  new PickControl().addTo(map);
  map.on('click', function (e) { if (picking) openSpot(e.latlng); });
  map.on('contextmenu', function (e) { if (window.ATLAS_CTX && window.ATLAS_CTX(e)) return; openSpot(e.latlng); });
  (function longPress() {
    var el = map.getContainer(), timer = null, start = null;
    el.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { clearTimeout(timer); return; }
      var t = e.touches[0]; start = [t.clientX, t.clientY];
      clearTimeout(timer);
      timer = setTimeout(function () {
        var r = el.getBoundingClientRect();
        openSpot(map.containerPointToLatLng([start[0] - r.left, start[1] - r.top]));
        if (navigator.vibrate) try { navigator.vibrate(15); } catch (x) {}
      }, 650);
    }, { passive: true });
    el.addEventListener('touchmove', function (e) { if (!start) return; var t = e.touches[0]; if (Math.abs(t.clientX - start[0]) + Math.abs(t.clientY - start[1]) > 12) clearTimeout(timer); }, { passive: true });
    ['touchend', 'touchcancel'].forEach(function (n) { el.addEventListener(n, function () { clearTimeout(timer); }, { passive: true }); });
  })();

  /* ---------- AI answers through the family relay ---------- */
  var creditHidden = false;
  function fitBanner() {
    var b = $('credit');
    document.documentElement.style.setProperty('--banner-h', b.hidden ? '0px' : b.offsetHeight + 'px');
    map.invalidateSize();
  }
  function showCredit(c) {
    var b = $('credit');
    if (!c || !c.tracked || !c.low || creditHidden) { b.hidden = true; fitBanner(); return; }
    b.classList.toggle('out', !!c.out);
    $('credit-msg').textContent = c.out
      ? 'AI answers are paused: the AI credit has run out. Let ' + OWNER + ' know.'
      : 'AI credit is running low: about $' + Number(c.remaining).toFixed(2) + ' left. Let ' + OWNER + ' know.';
    b.hidden = false; fitBanner();
  }
  window.addEventListener('resize', fitBanner);
  $('credit-x').onclick = function () { creditHidden = true; $('credit').hidden = true; fitBanner(); };
  function relay(code, payload) {
    var hd = { 'Content-Type': 'application/json' }; if (!GATED) hd['X-Family-Code'] = code;
    if (payload && window.ATLAS_LANG === 'ar' && !payload.owner) payload.lang = 'ar';
    return fetch(CFG.aiEndpoint, { method: 'POST', credentials: 'same-origin', headers: hd, body: JSON.stringify(payload) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (j && j.credit) showCredit(j.credit); if (!r.ok) { if (GATED && (r.status === 401 || (r.status === 403 && j.signin && FAMILY))) { location.href = '/login?next=' + encodeURIComponent(location.pathname); } var e = new Error(j.error || ('Error ' + r.status)); e.code = r.status; throw e; } return j; }); });
  }
  /* ---------- knowledge: area profiles and the document archive ---------- */
  var AREAS = window.ATLAS_AREAS || [];
  var AREA_BY_ID = {};
  AREAS.forEach(function (a) { AREA_BY_ID[a.id] = a; });

  /* researched landmarks and buildings: one marker each, opening the full profile */
  var milBy = {}, profBy = {}, priGroup = L.layerGroup(), wpnGroup = L.layerGroup(), profGroup = L.layerGroup(), profOn = store.get('prof', true), milGroup = L.layerGroup(), milOn = store.get('milprof', true);
  var PROF_SVG = '<path d="M12 2 2 7v2h20V7zM4 11v8H2v3h20v-3h-2v-8h-3v8h-2v-8h-4v8H9v-8z"/>';   // government building
  var PRISON_SVG = '<path fill-rule="evenodd" d="M3 3h18v18H3zm3 3v12h1.8V6zm4.2 0v12H12V6zm4.2 0v12h1.8V6z"/>';   // prison: barred window
  // miscellaneous: any researched place with no drawing of its own (landmarks, unclassified military sites, neighbourhoods)
  var MISC_SVG = '<circle cx="5" cy="12" r="2.6"/><circle cx="12" cy="12" r="2.6"/><circle cx="19" cy="12" r="2.6"/>';
  var MISC_C = '#6b7280';   // neutral grey: no layer uses it
  function profIcon(a) {
    var mil = a.kind === 'military' || /^wp-|^npic-/.test(a.id) || !!WEAPON_ICON[a.id], w = mil ? weaponSvg(a) : null;
    if (w) return { svg: w, c: '#55603a' };
    if (a.kind === 'government') return { svg: PROF_SVG, c: '#6f5f45' };
    if (a.kind === 'prison') return { svg: PRISON_SVG, c: '#6f5f45' };
    return { svg: MISC_SVG, c: mil ? '#55603a' : MISC_C, misc: true };
  }
  var MISSILE_SVG = '<path d="M2 17.2h20v2.3H2z"/><circle cx="5" cy="21.6" r="1.5"/><circle cx="10" cy="21.6" r="1.5"/><circle cx="15.5" cy="21.6" r="1.5"/><path d="M16.5 11.5H21v5.7h-4.5z"/><path transform="rotate(-55 5.5 16.6)" d="M5.5 14.4h9.6v4.4H5.5z"/><g transform="translate(11.2 9.4) rotate(-55)"><path d="M0-.95H6.6L10 0 6.6.95H0z"/><path d="M0-.95-1.9-2.8H2.2L3.2-.95zM0 .95-1.9 2.8H2.2L3.2.95z"/></g><circle cx="13.6" cy="12.7" r="1.5"/><circle cx="15.3" cy="14.4" r="1.1"/>';
  /* one distinct glyph per weapons-programme site (24x24, drawn in the military colour) */
  function trefoil() { var o = '', R = 9.2, r = 3.3, i, a0, a1, p = function (rad, a) { return (12 + rad * Math.cos(a)).toFixed(2) + ' ' + (12 + rad * Math.sin(a)).toFixed(2); }; for (i = 0; i < 3; i++) { a0 = (-90 + i * 120 - 30) * Math.PI / 180; a1 = (-90 + i * 120 + 30) * Math.PI / 180; o += '<path d="M' + p(r, a0) + 'L' + p(R, a0) + 'A' + R + ' ' + R + ' 0 0 1 ' + p(R, a1) + 'L' + p(r, a1) + 'A' + r + ' ' + r + ' 0 0 0 ' + p(r, a0) + 'z"/>'; } return o + '<circle cx="12" cy="12" r="1.9"/>'; }
  var WEAPON_ICON = {
    'wp-rabta-pharma-150-chemical-plant': '<path d="M9 2h6v2h-1v5.2l5.6 9.6A2 2 0 0 1 17.9 22H6.1a2 2 0 0 1-1.7-3.2L10 9.2V4H9z"/>',
    'wp-ruwagha-chemical-depot': '<path fill-rule="evenodd" d="M5 4c0-1.1 3.1-2 7-2s7 .9 7 2v16c0 1.1-3.1 2-7 2s-7-.9-7-2zM5 8.6v1.8c2 .9 4.5 1.4 7 1.4s5-.5 7-1.4V8.6c-2 .9-4.5 1.4-7 1.4s-5-.5-7-1.4zm0 6v1.8c2 .9 4.5 1.4 7 1.4s5-.5 7-1.4v-1.8c-2 .9-4.5 1.4-7 1.4s-5-.5-7-1.4z"/>',
    'wp-al-hashan-site-a': '<g fill="none" stroke="currentColor" stroke-width="1.6"><ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)"/></g><circle cx="12" cy="12" r="2.2"/>',
    'wp-al-khalla-site-c': trefoil(),
    'wp-salah-eddin-site-d': '<path d="M7 2h10c-.7 4.2-1.7 6.2-1.7 10s1 6.6 2 10H6.7c1-3.4 2-6.2 2-10S7.7 6.2 7 2z"/>',
    'wp-al-fallah-site-b': '<path fill-rule="evenodd" d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm5 -2v12h1.6V6zm6.4 0v12H16V6zM6 18h2v3H6zm10 0h2v3h-2z"/>',
    'wp-al-karamia-site-h': '<path fill-rule="evenodd" d="M3 6l9-4 9 4v12l-9 4-9-4zm8.2 4.4v10.1h1.6V10.4zM12 8.7l6.6-2.9-.6-1.2L12 7.2 6 4.6l-.6 1.2z"/>',
    'wp-el-ezeizia-site-k': '<path fill-rule="evenodd" d="M2 10l10-6 10 6v11H2zm6 11h8v-7H8z"/>',
    'wp-scud-launch-august-2011': '<path d="M2 17.2h20v2.3H2z"/><circle cx="5" cy="21.6" r="1.5"/><circle cx="10" cy="21.6" r="1.5"/><circle cx="15.5" cy="21.6" r="1.5"/><path d="M16.5 11.5H21v5.7h-4.5z"/><path transform="rotate(-55 5.5 16.6)" d="M5.5 14.4h9.6v4.4H5.5z"/><g transform="translate(11.2 9.4) rotate(-55)"><path d="M0-.95H6.6L10 0 6.6.95H0z"/><path d="M0-.95-1.9-2.8H2.2L3.2-.95zM0 .95-1.9 2.8H2.2L3.2.95z"/></g><circle cx="13.6" cy="12.7" r="1.5"/><circle cx="15.3" cy="14.4" r="1.1"/>',
    'tajoura-nuclear': '<path fill-rule="evenodd" d="M12 2c4.6 0 8 3.4 8 7.5V13h2v9H2v-9h2V9.5C4 5.4 7.4 2 12 2zm-1.2 9v3h2.4v-3zM8 16v6h2v-4h4v4h2v-6z"/>',
    'wp-janzour-machine-shop': '<path fill-rule="evenodd" d="M10.4 2h3.2l.5 2.6 1.6.7 2.2-1.5 2.3 2.3-1.5 2.2.7 1.6 2.6.5v3.2l-2.6.5-.7 1.6 1.5 2.2-2.3 2.3-2.2-1.5-1.6.7-.5 2.6h-3.2l-.5-2.6-1.6-.7-2.2 1.5-2.3-2.3 1.5-2.2-.7-1.6L2 13.6v-3.2l2.6-.5.7-1.6-1.5-2.2 2.3-2.3 2.2 1.5 1.6-.7zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7z"/>',
    'wp-tarhuna-underground-facility': '<path fill-rule="evenodd" d="M1 21V11C1 6 6 2 12 2s11 4 11 9v10zm5-1h12v-8c0-3-2.7-5.4-6-5.4S6 9 6 12zm3-1v-6.5c0-1.2 1.3-2 3-2s3 .8 3 2V19z"/>',
    'wp-bin-ghashir-scud-facility': '<path d="M7.5 2l2.6 4.6V16H4.9V6.6zM4.9 12.5L3 16v2h1.9zM10.1 12.5L12 16v2h-1.9zM16.5 5l2.6 4.6V19h-5.2V9.6zM13.9 15.5L12 19v2h1.9zM19.1 15.5L21 19v2h-1.9zM2 22h20v-1.5H2z"/>',
    'wp-jarmah-otrag-launch-site': '<path d="M12 1c2.3 2.3 3.2 5.2 3.2 8.4V15H8.8V9.4C8.8 6.2 9.7 3.3 12 1zM8.8 12.5L6 16.5V19l2.8-1.4zM15.2 12.5l2.8 4V19l-2.8-1.4z"/><path d="M3 22h18v-1.8h-2.2V10h-1.8v10.2H7V10H5.2v10.2H3z"/>',
    'wp-tarabulus-scud-storage-southeast': '<path d="M3 10l4-3h9l5 3.5-5 3.5H7z"/><path d="M3 16h18v2.2H3z"/><circle cx="7" cy="20.5" r="1.5"/><circle cx="12" cy="20.5" r="1.5"/><circle cx="17" cy="20.5" r="1.5"/>'
  };
  function isWpn(a) { return a.kind === 'military' || /^wp-|^npic-/.test(a.id) || !!WEAPON_ICON[a.id]; }
  var SYM_ICON = {
    airfield: '<path d="M21 14.5v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V7.5l-8 5v2l8-2.5v4.5l-2 1.5V20l3.5-1 3.5 1v-1.5l-2-1.5V12z"/>',
    port: '<path fill-rule="evenodd" d="M11 2h2v3.1a3 3 0 1 1-2 0zm1 1.9a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zM11 8h2v10.6c3-.3 5.4-2.2 6.2-4.6l-1.9.4 2.7-3.8 2.2 4.3-1.7-.4C19.6 18.6 16.3 21 12 21S4.400 18.600 2.500 14.500l-1.700.4L3 10.600l2.700 3.800-1.900-.4c.8 2.400 3.200 4.300 6.200 4.600z"/>',
    training: '<path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2.500a7.500 7.500 0 1 1 0 15 7.500 7.500 0 0 1 0-15zM11 1h2v6h-2zM11 17h2v6h-2zM1 11h6v2H1zM17 11h6v2h-6zm-5-3.200a4.200 4.200 0 1 0 0 8.400 4.200 4.200 0 0 0 0-8.400z"/>',
    barracks: '<path fill-rule="evenodd" d="M1 21V10l4-5h14l4 5v11zm5-9v3h12v-3z"/>'
  };
  function weaponSvg(a) { return WEAPON_ICON[a.id] || (a.sym === 'sam' ? MISSILE_SVG : SYM_ICON[a.sym]) || (isMissile(a) ? MISSILE_SVG : null); }
  function isMissile(a) { return /missile|\bSAM\b|scud|surface-to-air/i.test((a.name || '') + ' ' + (a.summary || '')); }
  function drawProfiles() {
    priGroup.clearLayers(); profGroup.clearLayers(); milGroup.clearLayers(); wpnGroup.clearLayers(); milBy = {}; profBy = {};
    var merged = {}; SITES.forEach(function (s) { if (s.profile) merged[s.profile] = 1; });
    AREAS.filter(function (a) { return ['landmark', 'government', 'prison', 'military'].indexOf(a.kind) >= 0 && a.lat && a.lon && !merged[a.id]; }).forEach(function (a) {
      var dup = SITES.some(function (s) { return map.distance([a.lat, a.lon], [s.lat, s.lon]) < 120 && (s.layer === 'landmark' || s.layer === 'power') && fold(s.name).split(' ')[0] === fold(a.name).split(' ')[0]; });
      if (dup) return;
      var pi = profIcon(a);
      // researched prisons and security sites show at every zoom, unless a prison or security pin already marks the spot
      var pri = (a.kind === 'prison' || (a.kind === 'government' && /prison|detention|security|interior/i.test(a.name))) &&
        !SITES.some(function (s) { return (s.layer === 'detention' || s.layer === 'security') && map.distance([a.lat, a.lon], [s.lat, s.lon]) < 300; });
      var m = L.marker([a.lat, a.lon], { keyboard: false, title: a.name, zIndexOffset: pri ? 500 : -200, icon: L.divIcon({ className: '', iconSize: [28, 28], iconAnchor: [14, 14],
        html: '<div class="osm-ic prof' + (pri ? ' pri' : '') + (pi.misc ? ' misc' : '') + '" style="--c:' + pi.c + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + pi.svg + '</svg></div>' }) });
      m.bindTooltip(a.name, { direction: 'top', offset: [0, -12], className: 'site-label' });
      m.on('click', function (ev) { L.DomEvent.stop(ev); if (picking) { openSpot(ev.latlng); return; } openArea(a); });
      m.on('mouseover', function () { m.closeTooltip(); hoverCard([a.lat, a.lon], pi.c, '▣', a.name, [['Type', pi.misc && !isWpn(a) ? 'Other researched place (' + (KIND_LABEL[a.kind] || a.kind).toLowerCase() + ')' : KIND_LABEL[a.kind] || a.kind], ['Arabic', a.ar]], [0, -16]); });
      m.on('mouseout', hideCard);
      var reg = regionAt(a.lat, a.lon) || 'tripoli', sort = isWpn(a) ? null : a.kind === 'government' ? 'gov' : a.kind === 'prison' ? 'prison' : 'misc';
      if (a.documented || isWpn(a)) milBy[reg] = (milBy[reg] || 0) + 1;
      if (sort) { profBy[reg] = profBy[reg] || {}; profBy[reg][sort] = (profBy[reg][sort] || 0) + 1; }
      m.addTo(pri ? priGroup : a.documented ? wpnGroup : isWpn(a) ? milGroup : profGroup);
    });
  }
  function syncProfiles() { if (profOn) map.addLayer(priGroup); else map.removeLayer(priGroup); if (profOn && map.getZoom() >= 14) map.addLayer(profGroup); else map.removeLayer(profGroup); if (milOn && map.getZoom() >= 14) map.addLayer(milGroup); else map.removeLayer(milGroup); if (milOn && map.getZoom() >= 12) map.addLayer(wpnGroup); else map.removeLayer(wpnGroup); }
  map.on('zoomend', syncProfiles);
  $('hist-toggles').appendChild(toggleRow('profiles', 'Researched landmarks & buildings', 'Ministries, hospitals, mosques, old city and historic sites, with histories', profOn, function (v) { profOn = v; store.set('prof', v); syncProfiles(); syncLegends(); }));
  $('hist-toggles').appendChild(toggleRow('milprof', 'Camps & weapons sites', 'Researched military camps, missile and weapons-programme sites; each profile gives the dates its sources cover', milOn, function (v) { milOn = v; store.set('milprof', v); syncProfiles(); }));
  setTimeout(function () { drawProfiles(); syncProfiles(); syncLegends(); }, 0);
  var RECORDS = null, recordsWaiting = null, recordsFailed = false, REC_BY_ID = {};
  function loadRecords() {
    if (RECORDS) return Promise.resolve(RECORDS);
    if (recordsWaiting) return recordsWaiting;
    recordsWaiting = new Promise(function (ok) {
      var sc = document.createElement('script');
      sc.src = 'data/records.js';
      sc.onload = function () { recordsFailed = false; RECORDS = window.ATLAS_RECORDS || []; RECORDS.forEach(function (r) { REC_BY_ID[r.i] = r; }); ok(RECORDS); try { drawTimeline(); } catch (e) {} };
      sc.onerror = function () { recordsFailed = true; RECORDS = []; sc.remove(); ok(RECORDS); };
      document.head.appendChild(sc);
    });
    return recordsWaiting;
  }
  setTimeout(loadRecords, 2500);
  var fold0 = function (t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[ً-ٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[’'`ʿʾ\-_.,()]/g, ' ').replace(/\s+/g, ' ').trim(); };
  var fold = function (t) { var f = fold0(t); return window.ATLAS_NAMEFOLD ? window.ATLAS_NAMEFOLD(f) : f; };
  var squash = function (t) { return fold(t).replace(/^(al|el|ar|as|az|ad|an|at|ash) /, '').replace(/ /g, ''); };
  function areaNames(a) { return [a.name, a.ar].concat(a.aliases || []); }
  function areaByName(name) {
    var n = squash(name); if (!n) return null;
    var exact = AREAS.filter(function (a) { return areaNames(a).some(function (x) { return squash(x) === n; }); });
    if (exact.length) return exact[0];
    if (n.length < 5) return null;
    return AREAS.filter(function (a) { return areaNames(a).some(function (x) { var y = squash(x); return y.length >= 5 && (y.indexOf(n) >= 0 || n.indexOf(y) >= 0); }); })[0] || null;
  }
  // The area a point falls in: the smallest profile whose circle contains it, else the nearest town or neighbourhood.
  function areaAt(ll, kinds) {
    var best = null, near = null;
    AREAS.forEach(function (a) {
      if (kinds && kinds.indexOf(a.kind) < 0) return;
      if (!kinds && ['neighbourhood', 'district', 'town'].indexOf(a.kind) < 0) return;
      var m = map.distance(ll, [a.lat, a.lon]);
      if (m <= (a.r || 1) * 1000 && (!best || (a.r || 1) < (best.a.r || 1))) best = { a: a, m: m };
      if (!near || m < near.m) near = { a: a, m: m };
    });
    return best || (near && near.m < 6000 ? near : null);
  }
  function areasNear(ll, kinds, maxM, n) {
    return AREAS.filter(function (a) { return kinds.indexOf(a.kind) >= 0; }).map(function (a) { return { a: a, m: map.distance(ll, [a.lat, a.lon]) }; })
      .filter(function (x) { return x.m <= maxM; }).sort(function (x, y) { return x.m - y.m; }).slice(0, n || 5);
  }
  var KIND_LABEL = { neighbourhood: 'Neighbourhood', district: 'District', town: 'Town', military: 'Military site', landmark: 'Landmark', prison: 'Prison', government: 'Government site' };
  var TYPE_LABEL = { 'diplomatic cable': 'Cable', 'intelligence assessment': 'Intelligence', 'record of conversation': 'Conversation', 'government document': 'Document', letter: 'Letter', 'editorial note': 'Note', 'policy directive': 'Directive', reference: 'Reference', report: 'Report', event: 'Event', law: 'Law', news: 'News', book: 'Book', testimony: 'Testimony', map: 'Map' };
  function recWords(r) { return r._w || (r._w = fold(r.t + ' ' + (r.m || '') + ' ' + (r.s || '') + ' ' + (r.k || []).join(' '))); }
  function scoreRecords(opts) {
    var words = (opts.words || []).map(fold).filter(function (w) { return w.length > 2; });
    var ids = opts.places || [];
    return (RECORDS || []).map(function (r) {
      var sc = 0, hay = null;
      (r.p || []).forEach(function (p) { if (ids.indexOf(p) >= 0) sc += 6; });
      if (words.length) { hay = recWords(r); words.forEach(function (w) { if (hay.indexOf(w) >= 0) sc += w.indexOf(' ') > 0 ? 4 : 2; }); }
      if (opts.year_from && (r.d || '').slice(0, 4) < String(opts.year_from)) return null;
      if (opts.year_to && (r.d || '').slice(0, 4) > String(opts.year_to)) return null;
      if (opts.type && r.y !== opts.type) return null;
      if (sc && (r.p || []).indexOf('tripoli') >= 0) sc += 0.5;
      return sc ? { r: r, sc: sc } : null;
    }).filter(Boolean).sort(function (a, b) { return b.sc - a.sc || (a.r.d < b.r.d ? -1 : 1); }).map(function (x) { return x.r; });
  }
  function recordsFor(opts, n) { return scoreRecords(opts).slice(0, n || 8); }
  function recLine(r) { return '[' + r.i + '] ' + (r.d || 'undated') + ' — ' + r.t + ' (' + (r.s || '') + '): ' + String(r.m || '').slice(0, 420); }
  function areaText(a, full) {
    return [a.name + (a.ar ? ' (' + a.ar + ')' : '') + ' — ' + (KIND_LABEL[a.kind] || a.kind) + '.', a.summary, full && a.history ? 'History: ' + a.history : '', a.era ? 'Gaddafi era: ' + a.era : '', a.today ? 'Today: ' + a.today : '',
      a.uncertain ? 'Uncertain: ' + a.uncertain : '', (a.sources || []).length ? 'Sources: ' + a.sources.map(function (x) { return x.t; }).join('; ') : ''].filter(Boolean).join('\n');
  }
  // Everything the map knows that bears on a place, for the AI.
  function contextFor(o) {
    var parts = [], ll = o.lat != null ? L.latLng(o.lat, o.lon) : null, used = {};
    (o.areas || []).forEach(function (a) { if (a && !used[a.id]) { used[a.id] = 1; parts.push('AREA PROFILE\n' + areaText(a, true)); } });
    if (ll) {
      var at = areaAt(ll); if (at && !used[at.a.id]) { used[at.a.id] = 1; parts.push('THE AREA THIS POINT IS IN (' + km(at.m) + ' from its centre)\n' + areaText(at.a, true)); }
      areasNear(ll, ['military', 'landmark', 'prison', 'government'], 2500, 4).forEach(function (x) { if (!used[x.a.id]) { used[x.a.id] = 1; parts.push('NEARBY (' + km(x.m) + ')\n' + areaText(x.a, false)); } });
      var sites = SITES.map(function (s) { return { s: s, m: map.distance(ll, [s.lat, s.lon]) }; }).filter(function (x) { return x.m < 4000; }).sort(function (a, b) { return a.m - b.m; }).slice(0, 4);
      if (sites.length) parts.push('MAPPED HISTORICAL PLACES NEARBY\n' + sites.map(function (x) { return x.s.name + ' (' + km(x.m) + ', ' + LAYERS[x.s.layer].label + ', ' + x.s.period + '): ' + x.s.relevance; }).join('\n'));
    }
    var recs = recordsFor({ places: Object.keys(used).concat(o.places || []), words: o.words || [] }, 10);
    if (recs.length) parts.push('ARCHIVE DOCUMENTS\n' + recs.map(recLine).join('\n'));
    return parts.join('\n\n').slice(0, 15000);
  }

  /* ---------- the question box: answers, follow-ups, sources ---------- */
  function aiBox(place, qs, ctx) {
    if (!AI_ON) return null;
    var list = (qs || []).slice(), idx = list.length ? Math.floor(Math.random() * list.length) : 0, history = [];
    var q = h('textarea', { 'aria-label': 'Your question', placeholder: 'Or type your own question' });
    var pw = h('input', { type: 'password', autocomplete: 'off', autocapitalize: 'none', 'aria-label': 'AI password' });
    var pwWrap = h('div', { class: 'field' }, [h('label', { text: 'AI password' }), pw, h('small', { text: 'Only needed once on this device.' })]);
    pwWrap.hidden = !!store.get('code', '');
    var log = h('div', { class: 'ai-log', 'aria-live': 'polite' });
    var btn = h('button', { class: 'btn primary', text: 'Ask' });
    var sugg = h('div', { class: 'sugg' });
    function renderSugg(items, follow) {
      sugg.innerHTML = '';
      if (follow) sugg.appendChild(h('div', { class: 'sugg-h', text: 'Ask next' }));
      items.forEach(function (t) { sugg.appendChild(h('button', { class: 'qchip', text: t, onclick: function () { q.value = t; ask(); } })); });
      if (!follow && list.length > 3) sugg.appendChild(h('button', { class: 'qmore', text: 'More questions ↻', onclick: function () { idx = (idx + 3) % list.length; renderStart(); } }));
    }
    function renderStart() { var a = []; for (var i = 0; i < Math.min(3, list.length); i++) a.push(list[(idx + i) % list.length]); renderSugg(a, false); }
    renderStart();
    function ask() {
      var question = q.value.trim() || list[idx % Math.max(1, list.length)] || 'Tell me about this place.';
      var code = store.get('code', '') || (pw.value || '').trim();
      if (!code) { pwWrap.hidden = false; pw.focus(); return; }
      store.set('code', code); pwWrap.hidden = true;
      btn.disabled = true; btn.textContent = 'Researching…';
      $('sheet').classList.add('tall'); document.body.classList.add('sheet-tall');
      var turn = h('div', { class: 'ai-turn' }, [h('p', { class: 'ai-asked', text: question })]);
      var out = h('div', { class: 'ai-out' }, [h('p', { class: 'ai-wait', text: 'Reading the archive and checking sources…' })]);
      turn.appendChild(out); log.appendChild(turn); q.value = ''; sugg.innerHTML = '';
      turn.scrollIntoView({ block: 'start', behavior: 'smooth' });
      loadRecords().then(function () { return relay(code, { place: place, question: question.slice(0, 600), history: history.slice(-5), context: ctx ? ctx() : '' }); })
        .then(function (j) {
          out.innerHTML = '';
          out.classList.add('md'); out.appendChild(md(j.text || 'No answer came back. Try again.'));
          if (j.sources && j.sources.length) out.appendChild(h('details', { class: 'ai-src' }, [h('summary', { text: 'Web sources (' + j.sources.length + ')' }), h('ol', {}, j.sources.map(function (x) { return h('li', {}, [h('a', { href: x.url, target: '_blank', rel: 'noopener', text: x.title })]); }))]));
          history.push({ q: question, a: j.text || '' });
          renderSugg((j.followups || []).length ? j.followups : (function () { idx = (idx + 3) % Math.max(1, list.length); var a = []; for (var i = 0; i < Math.min(3, list.length); i++) a.push(list[(idx + i) % list.length]); return a; })(), true);
          q.placeholder = 'Ask a follow-up question';
        })
        .catch(function (e) {
          out.innerHTML = ''; out.classList.add('err');
          if (e.code === 401 && !GATED) { store.set('code', ''); pw.value = ''; pwWrap.hidden = false; }
          out.appendChild(h('p', { text: e.code === 401 ? 'That password was not accepted. Please type it again.'
            : e.code === 402 ? 'AI answers are paused because the AI credit has run out.'
            : e.code === 429 ? 'Too many questions just now. Wait a minute and try again.'
            : 'Could not reach the AI right now. Check your connection and try again.' }));
          renderStart();
        })
        .then(function () { btn.disabled = false; btn.textContent = 'Ask'; turn.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
    }
    btn.addEventListener('click', ask);
    q.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } });
    return h('div', { class: 'ai' }, [h('h3', { class: 'ai-h', text: 'Ask about this' }), log, sugg, q, pwWrap, btn]);
  }

  /* ---------- sheets for areas and documents ---------- */
  function sourcesList(srcs) {
    return h('div', { class: 'sec' }, [h('h3', { text: 'Sources' }), pubNote(srcs), h('ol', { class: 'srcs' }, srcs.map(function (x) { return h('li', {}, [typeof gradeTag === 'function' ? gradeTag(x, null) : null, x.u ? h('a', { href: x.u, target: '_blank', rel: 'noopener', text: x.t }) : x.t]); }))]);
  }
  function docList(recs, more) {
    var box = h('div', { class: 'links docs' });
    recs.forEach(function (r) {
      box.appendChild(h('button', { onclick: function () { openRecord(r); } }, [h('span', { class: 'dtag', text: TYPE_LABEL[r.y] || r.y }), h('span', {}, [r.t, h('small', { text: (r.d || 'undated') + ' · ' + (r.s || '') })])]));
    });
    if (more) box.appendChild(h('button', { class: 'more', onclick: function () { openTerm(more); } }, [h('span', { text: 'Look up “' + more + '” in the Encyclopedia' })]));
    return box;
  }
  function docsSection(sec, opts, label, more) {
    var holder = h('div', { class: 'sec' }, [h('h3', { text: label || 'In the archive' }), h('p', { class: 'd-text muted', text: 'Loading documents…' })]);
    (function fill() { loadRecords().then(function () {
      holder.innerHTML = '';
      if (recordsFailed) { holder.appendChild(h('h3', { text: label || 'In the archive' })); holder.appendChild(h('p', { class: 'd-text muted load-failed', role: 'status' }, ['The archive could not be loaded' + (navigator.onLine === false ? ' (you are offline). ' : '. '),
        h('button', { class: 'pp-more', type: 'button', text: 'Try again', onclick: function () { RECORDS = null; recordsWaiting = null; holder.innerHTML = ''; holder.appendChild(h('h3', { text: label || 'In the archive' })); holder.appendChild(h('p', { class: 'd-text muted', text: 'Loading documents…' })); fill(); } })])); return; }
      var recs = recordsFor(opts, 8);
      holder.appendChild(h('h3', { text: (label || 'In the archive') + (recs.length ? ' (' + recs.length + (recs.length === 8 ? '+' : '') + ')' : '') }));
      holder.appendChild(recs.length ? docList(recs, more) : h('p', { class: 'd-text muted', text: 'No documents in the archive mention this yet.' }));
    }); })();
    sec.appendChild(holder);
  }
  function areaQuestions(a) {
    var n = a.name;
    if (a.questions && a.questions.length) return a.questions;
    if (a.kind === 'military') return ['What was ' + n + ' used for under Gaddafi?', 'Which units were based at ' + n + '?', 'What happened at ' + n + ' in 2011?', 'Who controls ' + n + ' today?', 'Were people detained at ' + n + '?', 'How did ' + n + ' get its name?'];
    return ['What was ' + n + ' like in the 1970s and 1980s?', 'What happened in ' + n + ' during the 1986 US air raid?', 'Were there security offices or prisons in ' + n + '?', 'What is ' + n + ' known for today?', 'Who lived in ' + n + ' under Gaddafi?', 'How did ' + n + ' change after 2011?'];
  }
  function openArea(a) {
    track('open', 'area:' + a.id, a.name);
    var geo = !!GEO_KINDS[a.kind], P = PANELS[a.id] || {}, label = KIND_LABEL[a.kind] || 'Area';
    var body = newSheet(geo ? 'Geography' : 'Site');
    markSelected(null);
    var srcs = a.sources || [], ll = L.latLng(a.lat, a.lon);
    ppHead(body, { icon: areaGlyph(a), title: a.name, ar: a.ar, type: label });
    var inside = geo ? sitesInside(a).sort(function (x, y) { return (x.y0 || 0) - (y.y0 || 0); }) : [];
    if (geo) {
      var aka = (a.aliases || []).filter(function (x) { return x !== a.name && !/[؀-ۿ]/.test(x); });
      ppStatus(body, [ppField('Type', label), ppField('Also known as', aka.slice(0, 3).join(', ') + (aka.length > 3 ? ' +' + (aka.length - 3) : ''), { empty: 'None recorded' }),
        ppField('Extent', a.r ? '≈ ' + a.r + ' km radius' : ''), ppField('Mapped inside', inside.length + ' site' + (inside.length === 1 ? '' : 's'))]);
    } else {
      ppStatus(body, [ppField('Type', label), ppField('In use', a.documented, { empty: 'Not dated in the sources' }), ppField('Location', a.r ? '± ' + a.r + ' km' : ''),
        ppField('Present condition', P.condition || (a.today && a.today.length <= 90 ? a.today : ''), { empty: a.today ? 'See “After 2011”' : 'Not recorded' })]);
    }
    ppActs(body, [zoomBtn(a.lat, a.lon, a.kind === 'town' ? 14 : 15), thenNowButton(a.lat, a.lon), streetBtn(a.lat, a.lon, a.name)]);

    // assessment: bottom line, then periods (before 1969 · 1969–2011 · after 2011) and what is still unknown
    var per = [['Before 1969', a.history], ['1969–2011', a.era], ['After 2011', a.today], ['Gaps', a.uncertain, 1]].filter(function (x) { return x[1]; });
    var asmt = ppSec(body, 'Assessment', [a.summary ? h('p', { class: 'pp-bl', text: a.summary }) : null,
      per.length ? h('ol', { class: 'pp-chron per' }, per.map(function (x) { return h('li', {}, [h('span', { class: 'y' + (x[2] ? ' g' : ''), text: x[0] }), h('span', { text: x[1] })]); })) : null]);
    if (a.kind === 'military') asmt.appendChild(h('p', { class: 'pp-note', text: 'Dates come only from the sources cited. A base can be older than the document that mentions it, and many Gaddafi-era sites were later taken over by other forces, so a site’s use after 2011 is not assumed here.' }));

    // reporting: accounts recorded on the places inside this area, then family notes
    var held = inside.filter(function (s) { return ((PANELS[s.id] || {}).reporting || []).length; });
    if (held.length || canRead) {
      var rep = ppSec(body, 'Reporting', [held.length ? h('div', { class: 'links' }, held.map(function (s) { var n = PANELS[s.id].reporting.length; return linkBtn(glyph(s.layer), s.name, n + ' account' + (n > 1 ? 's' : '') + ' recorded there', function () { focusSite(s); }); }))
        : h('p', { class: 'pp-empty', text: 'No witness accounts recorded for this area yet.' })], 'pp-reporting');
      ppSlot(rep, 'pp-slot-rep');
    }

    // connected: sites and events inside it (geographies), or the nearest mapped places
    var conn = ppSec(body, 'Connected', [], 'pp-connected'), box = h('div', { class: 'links' });
    var near = inside.length ? inside.map(function (s) { return { s: s, sub: (siteKind(s) === 'event' ? 'Event' : 'Site') + ' inside' + (yrs(s) ? ' · ' + yrs(s) : '') }; })
      : SITES.map(function (s) { return { s: s, m: map.distance(ll, [s.lat, s.lon]) }; }).filter(function (x) { return x.m < 3000; }).sort(function (x, y) { return x.m - y.m; }).slice(0, 5).map(function (x) { return { s: x.s, sub: km(x.m) + ' away' }; });
    near.slice(0, 12).forEach(function (x) { box.appendChild(linkBtn(glyph(x.s.layer), x.s.name, x.sub, function () { focusSite(x.s); })); });
    if (near.length > 12) { var moreIn = h('button', { class: 'pp-more', type: 'button', text: '+ ' + (near.length - 12) + ' more on the map', onclick: function () { near.slice(12).forEach(function (x) { box.insertBefore(linkBtn(glyph(x.s.layer), x.s.name, x.sub, function () { focusSite(x.s); }), moreIn); }); moreIn.remove(); } }); box.appendChild(moreIn); }
    if (box.children.length) { if (!inside.length) conn.appendChild(h('h4', { class: 'pp-sub', text: 'Nearby' })); conn.appendChild(box); }
    ppSlot(conn, 'pp-slot-conn');

    ppSources(body, srcs, null);
    furtherResearch(body,
      aiBox({ kind: label, name: a.name, arabic: a.ar, lat: a.lat, lon: a.lon }, areaQuestions(a), function () { return contextFor({ areas: [a], lat: a.lat, lon: a.lon, places: [a.id], words: areaNames(a) }); }),
      { places: [a.id], words: areaNames(a).filter(function (x) { return x && x.length > 3; }) }, a.name, null);
    body.appendChild(h('p', { class: 'pp-ref', dir: 'ltr', text: a.lat.toFixed(4) + ', ' + a.lon.toFixed(4) }));
    openPanel('sheet');
  }
  // archive titles often come in capitals; title case keeps names like Qaddafi readable
  function titleCase(t) { t = String(t || ''); return /[a-z]/.test(t) ? t : t.toLowerCase().replace(/(^|[\s(\-"“'/])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); }); }
  function capFirst(t) { t = String(t || ''); return t.charAt(0).toUpperCase() + t.slice(1); }
  function niceDate(d) { var m = String(d || '').match(/^(\d{4})(?:-(\d\d))?(?:-(\d\d))?/); if (!m) return d || ''; return (m[3] ? +m[3] + ' ' : '') + (m[2] ? MONTHS[+m[2] - 1] + ' ' : '') + m[1]; }
  /* Which records have a text file on this site (data/docs-index.json, checked by scripts/test-docs.mjs). A record marked f in
     records.js is offered as full text only if its id is listed there; otherwise its summary and source links stand. */
  var DOC_IDS = null, docIdsWaiting = null;
  function loadDocIds() {
    if (DOC_IDS) return Promise.resolve(DOC_IDS);
    if (docIdsWaiting) return docIdsWaiting;
    docIdsWaiting = fetch('data/docs-index.json').then(function (x) { if (!x.ok) throw new Error(); return x.json(); })
      .then(function (j) { DOC_IDS = {}; (j.ids || []).forEach(function (id) { DOC_IDS[id] = 1; }); return DOC_IDS; })
      .catch(function () { docIdsWaiting = null; return null; });
    return docIdsWaiting;
  }
  function hasDoc(r) { return loadDocIds().then(function (ids) { return ids ? !!(r.f && ids[r.i]) : (r.f ? null : false); }); }   // null: the list could not be loaded
  function openRecord(r) {
    track('open', 'record:' + (r.id || r.title || ''), r.title || r.name);
    var body = newSheet('Record');
    markSelected(null);
    var type = capFirst(r.y || 'document');
    ppHead(body, { title: titleCase(r.t), type: 'Archive record · ' + type });
    var textField;
    ppStatus(body, [ppField('Type', type), ppField('Date', niceDate(r.d), { empty: 'Undated' }), ppField('Origin', r.s), ppField('Collection', r.c),
      ppField('Rights', r.rt || r.r), textField = ppField('Text', 'Summary and link to the source'), ppField('Reference', r.i, { wide: true })]);
    var full = h('div', { class: 'pp-fulltext' });
    var readBtn = h('button', { class: 'btn', text: 'Read full text' }); readBtn.hidden = true;   // shown only once the text is known to be on this site
    {
      readBtn.onclick = function () {
        readBtn.disabled = true; readBtn.textContent = 'Loading…';
        fetch('data/docs/' + encodeURIComponent(r.i) + '.txt').then(function (x) { if (!x.ok) throw new Error(); return x.text(); })
          .then(function (t) { readBtn.remove(); full.appendChild(h('div', { class: 'fulltext', text: t })); full.scrollIntoView({ behavior: 'smooth', block: 'start' }); })
          .catch(function () { readBtn.disabled = false; readBtn.textContent = 'Could not load. Try again, or open the original'; });
      };
    }
    ppActs(body, [r.u ? h('a', { class: 'btn', href: r.u, target: '_blank', rel: 'noopener', text: 'Open original' }) : null,
      /^https?:/.test(r.a || '') ? h('a', { class: 'btn', href: r.a, target: '_blank', rel: 'noopener', text: 'Open mirror' }) : null, readBtn]);

    var asmt = ppSec(body, 'Assessment', [r.m ? h('p', { class: 'pp-bl', text: r.m }) : h('p', { class: 'pp-empty', text: 'No summary written for this record yet.' }), r.rn ? h('p', { class: 'pp-note', text: r.rn }) : null]);
    if (r.a && !/^https?:/.test(r.a)) asmt.appendChild(h('p', { class: 'pp-note', text: 'Held at: ' + r.a }));
    asmt.appendChild(full);
    if ((r.k || []).length) ppSec(body, 'Named in this record', [h('ul', { class: 'pp-kw' }, r.k.map(function (k) { return h('li', { text: k }); }))]);
    var pl = (r.p || []).map(function (id) { return BY_ID[id] ? { s: BY_ID[id] } : AREA_BY_ID[id] ? { a: AREA_BY_ID[id] } : null; }).filter(Boolean);
    if (pl.length) {
      var box = h('div', { class: 'links' });
      pl.forEach(function (x) { box.appendChild(x.s ? linkBtn(glyph(x.s.layer), x.s.name, siteKind(x.s) === 'event' ? 'Event' : 'Site', function () { focusSite(x.s); })
        : linkBtn(areaGlyph(x.a), x.a.name, KIND_LABEL[x.a.kind] || 'Area', function () { goArea(x.a); })); });
      ppSec(body, 'Places it mentions', [box]);
    }
    body.appendChild(h('p', { class: 'pp-note', text: 'No reporting or source list: a record is itself the source.' }));
    furtherResearch(body, aiBox({ kind: 'archive document', id: r.i, title: r.t, date: r.d, source: r.c || r.s, type: r.y }, ['What does this document tell us, in plain words?', 'Why does this matter for people in Tripoli?', 'What happened next?', 'Who are the people named in it?', 'How reliable is this source?', 'What was going on in Libya at the time?'],
      function () { return 'THIS DOCUMENT\n' + recLine(r) + '\n\n' + (r._full || '') + '\n\nRELATED\n' + recordsFor({ places: r.p || [], words: [] }, 6).filter(function (x) { return x.i !== r.i; }).map(recLine).join('\n'); }), null, null, null);
    hasDoc(r).then(function (yes) {
      if (yes) { readBtn.hidden = false; var dd = textField.querySelector('dd'); if (dd) dd.textContent = 'Full text available'; }
      else if (yes === null) { readBtn.hidden = false; }   // could not check: offer the button; it says so if the text is not there
      else { readBtn.remove(); if (r.f && full.parentNode) full.parentNode.insertBefore(h('p', { class: 'pp-note', text: 'The full text is not kept on this site. Read it at the source with “Open original”.' }), full); }
      if (yes && !r._full) fetch('data/docs/' + encodeURIComponent(r.i) + '.txt').then(function (x) { return x.ok ? x.text() : ''; }).then(function (t) { r._full = String(t).slice(0, 9000); }).catch(function () {});
    });
    openPanel('sheet');
  }

  /* ---------- search terminal ---------- */
  var TERM_KINDS = [['all', 'All'], ['place', 'Places'], ['area', 'Areas'], ['people', 'People'], ['doc', 'Documents'], ['event', 'Events'], ['source', 'Sources'], ['overview', 'What the archive covers']];
  var TERM_SRCS = [['all', 'All sources'], ['us', 'US diplomatic papers'], ['radio', 'Libyan radio & press (translated)'], ['cia', 'CIA files'], ['decl', 'Presidential & declassified files'], ['rights', 'Human rights & UN'], ['law', 'Libyan laws'], ['ref', 'Reference & encyclopedias']];
  var termSrc = 'all';
  function srcGroup(r) {
    var s = r.s || '';
    if (/^FRUS/.test(s)) return 'us';
    if (/^(FBIS|JPRS)/.test(s)) return 'radio';
    if (/^CIA/.test(s)) return 'cia';
    if (/Reagan|Bush|Thatcher|Wilson Center|National Security Archive|Nixon|Carter/i.test(s)) return 'decl';
    if (r.y === 'law' || /security-legislation|legislation/i.test(s + ' ' + (r.c || ''))) return 'law';
    if (/Wikipedia|Library of Congress|country study/i.test(s)) return 'ref';
    return 'rights';
  }
  var termKind = 'all';
  /* Sources tab: every cited source and what on the map relies on it (data/sources.js, built from the claim model; loaded on first use) */
  var SOURCES = null, sourcesWaiting = null, termSource = null;
  function loadSources() {
    if (SOURCES) return Promise.resolve(SOURCES);
    if (sourcesWaiting) return sourcesWaiting;
    sourcesWaiting = new Promise(function (ok) {
      var sc = document.createElement('script'); sc.src = 'data/sources.js';
      sc.onload = function () { SOURCES = window.ATLAS_SOURCES || []; ok(SOURCES); };
      sc.onerror = function () { sourcesWaiting = null; ok([]); };
      document.head.appendChild(sc);
    });
    return sourcesWaiting;
  }
  var SRC_KIND = { s: 'Place', a: 'Area', c: 'Connection', u: 'No known site' };
  /* What each entry takes from the open source, read from the claim database through the Worker ({ claims: { source } }):
     the grade given to the source for that entry and the words quoted from it. If the database is not loaded, the Worker
     cannot be reached, or the page is offline, the list simply stays as the file gave it. */
  var sourceClaims = {};   // source id -> { uid: [claims] } once answered, or false when there is no answer to use
  function loadSourceClaims(x) {
    if (!x.i || !CFG.aiEndpoint || sourceClaims[x.i] !== undefined) return;
    sourceClaims[x.i] = null;
    relay(store.get('code', ''), { claims: { source: x.i } }).then(function (j) {
      if (!j || !j.ready || !Array.isArray(j.claims)) { sourceClaims[x.i] = false; return; }
      var by = {}; j.claims.forEach(function (c) { (by[c.subject] = by[c.subject] || []).push(c); }); sourceClaims[x.i] = by;
      if (termKind === 'source' && termSource === x) runTerm();
    }).catch(function () { sourceClaims[x.i] = false; });
  }
  function claimLine(list) {
    if (!list || !list.length) return '';
    var c = list.filter(function (k) { return k.passage; })[0] || list.filter(function (k) { return k.statement; })[0] || list[0], out = [];
    if (c.reliability && c.credibility != null) out.push('Graded ' + c.reliability + c.credibility);
    if (c.passage) out.push('“' + String(c.passage).replace(/\s+/g, ' ').slice(0, 220) + (c.passage.length > 220 ? '…' : '') + '”');
    else if (c.statement) out.push(String(c.statement).slice(0, 220));
    return out.join(' · ');
  }
  function sourceResults(q) {
    var words = fold(q).split(' ').filter(function (w) { return w.length > 1; }), out = [];
    if (termSource) {
      termSource.p.forEach(function (e) {
        // a place or area opens; a connection opens its first place, where the connection is listed; an item whose sources
        // name no site, or one shown only in the Intelligence view, has nowhere on the map to open, so its row is not a button
        var site = e[0] !== 'a' && BY_ID[e[1]], area = !site && AREA_BY_ID[e[1]], conn = e[0] === 'c';
        var openIt = site ? function () { closeTerm(); focusSite(site); } : area ? function () { closeTerm(); openArea(area); map.flyTo([area.lat, area.lon], area.kind === 'town' ? 13 : 15, { duration: 0.8 }); } : null;
        out.push({ k: e[0] === 'a' ? 'area' : e[0] === 's' ? 'place' : 'doc', tag: SRC_KIND[e[0]], d: '', t: e[2],
          sub: conn ? (openIt ? 'Opens the first place; the connection is listed there.' : 'A connection between entries that are not on the map.') : site ? site.relevance || '' : area ? area.summary || '' : e[0] === 'u' ? 'Not on the map: its sources name no site.' : 'Not on the map: shown in the Intelligence view.',
          go: openIt, uid: e[3] });
      });
      var got = termSource.i && sourceClaims[termSource.i];
      if (got) out.forEach(function (r) { var line = claimLine(got[r.uid]); if (line) r.sub = line + (r.go ? '' : ' · ' + r.sub); });
      return out;
    }
    (SOURCES || []).forEach(function (x) {
      var names = x.p.map(function (e) { return e[2]; });
      if (words.length) { var t = fold(x.t + ' ' + x.o + ' ' + names.join(' ')); if (!words.every(function (w) { return t.indexOf(w) >= 0; })) return; }
      var tt = fold(x.t + ' ' + x.o), sc = 0; words.forEach(function (w) { if (tt.indexOf(w) >= 0) sc += 3; });
      out.push({ k: 'doc', tag: 'Source', sc: sc, n: x.p.length, d: x.o, t: x.t, sub: 'Supports ' + x.p.length + (x.p.length === 1 ? ' entry: ' : ' entries: ') + names.slice(0, 4).join(' · ') + (names.length > 4 ? ' …' : '') + (x.q ? ' · ' + x.q + ' quoted' : ''),
        go: function () { termSource = x; runTerm(); } });
    });
    out.sort(function (a, b) { return b.sc - a.sc || b.n - a.n || a.t.localeCompare(b.t); });
    return out;
  }
  function setTermKind(k) { termKind = k; document.querySelectorAll('#term-kinds button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.k === termKind ? 'true' : 'false'); }); $('term-src').hidden = termKind !== 'doc'; }
  function openTerm(q) {
    $('term').hidden = false;
    if (q != null) $('term-q').value = q;
    loadRecords().then(runTerm);
    setTimeout(function () { $('term-q').focus(); $('term-q').select(); }, 30);
  }
  function closeTerm() { $('term').hidden = true; }
  var PLACE_TAG = { detention: 'Prison', security: 'Security', military: 'Base', airstrike: 'Airstrike', battle: 'Fighting', massacre: 'Killing', power: 'Power', landmark: 'Landmark', event: 'Event' };
  var termLoose = false; // the last search found nothing exact and fell back to matching consonants
  var OCC_ICON = { speech: 1, protest: 1, diplomacy: 1, assembly: 1, decree: 1, battle: 1, massacre: 1, airstrike: 1 };
  function termResults(q, loose) {
    termLoose = !!loose;
    var years = (q.match(/\b(1[89]\d\d|20[0-2]\d)\b(?:\s*[-–]\s*\b(1[89]\d\d|20[0-2]\d)\b)?/) || []);
    var yf = years[1] ? +years[1] : null, yt = years[2] ? +years[2] : yf;
    var words = fold(q.replace(years[0] || '', '')).split(' ').filter(function (w) { return w.length > 1; });
    // the same name in the other language (public/data/names.js), and, only when nothing matches, names with the same consonants (Slim finds Salim)
    var altF = (!loose && window.ATLAS_NAMEALT ? window.ATLAS_NAMEALT(q.replace(years[0] || '', ''), window.ATLAS_NAMES) : []).map(fold);
    var skW = loose && window.ATLAS_SKELETON ? words.map(function (w) { return window.ATLAS_SKELETON(w)[0]; }) : null;
    // a word typed without its vowels (Slim) also matches a whole name word with the same consonants (Salim); only names are checked this way
    var skQ = words.map(function (w) { var s = window.ATLAS_SKELETON ? window.ATLAS_SKELETON(w)[0] : null; return s && s.length >= 3 ? s : null; });
    var match = function (text, nm) {
      var t = fold(text);
      if (skW) { var sk0 = window.ATLAS_SKELETON(nm || text); return skW.every(function (s) { return s && sk0.indexOf(s) >= 0; }); }
      var sk = null;
      return words.every(function (w, i) { return t.indexOf(w) >= 0 || (skQ[i] && nm && (sk = sk || window.ATLAS_SKELETON(nm)).indexOf(skQ[i]) >= 0); }) || altF.some(function (a) { return a && t.indexOf(a) >= 0; });
    };
    var rel = function (title, rest) { var t = fold(title), r = fold(rest), sc = 0, skT = null; words.forEach(function (w, i) { if (t.indexOf(w) >= 0) sc += 3; else if (skQ[i] && (skT = skT || window.ATLAS_SKELETON(title)).indexOf(skQ[i]) >= 0) sc += 3; else if (r.indexOf(w) >= 0) sc += 1; }); if (words.length && t.indexOf(words.join(' ')) >= 0) sc += 4; if (words.length && (t === words.join(' ') || t.indexOf(words.join(' ') + ' ') === 0 && t.split(' ').length <= words.length + 1)) sc += 6; return sc; };
    var out = [];
    if (termKind === 'all' || termKind === 'people') (window.ATLAS_PEOPLE || []).forEach(function (pp) {
      if (words.length && !match(pp.name + ' ' + (pp.ar || '') + ' ' + pp.role, pp.name)) return;
      if (yf) return;
      out.push({ k: 'person', tag: 'Person', sort: termKind === 'people' ? 0 : 0.5, sc: rel(pp.name + ' ' + (pp.ar || ''), pp.role) + (words.length && words.every(function (w) { return fold(pp.name).split(' ').indexOf(w) >= 0; }) ? 6 : 0), d: '', t: pp.name, sub: pp.role, go: function () { closeTerm(); openPerson(pp); } });
    });
    if (termKind === 'all' || termKind === 'place' || termKind === 'event') SITES.forEach(function (s) {
      /* Events also lists mapped entries that record a dated occurrence: a speech, rally, visit, session, ruling or attack (the
         entry's own pictogram class) dated to a single year. Their record type, layer, icon and id are not changed, and they
         stay under Places as before (owner decision, 23 Dec 2026). */
      var isEv = siteKind(s) === 'event', occ = !isEv && OCC_ICON[s.icon] && s.y0 != null && s.y0 === s.y1; if (termKind === 'event' && !isEv && !occ) return;
      var r = span(s); if (yf && (r[1] < yf || r[0] > yt)) return;
      if (words.length && !match(s.name + ' ' + (s.ar || '') + ' ' + s.relevance + ' ' + s.text + ' ' + LAYERS[s.layer].label, s.name)) return;
      out.push({ k: 'place', tag: isEv ? 'Event' : PLACE_TAG[s.layer] || 'Place', tag2: isEv ? 'On the map · ' + LAYERS[s.layer].label : termKind === 'event' ? 'On the map · ' + ((window.ATLAS_ICON_CLASSES || {})[s.icon] || 'dated occurrence') + ' · listed under Places as ' + (PLACE_TAG[s.layer] || 'Place') : '', yk: (s.y0 == null ? 9999 : (s.y0 >= 1969 && s.y0 <= 2011 ? 0 : 5000) + s.y0), sort: termKind === 'event' ? 1.6 : 0, sc: rel(s.name + ' ' + (s.ar || ''), s.relevance + ' ' + s.text), d: s.period, t: s.name, sub: LAYERS[s.layer].label + ' · ' + s.relevance, go: function () { closeTerm(); focusSite(s); }, s: s });
    });
    if ((termKind === 'all' || termKind === 'area') && !yf) AREAS.forEach(function (a) {
      if (words.length && !match(areaNames(a).join(' ') + ' ' + (a.summary || '') + ' ' + (a.era || ''), areaNames(a).join(' '))) return;
      out.push({ k: 'area', sort: 1, sc: rel(areaNames(a).join(' '), (a.summary || '') + ' ' + (a.era || '')), d: KIND_LABEL[a.kind], t: a.name + (a.ar ? ' · ' + a.ar : ''), sub: a.summary || '', go: function () { closeTerm(); openArea(a); map.flyTo([a.lat, a.lon], a.kind === 'town' ? 13 : 15, { duration: 0.8 }); } });
    });
    if (termKind !== 'place' && termKind !== 'area') (RECORDS || []).forEach(function (r) {
      if (termKind === 'event' && r.y !== 'event') return;
      if (termKind === 'doc' && r.y === 'event') return;
      if (termKind === 'doc' && termSrc !== 'all' && srcGroup(r) !== termSrc) return;
      var y = +(r.d || '0').slice(0, 4); if (yf && (y < yf || y > yt)) return;
      if (words.length && !match(r.t + ' ' + (r.m || '') + ' ' + (r.s || '') + ' ' + (r.k || []).join(' '), r.t)) return;
      out.push({ k: r.y === 'event' ? 'event' : 'doc', rel: termKind === 'people', sort: r.y === 'event' ? 1.5 : 2, sc: rel(r.t, (r.m || '') + ' ' + (r.s || '')), d: r.d, t: r.t, sub: (TYPE_LABEL[r.y] || r.y) + ' · ' + (r.s || '') + ' · ' + String(r.m || '').slice(0, 160), go: function () { closeTerm(); openRecord(r); } });
    });
    if (!words.length && !yf && termKind === 'all') out = out.filter(function (x) { return x.k !== 'doc'; });
    if (!words.length && !yf && termKind === 'people') out = out.filter(function (x) { return !x.rel; });
    var dk = function (x) { return x.yk != null ? x.yk : String(x.d || ''); }, cmp = function (a, b) { var x = dk(a), y = dk(b); return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y)); };
    out.sort(function (a, b) { return (words.length ? (b.sc - a.sc || a.sort - b.sort || cmp(a, b)) : (a.sort - b.sort || cmp(a, b))) });
    if (!out.length && words.length && !loose && window.ATLAS_SKELETON) return termResults(q, true);
    return out;
  }
  function runTerm() {
    var q = $('term-q').value.trim(), list = $('term-list');
    if (termKind === 'overview') { archiveOverview(list); return; }
    if (termKind === 'source') {
      if (!SOURCES) { list.innerHTML = ''; $('term-meta').textContent = 'Loading the sources…'; loadSources().then(function (S) { if (termKind !== 'source') return; if (S.length) runTerm(); else $('term-meta').textContent = 'The list of sources could not be loaded. Check the connection and try again.'; }); return; }
      var sr = sourceResults(q); list.innerHTML = '';
      if (termSource) {
        loadSourceClaims(termSource);
        $('term-meta').textContent = sr.length + (sr.length === 1 ? ' entry relies' : ' entries rely') + ' on this source.' + (sourceClaims[termSource.i] ? ' Grades and quoted words are from the claim database.' : '');
        var links = [h('button', { class: 'btn', text: '← All sources', onclick: function () { termSource = null; runTerm(); } })];
        if (termSource.u) links.push(h('a', { class: 'btn', href: termSource.u, target: '_blank', rel: 'noopener noreferrer', text: 'Open the source' }));
        if (termSource.w) links.push(h('a', { class: 'btn', href: termSource.w, target: '_blank', rel: 'noopener noreferrer', text: 'Saved copy' }));
        list.appendChild(h('div', { class: 'term-source' }, [h('b', { text: termSource.t }), h('div', { class: 'row-btns' }, links)]));
      } else $('term-meta').textContent = q ? sr.length + ' sources found for “' + q + '”' : SOURCES.length.toLocaleString() + ' cited sources, the most used first. Type a publisher, a title or a place.';
      sr.slice(0, 200).forEach(function (x) { list.appendChild(h(x.go ? 'button' : 'div', x.go ? { class: 'trow k-' + x.k, onclick: x.go } : { class: 'trow trow-static k-' + x.k }, [h('span', { class: 'tk', text: x.tag }), h('span', { class: 'td', text: x.d || '' }), h('span', { class: 'tt' }, [h('b', { text: x.t }), h('small', { text: x.sub })])])); });
      if (sr.length > 200) list.appendChild(h('p', { class: 'd-text muted', text: 'Showing the first 200 of ' + sr.length + '. Type a word to narrow it down.' }));
      return;
    }
    var res = termResults(q);
    list.innerHTML = '';
    $('term-meta').textContent = (RECORDS ? '' : 'Loading the archive… ') + (q ? res.length + ' found for “' + q + '”' + (termLoose && res.length ? ' (no exact match, so showing names with the same consonants)' : '') : 'Gaddafi years (1969–2011) first. Type a name, place or year to search ' + (RECORDS ? RECORDS.length.toLocaleString() + ' documents' : 'everything') + '.');
    var termRow = function (x) { return h('button', { class: 'trow k-' + x.k, onclick: x.go }, [h('span', { class: 'tk', text: x.tag || { place: 'Place', area: 'Area', doc: 'Document', event: 'Event' }[x.k] }), h('span', { class: 'td', text: x.d || '' }), h('span', { class: 'tt' }, [h('b', { text: x.t }), h('small', { text: (x.tag2 ? x.tag2 + ' · ' : '') + x.sub })])]); };
    var groups = [res];
    if (termKind === 'people' && q) {   // people first; the events and documents that mention the words follow as their own counted group
      var ppl = res.filter(function (x) { return !x.rel; }), related = res.filter(function (x) { return x.rel; });
      groups = [ppl, related];
      $('term-meta').textContent = (RECORDS ? '' : 'Loading the archive… ') + ppl.length + ' found for “' + q + '”' + (termLoose && res.length ? ' (no exact match, so showing names with the same consonants)' : '');
    }
    groups.forEach(function (g, gi) {
      if (gi === 1 && g.length) list.appendChild(h('h4', { class: 'term-group', text: 'Related events and documents (' + g.length.toLocaleString() + ')' }));
      var shown = 0, more = null;
      var page = function (focus) {   // 200 at a time, appended in place, so the last result can be reached
        var first = null; g.slice(shown, shown + 200).forEach(function (x) { var r = termRow(x); if (!first) first = r; list.insertBefore(r, more); }); shown = Math.min(g.length, shown + 200);
        if (more) { if (shown >= g.length) more.remove(); else more.textContent = 'Show 200 more (' + shown.toLocaleString() + ' of ' + g.length.toLocaleString() + ' shown)'; }
        if (focus && first) first.focus();
      };
      if (g.length > 200) { more = h('button', { class: 'btn term-more', type: 'button', onclick: function () { page(true); } }); list.appendChild(more); }
      page(false);
    });
    if (res.length > 200) list.appendChild(h('p', { class: 'd-text muted', text: 'Type a word, a name or a year, or pick a source above, to narrow it down.' }));
    if (!res.length && q && RECORDS) {   // say where else the words are found; the query and the filters are never changed silently
      var was = termKind, other = TERM_KINDS.filter(function (k) { return k[0] !== was && k[0] !== 'overview' && k[0] !== 'source'; }).map(function (k) { termKind = k[0]; var n = termResults(q).length; return n ? [k, n] : null; }).filter(Boolean); termKind = was; termResults(q);
      list.appendChild(h('div', { class: 'term-empty' }, [h('p', { class: 'd-text muted', text: 'Nothing under this tab matches “' + q + '”.' + (other.length ? ' The same words are found under:' : ' No other tab has a match either. Check the spelling, or try fewer words.') })].concat(
        other.map(function (o) { return h('button', { class: 'btn', type: 'button', text: o[0][1] + ' (' + o[1].toLocaleString() + ')', onclick: function () { termSource = null; setTermKind(o[0][0]); runTerm(); } }); }))));
    }
  }
  TERM_KINDS.forEach(function (k) {
    $('term-kinds').appendChild(h('button', { 'aria-pressed': k[0] === termKind ? 'true' : 'false', 'data-k': k[0], text: k[1], onclick: function () {
      termSource = null; setTermKind(k[0]); runTerm(); } }));
  });
  TERM_SRCS.forEach(function (k) {
    $('term-src').appendChild(h('button', { 'aria-pressed': k[0] === termSrc ? 'true' : 'false', 'data-k': k[0], text: k[1], onclick: function () {
      termSrc = k[0]; document.querySelectorAll('#term-src button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.k === termSrc ? 'true' : 'false'); }); runTerm(); } }));
  });
  var termTimer;
  $('term-q').addEventListener('input', function () { termSource = null; clearTimeout(termTimer); termTimer = setTimeout(runTerm, 120); });
  $('term-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') { var f = $('term-list').querySelector('button'); if (f) f.click(); } });
  $('term-close').onclick = closeTerm;
  $('term').addEventListener('click', function (e) { if (e.target.id === 'term') closeTerm(); });
  $('btn-search').onclick = function () { openTerm(); };
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) { e.preventDefault(); openTerm(); }
  });


  /* ---------- chat guide (agent loop) ---------- */
  var convo = [];
  var CATALOG = SITES.map(function (s) { return [s.id, s.name, LAYERS[s.layer].label, s.period, s.relevance].join(' | '); }).join('\n') +
    '\nKnown but with no map location: ' + UNPLACED.map(function (u) { return u.name + ' (' + u.when + ')'; }).join('; ') +
    '\nArea profiles available through get_area: ' + (window.ATLAS_AREAS || []).map(function (a) { return a.name; }).join(', ');
  var STARTERS = ['Where were political prisoners held?', 'What do US documents say about the 1986 raid?', 'Show me only the massacres', 'What was Bab al-Aziziya?', 'Take me to Ben Ashour on satellite'];
  var PERIOD_KEYS = { before_1969: 'pre', from_1969_to_2011: 'main', after_2011: 'post' };
  var DISPLAY_KEYS = { district_names: 'districts', uncertainty_rings: 'rings', place_names: 'labels', grid: 'grid', timeline: 'timeline' };
  /* tiny safe markdown: paragraphs, bold, italic, code, links, bullet/numbered lists, quotes, headings. Builds DOM nodes, never HTML strings. */
  function mdInline(parent, text) {
    var re = /(\*\*([^*]+?)\*\*|__([^_]+?)__|`([^`]+?)`|\[([^\]]+?)\]\((https?:\/\/[^\s)]+)\)|(?:^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])|(https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?]))/g, last = 0, m;
    while ((m = re.exec(text))) {
      var start = m.index + (m[0].charAt(0) !== m[1].charAt(0) && m[7] != null ? 1 : 0);
      if (start > last) parent.appendChild(document.createTextNode(text.slice(last, start)));
      if (m[2] != null || m[3] != null) parent.appendChild(h('strong', { text: m[2] != null ? m[2] : m[3] }));
      else if (m[4] != null) parent.appendChild(h('code', { text: m[4] }));
      else if (m[5] != null) parent.appendChild(h('a', { href: m[6], target: '_blank', rel: 'noopener', text: m[5] }));
      else if (m[7] != null) parent.appendChild(h('em', { text: m[7] }));
      else parent.appendChild(h('a', { href: m[8], target: '_blank', rel: 'noopener', text: m[8].replace(/^https?:\/\/(www\.)?/, '').slice(0, 48) }));
      last = re.lastIndex;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }
  function md(text) {
    var root = document.createDocumentFragment(), lines = String(text || '').replace(/\r/g, '').split('\n'), i = 0, para = [];
    function flush() { if (!para.length) return; var p = h('p', {}); para.forEach(function (ln, k) { if (k) p.appendChild(document.createElement('br')); mdInline(p, ln); }); root.appendChild(p); para = []; }
    while (i < lines.length) {
      var ln = lines[i], t = ln.trim(), mm;
      if (!t) { flush(); i++; continue; }
      if ((mm = /^(#{1,4})\s+(.*)$/.exec(t))) { flush(); var hd = h('h4', { class: 'md-h' }); mdInline(hd, mm[2].replace(/\*\*/g, '')); root.appendChild(hd); i++; continue; }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { flush(); i++; continue; }
      if (/^[-*•]\s+/.test(t) || /^\d+[.)]\s+/.test(t)) {
        flush(); var ord = /^\d+[.)]\s+/.test(t), list = h(ord ? 'ol' : 'ul', {});
        while (i < lines.length && (ord ? /^\d+[.)]\s+/.test(lines[i].trim()) : /^[-*•]\s+/.test(lines[i].trim()))) {
          var li = h('li', {}); mdInline(li, lines[i].trim().replace(ord ? /^\d+[.)]\s+/ : /^[-*•]\s+/, '')); list.appendChild(li); i++;
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) { li.appendChild(document.createTextNode(' ')); mdInline(li, lines[i].trim()); i++; }
        }
        root.appendChild(list); continue;
      }
      if (/^>\s?/.test(t)) { flush(); var q = h('blockquote', {}), qs = []; while (i < lines.length && /^>\s?/.test(lines[i].trim())) { qs.push(lines[i].trim().replace(/^>\s?/, '')); i++; } mdInline(q, qs.join(' ')); root.appendChild(q); continue; }
      para.push(t); i++;
    }
    flush();
    return root;
  }
  function scrollChat() { var l = $('chat-log'); l.scrollTop = l.scrollHeight; }
  function bubble(role, text) {
    var rich = role !== 'user' && text !== 'Thinking…';
    var m = h('div', { class: 'msg ' + (role === 'user' ? 'me' : 'bot') + (rich ? ' md' : '') }, rich ? [md(text)] : [h('p', { text: text })]);
    $('chat-log').appendChild(m); scrollChat();
    return m;
  }
  /* drag-to-resize the chat window: top handle = height (all screens), side edges = width (desktop) */
  (function () {
    var chat = $('chat'), root = document.documentElement, KEY = 'atlas-chat-size';
    function save(k, v) { try { var o = JSON.parse(localStorage.getItem(KEY) || '{}'); o[k] = v; localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
    try { var o = JSON.parse(localStorage.getItem(KEY) || '{}'); if (o.uh) root.style.setProperty('--chat-uh', o.uh + 'px'); if (o.uw) root.style.setProperty('--chat-uw', o.uw + 'px'); if (o.top != null) root.style.setProperty('--chat-top', o.top + 'px'); } catch (e) {}
    function grip(cls, onmove, cursorDir) {
      var g = h('div', { class: cls, 'aria-hidden': 'true', title: 'Drag to resize' });
      g.addEventListener('pointerdown', function (e) {
        e.preventDefault(); var r = chat.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
        g.setPointerCapture(e.pointerId);
        function mv(ev) { onmove(ev.clientX - x0, ev.clientY - y0, r, ev); }
        function up() { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); }
        g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
      });
      chat.appendChild(g); return g;
    }
    grip('chat-grip', function (dx, dy, r) {
      if (DESKTOP.matches) { var hh = Math.max(220, Math.min(window.innerHeight - 120, r.height - dy)); root.style.setProperty('--chat-uh', hh + 'px'); save('uh', Math.round(hh)); }
      else { var top = Math.max(70, Math.min(window.innerHeight - 220, r.top + dy)); root.style.setProperty('--chat-top', top + 'px'); save('top', Math.round(top)); }
    });
    function wide(sign) { return function (dx, dy, r) { var w = Math.max(360, Math.min(window.innerWidth - 40, r.width + sign * dx * 2)); root.style.setProperty('--chat-uw', w + 'px'); save('uw', Math.round(w)); }; }
    grip('chat-grip-x l', wide(-1)); grip('chat-grip-x r', wide(1));
    chat.style.position = chat.style.position || '';
  })();
  function openChat() {
    if ($('chat-panel').hidden) {
      $('chat-panel').hidden = false; document.body.classList.add('chat-open');
      if (!DESKTOP.matches) { closePanel('drawer'); closePanel('sheet'); }
      if (!$('chat-log').children.length) { greet(); $('chat-log').scrollTop = 0; return; }
    }
    scrollChat();
  }
  function closeChat() { $('chat-panel').hidden = true; document.body.classList.remove('chat-open'); $('chat-input').blur(); }
  function greet() {
    var m = window.ATLAS_LANG === 'ar' ? bubble('bot', 'اسألني أي شيء عن طرابلس في عهد القذافي وما قبله وما بعده، أو اطلب مني ما أعرضه على الخريطة. أبحث في أرشيف الوثائق وفي الإنترنت، وأستطيع تغيير الخريطة لك، وإن لم يكن الشيء موجودًا بعد أساعدك في طلب البحث عنه.') : bubble('bot', 'Ask me anything about Tripoli under Gaddafi, before and since, or tell me what to show. I can search the archive of documents and the web. I can change the map for you, and if something isn’t here yet I can help you ask ' + OWNER + ' to look into it.');
    var box = h('div', { class: 'acts' });
    (window.ATLAS_LANG === 'ar' && window.ATLAS_STARTERS_AR ? window.ATLAS_STARTERS_AR : STARTERS).forEach(function (t) { box.appendChild(h('button', { class: 'act', text: t, onclick: function () { send(t); } })); });
    m.appendChild(box);
  }
  function codeCard(after) {
    var input = h('input', { type: 'password', autocomplete: 'off', autocapitalize: 'none', 'aria-label': 'AI password' });
    var card = h('div', { class: 'msg bot' }, [h('p', { text: 'Type the AI password first. You only need to do this once.' }), h('div', { class: 'field' }, [input]),
      h('button', { class: 'btn primary', text: 'Continue', onclick: function () { var c = input.value.trim(); if (!c) { input.focus(); return; } store.set('code', c); card.remove(); after(); } })]);
    $('chat-log').appendChild(card); scrollChat(); input.focus();
  }
  function requestCard(title, details) {
    var t = h('input', { type: 'text', value: title || '', placeholder: 'What should be looked into?', 'aria-label': 'Request title' });
    var d = h('textarea', { placeholder: 'Details: names, places, years, anything you remember', 'aria-label': 'Request details' });
    d.value = details || '';
    var n = h('input', { type: 'text', value: store.get('name', ''), placeholder: 'Your name (optional)', 'aria-label': 'Your name' });
    var msg = h('small', { 'aria-live': 'polite' });
    var go = h('button', { class: 'btn primary', text: 'Send to ' + OWNER });
    var card = h('div', { class: 'msg bot req' }, [h('b', { text: 'Ask ' + OWNER + ' to investigate or add this' }), h('div', { class: 'field' }, [t]), h('div', { class: 'field' }, [d]), h('div', { class: 'field' }, [n]), go, msg]);
    go.addEventListener('click', function () {
      var code = store.get('code', '');
      if (!code) { codeCard(function () { go.click(); }); return; }
      if (!t.value.trim() && !d.value.trim()) { msg.textContent = 'Write a few words about what to look into.'; return; }
      store.set('name', n.value.trim());
      go.disabled = true; msg.textContent = 'Sending…';
      var lastQ = convo.filter(function (x) { return x.role === 'user' && typeof x.content === 'string'; }).slice(-1)[0];
      relay(code, { request: { title: t.value.trim(), details: d.value.trim(), name: n.value.trim(), context: lastQ ? lastQ.content : '' } })
        .then(function () { card.innerHTML = ''; card.appendChild(h('p', { text: 'Sent. ' + OWNER + ' will see your request: “' + (t.value.trim() || d.value.trim().slice(0, 60)) + '”' })); scrollChat(); })
        .catch(function (e) { go.disabled = false; msg.textContent = e.code === 503 ? 'Requests are not switched on yet. Please tell ' + OWNER + ' directly.' : e.code === 401 ? 'The family password was not accepted.' : 'Could not send right now. Try again in a moment.'; });
    });
    $('chat-log').appendChild(card); scrollChat();
    return card;
  }

  /* map state and tools the agent can use */
  function onOff(obj, keys) { return keys.filter(function (k) { return obj[k]; }); }
  function mapState() {
    var c = map.getCenter();
    return JSON.stringify({
      map_style: currentBase,
      periods: { before_1969: periods.pre, from_1969_to_2011: periods.main, after_2011: periods.post },
      historical_layers_on: onOff(active, Object.keys(LAYERS)),
      historical_layers_off: Object.keys(LAYERS).filter(function (k) { return !active[k]; }),
      today_layers_on: onOff(osmActive, Object.keys(OSM)),
      historical_maps_available: OVERLAYS.map(function (o) { return o.id + ' (' + o.year + ')'; }), historical_maps_on: OVERLAYS.filter(function (o) { return overlayOn[o.id]; }).map(function (o) { return o.id; }),
      display: { district_names: !!active.districts, uncertainty_rings: !!active.rings, place_names: !!active.labels, grid: !!active.grid, timeline: !!active.timeline },
      zoom: map.getZoom(), center: [+c.lat.toFixed(4), +c.lng.toFixed(4)],
      selected_place: selected || null,
      visible_places: SITES.filter(visible).length + ' of ' + SITES.length
    });
  }

  /* ---------- grouped layer chooser: history and today side by side, one row per subject ---------- */
  var GROUPS = [
    { t: 'Prisons, police & security', n: 'Prisons, security services, police', parts: [['detention', 'Prisons', 'then'], ['security', 'Security services', 'then'], ['osm-police', 'Police stations', 'now']] },
    { t: 'Military & weapons', n: 'Bases, camps, missile and weapons sites', parts: [['military', 'Bases', 'then'], ['milprof', 'Camps & weapons sites', 'then'], ['osm-military', 'Military areas', 'now']] },
    { t: 'Killings & attacks', n: 'Massacres, air raids, ground battles', parts: [['massacre', 'Killings & repression', 'then'], ['airstrike', 'Foreign airstrikes', 'then'], ['battle', 'Ground battles & attacks', 'then']] },
    { t: 'Power & government', n: "Gaddafi's compounds, ministries, courts, embassies", parts: [['power', 'Seats of power', 'then'], ['osm-govt', 'Offices & courts', 'now'], ['osm-embassies', 'Embassies', 'now']] },
    { t: 'Landmarks & history', n: 'Squares, old city, researched buildings, monuments', parts: [['landmark', 'Events & squares', 'then'], ['profiles', 'Researched buildings', 'then'], ['osm-sights', 'Monuments & sights', 'now'], ['osm-mosques', 'Mosques', 'now'], ['osm-cemeteries', 'Cemeteries', 'now']] },
    { t: 'Hospitals & universities', n: 'Health and education today', parts: [['osm-hospitals', 'Hospitals', 'now'], ['osm-schools', 'Universities', 'now']] },
    { t: 'The city today', n: 'Zones, buildings, water, oil', parts: [['osm-landuse', 'Zones', 'now'], ['osm-buildings', 'Buildings', 'now'], ['osm-water', 'Water', 'now'], ['osm-oil', 'Oil & gas', 'now']] }
  ];
  var groupEls = [];
  function mkGlyph(color, html) { return h('span', { class: 'glyph square', style: 'background:' + color }, [h('span', { html: html })]); }
  var PART_ICON = { profiles: '<svg class="lic" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M1 9l11-7 11 7v3H1zm3 5h4v6H4zm6 0h4v6h-4zm6 0h4v6h-4zM1 21h22v2H1z"/></svg>',
    net: '<svg class="lic" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M2 3h6v6H2zM16 15h6v6h-6zM6 8h2v5h8v2H6z"/></svg>',
    reports: '<svg class="lic" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z"/></svg>' };
  function partGlyph(k) {
    if (LAYERS[k]) return glyph(k);
    if (k === 'milprof') return mkGlyph('#55603a', '<svg class="lic" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">' + MISSILE_SVG + '</svg>');
    if (PART_ICON[k]) return mkGlyph(partColor(k), PART_ICON[k]);
    var o = k.replace(/^osm-/, '');
    if (OSM[o] && OSM_ICONS[o]) return h('span', { class: 'glyph', html: osmIconHtml(o) });
    return mkGlyph(partColor(k), '');
  }
  function partColor(k) { if (LAYERS[k]) return LAYERS[k].color; if (k === 'profiles') return '#6f5f45'; if (k === 'milprof') return '#55603a'; if (k === 'net') return '#2d72d2'; if (k === 'reports') return '#d1980b'; var o = OSM[k.replace(/^osm-/, '')]; return o ? (o.point || o.swatch) : '#888'; }
  function syncGroups() {
    (groupEls || []).forEach(function (g) {
      var on = 0;
      g.btns.forEach(function (b) { var i = inputs[b.dataset.k]; var v = !!(i && i.checked); if (v) on++; b.setAttribute('aria-pressed', v ? 'true' : 'false'); });
      var st = on === 0 ? 'none' : on === g.btns.length ? 'all' : 'some';
      g.head.dataset.state = st; g.box.textContent = st === 'all' ? '✓' : st === 'some' ? '–' : '';
      g.head.setAttribute('aria-pressed', st === 'none' ? 'false' : st === 'all' ? 'true' : 'mixed');
    });
  }
  function setInput(k, v) { var i = inputs[k]; if (i && i.checked !== v) i.click(); }
  function buildGroups() {
    var box = $('groups'); if (!box) return;
    GROUPS.forEach(function (g) {
      var parts = g.parts.filter(function (p) { return inputs[p[0]]; });
      if (!parts.length) return;
      var btns = parts.map(function (p) {
        var b = h('button', { 'data-k': p[0], 'aria-pressed': 'false', title: p[2] === 'then' ? 'Research on 1969–2011 and earlier' : 'Today’s OpenStreetMap data' },
          [partGlyph(p[0]), p[1], h('span', { class: 'tm ' + p[2], text: p[2] === 'then' ? 'Then' : 'Now' })]);
        b.addEventListener('click', function () { setInput(p[0], !inputs[p[0]].checked); syncGroups(); });
        inputs[p[0]].addEventListener('change', syncGroups);
        return b;
      });
      var boxEl = h('span', { class: 'box', 'aria-hidden': 'true' });
      var head = h('button', { class: 'grp-head', 'aria-pressed': 'false' }, [boxEl, h('span', { class: 'gt' }, [g.t, h('small', { text: g.n })])]);
      head.addEventListener('click', function () { var turnOn = head.dataset.state !== 'all'; parts.forEach(function (p) { setInput(p[0], turnOn); }); syncGroups(); });
      box.appendChild(h('div', { class: 'grp' }, [head, h('div', { class: 'grp-parts' }, btns)]));
      groupEls.push({ head: head, box: boxEl, btns: btns });
    });
    syncGroups();
  }
  setTimeout(buildGroups, 0);
  function syncInputs() {
    Object.keys(LAYERS).concat(['districts', 'rings', 'labels', 'grid', 'timeline']).forEach(function (k) { if (inputs[k]) inputs[k].checked = !!active[k]; });
    Object.keys(OSM).forEach(function (k) { if (inputs['osm-' + k]) inputs['osm-' + k].checked = !!osmActive[k]; });
    Object.keys(PERIODS).forEach(function (k) { var b = document.querySelector('#periods [data-k="' + k + '"]'); if (b) b.setAttribute('aria-pressed', periods[k] ? 'true' : 'false'); });
    syncGroups();
  }
  function visibleNames() { var v = SITES.filter(visible); return v.length ? v.map(function (s) { return s.name; }).join('; ') : 'none'; }
  function brief(s) { return { id: s.id, name: s.name, category: LAYERS[s.layer].label, when: s.period, visible: visible(s) }; }
  var selLayer = L.layerGroup();
  var ui = null; // per-turn collector: { log: [], chips: [], mapChanged: bool }
  var TOOLS = {
    get_map_state: function () { return mapState(); },
    find_anything: function (a) {
      var words = fold(a.query || '').split(' ').filter(function (w) { return w.length > 1; });
      var kinds = a.kinds && a.kinds.length ? a.kinds : ['site', 'area', 'report', 'osm'];
      var near = a.lat != null && a.lon != null ? L.latLng(+a.lat, +a.lon) : null, rad = +a.radius_m || 2000;
      var ok = function (text, lat, lon, y0, y1) {
        if (words.length && !words.every(function (w) { return fold(text).indexOf(w) >= 0; })) return false;
        if (near && (lat == null || map.distance(near, [lat, lon]) > rad)) return false;
        if (a.year_from != null && y1 != null && y1 < a.year_from) return false;
        if (a.year_to != null && y0 != null && y0 > a.year_to) return false;
        return true;
      };
      var out = [];
      var dist = function (lat, lon) { return near ? Math.round(map.distance(near, [lat, lon])) : undefined; };
      if (kinds.indexOf('site') >= 0) SITES.forEach(function (s) { var r = span(s); if (ok(s.name + ' ' + (s.ar || '') + ' ' + s.relevance + ' ' + s.text + ' ' + LAYERS[s.layer].label, s.lat, s.lon, r[0], r[1])) out.push({ ref: 'site:' + s.id, name: s.name, type: LAYERS[s.layer].label, when: s.period, m: dist(s.lat, s.lon) }); });
      if (kinds.indexOf('area') >= 0) AREAS.forEach(function (x) { if (ok(areaNames(x).join(' ') + ' ' + (x.summary || '') + ' ' + (x.era || '') + ' ' + KIND_LABEL[x.kind], x.lat, x.lon)) out.push({ ref: 'area:' + x.id, name: x.name, type: KIND_LABEL[x.kind] || x.kind, m: dist(x.lat, x.lon) }); });
      if (kinds.indexOf('report') >= 0) REPORTS.forEach(function (r) { if (r.lat != null && ok(r.title + ' ' + r.text + ' ' + r.cat, r.lat, r.lon)) out.push({ ref: 'report:' + r.id, name: r.title, type: 'Family report (' + r.cat + ')', when: r.when, m: dist(r.lat, r.lon) }); });
      var osmKeys = (a.osm_layers && a.osm_layers.length ? a.osm_layers : ['hospitals', 'schools', 'govt', 'police', 'embassies', 'sights', 'cemeteries', 'military']).filter(function (k) { return OSM[k] && OSM[k].saved; });
      var loads = kinds.indexOf('osm') >= 0 ? osmKeys.map(function (k) {
        return (savedData[k] ? Promise.resolve(savedData[k]) : fetch('data/osm/' + k + '.json').then(function (r) { return r.json(); }).then(function (j) { savedData[k] = savedData[k] || { elements: (j.features || []).map(expand), generated: j.generated }; savedState[k] = savedState[k] || 'ready'; return savedData[k]; }))
          .then(function (d) { d.elements.forEach(function (el) { var t = el.tags || {}, nm = t['name:en'] || t.name; if (!nm) return; var lat = el.lat || (el.bounds && (el.bounds.minlat + el.bounds.maxlat) / 2), lon = el.lon || (el.bounds && (el.bounds.minlon + el.bounds.maxlon) / 2);
            if (ok(nm + ' ' + (t.name || '') + ' ' + (t['name:ar'] || '') + ' ' + KIND[k](t), lat, lon)) out.push({ ref: 'osm:' + k + ':' + el.type + ':' + el.id, name: nm, type: KIND[k](t) + ' (today)', m: dist(lat, lon) }); }); }).catch(function () {});
      }) : [];
      return Promise.all(loads).then(function () {
        if (near) out.sort(function (x, y) { return (x.m || 0) - (y.m || 0); });
        var n = Math.min(80, a.limit || 40);
        return JSON.stringify({ total: out.length, results: out.slice(0, n) });
      });
    },
    select: function (a) {
      var refs = (a.refs || []).slice(0, 120), pts = [], names = [];
      selLayer.clearLayers();
      var add = function (lat, lon, name, color) { pts.push([lat, lon]); names.push(name);
        L.circleMarker([lat, lon], { radius: 17, color: '#2d72d2', weight: 3, fillColor: '#2d72d2', fillOpacity: 0.12, interactive: false }).addTo(selLayer); };
      var jobs = refs.map(function (ref) {
        var p = String(ref).split(':');
        if (p[0] === 'site' && BY_ID[p[1]]) { var s = BY_ID[p[1]]; ensureVisible(s); add(s.lat, s.lon, s.name); return null; }
        if (p[0] === 'area' && AREA_BY_ID[p[1]]) { var x = AREA_BY_ID[p[1]]; if (x.kind === 'military' && !milOn) inputs.milprof.click(); else if (['landmark', 'government', 'prison'].indexOf(x.kind) >= 0 && !profOn) inputs.profiles.click(); add(x.lat, x.lon, x.name); return null; }
        if (p[0] === 'report') { var r = REPORTS.filter(function (z) { return z.id === p[1]; })[0]; if (r && r.lat != null) { if (!inputs.reports.checked) inputs.reports.click(); add(r.lat, r.lon, r.title); } return null; }
        if (p[0] === 'osm' && OSM[p[1]]) { if (!osmActive[p[1]]) inputs['osm-' + p[1]].click(); var d = savedData[p[1]]; var el = d && d.elements.filter(function (e) { return e.type === p[2] && String(e.id) === p[3]; })[0];
          if (el) { add(el.lat || (el.bounds.minlat + el.bounds.maxlat) / 2, el.lon || (el.bounds.minlon + el.bounds.maxlon) / 2, (el.tags && (el.tags['name:en'] || el.tags.name)) || p[1]); return null; } return ref; }
        return ref;
      });
      var missing = jobs.filter(Boolean);
      if (!pts.length) return { error: 'Nothing matched. Use refs returned by find_anything, e.g. "site:abusalim", "area:tekbali-camp".' };
      selLayer.addTo(map);
      if (a.frame !== false) { if (pts.length === 1) map.flyTo(pts[0], Math.max(map.getZoom(), 15), { duration: 0.8 }); else map.flyToBounds(L.latLngBounds(pts).pad(0.25), { duration: 0.8, maxZoom: 16 }); }
      ui.mapChanged = true; ui.log.push('Highlighted ' + pts.length + ' place' + (pts.length > 1 ? 's' : '') + (names.length <= 4 ? ': ' + names.join(', ') : ''));
      if (a.open_first) { var f = String(refs[0]).split(':'); if (f[0] === 'site' && BY_ID[f[1]]) TOOLS.open_place({ id: f[1] }); else if (f[0] === 'area' && AREA_BY_ID[f[1]]) TOOLS.open_area({ id: f[1] }); }
      return 'Highlighted ' + pts.length + ' on the map with blue rings' + (missing.length ? '. Not found: ' + missing.join(', ') : '') + '.';
    },
    open_3d_view: function (a) { var lat = +a.lat, lon = +a.lon; if (a.place_id && BY_ID[a.place_id]) { lat = BY_ID[a.place_id].lat; lon = BY_ID[a.place_id].lon; } if (a.area_id && AREA_BY_ID[a.area_id]) { lat = AREA_BY_ID[a.area_id].lat; lon = AREA_BY_ID[a.area_id].lon; } if (isNaN(lat) || isNaN(lon)) return { error: 'Give lat/lon, place_id or area_id' }; setTimeout(function () { closeChat(); openStreet(lat, lon, a.name || ''); }, 300); ui.log.push('Opened the street-level 3D view'); return 'The 3D street-level view is open.'; },
    clear_selection: function () { selLayer.clearLayers(); ui.log.push('Cleared highlights'); return 'Highlights cleared.'; },
    set_visibility: function (a) {
      var all = []; GROUPS.forEach(function (g) { g.parts.forEach(function (p) { if (inputs[p[0]]) all.push(p[0]); }); });
      var bad = [].concat(a.only || [], a.show || [], a.hide || []).filter(function (k) { return all.indexOf(k) < 0; });
      if (bad.length) return { error: 'Unknown keys: ' + bad.join(', ') + '. Valid: ' + all.join(', ') };
      var want = {};
      if (a.only && a.only.length) all.forEach(function (k) { want[k] = a.only.indexOf(k) >= 0; });
      (a.show || []).forEach(function (k) { want[k] = true; }); (a.hide || []).forEach(function (k) { want[k] = false; });
      Object.keys(want).forEach(function (k) { if (inputs[k].checked !== want[k]) inputs[k].click(); });
      syncGroups(); ui.mapChanged = true;
      var on = all.filter(function (k) { return inputs[k].checked; });
      ui.log.push('Showing: ' + on.join(', '));
      return 'Now on: ' + on.join(', ') + '.';
    },
    set_time: function (a) {
      stopPlay();
      if (a.all) { timeRange = null; timeYear = null; refresh(); ui.log.push('All years'); return 'Showing all years.'; }
      if (a.era) { var e = ERAS.filter(function (x) { return fold(x[2]).indexOf(fold(a.era)) >= 0 || fold(x[3]) === fold(a.era); })[0]; if (!e) return { error: 'Unknown era. Eras: ' + ERAS.map(function (x) { return x[2] + ' (' + x[0] + '–' + x[1] + ')'; }).join('; ') }; timeYear = null; timeRange = [e[0], e[1]]; refresh(); ui.log.push('Period: ' + e[2]); ui.mapChanged = true; return 'Showing ' + e[2] + ', ' + e[0] + '–' + e[1] + '. Visible places: ' + visibleNames() + '.'; }
      if (a.year_from != null || a.year_to != null) { timeYear = null; timeRange = [a.year_from != null ? +a.year_from : 1900, a.year_to != null ? +a.year_to : 2026]; refresh(); ui.mapChanged = true; ui.log.push('Years ' + timeRange[0] + '–' + timeRange[1]); return 'Showing ' + timeRange[0] + '–' + timeRange[1] + '. Visible places: ' + visibleNames() + '.'; }
      if (a.year != null) { setYear(+a.year); ui.mapChanged = true; ui.log.push('Year ' + a.year); return 'Time cursor at ' + a.year + '. Visible places: ' + visibleNames() + '.'; }
      if (a.play) { startPlay(); ui.log.push('Playing through 1969–2011'); return 'Playing through the years.'; }
      return { error: 'Give era, year, year_from/year_to, play or all.' };
    },
    open_area: function (a) {
      var x = (a.id && AREA_BY_ID[a.id]) || (a.name && areaByName(a.name));
      if (!x) return { error: 'No area profile ' + (a.id || a.name) };
      ui.mapChanged = true; map.flyTo([x.lat, x.lon], Math.max(map.getZoom(), 15), { duration: 0.8 });
      if (DESKTOP.matches) { openArea(x); ui.log.push('Opened ' + x.name); return 'Profile of ' + x.name + ' is open.'; }
      ui.areas.push(x); ui.log.push('Added a button to open ' + x.name); return 'A button to open ' + x.name + ' was added under your reply.';
    },
    open_encyclopedia: function (a) { closeChat(); termKind = a.tab || 'all'; openTerm(a.query || ''); document.querySelectorAll('#term-kinds button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.k === termKind ? 'true' : 'false'); }); $('term-src').hidden = termKind !== 'doc'; return 'The Encyclopedia is open on “' + (a.query || '') + '”.'; },
    start_report: function (a) { ui.log.push('Opened the Add to map form'); setTimeout(function () { closeChat(); openReportForm({ lat: a.lat != null ? +a.lat : null, lon: a.lon != null ? +a.lon : null, cat: a.category || '', keep: {} }); if (a.title) $('rep-name').value = a.title; if (a.notes) $('rep-text').value = a.notes; }, 400); return 'The Add to map form is open for the reader to finish and save.'; },

    search_places: function (a) {
      var q = String(a.query || '').toLowerCase().split(/\s+/).filter(Boolean);
      var res = SITES.filter(function (s) {
        if (a.layer && s.layer !== a.layer) return false;
        var r = span(s);
        if (a.year_from != null && r[1] < a.year_from) return false;
        if (a.year_to != null && r[0] > a.year_to) return false;
        if (!q.length) return true;
        var hay = (s.name + ' ' + (s.ar || '') + ' ' + s.relevance + ' ' + s.text + ' ' + LAYERS[s.layer].label).toLowerCase();
        return q.every(function (w) { return hay.indexOf(w) >= 0; });
      });
      return JSON.stringify({ count: res.length, places: res.map(brief) });
    },
    get_place: function (a) {
      var s = BY_ID[a.id];
      if (!s) return { error: 'No place with id ' + a.id };
      return JSON.stringify(Object.assign(brief(s), { arabic: s.ar || null, evidence: LEVELS[s.level], accuracy_km: s.r, lat: s.lat, lon: s.lon, why_it_matters: s.relevance, details: s.text,
        linked: connFor(s.id).map(function (x) { return x.other.id + ' (' + x.c.kind + '): ' + x.c.why; }), sources: s.sources.map(function (x) { return x.t; }) }));
    },
    describe_spot: function (a) {
      var ll = L.latLng(+a.lat, +a.lon);
      if (isNaN(ll.lat) || isNaN(ll.lng)) return { error: 'Invalid coordinates' };
      var d = nearestDistrict(ll);
      var near = SITES.map(function (s) { return { s: s, m: map.distance(ll, [s.lat, s.lon]) }; }).filter(function (x) { return x.m < 3000; }).sort(function (x, y) { return x.m - y.m; }).slice(0, 5)
        .map(function (x) { return x.s.id + ' (' + km(x.m) + ')'; });
      var base = { nearest_district: d.name + ' (' + km(d.m) + ')', nearby_places: near };
      var ac = new AbortController(); setTimeout(function () { ac.abort(); }, 8000);
      return fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&accept-language=en&lat=' + ll.lat + '&lon=' + ll.lng, { signal: ac.signal })
        .then(function (r) { return r.json(); })
        .then(function (j) { base.address = j.display_name || null; return JSON.stringify(base); })
        .catch(function () { base.address = 'lookup unavailable'; return JSON.stringify(base); });
    },
    set_layers: function (a) {
      var keys = Object.keys(LAYERS), bad = [].concat(a.only || [], a.show || [], a.hide || []).filter(function (k) { return !LAYERS[k]; });
      if (bad.length) return { error: 'Unknown layers: ' + bad.join(', ') };
      if (a.only && a.only.length) keys.forEach(function (k) { active[k] = a.only.indexOf(k) >= 0; });
      (a.show || []).forEach(function (k) { active[k] = true; });
      (a.hide || []).forEach(function (k) { active[k] = false; });
      refresh(); syncInputs(); ui.mapChanged = true;
      var on = keys.filter(function (k) { return active[k]; });
      ui.log.push(on.length ? 'Showing ' + on.map(function (k) { return LAYERS[k].label.toLowerCase(); }).join(', ') : 'All history layers hidden');
      return 'Historical layers now on: ' + (on.join(', ') || 'none') + '. Visible places: ' + visibleNames() + '.';
    },
    set_today_layers: function (a) {
      var bad = [].concat(a.show || [], a.hide || []).filter(function (k) { return !OSM[k]; });
      if (bad.length) return { error: 'Unknown layers: ' + bad.join(', ') };
      (a.show || []).forEach(function (k) { osmActive[k] = true; });
      (a.hide || []).forEach(function (k) { osmActive[k] = false; map.removeLayer(osmGroups[k]); });
      store.set('osm', osmActive); syncInputs(); ui.mapChanged = true;
      var need = (a.show || []).map(function (k) { return OSM[k].minZoom; }).reduce(function (x, y) { return Math.max(x, y); }, 0);
      var note = '';
      if (need && map.getZoom() < need) { map.setZoom(need); note = ' Zoomed in to level ' + need + ' so they can load.'; }
      refreshOSM();
      if ((a.show || []).length) ui.log.push('Turned on ' + a.show.map(function (k) { return OSM[k].label.toLowerCase(); }).join(', '));
      if ((a.hide || []).length) ui.log.push('Turned off ' + a.hide.map(function (k) { return OSM[k].label.toLowerCase(); }).join(', '));
      return 'Present-day layers now on: ' + (onOff(osmActive, Object.keys(OSM)).join(', ') || 'none') + '. They load from OpenStreetMap over the next few seconds.' + note;
    },
    set_basemap: function (a) {
      if (!BASEMAPS[a.style]) return { error: 'Unknown style ' + a.style };
      setBase(a.style); ui.mapChanged = true; ui.log.push('Switched to ' + BASEMAPS[a.style].name.toLowerCase() + ' view');
      return 'Map style is now ' + a.style + '.';
    },
    set_periods: function (a) {
      Object.keys(PERIOD_KEYS).forEach(function (k) { if (typeof a[k] === 'boolean') periods[PERIOD_KEYS[k]] = a[k]; });
      refresh(); syncInputs(); ui.mapChanged = true;
      var on = Object.keys(PERIODS).filter(function (k) { return periods[k]; }).map(function (k) { return PERIODS[k]; });
      ui.log.push('Time period: ' + (on.join(', ') || 'none'));
      return 'Periods shown: ' + (on.join(', ') || 'none') + '. Visible places: ' + visibleNames() + '.';
    },
    set_display: function (a) {
      var changed = [];
      Object.keys(DISPLAY_KEYS).forEach(function (k) { if (typeof a[k] === 'boolean') { active[DISPLAY_KEYS[k]] = a[k]; changed.push(k.replace(/_/g, ' ') + (a[k] ? ' on' : ' off')); } });
      refresh(); syncInputs(); ui.mapChanged = true;
      if (changed.length) ui.log.push(changed.join(', '));
      return 'Display updated: ' + (changed.join(', ') || 'nothing changed') + '.';
    },
    fly_to: function (a) {
      ui.mapChanged = true;
      if (a.place_ids && a.place_ids.length) {
        var ss = a.place_ids.map(function (id) { return BY_ID[id]; }).filter(Boolean);
        if (!ss.length) return { error: 'No matching place ids' };
        ss.forEach(ensureVisible);
        if (ss.length === 1) { map.flyTo([ss[0].lat, ss[0].lon], Math.max(map.getZoom(), 15), { duration: 0.8 }); markSelected(ss[0].id); }
        else map.flyToBounds(L.latLngBounds(ss.map(function (s) { return [s.lat, s.lon]; })).pad(0.3), { duration: 0.8, maxZoom: 15 });
        ui.log.push('Moved map to ' + ss.map(function (s) { return s.name; }).join(', '));
        ss.slice(0, 3).forEach(function (s) { ui.chips.push(s); });
        return 'Map now shows: ' + ss.map(function (s) { return s.name; }).join(', ') + '.';
      }
      if (a.whole_city) { map.flyToBounds(HOME, { duration: 0.8 }); ui.log.push('Showing all of Tripoli'); return 'Map shows all of Tripoli.'; }
      if (a.district) {
        var want = String(a.district).toLowerCase().replace(/[^a-z]/g, '');
        var d = DISTRICTS.filter(function (x) { return x[0].toLowerCase().replace(/[^a-z]/g, '') === want || x[1] === a.district; })[0]
          || DISTRICTS.filter(function (x) { var n = x[0].toLowerCase().replace(/[^a-z]/g, ''); return n.indexOf(want) >= 0 || want.indexOf(n) >= 0; })[0];
        if (!d) return { error: 'Unknown district. Known districts: ' + DISTRICTS.map(function (x) { return x[0]; }).join(', ') };
        map.flyTo([d[2], d[3]], a.zoom || 15, { duration: 0.8 }); ui.log.push('Moved map to ' + d[0]);
        return 'Map centred on ' + d[0] + ' (approximate district centre).';
      }
      if (a.lat != null && a.lon != null) {
        var z = Math.min(18, Math.max(10, a.zoom || 15));
        map.flyTo([+a.lat, +a.lon], z, { duration: 0.8 }); ui.log.push('Moved map to ' + (+a.lat).toFixed(4) + ', ' + (+a.lon).toFixed(4));
        return 'Map centred on ' + a.lat + ', ' + a.lon + ' at zoom ' + z + '.';
      }
      return { error: 'Give place_ids, district, lat/lon or whole_city.' };
    },
    open_place: function (a) {
      var s = BY_ID[a.id];
      if (!s) return { error: 'No place with id ' + a.id };
      ensureVisible(s); ui.mapChanged = true;
      if (DESKTOP.matches) { openSite(s); map.flyTo([s.lat, s.lon], Math.max(map.getZoom(), 15), { duration: 0.8 }); ui.log.push('Opened ' + s.name); return 'Details panel for ' + s.name + ' is open.'; }
      ui.chips.push(s); ui.log.push('Added a button to open ' + s.name);
      return 'On this phone a button to open ' + s.name + ' was added under your reply.';
    },
    set_historical_map: function (a) {
      if (!OVERLAYS.length) return { error: 'No historical maps are available yet.' };
      if (a.id === 'none' || a.show === false) { OVERLAYS.forEach(function (o) { if (a.id === 'none' || o.id === a.id) setOverlay(o.id, false); }); ui.mapChanged = true; ui.log.push('Historical map hidden'); return 'Historical maps hidden.'; }
      var o = OVERLAYS.filter(function (x) { return x.id === a.id || String(x.year) === String(a.year); }).sort(function (x, y) { return (y.id === a.id) - (x.id === a.id) || overlayAway(x) - overlayAway(y); })[0];   // two cities can have a layer of the same year: the one in view first, then the nearest
      if (!o) return { error: 'Unknown map. Available: ' + OVERLAYS.map(function (x) { return x.id + ' (' + x.year + ')'; }).join(', ') };
      setOverlay(o.id, true);
      if (a.opacity) { overlayOpacity[o.id] = Math.max(0.2, Math.min(1, +a.opacity)); overlayLayers[o.id].setOpacity(overlayOpacity[o.id]); }
      showOverlayArea(o); ui.mapChanged = true; ui.log.push('Showing the ' + o.year + ' map');
      return 'Showing ' + o.title + '.';
    },
    search_archive: function (a) {
      return loadRecords().then(function () {
        var words = String(a.query || '').split(/\s+/).filter(function (w) { return w.length > 2; });
        var res = scoreRecords({ words: words.length ? [a.query].concat(words) : [], places: a.place_id ? [a.place_id] : [], year_from: a.year_from, year_to: a.year_to, type: a.type });
        if (!words.length && !a.place_id) res = (RECORDS || []).filter(function (r) { var y = +(r.d || '0').slice(0, 4); return (!a.year_from || y >= a.year_from) && (!a.year_to || y <= a.year_to) && (!a.type || r.y === a.type); });
        var n = Math.min(20, a.limit || 10);
        return JSON.stringify({ total: res.length, records: res.slice(0, n).map(function (r) { return { id: r.i, date: r.d, type: r.y, title: r.t, source: r.s, places: r.p, summary: String(r.m || '').slice(0, 500) }; }) });
      });
    },
    get_record: function (a) {
      return loadRecords().then(function () {
        var r = REC_BY_ID[a.id]; if (!r) return { error: 'No record with id ' + a.id };
        var base = { id: r.i, date: r.d, type: r.y, title: r.t, source: r.c || r.s, held_at: r.a || null, places: r.p, summary: r.m, link: r.u, rights: r.rn };
        if (!r.f) return JSON.stringify(base);
        return hasDoc(r).then(function (yes) { if (!yes) return JSON.stringify(base); return fetch('data/docs/' + encodeURIComponent(r.i) + '.txt').then(function (x) { return x.ok ? x.text() : ''; }).then(function (t) { base.full_text = String(t).slice(0, 5000); return JSON.stringify(base); }).catch(function () { return JSON.stringify(base); }); });
      });
    },
    get_area: function (a) {
      var ar = a.name ? areaByName(a.name) : null;
      if (!ar && a.lat != null) { var x = areaAt(L.latLng(+a.lat, +a.lon)); ar = x && x.a; }
      if (!ar) return { error: 'No profile found. Known areas include: ' + AREAS.slice(0, 60).map(function (x) { return x.name; }).join(', ') };
      return JSON.stringify({ id: ar.id, name: ar.name, arabic: ar.ar, kind: ar.kind, lat: ar.lat, lon: ar.lon, summary: ar.summary, history: ar.history, gaddafi_era: ar.era, today: ar.today, uncertain: ar.uncertain, sources: (ar.sources || []).map(function (x) { return x.t; }) });
    },
    open_record: function (a) {
      return loadRecords().then(function () {
        var r = REC_BY_ID[a.id]; if (!r) return { error: 'No record with id ' + a.id };
        ui.docs.push(r); ui.log.push('Added a button to open “' + r.t.slice(0, 60) + '”');
        return 'A button to open the document was added under your reply.';
      });
    },
    suggest_request: function (a) { ui.requests.push(a); return 'The request form is shown to the reader, filled in with: ' + (a.title || '') + '.'; }
  };
  var STEP_LABEL = { get_map_state: 'Checking the map', search_places: 'Searching the map', get_place: 'Reading place details', describe_spot: 'Looking up the area',
    set_layers: 'Changing layers', set_today_layers: 'Loading present-day layers', set_basemap: 'Changing the map style', set_periods: 'Changing the time period',
    set_display: 'Adjusting the display', fly_to: 'Moving the map', open_place: 'Opening the place', suggest_request: 'Preparing a request',
    find_anything: 'Searching places', select: 'Highlighting places', clear_selection: 'Clearing highlights', set_visibility: 'Changing what is shown', set_time: 'Changing the time period', open_area: 'Opening the profile', open_encyclopedia: 'Opening the Encyclopedia', start_report: 'Opening the form', open_3d_view: 'Opening the 3D view',
    search_archive: 'Searching the archive', set_historical_map: 'Laying an old map over the city', get_record: 'Reading a document', get_area: 'Reading the area profile', open_record: 'Opening a document', web_search: 'Searching the web' };
  function runTool(name, input) {
    try {
      var fn = TOOLS[name];
      var r = fn ? fn(input || {}) : { error: 'Unknown tool ' + name };
      return Promise.resolve(r).then(function (v) { return typeof v === 'string' ? { content: v } : { content: v.error || JSON.stringify(v), is_error: !!v.error }; });
    } catch (e) { return Promise.resolve({ content: 'Tool failed: ' + e.message, is_error: true }); }
  }
  function trimConvo() {
    while (convo.length > 30) {
      convo.shift();
      while (convo.length && !(convo[0].role === 'user' && typeof convo[0].content === 'string')) convo.shift();
    }
  }
  var MAX_STEPS = 16;
  function runAgent(code, setStatus) {
    var steps = 0, lastText = '';
    function step() {
      steps++;
      return relay(code, { agent: true, messages: convo, catalog: CATALOG, state: mapState() }).then(function (j) {
        (j.sources || []).forEach(function (x) { if (!ui.sources.some(function (y) { return y.url === x.url; })) ui.sources.push(x); });
        var content = (j.content || []).filter(function (b) { return b && (b.type === 'text' || b.type === 'tool_use'); });
        if (!content.length) content = [{ type: 'text', text: lastText || 'I don’t have an answer for that.' }];
        convo.push({ role: 'assistant', content: content });
        var text = content.filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('\n').trim();
        if (text) lastText = text;
        var uses = content.filter(function (b) { return b.type === 'tool_use'; });
        if (!uses.length) return lastText;
        setStatus(uses.map(function (u) { return STEP_LABEL[u.name] || 'Working'; }).join(' · ') + '…');
        var chain = Promise.resolve(), results = [];
        uses.forEach(function (u) { chain = chain.then(function () { return runTool(u.name, u.input).then(function (r) { results.push({ type: 'tool_result', tool_use_id: u.id, content: r.content, is_error: !!r.is_error }); }); }); });
        return chain.then(function () {
          if (steps >= MAX_STEPS) { results.forEach(function (r) { r.content += ' (Step limit reached: give your final answer now.)'; }); }
          convo.push({ role: 'user', content: results });
          if (steps >= MAX_STEPS + 1) return lastText;
          return step();
        });
      });
    }
    return step();
  }
  function send(text) {
    text = (text || '').trim();
    if (!text || $('chat-send').disabled) return;
    openChat();
    var code = store.get('code', '');
    if (!code) { codeCard(function () { send(text); }); return; }
    trimConvo();
    var mark = convo.length;
    convo.push({ role: 'user', content: text });
    bubble('user', text);
    $('chat-input').value = '';
    var wait = bubble('bot', 'Thinking…'); wait.classList.add('wait');
    $('chat-send').disabled = true;
    ui = { log: [], chips: [], requests: [], docs: [], areas: [], sources: [], mapChanged: false };
    runAgent(code, function (s) { wait.querySelector('p').textContent = s; scrollChat(); })
      .then(function (reply) {
        wait.remove();
        var m = bubble('bot', reply || (ui.log.length ? 'Done.' : 'I don’t have an answer for that.'));
        if (ui.log.length) m.appendChild(h('ul', { class: 'did' }, ui.log.map(function (x) { return h('li', { text: x }); })));
        var box = h('div', { class: 'acts' }), seen = {};
        ui.chips.forEach(function (s) { if (seen[s.id]) return; seen[s.id] = 1; box.appendChild(h('button', { class: 'act', onclick: function () { if (!DESKTOP.matches) closeChat(); focusSite(s); } }, [glyph(s.layer), h('span', { text: 'Open ' + s.name })])); });
        ui.areas.forEach(function (x) { box.appendChild(h('button', { class: 'act', onclick: function () { if (!DESKTOP.matches) closeChat(); openArea(x); } }, [h('span', { class: 'dtag', text: KIND_LABEL[x.kind] || 'Area' }), h('span', { text: 'Open ' + x.name })])); });
        ui.docs.forEach(function (r) { box.appendChild(h('button', { class: 'act', onclick: function () { if (!DESKTOP.matches) closeChat(); openRecord(r); } }, [h('span', { class: 'dtag', text: TYPE_LABEL[r.y] || 'Doc' }), h('span', { text: r.t.slice(0, 80) })])); });
        if (ui.mapChanged && !DESKTOP.matches) box.appendChild(h('button', { class: 'act', text: 'View the map ↓', onclick: closeChat }));
        if (ui.sources.length) m.appendChild(h('details', { class: 'ai-src' }, [h('summary', { text: 'Web sources (' + ui.sources.length + ')' }), h('ol', {}, ui.sources.map(function (x) { return h('li', {}, [h('a', { href: x.url, target: '_blank', rel: 'noopener', text: x.title })]); }))]));
        if (box.children.length) m.appendChild(box);
        ui.requests.forEach(function (r) { requestCard(r.title, r.details); });
        scrollChat();
      })
      .catch(function (e) {
        wait.remove();
        convo.length = mark;
        if (e.code === 401) { store.set('code', ''); codeCard(function () { send(text); }); return; }
        var m = bubble('bot', e.code === 402 ? 'AI answers are paused because the AI credit has run out. Let ' + OWNER + ' know.'
          : e.code === 429 ? 'Too many questions just now. Wait a minute and try again.'
          : 'I couldn’t reach the AI right now. Check your connection and try again.');
        m.classList.add('err');
      })
      .then(function () { $('chat-send').disabled = false; });
  }
  if (AI_ON) {
    $('chat').hidden = false;
    document.documentElement.classList.add('has-chat');
    $('chat-form').addEventListener('submit', function (e) { e.preventDefault(); send($('chat-input').value); });
    $('chat-input').addEventListener('focus', openChat);
    $('chat-close').onclick = closeChat;
    $('chat-suggest').onclick = function () { openChat(); requestCard('', ''); };
  } else if (PUBLIC_VIEW) {
    // visitors see the question box switched off; the button takes them to AI Password Access
    $('chat').hidden = false;
    document.documentElement.classList.add('has-chat');
    $('chat-input').disabled = true;
    $('chat-input').placeholder = 'AI guide off. Enter the AI password to ask.';
    $('chat-send').textContent = 'Off';
    $('chat-send').title = 'AI Password Access';
    $('chat-form').addEventListener('submit', function (e) { e.preventDefault(); location.href = LOGIN_URL; });
  }

  if (GATED) store.set('code', 'session');

  /* ---------- welcome password ---------- */
  function showTipNow() { if (document.body.classList.contains('gate-on')) return; if (!store.get('tipSeen', false)) $('tip').hidden = false; }
  function showTip() { showTipNow(); }   // the start menu no longer opens by itself; the first-visit tip carries the developer's note
  function closeWelcome() { $('welcome').hidden = true; showTip(); }
  function maybeWelcome() {
    if (!AI_ON || store.get('code', '') || session.get('skip')) { showTip(); return; }
    $('welcome').hidden = false;
    setTimeout(function () { $('wel-code').focus(); }, 50);
  }
  $('wel-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var code = $('wel-code').value.trim(), msg = $('wel-msg');
    msg.classList.remove('err');
    if (!code) { msg.classList.add('err'); msg.textContent = 'Type the password, or tap Skip for now.'; return; }
    $('wel-go').disabled = true; msg.textContent = 'Checking…';
    relay(code, { status: true })
      .then(function () { store.set('code', code); closeWelcome(); status('AI answers are on.', 2500); })
      .catch(function (err) {
        if (err.code === 401) { msg.classList.add('err'); msg.textContent = 'That password isn’t right. Please try again.'; $('wel-code').select(); return; }
        store.set('code', code); closeWelcome(); status('Password saved. It will be checked when you ask a question.', 4000);
      })
      .then(function () { $('wel-go').disabled = false; });
  });
  $('wel-skip').onclick = function () { session.set('skip', '1'); closeWelcome(); };

  /* ---------- settings, tip, text size ---------- */
  function setSize(sz) {
    document.documentElement.classList.remove('big', 'huge');
    if (sz === 'big' || sz === 'huge') document.documentElement.classList.add(sz);
    document.querySelectorAll('#sizes button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.size === sz ? 'true' : 'false'); });
    store.set('size', sz);
    if ($('credit') && !$('credit').hidden) fitBanner();
  }
  document.querySelectorAll('#sizes button').forEach(function (b) { b.addEventListener('click', function () { setSize(b.dataset.size); }); });
  // Settings: the timeline is off unless switched on here; pins show one by one unless grouped by neighbourhood
  function syncSetSegs() {
    document.querySelectorAll('#tl-seg button').forEach(function (b) { b.setAttribute('aria-pressed', (b.dataset.tl === 'on') === !!active.timeline ? 'true' : 'false'); });
    document.querySelectorAll('#hood-seg button').forEach(function (b) { b.setAttribute('aria-pressed', (b.dataset.hood === 'on') === !!store.get('hoods', false) ? 'true' : 'false'); });
  }
  document.querySelectorAll('#tl-seg button').forEach(function (b) { b.addEventListener('click', function () { setInput('timeline', b.dataset.tl === 'on'); syncSetSegs(); }); });
  document.querySelectorAll('#hood-seg button').forEach(function (b) { b.addEventListener('click', function () { store.set('hoods', b.dataset.hood === 'on'); refresh(); syncSetSegs(); }); });
  setTimeout(syncSetSegs, 0);
  function openSettings() {
    $('settings').hidden = false;
    $('code-field').hidden = !CFG.aiEndpoint || GATED;
    $('sign-out').hidden = !GATED;
    $('sign-out').textContent = PUBLIC_VIEW ? 'Family sign-in (AI guide and adding to the map)' : 'Sign out on this device';
    $('sign-out').href = PUBLIC_VIEW ? LOGIN_URL : '/logout';
    $('family-code').value = store.get('code', '');
    $('set-close').focus();
  }
  function closeSettings() { if (CFG.aiEndpoint && !GATED) store.set('code', $('family-code').value.trim()); $('settings').hidden = true; }
  $('btn-settings').onclick = openSettings;
  $('btn-settings-2').onclick = function () { if (!DESKTOP.matches) closePanel('drawer'); openSettings(); };
  $('set-close').onclick = closeSettings;
  $('settings').addEventListener('click', function (e) { if (e.target.id === 'settings') closeSettings(); });
  $('tip-ok').onclick = function () { $('tip').hidden = true; store.set('tipSeen', true); };
  $('tip-again').onclick = function () { closeSettings(); $('tip').hidden = false; };
  $('door-again').onclick = function () { store.set('doorOff', false); closeSettings(); openDoor(); };
  if (DESKTOP.matches) $('tip-text').textContent = 'Click any marker to read about it. Right-click anywhere on the map to ask about that spot.';

  $('btn-layers').onclick = function () { $('drawer').classList.contains('open') ? closePanel('drawer') : openPanel('drawer'); };
  $('drawer-close').onclick = function () { closePanel('drawer'); };
  $('sheet-close').onclick = function () { closePanel('sheet'); };
  $('reset-view').onclick = function () { map.flyToBounds(HOME, { duration: 0.8 }); if (!DESKTOP.matches) closePanel('drawer'); };
  /* Map markers take focus (Leaflet gives them role=button) but Leaflet only opens one from the keyboard when a popup is bound.
     Enter or Space on a focused marker now does what a click does, for every kind of marker. */
  document.addEventListener('keydown', function (e) {
    var t = e.target; if ((e.key !== 'Enter' && e.key !== ' ') || !t || !t.classList || !t.classList.contains('leaflet-marker-icon') || t.getAttribute('tabindex') !== '0') return;
    e.preventDefault(); t.click();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (['memorial', 'street', 'hist-modal', 'report'].some(function (id) { var el = $(id); return el && !el.hidden; })) return;   // those close themselves; the record beneath stays open
    if (!$('term').hidden) closeTerm();
    else if (picking) setPicking(false);
    else if (!$('chat-panel').hidden) closeChat();
    else if (!$('settings').hidden) closeSettings();
    else if ($('sheet').classList.contains('open')) closePanel('sheet');
    else closePanel('drawer');
  });


  /* ---------- Foundry workspace: theme, legend tab, selection header ---------- */
  function setTheme(t, keepBase) {
    var dark = t === 'dark';
    document.documentElement.classList.toggle('dark', dark); document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light'); store.set('theme', dark ? 'dark' : 'light');
    document.querySelectorAll('#themes button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.theme === (dark ? 'dark' : 'light') ? 'true' : 'false'); });
    var m = document.querySelector('meta[name=theme-color]'); if (m) m.content = dark ? '#1c2127' : '#ffffff';
    if (!keepBase && (currentBase === 'light' || currentBase === 'dark')) setBase(dark ? 'dark' : 'light');
    try { Object.keys(rings).forEach(function (id) { var r = rings[id]; if (r._base) r.setStyle({ color: lt(r._base), fillColor: lt(r._base) }); }); if (typeof drawTimeline === 'function') drawTimeline(); } catch (e) {}
  }
  document.querySelectorAll('#themes button').forEach(function (b) { b.addEventListener('click', function () { setTheme(b.dataset.theme); }); });

  function showTab(which) {
    var lg = which === 'legend';
    $('tab-layers').setAttribute('aria-selected', lg ? 'false' : 'true'); $('tab-legend').setAttribute('aria-selected', lg ? 'true' : 'false');
    $('layers-body').hidden = lg; $('legend-body').hidden = !lg; $('nc-body').hidden = true;
    if (lg) drawLegend();
  }
  $('tab-layers').onclick = function () { showTab('layers'); };
  $('tab-legend').onclick = function () { showTab('legend'); };
  function drawLegend() {
    var box = $('legend'); box.innerHTML = '';
    var row = function (color, label, n, shape, key) { return h('div', { class: 'lg' }, [key ? partGlyph(key) : h('span', { class: 'sw', style: 'background:' + color + (shape === 'ring' ? ';background:none;border:2px dashed ' + color + ';border-radius:50%' : '') }), label, n != null ? h('small', { text: String(n) }) : null]); };
    box.appendChild(h('h4', { text: 'Shown on the map' }));
    if (REGS.length) box.appendChild(h('p', { class: 'lg-in', text: inViewNames() }));
    var sum = function (by) { return Object.keys(inView).reduce(function (n, r) { return n + (by[r] || 0); }, 0); };
    var here = function (lat, lon) { return lat != null && (!REGS.length || !!inView[regionAt(lat, lon) || 'tripoli']); };
    var any = false;
    GROUPS.forEach(function (g) { var headed = false; g.parts.forEach(function (p) {
      var i = inputs[p[0]]; if (!i || !i.checked) return;
      var n = LAYERS[p[0]] ? SITES.filter(function (s) { return s.layer === p[0] && visible(s); }).length : p[0] === 'milprof' ? sum(milBy) : p[0] === 'profiles' ? AREAS.filter(function (x) { return (['landmark', 'government', 'prison'].indexOf(x.kind) >= 0 || /^wp-/.test(x.id)) && here(x.lat, x.lon); }).length : p[0] === 'reports' ? REPORTS.filter(function (x) { return x.cat !== 'remember' && here(x.lat, x.lon); }).length :
        !inView.tripoli ? 0 /* the present-day layers are mapped around Tripoli only */ : (savedData[p[0].replace(/^osm-/, '')] ? savedData[p[0].replace(/^osm-/, '')].elements.length : null);
      if (n === 0) return; any = true;
      if (!headed && g.t) { box.appendChild(h('h5', { class: 'lg-grp', text: g.t })); headed = true; }
      box.appendChild(row(partColor(p[0]), p[1] + (p[2] === 'now' ? ' (today)' : ''), n, null, p[0]));
    }); });
    if (!any) box.appendChild(h('p', { text: 'Nothing is switched on. Open the Layers tab to choose.' }));
    box.appendChild(h('h4', { text: 'How to read the pins' }));
    [['documented', 'Filled: documented'], ['testimony', 'Half tone: reported by witnesses'], ['suspected', 'Outline: suspected, not confirmed']].forEach(function (x) {
      box.appendChild(h('div', { class: 'lg' }, [h('span', { class: 'glyph g-shp v-' + x[0], html: shapeSvg('circle', '#B052B0') }), x[1]])); });
    box.appendChild(row('#738091', 'Dashed circle: how far off the position could be', null, 'ring'));
    box.appendChild(h('div', { class: 'lg' }, [h('span', { class: 'glyph g-shp', html: shapeSvg('tridown', '#BD8A0A') }), 'Inverted triangle: added by family, not verified']));
    box.appendChild(h('div', { class: 'lg' }, [h('span', { class: 'glyph g-shp', html: '<span class="hood-n">7</span>' }), 'Numbered circle: that many places in one neighbourhood']));
    if (timeYear != null) box.appendChild(h('p', { text: 'Time filter: ' + timeYear + '. Faded pins were active earlier; later ones are hidden.' }));
  }

  var curTarget = null;
  function decorateSheet() {
    var b = $('sheet-body'), t = b.querySelector('.d-title');
    if (t && !b.querySelector('.selhead')) {
      var wrap = t.parentNode, tag = b.querySelector('.tag'), c = tag ? (tag.style.getPropertyValue('--c') || '') : '';
      var kind = $('sheet-kind').textContent || '';
      var head = h('div', { class: 'selhead' }, [h('div', { class: 'ic', style: c ? '--c:' + c : '', text: curTarget && curTarget.code && !/^<svg/.test(curTarget.code) ? curTarget.code : '' }), h('div', { class: 'tt' })]);
      if (!(curTarget && curTarget.code)) head.firstChild.innerHTML = LAYER_ICON.landmark;
      if (curTarget && /^<svg/.test(curTarget.code || '')) head.firstChild.innerHTML = curTarget.code;
      var tt = head.querySelector('.tt'); tt.appendChild(t); var ar = wrap.querySelector('.d-ar'); if (ar) tt.appendChild(ar); 
      if (wrap !== b && !wrap.children.length) wrap.remove();
      b.insertBefore(head, b.firstChild);
    }
    familyNotesSection(b);
    connSection(b);
    profileSections(b);
    var old3 = b.querySelector('.st-open'); if (old3) old3.remove();
    b.querySelectorAll('.pp-connected').forEach(function (c) { c.hidden = !c.querySelector('button, .conn-row'); });
    if (curTarget && curTarget.lat != null && !curTarget.isReport && !b.querySelector('.pp-head')) {
      var t3 = curTarget, btn3 = h('div', { class: 'row-btns st-open' }, [h('button', { class: 'btn', text: 'Street-level 3D view', onclick: function () { openStreet(t3.lat, t3.lon, t3.name || ''); } })]);
      var head3 = b.querySelector('.selhead'); if (head3 && head3.nextSibling) b.insertBefore(btn3, head3.nextSibling); else b.appendChild(btn3);
    }
  }

  /* ---------- family reports: anyone with the password can add a place or a note ---------- */
  var REPORT_CATS = [
    { k: 'military', t: 'Military site', c: '#55603a' }, { k: 'checkpoint', t: 'Checkpoint', c: '#2f6b66' },
    { k: 'prison', t: 'Prison or detention', c: '#5d3f6a' }, { k: 'security', t: 'Security or police', c: '#29508f' },
    { k: 'event', t: 'Something happened here', c: '#8a1c34' }, { k: 'landmark', t: 'Landmark or building', c: '#38787a' },
    { k: 'home', t: 'Family or friends’ place', c: '#8f6bd6' }, { k: 'remember', t: 'Someone we remember', c: '#3a3f47' }, { k: 'other', t: 'Other', c: '#738091' }];
  var CAT_BY = {}; REPORT_CATS.forEach(function (c) { CAT_BY[c.k] = c; });
  var HOW = { saw: 'Saw it myself', family: 'Told by family or friends', read: 'Read or heard it', unsure: 'Not sure' };
  var REPORTS = [], reportLayer = L.layerGroup(), mine = store.get('myReports', {});
  var PIN_SVG = '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="3.2"/></svg>';
  var canReport = AI_ON;               // adding notes, photos and voice: family only
  var canRead = !!CFG.aiEndpoint;      // reading family notes: everyone on the online map
  $('hist-toggles').appendChild(toggleRow('reports', 'Family reports', 'Places and notes added by family', store.get('repOn', true), function (v) { store.set('repOn', v); if (v) reportLayer.addTo(map); else map.removeLayer(reportLayer); }));
  GROUPS.splice(0, 0, { t: 'Family reports', n: 'Places and notes added by family, not verified', parts: [['reports', 'Family reports', 'now']] });
  if (store.get('repOn', true)) reportLayer.addTo(map);
  function drawReports() {
    reportLayer.clearLayers();
    REPORTS.forEach(function (r) {
      if (r.lat == null || r.cat === 'remember') return;
      var c = (CAT_BY[r.cat] || CAT_BY.other).c;
      var m = L.marker([r.lat, r.lon], { title: r.title, keyboard: true, icon: L.divIcon({ className: '', iconSize: [24, 24], iconAnchor: [12, 12], html: '<div class="mk rep" style="--c:' + c + '">' + shapeSvg('tridown', c) + '</div>' }) });
      m.on('click', function (ev) { L.DomEvent.stop(ev); openReport(r); });
      m.on('mouseover', function () { hoverCard([r.lat, r.lon], c, '+', r.title, [['Type', (CAT_BY[r.cat] || CAT_BY.other).t], ['When', r.when], ['Added by', r.by || 'family member'], ['Status', 'Not verified']], [0, -8]); });
      m.on('mouseout', hideCard);
      m.addTo(reportLayer);
    });
  }
  function loadReports() {
    if (!canRead) return;
    relay(store.get('code', ''), { reports: true }).then(function (j) { REPORTS = (j.reports || []).sort(function (x, y) { return y.at - x.at; }); drawReports(); }).catch(function () {});
  }
  function notesFor(t) {
    if (!t) return [];
    return REPORTS.filter(function (r) { return (t.id && r.target === t.id) || (!r.target && t.lat != null && r.lat != null && map.distance([t.lat, t.lon], [r.lat, r.lon]) < 150); });
  }
  function familyNotesSection(b) {
    if (!canRead || !curTarget || curTarget.isReport) return;
    var old = b.querySelector('.fam-sec'); if (old) old.remove();
    var notes = notesFor(curTarget);
    if (!canReport && !notes.length) return; // the public sees notes that exist, never an empty "add one" box
    var list = h('div', { class: 'fam-notes' });
    notes.forEach(function (r) { list.appendChild(h('div', { class: 'fam-note' }, [h('b', { text: r.title }), h('small', { text: [r.when, (r.by || 'Family member') + ', ' + new Date(r.at).toLocaleDateString(), HOW[r.how]].filter(Boolean).join(' · ') }), h('div', { text: r.text })])); });
    if (!notes.length) list.appendChild(h('p', { class: 'd-text muted', text: 'No family notes yet. Know something about this place?' }));
    if (canReport) list.appendChild(h('button', { class: 'btn primary remember-btn', type: 'button', onclick: function () { rememberHere(); } }, [h('span', { class: 'rb-ic', html: '<svg viewBox="0 0 24 24"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11z" fill="currentColor"/></svg>' }), h('span', {}, [h('b', { text: 'I remember something here' }), h('small', { text: 'Write it, add a photo, or record your voice' })])]));
    if (canReport) list.appendChild(h('div', { class: 'row-btns' }, [h('button', { class: 'btn', text: curTarget.id ? 'Add a note about this' : 'Add something here', onclick: function () { openReportForm({ lat: curTarget.lat, lon: curTarget.lon, target: curTarget.id || '', targetName: curTarget.name || '', cat: curTarget.id ? 'event' : '' }); } })]));
    var slot = b.querySelector('.pp-slot-rep');
    var sec = h('div', { class: 'sec fam-sec' }, [h('h3', { text: slot ? 'Family reporting · unverified (' + notes.length + ')' : 'Family notes (' + notes.length + ')' }), list]);
    if (slot) { slot.appendChild(sec); return; }
    var ai = b.querySelector('.ai'); if (ai) b.insertBefore(sec, ai); else b.appendChild(sec);
  }
  function openReport(r) {
    track('open', 'report:' + r.id, r.title);
    var cat = CAT_BY[r.cat] || CAT_BY.other;
    var body = newSheet('Family report');
    markSelected(null); curTarget = { isReport: true, code: '+' };
    body.appendChild(h('div', { class: 'tags' }, [h('span', { class: 'tag', style: '--c:' + cat.c, text: cat.t }), h('span', { class: 'tag', style: '--c:#d1980b', text: 'Added by family, not verified' })]));
    body.appendChild(h('div', {}, [h('h1', { class: 'd-title', text: r.title })]));
    var dl = h('dl', { class: 'meta' });
    [['When', r.when], ['How they know', HOW[r.how]], ['Source', r.src], ['Added by', r.by || 'Family member'], ['Added on', new Date(r.at).toLocaleDateString()], ['About', r.targetName], ['Position', r.lat != null ? r.lat.toFixed(5) + ', ' + r.lon.toFixed(5) : null]]
      .forEach(function (x) { if (x[1]) { dl.appendChild(h('dt', { text: x[0] })); dl.appendChild(h('dd', { text: x[1] })); } });
    body.appendChild(dl);
    body.appendChild(h('p', { class: 'd-text', text: r.text }));
    if ((r.media || []).length) body.appendChild(mediaViewer(r.media));
    var btns = [];
    if (r.target && (BY_ID[r.target] || AREA_BY_ID[r.target])) btns.push(h('button', { class: 'btn', text: 'Open ' + (r.targetName || 'the place'), onclick: function () { if (BY_ID[r.target]) focusSite(BY_ID[r.target]); else openArea(AREA_BY_ID[r.target]); } }));
    if (mine[r.id]) btns.push(h('button', { class: 'btn', text: 'Remove my report', onclick: function () {
      relay(store.get('code', ''), { reportDelete: { id: r.id, token: mine[r.id] } }).then(function () {
        REPORTS = REPORTS.filter(function (x) { return x.id !== r.id; }); delete mine[r.id]; store.set('myReports', mine); drawReports(); closePanel('sheet'); status('Removed.', 3000);
      }).catch(function (e) { status(e.message, 4000); });
    } }));
    if (btns.length) body.appendChild(h('div', { class: 'row-btns' }, btns));
    if (r.lat != null) map.flyTo([r.lat, r.lon], Math.max(map.getZoom(), 15), { duration: 0.6 });
    openPanel('sheet');
  }
  // remember what each sheet is about, so notes can be attached to it
  var _openSite = openSite; openSite = function (s) { curTarget = { id: s.id, name: s.name, lat: s.lat, lon: s.lon, code: siteCode(s), profile: s.profile }; _openSite(s); };
  var _openArea = openArea; openArea = function (x) { var host = SITES.filter(function (s) { return s.profile === x.id; })[0]; if (host) { focusSite(host); return; } curTarget = { id: x.id, name: x.name, lat: x.lat, lon: x.lon, code: areaIcon(x) }; _openArea(x); };
  function areaIcon(x) { var m = { prison: 'detention', military: 'military', government: 'power', landmark: 'landmark', police: 'security', security: 'security' }; if (/universit|college|school/i.test(x.name)) return SITE_ICON.university; var wi = WEAPON_ICON[x.id] || (x.sym === 'sam' ? MISSILE_SVG : SYM_ICON[x.sym]); if (wi) return '<svg class="lic" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">' + wi + '</svg>'; return LAYER_ICON[m[x.kind] || 'landmark']; }
  var LINK_ICON = '<svg class="lic" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M2 9h6v6H2zM16 9h6v6h-6z"/><path d="M8 11h8v2H8z"/></svg>';
  var _openSpot = openSpot; openSpot = function (ll) { curTarget = { lat: ll.lat, lon: ll.lng, name: '' }; _openSpot(ll); };
  var _openFeature = openFeature; openFeature = function (k, el) { var lat = el.lat || (el.bounds ? (el.bounds.minlat + el.bounds.maxlat) / 2 : null), lon = el.lon || (el.bounds ? (el.bounds.minlon + el.bounds.maxlon) / 2 : null); curTarget = lat != null ? { id: 'osm-' + el.type + '-' + el.id, name: (el.tags && (el.tags['name:en'] || el.tags.name)) || '', lat: lat, lon: lon } : null; _openFeature(k, el); };
  var _openRecord = openRecord; openRecord = function (r) { curTarget = null; _openRecord(r); };
  // the AI sees family notes too (never homes), marked as unverified
  var _contextFor = contextFor; contextFor = function (o) {
    var base = _contextFor(o), ll = o.lat != null ? [o.lat, o.lon] : null, ids = (o.places || []).concat((o.areas || []).map(function (x) { return x && x.id; }));
    var notes = REPORTS.filter(function (r) { return r.cat !== 'home' && ((r.target && ids.indexOf(r.target) >= 0) || (ll && r.lat != null && map.distance(ll, [r.lat, r.lon]) < 1500)); }).slice(0, 8);
    if (!notes.length) return base;
    return (base + '\n\nFAMILY REPORTS (added by family members, NOT verified; say so if you use them)\n' + notes.map(function (r) { return '- ' + r.title + (r.when ? ' (' + r.when + ')' : '') + ': ' + r.text.slice(0, 500) + ' [' + HOW[r.how] + (r.src ? '; source: ' + r.src : '') + ']'; }).join('\n')).slice(0, 16000);
  };

  // the form
  var repState = {};
  REPORT_CATS.forEach(function (c) {
    $('rep-cats').appendChild(h('button', { type: 'button', 'data-k': c.k, 'aria-pressed': 'false', style: '--c:' + c.c, onclick: function () { pickCat(c.k); } }, [h('i'), c.t]));
  });
  function pickCat(k) { repState.cat = k; document.querySelectorAll('#rep-cats button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.k === k ? 'true' : 'false'); }); $('rep-private').hidden = k !== 'home'; }
  function openReportForm(o) {
    if (!canReport) { status(PUBLIC_VIEW ? 'Adding to the map needs family sign-in (Settings).' : 'Adding to the map works on the online version.', 5000); return; }
    repState = Object.assign({ cat: '' }, repState.keep || {}, o || {});
    if (repState.lat == null) { startPick(); return; }
    $('rep-where').innerHTML = '';
    $('rep-where').appendChild(h('span', { text: repState.targetName ? 'About: ' + repState.targetName : 'Location' }));
    $('rep-where').appendChild(h('span', { text: repState.lat.toFixed(5) + ', ' + repState.lon.toFixed(5) }));
    $('rep-by').value = store.get('repBy', '');
    pickCat(repState.cat || '');
    if (repState.title && !$('rep-name').value) $('rep-name').value = repState.title;
    if (repState.prompt && !$('rep-text').value) $('rep-text').placeholder = repState.prompt;
    $('rep-msg').textContent = '';
    $('report').hidden = false; setTimeout(function () { $('rep-name').focus(); }, 30);
  }
  function closeReportForm() { $('report').hidden = true; }
  var repPicking = false;
  function startPick() {
    closeReportForm(); repPicking = true; $('pick-banner').hidden = false; document.body.classList.add('picking');
    if (!DESKTOP.matches) { closePanel('sheet'); closePanel('drawer'); }
  }
  function stopPick() { repPicking = false; $('pick-banner').hidden = true; document.body.classList.remove('picking'); }
  map.on('click', function (e) { if (!repPicking) return; stopPick(); repState.lat = e.latlng.lat; repState.lon = e.latlng.lng; openReportForm(repState); });
  $('pick-cancel').onclick = stopPick;
  $('btn-report').onclick = function () { repState = {}; openReportForm(curTarget && $('sheet').classList.contains('open') && !curTarget.isReport ? { lat: curTarget.lat, lon: curTarget.lon, target: curTarget.id || '', targetName: curTarget.name || '' } : {}); };
  $('rep-close').onclick = closeReportForm;
  $('rep-move').onclick = function () { repState.keep = { title: $('rep-name').value }; repState.target = ''; repState.targetName = ''; startPick(); };
  $('report').addEventListener('click', function (e) { if (e.target.id === 'report') closeReportForm(); });
  $('rep-form').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!repState.cat) { $('rep-msg').textContent = 'Pick what it is first.'; return; }
    var payload = { cat: repState.cat, title: $('rep-name').value.trim(), when: $('rep-when').value.trim(), text: $('rep-text').value.trim(), how: $('rep-how').value, src: $('rep-src').value.trim(), by: $('rep-by').value.trim(), lat: repState.lat, lon: repState.lon, target: repState.target || '', targetName: repState.targetName || '' };
    if (!payload.title || !payload.text) { $('rep-msg').textContent = 'Add a title and what you know.'; return; }
    store.set('repBy', payload.by);
    $('rep-save').disabled = true; $('rep-msg').textContent = 'Saving…';
    uploadRepMedia().then(function (ms) { if (ms.length) payload.media = ms; return relay(store.get('code', ''), { report: payload }); }).then(function (j) {
      mine[j.report.id] = j.token; store.set('myReports', mine);
      REPORTS.unshift(j.report); drawReports();
      ['rep-name', 'rep-when', 'rep-text', 'rep-src'].forEach(function (id) { $(id).value = ''; }); clearRepMedia();
      closeReportForm(); repState = {};
      if (!inputs.reports.checked) inputs.reports.click();
      openReport(j.report); status('Added to the map. Thank you.', 4000);
    }).catch(function (err) { $('rep-msg').textContent = 'Could not save: ' + err.message; })
      .then(function () { $('rep-save').disabled = false; });
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if (repPicking) stopPick(); else if (!$('report').hidden) closeReportForm(); } });
  if (!canReport) $('btn-report').title = 'Adding to the map works on the online version';
  if (PUBLIC_VIEW) $('btn-report').hidden = true;


  /* ---------- street-level 3D view: MapLibre + OpenFreeMap 3D buildings over satellite, with the atlas pins ---------- */
  var ML = null, stMap = null, stOrbit = null, stMarkers = [];
  function loadMapLibre() {
    if (ML) return ML;
    ML = new Promise(function (ok, bad) {
      var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'vendor/maplibre/maplibre-gl.css'; document.head.appendChild(css);
      var s = document.createElement('script'); s.src = 'vendor/maplibre/maplibre-gl.js'; s.onload = function () { ok(window.maplibregl); }; s.onerror = function () { ML = null; bad(new Error('3D viewer could not load')); }; document.head.appendChild(s);
    });
    return ML;
  }
  function stPins(lat, lon) {
    stMarkers.forEach(function (m) { m.remove(); }); stMarkers = [];
    var ll = L.latLng(lat, lon), items = [];
    SITES.forEach(function (s) { var m = map.distance(ll, [s.lat, s.lon]); if (m < 2500) items.push({ lat: s.lat, lon: s.lon, name: s.name, c: LAYERS[s.layer].color, code: codeHtml(s.layer), go: function () { closeStreet(); focusSite(s); } }); });
    AREAS.forEach(function (x) { if (['landmark', 'government', 'prison', 'military'].indexOf(x.kind) < 0) return; var m = map.distance(ll, [x.lat, x.lon]); if (m < 1500) items.push({ lat: x.lat, lon: x.lon, name: x.name, c: x.kind === 'military' ? '#55603a' : '#6f5f45', code: '▣', go: function () { closeStreet(); openArea(x); } }); });
    REPORTS.forEach(function (r) { if (r.lat == null) return; if (map.distance(ll, [r.lat, r.lon]) < 1500) items.push({ lat: r.lat, lon: r.lon, name: r.title, c: (CAT_BY[r.cat] || CAT_BY.other).c, code: '+', go: function () { closeStreet(); openReport(r); } }); });
    items.forEach(function (it) {
      var el = h('div', { class: 'st-pin', title: it.name, style: '--c:' + it.c }, [h('i', { html: /^<svg/.test(it.code) ? it.code : esc(it.code) }), h('span', { text: it.name })]);
      el.addEventListener('click', function (e) { e.stopPropagation(); it.go(); });
      stMarkers.push(new window.maplibregl.Marker({ element: el, anchor: 'bottom-left' }).setLngLat([it.lon, it.lat]).addTo(stMap));
    });
  }
  function stGround(sat) {
    $('st-sat').setAttribute('aria-selected', sat ? 'true' : 'false'); $('st-map').setAttribute('aria-selected', sat ? 'false' : 'true');
    if (stMap && stMap.getLayer('sat')) stMap.setLayoutProperty('sat', 'visibility', sat ? 'visible' : 'none');
    store.set('stSat', sat);
  }
  function stSpin(on) {
    $('st-orbit').setAttribute('aria-pressed', on ? 'true' : 'false');
    cancelAnimationFrame(stOrbit); stOrbit = null;
    if (!on || !stMap) return;
    var last = performance.now();
    (function step(t) { stMap.setBearing(stMap.getBearing() + (t - last) * 0.006); last = t; stOrbit = requestAnimationFrame(step); })(last);
  }
  function openStreet(lat, lon, name) {
    $('street').hidden = false; $('street-title').textContent = name ? name : 'Street-level view';
    $('street-sub').textContent = lat.toFixed(5) + ', ' + lon.toFixed(5) + ' · 3D buildings from OpenStreetMap · satellite: Esri';
    $('st-photos').href = 'https://www.mapillary.com/app/?lat=' + lat + '&lng=' + lon + '&z=17';
    $('st-photos').title = 'Real street-level photos from Mapillary, where people have uploaded them';
    loadMapLibre().then(function (maplibregl) {
      if (!stMap) {
        stMap = new maplibregl.Map({ container: 'street-map', style: 'https://tiles.openfreemap.org/styles/liberty', center: [lon, lat], zoom: 17, pitch: 65, bearing: -20, maxPitch: 85, attributionControl: { compact: true } });
        stMap.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
        stMap.on('load', function () {
          var first = (stMap.getStyle().layers || []).filter(function (l) { return l.type === 'fill-extrusion' || l.type === 'symbol'; })[0];
          stMap.addSource('sat', { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 18, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' });
          stMap.addLayer({ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-opacity': 0.95 } }, first ? first.id : undefined);
          (stMap.getStyle().layers || []).forEach(function (l) { if (l.type === 'fill-extrusion') { stMap.setPaintProperty(l.id, 'fill-extrusion-opacity', 0.88); } });
          stGround(store.get('stSat', true));
        });
        ['mousedown', 'touchstart', 'wheel'].forEach(function (ev) { stMap.on(ev, function () { stSpin(false); }); });
        // If the OpenFreeMap style can't be reached, fall back to satellite + the atlas's own saved buildings, extruded.
        var fellBack = false;
        var fallback = function () {
          if (fellBack || stMap.loaded()) return; fellBack = true;
          var c = stMap.getCenter(), keys = [];
          for (var di = -1; di <= 1; di++) for (var dj = -1; dj <= 1; dj++) keys.push(Math.floor(c.lat / TILE + di) + '_' + Math.floor(c.lng / TILE + dj));
          Promise.all(keys.map(function (k) { return savedTile(k).catch(function () { return null; }); })).then(function (ts) {
            var feats = [];
            ts.forEach(function (t) { (t && t.elements || []).forEach(function (el) { var lv = parseFloat((el.tags || {})['building:levels']) || 0, ht = parseFloat((el.tags || {}).height) || 0;
              feats.push({ type: 'Feature', properties: { h: ht || (lv ? lv * 3.2 : 7) }, geometry: { type: 'Polygon', coordinates: [el.geometry.map(function (p) { return [p.lon, p.lat]; })] } }); }); });
            stMap.setStyle({ version: 8, sources: {
              sat: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 18, attribution: 'Imagery © Esri' },
              bld: { type: 'geojson', data: { type: 'FeatureCollection', features: feats }, attribution: '© OpenStreetMap contributors' } },
              layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#20262e' } }, { id: 'sat', type: 'raster', source: 'sat' },
                { id: 'bld', type: 'fill-extrusion', source: 'bld', paint: { 'fill-extrusion-color': '#d9d3c7', 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 0.88 } }] });
            stMap.once('styledata', function () { stPins(c.lat, c.lng); });
          });
        };
        stMap.on('error', function (e) { if (!stMap.loaded() && /style|fetch|Failed/i.test(String(e && e.error && e.error.message || e))) fallback(); });
        setTimeout(fallback, 8000);
      } else { stMap.resize(); stMap.jumpTo({ center: [lon, lat], zoom: 17, pitch: 65 }); }
      var place = function () { stPins(lat, lon); var here = h('div', { class: 'st-pin here' }, [h('i', { text: '●' })]); stMarkers.push(new maplibregl.Marker({ element: here }).setLngLat([lon, lat]).addTo(stMap)); };
      if (stMap.loaded()) place(); else stMap.once('load', place);
      stSpin(true);
    }).catch(function (e) { closeStreet(); status(e.message + '. Check the connection and try again.', 5000); });
  }
  function closeStreet() { stSpin(false); $('street').hidden = true; }
  $('st-close').onclick = closeStreet;
  $('st-sat').onclick = function () { stGround(true); };
  $('st-map').onclick = function () { stGround(false); };
  $('st-orbit').onclick = function () { stSpin($('st-orbit').getAttribute('aria-pressed') !== 'true'); };
  $('st-street').onclick = function () { if (!stMap) return; stSpin(false); stMap.easeTo({ zoom: 18.6, pitch: 82, duration: 1200 }); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('street').hidden) closeStreet(); });
  var StreetControl = L.Control.extend({ options: { position: 'topright' }, onAdd: function () {
    var wrap = L.DomUtil.create('div', 'leaflet-bar'), b = L.DomUtil.create('a', '', wrap);
    b.href = '#'; b.textContent = '3D'; b.title = 'Street-level 3D view here'; b.setAttribute('role', 'button'); b.style.fontSize = '13px'; b.style.fontWeight = '700';
    L.DomEvent.on(b, 'click', function (e) { L.DomEvent.stop(e); var c = map.getCenter(); openStreet(c.lat, c.lng, ''); });
    L.DomEvent.disableClickPropagation(wrap); return wrap; } });
  new StreetControl().addTo(map);


  /* ---------- connections between places (evidence-based) ---------- */
  var CONN = window.ATLAS_CONNECTIONS || [];
  var CONN_KIND = { transfer: 'Prisoner transfer', 'same-unit': 'Same unit or agency', attack: 'Attack and target', casualties: 'Where the dead and wounded went', 'same-place': 'Same place, other entry', programme: 'Same weapons programme', event: 'Same event', control: 'Who controlled it', context: 'Context', dual: 'Civilian and military use' };
  var CONN_COL = { transfer: '#a8505f', 'same-unit': '#7b6a99', attack: '#b08a2e', casualties: '#b0405c', 'same-place': '#738091', programme: '#a8743a', event: '#4a73a0', control: '#4f8a68', dual: '#3f8f8f', context: '#8a94a3' };
  function ent(id) {
    var s = BY_ID[id]; if (s) return { id: id, name: s.name, lat: s.lat, lon: s.lon, open: function () { focusSite(s); } };
    var x = AREA_BY_ID[id]; if (x) return { id: id, name: x.name, lat: x.lat, lon: x.lon, open: function () { openArea(x); map.flyTo([x.lat, x.lon], Math.max(map.getZoom(), 15), { duration: 0.8 }); } };
    return null;
  }
  function connFor(id) { return CONN.filter(function (c) { return c.a === id || c.b === id; }).map(function (c) { return { c: c, other: ent(c.a === id ? c.b : c.a) }; }).filter(function (x) { return x.other; }); }
  // While a place is selected, make every connected place visible even if its layer is off (cleared with the lines on deselect).
  function showLinkedEnd(o) {
    var s = BY_ID[o.id];
    if (s) {
      if (siteLayer.hasLayer(markers[s.id]) && map.hasLayer(siteLayer)) return;
      L.marker([s.lat, s.lon], { icon: markers[s.id].options.icon, title: s.name, zIndexOffset: 400 }).bindTooltip(s.name, { direction: 'right', offset: [9, 0], className: 'site-label' }).on('click', function () { focusSite(s); }).addTo(linkLayer);
      return;
    }
    var x = AREA_BY_ID[o.id]; if (!x) return;
    var mil = x.kind === 'military' || /^wp-/.test(x.id), drawn = ['landmark', 'government', 'prison', 'military'].indexOf(x.kind) >= 0;
    if (drawn && map.hasLayer(mil ? milGroup : profGroup)) return;
    L.marker([x.lat, x.lon], { zIndexOffset: 400, title: x.name, icon: L.divIcon({ className: '', iconSize: [24, 24], iconAnchor: [12, 12], html: (function () { var pi = profIcon(x); return '<div class="osm-ic prof' + (pi.misc ? ' misc' : '') + '" style="--c:' + pi.c + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + pi.svg + '</svg></div>'; })() }) })
      .bindTooltip(x.name, { direction: 'right', offset: [12, 0], className: 'site-label' }).on('click', function () { openArea(x); }).addTo(linkLayer);
  }
  function profileSections(b) {
    var old = b.querySelector('.prof-secs'); if (old) old.remove();
    if (!curTarget || !curTarget.profile || !AREA_BY_ID[curTarget.profile]) return;
    var x = AREA_BY_ID[curTarget.profile], box = h('div', { class: 'prof-secs' });
    [['History', x.history], ['Under Gaddafi, 1969–2011', x.era], ['Today', x.today], ['Still unclear', x.uncertain]].forEach(function (y) { if (y[1]) box.appendChild(h('div', { class: 'sec' }, [h('h3', { text: y[0] }), h('p', { class: 'd-text', text: y[1] })])); });
    if (!box.children.length) return;
    var pslot = b.querySelector('.pp-slot-prof'); if (pslot) { pslot.appendChild(box); return; }
    var anchor = b.querySelector('.conn-sec') || b.querySelector('.fam-sec') || b.querySelector('.ai'); if (anchor) b.insertBefore(box, anchor); else b.appendChild(box);
  }
  function connSection(b) {
    var old = b.querySelector('.conn-sec'); if (old) old.remove();
    if (!curTarget || !curTarget.id) return;
    var me = ent(curTarget.id), all = connFor(curTarget.id).concat(curTarget.profile ? connFor(curTarget.profile).filter(function (x) { return x.other.id !== curTarget.id; }) : []);
    var same = all.filter(function (x) { return x.c.kind === 'same-place'; }), list = all.filter(function (x) { return x.c.kind !== 'same-place'; });
    if (!all.length || !me) return;
    linkLayer.clearLayers();
    var box = h('div', { class: 'conn' });
    list.sort(function (x, y) { return (x.c.kind === 'same-place') - (y.c.kind === 'same-place') || (x.c.year || 0) - (y.c.year || 0); }).forEach(function (x) {
      var c = x.c, col = CONN_COL[c.kind] || '#738091';
      showLinkedEnd(x.other);
      if (map.distance([me.lat, me.lon], [x.other.lat, x.other.lon]) > 60) L.polyline([[me.lat, me.lon], [x.other.lat, x.other.lon]], { color: col, weight: 3, opacity: 0.85, dashArray: c.confidence === 'documented' ? null : '6 6', interactive: false }).addTo(linkLayer);
      var src = (c.sources || [])[0];
      box.appendChild(h('div', { class: 'conn-row', style: '--c:' + col }, [
        h('button', { class: 'conn-go', onclick: x.other.open }, [h('b', { text: x.other.name }), h('small', { text: (CONN_KIND[c.kind] || c.kind) + (c.year ? ' · ' + c.year : '') + (c.confidence === 'reported' ? ' · reported' : '') })]),
        h('p', { text: c.why }),
        src ? h('a', { href: src.u, target: '_blank', rel: 'noopener', text: 'Source: ' + src.t }) : null,
        h('button', { class: 'linkbtn conn-why', type: 'button', text: 'Why are these connected?', onclick: function () { connDetail(mapConnSpec(c)); } })
      ]));
    });
    if (same.length) box.appendChild(h('p', { class: 'conn-same' }, ['Also in the atlas as: '].concat(same.map(function (x, i) { return h('span', {}, [i ? ', ' : '', h('button', { class: 'linkbtn', text: x.other.name, title: x.c.why, onclick: x.other.open })]); }))));
    var cslot = b.querySelector('.pp-slot-conn');
    var sec = h('div', { class: 'sec conn-sec' }, [h('h3', { text: cslot ? (list.length ? 'Documented links (' + list.length + ')' : 'Other entries') : list.length ? 'Connections (' + list.length + ')' : 'Other entries' }), box]);
    if (cslot) { cslot.appendChild(sec); return; }
    var anchor = b.querySelector('.fam-sec') || b.querySelector('.ai'); if (anchor) b.insertBefore(sec, anchor); else b.appendChild(sec);
  }
  // network layer: every connection as a faint line
  var netLayer = L.layerGroup(), netOn = store.get('net', false);
  function drawNet() {
    netLayer.clearLayers();
    CONN.forEach(function (c) { if (c.kind === 'same-place') return; var x = ent(c.a), y = ent(c.b); if (!x || !y) return;
      L.polyline([[x.lat, x.lon], [y.lat, y.lon]], { color: CONN_COL[c.kind] || '#738091', weight: 2, opacity: 0.55, dashArray: c.confidence === 'documented' ? null : '5 6' })
        .bindTooltip(x.name + ' ↔ ' + y.name + ': ' + c.why, { sticky: true, className: 'site-label' }).on('click', function () { connDetail(mapConnSpec(c)); }).addTo(netLayer); });
  }
  $('hist-toggles').appendChild(toggleRow('net', 'Connections', 'Lines between linked places', netOn, function (v) { netOn = v; store.set('net', v); if (v) { drawNet(); netLayer.addTo(map); } else map.removeLayer(netLayer); }));
  GROUPS.push({ t: 'Connections', n: 'Transfers, units, attacks, where the dead were taken', parts: [['net', 'All connections', 'then']] });
  if (netOn) setTimeout(function () { drawNet(); netLayer.addTo(map); }, 0);
  // the AI sees them too
  var _ctx2 = contextFor; contextFor = function (o) {
    var base = _ctx2(o), ids = (o.places || []).concat((o.areas || []).map(function (x) { return x && x.id; })).filter(Boolean), seen = {}, lines = [];
    ids.forEach(function (id) { connFor(id).forEach(function (x) { var k = x.c.a + x.c.b + x.c.kind; if (seen[k]) return; seen[k] = 1; lines.push('- ' + (ent(id) || {}).name + ' ↔ ' + x.other.name + ' (' + (CONN_KIND[x.c.kind] || x.c.kind) + (x.c.year ? ', ' + x.c.year : '') + ', ' + x.c.confidence + '): ' + x.c.why); }); });
    return lines.length ? (base + '\n\nCONNECTIONS\n' + lines.slice(0, 20).join('\n')).slice(0, 17000) : base;
  };


  /* ---------- In memory: numbers, ranges and names, each with its source ---------- */
  var MEM = window.ATLAS_MEMORIAL || { items: [], names: [] };
  function fmtN(n) { return n == null ? '' : Number(n).toLocaleString('en-US'); }
  function rangeText(it) { if (it.low != null && it.high != null && it.low !== it.high) return fmtN(it.low) + '–' + fmtN(it.high); return fmtN(it.best != null ? it.best : (it.high != null ? it.high : it.low)); }
  function memBars(items, label) {
    if (!items.length) return null;
    var max = Math.max.apply(null, items.map(function (it) { return it.high || it.best || it.low || 0; })) || 1;
    var rows = items.map(function (it) {
      var lo = it.low != null ? it.low : (it.best || it.high), hi = it.high != null ? it.high : (it.best || it.low), best = it.best != null ? it.best : hi;
      var pct = function (v) { return (100 * v / max).toFixed(2) + '%'; };
      var src = (it.sources || [])[0];
      var tip = it.note + (src ? '\nSource: ' + src.t : '');
      return h('div', { class: 'mb-row', title: tip, tabindex: '0', 'aria-label': it.label + ': ' + rangeText(it) + ' ' + it.unit + '. ' + it.note }, [
        h('div', { class: 'mb-lab' }, [h('b', { text: it.label }), h('small', { text: [it.year, it.place].filter(Boolean).join(' · ') })]),
        h('div', { class: 'mb-track' }, [
          h('span', { class: 'mb-bar', style: 'width:' + pct(best) }),
          lo !== hi ? h('span', { class: 'mb-range', style: 'left:' + pct(lo) + ';width:calc(' + pct(hi) + ' - ' + pct(lo) + ')' }) : null
        ]),
        h('div', { class: 'mb-val', text: rangeText(it) })
      ]);
    });
    return h('figure', { class: 'mem-fig' }, [h('figcaption', { text: label }), h('div', { class: 'mb' }, rows),
      h('p', { class: 'mem-note', text: 'Bars show the most-cited figure; the lighter band is the range between sources. Hover or tap a row for who counted.' })]);
  }
  function renderMemorial() {
    var b = $('mem-body'); b.innerHTML = '';
    b.appendChild(h('p', { class: 'mem-dedication', text: 'For the people of Tripoli and of all Libya who were killed, executed, or taken and never came home.' }));
    var lines = (MEM.lines || []);
    if (lines.length) b.appendChild(h('ul', { class: 'mem-lines' }, lines.map(function (l) { return h('li', {}, [h('span', { class: 'ml-n', text: l.n }), h('span', { class: 'ml-t', text: l.t })]); })));
    b.appendChild(h('p', { class: 'mem-rest', text: 'And countless thousands more, if not orders of magnitude more, whose names we may never know.' }));
    var counted = lines.filter(function (l) { return l.count; });
    if (counted.length) {
      var total = counted.reduce(function (s, l) { return s + l.count; }, 0);
      var cv = h('canvas', { class: 'mem-dots', role: 'img', 'aria-label': 'One dot for each of about ' + total.toLocaleString('en-US') + ' people counted above, followed by fainter dots for the many more never counted' });
      var tip = h('div', { class: 'mem-dot-tip', hidden: '' });
      b.appendChild(h('figure', { class: 'mem-dotfig' }, [h('div', { class: 'mem-dotwrap' }, [cv, tip]),
        h('figcaption', { text: 'Each solid dot is one person in the counts above, about ' + total.toLocaleString('en-US') + ' in all. The fading dots after them stand for the people never counted; their number is not known.' })]));
      setTimeout(function () { drawDots(cv, tip, counted); }, 30);
    }
    var fam = REPORTS.filter(function (r) { return r.cat === 'remember'; });
    var names = (MEM.names || []).map(function (n) { return { name: n.name, what: n.what, site: n.site }; }).concat(fam.map(function (r) { return { name: r.title, what: [r.when, r.text].filter(Boolean).join(' · '), by: r.by || 'family' }; }));
    if (names.length) {
      b.appendChild(h('h3', { class: 'mem-h', text: 'We remember' }));
      b.appendChild(h('ul', { class: 'mem-names' }, names.map(function (n) {
        var site = n.site && BY_ID[n.site];
        return h('li', {}, [h('b', { text: n.name }), n.what ? h('span', { text: ' ' + n.what }) : null, n.by ? h('small', { text: ' Added by ' + n.by + '.' }) : null, site ? h('button', { class: 'linkbtn', text: 'Where', onclick: function () { closeMemorial(); focusSite(site); } }) : null]);
      })));
    }
    if (canReport) b.appendChild(h('div', { class: 'row-btns' }, [h('button', { class: 'btn', text: 'Remember someone', onclick: function () {
      closeMemorial(); openReportForm({ lat: 32.8925, lon: 13.1802, target: 'memorial', targetName: 'In memory', cat: 'remember' });
      $('rep-name').placeholder = 'Their name'; $('rep-text').placeholder = 'Who they were, and what happened to them.'; } })]));
  }
  function drawDots(cv, tip, groups) {
    var W = cv.parentNode.clientWidth, D = W < 500 ? 4 : 5, G = 2, S = D + G, cols = Math.floor(W / S), ghosts = 9000;
    var total = groups.reduce(function (s, l) { return s + l.count; }, 0), n = total + ghosts, rows = Math.ceil(n / cols);
    var dpr = window.devicePixelRatio || 1; cv.width = cols * S * dpr; cv.height = rows * S * dpr; cv.style.width = cols * S + 'px'; cv.style.height = rows * S + 'px';
    var c = cv.getContext('2d'); c.scale(dpr, dpr);
    var ink = getComputedStyle(document.documentElement).getPropertyValue('--mem').trim() || '#8a2846';
    var ranges = [], i = 0;
    groups.forEach(function (g) { ranges.push([i, i + g.count, g]); i += g.count; });
    var draw = function (hi) {
      c.clearRect(0, 0, cols * S, rows * S);
      for (var k = 0; k < n; k++) {
        var x = (k % cols) * S + D / 2, y = Math.floor(k / cols) * S + D / 2;
        if (k < total) { var r = ranges.filter(function (q) { return k >= q[0] && k < q[1]; })[0]; c.globalAlpha = hi && r !== hi ? 0.28 : 1; c.fillStyle = ink; }
        else { c.globalAlpha = Math.max(0.05, 0.42 * (1 - (k - total) / ghosts)); c.fillStyle = ink; }
        c.beginPath(); c.arc(x, y, D / 2, 0, 6.2832); c.fill();
      }
      c.globalAlpha = 1;
    };
    draw(null);
    var at = function (ev) { var rc = cv.getBoundingClientRect(), k = Math.floor((ev.clientY - rc.top) / S) * cols + Math.floor((ev.clientX - rc.left) / S); return k; };
    var show = function (ev) {
      var k = at(ev), r = ranges.filter(function (q) { return k >= q[0] && k < q[1]; })[0];
      if (r) { draw(r); tip.hidden = false; tip.textContent = r[2].n + ' ' + r[2].t; }
      else if (k >= total && k < n) { draw(null); tip.hidden = false; tip.textContent = 'The uncounted: people killed or disappeared whose deaths were never recorded.'; }
      else { draw(null); tip.hidden = true; }
      var rc = cv.getBoundingClientRect(); tip.style.left = Math.min(ev.clientX - rc.left + 12, rc.width - 260) + 'px'; tip.style.top = (ev.clientY - rc.top + 14) + 'px';
    };
    cv.addEventListener('mousemove', show); cv.addEventListener('click', show);
    cv.addEventListener('mouseleave', function () { draw(null); tip.hidden = true; });
  }
  function openMemorial() { renderMemorial(); $('memorial').hidden = false; $('mem-close').focus(); }
  function closeMemorial() { $('memorial').hidden = true; }
  $('btn-memorial').onclick = openMemorial;
  $('mem-close').onclick = closeMemorial;
  $('memorial').addEventListener('click', function (e) { if (e.target.id === 'memorial') closeMemorial(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('memorial').hidden) closeMemorial(); });

  /* ---------- start ---------- */
  setSize(store.get('size', 'normal'));
  setBase(store.get('base2', document.documentElement.classList.contains('dark') ? 'dark' : 'light'));
  refresh();
  refreshOSM();
  hud(map.getCenter());
  if (DESKTOP.matches && store.get('drawerOpen', false)) openPanel('drawer');
  maybeWelcome();
  setTheme(store.get('theme', 'light'), true);
  loadReports();
  var code = store.get('code', '');
  if (AI_ON && code) relay(code, { status: true }).catch(function () {});
  // Small API for unknown.js (Intelligence network view).

  /* ---------- the note behind a connection (written by Claude Sonnet, shown on click) ---------- */
  var notesLoading = null;
  function loadNotes() {
    if (window.ATLAS_CONN_NOTES) return Promise.resolve(window.ATLAS_CONN_NOTES);
    if (notesLoading) return notesLoading;
    notesLoading = new Promise(function (ok) { var sc = document.createElement('script'); sc.src = 'data/connection-notes.js'; sc.onload = function () { ok(window.ATLAS_CONN_NOTES || {}); }; sc.onerror = function () { ok({}); }; document.head.appendChild(sc); });
    return notesLoading;
  }
  var STRENGTH = { direct: ['Stated outright', 'A source says this directly.'], reported: ['Reported', 'A source reports it second-hand or from testimony.'], inferred: ['Follows from the facts', 'Nobody states it, but the facts point to it.'], weak: ['Thin evidence', 'The two are mentioned together, little more.'], doubtful: ['Not supported', 'The sources do not back this link.'] };
  function mapConnSpec(c) {
    var x = ent(c.a), y = ent(c.b);
    return { key: 'm:' + c.a + '|' + c.b + '|' + c.kind, kicker: CONN_KIND[c.kind] || 'Connection', ends: [x, y], year: c.year, level: c.confidence === 'documented' ? 'Documented' : 'Reported, not confirmed', why: [c.why], sources: c.sources || [], color: CONN_COL[c.kind] };
  }
  // spec: { key, kicker, ends:[{name, open, pic?}, {…}], year, level, why:[…], sources:[{t,u}], docs:[{t,u,d,r}], color }
  /* Connection timelines are written by a model and a few come out of order. Each item carries its own written date ("when"),
     so sort by that: year, then month, then day where given. Items with no year go last; ties keep the written order. */
  function whenKey(w) {
    w = String(w || ''); var y = w.match(/\b(1[89]\d\d|20[0-2]\d)(?:s\b|\b)/); if (!y) return null;
    var mo = -1; MONTHS.forEach(function (m, i) { if (mo < 0 && new RegExp('\\b' + m.slice(0, 3), 'i').test(w)) mo = i; });
    var d = mo >= 0 ? w.match(/\b([0-3]?\d)\b(?!\d)/) : null;
    return +y[1] * 10000 + (mo + 1) * 100 + (d && +d[1] <= 31 ? +d[1] : 0);
  }
  function timelineOrder(items) {
    if (!Array.isArray(items)) return [];
    var prev = 0;   // an item with no readable date stays behind the dated item it was written after
    return items.map(function (t, i) { var k = whenKey(t.when); if (k == null || (k % 10000 === 0 && Math.floor(prev / 10000) === k / 10000)) k = prev; else prev = k; return { t: t, i: i, k: k }; })   // a bare year written after a dated month of the same year stays there
      .sort(function (a, b) { return a.k - b.k || a.i - b.i; })
      .map(function (x) { return x.t; });
  }
  /* Display only; the stored notes are not changed. A few notes begin a line with a leftover of the model's tool-call wrapper
     ('\n<parameter name="0">', '">'), and four lists arrived as one line of JSON text. */
  var NOTE_STRAY = /^(?:\s*<\/?(?:antml:)?(?:parameter|invoke)\b[^>]*>)+\s*|^">\s*/;
  function noteText(t) { t = String(t == null ? '' : t); var cut = /^">/.test(t); t = t.replace(NOTE_STRAY, ''); if (cut) t = t.replace(/"$/, ''); return /[A-Za-z0-9\u0600-\u06FF]/.test(t) ? t : ''; }
  function noteItems(a) { var out = []; (Array.isArray(a) ? a : []).forEach(function (t) { t = noteText(t); (/^\["[\s\S]*"\]$/.test(t) ? t.slice(2, -2).split('","') : [t]).forEach(function (x) { if (x) out.push(x); }); }); return out; }
  /* Notes written before an Intelligence entry was renamed, for links that still exist and have no newer note. Evidence for each:
     scripts/place_aliases.py ALIAS ('french embassy tripoli' -> bt-1980-embassies; 'tarabulus army barracks east' -> npic-umm-aitiqah-ecm-site-and-tarabulus-army-);
     the note quotes the same documents the link lists today. */
  var NOTE_KEY_WAS = { 'u:gafsa|map:bt-1980-embassies': 'u:french embassy tripoli|gafsa', 'u:map:npic-umm-aitiqah-ecm-site-and-tarabulus-army-|palmaria sp howitzer': 'u:palmaria sp howitzer|tarabulus army barracks east' };
  function connDetail(spec) {
    var body = newSheet('Connection'); markSelected(null); curTarget = { isReport: true, code: LINK_ICON };
    var a = spec.ends[0] || { name: '?' }, b = spec.ends[1] || { name: '?' };
    ppHead(body, { icon: h('span', { class: 'glyph circle', style: 'background:#738091' }, [h('span', { html: LINK_ICON })]), title: a.name + ' ↔ ' + b.name, type: 'Connection' + (spec.kicker ? ' · ' + spec.kicker : '') });
    if (a.pic || b.pic) body.appendChild(h('div', { class: 'cn-pair' }, [h('span', { html: a.pic || '' }), h('i', { text: '↔' }), h('span', { html: b.pic || '' })]));
    var slot = h('div', { class: 'cn-slot pp-sec' });
    ppStatus(body, [ppField('Link', spec.kicker), ppField('Year', spec.year, { empty: 'Not dated' }), ppField('Basis', /^documented/i.test(spec.level || '') ? ppPill('Confirmed') : /^reported/i.test(spec.level || '') ? ppPill('Reported', 'rep') : spec.level)]);
    body.appendChild(slot);
    var goes = h('div', { class: 'row-btns' }, [a.open ? h('button', { class: 'btn', type: 'button', text: 'Go to ' + (a.name.length > 26 ? a.name.slice(0, 24) + '…' : a.name), onclick: a.open }) : null, b.open ? h('button', { class: 'btn', type: 'button', text: 'Go to ' + (b.name.length > 26 ? b.name.slice(0, 24) + '…' : b.name), onclick: b.open }) : null]);
    slot.appendChild(h('p', { class: 'd-text cn-wait', text: 'Reading the sources…' }));
    function list(items) { return h('ul', { class: 'cn-list' }, items.map(function (t) { return h('li', { text: t }); })); }
    function fill(note) {
      slot.innerHTML = '';
      if (note) {
        var st = STRENGTH[note.strength] || ['', ''];
        if (note.flag === 'same-entity') slot.appendChild(h('p', { class: 'cn-flag', text: 'These two may be the same ' + (spec.same || 'thing') + ' under different spellings.' }));
        if (note.flag === 'unsupported') slot.appendChild(h('p', { class: 'cn-flag', text: 'The sources do not clearly support this link. Treat it as a lead, not a fact.' }));
        slot.appendChild(h('p', { class: 'brief', text: noteText(note.headline) }));
        slot.appendChild(h('div', { class: 'cn-strength s-' + note.strength }, [h('b', { text: st[0] }), h('small', { text: st[1] })]));
        slot.appendChild(h('p', { class: 'd-text', text: noteText(note.explanation) }));
        if (noteItems(note.established).length) slot.appendChild(section('What the sources show', [list(noteItems(note.established))]));
        if (noteItems(note.not_established).length) slot.appendChild(section('What they do not show', [list(noteItems(note.not_established))]));
        if (Array.isArray(note.timeline) && note.timeline.length) slot.appendChild(section('Timeline', [h('ol', { class: 'cn-tl' }, timelineOrder(note.timeline).map(function (t) { return h('li', {}, [h('b', { text: t.when }), h('span', { text: ' ' + t.what })]); }))]));
        if ((note.quotes || []).length) slot.appendChild(section('In their words', note.quotes.map(function (q) { return h('blockquote', { class: 'cn-quote' }, [h('p', { text: '“' + q.text + '”' }), q.doc ? h('small', { text: q.doc.t }) : null]); })));
        if (noteText(note.context)) slot.appendChild(section('Background', [h('p', { class: 'd-text', text: noteText(note.context) }), h('small', { class: 'cn-aside', text: 'General background, not evidence for this link.' })]));
        if (noteText(note.open_question)) slot.appendChild(section('Still open', [h('p', { class: 'd-text', text: noteText(note.open_question) })]));
      } else {
        slot.appendChild(h('p', { class: 'brief', text: (spec.why || [])[0] || '' }));
        (spec.why || []).slice(1, 4).forEach(function (w) { slot.appendChild(h('p', { class: 'd-text', text: w })); });
        slot.appendChild(h('p', { class: 'cn-aside', text: 'A fuller written explanation for this connection is not available yet.' }));
      }
      if (note && (spec.why || []).length) slot.appendChild(section('As recorded', (spec.why || []).slice(0, 4).map(function (w) { return h('p', { class: 'd-text', text: w }); })));
      var srcs = (spec.sources || []).map(function (s) { return h('li', {}, [h('a', { href: s.u, target: '_blank', rel: 'noopener', text: s.t })]); });
      (spec.docs || []).forEach(function (d) { srcs.push(h('li', {}, [h('a', { href: d.u, target: '_blank', rel: 'noopener', text: d.t }), d.d ? h('small', { text: ' ' + String(d.d).slice(0, 10) }) : null, d.r ? h('button', { class: 'linkish', type: 'button', text: 'Open in archive', onclick: function () { API.openRecordById(d.r); } }) : null])); });
      if (srcs.length) slot.appendChild(section('Sources', [pubNote(spec.sources), h('ol', { class: 'srcs' }, srcs)]));
      slot.appendChild(goes);
      slot.appendChild(h('p', { class: 'cn-aside', text: note ? 'Explained by Claude Sonnet from the documents above. It can make mistakes; check the sources.' : '' }));
    }
    openPanel('sheet');
    loadNotes().then(function (N) { fill(N[spec.key] || N[NOTE_KEY_WAS[spec.key]]); });
  }

  /* ---------- focus mode: when a place is selected, fade everything not linked to it ---------- */
  function applyFocus() {
    var keep = null;
    if (selected && BY_ID[selected]) { keep = {}; keep[selected] = 1; linksFor(selected).forEach(function (x) { keep[x.other.id] = 1; }); }
    if (storyOn && storyOn.cur) { keep = {}; keep[storyOn.cur] = 1; }
    document.body.classList.toggle('focusing', !!keep);
    SITES.forEach(function (s) {
      var m = markers[s.id]; if (!siteLayer.hasLayer(m)) return;
      var base = timeYear == null || activeAt(s, timeYear) ? 1 : 0.3;
      var dim = !!(keep && !keep[s.id]), el = m.getElement(); m.setOpacity(dim ? Math.min(base, 0.5) : base); if (el) el.classList.toggle('dim', dim);
    });
  }

  /* ---------- guided stories ---------- */
  var STORIES = window.ATLAS_STORIES || [], storyOn = null, storyCard = null;
  function storyStop(i) {
    var st = storyOn.story, ids = st.stops.filter(function (id) { return BY_ID[id]; });
    i = Math.max(0, Math.min(ids.length, i)); storyOn.i = i;
    if (!storyCard) { storyCard = h('section', { class: 'story-card', 'aria-live': 'polite' }); document.body.appendChild(storyCard); }
    storyCard.innerHTML = ''; storyCard.hidden = false; document.body.classList.add('story-open');
    closePanel('sheet'); if (!$('chat-panel').hidden) closeChat();
    var head = h('div', { class: 'sc-head' }, [h('div', {}, [h('b', { text: st.title }), h('small', { text: i === 0 ? st.years : 'Stop ' + i + ' of ' + ids.length })]), h('button', { class: 'btn ghost', text: 'End', onclick: endStory })]);
    storyCard.appendChild(head);
    if (i === 0) {
      storyOn.cur = null;
      storyCard.appendChild(h('p', { class: 'sc-lead', text: st.lead }));
      storyCard.appendChild(h('div', { class: 'sc-btns' }, [h('button', { class: 'btn primary', text: 'Start', onclick: function () { storyStop(1); } })]));
      var b = L.latLngBounds(ids.map(function (id) { return [BY_ID[id].lat, BY_ID[id].lon]; })); map.flyToBounds(b.pad(0.2), { duration: 0.8, maxZoom: 14, paddingTopLeft: [20, 20], paddingBottomRight: [20, (storyCard.getBoundingClientRect().height || 200) + (DESKTOP.matches ? 220 : 80)] });
      markSelected(null); applyFocus(); return;
    }
    var s = BY_ID[ids[i - 1]], lay = LAYERS[s.layer];
    ensureVisible(s); storyOn.cur = s.id; markSelected(s.id);
    var z = Math.max(14, Math.min(16, map.getZoom() < 14 ? 15 : map.getZoom()));
    map.flyTo(aimStory(s.lat, s.lon, z), z, { duration: 1.1 });
    storyCard.appendChild(h('div', { class: 'sc-place' }, [glyph(s.layer), h('div', {}, [h('b', { text: s.name }), h('small', { text: s.period + ' · ' + (LEVELS[s.level] || '') })])]));
    storyCard.appendChild(h('p', { class: 'sc-lead', text: s.relevance }));
    storyCard.appendChild(h('div', { class: 'sc-btns' }, [
      h('button', { class: 'btn', text: 'Back', onclick: function () { storyStop(i - 1); } }),
      h('button', { class: 'btn ghost', text: 'Read more', onclick: function () { var keep = storyOn; endStory(); focusSite(s); } }),
      i < ids.length ? h('button', { class: 'btn primary', text: 'Next', onclick: function () { storyStop(i + 1); } }) : h('button', { class: 'btn primary', text: 'Finish', onclick: endStory })
    ]));
    applyFocus();
  }
  function aimStory(lat, lon, z) {
    var ch = storyCard ? storyCard.getBoundingClientRect().height || 240 : 240;
    return map.unproject(map.project([lat, lon], z).add([0, ch / 2 + (DESKTOP.matches ? 60 : 10)]), z);
  }
  function startStory(id) { var st = STORIES.filter(function (x) { return x.id === id; })[0]; if (!st) return; track('story', 'story:' + id, st.title || st.name); storyOn = { story: st, i: 0 }; clearHoodHide(); syncHoods(); storyStop(0); }
  function endStory() { storyOn = null; setTimeout(function () { clearHoodHide(); syncHoods(); }, 0); if (storyCard) storyCard.hidden = true; document.body.classList.remove('story-open'); markSelected(null); applyFocus(); }

  /* ---------- pick a year: show only that year, with a short "this year in Tripoli" card ---------- */
  var yearCard = null;
  function showYear(y) {
    stopPlay(); timeYear = null; timeRange = [y, y]; refresh();
    if (!yearCard) { yearCard = h('section', { class: 'story-card year-card' }); document.body.appendChild(yearCard); }
    yearCard.innerHTML = ''; yearCard.hidden = false; document.body.classList.add('story-open');
    var happened = SITES.filter(function (s) { return s.y0 === y || (s.y1 === y && s.y0 !== y && s.layer !== 'detention' && s.layer !== 'power' && s.layer !== 'military' && s.layer !== 'landmark'); });
    var open = SITES.filter(function (s) { var r = span(s); return happened.indexOf(s) < 0 && r[0] <= y && r[1] >= y && s.y0 != null; });
    var slider = h('input', { type: 'range', min: '1969', max: '2011', value: String(y), 'aria-label': 'Year', oninput: function () { yl.textContent = slider.value; }, onchange: function () { showYear(+slider.value); } });
    var yl = h('b', { class: 'yc-year', text: String(y) });
    yearCard.appendChild(h('div', { class: 'sc-head' }, [h('div', {}, [h('small', { text: 'Tripoli in' }), yl]), h('button', { class: 'btn ghost', text: 'Show all years', onclick: endYear })]));
    yearCard.appendChild(h('div', { class: 'yc-slide' }, [h('button', { class: 'btn', text: '‹', 'aria-label': 'Year before', onclick: function () { if (y > 1969) showYear(y - 1); } }), slider, h('button', { class: 'btn', text: '›', 'aria-label': 'Year after', onclick: function () { if (y < 2011) showYear(y + 1); } })]));
    var list = h('div', { class: 'yc-list' });
    if (happened.length) { list.appendChild(h('h4', { text: 'What happened' })); happened.forEach(function (s) { list.appendChild(h('button', { onclick: function () { focusSite(s); } }, [glyph(s.layer), h('span', { text: s.name })])); }); }
    else list.appendChild(h('p', { class: 'd-text', text: 'No dated events on the map for ' + y + '. The places below were in use.' }));
    if (open.length) list.appendChild(h('p', { class: 'yc-open', text: 'Also in use: ' + open.map(function (s) { return s.name; }).join(' · ') }));
    yearCard.appendChild(list);
    var b = (happened.length ? happened : open).filter(function (s) { return s.lat; });
    if (b.length) map.flyToBounds(L.latLngBounds(b.map(function (s) { return [s.lat, s.lon]; })).pad(0.3), { duration: 0.8, maxZoom: 14, paddingTopLeft: [20, 20], paddingBottomRight: [20, (yearCard.getBoundingClientRect().height || 300) + (DESKTOP.matches ? 220 : 80)] });
  }
  function endYear() { if (yearCard) yearCard.hidden = true; document.body.classList.remove('story-open'); timeRange = null; refresh(); }

  /* ---------- front door: four plain choices on first visit, with "don't show again" ---------- */
  function doorChoice(icon, title, sub, go) { return h('button', { class: 'door-choice', onclick: go }, [h('span', { class: 'dc-ic', html: icon }), h('span', {}, [h('b', { text: title }), h('small', { text: sub })])]); }
  var IC = {
    walk: '<svg viewBox="0 0 24 24"><path d="M4 18c3-6 6 2 9-4s5-6 7-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="4" cy="18" r="2"/><circle cx="20" cy="6" r="2"/></svg>',
    find: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M15 15l5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    year: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="2"/></svg>',
    home: '<svg viewBox="0 0 24 24"><path d="M12 3 2 11h3v9h5v-6h4v6h5v-9h3z"/></svg>',
    ask: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'
  };
  var door = null;
  function closeDoor(thenTip) {
    if (!door) return; door.hidden = true;
    var cb = door.querySelector('#door-off'); if (cb && cb.checked) store.set('doorOff', true);
    if (thenTip) showTipNow();
    setTimeout(onThisDay, 1200);
  }
  function doorMain() {
    var box = door.querySelector('.door-box'); box.innerHTML = '';
    box.appendChild(h('div', { class: 'door-head' }, [h('h2', { text: 'Tripoli under Gaddafi, 1969–2011' }), h('p', { text: 'Places, events and documents, gathered for the family. Where would you like to start?' }),
      h('p', { class: 'door-note' }, [h('b', { text: 'Developer’s note. ' }), document.createTextNode('Dear user, places inside Tripoli are mapped to their own sites. Outside Tripoli an entry is on the map only where its place is known or estimated; entries whose documents name the town but not the site are in the Intelligence view.')])]));
    box.appendChild(h('div', { class: 'door-grid' }, [
      doorChoice(IC.walk, 'Walk me through it', 'Short guided stories, one place at a time', doorStories),
      doorChoice(IC.find, 'Find a place I knew', 'A street, school, prison or neighbourhood', function () { closeDoor(); openTerm(''); }),
      doorChoice(IC.year, 'Pick a year', 'See only what happened that year', function () { closeDoor(); showYear(1986); }),
      doorChoice(IC.home, 'Where did you live?', 'Mark your old home and see what happened nearby', function () { closeDoor(); pickHome(); }),
      doorChoice(IC.ask, 'Ask a question', 'In your own words, English or Arabic', function () { closeDoor(); if (!AI_ON && PUBLIC_VIEW) { location.href = LOGIN_URL; return; } openChat(); setTimeout(function () { $('chat-input').focus(); }, 60); })
    ]));
    box.appendChild(h('div', { class: 'door-foot' }, [
      h('label', { class: 'door-off' }, [h('input', { type: 'checkbox', id: 'door-off' }), ' Don’t show this again']),
      h('button', { class: 'btn ghost', text: 'Just show me the map', onclick: function () { closeDoor(true); } })
    ]));
  }
  function doorStories() {
    var box = door.querySelector('.door-box'), off = box.querySelector('#door-off'), keep = off && off.checked; box.innerHTML = '';
    box.appendChild(h('div', { class: 'door-head' }, [h('h2', { text: 'Choose a story' }), h('p', { text: 'Each takes a few minutes. The map moves to each place; tap Next to go on.' })]));
    box.appendChild(h('div', { class: 'door-grid one' }, STORIES.map(function (st) {
      return h('button', { class: 'door-choice', onclick: function () { closeDoor(); startStory(st.id); } }, [h('span', {}, [h('b', { text: st.title }), h('small', { text: st.years + ' · ' + st.lead })])]);
    })));
    var cb = h('input', { type: 'checkbox', id: 'door-off' }); cb.checked = !!keep;
    box.appendChild(h('div', { class: 'door-foot' }, [h('label', { class: 'door-off' }, [cb, ' Don’t show this again']), h('button', { class: 'btn ghost', text: 'Back', onclick: doorMain })]));
  }
  /* ---------- start screen (owner, 4 Dec 2026): three ways in, nothing else. Visitor reads; Survivor signs in with the family
     password to add and to ask; Admin is recognised by an enrolled device (admin.js) and goes to the owner's board. Shown once
     per browser session; the older guided choices stay behind "Guided start". ---------- */
  var gate = null;
  function closeGate(role) { if (gate) gate.hidden = true; if (role) session.set('gate', role); document.body.classList.remove('gate-on'); showTipNow(); }
  function openGate() {
    if (!gate) { gate = h('div', { class: 'gate', id: 'gate', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Select access' }); document.body.appendChild(gate); }
    var ADM = window.ATLAS_ADMIN, stat = h('p', { class: 'gate-stat', 'aria-live': 'polite' }), enrol = h('form', { class: 'gate-enrol', hidden: '' });
    function row(n, name, sub, go, id) { return h('li', {}, [h('button', { type: 'button', id: id, onclick: go }, [h('span', { class: 'gn', text: n }), h('span', { class: 'gt' }, [h('b', { text: name }), h('small', { text: sub })]), h('span', { class: 'ga', 'aria-hidden': 'true', text: '→' })])]); }
    function say(t, bad) { stat.textContent = t; stat.classList.toggle('bad', !!bad); }
    function board() { say('Recognised. Opening the board…'); location.href = (ADM && ADM.board) || 'stats.html'; }
    function admin() {
      enrol.hidden = true;
      if (!ADM) { location.href = 'stats.html'; return; }
      say('Checking this device…');
      ADM.signIn().then(function (r) {
        if (r.ok) return board();
        if (r.why === 'locked') return say('Too many wrong tries. Wait 15 minutes.', true);
        say(r.why === 'none' ? 'No device is enrolled yet.' : r.why === 'unsupported' ? 'This browser cannot hold a passkey.' : 'This device was not recognised.', true);
        enrol.hidden = false; var i = enrol.querySelector('input'); if (i && r.why !== 'unsupported') i.focus();
      });
    }
    enrol.appendChild(h('label', { for: 'gate-code', text: 'Enrol this device with the owner password' }));
    enrol.appendChild(h('div', { class: 'gate-row' }, [h('input', { type: 'password', id: 'gate-code', autocomplete: 'current-password', placeholder: 'Owner password' }), h('button', { type: 'submit', class: 'btn primary', text: 'Enrol' })]));
    enrol.appendChild(h('a', { href: 'stats.html', text: 'Open the board with the password only' }));
    enrol.addEventListener('submit', function (e) {
      e.preventDefault(); var v = enrol.querySelector('input').value.trim(); if (!v || !ADM) return;
      say('Follow your device’s prompt…');
      ADM.enrol(v).then(board).catch(function (er) { say(er && er.code === 401 ? 'That owner password is not right.' : er && er.code === 429 ? 'Too many wrong tries. Wait 15 minutes.' : 'This device was not enrolled' + (er && er.message && !er.code ? ' (' + er.message + ').' : '.'), true); });
    });
    gate.textContent = '';
    gate.appendChild(h('div', { class: 'gate-box' }, [
      h('div', { class: 'gate-top' }, [h('span', { class: 'gate-mark', 'aria-hidden': 'true' }), h('b', { text: 'Tripoli: Open Source' }), h('span', { text: 'Libya 1969–2011' })]),
      h('h1', { text: 'Select access' }),
      h('ol', { class: 'gate-list' }, [
        row('01', 'Visitor', 'Read the map and the archive.', function () { closeGate('visitor'); }, 'gate-visitor'),
        row('02', 'Survivor', FAMILY && GATED ? 'Signed in. Add what you remember; ask the guide.' : 'Survivors and family. Sign in to add what you remember.', function () { if (FAMILY) return closeGate('survivor'); session.set('gate', 'survivor'); location.href = LOGIN_URL; }, 'gate-survivor'),
        row('03', 'Admin', 'Owner only. Recognised by this device.', admin, 'gate-admin')]),
      stat, enrol,
      h('div', { class: 'gate-foot' }, [h('span', { text: 'Public record · Read-only unless signed in' }), h('button', { type: 'button', class: 'gate-link', text: 'Guided start', onclick: function () { closeGate('visitor'); openDoor(); } })])
    ]));
    gate.hidden = false; document.body.classList.add('gate-on');
    setTimeout(function () { var b = document.getElementById('gate-visitor'); if (b) b.focus(); }, 50);
  }
  function openDoor() {
    if (!door) { door = h('div', { class: 'modal door', id: 'door' }, [h('div', { class: 'modal-box door-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Where to start' })]); door.addEventListener('click', function (e) { if (e.target === door) closeDoor(true); }); document.body.appendChild(door); }
    door.hidden = false; doorMain();
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if (door && !door.hidden) closeDoor(true); else if (storyOn) endStory(); else if (yearCard && !yearCard.hidden) endYear(); } });

  /* ---------- three plain filters at the top of the Layers drawer: What, When, How sure ---------- */
  var WHAT = [
    ['prisons', 'Prisons & security', ['detention', 'security']],
    ['killings', 'Killings', ['massacre']],
    ['war', 'War & attacks', ['airstrike', 'battle', 'military']],
    ['power', 'Power', ['power', 'landmark']]
  ];
  function setWhat(keys) {
    var want = {}; keys.forEach(function (k) { WHAT.forEach(function (w) { if (w[0] === k) w[2].forEach(function (l) { want[l] = 1; }); }); });
    Object.keys(LAYERS).forEach(function (l) { var v = keys.length ? !!want[l] : true; if (active[l] !== v) { active[l] = v; if (inputs[l]) inputs[l].checked = v; } });
    if (typeof syncGroups === 'function') syncGroups(); refresh(); syncFilters();
  }
  function setWhen(r, quiet) { whenRange = [Math.min(r[0], r[1]), Math.max(r[0], r[1])]; store.set('when', whenRange); if (!quiet) refresh(); syncFilters(); }
  function setSure(v, quiet) { sure = v; store.set('sure', v); if (!quiet) refresh(); syncFilters(); }
  var filt = null;
  function buildFilters() {
    var body = $('layers-body'); if (!body || filt) return;
    filt = {};
    var whatBox = h('div', { class: 'chips f-what' });
    filt.what = WHAT.map(function (w) {
      var b = h('button', { 'aria-pressed': 'false', text: w[1], onclick: function () {
        var on = filt.what.filter(function (x) { return x.getAttribute('aria-pressed') === 'true'; }).map(function (x) { return x.dataset.k; });
        var i = on.indexOf(w[0]); if (allOn()) on = [w[0]]; else if (i >= 0) on.splice(i, 1); else on.push(w[0]);
        setWhat(on);
      } }); b.dataset.k = w[0]; whatBox.appendChild(b); return b;
    });
    filt.all = h('button', { 'aria-pressed': 'false', text: 'All types', onclick: function () { setWhat([]); } }); whatBox.insertBefore(filt.all, whatBox.firstChild);
    var lab = h('div', { class: 'f-when-lab', dir: 'ltr' }), from = h('input', { type: 'range', min: '1905', max: '2026', 'aria-label': 'From year' }), to = h('input', { type: 'range', min: '1905', max: '2026', 'aria-label': 'To year' });
    from.oninput = to.oninput = function () { lab.textContent = Math.min(+from.value, +to.value) + ' – ' + Math.max(+from.value, +to.value); };
    from.onchange = to.onchange = function () { setWhen([+from.value, +to.value]); };
    filt.from = from; filt.to = to; filt.lab = lab;
    var PRE = [['Gaddafi years', 1969, 2011], ['All years', 1905, 2026]].concat(ERAS.map(function (e) { return [e[2], e[0], e[1]]; }));
    var presets = h('div', { class: 'chips f-pre' }, PRE.map(function (p) {
      var b = h('button', { 'aria-pressed': 'false', text: p[0], title: p[1] + '–' + p[2], onclick: function () { stopPlay(); timeRange = null; timeYear = null; var same = whenRange[0] === p[1] && whenRange[1] === p[2] && p[0] !== 'Gaddafi years'; setWhen(same ? [1969, 2011] : [p[1], p[2]]); } }); b.dataset.r = p[1] + '-' + p[2]; return b; }));
    filt.pre = presets;
    var sec = h('div', { class: 'sec filters' }, [
      h('h3', { text: 'Object type' }), whatBox,
      h('h3', { text: 'Date range' }), lab, h('div', { class: 'f-when' }, [h('span', { text: 'From' }), from, h('span', { text: 'To' }), to]), presets,
      h('p', { class: 'grp-help', text: 'Drag the sliders or select a period. Evidence level and sources show on each object.' })
    ]);
    body.insertBefore(sec, body.firstChild);
    // tuck the map styles, named periods and the detailed chooser away
    var secs = body.querySelectorAll(':scope > .sec');
    secs.forEach(function (x) {
      var hd = x.querySelector('h3'); if (!hd || x === sec) return;
      var t = hd.textContent;
      if (t === 'Time period') { x.style.display = 'none'; return; }
      if (t === 'Map style') { body.insertBefore(x, body.firstChild); return; }
      if (t === 'What to show') {
        var d = h('details', { class: 'sec more' }, [h('summary', { text: 'Individual layers' })]);
        hd.remove(); while (x.firstChild) d.appendChild(x.firstChild); x.replaceWith(d);
      }
    });
    body.insertBefore(h('button', { type: 'button', class: 'nc-box', id: 'nc-open', onclick: function () { ncOpen(true); } }, [
      h('span', { class: 'nc-mark', 'aria-hidden': 'true', text: '?' }),
      h('span', { class: 'nc-lab' }, [h('b', { text: 'No coordinates found' }), h('span', { text: 'Open the list and sort it' })]),
      h('small', { text: String(ncItems.length) })
    ]), body.firstChild);
    syncFilters();
  }
  function allOn() { return Object.keys(LAYERS).every(function (l) { return active[l]; }); }
  function syncFilters() {
    if (!filt) return;
    var all = allOn();
    filt.all.setAttribute('aria-pressed', all ? 'true' : 'false');
    filt.what.forEach(function (b) { var w = WHAT.filter(function (x) { return x[0] === b.dataset.k; })[0]; b.setAttribute('aria-pressed', !all && w[2].every(function (l) { return active[l]; }) ? 'true' : 'false'); });
    filt.from.value = whenRange[0]; filt.to.value = whenRange[1]; filt.lab.textContent = whenRange[0] + ' – ' + whenRange[1];
    filt.pre.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.r === whenRange[0] + '-' + whenRange[1] ? 'true' : 'false'); });
  }
  setTimeout(buildFilters, 0);

  /* ---------- neighbourhood view: at city zoom, one badge per neighbourhood instead of every pin ---------- */
  var hoodLayer = L.layerGroup(), hoodCard = null, HOOD_Z = 14;
  var HOODS = (DISTRICTS || []).concat([['Bab al-Aziziya', 'باب العزيزية', 32.87222, 13.17361], ['Airport road', 'طريق المطار', 32.782, 13.148], ['City centre', 'وسط البلاد', 32.8915, 13.184], ['Al-Furnaj', 'الفرناج', 32.853, 13.231]]);
  function hoodOf(s) {
    var best = null, bd = 1e9;
    HOODS.forEach(function (d) { var dd = map.distance([s.lat, s.lon], [d[2], d[3]]); if (dd < bd) { bd = dd; best = d; } });
    return bd < 7000 ? best : null;
  }
  function hoodMode() {
    var vis = SITES.filter(function (s) { return siteLayer.hasLayer(markers[s.id]) || (s._hoodHidden && visible(s)); });
    return store.get('hoods', false) && map.getZoom() < HOOD_Z && !timeRange && timeYear == null && !storyOn && vis.length > 50;
  }
  function syncHoods() {
    var on = hoodMode();
    hoodLayer.clearLayers();
    document.body.classList.toggle('hoods', on);
    if (!on) { if (map.hasLayer(hoodLayer)) map.removeLayer(hoodLayer); return; }
    var groups = {}, loose = [];
    SITES.forEach(function (s) {
      if (!siteLayer.hasLayer(markers[s.id])) return;
      if (s.id === selected) return;
      var d = hoodOf(s); if (!d) { loose.push(s); return; }
      (groups[d[0]] = groups[d[0]] || { d: d, list: [] }).list.push(s);
    });
    // switched-on present-day layers (hospitals, police, embassies…) are counted in the badges too, whatever the zoom
    Object.keys(OSM).forEach(function (k) {
      if (!osmActive[k] || !OSM_ICONS[k] || !OSM[k].saved) return;
      var data = loadSaved(k); if (!data) return;
      (data.elements || []).forEach(function (el) {
        var lat = el.lat, lon = el.lon;
        if (lat == null && el.bounds) { lat = (el.bounds.minlat + el.bounds.maxlat) / 2; lon = (el.bounds.minlon + el.bounds.maxlon) / 2; }
        if (lat == null) return;
        var d = hoodOf({ lat: lat, lon: lon }); if (!d) return;
        var g = (groups[d[0]] = groups[d[0]] || { d: d, list: [] });
        g.osm = g.osm || {}; g.osm[k] = (g.osm[k] || 0) + 1;
      });
      osmGroups[k].eachLayer(function (m) { var el = m.getElement && m.getElement(); if (el) el.classList.add('hood-hide'); });
    });
    // merge badges that would overlap on screen into the bigger one
    var z = map.getZoom(), merged = [];
    Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return (b.list.length + Object.keys(b.osm || {}).length) - (a.list.length + Object.keys(a.osm || {}).length); }).forEach(function (g) {
      var p = map.project([g.d[2], g.d[3]], z), hit = null, me = badgeBox(g.list, g.osm);
      merged.forEach(function (m) { if (!hit && Math.abs(m.p.x - p.x) < (m.box.w + me.w) / 2 + 8 && p.y - 26 < m.p.y - 26 + m.box.h + 8 && m.p.y - 26 < p.y - 26 + me.h + 8) hit = m; });
      if (hit) { hit.list = hit.list.concat(g.list); hit.more.push(g.d[0]); for (var q in g.osm || {}) hit.osm[q] = (hit.osm[q] || 0) + g.osm[q]; hit.box = badgeBox(hit.list, hit.osm); }
      else merged.push({ d: g.d, list: g.list.slice(), p: p, more: [], osm: Object.assign({}, g.osm || {}), box: me });
    });
    merged.forEach(function (g) {
      var n = g.list.length;
      var kinds = {}; g.list.forEach(function (s) { kinds[s.layer] = (kinds[s.layer] || 0) + 1; });
      var top = Object.keys(kinds).sort(function (a, b) { return kinds[b] - kinds[a]; });
      // one small layer icon per kind of place, with how many of that kind are here
      var dots = top.map(function (l) { return '<i class="hk" title="' + esc(LAYERS[l].label) + '">' + glyph(l, 16).outerHTML + '<em>' + kinds[l] + '</em></i>'; }).join('');
      Object.keys(g.osm).sort(function (a, b) { return g.osm[b] - g.osm[a]; }).forEach(function (k) {
        n += g.osm[k];
        dots += '<i class="hk" title="' + esc(OSM[k].label) + '"><span class="hk-osm" style="background:' + OSM[k].point + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + OSM_ICONS[k] + '</svg></span><em>' + g.osm[k] + '</em></i>';
      });
      L.marker([g.d[2], g.d[3]], { keyboard: true, title: g.d[0] + ': ' + n + (n === 1 ? ' place' : ' places'), zIndexOffset: 500,
        icon: L.divIcon({ className: '', iconSize: [120, 52], iconAnchor: [60, 26], html: '<div class="hood"><b class="hood-n">' + n + '</b><span>' + esc(g.d[0]) + (g.more.length ? '<em>+ ' + g.more.length + ' nearby</em>' : '') + '<small>' + dots + '</small></span></div>' }) })
        .on('click', function () { openHood(g); }).addTo(hoodLayer);
    });
    hoodLayer.addTo(map); leaderLayer.clearLayers();
    // in neighbourhood view the individual pins step back (still on the map, faint) so the badges read first
    SITES.forEach(function (s) { var m = markers[s.id]; if (siteLayer.hasLayer(m) && s.id !== selected && hoodOf(s)) { var el = m.getElement(); if (el) el.classList.add('hood-hide'); } });
  }
  // rough on-screen size of a badge: icons sit five to a row under the name
  function badgeBox(list, osm) {
    var kinds = {}; list.forEach(function (s) { kinds[s.layer] = 1; });
    var n = Object.keys(kinds).length + Object.keys(osm || {}).length, rows = Math.max(1, Math.ceil(n / 5));
    return { w: Math.min(240, Math.max(110, 24 + 46 * Math.min(n, 4))), h: 60 + 24 * Math.max(1, Math.ceil(n / 4)) };
  }
  function clearHoodHide() { document.querySelectorAll('.hood-hide').forEach(function (e) { e.classList.remove('hood-hide'); }); }
  function openHood(g) {
    if (!hoodCard) { hoodCard = h('section', { class: 'story-card hood-card' }); document.body.appendChild(hoodCard); }
    hoodCard.innerHTML = ''; hoodCard.hidden = false;
    var list = g.list.slice().sort(function (a, b) { return (a.y0 || 0) - (b.y0 || 0); });
    hoodCard.appendChild(h('div', { class: 'sc-head' }, [h('div', {}, [h('b', { text: g.d[0] + (g.more && g.more.length ? ' and ' + g.more.join(', ') : '') }), h('small', { text: list.length + ' place' + (list.length > 1 ? 's' : '') + ' on the map' }), h('small', { lang: 'ar', dir: 'rtl', class: 'hood-ar', text: g.d[1] })]), h('button', { class: 'btn ghost', text: 'Close', onclick: function () { hoodCard.hidden = true; } })]));
    hoodCard.appendChild(h('div', { class: 'sc-btns' }, [h('button', { class: 'btn', text: 'Print a booklet', onclick: function () { hoodCard.hidden = true; printBooklet(g.d[0] + (g.more && g.more.length ? ' and nearby' : ''), g.d[1], list); } })]));
    hoodCard.appendChild(h('div', { class: 'yc-list' }, list.map(function (s) { return h('button', { onclick: function () { hoodCard.hidden = true; focusSite(s); } }, [glyph(s.layer), h('span', { text: (s.y0 ? s.y0 + ' · ' : '') + s.name })]); })));
    var b = L.latLngBounds(list.map(function (s) { return [s.lat, s.lon]; }));
    map.flyToBounds(b.pad(0.3), { duration: 0.8, minZoom: HOOD_Z, maxZoom: 16, paddingBottomRight: [20, DESKTOP.matches ? 300 : (hoodCard.getBoundingClientRect().height || 260) + 40] });
    setTimeout(function () { if (map.getZoom() < HOOD_Z) map.setZoom(HOOD_Z); }, 900);
  }
  map.on('zoomend', function () { clearHoodHide(); syncHoods(); });
  setTimeout(function () { clearHoodHide(); syncHoods(); }, 0);
  map.on('zoomstart', function () { if (hoodCard && !hoodCard.hidden && map.getZoom() >= HOOD_Z) { /* keep */ } });

  /* ---------- memory recorder: photos and voice notes on family reports ---------- */
  var repMedia = [], recorder = null, recTimer = null;
  function clearRepMedia() { repMedia.forEach(function (m) { try { URL.revokeObjectURL(m.url); } catch (e) {} }); repMedia = []; drawRepMedia(); }
  function drawRepMedia() {
    var box = $('rep-media-list'); if (!box) return; box.innerHTML = '';
    repMedia.forEach(function (m, i) {
      box.appendChild(h('div', { class: 'rm' }, [
        /^image/.test(m.type) ? h('img', { src: m.url, alt: 'Photo to add' }) : h('audio', { controls: '', src: m.url }),
        h('button', { class: 'btn ghost', type: 'button', text: 'Remove', onclick: function () { repMedia.splice(i, 1); drawRepMedia(); } })
      ]));
    });
  }
  function shrinkImage(file) {
    return new Promise(function (ok, bad) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); c.toBlob(function (b) { b ? ok(b) : bad(new Error('Could not read the photo')); }, 'image/jpeg', 0.8);
      };
      img.onerror = function () { bad(new Error('Could not read the photo')); }; img.src = url;
    });
  }
  if ($('rep-photo')) $('rep-photo').addEventListener('change', function () {
    var f = this.files && this.files[0]; this.value = ''; if (!f) return;
    if (repMedia.length >= 4) { $('rep-rec-msg').textContent = 'Up to four photos or voice notes.'; return; }
    shrinkImage(f).then(function (b) { repMedia.push({ blob: b, type: 'image/jpeg', url: URL.createObjectURL(b) }); drawRepMedia(); }).catch(function (e) { $('rep-rec-msg').textContent = e.message; });
  });
  if ($('rep-rec')) $('rep-rec').onclick = function () {
    var btn = this, msg = $('rep-rec-msg');
    if (recorder) { recorder.stop(); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { msg.textContent = 'This phone or browser cannot record here. You can type it instead.'; return; }
    if (repMedia.length >= 4) { msg.textContent = 'Up to four photos or voice notes.'; return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      var chunks = [], t0 = Date.now(), opts = {};
      ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg'].some(function (t) { if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) { opts.mimeType = t; return true; } });
      try { opts.audioBitsPerSecond = 24000; recorder = new MediaRecorder(stream, opts); } catch (e) { recorder = new MediaRecorder(stream); }
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      recorder.onstop = function () {
        clearInterval(recTimer); stream.getTracks().forEach(function (t) { t.stop(); });
        var type = (recorder.mimeType || 'audio/webm').split(';')[0], b = new Blob(chunks, { type: type });
        recorder = null; btn.textContent = 'Record your voice'; btn.classList.remove('rec-on'); msg.textContent = 'Voice note ready. Listen back before saving.';
        repMedia.push({ blob: b, type: type, url: URL.createObjectURL(b) }); drawRepMedia();
      };
      recorder.start(1000); btn.textContent = 'Stop recording'; btn.classList.add('rec-on');
      recTimer = setInterval(function () { var s = Math.round((Date.now() - t0) / 1000); msg.textContent = 'Recording… ' + Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2) + ' (up to 3 minutes)'; if (s >= 180 && recorder) recorder.stop(); }, 500);
    }).catch(function () { msg.textContent = 'The microphone was not allowed. You can type it instead.'; });
  };
  function blobToB64(b) { return new Promise(function (ok, bad) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1] || ''); }; r.onerror = bad; r.readAsDataURL(b); }); }
  function uploadRepMedia() {
    if (!repMedia.length) return Promise.resolve([]);
    $('rep-msg').textContent = 'Uploading ' + repMedia.length + (repMedia.length > 1 ? ' files…' : ' file…');
    return Promise.all(repMedia.map(function (m) { return blobToB64(m.blob).then(function (d) { return relay(store.get('code', ''), { mediaPut: { data: d, type: m.type } }); }).then(function (j) { return { id: j.id, type: j.type }; }); }));
  }
  function mediaViewer(list) {
    var box = h('div', { class: 'media-view' });
    list.forEach(function (m) {
      var isImg = /^image/.test(m.type), slot = h('div', { class: 'mv' });
      var b = h('button', { class: 'btn', type: 'button', text: isImg ? 'Show the photo' : 'Play the voice note', onclick: function () {
        b.disabled = true; b.textContent = 'Loading…';
        relay(store.get('code', ''), { mediaGet: m.id }).then(function (j) {
          var src = 'data:' + j.type + ';base64,' + j.data; b.remove();
          slot.appendChild(isImg ? h('img', { src: src, alt: 'Photo added by family' }) : h('audio', { controls: '', src: src }));
        }).catch(function (e) { b.disabled = false; b.textContent = 'Could not load: ' + e.message; });
      } });
      slot.appendChild(b); box.appendChild(slot);
    });
    return h('div', { class: 'sec' }, [h('h3', { text: 'Photos and voice notes' }), box, h('p', { class: 'grp-help', text: 'Family testimony, not verified.' })]);
  }
  function rememberHere(prefill) {
    var t = curTarget || {};
    openReportForm(Object.assign({ cat: 'remember', lat: t.lat, lon: t.lon, target: t.id || '', targetName: t.name || '' }, prefill || {}));
  }

  /* ---------- questions to ask your elders ---------- */
  function elderSection(s) {
    var E = window.ATLAS_ELDER_Q; if (!E) return null;
    var qs = (E.byId || {})[s.id] || (E.byLayer || {})[s.layer]; if (!qs) return null;
    return h('div', { class: 'sec elder' }, [h('h3', { text: 'Questions to ask your elders' }),
      h('p', { class: 'grp-help', text: 'For younger family members: ask, listen, and if they agree, save what they say here.' }),
      h('ol', { class: 'elder-q' }, qs.map(function (q) { return h('li', {}, [h('span', { text: q }), canReport ? h('button', { class: 'qr-btn', type: 'button', text: 'Save their answer', onclick: function () { curTarget = curTarget || { lat: s.lat, lon: s.lon, id: s.id, name: s.name }; rememberHere({ title: 'Memory: ' + s.name, prompt: q }); } }) : null]); }))]);
  }

  /* ---------- where did you live? a private home pin and what happened nearby ---------- */
  var homeMarker = null, homeCard = null, homePicking = false;
  var HOME_SVG = '<svg viewBox="0 0 24 24"><path d="M12 3 2 11h3v9h5v-6h4v6h5v-9h3z" fill="currentColor"/></svg>';
  function drawHome() {
    var hm = store.get('home', null); if (homeMarker) { map.removeLayer(homeMarker); homeMarker = null; }
    if (!hm) return;
    homeMarker = L.marker([hm.lat, hm.lon], { title: 'Where you lived (only on this device)', zIndexOffset: 900,
      icon: L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 17], html: '<div class="home-pin">' + HOME_SVG + '</div>' }) }).on('click', function () { showHome(); }).addTo(map);
  }
  function pickHome() {
    closeDoorIf(); homePicking = true; $('pick-text').textContent = 'Tap the map where you lived'; $('pick-banner').hidden = false; document.body.classList.add('picking');
    if (!DESKTOP.matches) { closePanel('sheet'); closePanel('drawer'); }
  }
  map.on('click', function (e) {
    if (!homePicking) return; homePicking = false; $('pick-banner').hidden = true; document.body.classList.remove('picking'); $('pick-text').textContent = 'Tap the map where it is';
    store.set('home', { lat: Math.round(e.latlng.lat * 1e5) / 1e5, lon: Math.round(e.latlng.lng * 1e5) / 1e5 }); drawHome(); showHome();
  });
  if ($('pick-cancel')) $('pick-cancel').addEventListener('click', function () { if (homePicking) { homePicking = false; $('pick-text').textContent = 'Tap the map where it is'; } });
  function showHome() {
    var hm = store.get('home', null); if (!hm) { pickHome(); return; }
    var ll = L.latLng(hm.lat, hm.lon), R = 1000;
    var near = SITES.map(function (s) { return { s: s, d: map.distance(ll, [s.lat, s.lon]) }; }).filter(function (x) { return x.d <= R; });
    if (near.length < 3) { R = 2000; near = SITES.map(function (s) { return { s: s, d: map.distance(ll, [s.lat, s.lon]) }; }).filter(function (x) { return x.d <= R; }); }
    near.sort(function (a, b) { return (a.s.y0 || 9999) - (b.s.y0 || 9999); });
    if (!homeCard) { homeCard = h('section', { class: 'story-card home-card' }); document.body.appendChild(homeCard); }
    homeCard.innerHTML = ''; homeCard.hidden = false;
    homeCard.appendChild(h('div', { class: 'sc-head' }, [h('div', {}, [h('b', { text: 'Near where you lived' }), h('small', { text: near.length + ' mapped place' + (near.length === 1 ? '' : 's') + ' within ' + (R / 1000) + ' km · the pin stays on this device only' })]), h('button', { class: 'btn ghost', text: 'Close', onclick: function () { homeCard.hidden = true; } })]));
    var list = h('div', { class: 'yc-list' });
    if (!near.length) list.appendChild(h('p', { class: 'd-text', text: 'Nothing on the map yet within 2 km. If you remember something from around here, you can add it.' }));
    near.forEach(function (x) { list.appendChild(h('button', { onclick: function () { homeCard.hidden = true; focusSite(x.s); } }, [glyph(x.s.layer), h('span', { text: (x.s.y0 ? x.s.y0 + ' · ' : '') + x.s.name + ' — ' + (x.d < 1000 ? Math.round(x.d / 50) * 50 + ' m' : (x.d / 1000).toFixed(1) + ' km') })])); });
    homeCard.appendChild(list);
    homeCard.appendChild(h('div', { class: 'sc-btns' }, [
      h('button', { class: 'btn ghost', text: 'Move my pin', onclick: function () { homeCard.hidden = true; pickHome(); } }),
      h('button', { class: 'btn ghost', text: 'Forget it', onclick: function () { store.set('home', null); drawHome(); homeCard.hidden = true; } }),
      canReport ? h('button', { class: 'btn primary', text: 'Share a memory of it', onclick: function () { homeCard.hidden = true; openReportForm({ cat: 'home', lat: hm.lat, lon: hm.lon }); } }) : null
    ]));
    var ch = homeCard.getBoundingClientRect().height || 300; map.flyTo(map.unproject(map.project(ll, 15).add([0, ch / 2 + (DESKTOP.matches ? 60 : 10)]), 15), 15, { duration: 0.8 });
  }
  function closeDoorIf() { if (typeof door !== 'undefined' && door && !door.hidden) door.hidden = true; }
  setTimeout(drawHome, 0);

  /* ---------- on this day: one dated event from the map or the archive, once a day ---------- */
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var otdTries = 0;
  function onThisDay() {
    var now = new Date(), key = now.toISOString().slice(0, 10);
    if (store.get('otdSeen', '') === key || document.querySelector('.otd')) return;
    var busy = document.body.classList.contains('picking') || storyOn || (yearCard && !yearCard.hidden) || (homeCard && !homeCard.hidden) || (door && !door.hidden) || !$('report').hidden;
    if (busy) { if (otdTries++ < 6) setTimeout(onThisDay, 20000); return; }
    var d = now.getDate(), mo = MONTHS[now.getMonth()], re = new RegExp('\\b' + d + '(?:–\\d+)? ' + mo + ' ((?:19|20)\\d\\d)');
    var hits = SITES.filter(function (s) { return re.test(s.period || '') || re.test(s.name || ''); });
    var show = function (title, year, go) {
      var c = h('section', { class: 'otd', role: 'status' }, [h('small', { text: 'On this day, ' + d + ' ' + mo + ' ' + year }), h('b', { text: title }),
        h('div', { class: 'sc-btns' }, [h('button', { class: 'btn ghost', text: 'Not now', onclick: function () { c.remove(); store.set('otdSeen', key); } }), h('button', { class: 'btn primary', text: 'Show me', onclick: function () { c.remove(); store.set('otdSeen', key); go(); } })])]);
      document.body.appendChild(c);
    };
    if (hits.length) { var s = hits[0], y = (re.exec(s.period || '') || re.exec(s.name || ''))[1]; show(s.name, y, function () { focusSite(s); }); return; }
    var mm = ('0' + (now.getMonth() + 1)).slice(-2) + '-' + ('0' + d).slice(-2);
    loadRecords().then(function (R) {
      var r = (R || []).filter(function (x) { var y = +(x.d || '').slice(0, 4); return (x.d || '').slice(5, 10) === mm && y >= 1969 && y <= 2011 && /tripoli|libya|qadhafi|qaddafi/i.test(x.t + ' ' + (x.m || '')); })[0];
      if (r) show(/[a-z]/.test(r.t) ? r.t : r.t.charAt(0) + r.t.slice(1).toLowerCase(), r.d.slice(0, 4), function () { openRecord(r); });
    });
  }
  setTimeout(function () { if (store.get('doorOff', false)) onThisDay(); }, 2500);
  if (!session.get('gate') && !/[?&#](s|r|site|p)=/.test(location.href)) openGate();   // a shared link to one place opens that place, not the start screen

  /* ---------- then and now: the old map or satellite over today, with the swipe handle ---------- */
  function overlayFor(lat, lon) {
    var inb = function (o) {
      if (!(lat >= o.bounds[0][0] && lat <= o.bounds[1][0] && lon >= o.bounds[0][1] && lon <= o.bounds[1][1])) return false;
      var z = o.maxZoom + (o.zoomOffset || 0), q = map.project([lat, lon], z).divideBy(256).floor();
      return hasTile(o.id, z, q.x, q.y);   // a real picture there, not only inside the frame's box
    };
    // the sharpest image covering the place (old city plans and spy-satellite frames before Landsat), newest first on ties
    return OVERLAYS.filter(inb).sort(function (a, b) { return (b.maxZoom || 0) - (a.maxZoom || 0) || b.year - a.year; })[0] || null;
  }
  function thenNowButton(lat, lon) {
    var o = overlayFor(lat, lon); if (!o) return null;
    return h('button', { class: 'btn', text: 'Then and now (' + o.year + ')', title: o.title, onclick: function () {
      if (overlayOn[o.id] && swipeOn) { setOverlay(o.id, false); setSwipe(false); status('Back to today’s map.', 2500); return; }
      OVERLAYS.forEach(function (x) { if (x.id !== o.id && overlayOn[x.id]) setOverlay(x.id, false); });
      swipeX = 0.38;   // the divider starts beside the selected pin, not on top of it
      setOverlay(o.id, true); setSwipe(true); clipOverlays();
      map.flyTo(aimAbovePanel(lat, lon, map.getZoom()).equals(L.latLng(lat, lon)) ? [lat, lon] : aimAbovePanel(lat, lon, Math.min((o.maxZoom || 13) >= 15 ? (o.tilesHi ? 17 : 16) : 14, (o.maxZoom || 16) + (o.tilesHi ? 2 : 1))), Math.min((o.maxZoom || 13) >= 15 ? (o.tilesHi ? 17 : 16) : 14, (o.maxZoom || 16) + (o.tilesHi ? 2 : 1)), { duration: 0.8 });
      status(o.title + ': drag the handle across the map — ' + o.year + ' on the left, today on the right. Tap the button again to go back.', 7000);
    } });
  }

  /* ---------- people index ---------- */
  function openPerson(pp) {
    track('open', 'person:' + (pp.id || pp.name || ''), pp.name);
    var body = newSheet('Record'); markSelected(null); curTarget = { isReport: true, code: '' };
    var places = (pp.places || []).map(function (id) { return BY_ID[id]; }).filter(Boolean);
    ppHead(body, { title: pp.name, ar: pp.ar, type: 'Person' });
    ppStatus(body, [ppField('Role', pp.role, { wide: true }), ppField('Named in', places.length + ' place' + (places.length === 1 ? '' : 's'))]);
    ppSec(body, 'Assessment', [h('p', { class: 'pp-bl', text: pp.role }), h('p', { class: 'pp-note', text: 'Only public figures and people already named in the published sources behind these places are listed. What is known about them is on the panels of those places.' })]);
    if (places.length) ppSec(body, 'Connected', [h('div', { class: 'links' }, places.map(function (x) { return linkBtn(glyph(x.layer), x.name, (siteKind(x) === 'event' ? 'Event' : 'Site') + (x.period ? ' · ' + x.period : ''), function () { focusSite(x); }); }))], 'pp-connected');
    furtherResearch(body, null, { places: [], words: [pp.name] }, pp.name, null);
    openPanel('sheet');
  }

  /* ---------- what the archive covers: documents by year and by place ---------- */
  function archiveOverview(list) {
    list.innerHTML = '';
    $('term-meta').textContent = RECORDS ? RECORDS.length.toLocaleString() + ' documents and events in the searchable archive' : 'Loading the archive…';
    if (!RECORDS) { loadRecords().then(function () { if (termKind === 'overview') archiveOverview(list); }); return; }
    var byY = {}, byP = {};
    RECORDS.forEach(function (r) { var y = +(r.d || '').slice(0, 4); if (y >= 1950 && y <= 2026) byY[y] = (byY[y] || 0) + 1; (r.p || []).forEach(function (p) { if (p !== 'tripoli') byP[p] = (byP[p] || 0) + 1; }); });
    var max = Math.max.apply(null, Object.keys(byY).map(function (k) { return byY[k]; }).concat([1])), W = 760, H = 150, bw = W / 77;
    var bars = '';
    for (var y = 1950; y <= 2026; y++) {
      var v = byY[y] || 0, bh = Math.round(v / max * (H - 24)), x = (y - 1950) * bw, era = y >= 1969 && y <= 2011;
      bars += '<rect x="' + (x + 1).toFixed(1) + '" y="' + (H - 18 - bh) + '" width="' + (bw - 2).toFixed(1) + '" height="' + bh + '" rx="1" fill="' + (era ? 'var(--fy-accent)' : '#9aa5b4') + '"><title>' + y + ': ' + v + ' documents</title></rect>';
      if (y % 10 === 0) bars += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 4) + '" font-size="10" text-anchor="middle" fill="currentColor">' + y + '</text>';
    }
    var chart = h('div', { class: 'ov-chart', html: '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Documents per year, 1950 to 2026">' + bars + '</svg>' });
    var name = function (id) { return BY_ID[id] ? BY_ID[id].name : AREA_BY_ID[id] ? AREA_BY_ID[id].name : null; };
    var top = Object.keys(byP).filter(name).sort(function (a, b) { return byP[b] - byP[a]; }).slice(0, 15), pmax = byP[top[0]] || 1;
    var rows = h('div', { class: 'ov-places' }, top.map(function (id) {
      return h('button', { onclick: function () { closeTerm(); if (BY_ID[id]) focusSite(BY_ID[id]); else { var a = AREA_BY_ID[id]; map.flyTo([a.lat, a.lon], 15, { duration: 0.8 }); openArea(a); } } },
        [h('span', { class: 'ov-n', text: name(id) }), h('span', { class: 'ov-bar' }, [h('i', { style: 'width:' + Math.max(3, byP[id] / pmax * 100).toFixed(0) + '%' })]), h('b', { text: String(byP[id]) })]);
    }));
    list.appendChild(h('div', { class: 'ov' }, [
      h('h4', { text: 'Documents by year' }), h('p', { class: 'grp-help', text: 'Blue bars are the Gaddafi years. Most of the archive comes from US government files, so the peaks follow US attention: 1969–70, the 1980s and 2011.' }), chart,
      h('h4', { text: 'Most documented places' }), rows,
      h('p', { class: 'grp-help', text: 'A place with few documents is not a place where little happened: much of what happened in prisons was never written down, or is still closed.' })
    ]));
  }

  /* ---------- printable neighbourhood booklet ---------- */
  function printBooklet(title, ar, places) {
    var old = $('booklet'); if (old) old.remove();
    places = places.slice().sort(function (a, b) { return (a.y0 || 0) - (b.y0 || 0); });
    var lat0 = Math.min.apply(null, places.map(function (s) { return s.lat; })), lat1 = Math.max.apply(null, places.map(function (s) { return s.lat; })),
        lon0 = Math.min.apply(null, places.map(function (s) { return s.lon; })), lon1 = Math.max.apply(null, places.map(function (s) { return s.lon; }));
    var pad = 0.004, W = 520, H = 300, sx = function (lon) { return 20 + (lon - lon0 + pad) / (lon1 - lon0 + 2 * pad) * (W - 40); }, sy = function (lat) { return 20 + (1 - (lat - lat0 + pad) / (lat1 - lat0 + 2 * pad)) * (H - 40); };
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="bk-map" role="img" aria-label="Sketch of where the places are"><rect width="' + W + '" height="' + H + '" fill="#f4f5f7" stroke="#c5cbd3"/>' +
      (function () { var pts = []; return places.map(function (s, i) {
        var x = sx(s.lon), y = sy(s.lat), k = 0;
        while (pts.some(function (q) { return Math.hypot(q[0] - x, q[1] - y) < 19; }) && k < 40) { k++; var a = k * 2.4, r = 10 + k * 2.2; x = sx(s.lon) + Math.cos(a) * r; y = sy(s.lat) + Math.sin(a) * r; }
        pts.push([x, y]);
        return (k ? '<line x1="' + sx(s.lon).toFixed(1) + '" y1="' + sy(s.lat).toFixed(1) + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="#8a94a3" stroke-width="1"/>' : '') + '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="9" fill="' + LAYERS[s.layer].color + '" stroke="#fff" stroke-width="1.5"/><text x="' + x.toFixed(1) + '" y="' + (y + 4).toFixed(1) + '" font-size="10" font-weight="700" text-anchor="middle" fill="#fff">' + (i + 1) + '</text>';
      }).join(''); })() + '<text x="' + (W - 8) + '" y="16" font-size="11" text-anchor="end" fill="#5f6b7c">N ↑ · sketch, not to scale</text></svg>';
    var stories = (window.ATLAS_STORIES || []).filter(function (st) { return st.stops.some(function (id) { return places.some(function (s) { return s.id === id; }); }); });
    var bk = h('div', { id: 'booklet', class: 'booklet' }, [
      h('div', { class: 'bk-bar' }, [h('button', { class: 'btn primary', text: 'Print or save as PDF', onclick: function () { window.print(); } }), h('button', { class: 'btn', text: 'Close', onclick: function () { bk.remove(); document.body.classList.remove('printing'); } })]),
      h('article', { class: 'bk-page' }, [
        h('h1', { text: title }), ar ? h('p', { class: 'bk-ar', lang: 'ar', dir: 'rtl', text: ar }) : null,
        h('p', { class: 'bk-sub', text: 'Tripoli: Open Source · a family record of Tripoli under Gaddafi, 1969–2011 · printed ' + new Date().toLocaleDateString() }),
        h('div', { html: svg }),
        stories.length ? h('p', { class: 'bk-stories', text: 'Guided stories that pass through here: ' + stories.map(function (st) { return st.title; }).join(' · ') }) : null
      ].concat(places.map(function (s, i) {
        return h('section', { class: 'bk-place' }, [
          h('h2', { text: (i + 1) + '. ' + s.name }), s.ar ? h('p', { class: 'bk-ar', lang: 'ar', dir: 'rtl', text: s.ar }) : null,
          h('p', { class: 'bk-meta', text: s.period + ' · ' + LAYERS[s.layer].label + ' · ' + (LEVELS[s.level] || '') + ' · position within about ' + s.r + ' km' }),
          h('p', { class: 'bk-why', text: s.relevance }), h('p', { text: s.text }),
          h('ol', { class: 'bk-src' }, (s.sources || []).map(function (x) { return h('li', { text: x.t + ' — ' + x.u }); }))
        ]);
      })).concat([h('p', { class: 'bk-foot', text: 'Evidence labels: “Documented” means confirmed by records or several sources; other labels mean the account rests on testimony or a single report. Family memories are not included in this booklet.' })]))
    ]);
    document.body.appendChild(bk); document.body.classList.add('printing');
  }
  var API = null;
  /* ---------- share link (PRD s10): the address keeps the place, region, period and layers ---------- */
  /* The state lives in the part after "#", which a browser never sends to any server. Format:
       #p=<place id>&r=<region>&t=<year or from-to>&off=<layers switched off, comma separated>&v=<lat,lon,zoom>
     Only what differs from the defaults is written. Reading is strict: unknown ids and malformed values are ignored. */
  var shareTimer = null, shareReady = false;
  function shareState() {
    var q = [];
    if (selected && (BY_ID[selected] || AREA_BY_ID[selected])) q.push('p=' + encodeURIComponent(selected));
    if (curRegion && curRegion !== 'tripoli') q.push('r=' + encodeURIComponent(curRegion));
    if (timeRange) q.push('t=' + Math.round(timeRange[0]) + '-' + Math.round(timeRange[1])); else if (timeYear != null) q.push('t=' + Math.round(timeYear));
    var off = Object.keys(LAYERS).filter(function (k) { return !active[k]; }); if (off.length) q.push('off=' + off.join(','));
    if (!selected) { var c = map.getCenter(); q.push('v=' + c.lat.toFixed(4) + ',' + c.lng.toFixed(4) + ',' + map.getZoom()); }
    return q.join('&');
  }
  function shareLink() { var s = shareState(); return location.origin + location.pathname + (s ? '#' + s : ''); }
  var shareHold = false;   // an address this page could not show on the map is left as it is until the reader moves or opens something
  function shareSync() {
    if (selected) shareHold = false;
    if (!shareReady || shareHold) return; clearTimeout(shareTimer);
    shareTimer = setTimeout(function () { try { history.replaceState(null, '', shareLink()); } catch (e) {} }, 400);
  }
  function shareApply() {
    var p = {}; String(location.hash || '').replace(/^#/, '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { p[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
    if (!Object.keys(p).length) return;
    var pOff = p.p && !BY_ID[p.p] && !AREA_BY_ID[p.p] ? (window.ATLAS_OFFMAP || []).filter(function (x) { return x.id === p.p; })[0] : null;
    if (p.r && /^[a-z]+$/.test(p.r) && p.r !== curRegion && (window.ATLAS_REGIONS || []).some(function (r) { return r.id === p.r; })) { try { API.setRegion(p.r, !p.p && !p.v); if (!p.p && !p.v) { var rb = (window.ATLAS_REGIONS || []).filter(function (r) { return r.id === p.r; })[0]; if (rb && rb.box && p.r !== 'tripoli') map.fitBounds(rb.box); } } catch (e) {} }   // a link that names only a region opens that region
    if (p.off) { var offs = p.off.split(',').filter(function (k) { return LAYERS[k]; }); Object.keys(LAYERS).forEach(function (k) { active[k] = offs.indexOf(k) < 0; }); try { syncInputs(); } catch (e) {} }
    var m = /^(\d{4})(?:-(\d{4}))?$/.exec(p.t || '');
    if (m) { if (m[2]) { timeYear = null; timeRange = [+m[1], +m[2]]; } else { timeYear = +m[1]; timeRange = null; } }
    refresh();
    var v = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d{1,2})$/.exec(p.v || '');
    if (p.p && BY_ID[p.p]) focusSite(BY_ID[p.p]);
    else if (p.p && AREA_BY_ID[p.p]) { var a = AREA_BY_ID[p.p]; map.setView([a.lat, a.lon], 15); openArea(a); }
    else if (pOff) { shareHold = true; status('This entry is not drawn on the map: its sources name the town, not the site. Opening it in the Intelligence view.', 6000); setTimeout(function () { if (window.ATLAS_UNKNOWN_SELECT) window.ATLAS_UNKNOWN_SELECT(pOff.id); }, 300); }
    else if (v && Math.abs(+v[1]) <= 90 && Math.abs(+v[2]) <= 180) map.setView([+v[1], +v[2]], Math.min(19, +v[3]));
    if (p.p && !BY_ID[p.p] && !AREA_BY_ID[p.p] && !pOff) { shareHold = true; status('This link names an entry (' + String(p.p).slice(0, 40) + ') that is not in this copy of the map.', 8000); }
  }
  map.on('dragstart', function () { shareHold = false; });
  function shareCopy() {
    var url = shareLink();
    var done = function () { status('Link copied: it keeps this place, period and layers.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { window.prompt('Copy this link', url); });
    else window.prompt('Copy this link', url);
  }
  map.on('moveend', shareSync);
  setTimeout(function () {
    shareApply(); shareReady = true; shareSync();
    var sb = document.getElementById('statusbar');
    if (sb && !document.getElementById('sb-share')) { var b = document.createElement('span'); b.id = 'sb-share'; b.setAttribute('role', 'button'); b.tabIndex = 0; b.title = 'Copy a link that keeps the selected place, period and layers'; b.textContent = 'Copy link'; b.style.cursor = 'pointer'; b.addEventListener('click', shareCopy); b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); shareCopy(); } }); sb.appendChild(b); var st = document.createElement('a'); st.id = 'sb-stats'; st.href = 'analytics.html'; st.textContent = 'Visitor counts'; st.title = 'How many people use the Atlas and what they open most (totals only)'; st.style.marginLeft = '12px'; sb.appendChild(st); }
  }, 600);

  window.ATLAS_API = API = {
    conn: connDetail, osmKeys: function () { return Object.keys(OSM); }, fold: fold, shareLink: shareLink, map: map, h: h, facts: facts, section: section, sources: function (body, srcs, key) { return ppSources(body, srcs, key); },
    sheet: function (kind, icon, fill) { var body = newSheet(kind); markSelected(null); curTarget = { isReport: true, code: icon }; fill(body); openPanel('sheet'); },
    openPlace: function (id) { if (BY_ID[id]) { focusSite(BY_ID[id]); return; } var a = AREA_BY_ID[id]; if (a) { map.flyTo([a.lat, a.lon], 15, { duration: 0.8 }); openArea(a); } },
    recordExists: function (id) { return loadRecords().then(function () { return !!REC_BY_ID[id]; }); },
    openRecordById: function (id) { loadRecords().then(function () { if (REC_BY_ID[id]) openRecord(REC_BY_ID[id]); }); },
    closeDrawer: function () { closePanel('drawer'); },
    closeSheet: function () { closePanel('sheet'); },
    openPerson: function (name) { var pp = (window.ATLAS_PEOPLE || []).filter(function (x) { return x.name === name; })[0]; if (pp) openPerson(pp); },
    startStory: startStory, showYear: showYear, openDoor: openDoor, openGate: openGate,
    profIcons: function () { return !profOn ? [] : [['Government site', PROF_SVG, '#6f5f45', false, 'gov'], ['Prison (researched)', PRISON_SVG, '#6f5f45', false, 'prison'], ['Other researched place', MISC_SVG, MISC_C, true, 'misc']].filter(function (p) { return Object.keys(inView).some(function (r) { return (profBy[r] || {})[p[4]]; }); }); },
    loginUrl: LOGIN_URL, bigIcon: function (k) { return PRI[k] ? LAYER_ICON[k] : null; },
    sites: SITES, layers: LAYERS, levels: LEVELS, visible: function (s) { return siteLayer.hasLayer(markers[s.id]); }, focusSite: focusSite, selected: function () { return selected; },
    shapeSvg: shapeSvg, yrs: yrs, store: store, desktop: DESKTOP, publicView: PUBLIC_VIEW, family: FAMILY, gated: GATED, canReport: canReport,
    openTerm: openTerm, openSettings: openSettings, setTheme: setTheme, openSpot: openSpot, openStreet: openStreet, openReportForm: openReportForm, status: status,
    marker: function (id) { return markers[id]; }, timeline: function (on) { setInput('timeline', on == null ? !active.timeline : on); }, timelineOn: function () { return !!active.timeline; },
    home: function () { map.flyToBounds(HOME, { duration: 0.8 }); }, print: function (list) { printBooklet('Places on the map', '', list); },
    region: function () { return curRegion; }, regionOpened: function () { return openedZ != null && map.getZoom() >= openedZ; }, regionOf: regionOf, regionAt: regionAt, inView: function (s) { return !!inView[regionOf(s)]; }, inViewNames: inViewNames,
    // alone: the reader clicked this region open, so it is listed by itself until they move the map
    setRegion: function (id, alone) { if (id === curRegion && !alone) return; if (alone) openRegion(id); else { curRegion = id; if (opened && opened.id !== id) opened = null; } if (selected && BY_ID[selected] && regionOf(BY_ID[selected]) !== id) closePanel('sheet'); refresh(); },
    onSelect: null, onRefresh: null,
    markBase: function (key) { document.querySelectorAll('#basemaps button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.key === (key || currentBase) ? 'true' : 'false'); }); }
  };
})();
