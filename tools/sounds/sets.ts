import { Mix } from './dsp.ts';

export const EVENTS = ['head', 'hit', 'kill', 'headkill', 'round', 'match', 'reload', 'place', 'ability'] as const;
export type EventId = (typeof EVENTS)[number];
/** Loudness of each event (dB, loudest 100 ms). A headshot sits 4 dB over a body hit, so it is never mistaken for one. */
export const LEVELS: Record<EventId, number> = { hit: -18, head: -14, kill: -14, headkill: -12.5, round: -15, match: -14, reload: -21, place: -20, ability: -19 };
const LENGTH: Record<EventId, number> = { hit: 0.3, head: 0.75, kill: 1, headkill: 1.4, round: 2, match: 3.6, reload: 0.5, place: 0.5, ability: 0.8 };

export interface SoundSet { id: string; room: [wet: number, t60: number, tone: number]; play: Record<EventId, (m: Mix, v: number) => void> }
type Parts = [number, number, number][];
/** v is the variation number. Repeated sounds move a little in pitch so a spray doesn't sound like a machine. */
const vary = (v: number, cents = 35) => 2 ** (([0, 1, -1][v] * cents) / 1200);
const D5 = 587.33, note = (semi: number, base = D5) => base * 2 ** (semi / 12);

// Helmet: a round meeting a steel shell. Hard contact, clear ring, a little weight behind it.
const steel = (t: number): Parts => [[1, 1, t], [1.506, 0.62, t * 0.8], [2.083, 0.7, t * 0.6], [2.74, 0.42, t * 0.45], [3.42, 0.3, t * 0.3], [4.21, 0.22, t * 0.2]];
const contact = (m: Mix, at: number, g: number) => m.noise(at, 'hp', 4200, 0.7, 0.012, 0.9 * g).noise(at, 'bp', 3000, 1.2, 0.022, 0.6 * g);
const helmet = (m: Mix, at: number, f: number, t: number, g: number) => {
  contact(m, at, g); m.modal(at, f, steel(t), 0.55 * g, { beat: 7, bend: 0.05 });
  m.modal(at, 910, [[1, 1, 0.05], [1.62, 0.6, 0.035]], 0.6 * g).sweep(at, 420, 170, 0.012, 0.07, 0.7 * g);
};
const HELMET: SoundSet = { id: 'helmet', room: [0.16, 0.35, 7000], play: {
  hit: (m, v) => { const p = vary(v); m.noise(0, 'bp', 2500 * p, 1.1, 0.03, 0.8).sweep(0, 520 * p, 190, 0.012, 0.08, 0.8).modal(0, 1180 * p, steel(0.06), 0.4); },
  head: (m, v) => helmet(m, 0, 2090 * vary(v, 28), 0.42, 1),
  kill: (m) => { helmet(m, 0, 1396, 0.4, 0.9); m.sweep(0, 210, 58, 0.03, 0.3, 1.1, 1).noise(0, 'lp', 1500, 0.7, 0.09, 0.5); helmet(m, 0.105, 1865, 0.45, 0.6); },
  headkill: (m) => { helmet(m, 0, 2090, 0.6, 1); m.sweep(0, 230, 56, 0.03, 0.35, 1.1, 1.2).noise(0, 'lp', 1800, 0.7, 0.1, 0.5); helmet(m, 0.085, 2789, 0.75, 0.6); m.modal(0.085, 1396, steel(0.8), 0.22, { beat: 4 }); },
  round: (m) => { [0, 7, 12].forEach((s, i) => { helmet(m, i * 0.15, note(s + 12), i === 2 ? 1.1 : 0.5, 0.75 + i * 0.12); m.sweep(i * 0.15, 200, 70, 0.02, 0.18, 0.7, 1); }); m.modal(0.3, note(19), steel(1), 0.25, { beat: 5 }); },
  match: (m) => { [0, 0, 7, 12, 16, 19].forEach((s, i) => { const at = [0, 0.13, 0.26, 0.52, 0.65, 0.78][i], last = i === 5; helmet(m, at, note(s + 12), last ? 1.9 : 0.5, last ? 1 : 0.7); m.sweep(at, 200, 62, 0.025, last ? 0.5 : 0.18, 0.8, 1); }); [0, 7, 16].forEach((s) => m.modal(0.78, note(s + 12), steel(1.8), 0.22, { beat: 3 })); },
  reload: (m) => { m.noise(0, 'bp', 2600, 3, 0.02, 0.7).modal(0, 1500, steel(0.05), 0.4); m.noise(0.07, 'bp', 3600, 2, 0.025, 0.9).modal(0.07, 2090, steel(0.16), 0.5, { beat: 6 }); },
  place: (m) => { m.sweep(0, 260, 82, 0.02, 0.16, 1.1, 1).modal(0, 640, steel(0.14), 0.45).noise(0, 'bp', 1900, 1, 0.03, 0.5); },
  ability: (m) => { m.noise(0, 'bp', 3400, 0.8, 0.16, 0.4, 0.05); m.modal(0.09, note(12), steel(0.35), 0.45, { beat: 5 }).modal(0.15, note(19), steel(0.5), 0.45, { beat: 5 }); contact(m, 0.09, 0.4); },
} };

