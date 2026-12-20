// Records a narrated demo of the map as libya-demo.mp4 (1920x1080, 60 fps, burned-in subtitles from captions.srt).
//
//   FAMILY_CODE=… node scripts/record-demo.ts   (Node 22+ runs TypeScript directly; Playwright and ffmpeg must be installed)
//   It films the live site (DEMO_URL to point elsewhere), signed in so the AI guide works: FAMILY_CODE is the family password,
//   read from the environment only (never put it in a file). Block 17 asks the guide one real question (a few cents) and
//   writes the answer to demo-ai-answer.txt for review. DRY=1 rehearses the tour unfilmed with a 15 s limit per step
//   (add DRY_AI=1 to include the question).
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

// the live site, signed in (the AI guide needs the family sign-in; FAMILY_CODE is read from the environment, never stored)
const URL_ = process.env.DEMO_URL || 'https://tripoli.gordonelnagar.dev/';
const DRY = !!process.env.DRY;     // DRY=1: the unfilmed pass only, with a 15 s limit on every step (a rehearsal)
// MOBILE=1: film the site's own phone layout natively (540x960 CSS pixels at 2x, so every frame is 1080x1920) for the
// vertical social cut. It writes only its own files (tmp-frames-vertical/, libya-demo-vertical-clean.mp4,
// captions-vertical.json, …), never the landscape film's.
const MOBILE = !!process.env.MOBILE, SUF = MOBILE ? '-vertical' : '';
const FRAMES = 'tmp-frames' + SUF, OUT = MOBILE ? 'libya-demo-vertical-subs.mp4' : 'libya-demo.mp4', CLEAN = `libya-demo${SUF}-clean.mp4`, SRT = `captions${SUF}.srt`, JSON_ = `captions${SUF}.json`;
const FPS = 60, STEP = 16, W = MOBILE ? 540 : 1920, H = MOBILE ? 960 : 1080, FW = MOBILE ? 1080 : W, FH = MOBILE ? 1920 : H;
// MOBILE: when a sheet rises from the bottom of the screen (Layers, a record, the chat), sampled every 6 frames, so the
// vertical captions can move up out of its way
const bottom: boolean[] = [];
const ABU_SALIM: [number, number] = [32.8333, 13.1739];

