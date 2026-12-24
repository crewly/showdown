// Checks on the rules that make the game fair. Run with: npm test
import assert from 'node:assert/strict';
import { DT, FEELS, HULL, MOVE, RULES } from '../shared/config.ts';
import { applyMove } from '../shared/attachments.ts';
import { CHARACTERS, type CharId } from '../shared/characters.ts';
import { DEFAULT_LOADOUT, Match } from '../shared/match.ts';
import { Draft, MAPS, MAP_IDS, worldFor } from '../shared/maps.ts';
import { rng } from '../shared/math.ts';
import { LAYERS, Nav } from '../shared/nav.ts';
import { brushesFor, BUILD_KINDS, DRUM, OBJECTS, SPAN } from '../shared/objects.ts';
import { applyKick, B, clonePlayer, newOut, newPlayer, stepPlayer, type Cmd, type PState, type StepEnv } from '../shared/player.ts';
import { checkPlacement } from '../shared/placement.ts';
import { snapPlacement } from '../shared/snap.ts';
import { boxBrush, World } from '../shared/world.ts';

const flat = () => { const w = new World(); w.statics = [boxBrush(0, -16, 0, 20000, 16, 20000)]; return w; };
const env = (world: World, armed = false): StepEnv => ({ world, fields: [], others: [], armed, frozen: false });
const cmd = (s: number, b: number, y = 0): Cmd => ({ s, b, y, p: 0, v: 0, w: -1 });
const fresh = () => { const p = newPlayer('vex', 'carbine', 'revolver', ['wall', 'smoke']); p.slot = 2; p.y = 0.05; return p; };
const speed = (p: PState) => Math.hypot(p.vx, p.vz);
const run = (p: PState, e: StepEnv, n: number, f: (i: number) => [number, number?]) => { const o = newOut(); let jumps = 0; for (let i = 0; i < n; i++) { const [b, y] = f(i); o.jumped = false; stepPlayer(p, cmd(i, b, y ?? 0), e, o); if (o.jumped) jumps++; } return jumps; };
const test = (name: string, f: () => void) => { const t = performance.now(); f(); console.log(`ok   ${name} (${Math.round(performance.now() - t)} ms)`); };

