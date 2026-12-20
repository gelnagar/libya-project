// Records a narrated demo of the map as libya-demo.mp4 (1920x1080, 60 fps, burned-in subtitles from captions.srt).
//
//   1. serve the site at http://localhost:3000 (e.g. `cd public && python3 -m http.server 3000`)
//   2. node scripts/record-demo.ts            (Node 22+ runs TypeScript directly; Playwright and ffmpeg must be installed)
//      DEMO_URL=http://localhost:3000/ to point elsewhere
//
// How it stays smooth: the page's clock is installed before the site loads and then paused, so time inside the page only
// moves when this script advances it: exactly 16 ms per video frame (one animation frame each). Every frame is captured
// as a PNG into ./tmp-frames/ no matter how long the capture takes, so heavy map pans cannot drop or tear frames, and
// ffmpeg stitches them at 60 fps. (Page time runs at 16 ms per 16.7 ms of video: 4% slow, which keeps exactly one map
// update per frame.) CSS transitions are switched off for the same reason: they run on the wall clock, which this script
// does not control, so they would pop rather than animate. A first, unfilmed pass over the same tour fills the browser
// cache so no map tile loads in mid-shot.
//
// Timeouts: this is a standalone script, not a @playwright/test spec, so there is no test timeout to lift
// (test.setTimeout(0) belongs to the test runner); every page timeout is set to 0 (none) instead.
// The selectors and positions come from inspecting the live page at 1920x1080 (Playwright MCP, December 2026); positions
// are re-read from the page at run time because the layout moves with the timeline bar and open panels.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const URL_ = process.env.DEMO_URL || 'http://localhost:3000/';
const FRAMES = 'tmp-frames', OUT = 'libya-demo.mp4', CLEAN = 'libya-demo-clean.mp4', SRT = 'captions.srt', JSON_ = 'captions.json';
const FPS = 60, STEP = 16, W = 1920, H = 1080;
const ABU_SALIM: [number, number] = [32.8333, 13.1739];

type Cue = { start: number; end: number; tag: string; text: string };
const cues: Cue[] = [];
let frame = 0;
let filming = false;
let page: any;
const cursor = { x: W / 2, y: H / 2, press: 0, dirty: true };

