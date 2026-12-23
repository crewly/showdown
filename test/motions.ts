// Motions must stay honest: the figure keeps to its hit shape, nothing pokes out above it, the crosshair stays clear,
// and what a rival is told about your hands is exactly what you did.
import { openRival } from '../shared/protocol.ts';
import assert from 'node:assert/strict';
import * as T from 'three';
import { along, OWN, SEEN } from '../client/motion.ts';
import { buildBody, type BodyState } from '../client/models.ts';
import { CHAR_IDS } from '../shared/characters.ts';
import { DT, RULES } from '../shared/config.ts';
import { GADGET_IDS } from '../shared/gadgets.ts';
import { bodyShape } from '../shared/hit.ts';
import { Match, DEFAULT_LOADOUT } from '../shared/match.ts';
import { MOTION_TIME, motionOf, type ActId, type Motion } from '../shared/motions.ts';
import { B } from '../shared/player.ts';
import type { ServerMsg } from '../shared/protocol.ts';

const MOTIONS = Object.keys(MOTION_TIME) as Motion[], ACTS: Record<Motion, ActId> = { throw: 'smoke', raise: 'wall', place: 'pad', send: 'pulse', press: 'scanner', charge: 'ult', dash: 'dash' };
for (const m of MOTIONS) { assert.equal(motionOf(ACTS[m]), m); for (const set of [OWN, SEEN]) assert.equal(set[m].keys.at(-1)![0], MOTION_TIME[m], `${m} ends when it should`); }
assert.equal(motionOf('something new' as ActId), 'press');

// First person: a hand is about 2.2 units around. Keep it 5 degrees off the crosshair
let near = { a: 9, at: '' };
for (const m of MOTIONS) for (let t = -0.01; t <= MOTION_TIME[m]; t += 0.01) {
  const p = [0, 0, 0, 0, 0, 0]; if (t < 0) OWN[m].held.slice(1).forEach((v, i) => { p[i] = v; }); else along(OWN[m].keys, t, p);
  const a = Math.atan2(Math.hypot(p[0], p[1]) - 2.2, -p[2]); if (a < near.a) near = { a, at: m };
}
assert.ok(near.a > 0.087, `${near.at} comes within ${near.a.toFixed(3)} rad of the crosshair`);

// Third person: head and trunk on their hit shapes, and no hand or item above the head
const stand: BodyState = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, duck: 0, ground: true, slide: false, dead: 0, fallX: 1, fallZ: 0, vy: 0 };
const V = new T.Vector3(), box = new T.Box3(); let off = { d: 0, at: '' }, top = { d: -99, at: '' };
const look = (b: ReturnType<typeof buildBody>, duck: number, at: string, lean = 0) => {
  b.root.updateMatrixWorld(true); const torso = b.root.children[0].children[0], head = torso.children.find((o) => (o as T.Group).isGroup && Math.abs(o.position.x) < 0.01)!, h = bodyShape(duck, lean);
  head.getWorldPosition(V); const d = Math.hypot(V.x - h.side, V.y - h.headY, V.z); if (d > off.d) off = { d, at };
  const arm = torso.children.at(-1)!; box.makeEmpty(); arm.traverseVisible((o) => { const m = o as T.Mesh; if (m.isMesh) box.expandByObject(m); }); const up = box.max.y - (h.headY + h.headR); if (up > top.d) top = { d: up, at };
};
for (const id of CHAR_IDS) {
  const b = buildBody(id, null, 'carbine');
  for (const m of MOTIONS) for (const [name, p] of Object.entries({ stand: {}, run: { vz: -300 }, strafe: { vx: 250 }, crouch: { duck: 1 }, slide: { duck: 1, slide: true, vz: -365 }, jump: { ground: false, vz: -300, vy: 200 }, leanLeft: { lean: -1 }, leanRight: { lean: 1 }, crouchLean: { duck: 1, lean: 1 } } as Record<string, Partial<BodyState>>)) {
    const s = { ...stand, ...p }; for (let i = 0; i < 50; i++) b.update(1 / 60, s);
    for (let i = 0; i < 20; i++) { b.update(1 / 60, { ...s, hold: ACTS[m] }); if (m !== 'dash' && m !== 'charge') look(b, s.duck, `${id} ${name} holding ${m}`, s.lean); }
    b.fire('longrifle'); b.flinch(); for (let t = 0; t < 1.1; t += 1 / 60) { b.update(1 / 60, { ...s, act: [ACTS[m], t], load: t / 1.2, scope: t < 0.5 ? 1 : 0 }); look(b, s.duck, `${id} ${name} ${m}`, s.lean); }
  }
  for (let i = 0; i < 40; i++) b.update(1 / 60, { ...stand, ground: false, vy: -600 }); for (let i = 0; i < 30; i++) { b.update(1 / 60, stand); look(b, 0, `${id} landing`); }
  b.dispose();
}
console.log(`     head at most ${off.d.toFixed(1)} units off (${off.at}), hands at most ${top.d.toFixed(1)} above the head (${top.at}), nearest to the crosshair ${((near.a * 180) / Math.PI).toFixed(0)} degrees (${near.at})`);
assert.ok(off.d < 5, 'the drawn head left its hit shape'); assert.ok(top.d < 1, 'a hand shows above cover while the head does not');
console.log('ok   motions keep to the hit shapes and leave the crosshair clear');

// The referee tells the rival what was done, when it was done, and only if it was
const snaps: Extract<ServerMsg, { t: 's' }>[] = [];
for (const gad of GADGET_IDS) {
  const m = new Match({ map: 'kiln', rounds: 5, seed: 3 }), other = GADGET_IDS.find((g) => g !== gad)!; let seen: Extract<ServerMsg, { t: 's' }> | null = null;
  const a = m.join('a', 'vex', () => {}, null, { ...DEFAULT_LOADOUT, gad: [gad, other] }), b = m.join('b', 'iris', (q) => { if (q.t === 's') { seen = q; snaps.push(q); } });
  m.begin(); for (let i = 0; i < (RULES.buildTime + RULES.revealTime + RULES.liveCountdown + 0.2) / DT; i++) m.step(); assert.equal(m.phase, 'live'); Object.assign(a.ps, { x: -150, z: 60 }); // open floor, with room for anything
  let n = 0; const go = (bits: number) => { m.message(a, { t: 'c', c: [{ s: ++n, b: bits, y: a.ps.yaw, p: -0.3, v: m.tick, w: -1 }] }); a.revealed = m.tick + 9; m.step(); return openRival(seen!.pl[0]); };
  assert.equal(go(0).act, null); assert.equal(go(B.G1).hold, gad); assert.equal(go(B.G1).act, null); const before = a.ps.gadN[0]; let op = go(0);
  for (let i = 0; gad === 'wall' && op.act === null && i < 40; i++) { const s = m.map.zone; Object.assign(a.ps, { x: s.x + Math.cos(i) * i * 9, z: s.z + Math.sin(i) * i * 9, y: 0.05, yaw: i }); go(B.G1); op = go(0); assert.equal(a.ps.gadN[0] < before, op.act !== null, 'a refused wall shows nothing'); }
  if (gad === 'phase') { assert.equal(a.ps.gadN[0], before); assert.equal(op.act, null, 'a refused action shows nothing'); } else assert.equal(op.act?.[0], gad, `${gad} is shown the moment it is used`);
  assert.equal(op.hold, null); for (let i = 0; i < 40; i++) go(0); assert.equal(openRival(seen!.pl[0]).act, null, 'a finished motion is no longer sent');
}
console.log('ok   a rival sees every gadget the moment it is used, and nothing for a refused one');
