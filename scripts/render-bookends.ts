// Intro and outro for the demo video, drawn frame by frame from real geographic data, then joined around the walkthrough.
//
//   node scripts/render-bookends.ts            render libya-intro.mp4 and libya-outro.mp4, then join
//                                              intro + libya-demo.mp4 + outro into libya-demo-final.mp4, verify it,
//                                              replace libya-demo.mp4 with it, shift captions.srt by the intro's length, clean up
//   node scripts/render-bookends.ts --no-join  only render the two clips (for checking them)
//
// Intro (12.8 s, beats in INTRO_BEATS): an orthographic wireframe globe over the Mediterranean and Africa, then three nested target brackets
// (North Africa, then Libya, then Tripoli) with a zoom at each lock, the title, a short hold and a 0.3 s fade to black.
// Outro (7 s): 0.8 s black, the outline of Libya draws itself (0.8–2.2 s), the title fades in (2.2–3.2 s), then a steady hold.
// Monochrome on #000000, 1 px lines, no glow and no shadows. The look is inspired by austere data-platform interfaces;
// it is our own design, with no company's name or logo.
// Geography: scripts/data/intro-geo.json and scripts/data/libya-outline.json, both Natural Earth (public domain).
// Fonts: Inter and JetBrains Mono, self-hosted in public/fonts (SIL Open Font License).
// Both clips are 1920x1080 at 60 fps, captured as PNG frames (./tmp-intro-frames/, ./tmp-outro-frames/) and encoded
// with the same settings as the walkthrough, so the joins are seamless.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { loadCues, buildAss, writeSrt } from './lib/demo-captions.ts';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
// VERTICAL=1: the same drawings at 1080x1920 for the vertical social cut (libya-intro-vertical.mp4, libya-outro-vertical.mp4;
// clips only, never joined). The globe and brackets are drawn at 0.5625 scale so they fit the narrower frame.
const VERT = !!process.env.VERTICAL, SUF = VERT ? '-vertical' : '';
const W = VERT ? 1080 : 1920, H = VERT ? 1920 : 1080, FPS = 60;
const INTRO_DUR = 12.8, OUTRO_DUR = 7.0;
// The walkthrough is lengthened by STRETCH without new recording: each caption scene (and the closing hold) gets exactly
// STRETCH times its length, the extra time added inside a moment where the screen is already still, so pans, scrubs and
// scrolls keep their native frame-by-frame motion (a plain setpts stretch would repeat every third frame and judder).
const STRETCH = +(process.env.STRETCH || 1);   // 1: the December 2026 walkthrough is recorded at its final pace
// Intro beats (seconds of the clip -> the drawing's own 4.5 s timeline): globe 0–2.2, bracket 1 (North Africa) 2.2–4.2,
// bracket 2 (Libya) 4.2–6.2, bracket 3 (Tripoli) and title 6.2–8.2, still hold 8.2–12.4, fade to black 12.4–12.8.
const INTRO_BEATS: [number, number][] = [[0, 0], [2.2, 1.0], [4.2, 1.8], [6.2, 2.6], [8.2, 3.6], [12.4, 4.2], [12.8, 4.5]];
export const INTRO_TICKS = [2.2, 4.2, 6.2];   // where the three brackets snap (scripts/score-demo.ts puts its ticks here)
function introTime(t: number) {
  for (let i = 1; i < INTRO_BEATS.length; i++) { const [a, x] = INTRO_BEATS[i - 1], [b, y] = INTRO_BEATS[i]; if (t <= b) return x + (y - x) * (t - a) / (b - a); }
  return INTRO_BEATS[INTRO_BEATS.length - 1][1];
}
const ENC = ['-c:v', 'libx264', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', '-r', String(FPS)];
const TAG = 'tripoli-demo:with-intro-and-outro';

const run = (cmd: string, args: string[]) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 }); return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') }; };
function probe(file: string) {
  const r = run('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames,width,height,r_frame_rate:format=duration:format_tags=comment', '-of', 'json', file]);
  if (!r.ok) return null;
  const j = JSON.parse(r.out), s = j.streams[0];
  return { frames: +s.nb_read_frames, w: s.width, h: s.height, rate: s.r_frame_rate, dur: +j.format.duration, comment: (j.format.tags || {}).comment || '' };
}
const decodesCleanly = (file: string) => { const r = run('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-']); return r.ok && !r.out.trim(); };