// Crunch: no note at all. A shell splitting in two quick stages, dry and close.
const crunch = (m: Mix, at: number, g: number, p = 1) => {
  m.noise(at, 'bp', 3300 * p, 0.8, 0.014, 1.2 * g).noise(at, 'hp', 5500, 0.7, 0.008, 0.8 * g).sweep(at, 900 * p, 240, 0.004, 0.035, 0.9 * g, 1);
  m.crackle(at + 0.004, 0.034, 9, 1500 * p, 7500 * p, 0.8 * g, 1);
  m.noise(at + 0.034, 'bp', 2200 * p, 0.7, 0.03, 1.5 * g).noise(at + 0.034, 'hp', 4500, 0.7, 0.014, 0.9 * g).sweep(at + 0.034, 620 * p, 170, 0.008, 0.06, 1 * g, 1.5);
  m.crackle(at + 0.04, 0.09, 16, 1300 * p, 6500 * p, 0.55 * g);
};
const CRUNCH: SoundSet = { id: 'crunch', room: [0.05, 0.16, 5500], play: {
  hit: (m, v) => { const p = vary(v, 90); m.noise(0, 'bp', 1700 * p, 0.8, 0.028, 1.1).sweep(0, 480 * p, 150, 0.01, 0.06, 0.9, 1).crackle(0.003, 0.04, 6, 1200 * p, 4200 * p, 0.6, 1).drive(1.5); },
  head: (m, v) => { crunch(m, 0, 1, vary(v, 80)); m.drive(1.8); },
  kill: (m) => { crunch(m, 0, 0.9, 0.8); m.sweep(0.034, 190, 50, 0.03, 0.32, 1.2, 1.5).noise(0.034, 'lp', 1100, 0.7, 0.14, 0.8).crackle(0.09, 0.3, 26, 900, 4800, 0.4).drive(1.8); },
  headkill: (m) => { crunch(m, 0, 1); m.sweep(0.034, 210, 48, 0.03, 0.4, 1.3, 1.5); crunch(m, 0.12, 0.8, 0.86); m.noise(0.12, 'lp', 1300, 0.7, 0.18, 0.7).crackle(0.2, 0.4, 34, 1000, 6000, 0.42).drive(1.9); },
  round: (m) => { [0, 0.2].forEach((t) => m.sweep(t, 170, 55, 0.03, 0.28, 1.3, 1.5).noise(t, 'bp', 1300, 0.8, 0.05, 0.9)); crunch(m, 0.4, 1.1); m.sweep(0.43, 190, 46, 0.035, 0.6, 1.4, 1.5).crackle(0.5, 0.6, 40, 900, 5500, 0.4).drive(1.8); },
  match: (m) => { [0, 0.2, 0.7, 0.9].forEach((t) => m.sweep(t, 170, 55, 0.03, 0.28, 1.3, 1.5).noise(t, 'bp', 1300, 0.8, 0.05, 0.9)); crunch(m, 0.4, 1); m.sweep(0.43, 180, 50, 0.03, 0.4, 1.2, 1.5); [1.1, 1.2, 1.3].forEach((t, i) => crunch(m, t, 0.8 + i * 0.2, 0.9 + i * 0.1)); m.sweep(1.33, 200, 40, 0.05, 1.3, 1.6, 1.5).crackle(1.4, 1.2, 80, 800, 6000, 0.45).drive(1.8); },
  reload: (m) => { m.noise(0, 'bp', 2100, 1.2, 0.018, 0.9).crackle(0.002, 0.02, 4, 1800, 5000, 0.5, 1); m.noise(0.065, 'bp', 3000, 0.9, 0.022, 1.2).sweep(0.065, 600, 200, 0.008, 0.04, 0.8, 1).crackle(0.067, 0.03, 6, 2000, 6500, 0.6, 1).drive(1.5); },
  place: (m) => { m.sweep(0, 220, 68, 0.025, 0.16, 1.3, 1.5).noise(0, 'bp', 1200, 0.7, 0.05, 1).crackle(0.01, 0.1, 12, 900, 3800, 0.45).drive(1.6); },
  ability: (m) => { m.crackle(0, 0.16, 26, 1800, 7000, 0.5, 0.6); crunch(m, 0.15, 0.8, 1.15); m.drive(1.6); },
} };

