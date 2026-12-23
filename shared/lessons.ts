// Every lesson. Names, texts, costs and numbers come from the game's own tables, so a balance change needs
// no edit here, and a gadget, weapon or ability without its own lesson still gets a simple one.
import { ABILITY_LESSONS, PASSIVE_LESSONS, ULTIMATE_LESSONS } from './lessons-characters.ts';
import { GADGET_LESSONS } from './lessons-gadgets.ts';
import { CHARACTERS, CHAR_IDS } from './characters.ts';
import { OPTICS, STOCK } from './attachments.ts';
import { DEFAULT_BUILD, RULES } from './config.ts';
import { EAST, harass, watch, WEST, type Drill, type Lesson, type Spot, type Step } from './drill.ts';
import { GADGETS, GADGET_IDS, type GadgetId } from './gadgets.ts';
import { OBJECTS } from './objects.ts';
import { B, currentSpread, weaponOf } from './player.ts';
import { PRIMARIES, SIDEARMS, WEAPONS, type WeaponDef, type WeaponId } from './weapons.ts';
import { YARD } from './yard.ts';

const Y = YARD, R = Y.range;
/** Walk to a spot. */
export const goTo = (say: string, m: Spot, extra: Partial<Step> = {}): Step => ({ say, start: (d) => { d.mark = m; }, done: (d) => d.near(m), ...extra });
const dead = (d: Drill) => d.killed;
const aimed = (d: Drill) => { if (d.killed && d.p.scope < 0.6) d.retry('Good hit. Now do it while aiming.'); };
const aimedKill = (d: Drill) => d.killed && d.p.scope >= 0.6;

const basics: Lesson = {
  id: 'basics', name: 'First steps', line: 'Move, jump, shoot and use a gadget.', map: Y.id, from: { x: Y.course.start, z: Y.course.z, yaw: EAST + 0.95 },
  steps: [
    { say: 'Move the mouse to look around. Face the gold marker.', touch: 'Drag on the right side of the screen to look around. Face the gold marker.', start: (d) => { d.mark = { x: -620, z: Y.course.z }; }, done: (d) => d.off({ x: -620, y: 50, z: Y.course.z }) < 0.16 },
    goTo('Walk to it with {move}.', { x: -620, z: Y.course.z }),
    { say: 'Hold {sprint} while you run forward to sprint.', touch: 'Push your left thumb all the way up to sprint.', why: 'You cannot shoot while sprinting, and your steps carry further.', start: (d) => { d.mark = { x: -300, z: Y.course.z }; }, tick: (d) => { if (d.p.sprint && d.speed > 200) d.add('ran'); }, done: (d) => Math.min(d.get('ran') / 32, d.near(d.mark!, 60) ? 1 : 0.9) },
    goTo('Climb over the wall with {jump}.', { x: -90, z: Y.course.z }, { why: 'It works on anything up to about waist height.' }),
    goTo('Hold {crouch} and move under the beam.', { x: 180, z: Y.course.z }, { why: 'Crouching is slow, but nobody hears your steps.' }),
    { say: 'Hold {alt} to aim at the target, then press {fire}.', touch: 'Tap {alt} to aim at the target, then press {fire}.', why: 'From the hip most guns shoot wide.', start: (d) => d.rivalAt({ x: 560, z: Y.course.z, yaw: WEST }), tick: aimed, done: aimedKill },
    { say: 'Now aim for the head. It does far more damage.', done: (d) => d.ev('hit').some((e) => e.head) },
    { say: 'Reload with {reload}.', why: 'Do it behind cover, never in the open.', start: (d) => { d.p.ammo[0] = Math.min(d.p.ammo[0], Math.ceil(weaponOf(d.p).mag / 3)); }, done: (d) => { const w = d.p.weapons[0], n = d.p.ammo[0] / WEAPONS[w].mag; return n >= 1; } },
    { say: 'Switch to your sidearm with {w2}.', why: 'In a fight this is quicker than reloading.', done: (d) => d.p.slot === 1 && d.p.drawT <= 0 },
    { say: `Hold {g1} to see where your ${GADGETS.wall.name} would go. Let go to raise it.`, why: GADGETS.wall.text, start: (d) => d.rivalAt({ x: 560, z: Y.course.z, yaw: WEST }, harass), done: (d) => d.objects.size > 0 },
  ],
};

