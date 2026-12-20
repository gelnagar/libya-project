// The vertical (9:16, 1080x1920, 60 fps) social cut of the demo film for TikTok and Instagram Reels: libya-demo-vertical.mp4.
// A local export for posting by hand: never published on the site; libya-demo-final.mp4 / libya-demo.mp4 are only read.
//
//   FAMILY_CODE=… MOBILE=1 node scripts/record-demo.ts   (films the site's own phone layout natively, 540x960 at 2x:
//                                                           libya-demo-vertical-clean.mp4 and captions-vertical.json)
//   VERTICAL=1 node scripts/render-bookends.ts             (the intro and outro drawn at 1080x1920)
//   node scripts/render-vertical.ts
//
// No cropping or scaling of the landscape film: the walkthrough is the native phone recording, the same eighteen beats
// and timings as the landscape cut, so the scored sound of libya-demo-final.mp4 (-24 LUFS, its fades and intro ticks)
// is copied in untouched and lines up exactly.
//
// Captions, inside the TikTok / Reels safe zone: Inter 46 px in #F8FAFC on a dark glass pill, rgba(10,14,23,0.78) with a
// 1 px light border, text kept within x 80–910 (170 px clear on the right for the apps' buttons). Normally in the band
// y 1280–1460, above the apps' bottom 420 px; while a sheet is open at the bottom of the phone screen (Layers, a record,
// the chat: recorded every 6 frames by record-demo.ts) the caption moves to y 240–380. At most two short lines on
// screen: a longer caption shows as consecutive two-line parts across its beat, each fading in and out over 0.25 s.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { wrapWords } from './lib/demo-captions.ts';

const ROOT = process.cwd(), FPS = 60, W = 1080, H = 1920, INTRO = 12.8;
const run = (args: string[], cmd = 'ffmpeg') => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 }); return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') }; };
const dur = (f: string) => +run(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], 'ffprobe').out.trim();

