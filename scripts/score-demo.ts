// Scores the demo video: one continuous pass of background.mp3 under a smooth volume curve, plus quiet telemetry accents.
//
//   node scripts/score-demo.ts [--in libya-demo-final.mp4] [--music background.mp3] [--out libya-demo-scored.mp4]
//                              [--lufs -24] [--lowpass 1500] [--intro 12.8] [--outro 7] [--fadein 2] [--fadeout 3]
//                              [--ticks 2.2,4.2,6.2] [--replace]
//
// Music: "Dark Documentary" by Sub_Clair (Pixabay Content License; see AUDIO_CREDITS.md). Copy it to background.mp3
// (git-ignored: the licence does not allow sharing the file on its own).
//
// The video stream is copied untouched (-c:v copy); only the audio is built:
//   - one unbroken stream of the track from 0 to T. If the track is shorter than the video it is joined to itself with
//     a 4 s crossfade (acrossfade=d=4). The join is made inside the track's full-level body: the first pass ends just
//     before the track's own fade-out and the next begins just after its own fade-in, so the crossfade never passes
//     through two quiet fades at once (that made a ~10 dB dip). A track longer than the video is simply trimmed. A
//     low-pass (default 1.5 kHz) on the music keeps it a warm, distant underscore; the accents stay unfiltered and crisp.
//   - one continuous volume curve (smooth s-shaped ramps, evaluated every 256 samples so there are no steps):
//       fade in over --fadein s (2) to 0.045 (intro) -> ramp over 3 s after the intro to 0.065 (overview) ->
//       swell over 4 s to 0.095 where the memorial scenes begin (first MEMORIAL caption; else T/2) ->
//       hold, then fade to silence over the last --fadeout s (3)
//   - lock-on ticks (1400 + 900 Hz, 25 ms, peak -27 dBFS at -26 LUFS) at the intro's bracket snaps, and a 65 Hz pulse
//     (peak -26 dBFS at -26 LUFS, 0.8 s decay) 0.8 s into the outro; both move with --lufs so the balance stays the same
//   - the bed is set to the target loudness (-26 LUFS) before the accents go on, so they stay at their quiet levels; a
//     limiter at -1 dBFS guards the peaks. Verified: loudness, no clipping, the video stream unchanged, audio as long as
//     the video, clean decode, accents in place. With --replace the input is overwritten with the scored file afterwards.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const IN = arg('--in', 'libya-demo-final.mp4'), MUSIC = arg('--music', 'background.mp3'), OUT = arg('--out', 'libya-demo-scored.mp4');
const TARGET = +arg('--lufs', '-24'), LOWPASS = +arg('--lowpass', '1500'), INTRO = +arg('--intro', '12.8'), OUTRO = +arg('--outro', '7');
const FADEIN = +arg('--fadein', '2'), FADEOUT = +arg('--fadeout', '3');
const TICKS = arg('--ticks', '2.2,4.2,6.2').split(',').map(Number), SR = 48000;
const run = (args: string[], cmd = 'ffmpeg') => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 }); return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') }; };
const probeDur = (f: string, sel: string) => +run(['-v', 'error', ...sel.split(' '), '-of', 'csv=p=0', f], 'ffprobe').out.trim().split('\n')[0];
const ebur = (f: string) => { const o = run(['-v', 'info', '-i', f, '-map', '0:a', '-af', 'ebur128=peak=true', '-f', 'null', '-']).out;
  const tail = o.slice(o.lastIndexOf('Summary'));
  const num = (re: RegExp) => +((tail.match(re) || [])[1] ?? NaN); return { I: num(/I:\s+(-?[\d.]+) LUFS/), peak: num(/Peak:\s+(-?[\d.]+) dBFS/) }; };
