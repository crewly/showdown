// A grid of every place a player can stand. Bots walk on it, and placement checks use it to prove
// that nobody can be sealed in.
import { HULL } from './config.ts';
import type { MapDef } from './maps.ts';
import type { Brush, World } from './world.ts';

export const CELL = 16, LAYERS = 3;
const TIGHT = 1, WIDE = 2; // a standing player fits / fits with room to spare
const WIDE_HALF = 21;
const SHIFT = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export class Nav {
  nx: number; nz: number; ox: number; oz: number; count: number;
  y: Float32Array; ok: Uint8Array;
  version = 0;
  start: number[] = []; crit: number[] = []; private critY: number[] = [];
  baseDist = 0; // shortest walk between the spawns on the empty map
  private walk: Float32Array; // floor heights that can be walked to on the empty map; -1 for none
  private lost: Uint8Array; // cells that are not connected even on the empty map
  private seen: Int32Array; private dist: Int32Array; private queue: Int32Array; private stamp = 0;

  constructor(public map: MapDef, public world: World) {
    this.nx = Math.floor((map.hx * 2) / CELL); this.nz = Math.floor((map.hz * 2) / CELL);
    this.ox = -map.hx + CELL / 2; this.oz = -map.hz + CELL / 2;
    this.count = this.nx * this.nz * LAYERS;
    this.y = new Float32Array(this.count); this.ok = new Uint8Array(this.count);
    this.px = new Float64Array(this.count); this.pz = new Float64Array(this.count); for (let n = 0; n < this.count; n++) { const c = Math.floor(n / LAYERS); this.px[n] = this.ox + (c % this.nx) * CELL; this.pz[n] = this.oz + Math.floor(c / this.nx) * CELL; }
    this.lost = new Uint8Array(this.count); this.walk = new Float32Array(this.count).fill(-1);
    this.seen = new Int32Array(this.count); this.dist = new Int32Array(this.count); this.queue = new Int32Array(this.count);
    for (let i = 0; i < this.nx * this.nz; i++) this.compute(i, []);
    this.start = map.spawns.map((s) => this.nearest(s.x, 0, s.z));
    this.crit = map.critical.map((c) => this.nearest(c.x, c.y, c.z)); this.critY = this.crit.map((c) => (c < 0 ? 0 : this.y[c]));
    this.flood(this.start[0], TIGHT, true);
    for (let i = 0; i < this.count; i++) if (this.ok[i] && this.seen[i] !== this.stamp) this.lost[i] = 1;
    this.flood(this.start[0], WIDE, false);
    for (let i = 0; i < this.count; i++) if (this.seen[i] === this.stamp) this.walk[i] = this.y[i];
    this.baseDist = this.seen[this.start[1]] === this.stamp ? this.dist[this.start[1]] : 0;
  }

  private px!: Float64Array; private pz!: Float64Array; // worked out once, since searching for a path asks for them all the time
  cx(n: number) { return this.px[n]; }
  cz(n: number) { return this.pz[n]; }

  /** Works out the floors of one column of the grid. */
  private compute(cell: number, extra: Brush[]) {
    const x = this.ox + (cell % this.nx) * CELL, z = this.oz + Math.floor(cell / this.nx) * CELL;
    const base = cell * LAYERS, H = HULL.half;
    for (let k = 0; k < LAYERS; k++) this.ok[base + k] = 0;
    const near: Brush[] = [];
    for (const list of [this.world.statics, this.world.dynamics, extra]) for (const b of list) {
      if (b.mat === 'clip' && !b.obj) continue;
      if (b.off && !b.obj) continue; // phased objects come back, so they still count
      if (b.maxX > x - WIDE_HALF && b.minX < x + WIDE_HALF && b.maxZ > z - WIDE_HALF && b.minZ < z + WIDE_HALF) near.push(b);
    }
    const ys: number[] = [];
    for (const b of near) {
      let y = b.maxY;
      if (b.ramp) {
        const [a0, a1, p] = b.ramp < 3 ? [b.minX, b.maxX, x] : [b.minZ, b.maxZ, z];
        const up = b.ramp === 1 || b.ramp === 3;
        const e = up ? Math.min(a1, p + H) - a0 : a1 - Math.max(a0, p - H);
        y = b.minY + (b.maxY - b.minY) * Math.min(1, Math.max(0, e / (a1 - a0)));
      }
      if (y > 180 || !inside(b, x, y - 0.3, z, H, 0)) continue;
      if (!ys.some((v) => Math.abs(v - y) < 1)) ys.push(y);
    }
    ys.sort((a, b) => a - b);
    let k = 0;
    for (const y of ys) {
      if (k >= LAYERS) break;
      if (near.some((b) => inside(b, x, y + 0.1, z, H, HULL.stand))) continue;
      // A gap exactly as wide as a player does not count: a slightly wider body must fit after shifting a little
      const tall = near.filter((b) => !b.ramp && b.maxY > y + HULL.step), fits = (dx: number, dz: number) => !tall.some((b) => inside(b, x + dx, y + 0.1, z + dz, H + 1, HULL.stand));
      if (tall.length && !fits(0, 0) && !SHIFT.some(([dx, dz]) => fits(dx, dz))) continue;
      const wide = !near.some((b) => inside(b, x, y + HULL.step, z, WIDE_HALF, HULL.stand - HULL.step));
      this.y[base + k] = y; this.ok[base + k] = wide ? TIGHT | WIDE : TIGHT; k++;
    }
  }

  private cellsAround(bs: Brush[]): number[] {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const b of bs) { x0 = Math.min(x0, b.minX); x1 = Math.max(x1, b.maxX); z0 = Math.min(z0, b.minZ); z1 = Math.max(z1, b.maxZ); }
    const p = WIDE_HALF + 1, out: number[] = [];
    const i0 = Math.max(0, Math.ceil((x0 - p - this.ox) / CELL)), i1 = Math.min(this.nx - 1, Math.floor((x1 + p - this.ox) / CELL));
    const j0 = Math.max(0, Math.ceil((z0 - p - this.oz) / CELL)), j1 = Math.min(this.nz - 1, Math.floor((z1 + p - this.oz) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) out.push(j * this.nx + i);
    return out;
  }
  /** Is this height a floor people walk on around here, and not the top of a wall or a roof? */
  isFloor(x: number, y: number, z: number, reach = 3): boolean {
    const i0 = Math.round((x - this.ox) / CELL), j0 = Math.round((z - this.oz) / CELL);
    for (let j = Math.max(0, j0 - reach); j <= Math.min(this.nz - 1, j0 + reach); j++) for (let i = Math.max(0, i0 - reach); i <= Math.min(this.nx - 1, i0 + reach); i++) for (let k = 0; k < LAYERS; k++) { const w = this.walk[(j * this.nx + i) * LAYERS + k]; if (w >= 0 && Math.abs(w - y) < 1.5) return true; }
    return false;
  }
  /** The highest floor people walk on next to this point, on the empty map. */
  floorAt(x: number, z: number): number {
    const i0 = Math.round((x - this.ox) / CELL), j0 = Math.round((z - this.oz) / CELL);
    for (let r = 0; r <= 4; r++) { let y = -1; for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) if (i >= 0 && j >= 0 && i < this.nx && j < this.nz) for (let k = 0; k < LAYERS; k++) y = Math.max(y, this.walk[(j * this.nx + i) * LAYERS + k]); if (y >= 0) return y; }
    return 0;
  }
  /** Call after placed objects changed near these brushes. */
  refresh(bs: Brush[]) { for (const c of this.cellsAround(bs)) this.compute(c, []); this.version++; }

  private static DX = [1, -1, 0, 0, 1, 1, -1, -1]; private static DZ = [0, 0, 1, -1, 1, -1, 1, -1];
  /** Neighbour cell in one of 8 directions, or -1. */
  step(cell: number, d: number): number {
    const i = (cell % this.nx) + Nav.DX[d], j = Math.floor(cell / this.nx) + Nav.DZ[d];
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : j * this.nx + i;
  }

  /** Breadth-first walk. reverse: visit every place that can get to `from` by walking or dropping down. */
  private flood(from: number, need: number, reverse: boolean) {
    const s = ++this.stamp, q = this.queue;
    let head = 0, tail = 0;
    if (from < 0) return;
    q[tail++] = from; this.seen[from] = s; this.dist[from] = 0;
    while (head < tail) {
      const n = q[head++], cell = Math.floor(n / LAYERS), y = this.y[n];
      for (let d = 0; d < 4; d++) {
        const c = this.step(cell, d);
        if (c < 0) continue;
        for (let k = 0; k < LAYERS; k++) {
          const m = c * LAYERS + k;
          if (!(this.ok[m] & need) || this.seen[m] === s) continue;
          const dy = this.y[m] - y;
          if (reverse ? dy < -HULL.step : Math.abs(dy) > HULL.step) continue;
          this.seen[m] = s; this.dist[m] = this.dist[n] + 1; q[tail++] = m;
        }
      }
    }
  }

  /**
   * Is the arena still fair with these extra brushes in it? Returns a reason when it is not.
   * 1. Every protected point, or the floor right beside it, can be walked to from the first spawn, with room to spare.
   * 2. The walk between the spawns is not much longer than on the empty map.
   * 3. There is no spot to stand on that you cannot leave by walking or dropping down.
   */
  audit(extra: Brush[], players: { x: number; y: number; z: number }[] = []): string | null {
    const cells = extra.length ? this.cellsAround(extra) : [];
    const oldY: number[] = [], oldOk: number[] = [];
    for (const c of cells) { for (let k = 0; k < LAYERS; k++) { oldY.push(this.y[c * LAYERS + k]); oldOk.push(this.ok[c * LAYERS + k]); } this.compute(c, extra); }
    let why: string | null = null;
    this.flood(this.start[0], WIDE, false);
    for (let i = 0; i < this.crit.length; i++) if (!this.reached(this.crit[i], this.critY[i])) { why = 'Would block a route'; break; }
    if (!why && this.seen[this.start[1]] !== this.stamp) why = 'Would block a route';
    if (!why && this.dist[this.start[1]] > this.baseDist * 1.5) why = 'Makes the shortest route too long';
    if (!why) {
      this.flood(this.start[0], TIGHT, true);
      for (let i = 0; i < this.count; i++) if (this.ok[i] && !this.lost[i] && this.seen[i] !== this.stamp) { why = 'Would leave a spot with no way out'; break; }
      if (!why) for (const p of players) { const n = this.nearest(p.x, p.y, p.z); if (n < 0 || this.seen[n] !== this.stamp) { why = 'Would trap a player'; break; } }
    }
    let i = 0;
    for (const c of cells) for (let k = 0; k < LAYERS; k++) { this.y[c * LAYERS + k] = oldY[i]; this.ok[c * LAYERS + k] = oldOk[i++]; }
    return why;
  }

  /** Did the last flood get to this point, or right beside it when a piece stands on the point itself? */
  private reached(n: number, y: number): boolean {
    if (n < 0) return false;
    const same = (m: number) => Math.abs(this.y[m] - y) < 2;
    if (this.seen[n] === this.stamp && same(n)) return true;
    const cell = Math.floor(n / LAYERS), i0 = cell % this.nx, j0 = Math.floor(cell / this.nx);
    if (this.ok[n] & WIDE && same(n)) return false; // free to stand on, but nobody gets here
    for (let j = Math.max(0, j0 - 3); j <= Math.min(this.nz - 1, j0 + 3); j++) for (let i = Math.max(0, i0 - 3); i <= Math.min(this.nx - 1, i0 + 3); i++) for (let k = 0; k < LAYERS; k++) { const m = (j * this.nx + i) * LAYERS + k; if (this.seen[m] === this.stamp && same(m)) return true; }
    return false;
  }

  nearest(x: number, y: number, z: number, reach = 5): number {
    const i0 = Math.round((x - this.ox) / CELL), j0 = Math.round((z - this.oz) / CELL);
    let best = -1, bd = 1e9;
    for (let r = 0; r <= reach && best < 0; r++) for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) {
      if (i < 0 || j < 0 || i >= this.nx || j >= this.nz || Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r) continue;
      for (let k = 0; k < LAYERS; k++) {
        const n = (j * this.nx + i) * LAYERS + k;
        if (!this.ok[n]) continue;
        const dy = this.y[n] - y, d = Math.hypot(this.ox + i * CELL - x, this.oz + j * CELL - z) + (dy > 20 ? dy * 4 : Math.abs(dy));
        if (d < bd && dy < 60) { bd = d; best = n; }
      }
    }
    return best;
  }

  private g: Float32Array | null = null; private done!: Uint8Array; private from!: Int32Array; private mark!: Int32Array; private run = 0;
  /** haste above 1 searches less and settles for a way that is nearly the best. A* for bots. cost adds to each cell, for example to stay out of sight. Allows drops and jumps. */
  path(a: number, b: number, cost: (n: number) => number, haste = 1): number[] | null {
    if (a < 0 || b < 0) return null;
    if (!this.g) { this.g = new Float32Array(this.count); this.from = new Int32Array(this.count); this.mark = new Int32Array(this.count); this.done = new Uint8Array(this.count); }
    const g = this.g, from = this.from, mark = this.mark, run = ++this.run;
    const heap: number[] = [], key: number[] = [];
    const push = (n: number, f: number) => {
      let i = heap.length; heap.push(n); key.push(f);
      while (i > 0) { const p = (i - 1) >> 1; if (key[p] <= f) break; heap[i] = heap[p]; key[i] = key[p]; i = p; }
      heap[i] = n; key[i] = f;
    };
    const pop = () => {
      const top = heap[0], n = heap.pop()!, f = key.pop()!;
      if (heap.length) {
        let i = 0;
        for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && key[c + 1] < key[c]) c++; if (key[c] >= f) break; heap[i] = heap[c]; key[i] = key[c]; i = c; }
        heap[i] = n; key[i] = f;
      }
      return top;
    };
    const bx = this.cx(b), bz = this.cz(b);
    const h = (n: number) => Math.hypot(this.cx(n) - bx, this.cz(n) - bz) / CELL * haste;
    const done = this.done.fill(0);
    g[a] = 0; mark[a] = run; from[a] = -1; push(a, h(a));
    while (heap.length) {
      const n = pop();
      if (n === b) { const out = [n]; let m = n; while (from[m] >= 0) out.push((m = from[m])); return out.reverse(); }
      if (done[n]) continue;
      done[n] = 1;
      const cell = Math.floor(n / LAYERS), y = this.y[n];
      for (let d = 0; d < 8; d++) {
        const c = this.step(cell, d);
        if (c < 0) continue;
        for (let k = 0; k < LAYERS; k++) {
          const m = c * LAYERS + k;
          if (!this.ok[m] || done[m]) continue;
          const dy = this.y[m] - y;
          if (dy > 52 || (d > 3 && Math.abs(dy) > HULL.step)) continue;
          if (d > 3) { // no cutting across corners
            const c1 = this.step(cell, d === 4 || d === 5 ? 0 : 1), c2 = this.step(cell, d === 4 || d === 6 ? 2 : 3);
            if (!this.level(c1, y) || !this.level(c2, y)) continue;
          }
          let s = d > 3 ? 1.414 : 1;
          if (dy > HULL.step) s += 6; else if (dy < -HULL.step) s += 1 + (-dy > 200 ? 20 : 0);
          if (!(this.ok[m] & WIDE)) s += 0.8;
          const ng = g[n] + s + cost(m);
          if (mark[m] !== run || ng < g[m]) { mark[m] = run; g[m] = ng; from[m] = n; push(m, ng + h(m)); }
        }
      }
    }
    return null;
  }
  private level(cell: number, y: number) {
    if (cell < 0) return false;
    for (let k = 0; k < LAYERS; k++) if (this.ok[cell * LAYERS + k] && Math.abs(this.y[cell * LAYERS + k] - y) <= HULL.step) return true;
    return false;
  }
}

/** Does an upright box at (x, y, z) reach inside the brush? */
function inside(b: Brush, x: number, y: number, z: number, half: number, h: number): boolean {
  const p = b.planes;
  for (let i = 0, k = 0; i < b.n; i++, k += 4) {
    const d = p[k + 3] + half * (Math.abs(p[k]) + Math.abs(p[k + 2])) + (p[k + 1] < 0 ? -p[k + 1] * h : 0);
    if (x * p[k] + y * p[k + 1] + z * p[k + 2] - d >= -0.01) return false;
  }
  return true;
}
