// What makes each character different, by ability and by passive. Keyed by ability id and modifier name, so
// a character that gets a new ability falls back to the simple lesson until one is written here.
import type { CharDef, CharId } from './characters.ts';
import { MOVE, RULES } from './config.ts';
import { EAST, harass, pace, WEST, type Drill, type Step } from './drill.ts';
import { ultOn } from './player.ts';
import { YARD } from './yard.ts';

const Z = YARD.range.z, A = { x: YARD.range.start, z: Z, yaw: EAST }, hide = pace({ x: 290, z: 180 }, { x: 290, z: 330 }), hidden = { x: 290, z: 200, yaw: EAST };

export const ABILITY_LESSONS: Record<string, Step[]> = {
  dash: [
    { say: 'Burst with {ability}. You go the way you are moving.', done: (d) => d.p.dashT > 0 },
    { say: 'Use it to cross the rival’s view: Burst sideways while they shoot.', why: 'Keeps part of its speed, so jump or slide out of it.', start: (d) => { d.back2(A); d.rivalAt({ x: 0, z: Z, yaw: WEST }, harass); }, done: (d) => d.p.dashT > 0 && Math.abs(d.p.dashZ) > 0.6 },
  ],
  fabricate: [
    { say: 'Hold {ability} to aim a crate, and let go to raise it.', start: (d) => { d.clear(); }, done: (d) => d.objects.size > 0 },
    { say: 'Climb onto your crate with {jump}.', why: 'Use it as cover, or to look over a wall. It stays until someone breaks it.', done: (d) => d.p.ground && d.p.y > 40 },
  ],
  pulse: [
    { say: 'Someone is behind that screen. Fire a dart at the gold marker with {ability}.', why: 'It only reveals what it can see, so put it past the corner.', start: (d) => { d.back2({ ...A, x: -140 }); d.mark = { x: 270, z: Z }; d.rivalAt(hidden, hide); }, done: (d) => d.tick < d.foe1.revealed },
  ],
  veil: [
    { say: 'The rival is watching you. Aim at them and draw smoke across with {ability}.', start: (d) => { d.back2(A); d.rivalAt({ x: 100, z: Z, yaw: WEST }, harass); }, done: (d) => !d.exposed },
    { say: 'Cross to the marker while it holds.', start: (d) => { d.mark = { x: -240, z: Z + 60 }; }, done: (d) => d.near(d.mark!, 60) },
  ],
  swap: [
    { say: 'Send your double ahead with {ability}.', start: (d) => { d.back2(A); d.rivalAt({ x: 250, z: Z, yaw: WEST }, harass); }, done: (d) => !!d.has('double') },
    { say: 'Press {ability} again to trade places with it.', tick: (d) => { if (!d.has('double') && !d.ev('fx').some((e) => e.n === 'tele')) d.note = 'It faded. Send another and press again.'; }, done: (d) => d.ev('fx').some((e) => e.n === 'tele' && e.p === 0) },
  ],
};