// ---------- movement ----------
const slideFrom = { x: Y.slide.start, z: Y.slide.z, yaw: EAST };
const slide: Lesson = {
  id: 'slide', name: 'Slide', line: 'Go low without slowing down.', map: Y.id, from: slideFrom, load: { primary: 'smg' },
  steps: [
    { say: 'Sprint at the beam, then press {crouch} to slide under it.', start: (d) => { d.mark = { x: Y.slide.beams[0] + 90, z: Y.slide.z }; }, tick: (d) => { if (d.p.slideT > 0) d.mem.slid = d.tick; if (d.p.x > Y.slide.beams[0] + 30 && d.tick - d.get('slid') > 30) { d.back2(slideFrom); d.retry('That was a crouch. Reach full speed first, then press it late.'); } }, done: (d) => d.p.x > Y.slide.beams[0] + 30 && d.tick - d.get('slid') <= 30 },
    { say: 'Slide again, and shoot the target as soon as you are through.', why: 'You cannot aim during a slide, so use it to reach cover or to surprise someone close.', start: (d) => { d.back2(slideFrom); d.mark = { x: Y.slide.beams[0] + 90, z: Y.slide.z }; d.rivalAt({ x: Y.slide.beams[0] + 300, z: Y.slide.z, yaw: WEST }); }, tick: (d) => { if (d.p.slideT > 0) d.mem.at = d.tick; if (d.killed && !(d.get('at') && d.tick - d.get('at') < 130)) { d.back2(slideFrom); d.retry('Slide first, then shoot within two seconds.'); } }, done: (d) => d.killed && d.get('at') > 0 && d.tick - d.get('at') < 130 },
  ],
};
const sneakFrom = { x: -420, z: Y.hop.z, yaw: EAST }, guard = { x: 130, z: Y.hop.z, yaw: EAST };
const quiet: Lesson = {
  id: 'quiet', name: 'Stay unheard', line: 'Get behind a rival who is listening.', map: Y.id, from: sneakFrom, slot: 2,
  steps: [
    { say: 'This rival is listening. Hold {walk} to walk quietly, and get right behind them.', touch: 'This rival is listening. Push your left thumb only halfway to walk quietly, and get right behind them.', why: 'Running can be heard from far off, and sprinting from further still. Crouching is silent too, but slower.', start: (d) => { d.back2(sneakFrom); d.rivalAt(guard); d.mark = { x: guard.x - 60, z: guard.z }; }, tick: (d) => { if (d.heard) d.retry('They heard you.'); }, done: (d) => d.near(d.mark!, 34) },
    { say: `Strike from behind with {fire}. ${WEAPONS.blade.name}: ${WEAPONS.blade.blurb.toLowerCase()}`, done: dead },
  ],
};

