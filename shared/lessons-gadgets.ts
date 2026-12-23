// One short lesson per gadget: use it for what it is good at, then beat it.
import { EAST, harass, pace, watch, WEST, type Drill, type Lesson } from './drill.ts';
import { BREACH_R, GADGETS as G, SMOKE_R, type GadgetId } from './gadgets.ts';
import { dist2 } from './math.ts';
import { YARD } from './yard.ts';

const Z = YARD.range.z, A = { x: YARD.range.start, z: Z, yaw: EAST }, L = YARD.ledge;
const below = { x: 60, z: L.z, yaw: EAST }, top = { x: 380, z: L.z, y: L.h };
const onTop = (d: Drill) => d.p.ground && d.p.y > L.h - 6;
type Def = Pick<Lesson, 'steps'> & Partial<Lesson>;

export const GADGET_LESSONS: Partial<Record<GadgetId, Def>> = {
  wall: { steps: [
    { say: 'You are under fire. Hold {g1} to aim the wall, and let go to raise it between you.', start: (d) => d.rivalAt({ x: 100, z: Z, yaw: WEST }, harass), done: (d) => [...d.objects.values()].some((o) => o.owner === 0) && !d.exposed },
    { say: 'Now the rival has one. Shoot it down.', why: `Counter: ${G.wall.counter}`, start: (d) => { d.clear(); d.back2(A); d.rivalAt({ x: -90, z: Z, yaw: WEST }); d.piece(1, 'snapwall', -160, Z); }, done: (d) => d.ev('objx').some((e) => e.broke) },
  ] },
  smoke: { steps: [
    { say: 'Aim at the gold marker, then press and release {g1} to throw smoke there.', why: G.smoke.text, start: (d) => { d.mark = { x: -100, z: Z }; d.rivalAt({ x: 300, z: Z, yaw: WEST }, watch); }, done: (d) => d.ents.some((e) => e.k === 'smoke' && e.o === 0 && e.clock > 0.4 && dist2(e.x, e.z, -100, Z) < SMOKE_R * 1.8) },
    { say: 'The rival is hiding in smoke. Shoot into it.', why: `Counter: ${G.smoke.counter}`, start: (d) => { d.clear(); d.back2(A); d.rivalAt({ x: -120, z: Z, yaw: WEST }); d.gadget('smoke', -120, Z, 50); }, done: (d) => d.killed },
  ] },
  breach: { steps: [
    { say: 'Throw a charge at the rival’s cover with {g1}. It sticks, beeps and clears everything close by.', start: (d) => { d.clear(); d.piece(1, 'wall', -120, Z); d.piece(1, 'crate', -90, Z + 86); d.piece(1, 'barrier', -80, Z - 70); d.mark = { x: -130, z: Z }; }, tick: (d) => { if (d.ev('fx').some((e) => e.n === 'boom') && d.objects.size) d.note = `${d.objects.size} left. Throw another.`; }, done: (d) => d.objects.size === 0 },
    { say: 'A charge is on your wall. Shoot it before it blows.', why: `Counter: ${G.breach.counter} This one has a slow fuse.`, start: (d) => { d.clear(); d.back2(A); d.rivalAt(null); d.piece(0, 'pillar', -220, Z); d.gadget('breach', -240, Z, 60, 9); }, tick: (d) => { if (d.ev('fx').some((e) => e.n === 'boom')) d.retry('It blew. Aim at the blinking charge and shoot it.'); }, done: (d) => !d.has('breach', 1) && d.t > 0.2 && dist2(d.p.x, d.p.z, -240, Z) > BREACH_R * 0.5 },
  ] },
  decoy: { steps: [
    { say: 'Send out a double with {g1}, then shoot the rival while they look at it.', start: (d) => { d.back2(A); d.rivalAt({ x: 0, z: Z - 60, yaw: WEST }, harass); }, tick: (d) => { if (d.has('decoy')) d.mem.used = 1; if (d.killed && !d.get('used')) d.retry('Good shot, but send the double first.'); }, done: (d) => d.killed && d.get('used') > 0 },
    { say: 'One of these is fake and never leaves bullet marks. One hit pops it: find it.', why: `Counter: ${G.decoy.counter}`, start: (d) => { d.clear(); d.back2(A); d.rivalAt({ x: 60, z: Z - 70, yaw: WEST }); d.decoy(); d.rivalAt({ x: 60, z: Z + 60, yaw: WEST }, harass); }, tick: (d) => { if (!d.has('decoy', 1) && !d.ev('hit').length) d.retry('It ran out of time. Here is another.'); }, done: (d) => d.ev('hit').some((e) => e.decoy) },
  ] },
  sensor: { from: { x: -140, z: Z, yaw: EAST }, steps: [
    { say: 'Someone is running about behind that screen. Throw a sensor to the gold marker with {g1}.', why: G.sensor.text, start: (d) => { d.mark = { x: 270, z: Z }; d.rivalAt({ x: 300, z: 250, yaw: EAST }, pace({ x: 290, z: 180 }, { x: 290, z: 330 })); }, done: (d) => d.tick < d.foe1.revealed },
    { say: 'Now the rival’s sensor watches this lane. Crouch past it to the marker, or shoot it.', why: `Counter: ${G.sensor.counter}`, start: (d) => { d.clear(); d.back2({ ...A, x: -480 }); d.rivalAt(null); d.gadget('sensor', -60, Z, 3); d.mark = { x: 330, z: Z }; }, tick: (d) => { if (d.tick < d.me.revealed) { d.me.revealed = 0; d.retry('It saw you moving fast.'); } }, done: (d) => d.near(d.mark!, 60) || !d.has('sensor', 1) },
  ] },
  beacon: { steps: [
    { say: 'Plant the beacon here with {g1}.', done: (d) => !!d.has('beacon') },
    { say: 'Go to the gold marker.', start: (d) => { const b = d.has('beacon'); d.mem.x = b?.x ?? A.x; d.mark = { x: -120, z: Z }; }, tick: (d) => { const b = d.has('beacon'); if (b) b.t = 15; }, done: (d) => d.near(d.mark!) },
    { say: 'Press {g1} again to jump back.', why: 'Peek, shoot, and be gone before the answer.', tick: (d) => { const b = d.has('beacon'); if (b) b.t = Math.max(b.t, 8); }, done: (d) => d.ev('fx').some((e) => e.n === 'tele' && e.p === 0) },
    { say: 'The rival left a beacon. Shoot it, and they cannot come back.', why: `Counter: ${G.beacon.counter}`, start: (d) => { d.back2(A); d.ents = []; d.gadget('beacon', -160, Z); d.mark = { x: -160, z: Z }; }, done: (d) => !d.has('beacon', 1) },
  ] },
  gravity: { from: below, steps: [
    { say: 'That ledge is too high to jump. Throw the well at its foot with {g1}.', start: (d) => { d.mark = { x: L.x0 - 50, z: L.z }; }, done: (d) => { const g = d.has('gravity'); return !!g && dist2(g.x, g.z, L.x0 - 50, L.z) < 120; } },
    { say: 'Gravity is weak inside. Jump up onto the ledge.', why: `Counter: ${G.gravity.counter}`, start: (d) => { d.mark = top; }, tick: (d) => { const g = d.has('gravity'); if (g) g.t = 8; }, done: onTop },
  ] },
  scanner: { steps: [
    { say: 'The rival has hidden gadgets here. Sweep the yard with {g1}.', why: G.scanner.text, start: (d) => { d.gadget('sensor', 130, 300, 60); d.gadget('beacon', -60, Z); d.gadget('sensor', 60, 535, 40); }, done: (d) => d.ev('fx').some((e) => e.n === 'scan' && e.p === 0) },
    { say: 'Now you can see them. Shoot the beacon at the marker.', why: `Counter: ${G.scanner.counter}`, start: (d) => { d.mark = { x: -60, z: Z }; }, tick: (d) => { d.me.scan = Math.max(d.me.scan ?? 0, d.tick + 30); }, done: (d) => !d.has('beacon', 1) },
  ] },
  phase: { steps: [
    { say: 'A rival stands behind this wall. Aim at the wall and press {g1}.', why: G.phase.text, start: (d) => { d.clear(); d.back2({ ...A, x: -380 }); d.rivalAt({ x: -60, z: Z, yaw: WEST }); d.piece(1, 'wall', -150, Z); }, done: (d) => [...d.objects.values()].some((o) => o.phase > 0) },
    { say: 'It is open. Shoot through before it closes!', why: `Counter: ${G.phase.counter}`, tick: (d) => { if (![...d.objects.values()].some((o) => o.phase > 0) && !d.note) d.note = 'It closed. Open it again.'; }, done: (d) => d.killed },
  ] },
  pad: { from: below, steps: [
    { say: 'Face the ledge and put the pad down in front of you with {g1}.', start: (d) => { d.mark = { x: 130, z: L.z }; }, done: (d) => !!d.has('pad') },
    { say: 'Run onto it and land on the ledge.', why: `Counter: ${G.pad.counter}`, start: (d) => { d.mark = top; }, tick: (d) => { const p = d.has('pad'); if (p) p.t = 25; if (d.p.ground && d.p.x > L.x0 && d.p.y < 10) { d.ents = []; d.back2(below); d.note = 'Missed it. Put the pad a little closer to the ledge.'; } }, done: onTop },
  ] },
};
