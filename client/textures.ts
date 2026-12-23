// All surfaces are painted in code, so the game ships without image files.
import * as T from 'three';
import { rng } from '../shared/math.ts';

type Paint = (g: CanvasRenderingContext2D, s: number, r: () => number) => void;
function make(size: number, seed: number, paint: Paint, repeat = true): T.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  paint(c.getContext('2d')!, size, rng(seed));
  const t = new T.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 8; t.colorSpace = T.SRGBColorSpace;
  return t;
}
/** Seamless value noise as a grey layer. */
function grain(g: CanvasRenderingContext2D, s: number, r: () => number, cells: number, dark: number, light: number, a: number) {
  const v = Array.from({ length: cells * cells }, r), d = g.getImageData(0, 0, s, s), p = d.data;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const fx = (x / s) * cells, fy = (y / s) * cells, i = Math.floor(fx), j = Math.floor(fy);
    let u = fx - i, w = fy - j; u = u * u * (3 - 2 * u); w = w * w * (3 - 2 * w);
    const q = (a: number, b: number) => v[(b % cells) * cells + (a % cells)];
    const n = (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - w) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * w;
    const k = 1 + (dark + (light - dark) * n) * a, o = (y * s + x) * 4;
    p[o] *= k; p[o + 1] *= k; p[o + 2] *= k;
  }
  g.putImageData(d, 0, 0);
}
const fill = (g: CanvasRenderingContext2D, s: number, c: string) => { g.fillStyle = c; g.fillRect(0, 0, s, s); };