type Cue = { start: number; end: number; tag: string; text: string };
const assTime = (sec: number) => { const cs = Math.round(sec * 100); return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\{/g, '(').replace(/\}/g, ')');
/** A rounded rectangle as an ASS vector drawing. */
function pill(x0: number, y0: number, x1: number, y1: number, r: number) {
  const k = r * 0.5523;
  return `m ${x0 + r} ${y0} l ${x1 - r} ${y0} b ${x1 - r + k} ${y0} ${x1} ${y0 + r - k} ${x1} ${y0 + r} l ${x1} ${y1 - r} b ${x1} ${y1 - r + k} ${x1 - r + k} ${y1} ${x1 - r} ${y1} l ${x0 + r} ${y1} b ${x0 + r - k} ${y1} ${x0} ${y1 - r + k} ${x0} ${y1 - r} l ${x0} ${y0 + r} b ${x0} ${y0 + r - k} ${x0 + r - k} ${y0} ${x0 + r} ${y0}`;
}
// the pill spans x 80–910 and is 140 px tall: y 1300–1440 (lower band) or 240–380 (upper band); the text sits 30 px
// inside it, about 38 characters of Inter 46 to a line
const BX0 = 80, BX1 = 910, PAD = 30, BH = 140, LOW = 1300, HIGH = 240, CHARS = 38;
/** The share of frames f0..f1 during which a bottom sheet is open. */
function share(bottomAt: (f: number) => number, f0: number, f1: number) { let n = 0, on = 0; for (let f = f0; f < f1; f += 6) { n++; on += bottomAt(f); } return n ? on / n : 0; }
function buildAss(cues: Cue[], bottomAt: (f: number) => number) {
  const head = `[Script Info]
; Captions for the vertical social cut of the Tripoli: Open Source demo (scripts/render-vertical.ts)
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Pill,Inter,20,&H38170E0A,&H38170E0A,&HDBFFFFFF,&HFF000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: Body,Inter,46,&H00FCFAF8,&H00FCFAF8,&HFF000000,&HFF000000,0,0,0,0,100,100,0.6,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const ev: string[] = [];
  let upper = 0, parts = 0;
  for (const c of cues) {
    const lines = wrapWords(c.text, CHARS).map((l) => l.join(' ')), chunks: string[][] = [];
    for (let k = 0; k < lines.length; k += 2) chunks.push(lines.slice(k, k + 2));
    const total = chunks.reduce((a, p) => a + p.join(' ').length, 0);
    let f0 = c.start;
    chunks.forEach((p, k) => {
      const f1 = k === chunks.length - 1 ? c.end : Math.round(f0 + (c.end - c.start) * p.join(' ').length / total);
      // up, out of the way, if a bottom sheet is open for at least a quarter of this part
      const up = share(bottomAt, f0, f1) >= 0.25, y0 = up ? HIGH : LOW, y1 = y0 + BH;
      if (up) upper++; parts++;
      const A = assTime(INTRO + f0 / FPS), B = assTime(INTRO + f1 / FPS), fd = '\\fad(250,250)';
      const ty = y0 + BH / 2 - (p.length === 2 ? 56 : 28) + 2;      // the text block centred in the pill (56 px lines)
      ev.push(`Dialogue: 0,${A},${B},Pill,,0,0,0,,{\\an7\\pos(0,0)${fd}\\bord0\\shad0\\p1}${pill(BX0, y0, BX1, y1, 28)}{\\p0}`);
      ev.push(`Dialogue: 1,${A},${B},Pill,,0,0,0,,{\\an7\\pos(0,0)${fd}\\1a&HFF&\\3c&HFFFFFF&\\3a&HDB&\\bord1\\shad0\\p1}${pill(BX0 + 0.5, y0 + 0.5, BX1 - 0.5, y1 - 0.5, 28)}{\\p0}`);
      ev.push(`Dialogue: 2,${A},${B},Body,,0,0,0,,{\\an7\\pos(${BX0 + PAD},${ty})${fd}\\q2}${p.map(esc).join('\\N')}`);
      f0 = f1;
    });
  }
  console.log(`captions: ${parts} two-line parts, ${upper} of them moved up for a bottom sheet`);
  return head + ev.join('\n') + '\n';
}

function main() {
  const intro = path.join(ROOT, 'libya-intro-vertical.mp4'), walk = path.join(ROOT, 'libya-demo-vertical-clean.mp4'), outro = path.join(ROOT, 'libya-outro-vertical.mp4'), scored = path.join(ROOT, 'libya-demo-final.mp4'), cj = path.join(ROOT, 'captions-vertical.json');
  for (const f of [intro, walk, outro, scored, cj]) if (!fs.existsSync(f)) throw new Error(`${path.basename(f)} is missing (see the top of this script)`);
  const j = JSON.parse(fs.readFileSync(cj, 'utf8')), cues: Cue[] = j.cues, every = j.bottomEvery || 6, bits: string = j.bottom || '';
  const bottomAt = (f: number) => (bits[Math.floor(f / every)] === '1' ? 1 : 0);
  const total = dur(intro) + dur(walk) + dur(outro), T = dur(scored);
  if (Math.abs(total - T) > 0.05) throw new Error(`the pieces (${total.toFixed(2)} s) do not match the scored film (${T.toFixed(2)} s)`);
  fs.writeFileSync(path.join(ROOT, 'captions-vertical.ass'), buildAss(cues, bottomAt));
  const out = path.join(ROOT, 'libya-demo-vertical.mp4');
  const vf = `[0:v]setsar=1[i];[1:v]setsar=1[w];[2:v]setsar=1[o];[i][w][o]concat=n=3:v=1:a=0,ass=captions-vertical.ass,format=yuv420p[v]`;
  const r = run(['-y', '-v', 'error', '-i', intro, '-i', walk, '-i', outro, '-i', scored, '-filter_complex', vf, '-map', '[v]', '-map', '3:a:0',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-profile:v', 'high', '-r', String(FPS), '-c:a', 'copy', '-movflags', '+faststart', out]);
  if (!r.ok) throw new Error('encode failed: ' + r.out.slice(0, 1500));
  const p = JSON.parse(run(['-v', 'error', '-count_frames', '-show_entries', 'stream=width,height,nb_read_frames,codec_type,r_frame_rate:format=duration,size', '-of', 'json', out], 'ffprobe').out);
  const v = p.streams.find((s: any) => s.codec_type === 'video'), a = p.streams.find((s: any) => s.codec_type === 'audio');
  const dec = run(['-v', 'error', '-i', out, '-f', 'null', '-']);
  const ok = v.width === W && v.height === H && v.r_frame_rate === '60/1' && Math.abs(+p.format.duration - T) < 0.05 && !!a && dec.ok && !dec.out.trim();
  console.log(`${ok ? 'verified' : 'NOT verified'} ${path.basename(out)}: ${v.width}x${v.height} at ${v.r_frame_rate} fps, ${(+p.format.duration).toFixed(2)} s, ${v.nb_read_frames} frames, ${(+p.format.size / 1e6).toFixed(1)} MB${dec.out.trim() ? ', decode errors' : ', decodes cleanly'}`);
  if (!ok) process.exitCode = 1;
}
main();