// ---------- building ----------
const mine = (d: Drill) => [...d.objects.values()].filter((o) => o.owner === 0);
const build: Lesson = {
  id: 'build', name: 'Build your side', line: 'Put up cover before a round, seen from above.', map: 'kiln', from: { x: -400, z: 0, yaw: EAST }, build: true,
  steps: [
    { say: 'Pick a piece, then click the floor of your half to place it.', touch: 'Drag a piece onto your half, then tap {place}.', why: 'Hatched floor has to stay open, so nobody gets walled in.', done: (d) => mine(d).length > 0 },
    { say: 'Place another one, turned with {turn} or the mouse wheel.', touch: 'Drag out another, tap {turn}, then {place}.', done: (d) => { const l = mine(d); return l.some((o) => (o.rot - l[0].rot) % 12 !== 0); } },
    { say: 'Take one back: point at it and press {remove}.', touch: 'Take one back: tap it, then tap {remove}.', why: `You get all of its money back. The ${RULES.budget} covers everything you have standing.`, start: (d) => { d.mem.had = mine(d).length; }, done: (d) => { const n = mine(d).length, had = d.get('had'); d.mem.had = n; return n < had; } },
    { say: 'All set? Press {ready}.', touch: 'All set? Tap {ready}.', why: `You can have ${RULES.maxObjects} pieces, and they stay up until somebody breaks them. You build again every ${DEFAULT_BUILD} rounds, unless you change it in the menu.`, done: (d) => d.me.ready },
  ],
};

