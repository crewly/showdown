// Sounds that tell the player something went right. Body hits, headshots, kills and wins now come from client/sounds,
// so their entries here only play while those load. The others are still in use.
// To swap a sound, replace its entry. Each one gets the start time and a small synth, plays in the
// centre of the mix, and skips the compressor that gunshots go through, so it is never pushed down.
export interface Synth {
  tone(at: number, type: OscillatorType, from: number, to: number, length: number, gain: number, attack?: number): void;
  noise(at: number, filter: BiquadFilterType, from: number, to: number, q: number, length: number, gain: number, attack?: number): void;
}
export type Reward = 'body' | 'head' | 'kill' | 'headKill' | 'double' | 'roundWin' | 'roundLose' | 'matchWin' | 'matchLose';
export const REWARDS: Record<Reward, (s: Synth, t: number) => void> = {
  body: (s, t) => { s.tone(t, 'triangle', 1500, 900, 0.05, 0.4); s.noise(t, 'bandpass', 2600, 1700, 2, 0.04, 0.4); },
  head: (s, t) => { s.noise(t, 'highpass', 5000, 3000, 1, 0.025, 0.6); s.tone(t, 'triangle', 2350, 2300, 0.16, 0.45); s.tone(t, 'sine', 3530, 3500, 0.22, 0.25); },
  kill: (s, t) => { s.tone(t, 'sine', 110, 45, 0.25, 0.7); [523, 784, 1047].forEach((f, i) => s.tone(t + i * 0.055, 'triangle', f, f, 0.24, 0.35)); },
  headKill: (s, t) => { REWARDS.head(s, t); [784, 1175, 1568].forEach((f, i) => s.tone(t + 0.05 + i * 0.055, 'triangle', f, f, 0.3, 0.35)); s.tone(t, 'sine', 110, 45, 0.25, 0.7); },
  double: (s, t) => { s.tone(t, 'square', 700, 120, 0.12, 0.15); },
  roundWin: (s, t) => { [523, 659, 784, 1047].forEach((f, i) => s.tone(t + 0.3 + i * 0.1, 'triangle', f, f, 0.5, 0.3)); },
  roundLose: (s, t) => { [392, 349, 294].forEach((f, i) => s.tone(t + 0.3 + i * 0.15, 'triangle', f, f * 0.97, 0.5, 0.3)); },
  matchWin: (s, t) => { [523, 659, 784, 1047, 1319].forEach((f, i) => { s.tone(t + i * 0.12, 'triangle', f, f, 0.8, 0.3); s.tone(t + i * 0.12, 'sine', f / 2, f / 2, 0.8, 0.2); }); },
  matchLose: (s, t) => { [330, 294, 247, 220].forEach((f, i) => s.tone(t + i * 0.18, 'triangle', f, f * 0.97, 0.7, 0.3)); },
};
