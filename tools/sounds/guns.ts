import type { WeaponId } from '../../shared/weapons.ts';
import { type Buf, Mix, SR, filter, seconds } from './dsp.ts';

export type GunId = Exclude<WeaponId, 'blade'>;
/** size: how big the charge is, which sets the length and depth of the blast. crack: share of sharp highs. action: when the mechanism is heard, and how much. tube: note of a hollow barrel. */
interface Gun { size: number; thump: number; crack: number; body: number; action: [at: number, pitch: number, gain: number][]; tube?: number; level: number }
export const GUNS: Record<GunId, Gun> = {
  // Colt Python, .357 Magnum: a big sharp boom and nothing after it, since a revolver has no slide.
  revolver: { size: 1.25, thump: 64, crack: 0.9, body: 270, action: [], level: -14 },
  // SIG P228, 9 mm: a firm pop, then the slide going back and home.
  pistol: { size: 0.74, thump: 88, crack: 0.7, body: 360, action: [[0.03, 2100, 0.1], [0.058, 1650, 0.14]], level: -17 },
  // Glock 18, 9 mm at 1,000+ rounds a minute: shorter and lighter, with a quick slide.
  autopistol: { size: 0.56, thump: 98, crack: 0.75, body: 430, action: [[0.018, 2700, 0.09], [0.038, 2200, 0.1]], level: -19 },
  // Remington 870, 12 gauge: the widest push of all, then the pump back and forward.
  shotgun: { size: 1.6, thump: 50, crack: 0.5, body: 195, action: [[0.36, 1100, 0.3], [0.378, 1700, 0.2], [0.52, 1350, 0.36], [0.535, 2100, 0.22]], level: -13 },
  // MP5, 9 mm from a longer barrel: soft and round, with a heavy bolt you can hear between shots.
  smg: { size: 0.62, thump: 90, crack: 0.45, body: 340, action: [[0.024, 1500, 0.17], [0.05, 1900, 0.13]], level: -18.5 },
  // M4A1, 5.56 mm: a fast supersonic snap over a lean thump, then the bolt carrier.
  carbine: { size: 0.95, thump: 74, crack: 1.1, body: 300, action: [[0.034, 2000, 0.1], [0.066, 1550, 0.13]], level: -16 },
  // Remington 700, .308: the hardest crack and the deepest boom. The bolt lifts, pulls, pushes and locks.
  longrifle: { size: 1.75, thump: 46, crack: 1.1, body: 215, action: [[0.46, 2100, 0.12], [0.55, 1300, 0.17], [0.76, 1450, 0.18], [0.86, 2000, 0.16]], level: -13 },
  // M79, 40 mm: low pressure in a wide tube, so it goes "thoonk" instead of bang.
  ricochet: { size: 0.9, thump: 76, crack: 0.12, body: 210, action: [], tube: 172, level: -17 },
};
/** The same shot heard three ways. bright scales the crack, low the thump, tail is [level, length in seconds, darkness in Hz]. */
export const VERSIONS = {
  tight: { bright: 0.75, low: 1.1, hold: 0.75, walls: 0.35, tail: [0.05, 0.28, 1500] },
  arena: { bright: 0.8, low: 1, hold: 1, walls: 1, tail: [0.15, 0.95, 1300] },
  heavy: { bright: 0.36, low: 1.5, hold: 1.25, walls: 0.55, tail: [0.09, 0.55, 700] },
} as const;
export type Version = keyof typeof VERSIONS;
export const GUN_TAKES = 3;

/** Noise whose top end closes as it fades, the way hot gas slows down. Decays in two stages: a snap, then a push. */
function gas(m: Mix, at: number, open: number, close: number, shut: number, snap: number, push: number, g: number) {
  const x = seconds(push * 1.05), k1 = Math.exp(-6.908 / (snap * SR)), k2 = Math.exp(-6.908 / (push * SR)); let a = 0.72, b = 0.28, l1 = 0, l2 = 0;
  for (let i = 0; i < x.length; i++) { const c = 1 - Math.exp((-2 * Math.PI * (close + (open - close) * Math.exp(-i / (shut * SR)))) / SR); l1 += c * (m.r() * 2 - 1 - l1); l2 += c * (l1 - l2); x[i] = l2 * (a + b) * Math.min(1, i / 8); a *= k1; b *= k2; }
  return m.add(x, at, g);
}
/** Friedlander wave: the pressure jump and suction of a real blast. */
function blast(m: Mix, at: number, T: number, g: number) { const x = seconds(T * 7); for (let i = 0; i < x.length; i++) { const t = i / SR / T; x[i] = (1 - t) * Math.exp(-1.1 * t) * Math.min(1, i / 5); } return m.add(x, at, g); }

