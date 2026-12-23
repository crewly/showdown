// Checks the skin catalog and the crate rules. Run with: npm test
import assert from 'node:assert/strict';
import { Match } from '../shared/match.ts';
import { rng } from '../shared/math.ts';
import { addReward, CRATE, crates, mergeCollections, newCollection, openCrate, RARITIES, RARITY, readCollection, rewardFor, SKIN_IDS, SKINS, validWorn, type Rarity } from '../shared/skins.ts';
import { WEAPONS } from '../shared/weapons.ts';

assert.ok(Math.abs(RARITIES.reduce((a, r) => a + RARITY[r].chance, 0) - 1) < 1e-9, 'chances add up to 1');
for (const w in WEAPONS) assert.ok(SKIN_IDS.filter((s) => SKINS[s].weapon === w).length >= 3, `${w} has three skins`);

// Odds, measured on fresh collections so that the guarantee does not interfere
const r = rng(5), seen: Record<string, number> = {}, N = 200000;
for (let i = 0; i < N; i++) { const c = newCollection(); c.earned = 1; const p = openCrate(c, r, 1)!; seen[p.rarity] = (seen[p.rarity] ?? 0) + 1; }
for (const k of RARITIES) assert.ok(Math.abs(seen[k] / N - RARITY[k].chance) < 0.005, `${k} odds`);

// Long runs: no repeat while a rarity is incomplete, the guarantee holds, crates never go negative
const toAll: number[] = [];
for (let g = 0; g < 400; g++) {
  const c = newCollection(); let dry = 0, n = 0, done = 0;
  c.earned = 400;
  while (n < 400) {
    const had = new Set(Object.keys(c.owned)), p = openCrate(c, r, n)!; n++;
    const complete = SKIN_IDS.filter((s) => SKINS[s].rarity === p.rarity).every((s) => had.has(s));
    assert.equal(p.fresh, !complete); assert.equal(had.has(p.skin), !p.fresh);
    dry = p.rarity === 'epic' || p.rarity === 'legendary' ? 0 : dry + 1; assert.ok(dry < CRATE.promise);
    assert.ok(c.meter < CRATE.cost && crates(c) >= 0);
    if (!done && Object.keys(c.owned).length === SKIN_IDS.length) done = n;
  }
  toAll.push(done || 400);
}
const empty = newCollection(); assert.equal(openCrate(empty, r, 1), null); assert.equal(empty.opened, 0);

// Earning
const c = newCollection(); let rw = rewardFor(c, { rounds: 4, roundsWon: 0, won: false, hits: 3, bot: 0 }); assert.equal(rw.crates, 1, 'first match gives a crate'); addReward(c, rw); assert.equal(crates(c), 1);
rw = rewardFor(c, { rounds: 5, roundsWon: 0, won: false, hits: 0, bot: null }); assert.equal(rw.points, 0, 'idling earns nothing');
const per = (rounds: number, roundsWon: number, won: boolean, bot: number | null) => rewardFor(c, { rounds, roundsWon, won, hits: 9, bot }).points;

// Joining copies is safe to repeat and never brings back an opened crate
const a = newCollection(), b = newCollection(); a.earned = 5; b.earned = 3; openCrate(a, r, 1); openCrate(b, r, 2); openCrate(b, r, 3);
const m = mergeCollections(a, b); assert.deepEqual(mergeCollections(m, b), m); assert.equal(crates(m), 3); for (const k in { ...a.owned, ...b.owned }) assert.ok(k in m.owned);

// Bad data
for (const bad of [null, 5, 'x', [], { owned: { nope: 1, __proto__: 2 }, earned: -4, opened: 9, worn: { blade: 'birch' }, seen: 7, meter: 1e9 }]) { const q = readCollection(bad); assert.ok(crates(q) >= 0 && q.meter < CRATE.cost && !Object.keys(q.owned).length && !Object.keys(q.worn).length); }
assert.deepEqual(validWorn({ blade: 'tidewater', smg: 'tidewater', toString: 'x' }), { blade: 'tidewater' });

// The referee passes skins on, drops invalid ones, and keeps them when a loadout without skins arrives
const mt = new Match({ map: 'kiln', rounds: 3, seed: 1 }), seat = mt.join('a', 'vex', () => {}), gear = { primary: 'smg', side: 'pistol', gad: ['wall', 'smoke'] } as const;
mt.message(seat, { t: 'load', l: { ...gear, gad: ['wall', 'smoke'], skins: { smg: 'geartrain', pistol: 'geartrain' } } }); assert.deepEqual(mt.info()[0].skins, { smg: 'geartrain' });
mt.message(seat, { t: 'load', l: { ...gear, gad: ['wall', 'smoke'] } }); assert.deepEqual(mt.info()[0].skins, { smg: 'geartrain' });

const q = (x: number) => toAll.sort((u, v) => u - v)[Math.floor(toAll.length * x)];
console.log('skins ok', { counts: Object.fromEntries(RARITIES.map((k: Rarity) => [k, SKIN_IDS.filter((s) => SKINS[s].rarity === k).length])), cratesForAll: `median ${q(0.5)}, slowest tenth ${q(0.9)}`, points: { 'win 4-2 online': per(6, 4, true, null), 'lose 2-4 online': per(6, 2, false, null), 'win 4-2 easy bot': per(6, 4, true, 0), 'win 4-2 hard bot': per(6, 4, true, 3) } });
