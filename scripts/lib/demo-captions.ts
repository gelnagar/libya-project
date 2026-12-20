// Caption track for the demo video: captions.json (written by scripts/record-demo.ts) to a styled captions.ass and a
// plain captions.srt, both on the final timeline. Used by scripts/render-bookends.ts.
import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------- captions
export type Cue = { start: number; end: number; tag: string; text: string; panel?: boolean; chat?: boolean };   // panel: the dossier panel is open on the right; chat: the AI guide's chat is open bottom left   // frames on the walkthrough's own timeline
export const TAGS = ['1911 — PRESENT // TRIPOLI', 'TRIPOLI // STREET LEVEL', 'ABU SALIM — HADBA // SOUTHERN DISTRICTS', '1969 — 2011 // DETENTION NETWORK', '1911 — PRESENT // A CENTURY OF RECORDS', '1969 — 2011 // THE GADDAFI YEARS', 'MEMORIAL // IN MEMORY', 'MEMORIAL // THE UNCOUNTED', 'MEMORIAL // ABU SALIM · 28–29 JUNE 1996', 'DOSSIER // WHERE ACCOUNTS DIFFER', 'DOSSIER // EVIDENCE TRAIL', '1983 // DECLASSIFIED IMAGERY', '1983 — TODAY // MEMORY'];
const msOf = (s: string) => { const [h, m, rest] = s.split(':'), [sec, milli] = rest.split(','); return ((+h * 60 + +m) * 60 + +sec) * 1000 + +milli; };
/** The captions on the walkthrough's timeline: captions.json (written by record-demo.ts), or, for a recording made before it
 *  existed, captions.srt read once (still unshifted) and saved as captions.json, so a second run never shifts twice. */
export function loadCues(ROOT: string, FPS: number): Cue[] {
  const j = path.join(ROOT, 'captions.json');
  if (fs.existsSync(j)) return JSON.parse(fs.readFileSync(j, 'utf8')).cues;
  const srt = fs.readFileSync(path.join(ROOT, 'captions.srt'), 'utf8');
  const cues = srt.trim().split(/\n\s*\n/).map((b, i) => { const l = b.split('\n'), m = l[1].match(/(\S+) --> (\S+)/)!;
    return { start: Math.round(msOf(m[1]) / 1000 * FPS), end: Math.round(msOf(m[2]) / 1000 * FPS) + 1, tag: TAGS[i] || 'ONTOLOGY // HISTORICAL RECORD', text: l.slice(2).join(' '), panel: i >= 8 }; });
  fs.writeFileSync(j, JSON.stringify({ fps: FPS, cues }, null, 1) + '\n');
  return cues;
}
const assTime = (sec: number) => { const cs = Math.round(sec * 100); return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
const srtTime = (sec: number) => { const ms = Math.round(sec * 1000), p = (n: number, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
export function wrapWords(t: string, max: number) { const lines: string[][] = [[]]; let n = 0; for (const w of t.split(' ')) { if (n && n + 1 + w.length > max) { lines.push([]); n = 0; } lines[lines.length - 1].push(w); n += (n ? 1 : 0) + w.length; } return lines; }
const assEsc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\{/g, '(').replace(/\}/g, ')');
/** captions.ass on the final timeline (shifted by the intro): a sharp lower-third box at 82% black with a 1 px white border,
 *  a grey monospace tag line, and white Inter body text that streams in word by word (\kf) over the first 1.6 s, then holds. */
export function buildAss(cues: Cue[], shift: number, FPS: number, W = 1920, H = 1080) {
  const BY1 = 852, PAD = 28, STREAM = 1.6;
  const head = `[Script Info]
; Captions for the Tripoli: Open Source demo (scripts/render-bookends.ts). Timed to the final libya-demo.mp4, after its intro.
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Box,Inter,20,&H2E000000,&H2E000000,&H00FFFFFF,&HFF000000,0,0,0,0,100,100,0,0,1,1,0,7,0,0,0,1
Style: Tag,JetBrains Mono,15,&H00888888,&HFF888888,&HFF000000,&HFF000000,0,0,0,0,100,100,4,0,1,0,0,7,0,0,0,1
Style: Body,Inter,32,&H00FFFFFF,&HFFFFFFFF,&HFF000000,&HFF000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const ev: string[] = [];
  for (const c of cues) {
    const a = c.start / FPS + shift, b = c.end / FPS + shift, A = assTime(a), B = assTime(b);
    // while the dossier panel is open (right 360 px) the box moves left so it never covers the panel's text; while the AI
    // guide's chat is open (bottom left, to x 480) as well, the box narrows to the space between the two
    const dx = c.panel ? -76 : 0, BX0 = c.chat ? 500 : 300 + dx, BX1 = c.chat ? 1540 : 1620 + dx;
    // body lines: about 98 characters fit the full width; the box grows upward for a third line, its bottom edge fixed
    const lines = wrapWords(c.text, Math.floor(98 * (BX1 - BX0) / 1320)), BY0 = BY1 - 72 - 40 * Math.max(2, lines.length);
    // the box: a vector rectangle, 82% black fill (alpha &H2E), 1 px white border, square corners
    ev.push(`Dialogue: 0,${A},${B},Box,,0,0,0,,{\\an7\\pos(0,0)\\fad(120,150)\\bord0\\shad0\\p1}m ${BX0} ${BY0} l ${BX1} ${BY0} ${BX1} ${BY1} ${BX0} ${BY1}{\\p0}`);
    // the 1 px white border, drawn one pixel inside the box so it reads on light and dark map backgrounds alike
    ev.push(`Dialogue: 1,${A},${B},Box,,0,0,0,,{\\an7\\pos(0,0)\\fad(120,150)\\1a&HFF&\\3c&HFFFFFF&\\3a&H00&\\bord1\\shad0\\p1}m ${BX0 + 1} ${BY0 + 1} l ${BX1 - 1} ${BY0 + 1} ${BX1 - 1} ${BY1 - 1} ${BX0 + 1} ${BY1 - 1}{\\p0}`);
    ev.push(`Dialogue: 2,${A},${B},Tag,,0,0,0,,{\\an7\\pos(${BX0 + PAD},${BY0 + 22})\\fad(120,150)}${assEsc(c.tag.toUpperCase())}`);
    // body: each word gets an equal share of the streaming time (centiseconds), so the whole line decodes in STREAM seconds
    const words = lines.flat().length, per = Math.max(2, Math.round(STREAM * 100 / words));
    const body = lines.map((l) => l.map((w) => `{\\kf${per}}${assEsc(w)} `).join('').trimEnd()).join('\\N');
    ev.push(`Dialogue: 2,${A},${B},Body,,0,0,0,,{\\an7\\pos(${BX0 + PAD},${BY0 + 54})\\fad(0,150)\\q2}${body}`);
  }
  return head + ev.join('\n') + '\n';
}
export function writeSrt(cues: Cue[], shift: number, file: string, FPS: number) {
  fs.writeFileSync(file, cues.map((c, i) => `${i + 1}\n${srtTime(c.start / FPS + shift)} --> ${srtTime((c.end - 1) / FPS + shift)}\n${wrapWords(c.text, 82).map((l) => l.join(' ')).join('\n')}\n`).join('\n'));
}