// Crystal: struck glass, always in key, so every hit is part of one tune.
const glass = (t: number): Parts => [[1, 1, t], [2.004, 0.34, t * 0.7], [2.76, 0.4, t * 0.45], [5.4, 0.24, t * 0.2], [8.2, 0.12, t * 0.1]];
const bell = (m: Mix, at: number, semi: number, t: number, g: number) => m.modal(at, note(semi), glass(t), 0.6 * g, { beat: 2.5 }).noise(at, 'hp', 6500, 0.7, 0.01, 0.55 * g).modal(at, note(semi) * 0.5, [[1, 1, 0.07]], 0.5 * g).noise(at, 'bp', 2600, 1.5, 0.012, 0.6 * g);
const CRYSTAL: SoundSet = { id: 'crystal', room: [0.3, 0.8, 9000], play: {
  hit: (m, v) => { m.modal(0, note([12, 14, 9][v]), glass(0.09), 0.6).noise(0, 'bp', 3600, 1.2, 0.014, 0.8).sweep(0, 480, 240, 0.01, 0.05, 0.6); },
  head: (m, v) => { bell(m, 0, 19, 0.3, 0.85); bell(m, 0.042, 24, 0.6, 1); m.sweep(0, 520, 260, 0.01, 0.06, 0.5); if (v) m.modal(0.042, note(v === 1 ? 31 : 28), glass(0.3), 0.14); },
  kill: (m) => { [7, 12, 16].forEach((s, i) => bell(m, i * 0.05, s, 0.5 + i * 0.15, 0.8 + i * 0.1)); m.sweep(0, 200, 73.4, 0.03, 0.3, 0.9); },
  headkill: (m) => { [12, 19, 24, 28].forEach((s, i) => bell(m, i * 0.045, s, 0.5 + i * 0.18, 0.8 + i * 0.08)); m.sweep(0, 220, 73.4, 0.03, 0.38, 1).modal(0.135, note(31), glass(0.9), 0.2); },
  round: (m) => { [0, 7, 12, 16, 19].forEach((s, i) => bell(m, i * 0.095, s + 7, i === 4 ? 1.4 : 0.6, 0.8 + i * 0.05)); [-12, -5, 4].forEach((s) => m.modal(0.38, note(s), glass(1.4), 0.24)); },
  match: (m) => { [7, 12, 16, 19, 16, 19, 24].forEach((s, i) => bell(m, [0, 0.11, 0.22, 0.33, 0.6, 0.71, 0.82][i], s, i === 6 ? 2.4 : 0.6, i === 6 ? 1.1 : 0.85)); [-12, -5, 0, 4, 7].forEach((s) => m.modal(0.82, note(s), glass(2.4), 0.24, { beat: 1.5 })); [31, 28, 36, 31].forEach((s, i) => m.modal(1 + i * 0.12, note(s), glass(0.6), 0.12)); m.sweep(0.82, 220, 73.4, 0.03, 0.6, 1); },
  reload: (m) => { bell(m, 0, 12, 0.08, 0.6); bell(m, 0.065, 19, 0.22, 0.85); },
  place: (m) => { m.sweep(0, 260, 147, 0.02, 0.14, 0.9); bell(m, 0, 0, 0.22, 0.8); },
  ability: (m) => { [12, 14, 19, 21, 26].forEach((s, i) => m.modal(i * 0.032, note(s), glass(0.35), 0.35 + i * 0.05).noise(i * 0.032, 'hp', 7000, 0.7, 0.008, 0.25)); },
} };

