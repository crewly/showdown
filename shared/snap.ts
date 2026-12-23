// Lines a piece up with what already stands nearby: other pieces, and the arena's own walls and cover.
// It only suggests a position. The rules in placement.ts still decide, here and again on the server.
import { DEG } from './math.ts';
import { OBJECTS } from './objects.ts';
import { checkPlacement, FINE, fits, type PlaceAsk, type PlaceCtx, type Verdict } from './placement.ts';

export const SNAP_REACH = 30; // how far a piece may jump to line up
interface Face { x: number; z: number; hx: number; hz: number; rot: number }
/** Puts the middle of the piece on a line: n is the direction across it, at is where it lies. */
interface Line { nx: number; nz: number; at: number; touch: Face | null; reach: number }

/** What stands near the piece at its height, with every placed piece as one outline. */
function around(c: PlaceCtx, x: number, z: number, y: number, h: number, far: number): Face[] {
  const out: Face[] = [], placed = new Map<number, Face & { lo: number; hi: number }>();
  for (const b of c.world.statics) {
    if (b.mat === 'clip' || b.minY >= y + h - 1 || b.maxY <= y + 8) continue;
    if (b.minX < x + far && b.maxX > x - far && b.minZ < z + far && b.maxZ > z - far) out.push({ x: b.cx, z: b.cz, hx: b.hx, hz: b.hz, rot: b.rot });
  }
  for (const b of c.world.dynamics) {
    if (!b.obj || b.minY >= y + h - 1 || b.maxY <= y + 8) continue;
    const ux = Math.cos(b.rot), uz = -Math.sin(b.rot), m = b.cx * ux + b.cz * uz, p = placed.get(b.obj);
    if (!p) placed.set(b.obj, { x: b.cx, z: b.cz, hx: b.hx, hz: b.hz, rot: b.rot, lo: m - b.hx, hi: m + b.hx });
    else { const was = (p.lo + p.hi) / 2; p.lo = Math.min(p.lo, m - b.hx); p.hi = Math.max(p.hi, m + b.hx); const k = (p.lo + p.hi) / 2 - was; p.x += ux * k; p.z += uz * k; p.hx = (p.hi - p.lo) / 2; }
  }
  for (const p of placed.values()) if (Math.hypot(p.x - x, p.z - z) < far + p.hx + p.hz) out.push(p);
  return out;
}

/** The position where this piece fits best against its surroundings, or null when nothing is close enough. */
function candidates(a: PlaceAsk, faces: Face[]): PlaceAsk[] {
  const def = OBJECTS[a.kind], ang = a.rot * 15 * DEG, hw = def.w / 2, hd = def.d / 2, px = Math.cos(ang), pz = -Math.sin(ang), lines: Line[] = [];
  /** Half the size of the piece along a direction. */
  const half = (nx: number, nz: number) => Math.abs(px * nx + pz * nz) * hw + Math.abs(-pz * nx + px * nz) * hd;
  for (const f of faces) {
    const fx = Math.cos(f.rot), fz = -Math.sin(f.rot), straight = Math.abs(Math.sin(2 * (ang - f.rot))) < 0.01;
    for (const [nx, nz, h] of [[fx, fz, f.hx], [-fz, fx, f.hz]] as const) {
      const mid = f.x * nx + f.z * nz, me = a.x * nx + a.z * nz, e = half(nx, nz);
      const add = (at: number, touch: Face | null) => { if (Math.abs(at - me) <= SNAP_REACH) lines.push({ nx, nz, at, touch, reach: h }); };
      add(mid + h + e, f); add(mid - h - e, f);
      if (straight) { add(mid, null); add(mid + h - e, null); add(mid - h + e, null); }
    }
  }
  /** How many things a piece standing here leans against. */
  const touching = (x: number, z: number) => {
    let n = 0; const seen = new Set<string>();
    for (const l of lines) if (l.touch && Math.abs(x * l.nx + z * l.nz - l.at) < 0.13) {
      const tx = -l.nz, tz = l.nx, f = l.touch, room = Math.abs(Math.cos(f.rot) * tx - Math.sin(f.rot) * tz) > 0.7 ? f.hx : f.hz;
      if (Math.abs((x - f.x) * tx + (z - f.z) * tz) > room + half(tx, tz) - 3) continue;
      const side = `${Math.round(l.nx * 9)},${Math.round(l.nz * 9)},${Math.round(l.at * 4)}`; if (!seen.has(side)) { seen.add(side); n++; }
    }
    return n;
  };
  const out = new Map<string, { q: PlaceAsk; s: number }>();
  const add = (x0: number, z0: number, bonus: number) => {
    const x = Math.round(x0 / FINE) * FINE, z = Math.round(z0 / FINE) * FINE, d = Math.hypot(x - a.x, z - a.z), n = d > SNAP_REACH * 1.2 ? 0 : touching(x, z);
    if (!n) return; const s = d - 10 * Math.min(n, 3) - bonus, k = `${x},${z}`, was = out.get(k); if (!was || was.s > s) out.set(k, { q: { ...a, x, z }, s });
  };
  for (let i = 0; i < lines.length; i++) {
    const p = lines[i], d = p.at - (a.x * p.nx + a.z * p.nz); if (p.touch) add(a.x + p.nx * d, a.z + p.nz * d, 0);
    for (let j = i + 1; j < lines.length; j++) { const q = lines[j], k = p.nx * q.nz - p.nz * q.nx; if (Math.abs(k) > 0.5) add((p.at * q.nz - q.at * p.nz) / k, (q.at * p.nx - p.at * q.nx) / k, 5); }
  }
  return [...out.values()].sort((u, v) => u.s - v.s).map((o) => o.q);
}

/**
 * Snaps a piece, and says whether it may stand there. Of the places it could snap to, the first one that is
 * allowed wins. When snapping leads nowhere, the piece stays where the player put it.
 */
export function snapPlacement(a: PlaceAsk, c: PlaceCtx): { ask: PlaceAsk; verdict: Verdict; snapped: boolean } {
  const def = OBJECTS[a.kind], y = c.nav.floorAt(a.x, a.z), all = candidates(a, around(c, a.x, a.z, y, def.h, SNAP_REACH + (def.w + def.d) / 2));
  let first: { ask: PlaceAsk; verdict: Verdict; snapped: boolean } | null = null, tried = 0;
  for (const ask of all.slice(0, 40)) {
    if (!fits(ask, c).ok) continue;
    const verdict = checkPlacement(ask, c); if (verdict.ok) return { ask, verdict, snapped: true };
    first ??= { ask, verdict, snapped: true }; if (++tried >= 3) break;
  }
  const verdict = checkPlacement(a, c); return verdict.ok || !first ? { ask: a, verdict, snapped: false } : first;
}
