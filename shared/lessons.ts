// Every lesson. Names, texts, costs and numbers come from the game's own tables, so a balance change needs
// no edit here, and a gadget, weapon or ability without its own lesson still gets a simple one.
import { ABILITY_LESSONS, PASSIVE_LESSONS } from './lessons-characters.ts';
import { GADGET_LESSONS } from './lessons-gadgets.ts';
import { CHARACTERS, CHAR_IDS } from './characters.ts';
import { MOVE, RULES } from './config.ts';
import { EAST, harass, watch, WEST, type Drill, type Lesson, type Spot, type Step } from './drill.ts';
import { GADGETS, GADGET_IDS, type GadgetId } from './gadgets.ts';
import { dist2 } from './math.ts';
import { OBJECTS } from './objects.ts';
import { B, weaponOf } from './player.ts';
import { PRIMARIES, SIDEARMS, WEAPONS, type WeaponDef, type WeaponId } from './weapons.ts';
import { YARD } from './yard.ts';

const Y = YARD, R = Y.range;
/** Walk to a spot. */
export const goTo = (say: string, m: Spot, extra: Partial<Step> = {}): Step => ({ say, start: (d) => { d.mark = m; }, done: (d) => d.near(m), ...extra });
const dead = (d: Drill) => d.killed;

const basics: Lesson = {
  id: 'basics', name: 'First steps', line: 'Move, jump, shoot and use a gadget.', map: Y.id, from: { x: Y.course.start, z: Y.course.z, yaw: 0 },
  steps: [
    { say: 'Move the mouse to look around. Face the gold marker.', touch: 'Drag on the right side of the screen to look around. Face the gold marker.', start: (d) => { d.mark = { x: -620, z: Y.course.z }; }, done: (d) => d.off({ x: -620, y: 50, z: Y.course.z }) < 0.16 },
    goTo('Walk to it with {move}.', { x: -620, z: Y.course.z }),
    { say: 'Hold {sprint} while you run forward to sprint.', touch: 'Push your left thumb all the way up to sprint.', why: 'You cannot shoot while sprinting, and your steps carry further.', start: (d) => { d.mark = { x: -300, z: Y.course.z }; }, tick: (d) => { if (d.p.sprint && d.speed > 200) d.add('ran'); }, done: (d) => Math.min(d.get('ran') / 32, d.near(d.mark!, 60) ? 1 : 0.9) },
    goTo('Jump the wall with {jump}.', { x: -90, z: Y.course.z }),
    goTo('Hold {crouch} and move under the beam.', { x: 180, z: Y.course.z }, { why: 'Crouching is slow, but nobody hears your steps.' }),
    { say: 'Put the crosshair on the target and press {fire}.', start: (d) => d.rivalAt({ x: 560, z: Y.course.z, yaw: WEST }), done: dead },
    { say: 'Now aim for the head. It does far more damage.', done: (d) => d.ev('hit').some((e) => e.head) },
    { say: 'Reload with {reload}.', why: 'Do it behind cover, never in the open.', start: (d) => { d.p.ammo[0] = Math.min(d.p.ammo[0], Math.ceil(weaponOf(d.p).mag / 3)); }, done: (d) => { const w = d.p.weapons[0], n = d.p.ammo[0] / WEAPONS[w].mag; return n >= 1; } },
    { say: 'Switch to your sidearm with {w2}.', why: 'In a fight this is quicker than reloading.', done: (d) => d.p.slot === 1 && d.p.drawT <= 0 },
    { say: `Hold {g1} to see where your ${GADGETS.wall.name} would go. Let go to raise it.`, why: GADGETS.wall.text, start: (d) => d.rivalAt({ x: 560, z: Y.course.z, yaw: WEST }, harass), done: (d) => d.objects.size > 0 },
  ],
};