// Rimshot: a live drum kit. Stick on rim and skin at once.
const rim = (m: Mix, at: number, g: number, p = 1, wires = 0.13) => {
  m.noise(at, 'hp', 3000, 0.7, 0.008, 1 * g).modal(at, 1720 * p, [[1, 1, 0.045], [1.48, 0.7, 0.032], [2.31, 0.5, 0.025]], 0.9 * g).modal(at, 535 * p, [[1, 1, 0.09], [1.59, 0.6, 0.07], [2.14, 0.4, 0.05]], 0.7 * g, { bend: 0.12 });
  m.sweep(at, 340 * p, 205 * p, 0.012, 0.13, 0.9 * g); if (wires) m.noise(at + 0.002, 'bp', 4600, 0.5, wires, 0.6 * g).noise(at + 0.002, 'bp', 2100, 0.7, wires * 0.7, 0.35 * g);
};
const kick = (m: Mix, at: number, g: number) => m.sweep(at, 330, 52, 0.018, 0.34, 1.3 * g, 0.8).noise(at, 'bp', 3200, 1, 0.012, 0.7 * g);
const tom = (m: Mix, at: number, f: number, g: number) => m.sweep(at, f * 1.7, f, 0.025, 0.3, 1 * g, 0.4).modal(at, f * 1.6, [[1, 0.4, 0.16], [1.36, 0.25, 0.1]], g).noise(at, 'bp', 2700, 0.8, 0.018, 0.7 * g);
const crash = (m: Mix, at: number, t: number, g: number) => { const parts: Parts = Array.from({ length: 26 }, () => [1 + m.r() * 9, 0.5 + m.r() * 0.5, t * (0.35 + m.r() * 0.65)]); m.modal(at, 1130, parts, 0.07 * g).noise(at, 'hp', 5200, 0.6, t, 0.38 * g).noise(at, 'bp', 3300, 0.6, t * 0.5, 0.2 * g); };
const RIMSHOT: SoundSet = { id: 'rimshot', room: [0.22, 0.45, 6500], play: {
  hit: (m, v) => { const p = vary(v, 60); m.modal(0, 820 * p, [[1, 1, 0.05], [1.5, 0.5, 0.035], [2.7, 0.35, 0.02]], 0.9).noise(0, 'bp', 3400, 1, 0.014, 0.9).sweep(0, 420 * p, 230 * p, 0.012, 0.07, 0.7); },
  head: (m, v) => { rim(m, 0, 1, vary(v, 45)); m.drive(1.4); },
  kill: (m) => { kick(m, 0, 1); rim(m, 0, 0.7, 0.88); rim(m, 0.11, 1, 0.94, 0.24); m.drive(1.3); },
  headkill: (m) => { rim(m, 0, 1); kick(m, 0, 0.9); rim(m, 0.075, 0.55, 1.05, 0.05); rim(m, 0.15, 1.1, 1, 0.26); kick(m, 0.15, 1); crash(m, 0.15, 0.95, 1); m.drive(1.3); },
  round: (m) => { rim(m, 0, 0.6); rim(m, 0.08, 0.75); tom(m, 0.16, 196, 0.9); tom(m, 0.24, 147, 0.95); tom(m, 0.32, 110, 1); kick(m, 0.44, 1.1); rim(m, 0.44, 1, 1, 0.24); crash(m, 0.44, 1.4, 1.1); m.drive(1.3); },
  match: (m) => { for (let i = 0; i < 8; i++) rim(m, i * 0.07, 0.35 + i * 0.07, 1, 0.09); [196, 196, 147, 147, 110, 110].forEach((f, i) => tom(m, 0.58 + i * 0.085, f, 0.9)); [1.13, 1.33, 1.6].forEach((t, i) => { kick(m, t, 1.1); rim(m, t, 1, 1, 0.25); crash(m, t, i === 2 ? 1.9 : 0.4, i === 2 ? 1.2 : 0.8); }); m.drive(1.3); },
  reload: (m) => { m.modal(0, 1720, [[1, 1, 0.03], [1.48, 0.6, 0.02]], 0.6).noise(0, 'hp', 4000, 0.7, 0.006, 0.5); m.modal(0.075, 2150, [[1, 1, 0.05], [1.48, 0.6, 0.03]], 0.9).noise(0.075, 'hp', 4000, 0.7, 0.008, 0.7); },
  place: (m) => { tom(m, 0, 131, 1); m.noise(0, 'bp', 1500, 1, 0.025, 0.5); },
  ability: (m) => { m.noise(0, 'hp', 5000, 0.7, 0.22, 0.45, 0.09); rim(m, 0.1, 0.8, 1.12, 0.1); m.modal(0.1, 3150, [[1, 1, 0.22], [1.34, 0.6, 0.16]], 0.2); },
} };

