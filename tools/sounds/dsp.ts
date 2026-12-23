// Building blocks for the reward sounds. Everything is computed sample by sample, so there are no third-party recordings.
export const SR = 48000;
export type Buf = Float64Array;

export const seconds = (s: number): Buf => new Float64Array(Math.ceil(s * SR));
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export type Rand = ReturnType<typeof rng>;

/** Time for the level to fall by 60 dB, as a per-sample factor. */
const fall = (t60: number) => Math.exp(-6.908 / (t60 * SR));
/** Half a millisecond of ramp avoids a digital tick while keeping the attack instant to the ear. */
const ramp = (i: number, s: number) => (s <= 0 ? 1 : Math.min(1, i / (s * SR)));

export type FilterType = 'lp' | 'hp' | 'bp' | 'peak' | 'shelf';
/** Standard audio-EQ biquad, run in place. */
export function filter(x: Buf, type: FilterType, f: number, q = 0.707, db = 0): Buf {
  const w = (2 * Math.PI * Math.min(f, SR * 0.46)) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (db / 40);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'hp') { b1 = -(1 + c); b0 = b2 = (1 + c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
  else { const s = 2 * Math.sqrt(A) * al; b0 = A * (A + 1 + (A - 1) * c + s); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - s); a0 = A + 1 - (A - 1) * c + s; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - s; }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], y = (b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
  return x;
}

export class Mix {
  buf: Buf; r: Rand;
  constructor(len: number, seed: number) { this.buf = seconds(len); this.r = rng(seed); }
  add(x: Buf, at: number, g = 1) { const o = Math.round(at * SR), n = Math.min(x.length, this.buf.length - o); for (let i = 0; i < n; i++) this.buf[o + i] += x[i] * g; return this; }