// ---------- movement ----------
const fast = (d: Drill) => d.speed / d.full;
const opposes = (d: Drill, vx: number, vz: number) => { // is the player pushing against this velocity?
  const p = d.p, f = (d.held(B.FWD) ? 1 : 0) - (d.held(B.BACK) ? 1 : 0), r = (d.held(B.RIGHT) ? 1 : 0) - (d.held(B.LEFT) ? 1 : 0), s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  return (-s * f + c * r) * vx + (-c * f - s * r) * vz < -20;
};
/** Watches for a clean stop: from a run to still, by pushing the other way. */
function stops(d: Drill) {
  const p = d.p; if (fast(d) > 0.8) { d.mem.vx = p.vx; d.mem.vz = p.vz; d.mem.ranAt = d.tick; d.mem.braked = 0; }
  if (d.mem.ranAt && opposes(d, d.get('vx'), d.get('vz'))) d.mem.braked = 1;
  if (d.mem.ranAt && fast(d) < 0.3) { if (d.get('braked') && d.tick - d.mem.ranAt < 20) { d.add('stops'); d.mem.cleanAt = d.tick; } else d.mem.lazyAt = d.tick; d.mem.ranAt = 0; }
}
const aimMeter = (d: Drill) => ({ label: d.steady ? 'Accurate' : 'Too fast to aim', value: Math.min(1, fast(d)), good: d.steady });
const mid = { x: 0, z: Y.hop.z, yaw: EAST };
const stop: Lesson = {
  id: 'stop', name: 'Stop, then shoot', line: 'Stop on the spot, so your first bullet lands.', map: Y.id, from: mid, load: { primary: 'carbine' },
  steps: [
    { say: 'Run sideways with {left} or {right} and shoot at the target without stopping.', why: 'Watch where your bullets go.', start: (d) => d.rivalAt({ x: 520, z: Y.hop.z, yaw: WEST }), tick: (d) => { if (fast(d) > 0.6) d.add('n', d.shots()); }, done: (d) => d.get('n') / 6, meter: aimMeter },
    { say: 'Now run sideways, then tap the opposite direction to stop dead. Do it three times.', why: 'Letting go is slower: you slide on for a moment.', tick: (d) => { const l = d.get('lazyAt'); stops(d); if (d.get('lazyAt') !== l) d.note = 'You let the run fade out. Tap the opposite direction.'; }, done: (d) => d.get('stops') / 3, meter: aimMeter },
    { say: 'Put it together. Run, stop, shoot: hit the target three times this way.', start: (d) => d.rivalAt({ x: 520, z: Y.hop.z, yaw: WEST }), tick: (d) => { stops(d); if (d.ev('hit').length && d.steady && d.tick - d.get('cleanAt') < 45) { d.add('hits'); d.mem.cleanAt = -99; } }, done: (d) => d.get('hits') / 3, meter: aimMeter },
  ],
};
const slideFrom = { x: Y.slide.start, z: Y.slide.z, yaw: EAST };
const slide: Lesson = {
  id: 'slide', name: 'Slide', line: 'Go low without slowing down.', map: Y.id, from: slideFrom, load: { primary: 'smg' },
  steps: [
    { say: 'Sprint at the beam, then press {crouch} to slide under it.', start: (d) => { d.mark = { x: Y.slide.beams[0] + 90, z: Y.slide.z }; }, tick: (d) => { if (d.p.slideT > 0) d.mem.slid = d.tick; if (d.p.x > Y.slide.beams[0] + 30 && d.tick - d.get('slid') > 30) { d.back2(slideFrom); d.retry('That was a crouch. Reach full speed first, then press it late.'); } }, done: (d) => d.p.x > Y.slide.beams[0] + 30 && d.tick - d.get('slid') <= 30 },
    { say: 'Slide again, then {jump} before it ends. You keep the speed.', start: (d) => { d.mark = { x: Y.slide.beams[1] - 100, z: Y.slide.z }; }, tick: (d) => { if (d.p.slideT > 0) d.mem.at = d.tick; }, done: (d) => !d.p.ground && d.p.vy > 100 && d.get('at') > 0 && d.tick - d.get('at') < 3 },
  ],
};
const hopFrom = { x: Y.hop.start, z: Y.hop.z, yaw: EAST };
const hopGoal = () => Math.round(Math.min(MOVE.bhopMaxSpeed * 0.95, MOVE.maxSpeed * MOVE.sprintMul * 1.06));
/** Turns the player round near either end of the lane, so nobody hops into a wall. */
const laneEnd = (d: Drill) => { if (d.p.x > 760 && d.p.vx > 0) { d.back2(hopFrom); d.mem.chain = 0; } };
const hop: Lesson = {
  id: 'hop', name: 'Bunny hop', line: 'Chain jumps, and gain speed in the air.', map: Y.id, from: hopFrom, slot: 2,
  steps: [
    { say: MOVE.autoBhop ? 'Run forward and hold {jump}. Hop four times without touching down in between.' : 'Run forward and press {jump} just as you land. Do it four times in a row.', tick: (d) => { laneEnd(d); const up = !d.p.ground; if (up && !d.get('was')) d.add('chain'); d.mem.was = +up; if (up) d.mem.air = d.tick; else if (d.tick - d.get('air') > 8) d.mem.chain = 0; }, done: (d) => d.get('chain') / 4 },
    { say: 'Keep hopping, but let go of {fwd}. Hold {left} and turn left smoothly, then {right} and turn right.', touch: 'Keep Jump held. Push your left thumb straight left while you turn left smoothly, then straight right while you turn right.', why: 'In the air, forward does nothing. Moving and turning the same way adds speed.', tick: (d) => { laneEnd(d); if (!d.p.ground && d.p.slideT <= 0 && !d.held(B.FWD)) { const g = d.speed - d.get('v'); if (g > 0 && g < 8 && d.get('v') > MOVE.maxSpeed * 0.6) d.add('gain', g); } d.mem.v = d.speed; }, done: (d) => d.get('gain') / 40, meter: (d) => ({ label: `${Math.round(d.speed)} speed`, value: d.speed / MOVE.bhopMaxSpeed, good: d.speed > MOVE.maxSpeed }) },
    { say: 'Swap sides on every hop and get faster than any sprint.', touch: 'Swap sides on every hop and get faster than any sprint.', tick: (d) => { laneEnd(d); if (d.p.slideT > 0) d.mem.slid = d.tick + 200; }, done: (d) => (d.tick < d.get('slid') || d.speed < MOVE.maxSpeed ? 0 : Math.min(1, (d.speed - MOVE.maxSpeed) / (hopGoal() - MOVE.maxSpeed))), meter: (d) => ({ label: `${Math.round(d.speed)} of ${hopGoal()}`, value: d.speed / hopGoal(), good: d.speed >= hopGoal() }) },
  ],
};
const sneakFrom = { x: -420, z: Y.hop.z, yaw: EAST }, guard = { x: 130, z: Y.hop.z, yaw: EAST };
const quiet: Lesson = {
  id: 'quiet', name: 'Stay unheard', line: 'Get behind a rival who is listening.', map: Y.id, from: sneakFrom, slot: 2,
  steps: [
    { say: 'This rival is listening. Hold {crouch} and creep up behind them.', why: 'Walking can be heard from far off, and sprinting from further still.', start: (d) => { d.back2(sneakFrom); d.rivalAt(guard); d.mark = { x: guard.x - 60, z: guard.z }; }, tick: (d) => { if (d.heard) d.retry('They heard you.'); }, done: (d) => d.near(d.mark!, 34) },
    { say: `Strike from behind with {fire}. ${WEAPONS.blade.name}: ${WEAPONS.blade.blurb.toLowerCase()}`, done: dead },
  ],
};