// ---------- fighting ----------
const A = { x: R.start, z: R.z, yaw: EAST };
const spray = (d: Drill, n: number, need: number) => { // counts hits in the first n shots of each spray
  const s = d.shots(); if (s && d.tick - d.get('last') > 26) { d.mem.shots = 0; d.mem.in = 0; } if (s) { d.mem.last = d.tick; d.add('shots', s); if (d.get('shots') <= n && d.ev('hit').length) d.add('in'); }
  if (d.get('shots') > 0 && d.tick - d.get('last') === 26 && d.get('in') < need) d.note = d.get('shots') < n ? `Hold it for ${n} shots.` : `${d.get('in')} of ${n} landed.`;
};
const hipMeter = (d: Drill) => ({ label: d.p.scope < 0.6 ? 'From the hip' : d.steady ? 'Accurate' : 'Stand still', value: 1 - Math.min(1, currentSpread(d.p) / 0.05), good: d.p.scope >= 0.6 && d.steady });
const aim: Lesson = {
  id: 'aim', name: 'Aim, then shoot', line: 'Get your gun up and make the first bullet count.', map: Y.id, from: A, load: { primary: 'carbine' },
  steps: [
    { say: 'Shoot six times without aiming. See how wide the bullets go.', start: (d) => d.rivalAt({ x: 60, z: R.z, yaw: WEST }), tick: (d) => { d.foe1.ps.hp = 999; if (d.p.scope < 0.3) d.add('n', d.shots()); }, done: (d) => d.get('n') / 6, meter: hipMeter },
    { say: 'Now stand still, hold {alt} to aim, and land four hits.', touch: 'Now stand still, tap {alt} to aim, and land four hits.', why: 'Aim first, stand still second. Crouching helps a little too.', tick: (d) => { d.foe1.ps.hp = 999; if (d.p.scope >= 0.6 && d.steady) d.add('n', d.ev('hit').length); }, done: (d) => d.get('n') / 4, meter: hipMeter },
    { say: 'Sprint to the marker, then take down the target.', why: 'After a sprint the gun needs a moment to come up. Slow down before the corner, not after it.', start: (d) => { d.back2(A); d.mark = { x: R.start + 260, z: R.z }; d.rivalAt({ x: 160, z: R.z + 60, yaw: WEST }); }, tick: (d) => { if (d.p.sprintT > 0.5) d.mem.ran = d.tick; if (d.killed && !(d.get('ran') && d.tick - d.get('ran') < 200)) { d.back2(A); d.retry('Sprint first, then shoot soon after you stop.'); } }, done: (d) => d.killed && d.get('ran') > 0 && d.tick - d.get('ran') < 200 },
  ],
};
const corner = { x: Y.screen.x - 34, z: Y.screen.z1 - 9 };
const lean: Lesson = {
  id: 'lean', name: 'Lean around a corner', line: 'See and shoot while most of you stays hidden.', map: Y.id, from: { x: corner.x - 130, z: corner.z - 60, yaw: EAST }, load: { primary: 'carbine' },
  steps: [
    goTo('Walk up to the edge of the wall, on the marker.', corner),
    { say: 'Face past the wall and hold {leanR} to lean out.', touch: 'Face past the wall and tap {leanR} to lean out.', why: 'You see around the corner, and only your head and gun show.', start: (d) => { d.back2({ ...corner, yaw: EAST }); d.rivalAt({ x: 560, z: Y.screen.z1 + 60, yaw: WEST }); }, done: (d) => (d.p.lean > 0.9 ? d.add('n') : d.get('n')) / 30 },
    { say: 'Shoot the rival while you lean. Aim with {alt}.', why: 'There is a key for the other side too. Pick the one that keeps the wall in front of you.', tick: (d) => { if (d.killed && d.p.lean < 0.6) d.retry('Good hit. Now do it while leaning.'); }, done: (d) => d.killed && d.p.lean >= 0.6 },
  ],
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
    { say: `The rival is behind a ${OBJECTS.crate.name.toLowerCase()}. Shoot straight through it.`, why: 'Wood and cell bars let bullets through. Concrete does not.', start: (d) => { d.clear(); d.rivalAt({ x: -60, z: R.z, yaw: WEST }, () => ({ b: B.CROUCH })); d.piece(1, 'crate', -120, R.z); }, done: dead },
    { say: `A ${OBJECTS.wall.name.toLowerCase()} stops this gun. Break it down, or go around.`, why: 'Everything that players place can be destroyed.', start: (d) => { d.clear(); d.rivalAt({ x: -60, z: R.z, yaw: WEST }); d.piece(1, 'wall', -120, R.z); }, done: dead },
    { say: `The rival stands by a ${OBJECTS.drum.name.toLowerCase()}. Shoot the drum.`, why: OBJECTS.drum.text, start: (d) => { d.clear(); d.rivalAt({ x: -40, z: R.z, yaw: WEST }); d.piece(1, 'drum', -90, R.z + 50); }, done: (d) => d.ev('objx').some((e) => e.broke) },
  ],
};
const parts: Lesson = {
  id: 'parts', name: 'Sights and barrels', line: 'Aim down a sight, and fit parts to your gun.', map: Y.id, from: A, load: { primary: 'carbine', fit: { primary: ['dot', 'std'], side: STOCK } },
  steps: [
    { say: 'This gun has a sight fitted. Hold {alt} to aim down it.', touch: 'This gun has a sight fitted. Tap {alt} to aim down it.', why: OPTICS.dot.text, done: (d) => d.p.scope >= 1 },
    { say: 'Take down the far target while you aim down the sight.', why: 'You choose sights and barrels under each weapon in the loadout. Every part gives something and costs something.', start: (d) => d.rivalAt({ x: R.start + 700, z: R.z, yaw: WEST }), tick: (d) => { if (d.killed && d.p.scope < 0.9) d.retry('Good hit. Now do it through the sight.'); }, done: (d) => d.killed && d.p.scope >= 0.9 },
  ],
};
const zoneFrom = { x: -300, z: 60, yaw: EAST };
const zone: Lesson = {
  id: 'zone', name: 'Take the zone', line: 'Win a round without a kill.', map: 'kiln', from: zoneFrom, clock: true, load: { primary: 'smg' },
  steps: [
    { say: `The centre opens with ${RULES.zoneOpensAt} seconds left. Stand in it alone for ${RULES.zoneHold} seconds.`, start: (d) => { d.hold = RULES.zoneOpensAt; d.zone = [0, 0]; d.rivalAt({ x: 730, z: 0, yaw: WEST }); d.mark = { x: 0, z: 0 }; }, done: (d) => (d.won === 0 ? 1 : Math.min(0.99, d.zone[0] / RULES.zoneHold)) },
    { say: 'With both of you inside, nobody scores. Clear them out, then hold it.', start: (d) => { d.back2(zoneFrom); d.zone = [0, 0]; d.rivalAt({ x: 70, z: -20, yaw: WEST }, harass); d.mark = { x: 0, z: 0 }; }, tick: (d) => { if (d.killed) { d.rivalAt({ x: 730, z: 0, yaw: WEST }); } }, done: (d) => (d.won === 0 ? 1 : Math.min(0.99, d.zone[0] / RULES.zoneHold)) },
    { say: 'Time is up. Outside the zone you now lose health. Get in!', start: (d) => { d.hold = 0; d.back2(zoneFrom); d.rivalAt({ x: 40, z: 0, yaw: WEST }); d.p.hp = 80; d.mark = { x: 0, z: 0 }; }, tick: (d) => { d.zone = [0, 0]; if (d.inZone(d.p)) d.add('in'); d.foe1.ps.hp = 100; }, done: (d) => d.get('in') / 60 },
  ],
};

