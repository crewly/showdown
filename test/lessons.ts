// Plays every lesson from start to end with a scripted player that only presses buttons and turns its view.
// If a rule change makes a lesson impossible, this says which step.
import assert from 'node:assert/strict';
import { Drill, type Lesson } from '../shared/drill.ts';
import { LESSONS } from '../shared/lessons.ts';
import { DEFAULT_LOADOUT, quickSpot } from '../shared/match.ts';
import { pitchTo, wrap, yawTo } from '../shared/math.ts';
import { checkPlacement } from '../shared/placement.ts';
import { B, eyePos, weaponOf } from '../shared/player.ts';
import { YARD } from '../shared/yard.ts';

interface Move { b?: number; at?: { x: number; y: number; z: number }; yaw?: number; w?: number }
type Play = (d: Drill, n: number) => Move; // n: ticks since this step began
const tap = (b: number, n: number, every = 40): number => (n % every > 4 && n % every < 12 ? b : 0);
const go = (m: { x: number; z: number; y?: number }, b: number = B.FWD): Move => ({ b, at: { x: m.x, y: (m.y ?? 0) + 64, z: m.z } });
const markDist = (d: Drill) => Math.hypot(d.mark!.x - d.p.x, d.mark!.z - d.p.z);
const floor = (m: { x: number; z: number }) => ({ x: m.x, y: 4, z: m.z });
/** Fires in short bursts once the aim is on, and pulls the kick back down. */
const shoot = (h = 44): Play => (d, n) => { const p = d.p, f = d.foe1.ps, w = weaponOf(p), b = (w.zoom ? B.ALT : 0) | (n > 30 && (w.auto ? n % 40 < 16 : n % 24 < 3) && (!w.zoom || p.scope >= 1) ? B.FIRE : 0); return { b, at: { x: f.x, y: f.y + h, z: f.z } }; };
const knife: Play = (d, n) => { const f = d.foe1.ps, far = Math.hypot(f.x - d.p.x, f.z - d.p.z) > 50; return { b: (far ? B.FWD : 0) | (n % 30 < 3 ? B.FIRE : 0), at: { x: f.x, y: f.y + 44, z: f.z } }; };
const use = (b: number, at?: (d: Drill) => { x: number; y: number; z: number }): Play => (d, n) => ({ b: tap(b, n, 130), at: at?.(d) });
const atMark = (d: Drill) => floor(d.mark!);
const walk: Play = (d) => (markDist(d) > 20 ? go(d.mark!) : {});
const hitAt = (x: number, y: number, z = YARD.range.z): Play => (_d, n) => ({ b: n > 30 && n % 40 < 12 ? B.FIRE : 0, at: { x, y, z } });
const slideRun: Play = (d, n) => ({ b: B.FWD | B.SPRINT | (n % 72 > 40 || (d.p.x > YARD.slide.beams[0] - 110 && d.p.x < YARD.slide.beams[0] + 40) ? B.CROUCH : 0), yaw: -Math.PI / 2 });

/** Tries spots on the near half until the referee takes one. */
const putUp = (rot: number): Play => (d, n) => { if (n % 20 === 10) d.message(d.me, { t: 'place', kind: 'barrier', x: -640 + ((n * 7) % 500), y: 0, z: -300 + ((n * 13) % 600), rot }); return {}; };

