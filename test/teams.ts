// Checks on matches with teams. Run with: npm test
import assert from 'node:assert/strict';
import { fillWithBots, SKILLS } from '../shared/bot.ts';
import { MAX_TEAM, RULES, shareOf, validSizes, type Sizes } from '../shared/config.ts';
import { MAP_IDS, MAPS, worldFor } from '../shared/maps.ts';
import { arenaFor, spawnAt } from '../shared/maps-large.ts';
import { Match, type Seat } from '../shared/match.ts';
import { rng } from '../shared/math.ts';
import { Nav } from '../shared/nav.ts';
import { B, eyePos } from '../shared/player.ts';
import { snapPlacement } from '../shared/snap.ts';
import type { ServerMsg } from '../shared/protocol.ts';

const test = (name: string, f: () => void) => { const t = performance.now(); f(); console.log(`ok   ${name} (${Math.round(performance.now() - t)} ms)`); };
type Snap = Extract<ServerMsg, { t: 's' }>;
/** A match with people who do nothing until told to. last: the newest snapshot each of them got. */
function match(sizes: Sizes, map = 'kiln') {
  const m = new Match({ map, rounds: 9, seed: 5, sizes }), last: Snap[] = [], n = sizes[0] + sizes[1];
  for (let i = 0; i < n; i++) m.join(`P${i}`, 'vex', (x) => { if (x.t === 's') last[i] = x; });
  return { m, last, t: (k: number) => m.team(k) };
}
const until = (m: Match, f: () => boolean, max = 64 * 200) => { for (let i = 0; i < max && !f(); i++) m.step(); assert.ok(f(), `never got there, phase ${m.phase}`); };
const fight = (m: Match) => { m.begin(); m.seats.forEach((s) => m.message(s, { t: 'ready' })); until(m, () => m.phase === 'live'); };
const down = (m: Match, s: Seat, by: Seat | null = null) => m.damage(s, by, 999, 'carbine', false, 0, 0, 0);

