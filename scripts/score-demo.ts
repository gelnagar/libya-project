// Scores the demo video: a music bed cut from background.mp3 across the three acts, plus synthesized telemetry accents.
//
//   node scripts/score-demo.ts [--in libya-demo-final.mp4] [--music background.mp3] [--out libya-demo-scored.mp4]
//
// Timeline (measured from the video, not assumed): intro 0–7 s, walkthrough 7 s to T−7 s, outro the last 7 s.
//   - three lock-on ticks (1400 Hz + 900 Hz, 25 ms, −24 dBFS) at 1.6, 2.9 and 4.2 s, where each target bracket snaps
//     (the snap curve moves fastest at its start, so that is the visible hit)
//   - a 65 Hz sub pulse (−20 dBFS, decaying over 0.8 s) 0.8 s into the outro, when the Libya outline starts to draw
//   - bed, intro: the quiet opening of the track (0:00), volume 0.10, fading in over 0.8 s
//   - bed, walkthrough: from 0:35, where the track fills out, volume 0.16, 0.5 s crossfade in. The track is 125 s, so the
//     106 s walkthrough cannot run from 0:35 to its end: at T−39 s it loops back to 0:09 with a 2 s crossfade
//   - bed, outro: the track's low sustained tail (from 1:52), 0.5 s crossfade, exponential fade to silence over the last 3.5 s
// The mix is peak-limited at −1 dBFS so nothing clips; the video stream is copied untouched (-c:v copy).
// Verified after muxing: same video stream (checksum), audio as long as the video, clean decode, and the ticks and the
// pulse found in the mixed audio at the planned times.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const IN = arg('--in', 'libya-demo-final.mp4'), MUSIC = arg('--music', 'background.mp3'), OUT = arg('--out', 'libya-demo-scored.mp4');
const INTRO = 7.0, OUTRO = 7.0, SR = 48000, TARGET = +arg('--lufs', '-23');   // gentle normalization: EBU R128 broadcast loudness
const run = (args: string[], cmd = 'ffmpeg') => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 }); return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') }; };
const dur = (f: string, sel = 'format=duration') => +run(['-v', 'error', '-show_entries', sel, '-of', 'csv=p=0', f], 'ffprobe').out.trim().split('\n')[0];