// ---------------------------------------------------------------- the drawing page (runs in the browser)
function pageHtml() {
  const font = (f: string) => pathToFileURL(path.join(ROOT, 'public/fonts', f)).href;
  const fontFile = (re: RegExp) => fs.readdirSync(path.join(ROOT, 'public/fonts')).find((f) => re.test(f))!;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Inter;src:url(${font(fontFile(/^inter-/))}) format('woff2');font-weight:100 900}
@font-face{font-family:'JetBrains Mono';src:url(${font(fontFile(/^jetbrains-mono-/))}) format('woff2');font-weight:100 800}
html,body{margin:0;background:#000}canvas{display:block}</style></head>
<body><canvas id="c" width="${W}" height="${H}"></canvas><script>${DRAW_JS}</script></body></html>`;
}

const DRAW_JS = String.raw`
const W = ${W}, H = ${H}, VK = ${VERT ? 0.5625 : 1};
const cv = document.getElementById('c'), g = cv.getContext('2d');
let GEO = null, LBY = null;
const rad = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
// cubic-bezier(x1,y1,x2,y2) easing, solved for y at x (as CSS does)
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t, Y = (t) => ((ay * t + by) * t + cy) * t, dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => { x = clamp(x, 0, 1); let t = x; for (let i = 0; i < 8; i++) { const e = X(t) - x, d = dX(t); if (Math.abs(e) < 1e-6 || !d) break; t -= e / d; } return Y(clamp(t, 0, 1)); };
}
const snap = bezier(0.16, 1, 0.3, 1);                 // fast ease-out, the lock-on curve
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);

// orthographic projection: centre lon/lat (degrees), scale R (px per radian), screen centre
function proj(cam) {
  const l0 = cam.lon * rad, p0 = cam.lat * rad, sp0 = Math.sin(p0), cp0 = Math.cos(p0);
  return (lon, lat) => {
    const l = lon * rad - l0, p = lat * rad, cp = Math.cos(p), sp = Math.sin(p), cl = Math.cos(l);
    const cosc = sp0 * sp + cp0 * cp * cl;
    return [W / 2 + cam.R * VK * cp * Math.sin(l), cam.cy - cam.R * VK * (cp0 * sp - sp0 * cp * cl), cosc > 0.02];
  };
}
function line(P, pts, close) {
  let pen = false;
  for (const [lon, lat] of pts) { const [x, y, v] = P(lon, lat); if (!v) { pen = false; continue; } if (!pen) { g.moveTo(x, y); pen = true; } else g.lineTo(x, y); }
  if (close && pts.length) { const [x, y, v] = P(pts[0][0], pts[0][1]); if (v && pen) g.lineTo(x, y); }
}
function strokeRings(P, rings, color, width, alpha, close = true) {
  if (alpha <= 0.002) return; g.save(); g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round';
  g.beginPath(); for (const r of rings) line(P, r, close); g.stroke(); g.restore();
}
function text(s, x, y, o) {
  g.save(); g.globalAlpha = o.alpha ?? 1; g.fillStyle = o.color || '#fff'; g.font = o.font; g.textBaseline = o.base || 'alphabetic';
  if ('letterSpacing' in g) g.letterSpacing = (o.track || 0) + 'px';
  g.textAlign = o.align || 'left'; g.fillText(s, x, y); g.restore();
}
const MONO = (px, w = 400) => w + ' ' + px + 'px "JetBrains Mono"';
const SANS = (px, w = 300) => w + ' ' + px + 'px Inter';
// sharp 1 px rectangle (half-pixel aligned)
function rect(x0, y0, x1, y1, color, alpha) {
  g.save(); g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = 1;
  const a = Math.round(Math.min(x0, x1)) + 0.5, b = Math.round(Math.min(y0, y1)) + 0.5, c = Math.round(Math.max(x0, x1)) - 0.5, d = Math.round(Math.max(y0, y1)) - 0.5;
  g.strokeRect(a, b, c - a, d - b); g.restore(); return [a, b, c, d];
}
function corners(r, len, color, alpha) {        // small crosshair marks at the four corners, outside the box
  const [a, b, c, d] = r; g.save(); g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = 1; g.beginPath();
  for (const [x, y, sx, sy] of [[a, b, -1, -1], [c, b, 1, -1], [a, d, -1, 1], [c, d, 1, 1]]) { g.moveTo(x + sx * 3, y); g.lineTo(x + sx * (3 + len), y); g.moveTo(x, y + sy * 3); g.lineTo(x, y + sy * (3 + len)); }
  g.stroke(); g.restore();
}
function graticule(P, step, color, alpha) {
  if (alpha <= 0.002) return; const rings = [];
  for (let lon = -180; lon < 180; lon += step) { const r = []; for (let lat = -80; lat <= 80; lat += 1) r.push([lon, lat]); rings.push(r); }
  for (let lat = -80; lat <= 80; lat += step) { const r = []; for (let lon = -180; lon <= 180; lon += 1) r.push([lon, lat]); rings.push(r); }
  strokeRings(P, rings, color, 1, alpha, false);
}
function fineGraticule(P, cam, step, color, alpha) {    // dense lines only near the view, sampled finely enough to stay straight
  if (alpha <= 0.002) return; const rings = [], L = Math.floor(cam.lon / step) * step, B = Math.floor(cam.lat / step) * step;
  for (let i = -8; i <= 8; i++) { const lon = L + i * step, r = []; for (let lat = B - 8 * step; lat <= B + 8 * step; lat += step / 10) r.push([lon, lat]); rings.push(r); }
  for (let i = -8; i <= 8; i++) { const lat = B + i * step, r = []; for (let lon = L - 8 * step; lon <= L + 8 * step; lon += step / 10) r.push([lon, lat]); rings.push(r); }
  strokeRings(P, rings, color, 1, alpha, false);
}
const box = (P, b) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const n = 24;
  for (let i = 0; i <= n; i++) for (const [lon, lat] of [[lerp(b[0], b[2], i / n), b[1]], [lerp(b[0], b[2], i / n), b[3]], [b[0], lerp(b[1], b[3], i / n)], [b[2], lerp(b[1], b[3], i / n)]]) { const [x, y] = P(lon, lat); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1]; };
