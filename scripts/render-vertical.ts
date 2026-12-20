// A vertical (9:16, 1080x1920) cut of the demo film for TikTok and Instagram Reels: libya-demo-vertical.mp4.
//
//   node scripts/render-bookends.ts --no-join   (makes libya-intro.mp4 and libya-outro.mp4; keep them)
//   node scripts/render-vertical.ts
//
// Made from the same pieces as the landscape film, with no new recording: the intro, the uncaptioned walkthrough
// (libya-demo-clean.mp4) and the outro, and the scored film's sound (libya-demo-final.mp4, copied untouched).
// The picture is a 1080x1080 window cut from the 1920x1080 frame at full resolution (so the map's text stays sharp on a
// phone). The window slides, with a smooth 0.7 s ease, to where each scene happens: the middle of the map, the record
// panel on the right, the chat or the layer drawer on the left, following the cursor along the timeline. The captions
// sit above the picture in large type, below the strip the apps cover at the top and clear of the buttons at the bottom.
// Not published anywhere: it is for posting by hand. Everything it makes is git-ignored.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { wrapWords } from './lib/demo-captions.ts';

const ROOT = process.cwd(), FPS = 60, W = 1080, H = 1920, VY = 640, INTRO = 12.8, OUTRO = 7.0;
const run = (args: string[], cmd = 'ffmpeg') => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 }); return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') }; };
const dur = (f: string) => +run(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], 'ffprobe').out.trim();

type Cue = { start: number; end: number; tag: string; text: string };
// Where the 1080-wide window sits in each caption scene (x of its left edge in the 1920 frame: 0 left, 420 middle,
// 840 right), as [seconds into the scene, x, seconds the move takes (0.7 unless given)] keys.
const MID = 420, LEFT = 0, RIGHT = 840;
const PLAN: [number, number, number?][][] = [
  [[0, MID]],                                   // 1 why this exists: the city
  [[0, MID]],                                   // 2 evidence: push toward the old city
  [[0, MID]],                                   // 3 pan and zoom
  [[0.1, LEFT], [0.9, RIGHT, 4.5]],             // 4 the timeline, following the cursor from 1911 to today
  [[0.1, LEFT], [0.9, 700, 2.3]],               // 5 dragging 1969 to 2011
  [[0.1, LEFT]],                                // 6 the Layers drawer (left)
  [[1.6, MID]],                                 // 7 regions: the country view
  [[0.1, MID], [3.4, RIGHT]],                   // 8 the marker, then its record (right)
  [[0, RIGHT]],                                 // 9 reading the record
  [[0, MID]],                                   // 10 in memory
  [[0, MID]],                                   // 11 the uncounted
  [[0, MID]],                                   // 12 the entity graph
  [[0.1, LEFT]],                                // 13 the type filter (legend on the left)
  [[0.1, RIGHT]],                               // 14 search (top right) and Edwin Wilson's record
  [[0, RIGHT]],                                 // 15 why two entries connect
  [[0, RIGHT]],                                 // 16 back to the ground
  [[0.1, LEFT]],                                // 17 the AI guide's chat (left)
  [[0.1, MID]],                                 // 18 back out to the city
];