const log = (...a: unknown[]) => console.log(`[${(frame / FPS).toFixed(2)}s f${frame}]`, ...a);
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** One video frame: advance the page clock by one animation frame, draw the cursor, capture. */
async function shot() {
  await page.clock.runFor(STEP);
  if (!filming) return;
  if (cursor.dirty || cursor.press > 0) {
    await page.evaluate(([x, y, s]: number[]) => { const c = document.getElementById('__demo_cursor'); if (c) c.style.transform = `translate(${x - 3}px,${y - 2}px) scale(${s})`; }, [cursor.x, cursor.y, cursor.press > 0 ? 0.82 : 1]);
    cursor.dirty = false; if (cursor.press > 0) cursor.press--;
  }
  await page.screenshot({ path: `${FRAMES}/f${String(frame).padStart(6, '0')}.png`, scale: 'css', caret: 'hide' });
  frame++;
}
async function hold(seconds: number) {
  const n = Math.round(seconds * FPS);
  if (!filming) { await page.clock.runFor(n * STEP); return; }
  for (let i = 0; i < n; i++) await shot();
}
/** Move the cursor along an eased path: 50 steps, one per frame, each a real mouse move (hover states follow). */
async function glide(x: number, y: number, steps = 50) {
  const x0 = cursor.x, y0 = cursor.y;
  for (let i = 1; i <= steps; i++) {
    const e = ease(i / steps);
    cursor.x = x0 + (x - x0) * e; cursor.y = y0 + (y - y0) * e; cursor.dirty = true;
    if (filming || i === steps) await page.mouse.move(cursor.x, cursor.y);
    await shot();
  }
}
async function centre(sel: string): Promise<[number, number]> {
  const loc = page.locator(sel).first();
  await loc.waitFor({ state: 'visible' });
  const b = await loc.boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
}
async function clickAt(x: number, y: number) {
  await glide(x, y);
  cursor.press = 8;
  await page.mouse.click(x, y);
  await shot();
}
const click = async (sel: string) => { const [x, y] = await centre(sel); await clickAt(x, y); };
/** Drag with the mouse button held, eased, one step per frame. */
async function drag(x1: number, y1: number, seconds: number, x0 = cursor.x, y0 = cursor.y) {
  await page.mouse.move(x0, y0); await page.mouse.down();
  const n = Math.round(seconds * FPS);
  for (let i = 1; i <= n; i++) {
    const e = ease(i / n);
    cursor.x = x0 + (x1 - x0) * e; cursor.y = y0 + (y1 - y0) * e; cursor.dirty = true;
    if (filming || i === n) await page.mouse.move(cursor.x, cursor.y);
    await shot();
  }
  await page.mouse.up(); await shot();
}
/** Scroll a panel smoothly to a position, one step per frame. */
async function scrollTo(sel: string, top: number, seconds: number) {
  const s0: number = await page.evaluate((s: string) => document.querySelector(s)!.scrollTop, sel);
  const n = Math.round(seconds * FPS);
  for (let i = 1; i <= n; i++) {
    const y = s0 + (top - s0) * ease(i / n);
    if (filming || i === n) await page.evaluate(([s, v]: [string, number]) => { document.querySelector(s)!.scrollTop = v; }, [sel, y]);
    await shot();
  }
}
const fly = (lat: number, lon: number, z: number, sec: number) => page.evaluate(([a, b, c, d]: number[]) => (window as any).ATLAS_API.map.flyTo([a, b], c, { duration: d }), [lat, lon, z, sec]);
const mapPoint = (lat: number, lon: number): Promise<[number, number]> => page.evaluate(([a, b]: number[]) => { const m = (window as any).ATLAS_API.map, p = m.latLngToContainerPoint([a, b]), r = m.getContainer().getBoundingClientRect(); return [r.left + p.x, r.top + p.y]; }, [lat, lon]);
/** x on the timeline for a year: the app's own scale (public/app.js tx(): 1905–68 and 2012–26 compressed). */
async function timelineX(year: number): Promise<[number, number]> {
  const b = await page.locator('#timeline .tl-hit').boundingBox();
  const F = [0, 0.085, 0.10, 0.925, 0.94, 1], A = 1905, B = 1969, C = 2012, D = 2026;
  const f = year < B ? F[0] + (F[1] - F[0]) * Math.max(0, year - A) / (B - A) : year <= C ? F[2] + (F[3] - F[2]) * (year - B) / (C - B) : F[4] + (F[5] - F[4]) * (Math.min(year, D) - C) / (D - C);
  return [b.x + f * b.width, b.y + b.height * 0.35];
}
/** A caption block: the actions run, then the shot holds until the block has lasted exactly `seconds`. */
async function block(seconds: number, tag: string, text: string, actions: () => Promise<void>) {
  const start = frame;
  await actions();
  const want = start + Math.round(seconds * FPS);
  if (filming) { while (frame < want) await shot(); } else await page.clock.runFor(Math.max(0, want - frame) * STEP);
  if (filming) { cues.push({ start, end: frame, tag, text }); log('block done:', text.slice(0, 50)); }
  else await page.waitForLoadState('networkidle');     // warm-up pass: let every tile of this shot reach the cache
}