// The narration, as approved by the owner (20 December 2026), one line per block of the tour
const CAPTIONS = [
  'Since 1911, Tripoli has endured through conquest, revolution, and war, much of what happened never being openly discussed.',
  'The map holds the surviving evidence so that what happened to whom can be checked, remembered, and answered for.',
  'Drag to move and use the zoom controls to go from the whole city down to single streets. Every marker sits where a source places it.',
  'The timeline along the bottom runs from 1911 to today. Hover over it to see how many records fall in each year.',
  'Drag across a span of years to show only that period. Here the map narrows to Gaddafi’s rule, from 1969 to 2011.',
  'The Layers panel filters by kind of event. Choosing prisons and security leaves the network of sites that held political prisoners.',
  'The same records reach beyond the capital: switching region carries the map and its evidence to Benghazi and the east.',
  'Click any marker to open its record: what happened, when, how certain it is, and which documents say so.',
  'Each record keeps its sources and says plainly where they disagree, so readers can judge the evidence for themselves.',
  'The memorial gathers the people behind the records: about 1,200 men killed in Abu Salim prison in a single day in 1996, and many more.',
  'Each dark dot is one person counted; the paler dots stand for those no record names. Closing it returns you to the map.',
  'The Intelligence view turns declassified files into a web of people, organisations and places, linked wherever the documents connect them.',
  'Filtering by type isolates a single thread, here the agents and covert operators who appear in the files.',
  'Search finds a single figure and lights up everything tied to him: Edwin Wilson, a former CIA officer indicted for selling explosives to Libya.',
  'Every link can explain itself: a short note on why two entries are connected, with the documents behind it.',
  'Where a file names a mapped place, one click carries you back to it, joining the intelligence record to the ground.',
  'Survivors can ask in plain English or Arabic. The guide answers from the archive’s own records, with a summary and the places on the map.',
  'We must bring justice for this history of silence: documenting as precisely as possible with sources anyone can check is essential.',
];
// On phones the site has no timeline bar (it is hidden below 900 px), so beats 4 and 5 show the Date range in the Layers
// sheet; their captions say so (approved by the owner, 20 December 2026). The other lines are the same.
const PHONE_CAPTIONS = CAPTIONS.map((t, i) => (i === 3 ? 'The date range runs from 1911 to today. Widen it to see every record across the century.' : i === 4 ? 'Drag the sliders to show only that period. Here the map narrows to Gaddafi’s rule, from 1969 to 2011.' : t));
type Cue = { start: number; end: number; tag: string; text: string; panel: boolean; chat: boolean };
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
    await page.evaluate(([x, y, s, m]: number[]) => { const c = document.getElementById('__demo_cursor'); if (c) c.style.transform = m ? `translate(${x - 17}px,${y - 17}px) scale(${s})` : `translate(${x - 3}px,${y - 2}px) scale(${s})`; }, [cursor.x, cursor.y, cursor.press > 0 ? (MOBILE ? 0.72 : 0.82) : 1, MOBILE ? 1 : 0]);
    cursor.dirty = false; if (cursor.press > 0) cursor.press--;
  }
  if (MOBILE && frame % 6 === 0) bottom[frame / 6] = await page.evaluate(() => !!document.querySelector('#sheet.open') || document.body.classList.contains('drawer-open') || document.body.classList.contains('chat-open'));
  await page.screenshot({ path: `${FRAMES}/f${String(frame).padStart(6, '0')}.png`, scale: MOBILE ? 'device' : 'css', caret: 'hide' });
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
/** Click the part of an element that is really on top (another element can cover its centre: the chat's resize handle
 *  lies over the middle of its Close button). */
async function clickFree(sel: string) {
  await page.locator(sel).first().waitFor({ state: 'visible' });
  const pt: [number, number] | null = await page.evaluate((s: string) => {
    const e = document.querySelector(s)!, r = e.getBoundingClientRect();
    for (const fy of [0.5, 0.75, 0.25, 0.9, 0.1]) for (const fx of [0.5, 0.3, 0.7, 0.15, 0.85]) { const x = r.left + r.width * fx, y = r.top + r.height * fy, t = document.elementFromPoint(x, y); if (t && (t === e || e.contains(t))) return [x, y]; }
    return null;
  }, sel);
  if (!pt) throw new Error(`${sel} is covered everywhere`);
  await clickAt(pt[0], pt[1]);
}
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
async function block(seconds: number, tag: string, text: string, actions: () => Promise<void>, panelOverride?: boolean) {
  const start = frame;
  console.log(`${filming ? 'filming' : 'warm-up'}: ${tag}`);
  await actions();
  const want = start + Math.round(seconds * FPS);
  if (filming) { while (frame < want) await shot(); } else await page.clock.runFor(Math.max(0, want - frame) * STEP);
  if (filming) { cues.push({ start, end: frame, tag, text, panel: panelOverride ?? (await page.locator('#sheet.open').count()) > 0, chat: (await page.locator('body.chat-open').count()) > 0 });   // the caption box moves clear of the dossier panel and the chat
    log('block done:', text.slice(0, 50)); }
  else await page.waitForLoadState('networkidle');     // warm-up pass: let every tile of this shot reach the cache
}

// The question put to the AI guide in block 17 (asked once, in the filmed pass only: the warm-up pass skips it)
const QUESTION = process.env.DEMO_QUESTION || 'Which places in Tripoli were hit in the 1986 American air raid?';
/** Type into the focused field, one character every few frames. */
async function typeText(text: string, seconds: number) {
  const per = Math.max(1, Math.round(seconds * FPS / text.length));
  for (const ch of text) { await page.keyboard.type(ch); for (let i = 0; i < per; i++) await shot(); }
}
/** Ask the AI guide for real: a short filmed "Thinking…" beat, then the wait goes unfilmed (the page clock keeps stepping, so
 *  map moves the guide makes still run), and filming resumes on the answer, scrolled to its first line. */