// Pulse: a fat synth pop that jumps upward. The playful, arcade option.
const pop = (m: Mix, at: number, f: number, t: number, g: number) => {
  m.noise(at, 'hp', 5000, 0.7, 0.009, 0.8 * g).sweep(at, f * 0.22, f, 0.009, 0.075, 1 * g, 1.2);
  m.fm(at + 0.016, f, 2, 2.6, 0.03, t, 0.75 * g, 9).fm(at + 0.016, f * 1.5, 1, 1.4, 0.02, t * 0.7, 0.35 * g, 7);
};
const PULSE: SoundSet = { id: 'pulse', room: [0.18, 0.4, 8000], play: {
  hit: (m, v) => { const p = vary(v, 60); m.sweep(0, 300 * p, 880 * p, 0.007, 0.075, 1, 1.5).noise(0, 'bp', 4200, 0.9, 0.011, 0.9).fm(0.006, 880 * p, 2, 1.6, 0.012, 0.07, 0.5); },
  head: (m, v) => { pop(m, 0, note(17) * vary(v, 25), 0.32, 1); m.sweep(0, 340, 120, 0.015, 0.08, 0.7, 1); },
  kill: (m) => { pop(m, 0, note(5), 0.2, 0.8); m.sweep(0, 260, 55, 0.03, 0.32, 1.2, 1.2).stab(0.06, [note(-7), note(0), note(5)], 6500, 500, 0.45, 0.8); pop(m, 0.075, note(12), 0.3, 0.7); },
  headkill: (m) => { pop(m, 0, note(17), 0.25, 1); m.sweep(0, 280, 55, 0.03, 0.4, 1.2, 1.2).stab(0.07, [note(-7), note(0), note(5), note(9)], 9000, 600, 0.75, 1); pop(m, 0.075, note(21), 0.3, 0.7); pop(m, 0.14, note(24), 0.6, 0.75); },
  round: (m) => { [[0, 5], [0.12, 9], [0.24, 12]].forEach(([t, s]) => pop(m, t, note(s), 0.2, 0.75)); m.stab(0.36, [note(-7), note(0), note(5), note(9)], 9500, 700, 1.3, 1.1).sweep(0.36, 260, 58, 0.03, 0.4, 1.1, 1); pop(m, 0.36, note(17), 0.7, 0.85); },
  match: (m) => { const c = [[-7, 0, 5, 9], [-5, 2, 7, 11], [-7, 0, 5, 12]]; [0, 0.3, 0.6].forEach((t, i) => { const e = i === 2; m.stab(t, c[i].map((s) => note(s)), 10000, e ? 900 : 700, e ? 2.4 : 0.4, 1.1).sweep(t, 260, 56, 0.03, e ? 0.6 : 0.26, 1.1, 1); pop(m, t, note(c[i][3] + 12), e ? 1.2 : 0.2, 0.7); }); [17, 21, 24, 29, 24, 29].forEach((s, i) => m.fm(0.75 + i * 0.09, note(s), 2, 1.8, 0.03, 0.4, 0.28, 6)); },
  reload: (m) => { m.sweep(0, 240, 520, 0.008, 0.045, 0.7, 1).noise(0, 'bp', 4000, 1, 0.008, 0.6); m.sweep(0.065, 320, 1050, 0.008, 0.06, 1, 1.2).fm(0.07, 1050, 2, 1.5, 0.02, 0.13, 0.5, 6).noise(0.065, 'bp', 5000, 1, 0.008, 0.6); },
  place: (m) => { m.sweep(0, 420, 98, 0.018, 0.18, 1.2, 1.5).fm(0, 392, 1, 2, 0.02, 0.1, 0.5).noise(0, 'bp', 3000, 1, 0.012, 0.6); },
  ability: (m) => { m.stab(0, [note(0), note(7)], 900, 7000, 0.3, 0.6).sweep(0, 200, 1200, 0.06, 0.2, 0.5, 0.5); pop(m, 0.1, note(12), 0.35, 0.8); },
} };