async function tour() {
  // 3-second buffer of frames before the first action, then a slow look across the city
  await block(8, 'OVERVIEW // TRIPOLI · 1911 — PRESENT', 'Tripoli: Open Source is an analysis workspace that fuses map layers, declassified files and rights reporting into one sourced record of Libya, 1911 to the present.', async () => {
    await hold(3);
    await glide(1000, 470, 90);
  });
  await block(7.5, 'GEOSPATIAL // ZOOM · STREET SCALE', 'Zooming in re-draws the city at street level. Every marker is a sourced record, placed only where the documents put it; a ring marks where they are uncertain.', async () => {
    const [zx, zy] = await centre('.leaflet-control-zoom-in');
    await glide(zx, zy); cursor.press = 8; await shot();
    // the zoom control's own CSS animation runs on the wall clock, so the same one-level zoom is flown on the page clock
    await fly(32.846, 13.190, 14, 1.4); await hold(1.5);
  });
  await block(7.5, 'GEOSPATIAL // PAN · ABU SALIM — HADBA', 'Panning south from the old city into Abu Salim and Hadba: prisons, security compounds and killing sites of the Gaddafi years lie a few kilometres apart.', async () => {
    await glide(1250, 640, 50);
    await drag(1000, 300, 2.2);
    await hold(1);
  });
  await block(8, 'LAYER FILTER // PRISONS & SECURITY', 'Filtering the spatial layers: one click isolates prisons, interrogation sites and security services, the system in which political prisoners were held without trial.', async () => {
    await click('#btn-layers');
    await hold(0.2);
    await click('#drawer button:text-is("Prisons & security")');
  });
  await block(8, 'TIMELINE // 1911 — PRESENT', 'Scrubbing the timeline from the Italian invasion of 1911 to today: the workspace cross-references every record by year, so each era can be read against the map.', async () => {
    await click('#drawer button:text-is("All types")');
    await click('#btn-layers');
    const [x0, y0] = await timelineX(1911), [x1] = await timelineX(2025);
    await glide(x0, y0);
    const n = Math.round(4 * FPS);
    for (let i = 1; i <= n; i++) { cursor.x = x0 + (x1 - x0) * ease(i / n); cursor.dirty = true; if (filming || i === n) await page.mouse.move(cursor.x, y0); await shot(); }
  });
  await block(8, 'TIMELINE // 1969 — 2011 · GADDAFI ERA', 'Dragging across 1969 to 2011 filters the entire map to Gaddafi’s 42 years in power, the period this archive was built to document, record by record.', async () => {
    const [x0, y0] = await timelineX(1969), [x1] = await timelineX(2011);
    await glide(x0, y0);
    await drag(x1, y0, 2.2, x0, y0);
  });
  await block(8, 'MEMORIAL // IN MEMORY', 'In memory: about 1,200 men killed in Abu Salim prison on 29 June 1996, students hanged in public, exiles hunted abroad. Each number on this page cites its source.', async () => {
    await click('#btn-memorial');
    await hold(0.5);
    await glide(960, 400, 60);
  });
  await block(8, 'MEMORIAL // THE COUNTED AND THE UNCOUNTED', 'Each solid dot is one counted person, about 1,839 in all. The fading dots that follow stand for the uncounted dead, whose names may never be known.', async () => {
    const max: number = await page.evaluate(() => { const e = document.getElementById('mem-body')!; return e.scrollHeight - e.clientHeight; });
    await scrollTo('#mem-body', max, 6);
  });
  await block(8, 'DOSSIER // ABU SALIM MASSACRE · 28–29 JUNE 1996', 'The archival dossier on the Abu Salim massacre, 28–29 June 1996, rebuilds the killing hour by hour from survivor testimony and human-rights reports.', async () => {
    await click('#mem-body li:has-text("The men of Abu Salim") button:has-text("Where")');
    await hold(0.2);
    await glide(1720, 520, 60);
  });
  await block(8, 'DOSSIER // CONFLICTING REPORTING', 'Where sources disagree, the dossier says so: survivor dates, early death tolls and the final count sit side by side, each with its citation, not smoothed over.', async () => {
    const top: number = await page.evaluate(() => { const b = document.getElementById('sheet-body')!, h = [...b.querySelectorAll('h3, summary')].find((x) => /Conflicting|Reporting/.test(x.textContent || '')); return h ? Math.max(0, (h as HTMLElement).getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop - 140) : 600; });
    await scrollTo('#sheet-body', top, 3);
  });
  await block(8, 'DOSSIER // SOURCES & PROVENANCE', 'Every claim traces back to a document: rights reports, press archives and declassified files, each linked to a saved copy so the record outlives the original page.', async () => {
    const top: number = await page.evaluate(() => { const b = document.getElementById('sheet-body')!, h = [...b.querySelectorAll('h3, summary')].find((x) => /^Sources/.test((x.textContent || '').trim())); return h ? Math.min(b.scrollHeight - b.clientHeight, (h as HTMLElement).getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop - 40) : 1500; });
    await scrollTo('#sheet-body', top, 4);
  });
  await block(8, 'IMAGERY // DECLASSIFIED FRAME · 1983', 'Then and now: a declassified 1983 spy-satellite frame laid over today’s city shows Abu Salim prison thirteen years before the massacre.', async () => {
    await scrollTo('#sheet-body', 0, 1.5);
    await click('#sheet button:has-text("Then and now")');
    await hold(1.4);
  });
  await block(8, 'IMAGERY // THEN AND NOW', 'Dragging the handle moves between 1983 and today. Grounding testimony in physical evidence is how this archive remembers people who were never given a trial.', async () => {
    const [sx, sy] = await centre('.swipe');
    await glide(sx, sy);
    const [mx] = await mapPoint(...ABU_SALIM);
    await drag(Math.max(140, mx - 260), sy, 1.6, sx, sy);
    await drag(Math.min(1500, mx + 220), sy, 2.0);
  });
  // 3-second buffer after the final action
  await hold(3);
}