// The first version's movement stays selectable, so its rules stay checked
applyMove(FEELS.arena);
test('running reaches full speed quickly and stops quickly', () => {
  const p = fresh(), e = env(flat()); let t = 0;
  while (speed(p) < 245 && t < 100) { run(p, e, 1, () => [B.FWD]); t++; }
  assert.ok(t * DT < 0.5, `took ${t * DT}s`); run(p, e, 40, () => [B.FWD]); assert.ok(Math.abs(speed(p) - 250) < 1);
  const a = clonePlayer(p), b = clonePlayer(p); let ta = 0, tb = 0;
  while (speed(a) > 80) { run(a, e, 1, () => [0]); ta++; } while (speed(b) > 80) { run(b, e, 1, () => [B.BACK]); tb++; }
  assert.ok(tb < ta * 0.7, `counter-strafe ${tb} ticks, coasting ${ta}`); assert.ok(tb * DT < 0.15);
});
test('bunny hopping: strafing gains speed, holding forward does not, and there is a cap', () => {
  const e = env(flat()), lazy = fresh(), good = fresh(); run(lazy, e, 60, () => [B.FWD]); run(good, e, 60, () => [B.FWD]);
  const j = run(lazy, e, 400, () => [B.FWD | B.JUMP]); assert.ok(j >= 7); assert.ok(speed(lazy) < 262, `lazy ${speed(lazy)}`);
  let yaw = 0; run(good, e, 400, (i) => { const left = Math.floor(i / 24) % 2 === 0; yaw += (left ? 1 : -1) * 0.028; return [(left ? B.LEFT : B.RIGHT) | B.JUMP, yaw]; });
  assert.ok(speed(good) > 330, `skilled ${speed(good)}`); assert.ok(speed(good) < MOVE.bhopMaxSpeed + 60);
});
test('timed hopping works when automatic hopping is off', () => {
  MOVE.autoBhop = 0; const e = env(flat()), p = fresh(); assert.equal(run(p, e, 200, () => [B.FWD | B.JUMP]), 1, 'holding jumps once');
  const q = fresh(); let n = 0; for (let i = 0; i < 300; i++) { const press = !q.ground && q.vy < 0 && q.y < 9 && !(q.prev & B.JUMP); n += run(q, e, 1, () => [B.FWD | (press || i === 0 ? B.JUMP : 0)]); } assert.ok(n >= 5, `${n} timed hops`); MOVE.autoBhop = 1;
});
test('jumping and crouch-jumping clear the right heights', () => {
  for (const [h, crouch, ok] of [[52, false, true], [62, false, false], [70, true, true]] as const) { const w = flat(); w.statics.push(boxBrush(0, h / 2, -200, 100, h / 2, 100)); const p = fresh(); let sy = 0; run(p, env(w), 110, (i) => { sy = Math.max(sy, p.y); return [B.FWD | (p.z < -45 && i > 0 && p.ground ? B.JUMP : 0) | (crouch && !p.ground ? B.CROUCH : 0)]; }); assert.equal(p.y >= h - 1 && p.z < -100, ok, `height ${h} ended y ${p.y} z ${p.z}`); }
});
applyMove(FEELS.grounded);
test('replaying the same commands gives the same result', () => {
  const m = MAPS.kiln(), w = worldFor(m), r = rng(5), a = fresh(), b = fresh(); a.slot = b.slot = 0; a.x = b.x = -300; a.z = b.z = 200; const cs = Array.from({ length: 1500 }, (_, i) => cmd(i + 1, Math.floor(r() * 131072), r() * 6));
  for (const p of [a, b]) for (const c of cs) { const o = newOut(); stepPlayer(p, c, env(w, true), o); for (let i = 0; i < o.shots; i++) applyKick(p, c.s); } assert.deepEqual(a, b);
});