test('any size from one to five on each side, and nothing else', () => {
  for (let a = 1; a <= MAX_TEAM; a++) for (let b = 1; b <= MAX_TEAM; b++) {
    assert.deepEqual(validSizes([a, b]), [a, b]); const m = new Match({ map: 'kiln', rounds: 9, seed: 1, sizes: [a, b] }); fillWithBots(m, SKILLS[1], rng(3));
    assert.ok(m.complete); assert.deepEqual([m.team(0).length, m.team(1).length], [a, b]); assert.equal(new Set(m.seats.map((s) => s.name)).size, a + b, 'two bots share a name');
  }
  for (const bad of [null, [0, 1], [6, 6], [1.5, 2], ['2', '2'], [3]]) assert.deepEqual(validSizes(bad), [1, 1]);
});
test('newcomers even the teams out, and can change sides while there is room', () => {
  const m = new Match({ map: 'kiln', rounds: 9, seed: 1, sizes: [3, 1] }), j = (n: string) => m.join(n, 'vex', () => {});
  const a = j('a'), b = j('b'), c = j('c'); assert.deepEqual([a.team, b.team, c.team], [0, 1, 0]);
  m.message(c, { t: 'team' }); assert.equal(c.team, 0, 'the other side is full'); m.drop(b); assert.deepEqual(m.seats.map((s) => s.id), [0, 1]); m.message(c, { t: 'team' }); assert.equal(c.team, 1);
});
test('a duel keeps its arena, budget and pieces; bigger teams share', () => {
  const floor = (a: { hx: number; hz: number }) => a.hx * a.hz;
  for (const id of MAP_IDS) { assert.equal(floor(arenaFor(id, [1, 1])), floor(MAPS[id]())); for (let n = 2; n <= 4; n++) assert.ok(floor(arenaFor(id, [1, n])) > floor(arenaFor(id, [1, n - 1]))); }
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => shareOf(n).pieces), [5, 3, 2, 2, 2]);
  const { m } = match([2, 5]); m.begin(); for (const s of m.seats) { assert.equal(s.budget, shareOf(m.sizes[s.team]).budget); assert.equal(m.cap(s), shareOf(m.sizes[s.team]).pieces); }
});
test('nobody can see a rival from where they start, and everybody has room', () => {
  for (const id of MAP_IDS) for (let n = 1; n <= MAX_TEAM; n++) {
    const a = arenaFor(id, [n, n]), w = worldFor(a), at = (t: number) => Array.from({ length: n }, (_, i) => spawnAt(a, t, i, n));
    for (const p of [...at(0), ...at(1)]) assert.ok(w.free(p.x, 0.1, p.z, 16, 72), `${id} ${n}v${n}: blocked start`);
    for (const p of at(0)) for (const q of at(1)) assert.ok(!w.sees({ x: p.x, y: 64, z: p.z }, { x: q.x, y: 64, z: q.z }), `${id} ${n}v${n}: starts see each other`);
    const nav = new Nav(a, w); for (const p of at(0)) for (const q of at(1)) assert.ok(nav.path(nav.nearest(p.x, 0, p.z), nav.nearest(q.x, 0, q.z), () => 0)?.length, `${id} ${n}v${n}: no way across`);
  }
});
// Where a piece closes a gap between fixed cover: [x, z, rotation]. 6 stands along z, 0 along x
const GAPS: Record<string, [number, number, number][]> = {
  kiln: [[-584, -496, 6], [-584, -240, 6], [-584, 240, 6], [-584, 496, 6], [-304, -400, 6], [-304, -288, 6], [-240, -216, 0], [-368, -88, 0], [-368, 88, 0], [-424, 144, 6], [-312, 240, 6], [-256, 112, 0], [-528, 300, 0], [-420, 496, 6], [-208, 496, 6]],
  overpass: [[-504, -464, 6], [-504, -240, 6], [-504, 240, 6], [-504, 464, 6], [-448, 0, 0], [-448, 360, 0], [-376, 464, 6], [-360, -368, 6], [-360, -144, 6], [-304, 80, 0], [-184, 16, 6]],
};
test('pieces fit the gaps in the team arenas', () => {
  const fits = (id: string, n: number, x: number, z: number, rot: number) => { const { m } = match([n, n], id); m.begin(); for (const kind of ['barrier', 'wall'] as const) { const q = snapPlacement({ kind, x: x + 9, y: 0, z: z - 12, rot }, m.placeCtx(m.seats[0], true)), why = `${id} ${n}v${n} ${kind} at ${Math.round(x)}, ${Math.round(z)}`; assert.ok(q.verdict.ok, `${why}: ${(q.verdict as any).why}`); assert.ok(q.snapped, why); } };
  for (const id of MAP_IDS) {
    // The front line of the 1v1 arena, one piece wider for each extra player: a piece in every place from end to end
    const x = id === 'kiln' ? -224 : -192;
    for (const n of [2, 3]) { const k = (n + 2) / 3, wide = 384 * k; assert.equal(wide / 128, n + 2); for (const end of [-1, 1]) fits(id, n, x * k, end * (wide / 2 - 64), 6); }
    for (const [gx, gz, rot] of GAPS[id]) fits(id, 5, gx * 4 / 3, gz * 4 / 3, rot);
  }
});
test('teammates can’t hurt each other, by hand or by bullet', () => {
  const { m, t } = match([2, 2]); fight(m); const [a, b] = t(0), [x] = t(1), hp = b.ps.hp;
  m.damage(b, a, 50, 'carbine', false, 0, 0, 0); assert.equal(b.ps.hp, hp); m.damage(x, a, 50, 'carbine', false, 0, 0, 0); assert.equal(x.ps.hp, hp - 50);
  // the teammate stands between the shooter and the rival: the bullet flies on
  for (const [s, d] of [[b, 60], [x, 120]] as const) { s.ps.x = a.ps.x; s.ps.y = a.ps.y; s.ps.z = a.ps.z + d; }
  const e = eyePos(a.ps), f = eyePos(x.ps), yaw = Math.atan2(-(f.x - e.x), -(f.z - e.z)); let k = a.ack; const was = x.ps.hp;
  for (let i = 0; i < 40 && x.ps.hp === was; i++) { m.message(a, { t: 'c', c: [{ s: ++k, b: B.FIRE, y: yaw, p: -0.12, v: m.tick, w: -1 }] }); m.step(); }
  assert.ok(x.ps.hp < was, 'the bullet stopped at a teammate'); assert.equal(b.ps.hp, hp);
});
test('a round goes on until a whole team is down', () => {
  const { m, t } = match([3, 2]); fight(m); const [x, y] = t(1);
  down(m, x, t(0)[0]); m.step(); assert.equal(m.phase, 'live'); down(m, t(0)[1], y); m.step(); assert.equal(m.phase, 'live');
  down(m, y, t(0)[2]); m.step(); m.step(); until(m, () => m.phase === 'over', 64 * 3); assert.equal(m.history.at(-1)!.win, 0); assert.ok(t(0).every((s) => s.score === 1)); assert.ok(t(1).every((s) => s.score === 0));
  assert.deepEqual(t(0).map((s) => s.stats.kills), [1, 0, 1]); until(m, () => m.phase !== 'over'); assert.ok(m.seats.every((s) => s.ps.alive), 'everybody is back for the next round');
});
test('one player can take the zone for the whole team', () => {
  const { m, t } = match([2, 2]); fight(m); until(m, () => m.zoneOpen, 64 * RULES.roundTime); const a = t(0)[1]; a.ps.x = m.map.zone.x; a.ps.y = m.map.zone.y; a.ps.z = m.map.zone.z;
  until(m, () => m.phase === 'over', 64 * (RULES.zoneHold + 3)); assert.equal(m.history.at(-1)!.win, 0); assert.equal(t(0)[0].score, 1);
});
test('somebody who is down watches a teammate, never a rival', () => {
  const { m, last, t } = match([3, 2]); fight(m); const [a, b, c] = t(0); down(m, a); for (let i = 0; i < 8; i++) m.step();
  const first = last[a.id].w; assert.ok([b.id, c.id].includes(first)); assert.equal(last[a.id].up & (1 << a.id), 0); assert.ok(last[a.id].up & (1 << b.id));
  let k = a.ack; const tap = (n: number) => { for (let i = 0; i < 8; i++) { m.message(a, { t: 'c', c: [{ s: ++k, b: n, y: 0, p: 0, v: m.tick, w: -1 }] }); m.step(); } }; tap(0); tap(B.FIRE); tap(0); const next = last[a.id].w; assert.notEqual(next, first, 'Fire moves on to the next teammate'); assert.ok([b.id, c.id].includes(next));
  down(m, m.seats[next]); for (let i = 0; i < 8; i++) m.step(); assert.equal(last[a.id].w, first, 'and so does losing the one they watch');
});
test('the server tells you where teammates are, and rivals only when your side may know', () => {
  const { m, last, t } = match([2, 2]); fight(m); for (let i = 0; i < 64; i++) m.step();
  for (const s of m.seats) { const ids = last[s.id].pl.map((p) => p[0]); for (const o of t(s.team)) if (o !== s) assert.ok(ids.includes(o.id)); for (const o of t(1 - s.team)) assert.ok(!ids.includes(o.id), 'a hidden rival was sent'); }
});
test('someone who joins in the middle takes over a bot’s place', () => {
  const m = new Match({ map: 'overpass', rounds: 9, seed: 2, sizes: [2, 2] }); m.join('Host', 'vex', () => {}); fillWithBots(m, SKILLS[1], rng(2)); m.begin(); for (let i = 0; i < 200; i++) m.step();
  const s = m.seats.find((q) => q.brain)!, id = s.id; m.replace(s, { name: 'Late', brain: null, send: () => {} }); assert.equal(m.seats[id].name, 'Late'); assert.ok(!m.info()[id].bot); for (let i = 0; i < 200; i++) m.step(); assert.equal(m.seats.length, 4);
});
test('bots finish a five against five on both arenas without getting stuck', () => {
  for (const map of MAP_IDS) { const m = new Match({ map, rounds: 3, seed: 11, sizes: [5, 5] }); fillWithBots(m, SKILLS[2], rng(11)); m.begin(); until(m, () => m.phase === 'done', 64 * 900); assert.ok(m.seats.reduce((n, s) => n + s.stats.kills, 0) >= 5); }
});