async function prepare() {
  await page.goto(URL_, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);                     // let the map tiles and markers settle (clock still running freely)
  if (await page.locator('#gate-visitor').isVisible()) { await page.click('#gate-visitor'); await page.waitForLoadState('networkidle'); }
  // the 1911–present timeline bar is a layer setting ("Timeline bar"); switch it on if it is off
  await page.evaluate(() => { const cb = document.getElementById('tg-timeline') as HTMLInputElement | null; if (cb && !cb.checked) (cb.closest('label') as HTMLElement).click(); const d = document.body; if (d.classList.contains('drawer-open')) (document.getElementById('btn-layers') as HTMLElement).click(); });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);
  const now: number = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 500);                 // from here on, time moves only when shot() moves it
  await page.clock.runFor(500);
  cursor.x = W / 2; cursor.y = H / 2; cursor.dirty = true; await page.mouse.move(cursor.x, cursor.y);
}

function srtTime(f: number) { const ms = Math.round((f / FPS) * 1000), p = (n: number, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; }
function wrap(t: string, max = 82) { const out: string[] = []; let line = ''; for (const w of t.split(' ')) { if ((line + ' ' + w).trim().length > max) { out.push(line); line = w; } else line = (line + ' ' + w).trim(); } if (line) out.push(line); return out.join('\n'); }
function writeSrt(total: number) {
  // captions.json: the same captions with their tag lines and exact frames (scripts/render-bookends.ts builds captions.ass from it)
  fs.writeFileSync(JSON_, JSON.stringify({ fps: FPS, frames: total, cues: cues.filter((c) => c.start < total).map((c) => ({ ...c, end: Math.min(c.end, total) })) }, null, 1) + '\n');
  const body = cues.filter((c) => c.start < total).map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(Math.min(c.end, total) - 1)}\n${wrap(c.text)}\n`).join('\n');
  fs.writeFileSync(SRT, body);
}
function run(cmd: string, args: string[]) { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 }); return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') }; }

async function main() {
  fs.rmSync(FRAMES, { recursive: true, force: true }); fs.mkdirSync(FRAMES, { recursive: true });
  let failure: unknown = null, browser: any;
  try {
    const ping = await fetch(URL_).catch(() => null);
    if (!ping || !ping.ok) throw new Error(`Nothing is answering at ${URL_}. Start the site first (cd public && python3 -m http.server 3000).`);
    browser = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist'], slowMo: 100 });
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
    page = await ctx.newPage();
    page.setDefaultTimeout(0); page.setDefaultNavigationTimeout(0);
    const today = new Date().toISOString().slice(0, 10);
    await ctx.addInitScript((day: string) => {
      try { localStorage.setItem('atlas.tipSeen', 'true'); localStorage.setItem('atlas.otdSeen', JSON.stringify(day)); } catch (e) {}
      const boot = () => {
        if (document.getElementById('__demo_cursor')) return;
        const st = document.createElement('style');
        st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}'
          + '#__demo_cursor{position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;transform-origin:3px 2px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}';
        document.head.appendChild(st);
        const c = document.createElement('div'); c.id = '__demo_cursor';
        c.innerHTML = '<svg viewBox="0 0 26 26" width="28" height="28"><path d="M3 2 L3 21 L8 16.5 L11.5 24 L14.6 22.6 L11.2 15.3 L18 15.3 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
        document.body.appendChild(c);
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
    }, today);
    // the clock goes in before the site loads, so the map library binds to the controllable animation frames
    await page.clock.install({ time: new Date() });

    console.log('warm-up pass (not filmed): filling the tile cache');
    await prepare();
    filming = false; await tour();
    await page.clock.resume();
    await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });

    console.log('filmed pass');
    frame = 0; cues.length = 0;
    await prepare();
    filming = true;
    await tour();
  } catch (e) {
    failure = e; console.error('The tour stopped early:', e);
  } finally {
    try { if (browser) await browser.close(); } catch (e) {}
    if (frame > 0) {
      // close any caption left open by a failure, and never let a caption run past the last frame
      writeSrt(frame);
      // bottom third, just above the timeline bar so the scrubber is never covered; one translucent box per caption (libass units: 288 = frame height)
      const style = 'FontName=DejaVu Sans,FontSize=8,PrimaryColour=&H00FFFFFF,BackColour=&H50000000,OutlineColour=&H50000000,BorderStyle=4,Outline=0,Shadow=3,Alignment=2,MarginV=62,MarginL=60,MarginR=60';
      console.log(`stitching ${frame} frames (${(frame / FPS).toFixed(2)} s) at ${FPS} fps: an uncaptioned master, and a copy with burned-in subtitles`);
      // the uncaptioned master is kept: scripts/render-bookends.ts burns the styled captions.ass onto it
      const clean = run('ffmpeg', ['-y', '-v', 'error', '-framerate', String(FPS), '-i', `${FRAMES}/f%06d.png`, '-c:v', 'libx264', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', '-r', String(FPS), CLEAN]);
      const enc0 = run('ffmpeg', ['-y', '-v', 'error', '-framerate', String(FPS), '-i', `${FRAMES}/f%06d.png`,
        '-vf', `subtitles=${SRT}:force_style='${style}'`, '-c:v', 'libx264', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', '-r', String(FPS), OUT]);
      // verify: the file exists, lasts as long as the frames say, and decodes from start to end without an error
      const expected = frame / FPS;
      const enc = { ok: enc0.ok && clean.ok, out: enc0.out + clean.out };
      const cleanProbe = run('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', CLEAN]);
      const probe = run('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames,width,height,avg_frame_rate:format=duration', '-of', 'json', OUT]);
      let ok = enc.ok && probe.ok && fs.existsSync(OUT);
      let info: any = {};
      if (ok) { info = JSON.parse(probe.out); const d = +info.format.duration, n = +info.streams[0].nb_read_frames; ok = d > 0 && Math.abs(d - expected) < 2 / FPS && n === frame && info.streams[0].width === W && info.streams[0].height === H && +cleanProbe.out.trim() === frame; }
      const decode = ok ? run('ffmpeg', ['-v', 'error', '-i', OUT, '-f', 'null', '-']) : { ok: false, out: '' };
      ok = ok && decode.ok && !decode.out.trim();
      console.log(ok ? `verified ${OUT}: ${(+info.format.duration).toFixed(3)} s (expected ${expected.toFixed(3)} s), ${frame} frames, ${W}x${H}, decodes cleanly` : `NOT verified; frames kept in ./${FRAMES}/ for another try. ${enc.out}${probe.out}${decode.out}`.slice(0, 2000));
      if (ok) fs.rmSync(FRAMES, { recursive: true, force: true });
      if (!ok) process.exitCode = 1;
    }
    if (failure) process.exitCode = 1;
  }
}
await main();
