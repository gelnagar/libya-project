/* Moved out of schematic.html so the site can refuse inline scripts. */
(function () {
  var W = 800, H = 690, LON0 = 13.00, LON1 = 13.40, LAT1 = 32.93, LAT0 = 32.64;
  var PXLON = W / (LON1 - LON0), PXLAT = H / (LAT1 - LAT0);
  var KM = PXLAT / 111.2;
  function px(lon, lat) { return [(lon - LON0) * PXLON, (LAT1 - lat) * PXLAT]; }

  var TYPES = {
    confirmed: { label: 'Documented, 1984–1996', note: 'Dated reports by Amnesty International or similar sources. The years each report covers are given on the site.', color: 'var(--confirmed)' },
    testimony: { label: 'Testimony, area only', note: 'A former detainee names it for the 1980s. Position is approximate.', color: 'var(--testimony)' },
    suspected: { label: 'Suspected, period unverified', note: 'A facility existed in Tripoli. No source ties it to a specific year under Gaddafi.', color: 'var(--suspected)' },
    context: { label: 'Context site, not a prison', note: 'Linked to arrests or detention but not itself a prison.', color: 'var(--context)' }
  };

  var SITES = [
    { id: 'abusalim', name: 'Abu Salim prison', type: 'confirmed', lon: 13.1739, lat: 32.8333, r: 1, dx: -10, dy: 16, anchor: 'end',
      when: 'Documented 1984–1996',
      text: 'Maximum-security prison in the Abu Salim district, inside the Military Police Command compound. It replaced the Black Horse prison. The first political prisoners were transferred here after the arrests that followed the May 1984 attack on Bab al-Aziziya. In March 1988, 426 of 530 political prisoners were released in an amnesty, but others stayed in custody. Amnesty International documented arrests of religious activists and suspected opponents here in 1989 and 1990. In June 1996 more than 1,000 prisoners were killed in the prison.',
      src: 'Wikipedia (coordinates); Human Rights Solidarity Organization; Amnesty International' },
    { id: 'jdeida', name: 'Jdeida prison', type: 'testimony', lon: 13.10, lat: 32.73, r: 3.5, dx: 12, dy: 4, anchor: 'start',
      when: 'Named for the 1980s',
      text: 'A former detainee says he was interrogated in Benghazi for three months and then taken to the civilian prison of Jdeida in Tripoli. Human Rights Watch also lists Jdeida among possible detention facilities in Tripoli in 2011. The marker shows the Jdeida area only. The exact site is not documented.',
      src: 'Abubaker Shareef interview (Tarikhi); Human Rights Watch 2011' },
    { id: 'bab', name: 'Bab al-Aziziya compound', type: 'context', lon: 13.17361, lat: 32.87222, r: 0.8, dx: -10, dy: -10, anchor: 'end',
      when: 'Attack on 8 May 1984',
      text: 'Gaddafi\'s residence and the headquarters of the General Command. An armed group attacked it on 8 May 1984 and security forces repelled the attack within hours. The attack was followed by mass arrests across Libya, and people with a history of opposition were rounded up in Tripoli. Detainees were moved to Abu Salim and other sites. The compound is shown for context, not as a prison.',
      src: 'Amnesty International (1992); Abubaker Shareef interview' },
    { id: 'maktab', name: 'Maktab al-Nasser', type: 'suspected', lon: 13.179, lat: 32.840, r: 2, dx: 12, dy: -6, anchor: 'start',
      when: 'Date range unverified',
      text: 'A prison and internal security office in the Abu Salim district. Prisoners held there were often moved on to Abu Salim prison. The source describes its use before 2011 and does not give start dates, so its years of operation under Gaddafi are unconfirmed. The marker is placed only in the district.',
      src: 'Wikipedia, citing Foreign Policy (2011)' },
    { id: 'hadba', name: 'Hadba al-Khadra', type: 'suspected', lon: 13.191, lat: 32.8444, r: 1.8, dx: 12, dy: -14, anchor: 'start',
      when: 'Date range unverified',
      text: 'A Ministry of Defence facility in the Hadba al-Khadra area, known for holding senior officials of the former government after 2011. No source places it in use under Gaddafi, so it is shown as suspected only. Reports of its location vary by a kilometre or more.',
      src: 'Reuters (2017); Human Rights Watch (2015)' },
    { id: 'ainzara', name: 'Ain Zara prison', type: 'suspected', lon: 13.27, lat: 32.79, r: 3, dx: 12, dy: 4, anchor: 'start',
      when: 'Date range unverified',
      text: 'A long-standing Ministry of Justice prison in the Ain Zara suburb. Human Rights Watch lists it among possible detention facilities in Tripoli in 2011. No source confirms political detention there under Gaddafi. The marker shows the suburb only.',
      src: 'USIP; Human Rights Watch 2011' }
  ];

  var LANDMARKS = [
    { n: 'Martyrs\' Square / old city', lon: 13.1815, lat: 32.8978, dx: 8, dy: -8, a: 'start' },
    { n: 'Mitiga airport', lon: 13.2761, lat: 32.8946, dx: 8, dy: -8, a: 'start' },
    { n: 'Tripoli International (old)', lon: 13.159, lat: 32.6635, dx: 8, dy: 4, a: 'start' }
  ];
  var COAST = [[13.00,32.815],[13.04,32.835],[13.08,32.855],[13.115,32.872],[13.15,32.888],[13.172,32.899],[13.185,32.907],[13.2,32.899],[13.23,32.893],[13.255,32.897],[13.29,32.897],[13.33,32.887],[13.40,32.872]];

  var svg = document.getElementById('map');
  var NS = 'http://www.w3.org/2000/svg';
  function el(tag, attrs, parent) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }

  var vp = el('g', {}, svg);
  var landPath = 'M0,0 L' + W + ',0 L' + W + ',' + H + ' L0,' + H + ' Z';
  // sea first, then land polygon below the coast line
  el('rect', { x: 0, y: 0, width: W, height: H, fill: 'var(--sea)' }, vp);
  var pts = COAST.map(function (c) { return px(c[0], c[1]); });
  var d = 'M' + pts[0][0] + ',' + pts[0][1];
  for (var i = 1; i < pts.length; i++) d += ' L' + pts[i][0] + ',' + pts[i][1];
  d += ' L' + W + ',' + H + ' L0,' + H + ' Z';
  el('path', { d: d, fill: 'var(--land)', stroke: 'var(--land-edge)', 'stroke-width': 1.2, 'vector-effect': 'non-scaling-stroke' }, vp);
  // graticule every 0.05 deg
  for (var lo = 13.0; lo <= 13.4001; lo += 0.05) { var gx = px(lo, 0)[0]; el('line', { x1: gx, y1: 0, x2: gx, y2: H, stroke: 'var(--grid)', 'stroke-width': 0.8, 'vector-effect': 'non-scaling-stroke' }, vp); }
  for (var la = 32.65; la <= 32.93; la += 0.05) { var gy = px(0, la)[1]; el('line', { x1: 0, y1: gy, x2: W, y2: gy, stroke: 'var(--grid)', 'stroke-width': 0.8, 'vector-effect': 'non-scaling-stroke' }, vp); }

  var sea = px(13.06, 32.90); var seaT = el('text', { x: sea[0], y: sea[1], class: 'geo' }, vp); seaT.textContent = 'Mediterranean Sea';
  var rings = el('g', {}, vp), marks = el('g', {}, vp), labels = el('g', {}, vp);

  var state = { x: 0, y: 0, z: 1, hidden: {}, selected: 'abusalim' };

  function shapeFor(type, color, size, parent) {
    var s = size;
    if (type === 'confirmed') return el('circle', { r: s, fill: color, stroke: 'var(--paper)', 'stroke-width': 2 }, parent);
    if (type === 'testimony') return el('rect', { x: -s, y: -s, width: 2 * s, height: 2 * s, fill: color, stroke: 'var(--paper)', 'stroke-width': 2 }, parent);
    if (type === 'suspected') return el('circle', { r: s, fill: 'var(--paper)', stroke: color, 'stroke-width': 2.5 }, parent);
    return el('path', { d: 'M0,' + (-s - 2) + ' L' + (s + 2) + ',0 L0,' + (s + 2) + ' L' + (-s - 2) + ',0 Z', fill: color, stroke: 'var(--paper)', 'stroke-width': 2 }, parent);
  }

  function draw() {
    while (rings.firstChild) rings.removeChild(rings.firstChild);
    while (marks.firstChild) marks.removeChild(marks.firstChild);
    while (labels.firstChild) labels.removeChild(labels.firstChild);
    LANDMARKS.forEach(function (m) {
      var p = px(m.lon, m.lat); var g = el('g', { transform: 'translate(' + p[0] + ',' + p[1] + ') scale(' + 1 / state.z + ')' }, labels);
      el('rect', { x: -3, y: -3, width: 6, height: 6, fill: 'var(--ink-soft)' }, g);
      var t = el('text', { x: m.dx, y: m.dy, class: 'geo', 'text-anchor': m.a }, g); t.textContent = m.n;
    });
    SITES.forEach(function (s) {
      if (state.hidden[s.type]) return;
      var p = px(s.lon, s.lat), c = TYPES[s.type].color;
      el('circle', { cx: p[0], cy: p[1], r: s.r * KM, fill: c, 'fill-opacity': 0.08, stroke: c, 'stroke-dasharray': '4 3', 'stroke-width': 1.2, 'vector-effect': 'non-scaling-stroke' }, rings);
      var g = el('g', { class: 'site', tabindex: 0, role: 'button', 'aria-label': s.name, transform: 'translate(' + p[0] + ',' + p[1] + ') scale(' + 1 / state.z + ')' }, marks);
      el('circle', { r: 16, fill: 'transparent' }, g);
      var sz = state.selected === s.id ? 8 : 6;
      shapeFor(s.type, c, sz, g);
      if (state.selected === s.id) el('circle', { r: 13, fill: 'none', stroke: c, 'stroke-width': 1.5 }, g);
      g.addEventListener('click', function (e) { e.stopPropagation(); select(s.id); });
      g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(s.id); } });
      var lg = el('g', { transform: 'translate(' + p[0] + ',' + p[1] + ') scale(' + 1 / state.z + ')' }, labels);
      var t = el('text', { x: s.dx, y: s.dy, class: 'lbl', 'text-anchor': s.anchor }, lg); t.textContent = s.name;
    });
    applyView();
  }

  function applyView() {
    var w = W / state.z, h = H / state.z;
    state.x = Math.max(0, Math.min(W - w, state.x)); state.y = Math.max(0, Math.min(H - h, state.y));
    svg.setAttribute('viewBox', state.x + ' ' + state.y + ' ' + w + ' ' + h);
    var km = 5, pxk = km * KM * state.z * (svg.getBoundingClientRect().width / W || 1);
    var target = pxk < 40 ? 10 : 5; if (state.z >= 3) target = 2; if (state.z >= 6) target = 1;
    document.getElementById('scale').textContent = '≈ ' + target + ' km per ' + Math.round(target * KM * state.z * (svg.getBoundingClientRect().width / W || 1)) + ' px';
  }

  function zoomAt(f, cx, cy) {
    var nz = Math.max(1, Math.min(10, state.z * f)); if (nz === state.z) return;
    var w0 = W / state.z, h0 = H / state.z, w1 = W / nz, h1 = H / nz;
    var fx = (cx - state.x) / w0, fy = (cy - state.y) / h0;
    state.x = cx - fx * w1; state.y = cy - fy * h1; state.z = nz; draw();
  }
  function centerOn(lon, lat, z) { var p = px(lon, lat); state.z = z; state.x = p[0] - W / z / 2; state.y = p[1] - H / z / 2; draw(); }

  document.getElementById('zin').onclick = function () { zoomAt(1.6, state.x + W / state.z / 2, state.y + H / state.z / 2); };
  document.getElementById('zout').onclick = function () { zoomAt(1 / 1.6, state.x + W / state.z / 2, state.y + H / state.z / 2); };
  document.getElementById('zreset').onclick = function () { state.z = 1; state.x = 0; state.y = 0; draw(); };

  function toSvg(e) { var r = svg.getBoundingClientRect(); return [state.x + (e.clientX - r.left) / r.width * (W / state.z), state.y + (e.clientY - r.top) / r.height * (H / state.z)]; }
  svg.addEventListener('wheel', function (e) { e.preventDefault(); var p = toSvg(e); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, p[0], p[1]); }, { passive: false });
  var drag = null;
  svg.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, vx: state.x, vy: state.y, moved: false }; });
  window.addEventListener('pointermove', function (e) {
    if (!drag) return; var r = svg.getBoundingClientRect(); var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    state.x = drag.vx - dx / r.width * (W / state.z); state.y = drag.vy - dy / r.height * (H / state.z); applyView();
  });
  window.addEventListener('pointerup', function () { drag = null; });
  window.addEventListener('resize', applyView);

  function select(id) {
    state.selected = id; var s = SITES.filter(function (x) { return x.id === id; })[0];
    var t = TYPES[s.type];
    document.getElementById('detail').innerHTML =
      '<span class="tag" style="color:' + t.color + '">' + t.label + '</span>' +
      '<h2 style="margin-top:10px">' + s.name + '</h2>' +
      '<div class="coord">' + s.lat.toFixed(4) + '° N, ' + s.lon.toFixed(4) + '° E · ±' + s.r + ' km · ' + s.when + '</div>' +
      '<p>' + s.text + '</p>' +
      '<p class="sources" style="margin-top:12px"><strong>Basis:</strong> ' + s.src + '</p>';
    draw();
  }

  var lg = document.getElementById('legend');
  Object.keys(TYPES).forEach(function (k) {
    var t = TYPES[k];
    var b = document.createElement('button'); b.className = 'chip'; b.setAttribute('aria-pressed', 'true');
    var icon = document.createElementNS(NS, 'svg'); icon.setAttribute('viewBox', '-10 -10 20 20');
    var g = el('g', {}, icon); shapeFor(k, t.color, 6, g);
    b.appendChild(icon);
    var sp = document.createElement('span'); sp.innerHTML = '<strong>' + t.label + '</strong><small>' + t.note + '</small>'; b.appendChild(sp);
    b.onclick = function () { state.hidden[k] = !state.hidden[k]; b.setAttribute('aria-pressed', state.hidden[k] ? 'false' : 'true'); draw(); };
    lg.appendChild(b);
  });

  svg.addEventListener('dblclick', function (e) { var p = toSvg(e); zoomAt(1.8, p[0], p[1]); });
  // Open zoomed on the central Tripoli sites, with Abu Salim selected.
  centerOn(13.185, 32.845, 2.6);
  select('abusalim');
})();
