import { MOVE } from './config.ts';
import { clamp, DEG, lerp } from './math.ts';

export type WeaponId = 'revolver' | 'pistol' | 'autopistol' | 'shotgun' | 'smg' | 'carbine' | 'longrifle' | 'ricochet' | 'blade';

export interface WeaponDef {
  id: WeaponId; name: string; kind: string; slot: 0 | 1 | 2; blurb: string;
  damage: number; head: number; leg: number; pellets: number;
  interval: number; auto: boolean; // seconds between shots, hold to fire
  mag: number; reserve: number; reload: number; shellReload?: boolean; draw: number;
  speed: number; // share of the base ground speed
  // Spread, in degrees from the crosshair
  spread: number; moveSpread: number; airSpread: number; duckMul: number; bloom: number; bloomMax: number; bloomDecay: number;
  recoil: [number, number][]; // [up, right] kick in degrees for each shot in a spray; the last part repeats
  recoilJitter: number; recoilReturn: number; // how fast the kick settles, per second
  near: number; far: number; farMul: number; // damage falls off between these distances
  pen: number; // how much material a shot can pass through (crate 1, thin metal 2)
  objMul: number; // damage multiplier against placed objects
  zoom?: number; scopedSpread?: number;
  aimMove?: number; // extra spread at a run while aiming. Set only when hip fire is loose and aiming is the main way to shoot
  sprintOut?: number; // seconds from sprinting until it can fire
  scopeIn?: number; scopeSpeed?: number; // seconds to raise the sight, and the share of speed kept while aiming
  sight?: 'dot' | 'tube'; // what the player sees while aiming; a tube blacks out the edges
  holdScope?: boolean; // stays aimed after a shot
  noise?: number; quiet?: boolean; // how far a shot is heard, and whether it hides its flash and tracer
  disc?: { speed: number; bounces: number };
  range: number;
}