const lerpBox = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const squareOf = (r, pad) => { const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, s = Math.max(r[2] - r[0], r[3] - r[1]) / 2 + pad; return [cx - s, cy - s, cx + s, cy + s]; };

// ---- camera: globe, then three locks; each zoom uses the lock-on curve, scale interpolated in log space
const NA = [-17.5, 14.5, 35.5, 37.8], LY = [9.31, 19.5, 25.15, 33.18], TRIP = [13.1913, 32.8872];
const KEY = [
  { t: 0.0, lon: 24, lat: 20, R: 430 },
  { t: 1.0, lon: 17, lat: 22, R: 470 },     // slow orbital drift during the opening second
  { t: 1.8, lon: 9, lat: 26.5, R: 1500 },   // North Africa
  { t: 2.6, lon: 17.2283, lat: 26.3351, R: 3300 },   // Libya
  { t: 3.35, lon: 13.1913, lat: 32.8872, R: 26000 }, // Tripoli
];
function camera(t) {
  let k = 0; while (k < KEY.length - 2 && t >= KEY[k + 1].t) k++;
  const a = KEY[k], b = KEY[k + 1], u = seg(t, a.t, b.t), e = k === 0 ? smooth(u) : snap(u);
  return { lon: lerp(a.lon, b.lon, e), lat: lerp(a.lat, b.lat, e), R: Math.exp(lerp(Math.log(a.R), Math.log(b.R), e)), cy: lerp(k < 3 ? H / 2 : H / 2, H / 2 - 70, k >= 3 ? e : 0) };
}

