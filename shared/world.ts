// Collision world. Everything solid is a convex brush described by planes, swept against the
// player's box the way Quake and Source do it. Brushes are boxes (any yaw) and ramps.
import type { V3 } from './math.ts';
import { HULL } from './config.ts';

export type Mat = 'floor' | 'concrete' | 'plaster' | 'metal' | 'wood' | 'glass' | 'mesh' | 'trim' | 'clip';

export interface Brush {
  planes: Float64Array; // nx, ny, nz, d per plane
  n: number;
  minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number;
  cx: number; cy: number; cz: number; hx: number; hy: number; hz: number; // box centre and half sizes
  rot: number; // yaw in radians
  mat: Mat;
  ramp: number; // 0: box. 1..4: ramp rising towards +x, -x, +z, -z
  obj: number; // id of the placed object it belongs to, or 0
  sight: boolean; // blocks vision
  bullets: boolean; // blocks bullets
  color?: number;
  off?: boolean; // temporarily not solid
}

export function boxBrush(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, rot = 0, mat: Mat = 'concrete', obj = 0): Brush {
  const c = Math.cos(rot), s = Math.sin(rot);
  const ex = Math.abs(c) * hx + Math.abs(s) * hz, ez = Math.abs(s) * hx + Math.abs(c) * hz;
  const p: number[] = [1, 0, 0, cx + ex, -1, 0, 0, -(cx - ex), 0, 1, 0, cy + hy, 0, -1, 0, -(cy - hy), 0, 0, 1, cz + ez, 0, 0, -1, -(cz - ez)];
  if (Math.abs(Math.sin(rot * 2)) > 1e-6) {
    // three.js yaw: local x axis is (c, 0, -s), local z axis is (s, 0, c)
    const cu = cx * c - cz * s, cv = cx * s + cz * c;
    p.push(c, 0, -s, cu + hx, -c, 0, s, -(cu - hx), s, 0, c, cv + hz, -s, 0, -c, -(cv - hz));
  }
  return {
    planes: Float64Array.from(p), n: p.length / 4, cx, cy, cz, hx, hy, hz, rot, mat, ramp: 0, obj,
    minX: cx - ex, maxX: cx + ex, minY: cy - hy, maxY: cy + hy, minZ: cz - ez, maxZ: cz + ez,
    sight: mat !== 'glass' && mat !== 'mesh' && mat !== 'clip', bullets: mat !== 'mesh' && mat !== 'clip',
  };
}

