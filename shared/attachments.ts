// Sights and barrels. Every part is a trade: it helps one way of playing and costs something in another.
// Parts are changes applied on top of weapons.ts, so a weapon can be tuned there without touching this file.
import { DISC, WEAPONS, type WeaponDef, type WeaponId } from './weapons.ts';

export type OpticId = 'std' | 'dot' | 'scope' | 'low';
export type BarrelId = 'std' | 'comp' | 'long' | 'short' | 'quiet' | 'choke' | 'sawn' | 'brake' | 'light' | 'slick' | 'spring';
/** What is fitted to one weapon: a sight and a barrel. */
export type Fit = readonly [OpticId, BarrelId];
export interface Fits { primary: Fit; side: Fit }

interface Part { name: string; text: string; apply(w: WeaponDef): void }

const kick = (w: WeaponDef, up: number, side: number) => { w.recoil = w.recoil.map(([u, s]) => [u * up, s * side]); };
const reach = (w: WeaponDef, k: number) => { w.near *= k; w.far *= k; };
const pace = (w: WeaponDef, d: number) => { w.speed = Math.min(1, w.speed + d); };
const none = () => {};

export const OPTICS: Record<OpticId, Part> = {
  std: { name: 'Standard sight', text: 'As the maker intended.', apply: none },
  dot: { name: 'Red dot', text: 'A light zoom for tracking. You walk slower while aiming.', apply: (w) => { w.zoom = 1.3; w.sight = 'dot'; w.scopedSpread = w.spread * 0.85; w.scopeIn = 0.13; w.scopeSpeed = 0.7; w.holdScope = true; w.draw *= 1.12; } },
  scope: { name: 'Marksman scope', text: 'Holds a long angle. Heavy, and poor on the move.', apply: (w) => { w.zoom = 2; w.sight = 'tube'; w.scopedSpread = w.spread * 0.6; w.scopeIn = 0.22; w.scopeSpeed = 0.45; w.holdScope = true; w.draw *= 1.22; w.moveSpread *= 1.15; pace(w, -0.02); } },
  low: { name: 'Low scope', text: 'Opens fast and lets you keep moving. Gives up pinpoint shots.', apply: (w) => { w.zoom = 1.9; w.scopeIn = 0.12; w.scopeSpeed = 0.7; w.scopedSpread = 0.32; } },
};
export const BARRELS: Record<BarrelId, Part> = {
  std: { name: 'Standard barrel', text: 'As the maker intended.', apply: none },
  comp: { name: 'Compensator', text: 'Tames a long spray. The first shot is less exact.', apply: (w) => { kick(w, 0.75, 0.88); w.bloom *= 0.85; w.spread = w.spread * 1.25 + 0.1; w.moveSpread *= 1.15; } },
  long: { name: 'Long barrel', text: 'Exact single shots from further away. Slow to carry.', apply: (w) => { w.spread *= 0.65; reach(w, 1.25); w.draw *= 1.25; pace(w, -0.04); } },
  short: { name: 'Short barrel', text: 'Quick in the hand and on the move. Fades sooner and kicks more.', apply: (w) => { w.draw *= 0.75; pace(w, 0.03); w.moveSpread *= 0.8; reach(w, 0.75); w.spread = w.spread * 1.25 + 0.1; kick(w, 1.12, 1.12); } },
  quiet: { name: 'Suppressor', text: 'No flash, no tracer, hard to place by ear. Every hit does less.', apply: (w) => { w.noise = 650; w.quiet = true; w.damage *= 0.93; reach(w, 0.75); w.draw *= 1.1; } },
  choke: { name: 'Tight choke', text: 'A narrower pattern. Less forgiving up close, and slower to pump.', apply: (w) => { w.spread *= 0.74; w.interval *= 1.12; w.draw *= 1.12; } },
  sawn: { name: 'Sawn-off', text: 'Fast and wide. Useless past the doorway.', apply: (w) => { w.draw *= 0.7; pace(w, 0.04); w.spread *= 1.3; reach(w, 0.8); kick(w, 1.2, 1.2); } },
  brake: { name: 'Muzzle brake', text: 'Stay on the scope between shots. The shots come slower.', apply: (w) => { w.holdScope = true; kick(w, 0.6, 0.6); w.interval *= 1.14; } },
  light: { name: 'Light barrel', text: 'Lighter to run with. No longer shoots through metal.', apply: (w) => { w.draw *= 0.8; pace(w, 0.05); w.pen = Math.min(w.pen, 1.2); kick(w, 1.2, 1.2); } },
  slick: { name: 'Slick rails', text: 'Faster discs for direct hits. They die after three bounces.', apply: (w) => { w.disc = { speed: DISC.speed * 1.3, bounces: 3 }; } },
  spring: { name: 'Spring rails', text: 'Discs keep bouncing for longer. They fly slower.', apply: (w) => { w.disc = { speed: DISC.speed * 0.82, bounces: 8 }; } },
};

