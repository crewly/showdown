// The sound of opening a crate, in the same form as rewards.ts so that sounds can be swapped the same way.
// Every pitch is from one D major scale: the glow climbs it, and the reveal lands on it.
import type { Synth } from './rewards.ts';

type Cue = (s: Synth, t: number) => void;
const D = 293.66, NOTE = [1, 1.5, 2, 2.52, 3].map((k) => D * k); // the glow, one note per rarity
/** A struck bell: a few partials that fade at different speeds. */
const bell = (s: Synth, t: number, f: number, len: number, g: number) => { s.tone(t, 'sine', f, f, len, g); s.tone(t, 'sine', f * 2.01, f * 2, len * 0.6, g * 0.45); s.tone(t, 'sine', f * 3.02, f * 3, len * 0.35, g * 0.22); s.tone(t, 'triangle', f * 5.4, f * 5.35, 0.06, g * 0.25); };
const wood = (s: Synth, t: number, g: number) => {
  s.tone(t, 'sine', 165, 58, 0.14, 0.75 * g); s.tone(t, 'triangle', 410, 190, 0.05, 0.4 * g); s.noise(t, 'lowpass', 3800, 400, 0.8, 0.12, 0.75 * g);
  for (let i = 0; i < 6; i++) s.noise(t + 0.012 + i * 0.017 + Math.random() * 0.02, 'bandpass', 900 + Math.random() * 2600, 700, 5, 0.03, (0.55 - i * 0.06) * g);
};
/** Many layers at once, turned down together so that they never clip. */
const quieter = (s: Synth, k: number): Synth => ({ tone: (t, ty, a, b, l, g, at) => s.tone(t, ty, a, b, l, g * k, at), noise: (t, f, a, b, q, l, g, at) => s.noise(t, f, a, b, q, l, g * k, at) });
export const CRATE_SOUNDS = {
  land: ((s, t) => { s.tone(t, 'sine', 120, 34, 0.32, 0.95); s.noise(t, 'lowpass', 900, 120, 0.8, 0.22, 0.8); wood(s, t + 0.005, 0.45); s.tone(t + 0.21, 'sine', 100, 44, 0.12, 0.4); s.noise(t + 0.21, 'lowpass', 1100, 250, 0.8, 0.08, 0.35); }) as Cue,
  crack: ((s, t) => wood(s, t, 0.9)) as Cue,
  /** The light inside changes to a better colour. */
  climb: (level: number): Cue => (s, t) => { const f = NOTE[level]; bell(s, t + 0.05, f, 0.9, 0.3); s.tone(t + 0.05, 'triangle', f / 2, f / 2, 0.5, 0.2, 0.02); if (level > 1) bell(s, t + 0.13, f * 1.5, 0.7, 0.16); },
  /** The held breath before the lid goes. */
  hold: (level: number, len: number): Cue => (s, t) => { s.noise(t, 'bandpass', 300, 5200, 1.4, len, 0.32, len * 0.94); s.tone(t, 'sine', NOTE[0] / 4, NOTE[0] / 2, len, 0.4, len * 0.9); s.tone(t, 'triangle', NOTE[0], NOTE[Math.min(4, level)] * 2, len, 0.13, len * 0.9); },
  reveal: (level: number): Cue => (loud, t) => {
    const s = quieter(loud, 0.8);
    // Body: heavier for rarer pulls
    s.tone(t, 'sine', 140 + level * 14, 30, 0.35 + level * 0.12, 0.75 + level * 0.06); s.noise(t, 'lowpass', 6000, 160, 0.6, 0.3 + level * 0.14, 0.75); wood(s, t, 0.6);
    const run = [[1, 1.5], [1, 1.5, 2], [1, 1.5, 2, 2.52], [1, 1.5, 2, 2.52, 3], [1, 1.5, 2, 2.52, 3, 4, 5.04]][level], gap = 0.062;
    run.forEach((k, i) => bell(s, t + 0.06 + i * gap, D * k * (level > 2 ? 2 : 1), 0.7 + level * 0.35, 0.3));
    const top = t + 0.06 + run.length * gap; if (level > 0) [1, 1.26, 1.5].forEach((k) => s.tone(top, 'triangle', D * k, D * k, 0.6 + level * 0.35, 0.11, 0.03));
    if (level > 1) for (let i = 0; i < 6 + level * 6; i++) { const f = D * [4, 5.04, 6, 8, 10.08][Math.floor(Math.random() * 5)]; s.tone(top + 0.05 + i * 0.055 + Math.random() * 0.03, 'sine', f, f, 0.25, 0.07 * (1 - i / 40)); }
    if (level > 3) { s.tone(top, 'sine', D / 2, D / 2, 2.6, 0.32, 0.05); s.noise(top, 'highpass', 5000, 9000, 0.6, 1.8, 0.1, 0.25); [1, 1.26, 1.5, 2].forEach((k, i) => bell(s, top + 0.5 + i * 0.11, D * 2 * k, 1.8, 0.2)); }
  },
  /** A finished rarity came up again. */
  refund: ((s, t) => { [2, 2.52, 3].forEach((k, i) => s.tone(t + i * 0.06, 'triangle', D * k, D * k, 0.14, 0.2)); }) as Cue,
  equip: ((s, t) => { s.noise(t, 'bandpass', 1900, 1300, 4, 0.03, 0.5); s.tone(t, 'sine', 190, 95, 0.06, 0.5); s.noise(t + 0.08, 'bandpass', 2700, 1900, 4, 0.03, 0.55); bell(s, t + 0.09, D * 3, 0.35, 0.14); }) as Cue,
  /** The crate meter filling on the result screen; k runs from 0 to 1. */
  fill: (k: number): Cue => (s, t) => s.tone(t, 'triangle', D * (1 + k), D * (1 + k) * 1.02, 0.05, 0.16),
  earned: ((s, t) => { wood(s, t, 0.5); [1.5, 2, 3].forEach((k, i) => bell(s, t + 0.05 + i * 0.08, D * k, 0.8, 0.26)); }) as Cue,
};