const silent = () => {}; const live = (map: string, seed = 1) => { const m = new Match({ map, rounds: 7, seed }); m.join('a', 'mason', silent); m.join('b', 'mason', silent); m.begin(); return m; };
/** Independent of the placement check: a plain search from each spot where a player could stand, using only walking and drops. */
function escapes(m: Match) {
  const n = m.nav, N = n.count, back: number[][] = Array.from({ length: N }, () => []);
  for (let a = 0; a < N; a++) if (n.ok[a]) for (let d = 0; d < 4; d++) { const c = n.step(Math.floor(a / LAYERS), d); if (c >= 0) for (let k = 0; k < LAYERS; k++) { const b = c * LAYERS + k; if (n.ok[b] && n.y[b] - n.y[a] <= HULL.step) back[b].push(a); } }
  const seen = new Uint8Array(N), q = [n.nearest(m.map.spawns[0].x, 0, m.map.spawns[0].z)]; seen[q[0]] = 1; while (q.length) for (const a of back[q.pop()!]) if (!seen[a]) { seen[a] = 1; q.push(a); }
  let bad = 0; for (let a = 0; a < N; a++) if (n.ok[a] && !seen[a]) bad++; return bad;
}
test('no set of placements, however hostile, seals anything', () => {
  let made = 0;
  for (const id of MAP_IDS) { const base = escapes(live(id)); for (let seed = 1; seed <= 12; seed++) {
    const m = live(id, seed), r = rng(seed * 31); for (const s of m.seats) { s.budget = 1e6; }
    RULES.maxObjects = 60; for (let i = 0; i < 340; i++) { const s = m.seats[i & 1]; s.placeCredit = 5; // stand anywhere, aim anywhere, on purpose near doors and corners
      const c = m.nav.crit[Math.floor(r() * m.nav.crit.length)], t = r() < 0.5; s.ps.x = t ? m.nav.cx(c) : (r() - 0.5) * m.map.hx * 2; s.ps.z = t ? m.nav.cz(c) : (r() - 0.5) * m.map.hz * 2; s.ps.y = t ? m.nav.y[c] : 0;
      const kind = BUILD_KINDS[Math.floor(r() * BUILD_KINDS.length)], x = s.ps.x + (r() - 0.5) * 500, y = r() < 0.3 ? 100 : 0, z = s.ps.z + (r() - 0.5) * 500;
      if (seed % 2) { if (m.place(s, kind, x, y, z, r() * 24)) made++; continue; } // even seeds snap, so pieces close up as tightly as they can
      const q = snapPlacement({ kind, x, y, z, rot: 3 * Math.floor(r() * 8) }, m.placeCtx(s, true)).ask; if (m.place(s, kind, q.x, q.y, q.z, q.rot)) made++; }
    RULES.maxObjects = 5; assert.equal(escapes(m), base, `${id} seed ${seed}`); const a = m.nav.start[0], b = m.nav.start[1]; assert.ok(m.nav.path(a, b, () => 0), 'route between spawns'); for (const o of m.objects.values()) for (const z of m.map.protect) assert.ok(!(o.x > z.x0 && o.x < z.x1 && o.z > z.z0 && o.z < z.z1), 'inside a protected area');
  } } assert.ok(made > 300, `only ${made} placed`); console.log(`     ${made} objects placed`);
});
test('a piece that would leave a hole too small to walk out of is refused, whichever comes last', () => {
  const at: [any, number, number, number][] = [['bars', -332, 181.75, 6], ['slit', -239, 126.75, 0], ['wall', -278, 81.5, 22]]; // together they fence in a patch of floor beside the spawn's block on Kiln
  for (const order of [[0, 1, 2], [2, 0, 1], [1, 0, 2]]) {
    const m = live('kiln'), s = m.seats[0], tried = order.map((i) => { const [kind, x, z, rot] = at[i]; s.placeCredit = 5; const r = checkPlacement({ kind, x, y: 0, z, rot }, m.placeCtx(s, true)); if (r.ok) assert.ok(m.place(s, kind, x, 0, z, rot), 'the referee agrees'); return r.ok ? '' : r.why; });
    assert.deepEqual(tried.slice(0, 2), ['', '']); assert.match(tried[2], /hole/);
  }
});
// The gaps between fixed cover that are meant to take a piece: [x, z, rotation]. 6 stands along z, 0 along x
const GAPS: Record<string, [number, number, number][]> = {
  kiln: [[-224, -128, 6], [-224, 128, 6], [-344, 248, 6]],
  overpass: [[-192, -128, 6], [-192, 128, 6]],
};
test('pieces fit the gaps in both arenas, and snap into them from a sloppy aim', () => {
  for (const id of MAP_IDS) for (const kind of ['barrier', 'wall', 'slit', 'bars'] as const) for (const [x, z, rot] of GAPS[id]) for (const [a, b] of [[0, 0], [14, 9], [-12, -15], [9, -17]]) {
    const m = live(id), q = snapPlacement({ kind, x: x + a, y: 0, z: z + b, rot }, m.placeCtx(m.seats[0], true)); assert.ok(q.verdict.ok, `${id} ${kind} at ${x + a}, ${z + b}: ${(q.verdict as any).why}`); assert.ok(q.snapped);
    if (!a && !b) assert.ok(m.place(m.seats[0], kind, q.ask.x, 0, q.ask.z, rot), 'the referee agrees');
  }
});
test('snapped pieces meet without a gap, turned or straight, and stay put when there is nothing near', () => {
  const d = new Draft(); d.shell(600, 600, 200); const map = { ...MAPS.kiln(), hx: 600, hz: 600, brushes: d.brushes, protect: [], critical: [], spawns: [{ x: -500, z: 400, yaw: 0 }, { x: 500, z: -400, yaw: 0 }], open: true }, w = worldFor(map), nav = new Nav(map, w);
  const ctx = { map, world: w, nav, owner: 0, side: 0, from: { x: 0, y: 0, z: 0 }, players: [], keepClear: [], building: true };
  for (const rot of [0, 3, 6, 9]) for (const kind of ['barrier', 'wall', 'slit', 'steps'] as const) {
    const a = (rot * Math.PI) / 12, ux = Math.cos(a), uz = -Math.sin(a), first = { id: 1, kind: 'wall' as const, owner: 0, x: -300, y: 0, z: 0, rot, hp: 1, max: 1, until: 0, phase: 0 }; w.dynamics = brushesFor(first);
    const q = snapPlacement({ kind, x: -300 + ux * (SPAN + 12) + uz * 7, y: 0, z: uz * (SPAN + 12) - ux * 7, rot }, ctx), dx = q.ask.x + 300, dz = q.ask.z; assert.ok(q.verdict.ok && q.snapped, `${kind} at ${rot}`);
    assert.ok(Math.abs(dx * ux + dz * uz - SPAN) < 0.3, `${kind} at ${rot}: ends ${dx * ux + dz * uz - SPAN} apart`);
  }
  w.dynamics = []; const wall = snapPlacement({ kind: 'wall', x: -560, y: 0, z: 100, rot: 0 }, ctx); assert.equal(wall.ask.x, -600 + SPAN / 2, 'against the arena wall');
  const free = snapPlacement({ kind: 'drum', x: -300, y: 0, z: 24, rot: 0 }, ctx); assert.equal(free.snapped, false); assert.deepEqual([free.ask.x, free.ask.z], [-300, 24]);
});
test('walls dropped in the middle of a round cannot box a player in', () => {
  let made = 0; const r = rng(9);
  for (let k = 0; k < 60; k++) { const m = live(MAP_IDS[k % 2], k + 1); m.left = 0; m.step(); m.left = 0; m.step(); assert.equal(m.phase, 'live'); const [a, b] = m.seats, n = m.nav; let c = -1; while (c < 0 || !n.ok[c] || !m.world.free(n.cx(c), n.y[c] + 0.1, n.cz(c))) c = Math.floor(r() * n.count); b.ps.x = n.cx(c); b.ps.y = n.y[c]; b.ps.z = n.cz(c);
    for (let i = 0; i < 40; i++) { const g = r() * 6.28, d = 60 + r() * 120; a.ps.x = b.ps.x + Math.cos(g) * d; a.ps.z = b.ps.z + Math.sin(g) * d; a.ps.y = b.ps.y; a.ps.yaw = r() * 6.28; a.ps.pitch = -0.6 * r(); if ((m as any).quickPlace(a, r() < 0.5 ? 'snapwall' : 'crate', 0)) made++; assert.ok(m.world.free(b.ps.x, b.ps.y + 0.1, b.ps.z), 'overlaps the rival'); }
    assert.ok(n.path(n.nearest(b.ps.x, b.ps.y, b.ps.z), n.start[1], () => 0), 'rival can walk out'); } assert.ok(made > 200, `only ${made}`); console.log(`     ${made} walls and crates placed`);
});
test('requests that break the rules are refused', () => {
  const m = live('kiln'), s = m.seats[0], bad: [any, any, any, any, any][] = [['drum', NaN, 0, 0, 0], ['drum', 1e9, 0, 0, 0], ['nope', -300, 0, 200, 0], ['snapwall', -300, 0, 200, 0], ['crate', -300, 0, 220, 0], ['__proto__', 0, 0, 0, 0], ['drum', 300, 0, 200, 0], ['drum', -400, 0, 0, 0], ['drum', -20, 0, 300, 0], ['barrier', -224, 0, 200, 0], [{}, 0, 0, 0, 0]];
  for (const b of bad) { s.placeCredit = 5; assert.equal(m.place(s, ...b), false, JSON.stringify(b)); }
  for (const [ok, why] of [[true, 'a fair spot is accepted, however far from the player'], [false, 'twice in one spot']] as const) { s.placeCredit = 5; assert.equal(m.place(s, 'drum', -300, 0, 220, 0), ok, why); }
  for (const j of [null, 5, {}, { t: 'c' }, { t: 'c', c: [null, { s: 'x' }, { s: 1, b: 1, y: Infinity, p: 0, v: 0, w: 0 }] }, { t: 'load', l: { primary: '__proto__', side: 1, gad: [] } }, { t: 'load', l: { primary: 'smg', side: 'pistol', gad: ['wall', 'wall'] } }, { t: 'tune', move: { maxSpeed: 9999 } }, { t: 'place' }, { t: 'sell', id: {} }]) m.message(s, j as any); assert.equal(MOVE.maxSpeed, FEELS.grounded.maxSpeed); assert.equal(s.load.primary, 'carbine'); m.step();
});
test('the budget covers what is standing, and taking a piece back refunds all of it', () => {
  const m = live('kiln'), s = m.seats[0], full = s.budget, at: [any, number, number, number][] = [['wall', -224, -128, 6], ['drum', -170, -60, 0], ['drum', -300, 220, 0]];
  for (const [k, x, z, q] of at) assert.ok(m.place(s, k, x, 0, z, q), `${k} at ${x}, ${z}`);
  assert.equal(s.budget, full - 300); s.placeCredit = 5; assert.equal(m.place(s, 'drum', -170, 0, 60, 0), false, 'a third drum'); const [w, d] = [...m.objects.values()]; m.message(m.seats[1], { t: 'sell', id: w.id }); assert.ok(m.objects.has(w.id), 'not yours to take'); m.message(s, { t: 'sell', id: d.id }); assert.equal(s.budget, full - 225);
  m.hurtObject(w.id, 100); (m as any).startBuild(-1); assert.equal(s.budget, full - 225, 'the next build phase brings no extra money'); assert.equal(m.objects.get(w.id)!.hp, w.max, 'repaired');
  for (let i = 0; i < 8; i++) { s.placeCredit = 5; m.place(s, 'barrier', -540 + i * 60, 0, 200, 6); } assert.ok(m.countOf(0) <= m.cap(s) && s.budget >= 0);
});
test('after catching up on score, the extra piece can still be moved but not added to', () => {
  const m = live('kiln'), s = m.seats[0]; m.seats[1].score = 1; (m as any).startBuild(); assert.equal(m.cap(s), RULES.maxObjects + 1); assert.equal(s.budget, RULES.budget * (CHARACTERS.mason.mods.budget ?? 1) + RULES.behindBonus);
  const spots: number[][] = []; for (const z of [-160, -64, 64, 160, 250]) for (const x of [-300, -260, -224, -130]) spots.push([x, z]);
  s.budget = 5000; for (const [x, z] of spots) { s.placeCredit = 5; m.place(s, 'wall', x, 0, z, 6); m.place(s, 'barrier', x, 0, z, 6); } const n = m.countOf(0); assert.equal(n, RULES.maxObjects + 1);
  s.score = 1; (m as any).startBuild(); assert.equal(m.cap(s), n); assert.ok(s.budget >= 0);
  const o = [...m.objects.values()].find((q) => q.owner === 0)!; s.budget = 0; m.message(s, { t: 'sell', id: o.id }); s.placeCredit = 5; assert.ok(m.place(s, o.kind, o.x, 0, o.z, o.rot), 'back where it was'); assert.equal(m.countOf(0), n); assert.equal(s.budget, 0);
  for (const [x, z] of spots) { s.budget = 5000; s.placeCredit = 5; assert.equal(m.place(s, 'barrier', x, 0, z, 6), false); }
  for (const q of [...m.objects.values()].slice(0, 2)) m.message(s, { t: 'sell', id: q.id }); (m as any).startBuild(); assert.equal(m.cap(s), RULES.maxObjects, 'the extra place goes with the piece');
});
test('players stand still while building', () => { const m = live('kiln'), s = m.seats[0], x = s.ps.x; for (let i = 1; i < 60; i++) { m.message(s, { t: 'c', c: [cmd(i, B.FWD | B.JUMP, s.ps.yaw)] }); m.step(); } assert.ok(Math.abs(s.ps.x - x) < 0.5); });
test('a gun slit shows the head and nothing else', () => {
  const w = flat(); w.dynamics = brushesFor({ id: 1, kind: 'slit', owner: 0, x: 0, y: 0, z: 0, rot: 0, hp: 1, max: 1, until: 0, phase: 0 }); const me = { x: 0, y: HULL.eyeStand, z: 30 };
  assert.ok(w.sees(me, { x: 0, y: 60, z: -400 })); assert.ok(w.sees({ x: 0, y: 64, z: -400 }, { x: 0, y: 63, z: 30 }), 'the head can be hit'); assert.ok(!w.sees({ x: 0, y: 64, z: -400 }, { x: 0, y: 40, z: 30 }), 'the body cannot'); assert.ok(!w.sees({ x: 0, y: HULL.eyeDuck, z: 30 }, { x: 0, y: 40, z: -400 }), 'crouching hides'); assert.ok(!w.free(0, 0.1, 0));
});
test('a fuel drum hurts in the open, not behind cover, and never kills a healthy player', () => {
  const m = live('kiln'), [a, b] = m.seats; m.left = 0; m.step(); m.left = 0; m.step(); assert.equal(m.phase, 'live'); const put = (kind: any, x: number, z: number) => m.addObject({ id: 0, kind, owner: 0, x, y: 0, z, rot: 0, hp: OBJECTS[kind as 'drum'].hp, max: OBJECTS[kind as 'drum'].hp, until: 0, phase: 0 });
  a.ps.x = -300; a.ps.z = 200; b.ps.x = 0; b.ps.z = 0; const go = () => { const before = b.ps.hp; for (const o of [...m.objects.values()]) if (o.kind === 'drum') m.hurtObject(o.id, 999, a); for (let i = 0; i < 40; i++) m.step(); return before - b.ps.hp; };
  put('drum', 0, 50); put('drum', 0, -50); put('drum', -40, 40); const hurt = go(); assert.ok(hurt >= 25 && hurt <= DRUM.damage, `took ${hurt}`); assert.equal([...m.objects.values()].length, 0);
  b.ps.x = 0; b.ps.y = 0.05; b.ps.z = 0; b.ps.vx = b.ps.vy = b.ps.vz = 0; for (let i = 0; i < 64; i++) m.step(); b.ps.x = 0; b.ps.z = 0; put('barrier', 0, 30); put('drum', 0, 62); const safe = go(); assert.ok(safe === 0 || safe < hurt, `behind cover ${safe}`);
  // Whoever built it takes half: the same drum between both players, at the same distance
  for (const o of [...m.objects.values()]) m.removeObject(o.id, false); for (let i = 0; i < 80; i++) m.step();
  for (const s of m.seats) { Object.assign(s.ps, { x: s.id ? 50 : -50, y: 0.05, z: 0, vx: 0, vy: 0, vz: 0, hp: 100 }); } put('drum', 0, 0); go();
  const mine = 100 - a.ps.hp, theirs = 100 - b.ps.hp; assert.ok(theirs > 20 && Math.abs(mine - theirs / 2) < 1.5, `builder took ${mine}, rival ${theirs}`);
});
test('sending commands faster than real time gains nothing', () => {
  const m = live('kiln'); m.left = 0; m.step(); m.left = 0; m.step(); const [a, b] = m.seats; let sa = 0, sb = 0; a.ps.z = b.ps.z = 0; a.ps.x = -400; b.ps.x = 400; const x0 = a.ps.x, x1 = b.ps.x;
  for (let i = 0; i < 20; i++) { for (let k = 0; k < 4; k++) m.message(a, { t: 'c', c: [cmd(++sa, B.FWD, -Math.PI / 2)] }); m.message(b, { t: 'c', c: [cmd(++sb, B.FWD, Math.PI / 2)] }); m.step(); } assert.ok(Math.abs(a.ps.x - x0) < Math.abs(b.ps.x - x1) + 80, `${a.ps.x - x0} against ${b.ps.x - x1}`);
  assert.ok(a.queue.length <= 64, 'extra commands do not pile up');
});
applyMove(FEELS.arena);
test('a slide does not turn into free speed, and walking is silent', () => {
  const p = fresh(), e = env(flat()); run(p, e, 80, () => [B.FWD | B.SPRINT]); const sprint = speed(p);
  run(p, e, 12, () => [B.FWD | B.SPRINT | B.CROUCH]); assert.ok(speed(p) > sprint + 10, 'the slide itself is fast');
  run(p, e, 300, () => [B.FWD | B.SPRINT | B.JUMP]); assert.ok(speed(p) < sprint + 5, `kept ${speed(p)} from ${sprint}`);
  const q = fresh(), o = newOut(); let steps = 0; for (let i = 0; i < 300; i++) { o.stepped = false; stepPlayer(q, cmd(i, B.FWD | B.WALK), e, o); if (o.stepped) steps++; }
  assert.equal(steps, 0); assert.ok(speed(q) > 100 && speed(q) < 135, `walks at ${speed(q)}`);
});
applyMove(FEELS.grounded);
const fight = (map: string, char: CharId = 'mason') => { const m = new Match({ map, rounds: 7, seed: 1 }); m.join('a', char, silent); m.join('b', 'mason', silent); m.begin(); while (m.phase !== 'live') { m.left = Math.min(m.left, 0.05); m.step(); } return m; };
test('two killing shots in the same tick are a draw', () => {
  for (let k = 0; k < 6; k++) {
    const m = fight('kiln'), [a, b] = m.seats; for (let i = 0; i < k; i++) m.step();
    Object.assign(a.ps, { x: -60, z: -150, y: 0.05, hp: 1 }); Object.assign(b.ps, { x: 20, z: -150, y: 0.05, hp: 1 }); a.hist = []; b.hist = [];
    for (const s of m.seats) { s.queue = []; s.credit = 4; m.message(s, { t: 'c', c: [cmd(s.ack + 1, 0, s.id ? Math.PI / 2 : -Math.PI / 2), cmd(s.ack + 2, B.FIRE, s.id ? Math.PI / 2 : -Math.PI / 2)].map((c) => ({ ...c, v: m.tick })) }); }
    m.step(); m.step(); assert.deepEqual([a.ps.alive, b.ps.alive], [false, false], `offset ${k}`); assert.equal(m.history.at(-1)?.win, -1);
  }
});
test('a hidden rival is not sent, and ultimates wait for their warning', () => {
  const m = fight('kiln'), [a, b] = m.seats; for (let i = 0; i < 40; i++) m.step();
  Object.assign(a.ps, { x: -400, z: 0 }); Object.assign(b.ps, { x: 400, z: 0 }); for (let i = 0; i < 40; i++) m.step(); assert.equal(m.rival(a), null, 'behind walls');
  Object.assign(a.ps, { x: -60, z: -150 }); Object.assign(b.ps, { x: 20, z: -150 }); m.step(); assert.ok(m.rival(a), 'in plain view');
  for (const char of ['mason', 'haze', 'wisp', 'iris', 'vex'] as const) {
    const n = fight('kiln', char), s = n.seats[0]; s.ps.x = -300; s.ps.z = 20; n.message(s, { t: 'c', c: [cmd(s.ack + 1, B.ULT)] }); n.step(); assert.equal(s.ps.ultT, 0, 'not charged yet');
    s.ult = s.ps.ult = 3; n.message(s, { t: 'c', c: [cmd(s.ack + 1, 0), cmd(s.ack + 2, B.ULT)] }); n.step(); n.step(); assert.equal(s.ult, 0, char); assert.ok(s.ps.ultT > 0);
    const before = n.ents.length + n.objects.size; for (let i = 0; i < 40; i++) n.step(); assert.equal(n.ents.length + n.objects.size, before, 'nothing before the warning ends'); for (let i = 0; i < 20; i++) n.step();
    if (char !== 'iris' && char !== 'vex') assert.ok(n.ents.length + n.objects.size > before, char); assert.equal(n.nav.audit([]), null);
  }
});
test('building comes every second round, and overtime starts from an empty arena', () => {
  const m = new Match({ map: 'kiln', rounds: 9, seed: 4 }); m.join('a', 'mason', silent); m.join('b', 'vex', silent); m.begin(); const at = (): string => m.phase, built: number[] = [], budgets: number[][] = [];
  const next = (win: number) => { while (m.phase !== 'live') { if (m.phase === 'build' && built.at(-1) !== m.round) { built.push(m.round); budgets.push(m.seats.map((s) => s.budget)); const s = m.seats[0]; s.placeCredit = 5; m.place(s, 'barrier', -160, 0, -130, 0); } m.left = Math.min(m.left, 0.05); m.step(); } const lose = m.seats[1 - win]; m.damage(lose, m.seats[win], 500, 'carbine', false, 0, 0, 0); m.step(); };
  for (const w of [0, 0, 1, 1]) next(w); assert.deepEqual(built, [1, 3]); assert.ok(m.objects.size > 0, 'pieces stay between rounds');
  for (const w of [0, 1, 0]) next(w); assert.deepEqual(built, [1, 3, 5, 7]); assert.equal(budgets[1][1] - budgets[0][1], RULES.behindBonus, 'behind on score at round 3');
  next(1); assert.deepEqual(m.seats.map((s) => s.score), [4, 4]); const old = [...m.objects.keys()]; assert.ok(old.length); while (at() === 'over') m.step(); assert.equal(at(), 'build'); assert.equal(m.overtime, true); assert.equal(m.objects.size, 0, 'arena cleared'); assert.equal(m.seats[0].budget - m.seats[1].budget, Math.round(RULES.budget * 0.25));
  next(0); while (at() === 'over') m.step(); assert.equal(at(), 'done'); m.begin(); assert.equal(m.overtime, false); assert.equal(m.round, 1);
});
test('a match can build more or less often', () => {
  for (const [build, want] of [[1, [1, 2, 3, 4, 5, 6]], [2, [1, 3, 5]], [3, [1, 4]], [4, [1, 5]]] as [number, number[]][]) {
    const m = new Match({ map: 'kiln', rounds: 31, build, seed: 4 }); m.join('a', 'mason', silent); m.join('b', 'vex', silent); m.begin(); const built: number[] = [];
    while (m.round < 7) { if (m.phase === 'build' && built.at(-1) !== m.round) built.push(m.round); if (m.phase === 'live') m.damage(m.seats[m.round % 2], m.seats[1 - (m.round % 2)], 500, 'carbine', false, 0, 0, 0); else m.left = Math.min(m.left, 0.05); m.step(); }
    assert.deepEqual(built, want, `every ${build}`);
  }
});
test('a copy of a player holds the gun its owner really has, even out of sight and after a loadout change', () => {
  let last: any; const m = new Match({ map: 'kiln', rounds: 9, seed: 4 }); m.join('a', 'wisp', silent, null, { ...DEFAULT_LOADOUT, primary: 'carbine' }); m.join('b', 'vex', (x: any) => { if (x.t === 's') last = x; }); m.begin();
  while ((m.phase as string) !== 'live') { m.left = Math.min(m.left, 0.05); m.step(); }
  const s = m.seats[0]; m.message(s, { t: 'load', l: { ...DEFAULT_LOADOUT, primary: 'shotgun' } } as any); assert.equal(s.load.primary, 'shotgun'); (m as any).double(s, 'decoy', 7);
  const heard: string[] = [], all = (m as any).all.bind(m); (m as any).all = (e: any) => { if (e.fake) heard.push(e.w); all(e); };
  for (let i = 0; i < 64 * 3; i++) m.step();
  const e = last.en.find((x: any) => x[1] === 'decoy'); assert.equal(e[9], 'carbine'); assert.deepEqual(e[10], s.ps.fits[0]); assert.ok(heard.length); assert.ok(heard.every((w) => w === 'carbine'));
});