// ---------- one lesson per weapon ----------
const WEAPON_EXTRA: Partial<Record<WeaponId, (w: WeaponDef) => Step[]>> = {
  ricochet: () => [{ say: 'Bounce a round off a wall. It can reach a rival around a corner.', start: (d) => { d.back2({ ...A, yaw: EAST - 0.5 }); }, done: (d) => d.ents.some((e) => e.k === 'disc' && e.o === 0 && e.bounces! >= 1) }],
  blade: () => [],
};
function gun(id: WeaponId): Lesson {
  const w = WEAPONS[id], slot = w.slot, at = w.range < 200 ? [] : w.near < 300 ? [130, 200, 260] : w.near < 600 ? [200, 330, 450] : [350, 600, 850], steps: Step[] = [];
  if (w.sight === 'tube') steps.push({ say: 'Hold {alt} to look through the scope.', touch: 'Tap {alt} to look through the scope.', why: 'Without it this gun hits nothing past arm’s length.', done: (d) => d.p.scope >= 1 });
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
  const u = c.ultimate, ult = (ULTIMATE_LESSONS[id]?.(c) ?? [{ say: `Use ${u.name} with {ult}. ${u.text}`, done: (d: Drill) => d.p.ultT > 0 }]);
  return { id: `char:${id}`, name: c.name, line: `${c.ability.name}. ${c.ability.text}`, map: Y.id, from: A, char: id, ult: true, load: { primary: 'carbine' }, steps: [...own, ...passive, ...ult] };
}
const range: Lesson = { id: 'range', name: 'Practice range', line: 'Try any character, weapon or gadget for as long as you like.', map: Y.id, from: A, free: true, steps: [] };

/** The first match is a real one against the easiest bot, with a coach. The client runs it. */
export const FIRST = { id: 'first', name: 'Your first match', line: 'A short match against an easy bot, with tips as you play.' };
export interface Group { id: string; name: string; text: string; lessons: (Lesson | typeof FIRST)[] }
export const GROUPS: Group[] = [
  { id: 'start', name: 'Start here', text: 'Three minutes, then your first match. Everything else can wait.', lessons: [basics, FIRST] },
  { id: 'move', name: 'Movement', text: 'What separates good players from new ones.', lessons: [slide, quiet] },
  { id: 'fight', name: 'Fighting', text: 'Building, bullets and the capture zone.', lessons: [build, aim, lean, zone, recoil, cover, parts] },
  { id: 'char', name: 'Characters', text: 'Each has a passive that is always on, an ability and an ultimate.', lessons: CHAR_IDS.map(character) },
  { id: 'gad', name: 'Gadgets', text: 'You carry two. Learn to use each one and to beat it.', lessons: GADGET_IDS.map(gadget) },
  { id: 'gun', name: 'Weapons', text: 'One primary, one sidearm and the blade.', lessons: [...PRIMARIES, ...SIDEARMS, 'blade' as WeaponId].map(gun) },
];
export const RANGE = range;
export const LESSONS: Lesson[] = GROUPS.flatMap((g) => g.lessons).filter((l): l is Lesson => 'steps' in l);
