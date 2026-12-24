// The one set of rules for putting anything solid into the arena. The client uses it to colour the
// preview, and the server runs it again on every request, in the build phase and in the middle of a round.
import { HULL, RULES } from './config.ts';
import { DEG } from './math.ts';
import { leavesHole } from './holes.ts';
import type { MapDef } from './maps.ts';
import type { Nav } from './nav.ts';
import { brushesFor, OBJECTS, ROT_STEPS, type ObjKind, type Placed } from './objects.ts';
import { newTrace, rectsOverlap, type World } from './world.ts';

export interface PlaceAsk { kind: ObjKind; x: number; z: number; y: number; rot: number }
export interface PlaceCtx {
  map: MapDef; world: World; nav: Nav; owner: number; // the player it will belong to
  side: number; // whose half: 0 has negative x
  from: { x: number; y: number; z: number }; // who is placing
  players: { x: number; y: number; z: number }[]; // everyone alive
  keepClear: { x: number; y: number; z: number; r: number }[]; // beacons, pads
  building: boolean; // build phase: anywhere on your own half, seen from above, so the topmost floor counts
}
const tr = newTrace();
export const FINE = 0.25; // fine enough for two pieces to meet without a gap

export type Verdict = { ok: true; obj: Placed } | { ok: false; why: string; y: number };
export function checkPlacement(a: PlaceAsk, c: PlaceCtx): Verdict {
  const r = fits(a, c);
  if (!r.ok || c.map.open) return r;
  const parts = brushesFor(r.obj), why = c.nav.audit(parts, c.players) ?? (leavesHole(c.nav, c.world, parts, r.obj.y, c.players) ? 'Would leave a hole to get stuck in' : null);
  return why ? { ok: false, why, y: r.obj.y } : r;
}
/** Everything but the check that all routes stay open, which is by far the slowest part. */
export function fits(a: PlaceAsk, c: PlaceCtx): Verdict {
  const def = OBJECTS[a.kind];
  const no = (why: string, y = 0) => ({ ok: false as const, why, y });
  if (!def || ![a.x, a.y, a.z, a.rot].every(Number.isFinite)) return no('Invalid request');
  const x = Math.round(a.x / FINE) * FINE, z = Math.round(a.z / FINE) * FINE;
  const rot = ((Math.round(a.rot) % ROT_STEPS) + ROT_STEPS) % ROT_STEPS, ang = rot * 15 * DEG;
  const hw = def.w / 2, hd = def.d / 2, cos = Math.cos(ang), sin = Math.sin(ang);
  if (Math.abs(x) > c.map.hx || Math.abs(z) > c.map.hz) return no('Outside the arena');

  // Stand it on solid, level map floor. Checking the centre and all corners means nothing floats.
  const top = c.building ? 200 : Math.min(200, Math.max(a.y + 24, 24));
  let y = 0;
  const bare = (b: { obj: number; mat: string }) => !b.obj && b.mat !== 'clip';
  for (let i = 0; i < 5; i++) {
    const lx = i ? (i & 1 ? hw : -hw) * 0.98 : 0, lz = i ? (i & 2 ? hd : -hd) * 0.98 : 0;
    const px = x + cos * lx + sin * lz, pz = z - sin * lx + cos * lz;
    const t = c.world.trace(px, top, pz, px, -8, pz, 0, 0, tr, bare);
    if (t.solid) return no('Overlaps something', y);
    if (t.t >= 1 || t.ny < 0.99) return no('Needs level ground', y);
    if (i === 0) y = Math.round(t.y); else if (Math.abs(t.y - y) > 1) return no(c.building ? 'Too close to a wall or ledge' : 'Not fully supported', y);
  }
  if (c.building) { if (!c.nav.isFloor(x, y, z)) return no('Has to stand on the floor', y); }
  else if (Math.hypot(x - c.from.x, z - c.from.z) > RULES.reach || Math.abs(y - c.from.y) > 130) return no('Too far away', y);

  const ex = Math.abs(cos) * hw + Math.abs(sin) * hd;
  if (c.building && (c.side === 0 ? x + ex > -24 : x - ex < 24)) return no('Build on your own side', y);
  for (const r of c.map.protect) {
    if (rectsOverlap(x, z, hw, hd, ang, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, (r.x1 - r.x0) / 2, (r.z1 - r.z0) / 2, 0)) return no('Protected area', y);
  }
  for (const list of [c.world.statics, c.world.dynamics]) for (const b of list) {
    if (b.mat === 'clip' && !b.obj) continue;
    if (b.maxY <= y + 0.5 || b.minY >= y + def.h) continue;
    if (rectsOverlap(x, z, hw - 0.3, hd - 0.3, ang, b.cx, b.cz, b.hx, b.hz, b.rot)) return no('Overlaps something', y);
  }
  const clear = HULL.half + RULES.playerClearance;
  for (const p of c.players) {
    if (p.y > y + def.h + 8 || p.y + HULL.stand < y) continue;
    if (rectsOverlap(x, z, hw, hd, ang, p.x, p.z, clear, clear, 0)) return no('Too close to a player', y);
  }
  for (const k of c.keepClear) if (Math.abs(k.y - y) < 80 && rectsOverlap(x, z, hw, hd, ang, k.x, k.z, k.r, k.r, 0)) return no('Too close to a gadget', y);

  return { ok: true, obj: { id: 0, kind: a.kind, owner: c.owner, x, y, z, rot, hp: def.hp, max: def.hp, until: 0, phase: 0 } };
}