const PLAY: Record<string, Play[]> = {
  basics: [(d) => ({ at: { ...d.mark!, y: 50 } }), walk, (d) => go(d.mark!, B.FWD | B.SPRINT), (d) => go(d.mark!, B.FWD | (d.p.x > YARD.course.wall - 60 && d.p.x < YARD.course.wall && d.tick % 8 < 4 ? B.JUMP : 0)), (d) => go(d.mark!, B.FWD | B.CROUCH), shoot(), shoot(64), use(B.RELOAD), () => ({ w: 1 }), use(B.G1, () => ({ x: 250, y: 0, z: YARD.course.z }))],
  slide: [(d) => ({ b: B.FWD | B.SPRINT | (d.p.x > YARD.slide.beams[0] - 110 ? B.CROUCH : 0), yaw: -Math.PI / 2 }), (d, n) => (d.p.x < YARD.slide.beams[0] + 60 ? { b: B.FWD | B.SPRINT | (d.p.x > YARD.slide.beams[0] - 110 ? B.CROUCH : 0), yaw: -Math.PI / 2 } : shoot()(d, 31 + (n % 40)))],
  aim: [(d, n) => ({ b: tap(B.FIRE, n, 24), at: d.chest(d.foe1) }), shoot(), (d, n) => (d.mark!.x - d.p.x > 20 ? go(d.mark!, B.FWD | B.SPRINT) : shoot()(d, n))],
  lean: [walk, () => ({ b: B.LEANR, yaw: -Math.PI / 2 }), (d, n) => { const m = shoot(60)(d, n); return { ...m, b: m.b! | B.LEANR }; }],
  quiet: [(d) => go(d.mark!, B.FWD | B.WALK), knife],
  zone: [(d) => (markDist(d) > 50 ? walk(d, 0) : {}), (d, n) => (d.foe1.ps.alive && Math.abs(d.foe1.ps.x) < 200 ? shoot()(d, n) : markDist(d) > 40 ? walk(d, n) : {}), (d) => (markDist(d) > 40 ? go(d.mark!, B.FWD | B.SPRINT) : {})],
  recoil: [() => ({ b: B.FIRE, yaw: -Math.PI / 2 }), (d, n) => ({ b: n > 30 && n % 160 < 90 ? B.FIRE : 0, at: d.chest(d.foe1) })], cover: [shoot(20), shoot(), hitAt(-90, 20, YARD.range.z + 50)],
  build: [putUp(0), putUp(3), (d, n) => { const o = [...d.objects.values()].find((q) => q.owner === 0); if (n === 20 && o) d.message(d.me, { t: 'sell', id: o.id }); return {}; }, (d, n) => { if (n === 20) d.message(d.me, { t: 'ready' }); return {}; }], parts: [() => ({ b: B.ALT, yaw: -Math.PI / 2 }), shoot()],
  'gad:wall': [use(B.G1), hitAt(-160, 40)], 'gad:smoke': [use(B.G1, (d) => ({ ...atMark(d), y: 40 })), shoot()], 'gad:breach': [use(B.G1, () => ({ x: -120, y: 70, z: YARD.range.z })), hitAt(-240, 60)],
  'gad:decoy': [(d, n) => (n < 60 ? use(B.G1, (q) => q.chest(q.foe1))(d, n) : shoot()(d, n)), (d, n) => { const e = d.has('decoy', 1); return { b: n > 30 && n % 30 < 8 ? B.FIRE : 0, at: e ? { x: e.x, y: e.y + 40, z: e.z } : undefined }; }],
  'gad:sensor': [use(B.G1, atMark), (d) => go(d.mark!, B.FWD | B.CROUCH)], 'gad:beacon': [use(B.G1), walk, use(B.G1), hitAt(-160, 5)],
  'gad:gravity': [use(B.G1, (d) => ({ ...atMark(d), y: 20 })), (d) => go(d.mark!, B.FWD | (d.p.x > 160 ? B.JUMP : 0))], 'gad:scanner': [use(B.G1), hitAt(-60, 5)],
  'gad:phase': [use(B.G1, () => ({ x: -150, y: 50, z: YARD.range.z })), (d, n) => ([...d.objects.values()].some((o) => o.phase) ? shoot()(d, n) : use(B.G1, () => ({ x: -150, y: 50, z: YARD.range.z }))(d, n))],
  'gad:pad': [use(B.G1, () => ({ x: 380, y: 64, z: YARD.ledge.z })), (d) => go(d.mark!)],
  'char:vex': [use(B.ABILITY), (d, n) => ({ b: B.RIGHT | tap(B.ABILITY, n, 130), at: d.chest(d.foe1) }), slideRun, use(B.ULT), use(B.ABILITY)],
  'char:mason': [use(B.ABILITY), (d) => { const o = [...d.objects.values()][0]; return go({ x: o.x, z: o.z }, (Math.hypot(o.x - d.p.x, o.z - d.p.z) > 8 ? B.FWD : 0) | (d.tick % 8 < 4 ? B.JUMP : 0)); }, () => ({}), (d, n) => use(B.ULT, (q) => q.chest(q.foe1))(d, n)],
  'char:iris': [use(B.ABILITY, atMark), (d) => ({ at: d.chest(d.foe1) }), use(B.ULT)],
  'char:haze': [use(B.ABILITY, (d) => d.chest(d.foe1)), walk, shoot(), (d, n) => (n < 150 ? use(B.ULT, (q) => q.chest(q.foe1))(d, n) : shoot()(d, n))],
  'char:wisp': [use(B.ABILITY, (d) => d.chest(d.foe1)), use(B.ABILITY), walk, use(B.ULT)],
};
const forGun = (l: Lesson): Play[] => l.steps.map((s) => (/scope/.test(s.say) ? () => ({ b: B.ALT, yaw: -Math.PI / 2 }) : /Bounce/.test(s.say) ? (_d, n) => ({ b: tap(B.FIRE, n), yaw: -Math.PI / 2 - 0.5 }) : l.id === 'gun:blade' ? knife : shoot()));