const r = (...a: number[]): [number, number][] => { const o: [number, number][] = []; for (let i = 0; i < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };

/** Magazine sizes and loading follow the real guns (see buildGun). Damage, fire rate and spread are set for fair fights.
 *  One rule holds for every gun and part: a full-health player survives any single shot that isn't a headshot. */
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  revolver: {
    id: 'revolver', name: 'Magistrate', kind: 'Revolver', slot: 1, blurb: 'Six heavy, exact shots. A headshot ends it.',
    damage: 52, head: 2.4, leg: 0.8, pellets: 1, interval: 0.46, auto: false, mag: 6, reserve: 18, reload: 2.35, draw: 0.5, speed: 0.93,
    spread: 0.12, moveSpread: 3.2, airSpread: 7, duckMul: 0.7, bloom: 1.9, bloomMax: 3.4, bloomDecay: 5.5,
    recoil: r(4.2, 0.5), recoilJitter: 0.5, recoilReturn: 5, near: 900, far: 1600, farMul: 0.85, pen: 1.5, objMul: 1.2, range: 4000,
  },
  pistol: {
    id: 'pistol', name: 'Sidestep', kind: 'Semi-auto pistol', slot: 1, blurb: 'Stays accurate on the move. As fast as your finger.',
    damage: 24, head: 2.6, leg: 0.85, pellets: 1, interval: 0.13, auto: false, mag: 13, reserve: 52, reload: 1.35, draw: 0.28, speed: 0.98,
    spread: 0.35, moveSpread: 0.75, airSpread: 2.6, duckMul: 0.8, bloom: 0.55, bloomMax: 2.6, bloomDecay: 6,
    recoil: r(1.0, 0.2, 1.1, -0.2), recoilJitter: 0.25, recoilReturn: 8, near: 500, far: 1100, farMul: 0.65, pen: 0.8, objMul: 0.8, range: 3000,
  },
  autopistol: {
    id: 'autopistol', name: 'Hornet', kind: 'Automatic pistol', slot: 1, blurb: 'Nineteen rounds in one second. Point blank only.',
    damage: 14, head: 2, leg: 0.85, pellets: 1, interval: 0.052, auto: true, mag: 19, reserve: 76, reload: 1.55, draw: 0.32, speed: 0.98,
    spread: 1.1, moveSpread: 0.9, airSpread: 2.4, duckMul: 0.85, bloom: 0.3, bloomMax: 4, bloomDecay: 5,
    recoil: r(0.5, 0.1, 0.7, 0.2, 0.9, 0.35, 0.9, 0.4, 0.8, -0.3, 0.7, -0.5, 0.6, -0.4, 0.6, 0.4), recoilJitter: 0.25, recoilReturn: 6, near: 220, far: 700, farMul: 0.45, pen: 0.4, objMul: 0.7, range: 2500,
  },
  shotgun: {
    id: 'shotgun', name: 'Doorman', kind: 'Pump shotgun', slot: 0, blurb: 'Owns a doorway. Loads shell by shell, so you can stop early.',
    damage: 10, head: 1.2, leg: 0.9, pellets: 9, interval: 0.6, auto: false, mag: 6, reserve: 24, reload: 0.5, shellReload: true, draw: 0.5, speed: 0.96,
    spread: 2.4, moveSpread: 0.4, airSpread: 0.9, duckMul: 0.92, bloom: 0, bloomMax: 0, bloomDecay: 5,
    recoil: r(3.6, 0.4), recoilJitter: 0.5, recoilReturn: 6, near: 260, far: 700, farMul: 0.25, pen: 0, objMul: 1.3, range: 1800,
  },
  smg: {
    id: 'smg', name: 'Ratchet', kind: 'SMG', slot: 0, blurb: 'Fire while you strafe. Fades past mid range.',
    damage: 21, head: 1.9, leg: 0.85, pellets: 1, interval: 0.075, auto: true, mag: 30, reserve: 90, reload: 1.9, draw: 0.4, speed: 0.95,
    spread: 0.6, moveSpread: 0.75, airSpread: 2.6, duckMul: 0.85, bloom: 0.13, bloomMax: 1.6, bloomDecay: 5,
    recoil: r(0.35, 0, 0.5, 0.1, 0.65, -0.15, 0.7, -0.3, 0.65, -0.4, 0.5, -0.35, 0.35, 0.3, 0.3, 0.5, 0.3, 0.55, 0.3, 0.4, 0.25, -0.4, 0.25, -0.5), recoilJitter: 0.1, recoilReturn: 5.5, near: 380, far: 950, farMul: 0.55, pen: 0.6, objMul: 0.8, range: 3000,
  },
  carbine: {
    id: 'carbine', name: 'Lancer', kind: 'Assault carbine', slot: 0, blurb: 'Stop, tap, win. Learn the spray and it pays you back.',
    damage: 24, head: 4.2, leg: 0.8, pellets: 1, interval: 0.085, auto: true, mag: 30, reserve: 90, reload: 2.3, draw: 0.6, speed: 0.87,
    spread: 0.28, moveSpread: 4.4, airSpread: 8, duckMul: 0.75, bloom: 0.17, bloomMax: 1.5, bloomDecay: 5,
    recoil: r(0.55, 0.05, 0.85, 0.1, 1.15, -0.1, 1.2, -0.15, 1.05, 0.3, 0.8, 0.6, 0.45, 0.8, 0.3, 0.7, 0.3, -0.5, 0.25, -0.95, 0.25, -1.0, 0.25, -0.8, 0.25, -0.4, 0.25, 0.8, 0.25, 0.9, 0.25, 0.5), recoilJitter: 0.07, recoilReturn: 5, near: 1200, far: 2000, farMul: 0.8, pen: 1.4, objMul: 1, range: 4000,
  },
  longrifle: {
    id: 'longrifle', name: 'Longbow', kind: 'Precision rifle', slot: 0, blurb: 'Two hits kill at any distance, or one to the head. Loads round by round.',
    damage: 85, head: 2.5, leg: 0.75, pellets: 1, interval: 1, auto: false, mag: 5, reserve: 15, reload: 0.55, shellReload: true, draw: 0.75, speed: 0.82,
    spread: 4.5, moveSpread: 7, airSpread: 12, duckMul: 0.8, bloom: 0, bloomMax: 0, bloomDecay: 5,
    recoil: r(5, 0.3), recoilJitter: 0.3, recoilReturn: 4, near: 4000, far: 5000, farMul: 1, pen: 2.2, objMul: 1.5, zoom: 3.2, scopedSpread: 0.03, sight: 'tube', range: 5000,
  },
  ricochet: {
    id: 'ricochet', name: 'Bank Shot', kind: 'Break-open launcher', slot: 0, blurb: 'One round at a time, and it bounces around corners. Two hits kill, or one to the head.',
    damage: 85, head: 1.4, leg: 1, pellets: 1, interval: 0.3, auto: false, mag: 1, reserve: 16, reload: 1.05, draw: 0.5, speed: 0.92,
    spread: 0.15, moveSpread: 0.3, airSpread: 0.6, duckMul: 1, bloom: 0, bloomMax: 0, bloomDecay: 5,
    recoil: r(1.6, 0.2), recoilJitter: 0.2, recoilReturn: 7, near: 4000, far: 5000, farMul: 1, pen: 0, objMul: 1, range: 4000,
  },
  blade: {
    id: 'blade', name: 'Blade', kind: 'Melee', slot: 2, blurb: 'Fastest on your feet. Double damage from behind.',
    damage: 45, head: 1, leg: 1, pellets: 1, interval: 0.5, auto: true, mag: 0, reserve: 0, reload: 0, draw: 0.2, speed: 1,
    spread: 0, moveSpread: 0, airSpread: 0, duckMul: 1, bloom: 0, bloomMax: 0, bloomDecay: 5,
    recoil: r(0, 0), recoilJitter: 0, recoilReturn: 8, near: 100, far: 100, farMul: 1, pen: 0, objMul: 1, range: 74,
  },
};
/** How each gun handles when aiming down sights is the main way to shoot. Every gun keeps its job:
 *  the Ratchet stays good on the move, the Lancer rewards stopping, the Doorman works from the hip. Heavy guns come up slower. */
