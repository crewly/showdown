// The grounded feel: movement, leaning, climbing and aiming, and the limits that keep them fair.
import assert from 'node:assert/strict';
import { applyMove, fitted } from '../shared/attachments.ts';
import type { CharId } from '../shared/characters.ts';
import { DT, FEELS, HULL, MOVE, RULES } from '../shared/config.ts';
import { bodyShape, hitBody } from '../shared/hit.ts';
import { MAPS, worldFor } from '../shared/maps.ts';
import { DEG, rng } from '../shared/math.ts';
import { brushesFor, BUILD_KINDS, OBJECTS, type ObjKind } from '../shared/objects.ts';
import { applyKick, B, currentSpread, eyePos, hullH, newOut, newPlayer, stepPlayer, weaponOf, type PState, type StepEnv, type StepOut } from '../shared/player.ts';
import { PRIMARIES, SIDEARMS, WEAPONS, type WeaponId } from '../shared/weapons.ts';
import { boxBrush, World } from '../shared/world.ts';

const flat = () => { const w = new World(); w.statics = [boxBrush(0, -16, 0, 20000, 16, 20000)]; return w; };
const env = (world: World): StepEnv => ({ world, fields: [], other: null, armed: true, frozen: false });
const who = (primary: WeaponId = 'carbine', char: CharId = 'mason', side: WeaponId = 'pistol') => { const p = newPlayer(char, primary, side, ['wall', 'smoke']); p.y = 0.05; p.settle = 9; return p; };
const speed = (p: PState) => Math.hypot(p.vx, p.vz);
let seq = 0;
const go = (p: PState, e: StepEnv, secs: number, f: number | ((i: number) => number), yaw = 0) => { const all: StepOut[] = []; for (let i = 0; i < Math.round(secs / DT); i++) { const o = newOut(); stepPlayer(p, { s: ++seq, b: typeof f === 'number' ? f : f(i), y: yaw, p: 0, v: 0, w: -1 }, e, o); for (let j = 0; j < o.shots; j++) applyKick(p, seq); all.push(o); } return all; };
const test = (name: string, f: () => void) => { f(); console.log(`ok   ${name}`); };
const obj = (kind: ObjKind, x: number, z: number, rot = 0) => brushesFor({ id: 7, kind, owner: 0, x, y: 0, z, rot, hp: 9, max: 9, glass: false, until: 0, phase: 0 });