function main() {
  for (const f of [IN, MUSIC]) if (!fs.existsSync(f)) throw new Error(`${f} is missing`);
  const T = dur(IN), M = dur(MUSIC);                                   // 1. the exact length of the video
  console.log(`video ${IN}: ${T.toFixed(3)} s; music ${MUSIC}: ${M.toFixed(3)} s`);
  const WALK0 = INTRO, OUT0 = T - OUTRO, LOOP = OUT0 - 32;             // act boundaries on the video's timeline
  const TICKS = [1.6, 2.9, 4.2], PULSE = OUT0 + 0.8;
  if (M < 35 + (LOOP - WALK0) + 1 || M < 112 + OUTRO) throw new Error('the music is too short for this plan');

  // one bed segment: music [from, from+len) placed at `at`, with its own volume and fades (crossfades overlap neighbours)
  type Seg = { at: number; from: number; len: number; vol: number; fin: number; fout: number; curveOut?: string };
  const segs: Seg[] = [
    { at: 0, from: 0, len: WALK0 + 0.25, vol: 0.10, fin: 0.8, fout: 0.5 },                                        // intro drone
    { at: WALK0 - 0.25, from: 35 - 0.25, len: LOOP + 1 - (WALK0 - 0.25), vol: 0.16, fin: 0.5, fout: 2 },          // walkthrough, from 0:35
    { at: LOOP - 1, from: 9, len: OUT0 + 0.25 - (LOOP - 1), vol: 0.16, fin: 2, fout: 0.5 },                         // loops back to 0:09
    { at: OUT0 - 0.25, from: 112 - 0.25, len: T - (OUT0 - 0.25), vol: 0.16, fin: 0.5, fout: 3.5, curveOut: 'exp' }, // outro tail, from 1:52
  ];
  const inputs: string[] = ['-i', MUSIC], parts: string[] = [], labels: string[] = [];
  segs.forEach((s, i) => {
    parts.push(`[0:a]atrim=start=${s.from.toFixed(3)}:duration=${s.len.toFixed(3)},asetpts=PTS-STARTPTS,aresample=${SR},aformat=channel_layouts=stereo,volume=${s.vol},`
      + `afade=t=in:st=0:d=${s.fin}:curve=qsin,afade=t=out:st=${(s.len - s.fout).toFixed(3)}:d=${s.fout}:curve=${s.curveOut || 'qsin'},adelay=${Math.round(s.at * 1000)}:all=1[b${i}]`);
    labels.push(`[b${i}]`);
  });
  // 2. synthesized accents: ticks (two sines, 1.5 ms attack, fast decay) and the sub pulse (10 ms attack, 0.8 s decay)
  const tick = (a: number) => `aevalsrc=exprs='${a}*(0.5*sin(2*PI*1400*t)+0.5*sin(2*PI*900*t))*min(1\\,t/0.0015)*exp(-t/0.007)':s=${SR}:d=0.025:c=stereo`;
  const amp = (db: number) => Math.pow(10, db / 20).toFixed(5);
  TICKS.forEach((t, i) => { parts.push(`${tick(+amp(-24))},adelay=${Math.round(t * 1000)}:all=1[t${i}]`); labels.push(`[t${i}]`); });
  parts.push(`aevalsrc=exprs='${amp(-20)}*sin(2*PI*65*t)*min(1\\,t/0.01)*exp(-t/0.2)':s=${SR}:d=0.8:c=stereo,afade=t=out:st=0.7:d=0.1,adelay=${Math.round(PULSE * 1000)}:all=1[p]`);
  labels.push('[p]');
  // 3+4. mix without amix's level division, pad/trim to exactly T, then a limiter so peaks stay under −1 dBFS
  parts.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,apad,atrim=end=${T.toFixed(3)},alimiter=limit=0.891:attack=5:release=80:level=false[mix]`);
  const wav = 'tmp-score.wav';
  const mix = run(['-y', '-v', 'error', ...inputs, '-filter_complex', parts.join(';'), '-map', '[mix]', '-c:a', 'pcm_s16le', wav]);
  if (!mix.ok) throw new Error('mix failed: ' + mix.out.slice(0, 800));
  // gentle normalization: one uniform gain to the target loudness (every level relation above is kept), never past −1 dBFS
  const loud = run(['-v', 'info', '-i', wav, '-af', 'ebur128=peak=true', '-f', 'null', '-']).out;
  const I = +(loud.match(/I:\s+(-?[\d.]+) LUFS/g) || ['I: -70 LUFS']).pop()!.match(/-?[\d.]+/)![0];
  const P = +(loud.match(/Peak:\s+(-?[\d.]+) dBFS/g) || ['Peak: 0 dBFS']).pop()!.match(/-?[\d.]+/)![0];
  const gain = Math.min(TARGET - I, -1 - P);
  const wav2 = 'tmp-score-norm.wav';
  const norm = run(['-y', '-v', 'error', '-i', wav, '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.891:attack=5:release=80:level=false`, '-c:a', 'pcm_s16le', wav2]);
  if (!norm.ok) throw new Error('normalization failed: ' + norm.out.slice(0, 400));
  fs.renameSync(wav2, wav);
  console.log(`loudness ${I.toFixed(1)} LUFS (peak ${P.toFixed(1)} dBFS) raised by ${gain.toFixed(1)} dB toward ${TARGET} LUFS`);

  // check the planned accents are where they should be, in the mixed audio itself
  const pcm = spawnSync('ffmpeg', ['-v', 'error', '-i', wav, '-ac', '1', '-f', 's16le', '-'], { maxBuffer: 1 << 30 }).stdout as Buffer;
  const s = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
  // the ticks are the only content above ~800 Hz that starts this sharply: find the sharpest rise near each planned time
  const near = (t: number, w = 0.15) => { let best = -1, at = t; for (let i = Math.floor((t - w) * SR); i < (t + w) * SR - 1; i++) { const d = Math.abs(s[i + 1] - s[i]); if (d > best) { best = d; at = i / SR; } } return at; };
  const found = TICKS.map((t) => near(t));
  let peak = 0; for (const v of s) peak = Math.max(peak, Math.abs(v));
  const lows = (() => { let e0 = 0, e1 = 0; for (let i = Math.floor((PULSE - 0.3) * SR); i < (PULSE - 0.05) * SR; i++) e0 += s[i] * s[i]; for (let i = Math.floor(PULSE * SR); i < (PULSE + 0.25) * SR; i++) e1 += s[i] * s[i]; return 10 * Math.log10((e1 + 1) / (e0 + 1)); })();
  console.log(`mix: peak ${(20 * Math.log10(peak / 32768)).toFixed(2)} dBFS; ticks at ${found.map((x) => x.toFixed(3)).join(', ')} s (planned ${TICKS.join(', ')}); sub pulse adds ${lows.toFixed(1)} dB at ${PULSE.toFixed(2)} s`);
  const accentsOk = found.every((x, i) => Math.abs(x - TICKS[i]) < 0.02) && lows > 1 && peak < 32768 * 0.95;

  // mux: video copied, audio AAC 192k
  const mux = run(['-y', '-v', 'error', '-i', IN, '-i', wav, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', OUT]);
  if (!mux.ok) throw new Error('mux failed: ' + mux.out.slice(0, 800));
  const md5 = (f: string) => run(['-v', 'error', '-i', f, '-map', '0:v:0', '-c', 'copy', '-f', 'md5', '-'], 'ffmpeg').out.trim();
  const vSame = md5(IN) === md5(OUT);
  const vDur = +run(['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', OUT], 'ffprobe').out.trim();
  const aDur = +run(['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', OUT], 'ffprobe').out.trim();
  const dec = run(['-v', 'error', '-i', OUT, '-f', 'null', '-']);
  const ok = vSame && Math.abs(vDur - T) < 0.02 && Math.abs(aDur - T) < 0.05 && dec.ok && !dec.out.trim() && accentsOk;
  console.log(ok ? `verified ${OUT}: video ${vDur.toFixed(3)} s (stream identical to ${IN}), audio ${aDur.toFixed(3)} s, decodes cleanly` : `NOT verified: video same ${vSame}, video ${vDur}, audio ${aDur}, accents ${accentsOk}, ${dec.out.slice(0, 400)}`);
  if (ok) fs.rmSync(wav, { force: true }); else process.exitCode = 1;
}
main();
