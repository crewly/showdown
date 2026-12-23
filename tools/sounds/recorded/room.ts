// The echo of a concrete cell block: a handful of hard early reflections, then a short tail that loses its top end first.
export function room(c: BaseAudioContext, seconds = 1.1): AudioBuffer {
  const sr = c.sampleRate, b = c.createBuffer(2, Math.ceil(sr * seconds), sr); let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const walls = [[9, 0.5, 0.8], [14, 0.8, 0.45], [21, 0.4, 0.6], [27, 0.5, 0.3], [38, 0.25, 0.4], [46, 0.3, 0.2]]; // milliseconds, left, right
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let slow = 0;
    for (let i = 0; i < d.length; i++) { const t = i / sr, open = 0.06 + 0.5 * Math.exp(-t * 7); slow += open * (rnd() - slow); d[i] = slow * Math.exp(-t * 6.9 / 0.85) * Math.min(1, Math.max(0, (t - 0.012) / 0.03)) * 0.55; }
    // A wall is rough, so each reflection is a short smear and not a single click.
    for (const [ms, ...side] of walls) for (let i = 0; i < sr * 0.0025; i++) { const at = Math.round(ms * (ch ? 1.07 : 1) * sr / 1000) + i; d[at] += side[ch] * rnd() * Math.exp(-i / (sr * 0.0007)) * 0.6; }
  }
  return b;
}