const pcm = (f: string, af = 'anull') => { const b = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-af', af, '-ac', '1', '-ar', String(SR), '-f', 's16le', '-'], { maxBuffer: 1 << 30 }).stdout as Buffer; return new Int16Array(b.buffer, b.byteOffset, b.length / 2); };

/** The first memorial caption's start in captions.srt (already on the final timeline), else the middle of the video. */
function swellAt(T: number) {
  try {
    const blocks = fs.readFileSync('captions.srt', 'utf8').trim().split(/\n\s*\n/);
    const tags = JSON.parse(fs.readFileSync('captions.json', 'utf8')).cues.map((c: { tag: string }) => c.tag);
    const i = tags.findIndex((t: string) => /^MEMORIAL/.test(t)); if (i < 0 || !blocks[i]) return T / 2;
    const m = blocks[i].split('\n')[1].match(/(\d+):(\d+):(\d+),(\d+)/)!; return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
  } catch { return T / 2; }
}

function main() {
  for (const f of [IN, MUSIC]) if (!fs.existsSync(f)) throw new Error(`${f} is missing`);
  const T = probeDur(IN, '-show_entries format=duration'), M = probeDur(MUSIC, '-show_entries format=duration');
  const SWELL = swellAt(T), PULSE = T - OUTRO + 0.8;
  console.log(`video ${IN}: T = ${T.toFixed(3)} s; music ${M.toFixed(3)} s; intro ${INTRO} s, swell at ${SWELL.toFixed(2)} s, outro from ${(T - OUTRO).toFixed(2)} s`);

  // 1. the continuous bed. Where the track's own fades are: the first and last half-second within 6 dB of its median level
  const m = pcm(MUSIC), H = SR / 2, lev: number[] = [];
  for (let i = 0; i + H <= m.length; i += H) { let e = 0; for (let k = i; k < i + H; k++) e += m[k] * m[k]; lev.push(10 * Math.log10(e / H + 1)); }
  const med = [...lev].sort((a, b) => a - b)[Math.floor(lev.length / 2)];
  const head = lev.findIndex((x) => x > med - 6) * 0.5, tail = (lev.length - [...lev].reverse().findIndex((x) => x > med - 6)) * 0.5;
  // passes: the first from 0 (its quiet opening suits the intro) to the tail; later ones from the head; the last runs on
  const passes: [number, number][] = [[0, tail]];
  let total = tail;
  while (total < T + 1) { const last = total - 4 + (M - head) >= T + 1; const p: [number, number] = [head, last ? M : tail]; passes.push(p); total += (p[1] - p[0]) - 4; }
  if (passes.length === 1) passes[0] = [0, M];
  const inputs: string[] = ['-i', MUSIC];
  let chain = `[0:a]asplit=${passes.length}${passes.map((_, i) => `[s${i}]`).join('')};`;
  passes.forEach(([a, b], i) => { chain += `[s${i}]atrim=start=${a.toFixed(3)}:end=${b.toFixed(3)},asetpts=PTS-STARTPTS[p${i}];`; });
  let last = '[p0]';
  for (let i = 1; i < passes.length; i++) { chain += `${last}[p${i}]acrossfade=d=4:c1=qsin:c2=qsin[x${i}];`; last = `[x${i}]`; }
  const copies = passes.length;
  console.log(`track body ${head.toFixed(1)}–${tail.toFixed(1)} s; passes ${passes.map(([a, b]) => a.toFixed(1) + '–' + b.toFixed(1)).join(' + ')} (4 s crossfades)`);
  // 2. one continuous volume curve (s-shaped ramps; S(x) = smoothstep)
  const S = (x: string) => `(clip(${x},0,1)*clip(${x},0,1)*(3-2*clip(${x},0,1)))`;
  const vol = [`0.045*${S(`t/${FADEIN}`)}`,                            // fade in to 0.045
    `+0.020*${S(`(t-${INTRO})/3`)}`,                                   // to 0.065 over 3 s after the intro
    `+0.030*${S(`(t-${SWELL.toFixed(3)})/4`)}`].join('');              // to 0.095 over 4 s from the memorial scenes
  const fadeOut = `(1-${S(`(t-${(T - FADEOUT).toFixed(3)})/${FADEOUT}`)})`;   // to silence over the last FADEOUT s
  const bed = `${chain}${last}aresample=${SR},aformat=channel_layouts=stereo,atrim=end=${T.toFixed(3)},lowpass=f=${LOWPASS},asetnsamples=n=256,volume='(${vol})*${fadeOut}':eval=frame[bed]`;
  const bedWav = 'tmp-score-bed.wav';
  let r = run(['-y', '-v', 'error', ...inputs, '-filter_complex', bed, '-map', '[bed]', '-c:a', 'pcm_s24le', bedWav]);
  if (!r.ok) throw new Error('bed failed: ' + r.out.slice(0, 800));
  // 3. the bed to the target loudness (one uniform gain, so the curve's shape is kept)
  const b0 = ebur(bedWav), gain = TARGET - b0.I;
  console.log(`bed (${copies} pass${copies > 1 ? 'es joined with 4 s crossfades' : ''}): ${b0.I.toFixed(1)} LUFS, peak ${b0.peak.toFixed(1)} dBFS -> gain ${gain.toFixed(1)} dB`);
  // 4. accents at fixed quiet levels on the leveled bed; a limiter guards peaks at -1 dBFS
  const amp = (db: number) => Math.pow(10, (db + TARGET + 26) / 20).toFixed(5);   // accent levels follow the target
  const parts = [`[0:a]volume=${gain.toFixed(2)}dB[b]`]; const labels = ['[b]'];
  TICKS.forEach((t, i) => { parts.push(`aevalsrc=exprs='${amp(-27)}*(0.5*sin(2*PI*1400*t)+0.5*sin(2*PI*900*t))*min(1\\,t/0.0015)*exp(-t/0.007)':s=${SR}:d=0.025:c=stereo,adelay=${Math.round(t * 1000)}:all=1[t${i}]`); labels.push(`[t${i}]`); });
  parts.push(`aevalsrc=exprs='${amp(-26)}*sin(2*PI*65*t)*min(1\\,t/0.01)*exp(-t/0.2)':s=${SR}:d=0.8:c=stereo,afade=t=out:st=0.7:d=0.1,adelay=${Math.round(PULSE * 1000)}:all=1[p]`); labels.push('[p]');
  parts.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,atrim=end=${T.toFixed(3)},alimiter=limit=0.891:attack=5:release=80:level=false[mix]`);
  const wav = 'tmp-score.wav';
  r = run(['-y', '-v', 'error', '-i', bedWav, '-filter_complex', parts.join(';'), '-map', '[mix]', '-c:a', 'pcm_s24le', wav]);
  if (!r.ok) throw new Error('mix failed: ' + r.out.slice(0, 800));

  // the accents in the mixed audio, each measured in its own band (as the ear separates them): ticks around 1.1–1.8 kHz,
  // the pulse below 110 Hz, against the bed in the same band just before
  const rise = (s: Int16Array, t: number, len: number) => { const pk = (a: number, b: number) => { let m = 0; for (let i = Math.max(0, Math.floor(a * SR)); i < Math.min(s.length, b * SR); i++) m = Math.max(m, Math.abs(s[i])); return 20 * Math.log10(m + 1); }; return pk(t, t + len) - pk(t - 0.5, t - 0.05); };
  const hi = pcm(wav, 'highpass=f=1100,lowpass=f=1800'), lo = pcm(wav, 'lowpass=f=110');
  const tickRise = TICKS.map((t) => rise(hi, t, 0.05)), pulseRise = rise(lo, PULSE, 0.3);
  console.log(`accents (in their own bands): ticks ${tickRise.map((x) => '+' + x.toFixed(1) + ' dB').join(', ')} over the bed; pulse +${pulseRise.toFixed(1)} dB at ${PULSE.toFixed(2)} s`);

  // mux, video copied
  r = run(['-y', '-v', 'error', '-i', IN, '-i', wav, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', OUT]);
  if (!r.ok) throw new Error('mux failed: ' + r.out.slice(0, 800));
  const md5 = (f: string) => run(['-v', 'error', '-i', f, '-map', '0:v:0', '-c', 'copy', '-f', 'md5', '-']).out.trim();
  const vSame = md5(IN) === md5(OUT);
  const vDur = probeDur(OUT, '-select_streams v:0 -show_entries stream=duration'), aDur = probeDur(OUT, '-select_streams a:0 -show_entries stream=duration');
  const L = ebur(OUT), dec = run(['-v', 'error', '-i', OUT, '-f', 'null', '-']);
  const ok = vSame && Math.abs(vDur - T) < 0.02 && Math.abs(aDur - T) < 0.05 && Math.abs(L.I - TARGET) <= 0.7 && L.peak < -1 && dec.ok && !dec.out.trim()
    && tickRise.every((x) => x > 6) && pulseRise > 6;
  console.log(`${ok ? 'verified' : 'NOT verified'} ${OUT}: loudness ${L.I.toFixed(1)} LUFS (target ${TARGET}), peak ${L.peak.toFixed(1)} dBFS, video ${vDur.toFixed(3)} s ${vSame ? '(stream unchanged)' : '(STREAM CHANGED)'}, audio ${aDur.toFixed(3)} s${dec.out.trim() ? ', decode errors' : ', decodes cleanly'}`);
  if (!ok) { process.exitCode = 1; return; }
  for (const f of [bedWav, wav]) fs.rmSync(f, { force: true });
  if (process.argv.includes('--replace')) { fs.copyFileSync(OUT, IN); console.log(`${IN} overwritten with the scored cut`); }
}
main();