test('you get going fast, stop fast, and sprint only forwards', () => {
  const p = who(), e = env(flat()), top = MOVE.maxSpeed * WEAPONS.carbine.speed; let t = 0; while (speed(p) < top * 0.97) { go(p, e, DT, B.FWD); t++; } assert.ok(t * DT < 0.35, `${t * DT} s to full speed`);
  t = 0; while (speed(p) > 20) { go(p, e, DT, 0); t++; } assert.ok(t * DT < 0.35, `${t * DT} s to stop`);
  go(p, e, 1, B.FWD | B.SPRINT); const run = speed(p); assert.ok(run > top * 1.35); go(p, e, 1, B.RIGHT | B.SPRINT); assert.ok(speed(p) < top); go(p, e, 1, B.BACK | B.SPRINT); assert.ok(speed(p) < top * 0.85);
});
test('no jump, turn or slide pattern outruns sprinting', () => {
  const e = env(flat()), dist = (id: WeaponId, c: CharId, f: (i: number, p: PState) => [number, number]) => { const p = who(id, c); let best = 0; for (let i = 0; i < 64 * 8; i++) { const [b, y] = f(i, p); go(p, e, DT, b, y); if (i > 64) best = Math.max(best, p.slideT > 0 ? 0 : speed(p)); } return { d: Math.hypot(p.x, p.z), best }; };
  for (const c of ['mason', 'vex'] as CharId[]) for (const id of ['carbine', 'smg'] as WeaponId[]) {
    const sprint = dist(id, c, () => [B.FWD | B.SPRINT, 0]);
    const tries: Record<string, (i: number, p: PState) => [number, number]> = {
      hop: (i, p) => [B.FWD | B.SPRINT | (p.ground && !(p.prev & B.JUMP) ? B.JUMP : 0), 0],
      strafe: (i, p) => { const l = Math.floor(i / 24) % 2; return [(l ? B.LEFT : B.RIGHT) | B.FWD | B.SPRINT | (p.ground && !(p.prev & B.JUMP) ? B.JUMP : 0), Math.sin(i * 0.13) * 0.4]; },
      slide: (_, p) => [B.FWD | B.SPRINT | (p.slideT > 0 || (p.slideCd <= 0 && speed(p) > MOVE.slideMinSpeed && !(p.prev & B.CROUCH)) ? B.CROUCH : 0), 0],
      slidejump: (_, p) => [B.FWD | B.SPRINT | (p.slideT > 0.45 || (p.slideCd <= 0 && speed(p) > MOVE.slideMinSpeed && !(p.prev & B.CROUCH)) ? B.CROUCH : 0) | (p.slideT > 0 && p.slideT < 0.45 ? B.JUMP : 0), 0],
    };
    for (const k in tries) { const r = dist(id, c, tries[k]); assert.ok(r.d <= sprint.d * 1.02, `${c} ${id} ${k}: ${r.d.toFixed(0)} against ${sprint.d.toFixed(0)}`); if (k !== 'slide' && k !== 'slidejump') assert.ok(r.best <= sprint.best * 1.01, `${k} top speed`); }
  }
});
test('after a sprint the weapon needs its time to come up, and one click is remembered', () => {
  const e = env(flat());
  for (const id of [...PRIMARIES, ...SIDEARMS]) { const side = SIDEARMS.includes(id), p = side ? who('carbine', 'mason', id) : who(id); p.slot = side ? 1 : 0; go(p, e, 1, B.FWD | B.SPRINT); assert.equal(p.sprintT, 1); let n = 0; const need = WEAPONS[id].sprintOut!; for (; n < 64; n++) if (go(p, e, DT, B.FWD | B.SPRINT | (n < 2 ? B.FIRE : 0))[0].shots) break; assert.ok(Math.abs(n * DT - need) < 0.05, `${id} fired after ${n * DT}, wants ${need}`); }
  assert.ok(WEAPONS.longrifle.sprintOut! > WEAPONS.carbine.sprintOut! && WEAPONS.carbine.sprintOut! > WEAPONS.smg.sprintOut!);
});
test('every gun is clearly worse from the hip, and each keeps its job', () => {
  const e = env(flat()), cone = (id: WeaponId, b: number) => { const side = SIDEARMS.includes(id), p = side ? who('carbine', 'mason', id) : who(id); p.slot = side ? 1 : 0; go(p, e, 1, b); return currentSpread(p) / DEG; };
  for (const id of [...PRIMARIES, ...SIDEARMS]) if (id !== 'shotgun') assert.ok(cone(id, 0) > cone(id, B.ALT) * 1.5, `${id} hip ${cone(id, 0)} aimed ${cone(id, B.ALT)}`);
  assert.ok(cone('smg', B.ALT | B.RIGHT) < cone('carbine', B.ALT | B.RIGHT) * 0.6, 'Ratchet on the move'); assert.ok(cone('carbine', B.ALT) < cone('smg', B.ALT) * 0.5, 'Lancer standing still'); assert.ok(cone('shotgun', 0) < cone('shotgun', B.ALT) * 1.25, 'Doorman from the hip');
  const p = who(); go(p, e, 1, B.FWD | B.SPRINT); go(p, e, 0.2, B.FWD | B.SPRINT | B.CROUCH | B.ALT); assert.ok(p.slideT > 0); assert.equal(p.scope, 0, 'no aiming in a slide');
});
test('the head you lean out is the head that can be hit', () => {
  const e = env(flat());
  for (const [b, s] of [[B.LEANL, -1], [B.LEANR, 1]] as const) for (const yaw of [0, 1.1, -2.4]) for (const duck of [0, B.CROUCH]) {
    const p = who(); go(p, e, 0.6, b | duck, yaw); assert.equal(p.lean, s); const eye = eyePos(p), h = bodyShape(p.duck, p.lean); assert.ok(Math.abs(Math.hypot(eye.x - p.x, eye.z - p.z) - HULL.lean) < 0.01); assert.ok(Math.abs(eye.y - p.y - h.headY) < 1.6);
    for (let a = 0; a < 6.28; a += 0.7) { const d = { x: Math.cos(a), y: 0, z: Math.sin(a) }, o = { x: eye.x - d.x * 200, y: eye.y, z: eye.z - d.z * 200 }; assert.ok(hitBody(o, d, p).t < 200); }
    const f = { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) }; assert.equal(hitBody({ x: eye.x + f.x * 200, y: eye.y, z: eye.z + f.z * 200 }, { x: -f.x, y: 0, z: -f.z }, p).part, 'head', 'from the front');
  }
  const p = who(); let t = 0; while (p.lean < 1) { go(p, e, DT, B.LEANR); t++; } assert.ok(t * DT >= 0.18, 'too quick to dodge with');
});
test('a lean stops at walls and shows the eye before the body', () => {
  const w = flat(); w.statics.push(boxBrush(30, 50, 0, 10, 50, 200)); const p = who(); go(p, env(w), 0.6, B.LEANR); const eye = eyePos(p); assert.ok(eye.x + 7.2 < 20.9, `head reaches ${eye.x + 7.2}`); assert.ok(p.lean < 1);
  const c = flat(); c.statics.push(boxBrush(-93, 60, -40, 100, 60, 8)); const q = who(); q.x = -5; go(q, env(c), 0.6, B.LEANR); assert.ok(q.lean > 0.99); const at = eyePos(q); // the wall ends at x 7
  assert.ok(c.sees(at, { x: 9, y: 62, z: -400 })); q.lean = 0; assert.ok(!c.sees(eyePos(q), { x: 9, y: 62, z: -400 }));
});
test('climbing gets over low cover and never over a piece sold to stop feet', () => {
  for (const kind of BUILD_KINDS) for (const rot of [0, 3, 6]) { const w = flat(); w.dynamics.push(...obj(kind, 0, -120, rot)); const p = who(), e = env(w); let vaulted = false; go(p, e, 3, (i) => { return B.FWD | (i % 6 === 0 && p.z < -72 ? B.JUMP : 0); }).forEach((o) => { vaulted ||= o.vaulted; });
    const low = OBJECTS[kind].h <= MOVE.vaultHeight; if (rot === 0) { assert.equal(vaulted, low, `${kind} climbed: ${vaulted}`); assert.equal(p.z < -150, low, `${kind} ended at ${p.z}`); } assert.ok(w.free(p.x, p.y + 0.05, p.z, HULL.half, hullH(p)), `${kind} left inside something`); assert.ok(p.vaultT <= 0); }
});
test('random play on both maps never ends inside something, and the weapon waits for a climb', () => {
  const r = rng(11); let climbs = 0;
  for (const m of [MAPS.kiln(), MAPS.overpass()]) for (let g = 0; g < 14; g++) { const w = worldFor(m), p = who('smg', 'vex'), e = env(w); w.dynamics = [];
    for (let i = 0; i < 9; i++) w.dynamics.push(...obj(BUILD_KINDS[Math.floor(r() * BUILD_KINDS.length)], (r() - 0.5) * m.hx * 1.6, (r() - 0.5) * m.hz * 1.6, Math.floor(r() * 24)).map((b) => ({ ...b, obj: i + 1 })));
    p.x = m.spawns[0].x; p.z = m.spawns[0].z; let yaw = r() * 6, b = 0; for (let i = 0; i < 64 * 25; i++) { if (i % 20 === 0) { b = B.FWD | (r() < 0.6 ? B.SPRINT : 0) | (r() < 0.6 ? B.JUMP : 0) | (r() < 0.2 ? B.CROUCH : 0) | (r() < 0.3 ? B.LEANL : 0) | (r() < 0.3 ? B.FIRE : 0); if (r() < 0.4) yaw += (r() - 0.5) * 3; if (r() < 0.4) { const q = w.dynamics[Math.floor(r() * w.dynamics.length)]; yaw = Math.atan2(p.x - (q.minX + q.maxX) / 2, p.z - (q.minZ + q.maxZ) / 2); } } const up = p.vaultT > 0, o = go(p, e, DT, i % 20 ? b : b & ~B.JUMP, yaw)[0]; if (o.vaulted) climbs++; if (up && p.vaultT > 0) assert.equal(o.shots, 0); assert.ok(Number.isFinite(p.x + p.y + p.z) && p.y > -5); if (!w.free(p.x, p.y + 0.05, p.z, HULL.half, hullH(p))) { go(p, e, 0.1, 0); assert.ok(w.free(p.x, p.y + 0.05, p.z, HULL.half, hullH(p)), `stuck at ${p.x} ${p.y} ${p.z}`); } } }
  assert.ok(climbs > 20, `${climbs} climbs`);
});
test('both feels can be switched back and forth without leaving anything behind', () => {
  const a = JSON.stringify([MOVE, WEAPONS, fitted('carbine', ['dot', 'comp'])]); applyMove(FEELS.arena); assert.equal(MOVE.autoBhop, 1); assert.equal(WEAPONS.carbine.aimMove, undefined); assert.equal(WEAPONS.carbine.spread, 0.28); assert.equal(WEAPONS.carbine.zoom, undefined); const p = who(); go(p, env(flat()), 1, B.LEANR | B.ALT); assert.equal(p.lean, 0); assert.equal(p.scope, 0);
  applyMove(FEELS.grounded); assert.equal(JSON.stringify([MOVE, WEAPONS, fitted('carbine', ['dot', 'comp'])]), a);
});
void RULES; void weaponOf;
