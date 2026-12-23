// Every sight and barrel must be a trade, survive the server's check, and leave each weapon's weakness in place.
import assert from 'node:assert/strict';
import { effects, FITS, fitted, STOCK, validFit, type BarrelId, type Fit, type OpticId } from '../shared/attachments.ts';
import { DEFAULT_LOADOUT, Match, validLoadout } from '../shared/match.ts';
import { WEAPONS, falloff, type WeaponId } from '../shared/weapons.ts';

const ids = Object.keys(WEAPONS) as WeaponId[], num = (w: object) => Object.values(w).flat(2).filter((v) => typeof v === 'number') as number[];
let parts = 0;
for (const id of ids) {
  const base = JSON.stringify(WEAPONS[id]);
  for (const o of FITS[id].optics) for (const b of FITS[id].barrels) {
    const fit: Fit = [o, b], w = fitted(id, fit);
    assert.deepEqual(validFit(id, JSON.parse(JSON.stringify(fit))), fit);
    assert.ok(num(w).every(Number.isFinite), `${id} ${fit}`);
    assert.ok(w.speed <= 1 && w.mag === WEAPONS[id].mag && w.recoil.length === WEAPONS[id].recoil.length, `${id} ${fit}`);
    if ((o === 'std') === (b === 'std')) continue;
    const e = effects(id, fit); parts++;
    assert.ok(e.some((x) => x.good) && e.some((x) => !x.good), `${id} ${fit} is not a trade: ${e.map((x) => x.text)}`);
  }
  assert.equal(JSON.stringify(WEAPONS[id]), base, 'fitting must not change the standard weapon');
}

// The weaknesses that keep weapons apart, checked on every combination
const all = (id: WeaponId) => FITS[id].optics.flatMap((o) => FITS[id].barrels.map((b) => fitted(id, [o, b])));
for (const w of [...all('smg'), ...all('autopistol'), ...all('shotgun')]) assert.ok(w.near <= WEAPONS[w.id].near && falloff(w, 900) <= falloff(WEAPONS[w.id], 900), `${w.id} must not gain range`);
for (const w of all('longrifle')) assert.ok(w.spread >= 4 && w.interval >= 1.1, 'the Longbow stays helpless from the hip');
for (const w of all('carbine')) assert.ok(w.moveSpread >= 4, 'the Lancer must stop to shoot');
for (const w of all('carbine')) if (w.quiet) assert.ok(w.damage * w.head < 100, 'a silent Lancer must not kill with one headshot');
for (const w of all('smg')) if (w.quiet) assert.equal(Math.ceil(100 / w.damage), 5, 'a silent Ratchet must still kill in five body hits up close');

// Nothing a client sends gets past the check
const L = (fit: unknown) => validLoadout({ ...DEFAULT_LOADOUT, fit });
assert.deepEqual(L(undefined)?.fit, { primary: STOCK, side: STOCK });
assert.deepEqual(L({ primary: ['dot', 'quiet'], side: ['scope', 'long'] })?.fit, { primary: ['dot', 'quiet'], side: ['scope', 'long'] });
for (const bad of [null, 5, 'x', {}, { primary: STOCK }, { primary: ['std', 'sawn'], side: STOCK }, { primary: ['low', 'std'], side: STOCK }, { primary: ['constructor', '__proto__'], side: STOCK }, { primary: ['std', 'std', 'dot'], side: STOCK }, { primary: { 0: 'std', 1: 'std', length: 2 }, side: STOCK }, { primary: [['std'], 'std'], side: STOCK }]) assert.equal(L(bad), null, JSON.stringify(bad));

// The match uses them, tells the rival, and only during the build phase
const m = new Match({ map: 'kiln', rounds: 3, seed: 1 }), a = m.join('a', 'vex', () => {}), b = m.join('b', 'mason', () => {});
m.begin();
const fit = { primary: ['dot', 'comp'] as [OpticId, BarrelId], side: STOCK };
m.message(a, { t: 'load', l: { ...DEFAULT_LOADOUT, fit } });
assert.deepEqual(a.ps.fits[0], fit.primary); assert.deepEqual(m.rival(b)?.fit, fit.primary);
for (let i = 0; i < 64 * 37; i++) m.step();
assert.equal(m.phase, 'live'); assert.deepEqual(a.ps.fits[0], fit.primary, 'kept into the round');
m.message(a, { t: 'load', l: DEFAULT_LOADOUT }); assert.deepEqual(a.ps.fits[0], fit.primary, 'no swapping mid-fight');
console.log(`attachments ok: ${parts} parts checked`);
