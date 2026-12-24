// Finds small holes between pieces: patches of floor a player can drop into from higher ground, but not leave
// by walking, stepping, climbing or squeezing. The navigation grid only looks every 16 units and misses these.
import { HULL } from './config.ts';
import { CELL, type Nav } from './nav.ts';
import { newTrace, World, type Brush } from './world.ts';

const FINE = 1, PER = CELL / FINE; // distance between the points looked at, and how many of them make one grid cell. At 2, the smallest holes were missed
const FAR = 64; // a patch that goes on for this long past the piece is no hole
const CLIMB = 56, ONTO = 26; // highest cover a player can get onto, and how far the climb carries them
const DROP = 100; // above every wall a player can build, and below the high ground
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]], WAYS = [...SIDES, [0.7, 0.7], [0.7, -0.7], [-0.7, 0.7], [-0.7, -0.7]];
const solid = () => true, tr = newTrace(); // pieces that are switched off come back, so they count as well

/** The same answer as World.free for one brush, without the sweep: this runs thousands of times for each piece. */
function blocks(b: Brush, x: number, y: number, z: number): boolean {
  if (b.minX > x + HULL.half || b.maxX < x - HULL.half || b.minZ > z + HULL.half || b.maxZ < z - HULL.half) return false;
  const p = b.planes;
  for (let i = 0, k = 0; i < b.n; i++, k += 4) if (x * p[k] + y * p[k + 1] + z * p[k + 2] - p[k + 3] - HULL.half * (Math.abs(p[k]) + Math.abs(p[k + 2])) + (p[k + 1] < 0 ? p[k + 1] * HULL.stand : 0) > 0) return false;
  return true;
}

/**
 * Would these new brushes, standing at height y, close off such a hole? Only call it once the grid's own audit
 * has passed: any patch that takes in a point of the grid with room to stand is then known to have a way out.
 */
export function leavesHole(nav: Nav, world: World, extra: Brush[], y: number, players: { x: number; y: number; z: number }[]): boolean {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const b of extra) { x0 = Math.min(x0, b.minX); x1 = Math.max(x1, b.maxX); z0 = Math.min(z0, b.minZ); z1 = Math.max(z1, b.maxZ); }
  const H = HULL.half, w = new World(), reach = FAR + H + ONTO + 2, near = (b: Brush) => b.maxX > x0 - reach && b.minX < x1 + reach && b.maxZ > z0 - reach && b.minZ < z1 + reach && b.maxY > y + 0.1;
  w.statics = world.statics.filter(near); w.dynamics = [...world.dynamics.filter(near), ...extra];
  const free = (x: number, up: number, z: number, h: number, half = H) => w.free(x, y + up, z, half, h, solid);
  const line = (x: number, up: number, z: number, u: number, v: number, h: number) => { const t = w.trace(x, y + up, z, u, y + up, v, H, h, tr, solid); return t.t >= 1 && !t.solid; };
  // Points are counted from the first point of the navigation grid, so every eighth one is also a point of that grid
  const i0 = Math.floor((x0 - FAR - nav.ox) / FINE), j0 = Math.floor((z0 - FAR - nav.oz) / FINE), nx = Math.ceil((x1 - x0 + FAR * 2) / FINE) + 1, nz = Math.ceil((z1 - z0 + FAR * 2) / FINE) + 1;
  const X = (i: number) => nav.ox + (i0 + i) * FINE, Z = (j: number) => nav.oz + (j0 + j) * FINE;
  const state = new Uint8Array(nx * nz), group = new Int32Array(nx * nz); // state 1: no room to stand, 2: room. group: which patch
  const tall = [...w.dynamics, ...w.statics].filter((b) => b.minY < y + 0.1 + HULL.stand); let last = tall[0]; // what stopped the last point most often stops the next one
  const room = (k: number) => {
    if (!state[k]) { const x = X(k % nx), z = Z(Math.floor(k / nx)); let hit = blocks(last, x, y + 0.1, z); for (let i = 0; i < tall.length && !hit; i++) if (blocks(tall[i], x, y + 0.1, z)) { hit = true; last = tall[i]; } state[k] = hit ? 1 : 2; }
    return state[k] === 2;
  };
  const good = [false]; let groups = 0;
  const touch = H + FINE + 1, si = Math.ceil((x0 - touch - X(0)) / FINE), ei = Math.floor((x1 + touch - X(0)) / FINE), sj = Math.ceil((z0 - touch - Z(0)) / FINE), ej = Math.floor((z1 + touch - Z(0)) / FINE);
  // A hole is never wider than the space between two points of the grid, so its other side is close to something else
  const slim = H + CELL * 1.5, others = [...w.statics, ...world.dynamics].filter((b) => b.maxX > x0 - touch - slim && b.minX < x1 + touch + slim && b.maxZ > z0 - touch - slim && b.minZ < z1 + touch + slim);
  if (!others.length) return false;
  for (let j = sj; j <= ej; j++) for (let i = si; i <= ei; i++) {
    const first = j * nx + i, x = X(i), z = Z(j); if (group[first] || !others.some((b) => x > b.minX - slim && x < b.maxX + slim && z > b.minZ - slim && z < b.maxZ + slim) || !room(first)) continue;
    const g = ++groups, patch = [first]; group[first] = g; let out = false;
    for (let head = 0; head < patch.length && !out; head++) {
      const k = patch[head], a = k % nx, b = Math.floor(k / nx);
      if (!a || !b || a === nx - 1 || b === nz - 1) { out = true; break; }
      if ((i0 + a) % PER === 0 && (j0 + b) % PER === 0 && free(X(a), 0.1, Z(b), HULL.stand, H + 1)) { out = true; break; }
      for (const [dx, dz] of SIDES) { const n = k + dz * nx + dx; if (group[n] === g || !room(n)) continue; if (group[n]) { out = good[group[n]]; if (out) break; continue; } group[n] = g; patch.push(n); }
    }
    good[g] = out; if (out) continue;
    const inside = (x: number, z: number) => { const a = Math.round((x - X(0)) / FINE), b = Math.round((z - Z(0)) / FINE); return group[b * nx + a] === g; };
    let open = false;
    for (const k of patch) {
      const x = X(k % nx), z = Z(Math.floor(k / nx));
      open ||= free(x, DROP, z, HULL.duck) || players.some((p) => Math.abs(p.y - y) < 30 && Math.hypot(p.x - x, p.z - z) < FINE * 2);
      for (const [dx, dz] of WAYS) {
        const u = x + dx * ONTO, v = z + dz * ONTO; if (inside(u, v)) continue;
        for (const up of [HULL.step, CLIMB]) if (free(x, up + 0.1, z, HULL.duck) && line(x, up + 0.1, z, u, v, HULL.duck)) out = true;
        if (out) break;
      }
      if (out) break;
    }
    // Some gaps are as wide as a player and still fall between the points, so look along straight lines as well.
    // A way out that only opens up by scraping along a wall does not count: nobody would find it in a fight.
    if (open && !out) for (const k of patch) {
      const x = X(k % nx), z = Z(Math.floor(k / nx));
      for (let t = 0; t < 16 && !out; t++) { const a = (t * Math.PI) / 8; out = line(x, 0.1, z, x + Math.cos(a) * 60, z + Math.sin(a) * 60, HULL.stand); }
      if (out) break;
    }
    good[g] = out; if (open && !out) return true;
  }
  return false;
}