let bad = 0; const only = process.argv[2];
for (const l of LESSONS) {
  if (only && !l.id.startsWith(only)) continue;
  const play = PLAY[l.id] ?? forGun(l); const d = new Drill(l, { name: 'p', char: 'vex', load: DEFAULT_LOADOUT, seed: 3, send: () => {} }); d.begin();
  assert.equal(play.length, l.steps.length, `${l.id}: a script for every step`);
  let yaw = l.from.yaw ?? 0, pitch = 0, i = -1, n = 0, s = 0, fail = ''; const times: string[] = [];
  while (d.state !== 'end') {
    if (d.i !== i) { if (i >= 0) times.push((n / 64).toFixed(1)); i = d.i; n = 0; } if (d.face !== null) { yaw = d.face; pitch = 0; d.face = null; }
    const m: Move = d.state === 'do' && d.p.alive ? play[i](d, n) : {}, p = d.p;
    if (m.at) { const e = eyePos(p), ty = yawTo(m.at.x - e.x, m.at.z - e.z), tp = pitchTo(m.at.x - e.x, m.at.y - e.y, m.at.z - e.z); yaw += Math.max(-0.12, Math.min(0.12, wrap(ty - yaw))); pitch += Math.max(-0.1, Math.min(0.1, tp - pitch)); } else if (m.yaw !== undefined) { yaw = m.yaw; pitch = 0; }
    d.message(d.me, { t: 'c', c: [{ s: ++s, b: m.b ?? 0, y: yaw - (m.at ? p.punchY : 0), p: pitch - (m.at ? p.punchP : 0), v: d.tick, w: m.w ?? -1 }] }); d.step(); n++;
    if (n > 64 * 40) { fail = `step ${i + 1} "${l.steps[i].say.slice(0, 50)}" at x ${p.x.toFixed(0)} y ${p.y.toFixed(0)} z ${p.z.toFixed(0)}, progress ${d.progress.toFixed(2)}, tries ${d.tries}, note "${d.note}"`; break; }
  }
  if (fail) { bad++; console.log(`FAIL ${l.id} ${fail}`); } else { times.push((n / 64).toFixed(1)); console.log(`ok   lesson ${l.id} (${times.join(' ')} s)`); }
}
// A beginner may stand anywhere in the first lane, and the wall must still go up
if (!only) {
  const d = new Drill(LESSONS.find((l) => l.id === 'basics')!, { name: 'p', char: 'vex', load: DEFAULT_LOADOUT, seed: 3, send: () => {} }); d.begin();
  for (const x of [130, 211, 300]) for (let z = -600; z <= -500; z += 25) for (const yaw of [0, 0.8, -Math.PI / 2, 2.2]) {
    const from = { ...d.p, x, y: 0.05, z, yaw, pitch: -0.3 }, r = checkPlacement(quickSpot(from, d.world, 'snapwall'), { ...d.placeCtx(d.me, false), from });
    assert.ok(r.ok || !/route|way out|trap/.test(r.why), `snap wall at ${x} ${z}: ${r.ok || r.why}`);
  }
}
assert.equal(bad, 0, `${bad} lessons cannot be finished`);
