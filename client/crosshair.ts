// The crosshair: one set of options, one drawing routine for the game and the editor's preview.
export interface Cross { color: string; opacity: number; outline: number; len: number; thick: number; gap: number; dot: number; tee: boolean; move: boolean; fire: boolean }
export const CROSS_DEFAULT: Cross = { color: '#7dff5a', opacity: 1, outline: 1, len: 7, thick: 2, gap: 3, dot: 0, tee: false, move: true, fire: true };
export const CROSS_PRESETS: [string, Cross][] = [
  ['Showdown', CROSS_DEFAULT],
  ['Tight cross', { ...CROSS_DEFAULT, color: '#5be7ff', len: 4, gap: 1, move: false, fire: false }],
  ['Dot', { ...CROSS_DEFAULT, len: 0, gap: 0, dot: 4, move: false, fire: false }],
  ['Classic', { ...CROSS_DEFAULT, color: '#ffffff', len: 11, thick: 1, gap: 5 }],
  ['T with dot', { ...CROSS_DEFAULT, color: '#ff6be0', len: 8, gap: 4, dot: 2, tee: true, move: false }],
];
export const CROSS_COLORS: [string, string][] = [['#7dff5a', 'Green'], ['#ffffff', 'White'], ['#5be7ff', 'Cyan'], ['#ffe74a', 'Yellow'], ['#ff6be0', 'Pink'], ['#ff4545', 'Red']];

/** Draws centred on (cx, cy). open is the extra gap in pixels that shows the current spread. */
export function drawCross(g: CanvasRenderingContext2D, c: Cross, cx: number, cy: number, open: number, zoom = 1) {
  const t = Math.max(1, Math.round(c.thick * zoom)), l = Math.round(c.len * zoom), gap = Math.round((c.gap + open) * zoom), o = c.outline * zoom, h = Math.floor(t / 2), x = Math.round(cx), y = Math.round(cy), rs: number[][] = [];
  if (l > 0) { rs.push([x - gap - l - h, y - h, l, t], [x + gap + t - h, y - h, l, t], [x - h, y + gap + t - h, t, l]); if (!c.tee) rs.push([x - h, y - gap - l - h, t, l]); }
  if (c.dot > 0) { const d = Math.max(1, Math.round(c.dot * zoom)), k = Math.floor(d / 2); rs.push([x - k, y - k, d, d]); }
  g.globalAlpha = c.opacity; if (o > 0) { g.fillStyle = 'rgba(0,0,0,.85)'; for (const r of rs) g.fillRect(r[0] - o, r[1] - o, r[2] + 2 * o, r[3] + 2 * o); } g.fillStyle = c.color; for (const r of rs) g.fillRect(r[0], r[1], r[2], r[3]); g.globalAlpha = 1;
}
/** The red dot of a fitted sight: round, soft at the rim, and sized to the screen so it covers the same small part of a rival on a phone and a monitor. */
export function drawDot(g: CanvasRenderingContext2D, cx: number, cy: number, screenH: number, zoom = 1) {
  const r = Math.max(0.9, screenH * 0.0026) * zoom, halo = g.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 2);
  halo.addColorStop(0, 'rgba(255,50,30,.45)'); halo.addColorStop(1, 'rgba(255,50,30,0)'); g.fillStyle = halo; g.beginPath(); g.arc(cx, cy, r * 2, 0, 7); g.fill();
  g.fillStyle = '#ff3322'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
  g.fillStyle = '#ffe1d6'; g.beginPath(); g.arc(cx, cy, r * 0.45, 0, 7); g.fill(); // a bright center, so it shows on red things too
}
/** A short text people can swap. */
export const crossCode = (c: Cross) => ['SD1', c.color.slice(1), Math.round(c.opacity * 100), c.outline, c.len, c.thick, c.gap, c.dot, +c.tee, +c.move, +c.fire].join('-');
export function crossFrom(s: string): Cross | null {
  const p = s.trim().split('-'); if (p.length !== 11 || p[0] !== 'SD1' || !/^[0-9a-f]{6}$/i.test(p[1])) return null;
  const n = p.slice(2).map(Number); if (!n.every((v) => Number.isFinite(v) && v >= 0)) return null; const m = (v: number, b: number) => Math.min(b, v);
  return { color: `#${p[1]}`, opacity: Math.max(0.1, m(n[0], 100) / 100), outline: m(n[1], 3), len: m(n[2], 30), thick: Math.max(1, m(n[3], 8)), gap: m(n[4], 30), dot: m(n[5], 10), tee: !!n[6], move: !!n[7], fire: !!n[8] };
}