  /** A struck solid: inharmonic partials that each ring for their own time. Close pairs beat, as real metal and glass do. */
  modal(at: number, base: number, parts: [ratio: number, gain: number, t60: number][], g: number, o: { beat?: number; attack?: number; bend?: number } = {}) {
    const len = Math.max(...parts.map((p) => p[2])) * 1.05, x = seconds(len), beat = o.beat ?? 0, voices = beat ? [-beat / 2, beat / 2] : [0];
    for (const [ratio, gain, t60] of parts) for (const d of voices) {
      const f = base * ratio * (1 + (this.r() - 0.5) * 0.004) + d; if (f > SR * 0.45) continue;
      const k = fall(t60), n = Math.min(x.length, Math.ceil(t60 * 1.05 * SR)); let e = gain / voices.length, ph = d > 0 ? 0.9 : 0;
      for (let i = 0; i < n; i++) { ph += (2 * Math.PI * f * (1 + (o.bend ?? 0) * Math.exp(-i / (0.006 * SR)))) / SR; x[i] += Math.sin(ph) * e * ramp(i, o.attack ?? 0.0004); e *= k; }
    }
    return this.add(x, at, g);
  }
  noise(at: number, type: FilterType, f: number, q: number, t60: number, g: number, attack = 0.0002) {
    const x = seconds(t60 * 1.05), k = fall(t60); for (let i = 0; i < x.length; i++) x[i] = this.r() * 2 - 1;
    filter(x, type, f, q); let e = 1; for (let i = 0; i < x.length; i++) { x[i] *= e * ramp(i, attack); e *= k; }
    return this.add(x, at, g * (type === 'bp' ? Math.sqrt(q) * 1.6 : 1));
  }
  /** A thump or blip: the pitch slides from f0 to f1, quickly at first. */
  sweep(at: number, f0: number, f1: number, slide: number, t60: number, g: number, drive = 0) {
    const x = seconds(t60 * 1.05), k = fall(t60); let e = 1, ph = 0;
    for (let i = 0; i < x.length; i++) { ph += (2 * Math.PI * (f1 + (f0 - f1) * Math.exp(-i / (slide * SR)))) / SR; let v = Math.sin(ph); if (drive) v = Math.tanh(v * (1 + drive)) / Math.tanh(1 + drive); x[i] = v * e * ramp(i, 0.0005); e *= k; }
    return this.add(x, at, g);
  }
  fm(at: number, f: number, ratio: number, index: number, indexT: number, t60: number, g: number, detune = 0) {
    for (const d of detune ? [-detune, 0, detune] : [0]) {
      const x = seconds(t60 * 1.05), k = fall(t60), fc = f * 2 ** (d / 1200); let e = 1, a = 0, b = 0;
      for (let i = 0; i < x.length; i++) { b += (2 * Math.PI * fc * ratio) / SR; a += (2 * Math.PI * fc) / SR; x[i] = Math.sin(a + index * Math.exp(-i / (indexT * SR)) * Math.sin(b)) * e * ramp(i, 0.0005); e *= k; }
      this.add(x, at, detune ? g * 0.45 : g);
    }
    return this;
  }
  /** Detuned saws through a closing filter: a synth stab. */
  stab(at: number, freqs: number[], open: number, close: number, t60: number, g: number) {
    const x = seconds(t60 * 1.05), k = fall(t60), v = freqs.flatMap((f) => [-9, 0, 8].map((c) => ({ f: f * 2 ** (c / 1200), p: this.r() }))); let e = 1, l1 = 0, l2 = 0, l3 = 0;
    for (let i = 0; i < x.length; i++) {
      let s = 0; for (const o of v) { const dt = o.f / SR; o.p += dt; if (o.p >= 1) o.p -= 1; s += 2 * o.p - 1; if (o.p < dt) { const u = o.p / dt; s -= u + u - u * u - 1; } else if (o.p > 1 - dt) { const u = (o.p - 1) / dt; s -= u * u + u + u + 1; } }
      const a = 1 - Math.exp((-2 * Math.PI * (close + (open - close) * Math.exp(-i / (0.07 * SR)))) / SR); l1 += a * (s / Math.sqrt(v.length) - l1); l2 += a * (l1 - l2); l3 += a * (l2 - l3);
      x[i] = l3 * e * ramp(i, 0.001); e *= k;
    }
    return this.add(x, at, g);
  }
  /** Something brittle giving way: many tiny resonant snaps, dense at first and then scattered. */
  crackle(at: number, len: number, count: number, lo: number, hi: number, g: number, curve = 2) {
    for (let i = 0; i < count; i++) { const p = this.r() ** curve; this.noise(at + p * len, 'bp', lo * (hi / lo) ** this.r(), 1.5 + this.r() * 5, 0.004 + this.r() * 0.014, g * (1 - 0.75 * p) * (0.4 + this.r() * 0.8), 0.0001); }
    return this;
  }
  drive(amount: number) { const n = Math.tanh(amount); for (let i = 0; i < this.buf.length; i++) this.buf[i] = Math.tanh(this.buf[i] * amount) / n; return this; }
  eq(type: FilterType, f: number, q = 0.707, db = 0) { filter(this.buf, type, f, q, db); return this; }
}

/** Short stereo room. The direct sound stays centred and dry, so the attack is untouched. */
export function room(dry: Buf, wet: number, t60: number, tone: number, seed: number): [Buf, Buf] {
  const make = (lens: number[]) => {
    const src = filter(filter(Float64Array.from(dry), 'hp', 350), 'lp', tone), out = new Float64Array(dry.length);
    for (const l of lens) { const d = Math.round(l * SR), k = Math.exp((-6.908 * l) / t60), b = new Float64Array(d); let p = 0, lp = 0; for (let i = 0; i < out.length; i++) { const y = b[p]; lp += 0.6 * (y - lp); b[p] = src[i] + lp * k; out[i] += y / lens.length; p = p + 1 === d ? 0 : p + 1; } }
    for (const l of [0.0051, 0.0017, 0.0006]) { const d = Math.round(l * SR), b = new Float64Array(d); let p = 0; for (let i = 0; i < out.length; i++) { const z = b[p], y = z - 0.6 * out[i]; b[p] = out[i] + 0.6 * y; out[i] = y; p = p + 1 === d ? 0 : p + 1; } }
    return out;
  };
  const r = rng(seed), base = [0.0113, 0.0137, 0.0171, 0.0193, 0.0229, 0.0267], pick = () => make(base.map((b) => b * (0.92 + r() * 0.16)));
  const a = pick(), b = pick(), L = Float64Array.from(dry), R = Float64Array.from(dry);
  for (let i = 0; i < dry.length; i++) { L[i] += a[i] * wet; R[i] += b[i] * wet; }
  return [L, R];
}