/** What fits on each weapon. No part here may cancel the weakness that defines the weapon. */
export const FITS: Record<WeaponId, { optics: OpticId[]; barrels: BarrelId[] }> = {
  revolver: { optics: ['std', 'dot', 'scope'], barrels: ['std', 'long', 'short', 'comp'] },
  pistol: { optics: ['std', 'dot'], barrels: ['std', 'long', 'comp', 'quiet'] },
  autopistol: { optics: ['std', 'dot'], barrels: ['std', 'short', 'comp', 'quiet'] },
  shotgun: { optics: ['std', 'dot'], barrels: ['std', 'choke', 'sawn'] },
  smg: { optics: ['std', 'dot'], barrels: ['std', 'short', 'comp', 'quiet'] },
  carbine: { optics: ['std', 'dot', 'scope'], barrels: ['std', 'long', 'comp', 'quiet'] },
  longrifle: { optics: ['std', 'low'], barrels: ['std', 'brake', 'light'] },
  ricochet: { optics: ['std', 'dot'], barrels: ['std', 'slick', 'spring'] },
  blade: { optics: ['std'], barrels: ['std'] },
};
export const STOCK: Fit = ['std', 'std'];
export const STOCK_FITS: Fits = { primary: STOCK, side: STOCK };

/** The fit if this weapon can take it, otherwise null. Safe on anything a client sends. */
export function validFit(id: WeaponId, f: unknown): Fit | null {
  if (!Array.isArray(f) || f.length !== 2 || !FITS[id].optics.includes(f[0]) || !FITS[id].barrels.includes(f[1])) return null;
  return [f[0], f[1]];
}

const made = new Map<WeaponId, Map<string, WeaponDef>>();
/** The weapon as it handles with these parts on. */
export function fitted(id: WeaponId, fit: Fit = STOCK): WeaponDef {
  if (fit[0] === 'std' && fit[1] === 'std') return WEAPONS[id];
  let m = made.get(id); if (!m) made.set(id, (m = new Map()));
  const k = fit[0] + '+' + fit[1]; let w = m.get(k);
  if (!w) { w = { ...WEAPONS[id] }; BARRELS[fit[1]].apply(w); OPTICS[fit[0]].apply(w); m.set(k, w); }
  return w;
}

export interface Effect { text: string; good: boolean }
/** What a fit changes against the standard weapon, read from the real numbers so the menu cannot drift from the game. */
export function effects(id: WeaponId, fit: Fit): Effect[] {
  const a = WEAPONS[id], b = fitted(id, fit), out: Effect[] = [];
  const pct = (label: string, x: number, y: number, moreIsGood: boolean) => { const d = Math.round((y / x - 1) * 100); if (Number.isFinite(d) && d) out.push({ text: `${label} ${d > 0 ? '+' : '−'}${Math.abs(d)}%`, good: d > 0 === moreIsGood }); };
  const up = (w: WeaponDef) => w.recoil.reduce((s, r) => s + r[0], 0);
  if (b.zoom && b.zoom !== a.zoom) out.push({ text: `${b.zoom}× zoom`, good: b.zoom > (a.zoom ?? 1) });
  if (b.quiet) out.push({ text: 'Hides flash and tracer', good: true });
  if (b.holdScope && a.zoom) out.push({ text: 'Stays scoped between shots', good: true });
  if (b.zoom && a.zoom) {
    pct('Scope-in time', a.scopeIn ?? SCOPE.time, b.scopeIn ?? SCOPE.time, false);
    pct('Scoped walk speed', a.scopeSpeed ?? SCOPE.speed, b.scopeSpeed ?? SCOPE.speed, true);
    if (b.scopedSpread! > a.scopedSpread!) out.push({ text: 'Less exact when scoped', good: false });
  } else if (b.zoom) {
    pct('Aimed spread', a.spread, b.scopedSpread!, false);
    out.push({ text: `Walk speed −${Math.round((1 - (b.scopeSpeed ?? SCOPE.speed)) * 100)}% while aiming`, good: false });
  }
  pct('Damage', a.damage, b.damage, true);
  if (a.pellets === 1 && a.damage * a.head >= 100 && Math.round(b.damage * b.head) < 100) out.push({ text: 'Headshot no longer kills outright', good: false });
  pct('Time between shots', a.interval, b.interval, false);
  pct('Recoil', up(a), up(b), false);
  pct('Standing spread', a.spread, b.spread, false);
  pct('Moving spread', a.moveSpread, b.moveSpread, false);
  if (a.near < 2000) pct('Range', a.near, b.near, true);
  pct('Draw time', a.draw, b.draw, false);
  pct('Move speed', a.speed, b.speed, true);
  if (b.pen < a.pen) out.push({ text: 'Stopped by metal', good: false });
  if (b.disc) { pct('Disc speed', DISC.speed, b.disc.speed, true); out.push({ text: `${b.disc.bounces} bounces, not ${DISC.bounces}`, good: b.disc.bounces > DISC.bounces }); }
  return out.sort((x, y) => +y.good - +x.good);
}
/** Used when a weapon does not set its own. */
export const SCOPE = { time: 0.2, speed: 0.5 };