// ---------- fighting ----------
const A = { x: R.start, z: R.z, yaw: EAST };
const spray = (d: Drill, n: number, need: number) => { // counts hits in the first n shots of each spray
  const s = d.shots(); if (s && d.tick - d.get('last') > 26) { d.mem.shots = 0; d.mem.in = 0; } if (s) { d.mem.last = d.tick; d.add('shots', s); if (d.get('shots') <= n && d.ev('hit').length) d.add('in'); }
  if (d.get('shots') > 0 && d.tick - d.get('last') === 26 && d.get('in') < need) d.note = d.get('shots') < n ? `Hold it for ${n} shots.` : `${d.get('in')} of ${n} landed.`;
};
const recoil: Lesson = {
  id: 'recoil', name: 'Control the spray', line: 'Keep automatic fire on the target.', map: Y.id, from: A, load: { primary: 'carbine' },
  steps: [
    { say: 'Hold {fire} and keep still. See how far your aim climbs.', start: (d) => { d.rivalAt({ x: -120, z: R.z, yaw: WEST }); }, tick: (d) => { d.foe1.ps.hp = 999; spray(d, 14, 0); }, done: (d) => d.get('shots') / 14 },
    { say: 'Again, but pull down and follow the line. Land 7 of the first 12 shots.', why: 'Every gun climbs the same way each time, so your hand can learn it.', start: (d) => { d.p.ammo[0] = weaponOf(d.p).mag; }, tick: (d) => { d.foe1.ps.hp = 999; spray(d, 12, 7); }, done: (d) => d.get('in') / 7 },
  ],
};
const cover: Lesson = {
  id: 'cover', name: 'Shoot through cover', line: 'Know what stops a bullet and what does not.', map: Y.id, from: A, load: { primary: 'carbine' },
  steps: [
    { say: `The rival is behind a ${OBJECTS.crate.name.toLowerCase()}. Shoot straight through it.`, why: OBJECTS.crate.text, start: (d) => { d.clear(); d.rivalAt({ x: -60, z: R.z, yaw: WEST }, () => ({ b: B.CROUCH })); d.piece(1, 'crate', -120, R.z); }, done: dead },
    { say: `A ${OBJECTS.wall.name.toLowerCase()} stops this gun. Break it down, or go around.`, why: 'Everything that players place can be destroyed.', start: (d) => { d.clear(); d.rivalAt({ x: -60, z: R.z, yaw: WEST }); d.piece(1, 'wall', -120, R.z); }, done: dead },
  ],
};
const zoneFrom = { x: -210, z: 40, yaw: EAST };
const zone: Lesson = {
  id: 'zone', name: 'Take the zone', line: 'Win a round without a kill.', map: 'kiln', from: { x: -520, z: 0, yaw: EAST }, clock: true, load: { primary: 'smg' },
  steps: [
    { say: `The centre opens with ${RULES.zoneOpensAt} seconds left. Stand in it alone for ${RULES.zoneHold} seconds.`, start: (d) => { d.hold = RULES.zoneOpensAt; d.zone = [0, 0]; d.rivalAt({ x: 730, z: 0, yaw: WEST }); d.mark = { x: 0, z: 0 }; }, done: (d) => (d.won === 0 ? 1 : Math.min(0.99, d.zone[0] / RULES.zoneHold)) },
    { say: 'With both of you inside, nobody scores. Clear them out, then hold it.', start: (d) => { d.back2(zoneFrom); d.zone = [0, 0]; d.rivalAt({ x: 70, z: -20, yaw: WEST }, harass); d.mark = { x: 0, z: 0 }; }, tick: (d) => { if (d.killed) { d.rivalAt({ x: 730, z: 0, yaw: WEST }); } }, done: (d) => (d.won === 0 ? 1 : Math.min(0.99, d.zone[0] / RULES.zoneHold)) },
    { say: 'Time is up. Outside the zone you now lose health. Get in!', start: (d) => { d.hold = 0; d.back2({ x: -500, z: 0, yaw: EAST }); d.rivalAt({ x: 40, z: 0, yaw: WEST }); d.p.hp = 80; d.mark = { x: 0, z: 0 }; }, tick: (d) => { d.zone = [0, 0]; if (d.inZone(d.p)) d.add('in'); d.foe1.ps.hp = 100; }, done: (d) => d.get('in') / 60 },
  ],
};