// Bolt: precision machinery closing. Two clicks so tight they read as one very exact action.
const body = (t: number): Parts => [[1, 1, t], [1.37, 0.7, t * 0.8], [1.93, 0.6, t * 0.6], [2.61, 0.5, t * 0.45], [3.77, 0.4, t * 0.3]];
const latch = (m: Mix, at: number, f: number, t: number, g: number) => m.noise(at, 'bp', f * 2.1, 1.4, 0.013, 1.2 * g).noise(at, 'hp', 6000, 0.7, 0.006, 0.6 * g).modal(at, f, body(t), 0.7 * g);
const BOLT: SoundSet = { id: 'bolt', room: [0.1, 0.25, 6000], play: {
  hit: (m, v) => { const p = vary(v, 50); latch(m, 0, 1350 * p, 0.035, 1); m.sweep(0, 380 * p, 180, 0.01, 0.05, 0.8, 1); },
  head: (m, v) => { const p = vary(v, 40); latch(m, 0, 2350 * p, 0.03, 0.85); latch(m, 0.038, 1480 * p, 0.09, 1.25); m.sweep(0.038, 520, 150, 0.01, 0.08, 1.1, 1.5).modal(0.038, 3900 * p, body(0.12), 0.18).drive(1.5); },
  kill: (m) => { latch(m, 0, 2000, 0.03, 0.8); latch(m, 0.05, 1050, 0.13, 1.2); m.sweep(0.05, 230, 52, 0.028, 0.36, 1.4, 1.5).modal(0.05, 420, body(0.28), 0.4).drive(1.5); },
  headkill: (m) => { latch(m, 0, 2350, 0.03, 0.9); latch(m, 0.038, 1480, 0.09, 1.2); m.sweep(0.038, 420, 120, 0.012, 0.1, 1, 1.5); latch(m, 0.14, 900, 0.18, 1.3); m.sweep(0.14, 240, 46, 0.035, 0.5, 1.5, 1.5).modal(0.14, 370, body(0.5), 0.45).noise(0.17, 'bp', 5200, 0.8, 0.35, 0.22, 0.04).drive(1.5); },
  round: (m) => { for (let i = 0; i < 9; i++) latch(m, 0.42 * (1 - (1 - i / 9) ** 1.6), 1500 + i * 130, 0.03, 0.45 + i * 0.05); latch(m, 0.46, 980, 0.2, 1.4); m.sweep(0.46, 230, 45, 0.04, 0.7, 1.5, 1.5).modal(0.46, 392, body(0.9), 0.4).drive(1.5); },
  match: (m) => { for (let i = 0; i < 16; i++) latch(m, 0.75 * (1 - (1 - i / 16) ** 1.7), 1300 + i * 100, 0.03, 0.4 + i * 0.03); [0.82, 1.06, 1.3].forEach((t, i) => { latch(m, t, 1250 - i * 150, 0.2, 1.2); m.sweep(t, 230, 45, 0.035, i === 2 ? 1.3 : 0.3, 1.4, 1.5).modal(t, 392 - i * 33, body(i === 2 ? 1.6 : 0.3), 0.45); }); m.noise(1.36, 'bp', 4600, 0.7, 1.1, 0.3, 0.08).drive(1.5); },
  reload: (m) => { latch(m, 0, 2350, 0.025, 0.7); latch(m, 0.06, 1600, 0.06, 1.1); m.sweep(0.06, 360, 170, 0.01, 0.05, 0.7, 1); },
  place: (m) => { latch(m, 0, 760, 0.1, 1); m.sweep(0, 250, 75, 0.02, 0.16, 1.3, 1.5); latch(m, 0.07, 1500, 0.03, 0.5); },
  ability: (m) => { m.noise(0, 'bp', 2400, 2, 0.16, 0.5, 0.06); [0.05, 0.08, 0.108].forEach((t, i) => latch(m, t, 1700 + i * 300, 0.025, 0.55)); latch(m, 0.15, 1300, 0.1, 1.1); m.sweep(0.15, 320, 110, 0.015, 0.1, 0.9, 1); },
} };