const AIMED: Partial<Record<WeaponId, Partial<WeaponDef>>> = {
  carbine: { damage: 20, head: 5.1, interval: 0.115, spread: 2.3, zoom: 1.25, scopedSpread: 0.12, aimMove: 3, scopeIn: 0.28, scopeSpeed: 0.55, sprintOut: 0.22, holdScope: true, blurb: 'Stop, aim, win. Learn the spray and it pays you back.' },
  smg: { interval: 0.085, spread: 1.35, zoom: 1.15, scopedSpread: 0.65, aimMove: 0.7, scopeIn: 0.17, scopeSpeed: 0.8, sprintOut: 0.14, holdScope: true, blurb: 'Quick to aim, and good on the move. Fades past mid range.' },
  shotgun: { interval: 0.45, near: 300, spread: 1.9, zoom: 1.1, scopedSpread: 1.5, aimMove: 0.3, scopeIn: 0.15, scopeSpeed: 0.7, sprintOut: 0.17, holdScope: true, blurb: 'Two quick blasts own a doorway, even from the hip. Loads shell by shell, so you can stop early.' },
  longrifle: { interval: 0.6, reload: 0.4, draw: 0.45, speed: 0.94, spread: 9, aimMove: 0.9, scopeIn: 0.16, scopeSpeed: 0.55, sprintOut: 0.3 },
  ricochet: { reload: 0.42, speed: 0.95, spread: 1.1, zoom: 1.15, scopedSpread: 0.15, aimMove: 0.3, scopeIn: 0.22, scopeSpeed: 0.65, sprintOut: 0.2, holdScope: true },
  revolver: { spread: 1.7, zoom: 1.2, scopedSpread: 0.1, aimMove: 1.8, scopeIn: 0.19, scopeSpeed: 0.7, sprintOut: 0.15, holdScope: true },
  pistol: { spread: 0.9, zoom: 1.15, scopedSpread: 0.28, aimMove: 0.5, scopeIn: 0.13, scopeSpeed: 0.85, sprintOut: 0.1, holdScope: true },
  autopistol: { spread: 1.3, zoom: 1.1, scopedSpread: 0.8, aimMove: 0.6, scopeIn: 0.13, scopeSpeed: 0.82, sprintOut: 0.1, holdScope: true },
};
const PLAIN = Object.fromEntries(Object.entries(WEAPONS).map(([k, w]) => [k, { ...w }])) as Record<WeaponId, WeaponDef>;
/** Switches every weapon between aimed and arena handling. Called by applyMove. */
export function setAiming(on: boolean) {
  for (const id in WEAPONS) { const w = WEAPONS[id as WeaponId] as any; for (const k in w) delete w[k]; Object.assign(w, PLAIN[id as WeaponId], on ? AIMED[id as WeaponId] : null); }
}
setAiming(MOVE.aiming > 0);
export const PRIMARIES: WeaponId[] = ['carbine', 'smg', 'shotgun', 'longrifle', 'ricochet'];
export const SIDEARMS: WeaponId[] = ['revolver', 'pistol', 'autopistol'];

export const DISC = { speed: 1150, bounces: 5, perBounce: 5, maxDamage: 95, life: 2.4, radius: 9 };

/** Current half-angle of the shot cone, in radians. */
export function spreadOf(w: WeaponDef, speed: number, onGround: boolean, duck: number, bloom: number, scope: number): number {
  if (w.aimMove !== undefined) {
    const mv = clamp((speed / (MOVE.maxSpeed * w.speed) - 0.12) / 0.6, 0, 1.4), k = 1 - w.duckMul;
    return (lerp(w.spread, w.scopedSpread!, scope) + lerp(w.moveSpread, w.aimMove, scope) * mv + bloom * (1 - 0.4 * scope) + (onGround ? 0 : w.airSpread)) * (onGround ? 1 - k * duck : 1) * DEG;
  }
  const base = w.scopedSpread !== undefined && scope >= 1 ? w.scopedSpread : w.spread;
  // Below about a third of full speed a shot counts as standing still, which is what makes counter-strafing pay.
  const mv = clamp((speed / (250 * w.speed) - 0.3) / 0.6, 0, 1.2);
  let s = base + w.moveSpread * mv + bloom;
  if (!onGround) s += w.airSpread; else s *= 1 - (1 - w.duckMul) * duck;
  return s * DEG;
}
export const falloff = (w: WeaponDef, d: number) => d <= w.near ? 1 : d >= w.far ? w.farMul : 1 + (w.farMul - 1) * (d - w.near) / (w.far - w.near);