window.drawIntro = function (t, frame, total) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const cam = camera(Math.min(t, 3.35)), P = proj(cam);
  // the globe: limb, graticule and land, then finer detail as the camera comes down
  const globeA = 1 - smooth(seg(cam.R, 1600, 5000));
  if (globeA > 0) { g.save(); g.globalAlpha = globeA; g.strokeStyle = '#333'; g.lineWidth = 1; g.beginPath(); g.arc(W / 2, cam.cy, cam.R * VK, 0, 2 * Math.PI); g.stroke(); g.restore(); }
  graticule(P, 10, '#333', 1 - smooth(seg(cam.R, 4000, 9000)));
  fineGraticule(P, cam, 1, '#262626', smooth(seg(cam.R, 3500, 9000)));
  strokeRings(P, GEO.land110, '#888', 1, 1 - smooth(seg(cam.R, 900, 1700)));
  const midA = smooth(seg(cam.R, 900, 1700)) * (1 - smooth(seg(cam.R, 9000, 16000)));
  strokeRings(P, GEO.countries50.filter((c) => c.a3 !== 'LBY').flatMap((c) => c.rings), '#888', 1, midA);
  const lyLock = smooth(seg(t, 1.9, 2.5));
  strokeRings(P, LBY, '#fff', 1, midA * lerp(0, 1, lyLock) + midA * 0.55 * (1 - lyLock));
  strokeRings(P, GEO.coast10, '#888', 1, smooth(seg(cam.R, 9000, 16000)), false);
  // Libya's coast in white at the close zoom: the western Tripolitania coast and the Cyrenaica arc
  strokeRings(P, GEO.coast10.filter((s) => s.some(([lon, lat]) => lon > 11.5 && lon < 25.2 && lat < 33.3)), '#fff', 1, smooth(seg(cam.R, 9000, 16000)), false);

  // ---- HUD metadata, corners
  const hudA = smooth(seg(t, 0.15, 0.6));
  text('ONTOLOGY // GEOSPATIAL INDEX', 56, 64, { font: MONO(14), color: '#888', track: 3.2, alpha: hudA });
  text('1911 — PRESENT', W - 56, 64, { font: MONO(14), color: '#888', track: 3.2, align: 'right', alpha: hudA });
  text('LAT ' + cam.lat.toFixed(4) + '°  LON ' + cam.lon.toFixed(4) + '°  SCALE 1:' + Math.round(6371000 / cam.R * 3779.5 / 1000).toLocaleString('en-US') + 'K', 56, H - 52, { font: MONO(13), color: '#555', track: 2, alpha: hudA });
  text('FRAME ' + String(frame).padStart(3, '0') + ' / ' + total, W - 56, H - 52, { font: MONO(13), color: '#555', track: 2, align: 'right', alpha: hudA });
  g.save(); g.globalAlpha = hudA; g.strokeStyle = '#555'; g.lineWidth = 1; g.beginPath();
  for (const [x, y, sx, sy] of [[40, 40, 1, 1], [W - 40, 40, -1, 1], [40, H - 40, 1, -1], [W - 40, H - 40, -1, -1]]) { g.moveTo(x + 0.5 * sx, y + 0.5 * sy + 18 * sy); g.lineTo(x + 0.5 * sx, y + 0.5 * sy); g.lineTo(x + 0.5 * sx + 18 * sx, y + 0.5 * sy); }
  g.stroke(); g.restore();

  // ---- bracket 1: two hairlines sweep in and cross, then a box snaps inward onto North Africa
  const b1 = box(P, NA), c1 = [(b1[0] + b1[2]) / 2, (b1[1] + b1[3]) / 2];
  if (t >= 1.0) {
    const sw = snap(seg(t, 1.0, 1.28)), hy = lerp(0, c1[1], sw), vx = lerp(0, c1[0], sw), hairA = 1 - smooth(seg(t, 1.5, 1.75));
    g.save(); g.globalAlpha = hairA; g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, Math.round(hy) + 0.5); g.lineTo(W, Math.round(hy) + 0.5); g.moveTo(Math.round(vx) + 0.5, 0); g.lineTo(Math.round(vx) + 0.5, H); g.stroke(); g.restore();
    if (t >= 1.22) {
      const k = snap(seg(t, 1.22, 1.8)), from = [c1[0] - W, c1[1] - H, c1[0] + W, c1[1] + H];
      const r = rect(...lerpBox(from, b1, k), t < 1.8 ? '#fff' : '#555', 1);
      text('AOI-01 // NORTH AFRICA', r[0], r[1] - 12, { font: MONO(13), color: t < 1.8 ? '#fff' : '#555', track: 2.4, alpha: smooth(seg(t, 1.45, 1.65)) });
    }
  }
  // ---- bracket 2: a nested square converges onto Libya, corner crosshairs, centroid readout
  const b2 = squareOf(box(P, LY), 26);
  if (t >= 1.8) {
    const k = snap(seg(t, 1.8, 2.5)), r = rect(...lerpBox(b1, b2, k), t < 2.6 ? '#fff' : '#555', 1);
    corners(r, 10, t < 2.6 ? '#fff' : '#555', smooth(seg(t, 2.2, 2.4)));
    const ra = smooth(seg(t, 2.25, 2.45));
    text('SECTOR // LIBYA', r[0], r[1] - 12, { font: MONO(13), color: t < 2.6 ? '#fff' : '#555', track: 2.4, alpha: ra });
    text('26.3351° N, 17.2283° E', r[2], r[3] + 24, { font: MONO(13), color: t < 2.6 ? '#fff' : '#555', track: 2, align: 'right', alpha: ra });
  }
  // ---- bracket 3: the tight lock on Tripoli, then the title
  if (t >= 2.6) {
    const [tx, ty] = P(TRIP[0], TRIP[1]), s = 54, tgt = [tx - s, ty - s, tx + s, ty + s];
    const k = snap(seg(t, 2.6, 3.2)), r = rect(...lerpBox(b2, tgt, k), '#fff', 1);
    const lockA = smooth(seg(t, 3.05, 3.2));
    corners(r, 8, '#fff', lockA);
    g.save(); g.globalAlpha = lockA; g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath();      // centre cross
    const X = Math.round(tx) + 0.5, Y = Math.round(ty) + 0.5; g.moveTo(X - 8, Y); g.lineTo(X - 3, Y); g.moveTo(X + 3, Y); g.lineTo(X + 8, Y); g.moveTo(X, Y - 8); g.lineTo(X, Y - 3); g.moveTo(X, Y + 3); g.lineTo(X, Y + 8); g.stroke(); g.restore();
    text('32.8872° N, 13.1913° E // TRIPOLI', r[2] + 18, r[1] + 14, { font: MONO(13), color: '#fff', track: 2, alpha: lockA });
    const ta = smooth(seg(t, 3.15, 3.45)), rise = (1 - snap(seg(t, 3.15, 3.5))) * 8;
    text('LIBYA // 1911 — PRESENT', W / 2, r[3] + 120 + rise, { font: SANS(46, 300), color: '#fff', track: 14, align: 'center', alpha: ta });
    text('HISTORICAL ONTOLOGY & MEMORIAL ARCHIVE', W / 2, r[3] + 166 + rise, { font: MONO(15), color: '#888', track: 6, align: 'center', alpha: smooth(seg(t, 3.25, 3.55)) });
  }
  // ---- hold, then a 0.3 s fade to black
  const fade = smooth(seg(t, 4.2, 4.5));
  if (fade > 0) { g.globalAlpha = fade; g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
};