async function askGuide(q: string) {
  await click('#chat-input');
  await typeText(q, 1.8);
  await click('#chat-send');
  await hold(1.0);
  const was = filming; filming = false;
  const t0 = Date.now();
  while (await page.locator('#chat-log .wait').count()) {
    await page.clock.runFor(STEP);
    if (Date.now() - t0 > 180000) throw new Error('The AI guide did not answer within 3 minutes.');
    if (!/^https?:\/\/[^/]+\/(\?|#|$)/.test(page.url())) throw new Error('The page left the map (signed out?): ' + page.url());
  }
  if (await page.locator('#chat-log .msg.err').count()) throw new Error('The AI guide answered with an error: ' + await page.locator('#chat-log .msg.err').last().innerText());
  await page.clock.runFor(1500);                        // let any map move the guide started finish
  const answer: string = await page.locator('#chat-log .msg.bot').last().innerText();
  fs.writeFileSync('demo-ai-answer.txt', `Q: ${q}\n\n${answer}\n`);
  log('AI answer:', answer.slice(0, 160).replace(/\n/g, ' '));
  await page.evaluate(() => { const l = document.getElementById('chat-log')!, m = [...l.querySelectorAll('.msg.me')].pop() as HTMLElement; l.scrollTop = Math.max(0, m.offsetTop - 8); });
  filming = was;
}

async function tour() {
  // 1–2 Why this exists: a 3-second buffer, a slow look across the city, then a push toward the old city
  await block(8, 'WHY THIS EXISTS // 1911 — PRESENT', CAPTIONS[0], async () => {
    await hold(3);
    await glide(1000, 470, 90);
  });
  await block(8, 'WHY THIS EXISTS // EVIDENCE', CAPTIONS[1], async () => {
    await fly(32.885, 13.180, 13, 4.5); await hold(4.6);
  });
  // 3–9 Navigating the map
  await block(8, 'NAVIGATE // PAN & ZOOM', CAPTIONS[2], async () => {
    const [zx, zy] = await centre('.leaflet-control-zoom-in');
    await glide(zx, zy); cursor.press = 8; await shot();
    // the zoom control's own CSS animation runs on the wall clock, so the same one-level zoom is flown on the page clock
    await fly(32.866, 13.180, 14, 1.2); await hold(1.3);
    await glide(1250, 640, 40);
    await drag(1000, 330, 2.0);
  });
  await block(8, 'NAVIGATE // TIMELINE', CAPTIONS[3], async () => {
    const [x0, y0] = await timelineX(1911), [x1] = await timelineX(2025);
    await glide(x0, y0);
    const n = Math.round(4.5 * FPS);
    for (let i = 1; i <= n; i++) { cursor.x = x0 + (x1 - x0) * ease(i / n); cursor.dirty = true; if (filming || i === n) await page.mouse.move(cursor.x, y0); await shot(); }
  });
  await block(8, 'NAVIGATE // 1969 — 2011', CAPTIONS[4], async () => {
    const [x0, y0] = await timelineX(1969), [x1] = await timelineX(2011);
    await glide(x0, y0);
    await drag(x1, y0, 2.2, x0, y0);
  });
  await block(8, 'NAVIGATE // LAYERS', CAPTIONS[5], async () => {
    await click('#btn-layers');
    await hold(0.4);
    await click('#drawer button:text-is("Prisons & security")');
  });
  await block(8, 'NAVIGATE // REGIONS', CAPTIONS[6], async () => {
    await click('#drawer button:text-is("All types")');
    await click('#btn-layers');
    await fly(31.5, 16.5, 6, 1.2); await hold(1.3);        // out to the whole country: one marker per region
    await click('.leaflet-marker-icon:has(.region b:text-is("Benghazi"))');
    await hold(2.0);
  });
  await block(8, 'NAVIGATE // OPEN A RECORD', CAPTIONS[7], async () => {
    await fly(ABU_SALIM[0] + 0.004, ABU_SALIM[1] + 0.012, 15, 1.6); await hold(1.8);   // back to Tripoli: the region follows the map
    await click('.leaflet-marker-icon[title="Abu Salim prison massacre"]');
  });
  await block(8, 'NAVIGATE // READ THE EVIDENCE', CAPTIONS[8], async () => {
    await glide(1720, 520, 40);
    const top: number = await page.evaluate(() => { const b = document.getElementById('sheet-body')!, h = [...b.querySelectorAll('h3, summary, .sec-h, h2')].find((x) => /Conflicting/i.test(x.textContent || '')); return h ? Math.max(0, (h as HTMLElement).getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop - 140) : 600; });
    await scrollTo('#sheet-body', top, 3);
    await hold(1.6);
    await click('#sheet-close');
  }, true);   // the record panel is open for nearly all of this block (it closes only at the end)
  await block(8, 'MEMORIAL // IN MEMORY', CAPTIONS[9], async () => {
    await click('#btn-memorial');
    await hold(0.5);
    await glide(960, 400, 60);
  });
  await block(8, 'MEMORIAL // THE UNCOUNTED', CAPTIONS[10], async () => {
    const max: number = await page.evaluate(() => { const e = document.getElementById('mem-body')!; return e.scrollHeight - e.clientHeight; });
    await scrollTo('#mem-body', max, 4.5);
    await hold(0.8);
    await click('#mem-close');
  });
  // 12–16 Intelligence
  await block(8, 'INTELLIGENCE // ENTITY GRAPH', CAPTIONS[11], async () => {
    await click('#btn-intel');
    await hold(1.0);
    await glide(1150, 560, 90);
  });
  await block(8, 'INTELLIGENCE // FILTER BY TYPE', CAPTIONS[12], async () => {
    await click('.iv-legend button:has-text("Covert work")');
    await hold(3.5);
  });
  await block(8, 'INTELLIGENCE // CROSS-REFERENCE', CAPTIONS[13], async () => {
    await click('.iv-legend button:has-text("Covert work")');        // filter off again, so every link shows
    await click('#un-q');
    await typeText('Wilson', 1.0);
    await hold(0.5);
    await page.keyboard.press('Enter'); await shot();
    await hold(1.5);
  });
  await block(8, 'INTELLIGENCE // WHY THEY CONNECT', CAPTIONS[14], async () => {
    await click('#sheet .un-why');
    await hold(1.5);
    await glide(1720, 560, 40);
    await scrollTo('#sheet-body', 260, 2.5);
  });
  await block(8, 'INTELLIGENCE // BACK TO THE GROUND', CAPTIONS[15], async () => {
    await click('#un-q');
    await page.evaluate(() => { const q = document.getElementById('un-q') as HTMLInputElement; q.select(); }); await shot();
    await page.keyboard.press('Backspace'); await shot();
    await typeText('Tripoli military airport', 1.4);
    await page.keyboard.press('Enter'); await shot();
    await hold(1.0);
    await click('#sheet button:text-is("Open on map")');
    await hold(1.5);
  });
  // 17 The AI guide, asked for real (12 s: the answer needs time to read)
  await block(12, 'AI GUIDE // ASK THE ARCHIVE', CAPTIONS[16], async () => {
    if (filming || process.env.DRY_AI) await askGuide(QUESTION);
    await hold(0.6);
    const max: number = await page.evaluate(() => { const l = document.getElementById('chat-log')!; return Math.min(l.scrollHeight - l.clientHeight, l.scrollTop + 260); });
    await scrollTo('#chat-log', max, 3);
  });
  // 18 Close: back out to the whole city
  await block(8, 'MEMORY // WHY IT MATTERS', CAPTIONS[17], async () => {
    if (await page.locator('body.chat-open').count()) await clickFree('#chat-close');
    if (await page.locator('body.chat-open').count()) throw new Error('The chat did not close.');
    if (await page.locator('#sheet.open').count()) await click('#sheet-close');
    await click('#btn-home');
    await hold(1.0);
  });
  // 3-second buffer after the final action
  await hold(3);
}

/** The same eighteen beats, filmed in the site's phone layout (540x960). The tool row sits under the title bar; Layers,
 *  records and the chat rise from the bottom; the desktop timeline bar does not exist on phones (the site hides it below
 *  900 px), so beats 4 and 5 use the Date range in the Layers sheet instead. */
async function tourMobile() {
  const tapIn = async (sel: string) => { await page.locator(sel).first().scrollIntoViewIfNeeded(); await click(sel); };
  const slider = async (i: number, year: number, seconds: number) => {      // drag a Date range thumb to a year
    const loc = page.locator('#drawer input[type=range]').nth(i), b = await loc.boundingBox(), v = +(await loc.inputValue());
    const x = (y: number) => b.x + 8 + (b.width - 16) * (y - 1905) / (2026 - 1905), cy = b.y + b.height / 2;
    await glide(x(v), cy, 30); await drag(x(year), cy, seconds, x(v), cy);
  };
  await block(8, 'WHY THIS EXISTS // 1911 — PRESENT', CAPTIONS[0], async () => {
    await hold(3);
    await glide(300, 420, 90);
  });
  await block(8, 'WHY THIS EXISTS // EVIDENCE', CAPTIONS[1], async () => {
    await fly(32.885, 13.180, 13, 4.5); await hold(4.6);
  });
  await block(8, 'NAVIGATE // PAN & ZOOM', CAPTIONS[2], async () => {
    const [zx, zy] = await centre('.leaflet-control-zoom-in');
    await glide(zx, zy); cursor.press = 8; await shot();
    await fly(32.866, 13.180, 14, 1.2); await hold(1.3);
    await glide(360, 640, 40);
    await drag(230, 380, 2.0);
  });
  await block(8, 'NAVIGATE // TIMELINE', PHONE_CAPTIONS[3], async () => {
    await click('#btn-layers');
    await hold(0.6);
    await tapIn('#drawer button:text-is("All years")');
    await hold(1.0);
    await glide(270, 505, 40);
  });
  await block(8, 'NAVIGATE // 1969 — 2011', PHONE_CAPTIONS[4], async () => {
    await slider(0, 1969, 1.4);
    await slider(1, 2011, 1.2);
  });
  await block(8, 'NAVIGATE // LAYERS', CAPTIONS[5], async () => {
    await tapIn('#drawer button:text-is("Prisons & security")');
  });
  await block(8, 'NAVIGATE // REGIONS', CAPTIONS[6], async () => {
    await tapIn('#drawer button:text-is("All types")');
    await click('#drawer-close');
    await fly(30.5, 17.0, 5, 1.2); await hold(1.3);        // out to the whole country: one marker per region
    await click('.leaflet-marker-icon:has(.region b:text-is("Benghazi"))');
    await hold(2.0);
  });
  await block(8, 'NAVIGATE // OPEN A RECORD', CAPTIONS[7], async () => {
    await fly(ABU_SALIM[0] - 0.009, ABU_SALIM[1], 15, 1.6); await hold(1.8);   // the marker in the upper half, clear of the sheet
    await click('.leaflet-marker-icon[title="Abu Salim prison massacre"]');
  });
  await block(8, 'NAVIGATE // READ THE EVIDENCE', CAPTIONS[8], async () => {
    await glide(300, 620, 40);
    const top: number = await page.evaluate(() => { const b = document.getElementById('sheet-body')!, h = [...b.querySelectorAll('h3, summary, .sec-h, h2')].find((x) => /Conflicting/i.test(x.textContent || '')); return h ? Math.max(0, (h as HTMLElement).getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop - 60) : 600; });
    await scrollTo('#sheet-body', top, 3);
    await hold(1.6);
    await click('#sheet-close');
  }, true);
  await block(8, 'MEMORIAL // IN MEMORY', CAPTIONS[9], async () => {
    await click('#btn-memorial');
    await hold(0.5);
    await glide(270, 330, 60);
  });
  await block(8, 'MEMORIAL // THE UNCOUNTED', CAPTIONS[10], async () => {
    const max: number = await page.evaluate(() => { const e = document.getElementById('mem-body')!; return e.scrollHeight - e.clientHeight; });
    await scrollTo('#mem-body', max, 4.5);
    await hold(0.8);
    await click('#mem-close');
  });
  await block(8, 'INTELLIGENCE // ENTITY GRAPH', CAPTIONS[11], async () => {
    await click('#btn-intel');
    await hold(1.0);
    await glide(300, 480, 90);
  });
  await block(8, 'INTELLIGENCE // FILTER BY TYPE', CAPTIONS[12], async () => {
    await click('.iv-legend button:has-text("Covert work")');
    await hold(3.5);
  });
  await block(8, 'INTELLIGENCE // CROSS-REFERENCE', CAPTIONS[13], async () => {
    await click('.iv-legend button:has-text("Covert work")');
    await click('#un-q');
    await typeText('Wilson', 1.0);
    await hold(0.5);
    await page.keyboard.press('Enter'); await shot();
    await hold(1.5);
  });
  await block(8, 'INTELLIGENCE // WHY THEY CONNECT', CAPTIONS[14], async () => {
    await tapIn('#sheet .un-why');
    await hold(1.5);
    await glide(300, 700, 40);
    await scrollTo('#sheet-body', 260, 2.5);
  });
  await block(8, 'INTELLIGENCE // BACK TO THE GROUND', CAPTIONS[15], async () => {
    await click('#un-q');
    await page.evaluate(() => { (document.getElementById('un-q') as HTMLInputElement).select(); }); await shot();
    await page.keyboard.press('Backspace'); await shot();
    await typeText('Tripoli military airport', 1.4);
    await page.keyboard.press('Enter'); await shot();
    await hold(1.0);
    await tapIn('#sheet button:text-is("Open on map")');
    await hold(1.5);
  });
  await block(12, 'AI GUIDE // ASK THE ARCHIVE', CAPTIONS[16], async () => {
    if (await page.locator('#sheet.open').count()) await click('#sheet-close');
    if (filming || process.env.DRY_AI) await askGuide(QUESTION);
    await hold(0.6);
    const max: number = await page.evaluate(() => { const l = document.getElementById('chat-log')!; return Math.min(l.scrollHeight - l.clientHeight, l.scrollTop + 260); });
    await scrollTo('#chat-log', max, 3);
  });
  await block(8, 'MEMORY // WHY IT MATTERS', CAPTIONS[17], async () => {
    if (await page.locator('body.chat-open').count()) await clickFree('#chat-close');
    if (await page.locator('body.chat-open').count()) throw new Error('The chat did not close.');
    if (await page.locator('#sheet.open').count()) await click('#sheet-close');
    await click('#btn-home');
    await hold(1.0);
  });
  await hold(3);
}

async function prepare() {
  await page.goto(URL_, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2000);                     // let the map tiles and markers settle (clock still running freely)
  // the start screen: signed in, "Survivor" opens the map with the AI guide on
  if (await page.locator('#gate-visitor').isVisible()) { await page.locator('#gate button:has-text("Survivor")').click(); await page.waitForLoadState('networkidle'); }
  // the 1911–present timeline bar is a layer setting ("Timeline bar"); switch it on if it is off
  if (!MOBILE) await page.evaluate(() => { const cb = document.getElementById('tg-timeline') as HTMLInputElement | null; if (cb && !cb.checked) (cb.closest('label') as HTMLElement).click(); const d = document.body; if (d.classList.contains('drawer-open')) (document.getElementById('btn-layers') as HTMLElement).click(); });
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
  fs.writeFileSync(JSON_, JSON.stringify({ fps: FPS, frames: total, cues: cues.filter((c) => c.start < total).map((c) => ({ ...c, end: Math.min(c.end, total) })), ...(MOBILE ? { bottomEvery: 6, bottom: bottom.map((b) => (b ? 1 : 0)).join('') } : {}) }, null, 1) + '\n');
  const body = cues.filter((c) => c.start < total).map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(Math.min(c.end, total) - 1)}\n${wrap(c.text)}\n`).join('\n');
  fs.writeFileSync(SRT, body);
}
function run(cmd: string, args: string[]) { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 }); return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') }; }

async function main() {
  fs.rmSync(FRAMES, { recursive: true, force: true }); fs.mkdirSync(FRAMES, { recursive: true });
  let failure: unknown = null, browser: any;
  try {
    const ping = await fetch(URL_).catch(() => null);
    if (!ping || !ping.ok) throw new Error(`Nothing is answering at ${URL_}.`);
    browser = await chromium.launch({ args: ['--enable-webgl', '--ignore-gpu-blocklist'], slowMo: 100 });
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
    page = await ctx.newPage();
    page.setDefaultTimeout(DRY ? 15000 : 120000); page.setDefaultNavigationTimeout(DRY ? 60000 : 120000);   // a wrong selector fails the run instead of hanging it
    // sign in off camera (the password comes from the environment and is sent only to the site's own /login)
    if (process.env.FAMILY_CODE) {
      const r = await ctx.request.post(new URL('/login', URL_).href, { form: { code: process.env.FAMILY_CODE, next: '/' }, maxRedirects: 0 });
      if (r.status() !== 303) throw new Error(`Sign-in was refused (HTTP ${r.status()}).`);
    } else console.warn('FAMILY_CODE is not set: recording as a visitor, so the AI guide block will fail.');
    const today = new Date().toISOString().slice(0, 10);
    await ctx.addInitScript(([day, mobile]: [string, boolean]) => {
      try { localStorage.setItem('atlas.tipSeen', 'true'); localStorage.setItem('atlas.otdSeen', JSON.stringify(day)); } catch (e) {}
      const boot = () => {
        if (document.getElementById('__demo_cursor')) return;
        const st = document.createElement('style');
        st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}'
          + (mobile ? '#__demo_cursor{position:fixed;left:0;top:0;width:34px;height:34px;z-index:2147483647;pointer-events:none;transform-origin:17px 17px;border-radius:50%;background:rgba(255,255,255,.55);border:2px solid rgba(17,20,24,.75);box-sizing:border-box;box-shadow:0 2px 8px rgba(0,0,0,.35)}'
            : '#__demo_cursor{position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;transform-origin:3px 2px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}');
        document.head.appendChild(st);
        const c = document.createElement('div'); c.id = '__demo_cursor';
        if (!mobile) c.innerHTML = '<svg viewBox="0 0 26 26" width="28" height="28"><path d="M3 2 L3 21 L8 16.5 L11.5 24 L14.6 22.6 L11.2 15.3 L18 15.3 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
        document.body.appendChild(c);
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
    }, [today, MOBILE]);
    // the clock goes in before the site loads, so the map library binds to the controllable animation frames
    await page.clock.install({ time: new Date() });

    console.log('warm-up pass (not filmed): filling the tile cache');
    await prepare();
    filming = false; await (MOBILE ? tourMobile() : tour());
    await page.clock.resume();
    await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });

    if (DRY) { console.log('rehearsal done'); return; }
    console.log('filmed pass');
    frame = 0; cues.length = 0; bottom.length = 0;
    await prepare();
    filming = true;
    await (MOBILE ? tourMobile() : tour());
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
      if (ok) { info = JSON.parse(probe.out); const d = +info.format.duration, n = +info.streams[0].nb_read_frames; ok = d > 0 && Math.abs(d - expected) < 2 / FPS && n === frame && info.streams[0].width === FW && info.streams[0].height === FH && +cleanProbe.out.trim() === frame; }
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
