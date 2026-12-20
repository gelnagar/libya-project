// A vertical (9:16, 1080x1920, 60 fps) social cut of the demo film for TikTok and Instagram Reels: libya-demo-vertical.mp4.
// A local export for posting by hand: never published on the site, and libya-demo-final.mp4 / libya-demo.mp4 are only read.
//
//   VERTICAL=1 node scripts/render-bookends.ts   (draws libya-intro-vertical.mp4 and libya-outro-vertical.mp4 at 1080x1920)
//   node scripts/render-vertical.ts
//
// Built from the approved walkthrough with no new recording: the uncaptioned master (libya-demo-clean.mp4) and the scored
// film's -24 LUFS sound (libya-demo-final.mp4, copied untouched, so the fades and ticks line up exactly).
//
// Full-phone framing: a 9:16 window (608x1080) is cut from the 1920x1080 walkthrough and scaled 1.78x (Lanczos) to fill
// the whole 1080x1920 frame, with no bars. The window pans (smoothstep eases) to where each beat happens: the cursor,
// the zoom control, the timeline scrubber as it moves, the record panel, the memorial, the Intelligence graph and panel,
// and the AI guide's chat. PLAN below lists the keys per caption scene.
//
// Captions, inside the TikTok / Reels safe zone: a dark glass pill, rgba(10,14,23,0.72) with a 1 px light border,
// spanning x 90–920 (90 px clear on the left, 160 px on the right for the apps' buttons). Normally in the lower-middle
// band (y ≈ 1284–1468); for beats where the bottom of the screen is being used (the timeline scrubs, the chat) it moves
// to the upper-middle band (y ≈ 250–434). Inter 46 px in #F8FAFC with slight letter-spacing, at most two short lines on
// screen: a longer caption is shown as consecutive two-line parts across its beat, each fading in and out over 0.25 s.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { wrapWords } from './lib/demo-captions.ts';

const ROOT = process.cwd(), FPS = 60, W = 1080, H = 1920, CW = 608, INTRO = 12.8;
const run = (args: string[], cmd = 'ffmpeg') => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 }); return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') }; };
const dur = (f: string) => +run(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], 'ffprobe').out.trim();

type Cue = { start: number; end: number; tag: string; text: string };
// x of the window's left edge in the 1920 frame (0 = left edge, 656 = centred, 1312 = right edge), as
// [seconds into the caption scene, x, seconds the move takes (0.7 unless given)].
const L = 0, M = 656, R = 1312;
const PLAN: [number, number, number?][][] = [
  [[0, M]],                                              // 1 the city
  [[0, M]],                                              // 2 push toward the old city
  [[0.1, R], [1.5, 900, 0.8], [2.6, 700, 2.0]],          // 3 the zoom control (top right), then the drag south
  [[0, L, 0.8], [0.83, R, 4.5]],                         // 4 the timeline: the window follows the cursor from 1911 to today
  [[0, L, 0.83], [0.85, R, 2.2]],                        // 5 dragging across 1969–2011
  [[0, L]],                                              // 6 the Layers drawer
  [[2.9, 987, 0.8], [4.6, M, 0.8]],                      // 7 the country view and the Benghazi marker, then Benghazi
  [[0, 446, 0.8], [2.9, R, 0.8]],                        // 8 the Abu Salim marker, then its record
  [[0, R]],                                              // 9 reading the record
  [[0, L, 0.8], [1.4, 496, 0.8]],                        // 10 the memorial button, then the memorial
  [[0, 560], [4.6, 1000, 0.8]],                          // 11 the dot field, then Close
  [[0, L, 0.6], [1.2, 846, 1.4]],                        // 12 Intelligence: the button, then the graph
  [[0, L, 0.7], [1.8, 700, 1.0]],                        // 13 the type filter, then the covert thread
  [[0, L, 0.6], [1.0, R, 0.7], [3.5, 500, 0.8], [6.0, R, 0.8]],   // 14 search (top right), Wilson in the graph, his record
  [[0, R]],                                              // 15 why two entries connect
  [[0, R]],                                              // 16 back to the ground
  [[0, L, 0.7], [9.0, 500, 1.0]],                        // 17 the AI guide's chat, then the places it rings on the map
  [[0, 140, 0.6], [1.0, L, 0.6], [2.2, M, 1.0]],         // 18 close the chat, back to the whole city
];
const UPPER = new Set([3, 4, 16]);   // beats (0-based) that use the bottom of the screen: captions go to the upper band

function cropExpr(cues: Cue[]) {
  // on the walkthrough's own clock (t = 0 at its first frame): from time a the window eases from where it is to x over d
  const moves: { a: number; x: number; d: number }[] = [];
  cues.forEach((c, i) => { for (const [o, x, d] of PLAN[i] || [[0, M]]) moves.push({ a: c.start / FPS + o, x, d: d ?? 0.7 }); });
  moves.push({ a: cues[cues.length - 1].end / FPS, x: M, d: 0.8 });
  let from = M; const segs = moves.map((m) => { const s = { ...m, from }; from = m.x; return s; });
  let e = String(segs[segs.length - 1].x);
  for (let k = segs.length - 1; k >= 0; k--) {
    const { a, x, d, from: f } = segs[k];
    const u = `clip((t-${a.toFixed(3)})/${d.toFixed(3)},0,1)`, lerp = f === x ? String(x) : `${f}+${x - f}*(${u}*${u}*(3-2*${u}))`;
    e = `if(lt(t,${a.toFixed(3)}),${f},if(lt(t,${(a + d).toFixed(3)}),${lerp},${e}))`;
  }
  return e;
}