window.drawOutro = function (t) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  if (t < 0.8) return;
  // equirectangular with the cosine of Libya's mid-latitude: true shape at this size
  const k = Math.cos(26.3 * rad), xs = LBY[0].map((p) => p[0] * k), ys = LBY[0].map((p) => p[1]);
  const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
  const S = (H > W ? 640 : 560) / (maxy - miny), cx = W / 2, cy = H > W ? H / 2 - 120 : 470, mx = (minx + maxx) / 2, my = (miny + maxy) / 2;
  const u = seg(t, 0.8, 2.2), sc = lerp(0.95, 1, snap(u));
  const pt = (lon, lat) => [cx + (lon * k - mx) * S * sc, cy - (lat - my) * S * sc];
  const pts = LBY[0].map(([lon, lat]) => pt(lon, lat));
  const bb = [pt(minx / k, maxy), pt(maxx / k, miny)];
  // faint tactical grid inside the frame, every 2 degrees
  const gridA = smooth(seg(t, 1.0, 2.2)) * 0.07;
  g.save(); g.globalAlpha = gridA; g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath();
  for (let lon = 10; lon <= 25; lon += 2) { const x = Math.round(pt(lon, 0)[0]) + 0.5; g.moveTo(x, bb[0][1] - 30); g.lineTo(x, bb[1][1] + 30); }
  for (let lat = 20; lat <= 33; lat += 2) { const y = Math.round(pt(0, lat)[1]) + 0.5; g.moveTo(bb[0][0] - 30, y); g.lineTo(bb[1][0] + 30, y); }
  g.stroke(); g.restore();
  // the outline draws itself along its length, with the faint fill coming up underneath
  let L = 0; const seglen = [0]; for (let i = 1; i < pts.length; i++) { L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seglen.push(L); }
  const drawn = snap(u) * L;
  g.save(); g.globalAlpha = smooth(seg(t, 1.5, 2.2)); g.fillStyle = 'rgba(255,255,255,0.04)'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.restore();
  g.save(); g.strokeStyle = '#fff'; g.lineWidth = 1.75; g.lineJoin = 'round'; g.lineCap = 'round'; g.globalAlpha = smooth(seg(t, 0.8, 1.1)); g.beginPath();
  for (let i = 0; i < pts.length; i++) { if (seglen[i] > drawn) { const j = i - 1, f = (drawn - seglen[j]) / (seglen[i] - seglen[j] || 1); g.lineTo(lerp(pts[j][0], pts[i][0], f), lerp(pts[j][1], pts[i][1], f)); break; } i ? g.lineTo(...pts[i]) : g.moveTo(...pts[i]); }
  if (drawn >= L) g.closePath(); g.stroke(); g.restore();
  // precision corner ticks and coordinates
  const ca = smooth(seg(t, 1.7, 2.2)), r = [bb[0][0] - 30, bb[0][1] - 30, bb[1][0] + 30, bb[1][1] + 30].map((v, i) => (i % 2 ? Math.round(v) : Math.round(v)) + 0.5);
  g.save(); g.globalAlpha = ca; g.strokeStyle = '#888'; g.lineWidth = 1; g.beginPath();
  for (const [x, y, sx, sy] of [[r[0], r[1], 1, 1], [r[2], r[1], -1, 1], [r[0], r[3], 1, -1], [r[2], r[3], -1, -1]]) { g.moveTo(x, y + 16 * sy); g.lineTo(x, y); g.lineTo(x + 16 * sx, y); }
  g.stroke(); g.restore();
  text(maxy.toFixed(2) + '° N  ' + (minx / k).toFixed(2) + '° E', r[0], r[1] - 10, { font: MONO(12), color: '#555', track: 1.5, alpha: ca });
  text(miny.toFixed(2) + '° N  ' + (maxx / k).toFixed(2) + '° E', r[2], r[3] + 22, { font: MONO(12), color: '#555', track: 1.5, align: 'right', alpha: ca });
  // the title, 0.2 s after the outline lands
  const ta = smooth(seg(t, 2.2, 3.2));
  text('LIBYA // 1911 — PRESENT', W / 2, r[3] + 96, { font: SANS(30, 300), color: '#fff', track: 12.6, align: 'center', alpha: ta });
};
window.setData = (geo, ly) => { GEO = geo; LBY = ly; };
`;

async function render(kind: 'intro' | 'outro', page: any) {
  const dir = path.join(ROOT, (kind === 'intro' ? 'tmp-intro-frames' : 'tmp-outro-frames') + SUF), out = path.join(ROOT, `libya-${kind}${SUF}.mp4`);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const dur = kind === 'intro' ? INTRO_DUR : OUTRO_DUR, n = Math.round(dur * FPS);
  for (let f = 0; f < n; f++) {
    const url: string = await page.evaluate(([k, t, f, n]: [string, number, number, number]) => { (window as any)[k === 'intro' ? 'drawIntro' : 'drawOutro'](t, f, n); return (document.getElementById('c') as HTMLCanvasElement).toDataURL('image/png'); }, [kind, kind === 'intro' ? introTime(f / FPS) : f / FPS, f, n]);
    fs.writeFileSync(path.join(dir, `f${String(f).padStart(4, '0')}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
  const enc = run('ffmpeg', ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(dir, 'f%04d.png'), ...ENC, out]);
  const p = enc.ok ? probe(out) : null;
  const ok = !!p && p.frames === n && p.w === W && p.h === H && Math.abs(p.dur - dur) < 1 / FPS && decodesCleanly(out);
  console.log(`${kind}: ${ok ? 'ok' : 'FAILED'} ${out} ${p ? p.dur.toFixed(3) + ' s, ' + p.frames + ' frames' : enc.out.slice(0, 400)}`);
  if (!ok) throw new Error(kind + ' clip did not verify');
  return dir;
}