/** Loudest 100 ms, K-weighted as in ITU-R BS.1770 (the curve broadcast loudness meters use). */
export function loudness(ch: Buf[]): number {
  const n = Math.round(0.1 * SR), e = new Float64Array(ch[0].length + n);
  for (const c of ch) { const k = new Float64Array(e.length); k.set(c); filter(filter(k, 'shelf', 1682, 0.707, 4), 'hp', 38, 0.5); for (let i = 0; i < k.length; i++) e[i] += k[i] ** 2 / ch.length; }
  let s = 0, m = 0; for (let i = 0; i < e.length; i++) { s += e[i] - (i >= n ? e[i - n] : 0); if (s > m) m = s; }
  return 10 * Math.log10(m / n + 1e-12);
}
export const peakOf = (ch: Buf[]) => { let m = 0; for (const c of ch) for (const v of c) m = Math.max(m, Math.abs(v)); return m; };

/** Brings a sound to a loudness without clipping: anything over the ceiling is rounded off, not cut flat. */
export function level(ch: Buf[], target: number, ceiling = 0.89): Buf[] {
  const knee = ceiling * 0.6, soft = (v: number) => { const a = Math.abs(v); return a <= knee ? v : Math.sign(v) * (knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee))); };
  let g = 10 ** ((target - loudness(ch)) / 20), out = ch;
  for (let i = 0; i < 8; i++) { out = ch.map((c) => c.map((v) => soft(v * g))); g *= 10 ** ((target - loudness(out)) / 20); }
  return out;
}
/** What is left on a phone speaker, which gives almost nothing below about 500 Hz (dB, 0 is no loss). */
export const phoneLoss = (ch: Buf[]) => loudness(ch.map((c) => filter(filter(Float64Array.from(c), 'hp', 500), 'hp', 500))) - loudness(ch);
/** Brightens a sound just until it keeps enough of itself on a phone. Weight stays for headphones, but never carries the sound alone. */
export function presence(ch: Buf[], limit: number): Buf[] {
  let out = ch; for (let db = 1.5; phoneLoss(out) < limit && db <= 18; db += 1.5) out = ch.map((c) => filter(Float64Array.from(c), 'shelf', 900, 0.6, db)); return out;
}
/** Drops the silent tail and fades the last few milliseconds. */
export function trim(ch: Buf[]): Buf[] {
  const p = peakOf(ch) * 0.0012; let end = 0; for (const c of ch) for (let i = c.length - 1; i > end; i--) if (Math.abs(c[i]) > p) { end = i; break; }
  const n = Math.min(ch[0].length, end + 480), f = 960; return ch.map((c) => c.slice(0, n).map((v, i) => (i > n - f ? v * ((n - i) / f) : v)));
}
export function wav(ch: Buf[]): Buffer {
  const n = ch[0].length, c = ch.length, b = Buffer.alloc(44 + n * c * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * c * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(c, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * c * 2, 28); b.writeUInt16LE(c * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * c * 2, 40);
  for (let i = 0; i < n; i++) for (let j = 0; j < c; j++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[j][i])) * 32767), 44 + (i * c + j) * 2);
  return b;
}