export function shot(id: GunId, version: Version, take: number, seed: number): [Buf, Buf] {
  const w = GUNS[id], v = VERSIONS[version], [wet, len, dark] = v.tail, tailLen = len * (0.65 + w.size * 0.35), last = w.action.at(-1)?.[0] ?? 0;
  const m = new Mix(Math.max(tailLen, last + 0.15, 0.4) + 0.12, seed), tune = 1 + [0, 0.025, -0.025][take], s = w.size;
  blast(m, 0, 0.0011 * s, 0.9 * v.bright + 0.2); blast(m, 0.0012, 0.0042 * s, 0.8);
  gas(m, 0, 11000 * v.bright + 2500, 500, 0.011 * s * v.hold, 0.022 * s, 0.13 * s * v.hold, 1.9 * (0.5 + w.crack * 0.5));
  if (w.crack > 0.5) m.noise(0, 'hp', 3800, 0.7, 0.013 * s, 0.75 * w.crack * v.bright);
  // The thump is part tone, part low rumble. A pure tone alone sounds like a drum machine.
  m.sweep(0.001, w.thump * 2.7 * tune, w.thump * tune, 0.014 * s, 0.2 * s * v.hold, 1.05 * v.low, 1.2);
  m.noise(0.001, 'lp', w.thump * 2.2, 0.9, 0.17 * s * v.hold, 3.2 * v.low, 0.001); m.noise(0.001, 'bp', w.body * tune, 0.8, 0.075 * s * v.hold, 1.7, 0.0006);
  if (w.tube) m.modal(0.002, w.tube * tune, [[1, 1, 0.16], [2.05, 0.55, 0.1], [3.1, 0.3, 0.06]], 1.3, { bend: 0.15, attack: 0.002 });
  m.drive(1.9);
  const dry = Float64Array.from(m.buf), out: [Buf, Buf] = [Float64Array.from(dry), Float64Array.from(dry)];
  // First bounces off floor and walls, duller the later they arrive and different in each ear.
  for (const [i, d] of [0.0065, 0.0142, 0.0231, 0.0317, 0.0474].entries()) for (const c of [0, 1]) {
    const o = Math.round((d * (1 + (c ? 0.13 : 0) + m.r() * 0.05)) * SR), e = filter(Float64Array.from(dry), 'lp', 3600 / (1 + i * 0.5)), g = 0.3 * v.walls * 0.72 ** i; for (let n = o; n < e.length; n++) out[c][n] += e[n - o] * g;
  }
  for (const c of out) {
    const t = seconds(tailLen), k = Math.exp(-6.908 / (tailLen * SR)); let e = 1, l1 = 0, l2 = 0;
    for (let i = 0; i < t.length; i++) { const f = 1 - Math.exp((-2 * Math.PI * dark * (0.35 + 2.4 * Math.exp(-i / (0.09 * SR)))) / SR); l1 += f * (m.r() * 2 - 1 - l1); l2 += f * (l1 - l2); t[i] = l2 * e * Math.min(1, i / (0.014 * SR)); e *= k; }
    filter(t, 'hp', 90); const o = Math.round(0.012 * SR); for (let i = 0; i < t.length && i + o < c.length; i++) c[i + o] += t[i] * wet * 4 * Math.sqrt(s);
  }
  const mech = new Mix(dry.length / SR, seed + 7); for (const [at, f, g] of w.action) mech.noise(at, 'bp', f * 1.6, 1.6, 0.02, g * 1.3).modal(at, f * tune, [[1, 0.6, 0.03], [1.43, 0.5, 0.025], [2.2, 0.3, 0.015]], g);
  for (const c of out) for (let i = 0; i < c.length; i++) c[i] += mech.buf[i];
  return out;
}