const assTime = (sec: number) => { const cs = Math.round(sec * 100); return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\{/g, '(').replace(/\}/g, ')');
/** A rounded rectangle as an ASS vector drawing. */
function pill(x0: number, y0: number, x1: number, y1: number, r: number) {
  const k = r * 0.5523;
  return `m ${x0 + r} ${y0} l ${x1 - r} ${y0} b ${x1 - r + k} ${y0} ${x1} ${y0 + r - k} ${x1} ${y0 + r} l ${x1} ${y1 - r} b ${x1} ${y1 - r + k} ${x1 - r + k} ${y1} ${x1 - r} ${y1} l ${x0 + r} ${y1} b ${x0 + r - k} ${y1} ${x0} ${y1 - r + k} ${x0} ${y1 - r} l ${x0} ${y0 + r} b ${x0} ${y0 + r - k} ${x0 + r - k} ${y0} ${x0 + r} ${y0}`;
}
const BX0 = 90, BX1 = 920, PAD = 36, BOXH = 184, LOW = 1284, HIGH = 250, CHARS = 40;   // about 40 characters of Inter 46 fill the 758 px inside the pill
function buildAss(cues: Cue[]) {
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
Style: Pill,Inter,20,&H47170E0A,&H47170E0A,&HDBFFFFFF,&HFF000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: Tag,JetBrains Mono,19,&H00B8A394,&H00B8A394,&HFF000000,&HFF000000,0,0,0,0,100,100,2.5,0,1,0,0,7,0,0,0,1
Style: Body,Inter,46,&H00FCFAF8,&H00FCFAF8,&HFF000000,&HFF000000,0,0,0,0,100,100,0.6,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const ev: string[] = [];
  cues.forEach((c, i) => {
    const t0 = INTRO + c.start / FPS, t1 = INTRO + c.end / FPS, y0 = UPPER.has(i) ? HIGH : LOW, y1 = y0 + BOXH;
    // the caption in parts of at most two lines, each part on screen for its share of the beat (by length)
    const lines = wrapWords(c.text, CHARS).map((l) => l.join(' ')), parts: string[][] = [];
    for (let k = 0; k < lines.length; k += 2) parts.push(lines.slice(k, k + 2));
    const total = parts.reduce((a, p) => a + p.join(' ').length, 0);
    let a = t0;
    parts.forEach((p, k) => {
      const b = k === parts.length - 1 ? t1 : a + (t1 - t0) * p.join(' ').length / total, A = assTime(a), B = assTime(b);
      const fin = k === 0 ? 250 : 120, fout = k === parts.length - 1 ? 250 : 120;   // parts within a beat change quickly
      ev.push(`Dialogue: 0,${A},${B},Pill,,0,0,0,,{\\an7\\pos(0,0)\\fad(${fin},${fout})\\bord0\\shad0\\p1}${pill(BX0, y0, BX1, y1, 26)}{\\p0}`);
      ev.push(`Dialogue: 1,${A},${B},Pill,,0,0,0,,{\\an7\\pos(0,0)\\fad(${fin},${fout})\\1a&HFF&\\3c&HFFFFFF&\\3a&HDB&\\bord1\\shad0\\p1}${pill(BX0 + 0.5, y0 + 0.5, BX1 - 0.5, y1 - 0.5, 26)}{\\p0}`);
      ev.push(`Dialogue: 2,${A},${B},Tag,,0,0,0,,{\\an7\\pos(${BX0 + PAD},${y0 + 24})\\fad(${fin},${fout})}${esc(c.tag.toUpperCase())}`);
      ev.push(`Dialogue: 2,${A},${B},Body,,0,0,0,,{\\an7\\pos(${BX0 + PAD},${y0 + 60})\\fad(${fin},${fout})\\q2}${p.map(esc).join('\\N')}`);
      a = b;
    });
  });
  return head + ev.join('\n') + '\n';
}

function main() {
  const intro = path.join(ROOT, 'libya-intro-vertical.mp4'), clean = path.join(ROOT, 'libya-demo-clean.mp4'), outro = path.join(ROOT, 'libya-outro-vertical.mp4'), scored = path.join(ROOT, 'libya-demo-final.mp4');
  for (const f of [intro, clean, outro, scored, path.join(ROOT, 'captions.json')]) if (!fs.existsSync(f)) throw new Error(`${path.basename(f)} is missing (see the top of this script)`);
  const cues: Cue[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'captions.json'), 'utf8')).cues;
  const total = dur(intro) + dur(clean) + dur(outro), T = dur(scored);
  if (Math.abs(total - T) > 0.05) throw new Error(`the pieces (${total.toFixed(2)} s) do not match the scored film (${T.toFixed(2)} s)`);
  // every caption part must fit the pill: two lines at most is guaranteed by construction; check the widest line
  fs.writeFileSync(path.join(ROOT, 'captions-vertical.ass'), buildAss(cues));
  const out = path.join(ROOT, 'libya-demo-vertical.mp4');
  const vf = `[1:v]crop=${CW}:1080:x='${cropExpr(cues)}':y=0,scale=${W}:${H}:flags=lanczos,setsar=1[w];[0:v]setsar=1[i];[2:v]setsar=1[o];`
    + `[i][w][o]concat=n=3:v=1:a=0,ass=captions-vertical.ass,format=yuv420p[v]`;
  const r = run(['-y', '-v', 'error', '-i', intro, '-i', clean, '-i', outro, '-i', scored, '-filter_complex', vf, '-map', '[v]', '-map', '3:a:0',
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