export function rampBrush(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, dir: number, mat: Mat = 'concrete'): Brush {
  const b = boxBrush((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, 0, mat);
  b.ramp = dir;
  const run = dir < 3 ? x1 - x0 : z1 - z0, rise = y1 - y0, len = Math.hypot(run, rise);
  const h = -rise / len, ny = run / len;
  const nx = dir === 1 ? h : dir === 2 ? -h : 0, nz = dir === 3 ? h : dir === 4 ? -h : 0;
  const px = dir === 1 ? x0 : x1, pz = dir === 3 ? z0 : z1;
  b.planes = Float64Array.from([...b.planes, nx, ny, nz, nx * px + ny * y0 + nz * pz]);
  b.n++;
  return b;
}

export interface Trace {
  t: number; x: number; y: number; z: number; nx: number; ny: number; nz: number;
  solid: boolean; brush: Brush | null;
}
export const newTrace = (): Trace => ({ t: 1, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, solid: false, brush: null });

const EPS = 0.03125;

export type Filter = (b: Brush) => boolean;
const solidOnly: Filter = (b) => !b.off;

export class World {
  statics: Brush[] = [];
  dynamics: Brush[] = [];
  gate: Brush[] = []; // divides the arena during the build phase
  gateOn = false;

  /** Sweeps a box with its origin at the feet. half = h = 0 sweeps a point. */
  trace(sx: number, sy: number, sz: number, ex: number, ey: number, ez: number, half: number, h: number, out: Trace, filter: Filter = solidOnly): Trace {
    out.t = 1; out.solid = false; out.brush = null; out.nx = out.ny = out.nz = 0;
    const lx = Math.min(sx, ex) - half - 1, hx = Math.max(sx, ex) + half + 1;
    const ly = Math.min(sy, ey) - 1, hy = Math.max(sy, ey) + h + 1;
    const lz = Math.min(sz, ez) - half - 1, hz = Math.max(sz, ez) + half + 1;
    for (let g = this.gateOn ? 0 : 1; g < 3; g++) {
      const list = g === 0 ? this.gate : g === 1 ? this.statics : this.dynamics;
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (b.minX > hx || b.maxX < lx || b.minZ > hz || b.maxZ < lz || b.minY > hy || b.maxY < ly || !filter(b)) continue;
        this.clip(b, sx, sy, sz, ex, ey, ez, half, h, out);
      }
    }
    out.x = sx + (ex - sx) * out.t; out.y = sy + (ey - sy) * out.t; out.z = sz + (ez - sz) * out.t;
    return out;
  }

  private clip(b: Brush, sx: number, sy: number, sz: number, ex: number, ey: number, ez: number, half: number, h: number, out: Trace) {
    const p = b.planes;
    let enter = -1, leave = 1, hit = -1, startOut = false, endOut = false;
    for (let i = 0, k = 0; i < b.n; i++, k += 4) {
      const nx = p[k], ny = p[k + 1], nz = p[k + 2];
      const d = p[k + 3] + half * (Math.abs(nx) + Math.abs(nz)) + (ny < 0 ? -ny * h : 0);
      const d1 = sx * nx + sy * ny + sz * nz - d, d2 = ex * nx + ey * ny + ez * nz - d;
      if (d1 > 0) startOut = true;
      if (d2 > 0) endOut = true;
      if (d1 > 0 && (d2 >= EPS || d2 >= d1)) return;
      if (d1 <= 0 && d2 <= 0) continue;
      if (d1 > d2) {
        const f = Math.max(0, (d1 - EPS) / (d1 - d2));
        if (f > enter) { enter = f; hit = k; }
      } else {
        const f = Math.min(1, (d1 + EPS) / (d1 - d2));
        if (f < leave) leave = f;
      }
    }
    if (!startOut) {
      out.solid = true;
      if (!endOut || out.t > 0) { out.t = 0; out.brush = b; }
      return;
    }
    if (enter < leave && enter > -1 && enter < out.t) {
      out.t = enter; out.brush = b; out.nx = p[hit]; out.ny = p[hit + 1]; out.nz = p[hit + 2];
    }
  }

  /** True when a player-sized box at this position touches nothing. */
  free(x: number, y: number, z: number, half = HULL.half, h = HULL.stand, filter: Filter = solidOnly): boolean {
    return !this.trace(x, y, z, x, y, z, half, h, scratch, filter).solid;
  }
  sees(a: V3, b: V3): boolean {
    return this.trace(a.x, a.y, a.z, b.x, b.y, b.z, 0, 0, scratch, sightFilter).t >= 1;
  }
}
const scratch = newTrace();
export const sightFilter: Filter = (b) => b.sight && !b.off;
export const bulletFilter: Filter = (b) => b.bullets && !b.off;

/** Do two upright boxes overlap on the ground plane? Each is centre, half sizes, yaw. */
export function rectsOverlap(ax: number, az: number, ahx: number, ahz: number, ar: number, bx: number, bz: number, bhx: number, bhz: number, br: number): boolean {
  const dx = bx - ax, dz = bz - az;
  const ac = Math.cos(ar), as = Math.sin(ar), bc = Math.cos(br), bs = Math.sin(br);
  const axes = [ac, -as, as, ac, bc, -bs, bs, bc];
  for (let i = 0; i < 8; i += 2) {
    const x = axes[i], z = axes[i + 1];
    const ra = ahx * Math.abs(ac * x - as * z) + ahz * Math.abs(as * x + ac * z);
    const rb = bhx * Math.abs(bc * x - bs * z) + bhz * Math.abs(bs * x + bc * z);
    if (Math.abs(dx * x + dz * z) >= ra + rb) return false;
  }
  return true;
}