// ---------- building ----------
const mine = (d: Drill) => [...d.objects.values()].filter((o) => o.owner === 0);
const build: Lesson = {
  id: 'build', name: 'Build your side', line: 'Place, turn and remove cover before a round.', map: 'kiln', from: { x: -500, z: 200, yaw: EAST }, build: true,
  steps: [
    { say: 'Pick a piece with {items}, look at open floor and place it with {place}.', why: 'Green fits. Red does not, and the reason shows above the pieces.', done: (d) => mine(d).length > 0 },
    { say: 'Turn the next piece with {turn}, then place it at a different angle.', done: (d) => { const l = mine(d), a = l[0]?.rot ?? 0; return l.some((o) => (o.rot - a) % 12 !== 0); } },
    { say: 'Now go to the red stripes on the floor and try to build there.', why: 'Stripes keep doors, ramps and the centre open, so nobody can be walled in.', start: (d) => { d.mark = { x: -584, z: 40 }; }, done: (d) => d.ev('deny').length > 0 && dist2(d.p.x, d.p.z, -584, 40) < 330 },
    { say: 'Aim at one of your own pieces and take it back with {remove}. You get the money back.', start: (d) => { if (!mine(d).length) { d.piece(0, 'crate', -420, 240); } }, done: (d) => d.ev('objx').some((e) => !e.broke) },
    { say: 'Done building? Press {ready}. When both players are ready, the round starts early.', why: `Pieces stay for later rounds until someone breaks them. You can have ${RULES.maxObjects} at once.`, done: (d) => d.me.ready },
  ],
};