// Impact: what a hit would really sound like. Cloth, plate and a hard shell, short and close, with nothing musical in it.
const thwack = (m: Mix, at: number, g: number, p = 1) => m.noise(at, 'bp', 1150 * p, 0.7, 0.032, 1.5 * g).noise(at, 'hp', 3200, 0.7, 0.007, 0.35 * g).sweep(at, 330 * p, 125, 0.01, 0.07, 0.9 * g, 0.8).noise(at, 'lp', 420, 0.8, 0.06, 1.4 * g);
const shell = (m: Mix, at: number, g: number, p = 1) => m.noise(at, 'bp', 3300 * p, 0.8, 0.011, 1.3 * g).modal(at, 1240 * p, [[1, 1, 0.045], [1.63, 0.8, 0.038], [2.41, 0.55, 0.03], [3.3, 0.35, 0.02]], 0.75 * g, { bend: 0.06 }).sweep(at, 480 * p, 190, 0.008, 0.05, 0.8 * g, 0.8).noise(at + 0.004, 'bp', 1700 * p, 0.7, 0.035, 0.7 * g);
const thud = (m: Mix, at: number, g: number) => m.sweep(at, 150, 58, 0.025, 0.2, 1.1 * g, 1).noise(at, 'lp', 300, 0.8, 0.13, 2 * g, 0.003);
const IMPACT: SoundSet = { id: 'impact', room: [0.07, 0.2, 3800], play: {
  hit: (m, v) => { thwack(m, 0, 1, vary(v, 80)); },
  head: (m, v) => { shell(m, 0, 1, vary(v, 55)); },
  kill: (m) => { thwack(m, 0, 1, 0.92); thud(m, 0.012, 0.9); },
  headkill: (m) => { shell(m, 0, 1); thud(m, 0.014, 1); shell(m, 0.095, 0.28, 0.78); },
  round: (m) => { thud(m, 0, 0.8); thwack(m, 0, 0.5, 0.8); thud(m, 0.26, 1.1); shell(m, 0.26, 0.7, 0.8); m.modal(0.26, 220, [[1, 1, 1.1], [1.5, 0.6, 0.9], [2.01, 0.4, 0.7], [3.02, 0.22, 0.45]], 0.3, { beat: 1.2, attack: 0.012 }); },
  match: (m) => { [0, 0.26, 0.78].forEach((t, i) => { thud(m, t, 0.8 + i * 0.2); shell(m, t, 0.4 + i * 0.2, 0.8); }); [[196, 0.26], [220, 0.78], [330, 0.78], [440, 0.78]].forEach(([f, t], i) => m.modal(t, f, [[1, 1, i ? 2 : 0.7], [2.01, 0.4, i ? 1.3 : 0.4], [3.02, 0.2, 0.6]], 0.22, { beat: 1.1, attack: 0.012 })); },
  reload: (m) => { m.noise(0, 'bp', 1900, 1.4, 0.018, 0.8); m.noise(0.07, 'bp', 2700, 1.2, 0.02, 1).modal(0.07, 1150, [[1, 1, 0.03], [1.7, 0.6, 0.025]], 0.5).sweep(0.07, 260, 130, 0.01, 0.04, 0.6); },
  place: (m) => { thud(m, 0, 0.8); m.noise(0, 'bp', 1100, 0.9, 0.03, 0.8); },
  ability: (m) => { m.noise(0, 'bp', 1500, 0.8, 0.14, 0.7, 0.05); shell(m, 0.09, 0.6, 0.9); },
} };

// New sets go last: the position seeds the noise, so existing sounds stay exactly as they were.
export const SETS = [HELMET, CRUNCH, CRYSTAL, RIMSHOT, PULSE, BOLT, IMPACT];
export const lengthOf = (e: EventId) => LENGTH[e];
/** Sounds heard many times a minute get three takes; the rest need only one. */
export const takes = (e: EventId) => (e === 'hit' || e === 'head' ? 3 : 1);