/** Where to add each scene's extra time: inside its longest run of still frames (after the 1.6 s caption reveal), in the
 *  middle of that run, so the added frames repeat a picture that was not moving anyway. Returns the loop filters (one per
 *  scene, frame indices adjusted for the frames added before it) and the captions mapped onto the stretched timeline. */
export function stretchPlan(clean: string, cues: { start: number; end: number; tag: string; text: string; panel?: boolean }[]) {
  const out = run('ffmpeg', ['-v', 'error', '-i', clean, '-vf', 'tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-']).out;
  const d = [0, ...[...out.matchAll(/YAVG=([\d.]+)/g)].map((m) => +m[1])];        // d[i]: change from frame i-1 to frame i
  const srcFrames = d.length;
  const scenes = cues.map((c) => [c.start, c.end] as [number, number]);
  const last = scenes[scenes.length - 1][1]; if (last < srcFrames) scenes.push([last, srcFrames]);   // the closing hold
  const holds: { at: number; extra: number }[] = [];
  for (const [s, e] of scenes) {
    const extra = Math.round((e - s) * (STRETCH - 1));
    let best = [-1, 0], i = Math.min(e - 1, s + Math.round(1.6 * FPS));
    while (i < e) { if (d[i] < 0.02) { let j = i; while (j < e && d[j] < 0.02) j++; if (j - i > best[1]) best = [i, j - i]; i = j; } else i++; }
    let at = best[0] >= 0 ? best[0] + Math.floor(best[1] / 2) : s;
    if (best[0] < 0) { let m = Infinity; for (let k = s + 1; k < e; k++) if (d[k] < m) { m = d[k]; at = k; } }
    holds.push({ at, extra });
  }
  let added = 0; const filters: string[] = [];
  for (const h of holds) { if (h.extra > 0) filters.push(`loop=loop=${h.extra}:size=1:start=${h.at + added},`); added += h.extra; }
  const shift = (f: number) => f + holds.filter((h) => h.at < f).reduce((a, h) => a + h.extra, 0);   // a frame's new index
  const mapped = cues.map((c) => ({ ...c, start: shift(c.start), end: shift(c.end) }));
  return { filter: filters.join(''), cues: mapped, srcFrames, outFrames: srcFrames + added, holds };
}