export const PASSIVE_LESSONS: Record<string, (c: CharDef) => Step[]> = {
  smokeSight: (c) => [{ say: 'The rival stands in smoke, but you can see them. Shoot them.', why: `${c.passive.name}: ${c.passive.text}`, start: (d) => { d.clear(); d.back2({ ...A, x: -220 }); d.rivalAt({ x: -80, z: Z, yaw: EAST }); for (const x of [-130, -60]) d.gadget('smoke', x, Z, 50); }, done: (d) => d.killed }],
  slideCd: (c) => [{ say: 'Sprint and slide with {crouch}, then slide again straight away.', why: `${c.passive.name}: ${c.passive.text}`, start: (d) => { d.back2({ x: -840, z: Z, yaw: EAST }); d.rivalAt(null); d.mem.slides = 0; }, tick: (d) => { const on = d.p.slideT > 0; if (on && !d.get('on')) { d.mem.slides = d.t - (d.mem.at ?? -9) < MOVE.slideCooldown ? 2 : 1; d.mem.at = d.t; } d.mem.on = +on; }, done: (d) => d.get('slides') / 2 }],
  budget: (c) => [{ say: 'A rival shoots at your crates. Watch them hold.', why: `${c.passive.name}: ${c.passive.text}`, start: (d) => { d.clear(); d.back2(A); d.piece(0, 'crate', A.x + 130, Z); d.piece(0, 'crate', A.x + 130, Z + 56); d.rivalAt({ x: 60, z: Z, yaw: WEST }, harass); }, done: (d) => d.t / 5 }],
  hearing: (c) => [{ say: 'Loud steps show as ripples through walls. Keep your crosshair on the rival behind the screen.', why: `${c.passive.name}: ${c.passive.text}`, start: (d) => { d.back2({ x: -80, z: 240, yaw: EAST }); d.rivalAt(hidden, hide); }, tick: (d) => { if (d.off(d.chest(d.foe1)) < 0.14) d.add('on'); }, done: (d) => d.get('on') / 64 }],
  stepRange: (c) => [{ say: 'Walk up behind this rival without sprinting. Your steps barely carry.', why: `${c.passive.name}: ${c.passive.text}`, start: (d) => { d.clear(); d.back2(A); d.rivalAt({ x: 100, z: Z, yaw: EAST }); d.mark = { x: -200, z: Z }; }, tick: (d) => { if (d.heard) d.retry('They heard you. Walk, do not sprint.'); }, done: (d) => d.near(d.mark!, 40) }],
};

/** The second line of every ultimate lesson: how to beat it when a rival uses it. */
const beat = (c: CharDef) => `If a rival uses it: ${c.ultimate.counter}`;
export const ULTIMATE_LESSONS: Partial<Record<CharId, (c: CharDef) => Step[]>> = {
  vex: (c) => [
    { say: `Your ultimate is ${c.ultimate.name}. Start it with {ult}.`, why: `It is ready after ${RULES.ultRounds} rounds, win or lose. A loud warning comes first, for both of you.`, start: (d) => { d.clear(); d.back2(A); d.rivalAt(null); }, done: (d) => ultOn(d.p) },
    { say: `${c.ability.name} twice with {ability} before it ends.`, why: beat(c), tick: (d) => { const on = d.p.dashT > 0; if (on && !d.get('on')) d.add('n'); d.mem.on = +on; if (d.p.ultT <= 0 && !d.note) { d.mem.n = 0; d.note = 'It ran out. Start it again with your ultimate key.'; } }, done: (d) => (d.p.ultT > 0 ? d.get('n') / 2 : 0) },
  ],
  mason: (c) => [{ say: `Your ultimate is ${c.ultimate.name}. Face the rival and use {ult}.`, why: beat(c), start: (d) => { d.clear(); d.back2(A); d.rivalAt({ x: 60, z: Z, yaw: WEST }, harass); }, done: (d) => [...d.objects.values()].some((o) => o.owner === 0 && o.until > 0) && !d.exposed }],
  iris: (c) => [{ say: `Your ultimate is ${c.ultimate.name}. Use {ult} to find the rival behind the screen.`, why: beat(c), start: (d) => { d.clear(); d.back2(A); d.rivalAt(hidden, hide); }, done: (d) => ultOn(d.p) && d.tick < d.foe1.revealed }],
  haze: (c) => [{ say: `Your ultimate is ${c.ultimate.name}. Face the rival and use {ult}, then shoot them through the smoke.`, why: beat(c), start: (d) => { d.clear(); d.back2(A); d.rivalAt({ x: -170, z: Z, yaw: WEST }); }, tick: (d) => { if (ultOn(d.p)) d.mem.on = 1; if (d.killed && !d.get('on')) d.retry(`Good shot. Now with ${c.ultimate.name}.`); }, done: (d) => d.killed && d.get('on') > 0 }],
  wisp: (c) => [{ say: `Your ultimate is ${c.ultimate.name}. Use {ult} in front of the rival.`, why: beat(c), start: (d) => { d.clear(); d.back2(A); d.rivalAt({ x: 100, z: Z, yaw: WEST }, harass); }, done: (d) => d.ents.filter((e) => e.o === 0 && e.k === 'decoy').length >= 3 }],
};
