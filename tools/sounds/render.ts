// Writes every reward sound as a WAV file and measures it: node tools/sounds/render.ts <output folder>
import { mkdirSync, writeFileSync } from 'node:fs';
import { type EventId, EVENTS, LEVELS, SETS, lengthOf, takes } from './sets.ts';
import { GUNS, GUN_TAKES, type GunId, VERSIONS, type Version, shot } from './guns.ts';
import { type Buf, Mix, SR, filter, level, loudness, peakOf, phoneLoss, presence, room, trim, wav } from './dsp.ts';

const out = process.argv[2] ?? 'dist/sounds'; mkdirSync(out, { recursive: true });
/** The most each event may lose on a phone speaker (dB). The headshot has to survive almost whole. */
const PHONE: Partial<Record<EventId, number>> = { head: -1, headkill: -2, hit: -2, place: -5 };
const energy = (ch: Buf[]) => ch.reduce((s, c) => s + c.reduce((a, v) => a + v * v, 0), 0) + 1e-20;
let bytes = 0; const shapes: Record<string, number[]> = {}; const bad: string[] = [];
console.log('sound              ms  peak dB  loud dB  attack ms  on a phone dB  centre Hz');
SETS.forEach((set, si) => EVENTS.forEach((ev, ei) => { for (let v = 0; v < takes(ev); v++) {
  const m = new Mix(lengthOf(ev) + 0.1, 1000 * si + 10 * ei + v + 1); set.play[ev](m, v); m.eq('hp', 55);
  const ch = trim(level(presence(room(m.buf, ...set.room, si * 7 + ei + 1), PHONE[ev] ?? -3), LEVELS[ev])), name = `${set.id}-${ev}${takes(ev) > 1 ? v + 1 : ''}`;
  const file = wav(ch); bytes += file.length; writeFileSync(`${out}/${name}.wav`, file);
  // Outline for drawing the sound: the peak in each 5 ms.
  if (v === 0) shapes[`${set.id}-${ev}`] = Array.from({ length: Math.ceil(ch[0].length / 240) }, (_, i) => Math.round(100 * peakOf([ch[0].subarray(i * 240, i * 240 + 240)])));
  const pk = peakOf(ch), at = (l: number) => ch[0].findIndex((x) => Math.abs(x) >= l), first = Math.max(...Array.from(ch[0].subarray(0, SR * 0.03), Math.abs)), attack = ((at(first * 0.9) - at(first * 0.1)) / SR) * 1000;
  const phone = phoneLoss(ch);
  let num = 0, den = 0; for (let f = 100; f < 16000; f *= 1.26) { const e = energy([filter(Float64Array.from(ch[0]), 'bp', f, 4)]); num += Math.log2(f) * e; den += e; }
  console.log(name.padEnd(16), String(Math.round((ch[0].length / SR) * 1000)).padStart(5), (20 * Math.log10(pk)).toFixed(1).padStart(8), loudness(ch).toFixed(1).padStart(8), attack.toFixed(1).padStart(10), phone.toFixed(1).padStart(14), (2 ** (num / den)).toFixed(0).padStart(10));
  if (pk > 0.9 || !Number.isFinite(pk)) bad.push(`${name} clips`); if (Math.abs(loudness(ch) - LEVELS[ev]) > 1) bad.push(`${name} misses its loudness`); if (phone < (PHONE[ev] ?? -3) - 1) bad.push(`${name} is weak on a phone`); if (attack > 5 && (ev === 'hit' || ev === 'head')) bad.push(`${name} starts slowly`);
} }));
// Guns. Weight is measured as the share of energy below 200 Hz, tail as the time to fall 40 dB from the peak.
console.log('\ngun                      ms  peak dB  loud dB  low share  on a phone dB  tail ms');
for (const ver of Object.keys(VERSIONS) as Version[]) (Object.keys(GUNS) as GunId[]).forEach((id, gi) => { for (let k = 0; k < GUN_TAKES; k++) {
  const raw = shot(id, ver, k, 9000 + gi * 10 + k), ch = trim(level(presence(raw.map((c) => filter(c, 'hp', 32)), -6), GUNS[id].level)), name = `gun-${ver}-${id}${k + 1}`, file = wav(ch); bytes += file.length; writeFileSync(`${out}/${name}.wav`, file);
  if (k) continue;
  shapes[`${ver}-${id}`] = Array.from({ length: Math.ceil(ch[0].length / 240) }, (_, i) => Math.round(100 * peakOf([ch[0].subarray(i * 240, i * 240 + 240)])));
  const pk = peakOf(ch), low = energy([filter(filter(Float64Array.from(ch[0]), 'lp', 200), 'lp', 200)]) / energy([ch[0]]), s = shapes[`${ver}-${id}`], tail = s.findLastIndex((x) => x > pk) * 5, phone = phoneLoss(ch);
  console.log(name.padEnd(21), String(Math.round((ch[0].length / SR) * 1000)).padStart(5), (20 * Math.log10(pk)).toFixed(1).padStart(8), loudness(ch).toFixed(1).padStart(8), `${Math.round(low * 100)}%`.padStart(9), phone.toFixed(1).padStart(14), String(tail).padStart(8));
  if (pk > 0.9) bad.push(`${name} clips`); if (Math.abs(loudness(ch) - GUNS[id].level) > 1) bad.push(`${name} misses its loudness`); if (phone < -7.5) bad.push(`${name} is weak on a phone`);
} });
console.log(`${(bytes / 1e6).toFixed(1)} MB`, bad.length ? `\nProblems:\n${bad.join('\n')}` : '\nNo problems found');
writeFileSync(`${out}/shapes.json`, JSON.stringify(shapes));