// ---------- one lesson per weapon ----------
const WEAPON_EXTRA: Partial<Record<WeaponId, (w: WeaponDef) => Step[]>> = {
  ricochet: () => [{ say: 'Bounce a round off a wall. Every bounce makes it hit harder.', start: (d) => { d.back2({ ...A, yaw: EAST - 0.5 }); }, done: (d) => d.ents.some((e) => e.k === 'disc' && e.o === 0 && e.bounces! >= 1) }],
  blade: () => [],
};
function gun(id: WeaponId): Lesson {
  const w = WEAPONS[id], slot = w.slot, at = w.range < 200 ? [] : w.near < 300 ? [130, 200, 260] : w.near < 600 ? [200, 330, 450] : [350, 600, 850], steps: Step[] = [];
  if (w.zoom) steps.push({ say: 'Hold {alt} to look through the scope.', touch: 'Tap {alt} to look through the scope.', why: 'Without it this gun hits nothing past arm’s length.', done: (d) => d.p.scope >= 1 });
  if (!at.length) steps.push({ say: 'Get close and strike with {fire}. From behind it does double damage.', start: (d) => { d.back2(A); d.rivalAt({ x: R.start + 260, z: R.z, yaw: EAST }); }, done: dead });
  at.forEach((q, i) => steps.push({ say: ['Take down the target.', 'Further away now.', 'And once more, at the far end of its range.'][i], why: i === 0 ? w.blurb : undefined, start: (d) => { d.back2(A); d.rivalAt({ x: R.start + q, z: R.z + (i - 1) * 40, yaw: WEST }); }, done: dead }));
  steps.push(...(WEAPON_EXTRA[id]?.(w) ?? []));
  return { id: `gun:${id}`, name: w.name, line: `${w.kind}. ${w.blurb}`, map: Y.id, from: A, slot, load: slot === 0 ? { primary: id } : slot === 1 ? { side: id } : {}, steps };
}

// ---------- gadgets and characters ----------
function gadget(id: GadgetId): Lesson {
  const g = GADGETS[id];
  return { id: `gad:${id}`, name: g.name, line: g.text, map: Y.id, from: A, load: { primary: 'carbine', gad: [id, id === 'smoke' ? 'wall' : 'smoke'] }, ...GADGET_LESSONS[id] ?? { steps: [{ say: `Use it with {g1}. ${g.text}`, start: (d) => d.rivalAt({ x: 100, z: R.z, yaw: WEST }, watch), done: (d) => d.p.gadN[0] < g.charges }] } };
}
function character(id: (typeof CHAR_IDS)[number]): Lesson {
  const c = CHARACTERS[id], own = ABILITY_LESSONS[c.ability.id] ?? [{ say: `Use ${c.ability.name} with {ability}. ${c.ability.text}`, start: (d: Drill) => d.rivalAt({ x: 100, z: R.z, yaw: WEST }, watch), done: (d: Drill) => d.p.abN < c.ability.charges }];
  const passive = Object.keys(c.mods).flatMap((m) => PASSIVE_LESSONS[m]?.(c) ?? []);
  return { id: `char:${id}`, name: c.name, line: `${c.ability.name}. ${c.ability.text}`, map: Y.id, from: A, char: id, load: { primary: 'carbine' }, steps: [...own, ...passive] };
}
const range: Lesson = { id: 'range', name: 'Practice range', line: 'Try any character, weapon or gadget for as long as you like.', map: Y.id, from: A, free: true, steps: [] };

/** The first match is a real one against the easiest bot, with a coach. The client runs it. */
export const FIRST = { id: 'first', name: 'Your first match', line: 'A short match against an easy bot, with tips as you play.' };
export interface Group { id: string; name: string; text: string; lessons: (Lesson | typeof FIRST)[] }
export const GROUPS: Group[] = [
  { id: 'start', name: 'Start here', text: 'Three minutes, then your first match. Everything else can wait.', lessons: [basics, FIRST] },
  { id: 'move', name: 'Movement', text: 'What separates good players from new ones.', lessons: [stop, slide, hop, quiet] },
  { id: 'fight', name: 'Fighting', text: 'Building, bullets and the capture zone.', lessons: [build, zone, recoil, cover] },
  { id: 'char', name: 'Characters', text: 'Each has a passive that is always on and an ability.', lessons: CHAR_IDS.map(character) },
  { id: 'gad', name: 'Gadgets', text: 'You carry two. Learn to use each one and to beat it.', lessons: GADGET_IDS.map(gadget) },
  { id: 'gun', name: 'Weapons', text: 'One primary, one sidearm and the blade.', lessons: [...PRIMARIES, ...SIDEARMS, 'blade' as WeaponId].map(gun) },
];
export const RANGE = range;
export const LESSONS: Lesson[] = GROUPS.flatMap((g) => g.lessons).filter((l): l is Lesson => 'steps' in l);
