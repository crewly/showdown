import { MAPS, worldFor } from '../shared/maps.ts';
import { Nav, LAYERS } from '../shared/nav.ts';
for (const id in MAPS) {
  const t0 = performance.now(); const m = MAPS[id](), w = worldFor(m), n = new Nav(m, w);
  const t1 = performance.now(); let why; for (let i = 0; i < 100; i++) why = n.audit([]);
  console.log(id, 'build ms', (t1 - t0).toFixed(1), 'audit ms', ((performance.now() - t1) / 100).toFixed(2), 'audit:', why, 'spawn walk', n.baseDist * 16);
  const ch = (y: number) => (y < 5 ? '.' : y < 40 ? '-' : y < 80 ? '+' : 'H');
  for (let j = 0; j < n.nz; j += 2) { let s = ''; for (let i = 0; i < n.nx; i++) { const b = (j * n.nx + i) * LAYERS; let c = '#'; for (let k = 0; k < LAYERS; k++) if (n.ok[b + k]) c = (n as any).lost[b + k] ? '!' : ch(n.y[b + k]); if (n.crit.some((q) => Math.floor(q / LAYERS) === j * n.nx + i || Math.floor(q / LAYERS) === (j + 1) * n.nx + i)) c = 'C'; s += c; } console.log(s); }
}