async function main() {
  const join = !process.argv.includes('--no-join') && !VERT;
  const clean = path.join(ROOT, 'libya-demo-clean.mp4'), demo = path.join(ROOT, 'libya-demo.mp4'), final = path.join(ROOT, 'libya-demo-final.mp4');
  if (join) {
    const d = fs.existsSync(clean) ? probe(clean) : null;
    if (!d) throw new Error('libya-demo-clean.mp4 (the uncaptioned walkthrough) is missing: record it first (node scripts/record-demo.ts).');
    if (d.w !== W || d.h !== H || d.rate !== '60/1') throw new Error('libya-demo-clean.mp4 is not 1920x1080 at 60 fps');
  }
  const geo = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/data/intro-geo.json'), 'utf8'));
  const ly = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/data/libya-outline.json'), 'utf8'));
  const html = path.join(ROOT, `tmp-intro-frames${SUF}.html`);
  fs.writeFileSync(html, pageHtml());
  const browser = await chromium.launch();
  const made: string[] = [html];
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(0);
    await page.goto(pathToFileURL(html).href);
    await page.evaluate(async ([g, l]: any) => { (window as any).setData(g, [l.ring]); await document.fonts.load('300 46px Inter'); await document.fonts.load('400 14px "JetBrains Mono"'); }, [geo, ly]);
    const fontsOk = await page.evaluate(() => document.fonts.check('300 46px Inter') && document.fonts.check('400 14px "JetBrains Mono"'));
    if (!fontsOk) throw new Error('fonts did not load');
    made.push(await render('intro', page), await render('outro', page));
  } finally { await browser.close(); }
  if (!join) { for (const m of made) if (m.endsWith('.html')) fs.rmSync(m, { force: true }); console.log('clips rendered; not joined (--no-join)'); return; }

  // captions on the final timeline: the walkthrough starts after the intro, so every caption moves by its length
  const raw = loadCues(ROOT, FPS), ass = path.join(ROOT, 'captions.ass');
  const plan = stretchPlan(clean, raw), cues = plan.cues;
  console.log(`walkthrough stretched ${STRETCH}x: ${plan.srcFrames} -> ${plan.outFrames} frames (${(plan.outFrames / FPS).toFixed(2)} s), extra time added at ${plan.holds.map((h) => (h.at / FPS).toFixed(1) + ' s').join(', ')}`);
  fs.writeFileSync(ass, buildAss(cues, INTRO_DUR, FPS));
  writeSrt(cues, INTRO_DUR, path.join(ROOT, 'captions.srt'), FPS);
  console.log(`captions.ass and captions.srt written: ${cues.length} captions, shifted +${INTRO_DUR.toFixed(3)} s`);

  // intro + clean walkthrough + outro, then the captions burned over the joined timeline, in one encode
  const intro = path.join(ROOT, 'libya-intro.mp4'), outro = path.join(ROOT, 'libya-outro.mp4');
  const parts = [intro, clean, outro].map(probe);
  if (parts.some((p) => !p || p.w !== W || p.h !== H || p.rate !== '60/1')) throw new Error('a part is not 1920x1080 at 60 fps: ' + JSON.stringify(parts));
  const r = run('ffmpeg', ['-y', '-v', 'error', '-i', intro, '-i', clean, '-i', outro, '-filter_complex', `[1:v]${plan.filter}setpts=N/${FPS}/TB[w];[0:v][w][2:v]concat=n=3:v=1:a=0,ass=${path.basename(ass)},format=yuv420p[v]`, '-map', '[v]', ...ENC, '-metadata', `comment=${TAG}`, final], );
  const want = parts[0]!.frames + plan.outFrames + parts[2]!.frames, got = r.ok ? probe(final) : null;
  // the last caption must end before the outro starts, the first must start after the intro
  const firstStart = cues[0].start / FPS + INTRO_DUR, lastEnd = cues[cues.length - 1].end / FPS + INTRO_DUR, outroAt = INTRO_DUR + plan.outFrames / FPS;
  const timingOk = firstStart >= INTRO_DUR - 1e-6 && lastEnd <= outroAt + 1e-6;
  const ok = !!got && got.frames === want && Math.abs(got.dur - want / FPS) < 2 / FPS && got.comment === TAG && timingOk && decodesCleanly(final);
  console.log(ok ? `verified ${final}: ${got!.dur.toFixed(3)} s = intro ${parts[0]!.dur.toFixed(2)} + walkthrough ${(plan.outFrames / FPS).toFixed(2)} (from ${parts[1]!.dur.toFixed(2)}) + outro ${parts[2]!.dur.toFixed(2)}, ${got!.frames} frames; captions ${firstStart.toFixed(2)}–${lastEnd.toFixed(2)} s, outro at ${outroAt.toFixed(2)} s; decodes cleanly` : `join NOT verified: ${r.out.slice(0, 600)} ${JSON.stringify(got)} timing ${timingOk}`);
  if (!ok) { process.exitCode = 1; return; }
  // readability check frames: one per caption, after it has fully streamed in (kept only if KEEP_CHECKS=1)
  if (process.env.KEEP_CHECKS) for (const [i, c] of cues.entries()) run('ffmpeg', ['-y', '-v', 'error', '-ss', ((c.start / FPS) + INTRO_DUR + 2.2).toFixed(2), '-i', final, '-frames:v', '1', path.join(ROOT, `check-caption-${String(i + 1).padStart(2, '0')}.png`)]);
  fs.copyFileSync(final, demo);   // libya-demo-final.mp4 is kept; libya-demo.mp4 is the same cut
  for (const m of [...made, intro, outro]) fs.rmSync(m, { recursive: true, force: true });
  console.log('libya-demo-final.mp4 kept and copied over libya-demo.mp4; temporary intro, outro and frame files removed (libya-demo-clean.mp4 kept as the uncaptioned master)');
}
if (process.argv[1] && /render-bookends\.ts$/.test(process.argv[1])) await main();   // importable for checks