function cropExpr(cues: Cue[]) {
  // moves on the final timeline: from time a the window eases (smoothstep) from where it is to x over d seconds
  const moves: { a: number; x: number; d: number }[] = [];
  cues.forEach((c, i) => { for (const [o, x, d] of PLAN[i] || [[0, MID]]) moves.push({ a: INTRO + c.start / FPS + o, x, d: d ?? 0.7 }); });
  moves.push({ a: INTRO + cues[cues.length - 1].end / FPS, x: MID, d: 0.7 });       // the closing hold and the outro: middle
  let from = MID; const segs = moves.map((m) => { const s = { ...m, from }; from = m.x; return s; });
  // built from the last move back: before move k the window rests where move k-1 left it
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
function buildAss(cues: Cue[], total: number) {
  const head = `[Script Info]
; Vertical captions for the Tripoli: Open Source demo (scripts/render-vertical.ts)
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Label,JetBrains Mono,24,&H00707070,&H00707070,&HFF000000,&HFF000000,0,0,0,0,100,100,4,0,1,0,0,7,0,0,0,1
Style: Tag,JetBrains Mono,25,&H00909090,&HFF909090,&HFF000000,&HFF000000,0,0,0,0,100,100,3,0,1,0,0,7,0,0,0,1
Style: Body,Inter,44,&H00FFFFFF,&HFFFFFFFF,&HFF000000,&HFF000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1
Style: Line,Inter,20,&H00404040,&H00404040,&HFF000000,&HFF000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const all = `${assTime(0)},${assTime(total)}`, X = 64;
  const ev = [
    // hairlines above and below the picture, and the title and address
    `Dialogue: 0,${all},Line,,0,0,0,,{\\an7\\pos(0,0)\\bord0\\shad0\\p1}m 0 ${VY - 2} l ${W} ${VY - 2} ${W} ${VY - 1} 0 ${VY - 1}{\\p0}`,
    `Dialogue: 0,${all},Line,,0,0,0,,{\\an7\\pos(0,0)\\bord0\\shad0\\p1}m 0 ${VY + 1080 + 1} l ${W} ${VY + 1080 + 1} ${W} ${VY + 1080 + 2} 0 ${VY + 1080 + 2}{\\p0}`,
    `Dialogue: 1,${all},Label,,0,0,0,,{\\an7\\pos(${X},236)}TRIPOLI: OPEN SOURCE  ·  LIBYA 1911 — PRESENT`,
    `Dialogue: 1,${all},Label,,0,0,0,,{\\an7\\pos(${X},${VY + 1080 + 34})}tripoli.gordonelnagar.dev`,
  ];
  for (const c of cues) {
    const A = assTime(INTRO + c.start / FPS), B = assTime(INTRO + c.end / FPS);
    const lines = wrapWords(c.text, 38), words = lines.flat().length, per = Math.max(2, Math.round(160 / words));
    ev.push(`Dialogue: 2,${A},${B},Tag,,0,0,0,,{\\an7\\pos(${X},300)\\fad(150,150)}${esc(c.tag.toUpperCase())}`);
    ev.push(`Dialogue: 2,${A},${B},Body,,0,0,0,,{\\an7\\pos(${X},346)\\fad(0,150)\\q2}${lines.map((l) => l.map((w) => `{\\kf${per}}${esc(w)} `).join('').trimEnd()).join('\\N')}`);
    if (lines.length > 5) console.warn(`caption runs to ${lines.length} lines: ${c.text.slice(0, 40)}…`);
  }
  return head + ev.join('\n') + '\n';
}

function main() {
  const intro = path.join(ROOT, 'libya-intro.mp4'), clean = path.join(ROOT, 'libya-demo-clean.mp4'), outro = path.join(ROOT, 'libya-outro.mp4'), scored = path.join(ROOT, 'libya-demo-final.mp4');
  for (const f of [intro, clean, outro, scored, path.join(ROOT, 'captions.json')]) if (!fs.existsSync(f)) throw new Error(`${path.basename(f)} is missing (see the top of this script)`);
  const cues: Cue[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'captions.json'), 'utf8')).cues;
  const total = dur(intro) + dur(clean) + dur(outro), T = dur(scored);
  if (Math.abs(total - T) > 0.05) throw new Error(`the pieces (${total.toFixed(2)} s) do not match the scored film (${T.toFixed(2)} s)`);
  fs.writeFileSync(path.join(ROOT, 'captions-vertical.ass'), buildAss(cues, T));
  const out = path.join(ROOT, 'libya-demo-vertical.mp4');
  const vf = `[0:v][1:v][2:v]concat=n=3:v=1:a=0,crop=1080:1080:x='${cropExpr(cues)}':y=0,pad=${W}:${H}:0:${VY}:black,ass=captions-vertical.ass,format=yuv420p[v]`;
  const r = run(['-y', '-v', 'error', '-i', intro, '-i', clean, '-i', outro, '-i', scored, '-filter_complex', vf, '-map', '[v]', '-map', '3:a:0',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-profile:v', 'high', '-r', String(FPS), '-c:a', 'copy', '-movflags', '+faststart', out]);
  if (!r.ok) throw new Error('encode failed: ' + r.out.slice(0, 1500));
  const p = JSON.parse(run(['-v', 'error', '-count_frames', '-show_entries', 'stream=width,height,nb_read_frames,codec_type:format=duration,size', '-of', 'json', out], 'ffprobe').out);
  const v = p.streams.find((s: any) => s.codec_type === 'video'), a = p.streams.find((s: any) => s.codec_type === 'audio');
  const dec = run(['-v', 'error', '-i', out, '-f', 'null', '-']);
  const ok = v.width === W && v.height === H && Math.abs(+p.format.duration - T) < 0.05 && !!a && dec.ok && !dec.out.trim();
  console.log(`${ok ? 'verified' : 'NOT verified'} ${path.basename(out)}: ${v.width}x${v.height}, ${(+p.format.duration).toFixed(2)} s, ${v.nb_read_frames} frames, ${(+p.format.size / 1e6).toFixed(1)} MB${dec.out.trim() ? ', decode errors' : ', decodes cleanly'}`);
  if (!ok) process.exitCode = 1;
}
main();