// Textures are near white and tinted by the material colour.
export const TEX = {
  plaster: () => make(512, 1, (g, s, r) => {
    fill(g, s, '#f4f1ec'); grain(g, s, r, 5, -1, 1, 0.05); grain(g, s, r, 40, -1, 1, 0.035); grain(g, s, r, 200, -1, 1, 0.05);
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(90,70,55,${0.02 + r() * 0.05})`; const x = r() * s, y = r() * s, w = 10 + r() * 60; g.beginPath(); g.ellipse(x, y, w, w * (0.2 + r() * 0.4), r() * 3, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(80,60,50,.22)'; g.lineWidth = 1.2;
    for (let i = 0; i < 5; i++) { let x = r() * s, y = r() * s; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 9; k++) { x += (r() - 0.5) * 34; y += r() * 20; g.lineTo(x, y); } g.stroke(); }
  }),
  brick: () => make(512, 7, (g, s, r) => {
    fill(g, s, '#cdbfb2');
    const h = s / 16, w = s / 8;
    for (let j = 0; j < 16; j++) for (let i = -1; i < 8; i++) {
      const x = i * w + (j & 1 ? w / 2 : 0), k = 205 + r() * 50; g.fillStyle = `rgb(${k},${k * 0.97},${k * 0.95})`;
      for (const o of [0, s]) { g.fillRect(x + 1.6 + (i < 0 ? 0 : 0) + (o && x < 0 ? s : 0), j * h + 1.6, w - 3.2, h - 3.2); if (x >= 0) break; }
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x + 1.6, j * h + 1.6, w - 3.2, 2);
    }
    grain(g, s, r, 6, -1, 1, 0.09); grain(g, s, r, 180, -1, 1, 0.07);
  }),
  concrete: () => make(512, 2, (g, s, r) => {
    fill(g, s, '#e6e3dd'); grain(g, s, r, 4, -1, 1, 0.07); grain(g, s, r, 24, -1, 1, 0.05); grain(g, s, r, 220, -1, 1, 0.08);
    g.strokeStyle = 'rgba(60,60,60,.35)'; g.lineWidth = 2; g.strokeRect(0, 0, s, s); g.strokeStyle = 'rgba(255,255,255,.3)'; g.strokeRect(3, 3, s - 6, s - 6);
    for (const x of [0.12, 0.88]) for (const y of [0.12, 0.5, 0.88]) { g.fillStyle = 'rgba(50,50,50,.4)'; g.beginPath(); g.arc(x * s, y * s, 6, 0, 7); g.fill(); }
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(40,40,40,${r() * 0.25})`; g.beginPath(); g.arc(r() * s, r() * s, 0.6 + r() * 2, 0, 7); g.fill(); }
  }),
  floor: () => make(1024, 3, (g, s, r) => {
    fill(g, s, '#efebe4');
    const n = 4, w = s / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = 228 + r() * 24; g.fillStyle = `rgb(${k},${k * 0.985},${k * 0.96})`; g.fillRect(i * w + 2, j * w + 2, w - 4, w - 4); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(i * w + 2, j * w + 2, w - 4, 2); g.fillStyle = 'rgba(60,45,35,.35)'; g.fillRect(i * w, j * w, w, 2); g.fillRect(i * w, j * w, 2, w); }
    grain(g, s, r, 7, -1, 1, 0.07); grain(g, s, r, 50, -1, 1, 0.04); grain(g, s, r, 400, -1, 1, 0.06);
    for (let i = 0; i < 30; i++) { g.strokeStyle = `rgba(50,40,35,${0.03 + r() * 0.07})`; g.lineWidth = 1 + r() * 5; const x = r() * s, y = r() * s, a = r() * 6; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * 60, y + Math.sin(a) * 60, x + Math.cos(a) * 160, y + Math.sin(a + 0.4) * 160); g.stroke(); }
  }),
  metal: () => make(512, 4, (g, s, r) => {
    fill(g, s, '#dfe2e3');
    for (let i = 0; i < 16; i++) { const x = (i * s) / 16, q = g.createLinearGradient(x, 0, x + s / 16, 0); q.addColorStop(0, 'rgba(0,0,0,.34)'); q.addColorStop(0.3, 'rgba(255,255,255,.35)'); q.addColorStop(0.7, 'rgba(255,255,255,.1)'); q.addColorStop(1, 'rgba(0,0,0,.3)'); g.fillStyle = q; g.fillRect(x, 0, s / 16, s); }
    grain(g, s, r, 8, -1, 1, 0.07); grain(g, s, r, 200, -1, 1, 0.05);
    for (let i = 0; i < 22; i++) { g.fillStyle = `rgba(120,64,34,${0.05 + r() * 0.14})`; g.fillRect(r() * s, r() * s, 2 + r() * 5, 14 + r() * 90); }
  }),
  wood: () => make(512, 5, (g, s, r) => {
    fill(g, s, '#d8c3a0');
    for (let i = 0; i < 6; i++) { const y = (i * s) / 6, k = 0.88 + r() * 0.2; g.fillStyle = `rgb(${216 * k},${190 * k},${150 * k})`; g.fillRect(0, y + 2, s, s / 6 - 4); g.fillStyle = 'rgba(50,28,10,.55)'; g.fillRect(0, y - 2, s, 4); for (let j = 0; j < 14; j++) { g.strokeStyle = `rgba(100,62,30,${0.05 + r() * 0.17})`; g.lineWidth = 0.8 + r(); const a = y + 6 + r() * (s / 6 - 12); g.beginPath(); g.moveTo(0, a); g.bezierCurveTo(s / 3, a + (r() - 0.5) * 14, (s * 2) / 3, a + (r() - 0.5) * 14, s, a); g.stroke(); } }
    g.fillStyle = '#c0a071'; const b = s * 0.12; g.fillRect(0, 0, b, s); g.fillRect(s - b, 0, b, s); g.fillRect(0, 0, s, b); g.fillRect(0, s - b, s, b);
    g.strokeStyle = 'rgba(50,28,10,.6)'; g.lineWidth = 4; g.strokeRect(b, b, s - 2 * b, s - 2 * b); g.strokeRect(2, 2, s - 4, s - 4);
    g.fillStyle = 'rgba(40,40,40,.8)'; for (const x of [b / 2, s - b / 2]) for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(x, b / 2 + (k * (s - b)) / 4, 5, 0, 7); g.fill(); }
    grain(g, s, r, 120, -1, 1, 0.07);
  }),
  mesh: () => make(128, 6, (g, s) => { g.clearRect(0, 0, s, s); g.strokeStyle = '#d5d9d9'; g.lineWidth = 7; g.beginPath(); for (const o of [-s, 0, s]) { g.moveTo(o, 0); g.lineTo(o + s, s); g.moveTo(o + s, 0); g.lineTo(o, s); } g.stroke(); }),
  puff: () => make(128, 8, (g, s) => { const q = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.45, 'rgba(255,255,255,.45)'); q.addColorStop(1, 'rgba(255,255,255,0)'); fill(g, s, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(0, 0, s, s); }, false),
  hole: () => make(64, 9, (g, s, r) => { const q = g.createRadialGradient(32, 32, 0, 32, 32, 30); q.addColorStop(0, 'rgba(12,10,10,.95)'); q.addColorStop(0.28, 'rgba(25,20,18,.85)'); q.addColorStop(0.4, 'rgba(150,140,130,.4)'); q.addColorStop(1, 'rgba(80,70,60,0)'); g.fillStyle = q; g.fillRect(0, 0, s, s); g.strokeStyle = 'rgba(30,25,22,.5)'; for (let i = 0; i < 6; i++) { const a = r() * 6.3; g.beginPath(); g.moveTo(32, 32); g.lineTo(32 + Math.cos(a) * 20, 32 + Math.sin(a) * 20); g.stroke(); } }, false),
  flash: () => make(128, 10, (g, s, r) => { g.translate(s / 2, s / 2); const q = g.createRadialGradient(0, 0, 0, 0, 0, s / 2); q.addColorStop(0, 'rgba(255,255,245,1)'); q.addColorStop(0.25, 'rgba(255,220,130,.9)'); q.addColorStop(1, 'rgba(255,120,30,0)'); g.fillStyle = q; for (let i = 0; i < 9; i++) { g.rotate((Math.PI * 2) / 9); const l = (0.3 + r() * 0.2) * s; g.beginPath(); g.moveTo(-9, 0); g.lineTo(0, -l); g.lineTo(9, 0); g.fill(); } g.beginPath(); g.arc(0, 0, s * 0.17, 0, 7); g.fill(); }, false),
  soft: () => make(128, 11, (g, s) => { const d = g.createImageData(s, s); for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const e = (v: number) => { const a = Math.min(v, s - 1 - v) / (s * 0.25); return a >= 1 ? 1 : a * a * (3 - 2 * a); }; d.data[(y * s + x) * 4 + 3] = 255 * e(x) * e(y); } g.putImageData(d, 0, 0); }, false),
};
const cache = new Map<string, T.CanvasTexture>();
export const tex = (k: keyof typeof TEX) => { let t = cache.get(k); if (!t) cache.set(k, (t = TEX[k]())); return t; };
