// Draws fitted sights and barrels on a gun, and the picker that chooses them.
// Order when dressing a gun: buildGun, then any skin on its body, then fitGun.
import * as T from 'three';
import { BARRELS, effects, FITS, OPTICS, STOCK, type BarrelId, type Fit, type OpticId } from '../shared/attachments.ts';
import { WEAPONS, type WeaponId } from '../shared/weapons.ts';
import { h } from './hud.ts';
import { box, buildGun, group, paint, tube, type Gun } from './models.ts';

/** Where a sight sits: height of the mounting surface and distance along the gun. */
const MOUNT: Record<WeaponId, [number, number]> = { revolver: [2.0, -1.6], pistol: [2.45, -0.9], autopistol: [2.45, -0.7], shotgun: [1.95, -2], smg: [2.35, -3], carbine: [2.65, -3.4], longrifle: [2.35, -2.8], ricochet: [2.55, -7.4], blade: [0, 0] };
/** Bore height, where the barrel leaves the body, its radius, and where the standard one ends. */
const BORE: Record<WeaponId, [number, number, number, number]> = { revolver: [1.75, -3.6, 0.62, -11.8], pistol: [1.75, -6.6, 0.42, -7.6], autopistol: [1.75, -6.1, 0.42, -8], shotgun: [1.55, -4.6, 0.72, -21.5], smg: [1.3, -7.8, 0.6, -13.1], carbine: [1.2, -14.8, 0.42, -22.4], longrifle: [1.75, -6.6, 0.55, -28.9], ricochet: [1, 0, 0, -10], blade: [0, 0, 0, 0] };

let glass: T.MeshStandardMaterial | null = null;
const lens = () => (glass ??= new T.MeshStandardMaterial({ color: 0x9fdcff, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.16, depthWrite: false }));

function addOptic(gun: Gun, id: WeaponId, o: OpticId, trim: T.Material) {
  const [y, z] = MOUNT[id], g = group(gun.parts.slide ?? gun.root, 0, y, z), dark = paint(0x23292d, 0.6, 0.25), front = paint(0x9fdcff, 0.05, 0.2, 0.3);
  if (o === 'dot') {
    box(g, dark, 1.2, 0.4, 2.6, 0, 0.2, 0); for (const s of [-1, 1]) box(g, dark, 0.2, 1.7, 0.9, s * 0.95, 1.2, -0.5, 0, 0.06); box(g, dark, 2.1, 0.2, 0.9, 0, 2.1, -0.5, 0, 0.06); box(g, trim, 1.9, 0.3, 0.3, 0, 0.5, 0.95, 0, 0.06);
    const p = new T.Mesh(new T.PlaneGeometry(1.7, 1.55), lens()); p.position.set(0, 1.25, -0.6); g.add(p); const d = new T.Mesh(new T.SphereGeometry(0.07, 8, 6), paint(0xff4a34, 0.4, 0, 1.8)); d.position.set(0, 1.25, -0.55); g.add(d);
  } else {
    const L = o === 'scope' ? 5.6 : 5, r = o === 'scope' ? 0.62 : 0.78, c = o === 'scope' ? 1.45 : 1.65;
    tube(g, dark, r, L, 0, c, 0); tube(g, dark, r * 1.5, 1.7, 0, c, -L / 2 - 0.5, r * 1.15); tube(g, dark, r * 1.35, 1.3, 0, c, L / 2 + 0.3); tube(g, trim, r * 1.53, 0.25, 0, c, -L / 2 - 1.2); tube(g, front, r * 1.25, 0.1, 0, c, -L / 2 - 1.36);
    box(g, dark, 0.45, 0.5, 0.45, 0, c + r + 0.15, -0.2); for (const q of [-1.5, 1.5]) box(g, dark, 0.5, c - 0.2, 0.7, 0, (c - 0.2) / 2, q);
  }
  gun.parts.optic = g; gun.aim = [0, y + (o === 'dot' ? 1.25 : o === 'scope' ? 1.45 : 1.65), z];
}

function addBarrel(gun: Gun, id: WeaponId, b: BarrelId, trim: T.Material) {
  const [y, z0, r, end] = BORE[id], g = group(gun.root), steel = paint(0x59626a, 0.36, 0.55), dark = paint(0x23292d, 0.6, 0.25), light = paint(0xc3cacb, 0.3, 0.6);
  const pipe = (rad: number, a: number, e: number, m: T.Material = steel, r2 = rad) => tube(g, m, rad, a - e, 0, y, (a + e) / 2, r2);
  let tip = end;
  const post = (z: number) => { if (id === 'revolver' || id === 'shotgun') box(g, dark, 0.2, 0.55, 0.6, 0, y + r + 0.35, z); };
  // Shapes the standard barrel had around the bore, carried over so the gun still reads as itself
  const rib = (e: number) => { if (id === 'revolver') { box(g, light, 0.5, 0.55, z0 - e - 0.5, 0, 2.45, (z0 + e) / 2); box(g, steel, 0.8, 0.8, z0 - e - 1, 0, 0.85, (z0 + e) / 2 + 0.4); } if (id === 'shotgun') tube(g, dark, 0.62, z0 - Math.max(e + 1, -18.2), 0, 0.1, (z0 + Math.max(e + 1, -18.2)) / 2); };
  switch (b) {
    case 'long': tip = end - (id === 'pistol' ? 3.4 : 5); pipe(r, z0, tip); rib(tip); for (let i = 0; i < 3; i++) pipe(r * 1.25, z0 - 1 - i * 1.1 - (id === 'pistol' ? 0 : 1), z0 - 1.4 - i * 1.1 - (id === 'pistol' ? 0 : 1), dark); pipe(r * 1.3, tip + 0.9, tip, trim); post(tip + 0.7); break;
    case 'short': tip = z0 + (end - z0) * 0.42; pipe(r, z0, tip); rib(tip); pipe(r * 1.35, tip + 0.6, tip, trim); post(tip + 0.6); break;
    case 'comp': { const s = id === 'carbine' || id === 'smg' ? 1.05 : 0.95, a = end + 0.8; tip = a - 3.2; pipe(r, z0, a); rib(a); pipe(s, a, tip, dark); for (let i = 0; i < 3; i++) { box(g, light, s * 1.2, 0.2, 0.4, 0, y + s * 0.93, a - 0.7 - i * 0.85, 0, 0.05); for (const q of [-1, 1]) box(g, light, 0.2, s * 0.9, 0.4, q * s * 0.93, y, a - 0.7 - i * 0.85, 0, 0.05); } pipe(s * 1.06, a, a - 0.3, trim); post(a + 0.8); break; }
    case 'quiet': { const s = id === 'pistol' || id === 'autopistol' ? 1.05 : 1.2, a = id === 'carbine' ? -17.4 : z0 - 0.5; tip = a - (id === 'carbine' ? 8.4 : 7.2); pipe(r, z0, a); pipe(s, a, tip, dark); pipe(s * 1.05, a, a - 0.7, trim); pipe(s * 0.8, tip + 0.05, tip - 0.25, dark); for (let i = 0; i < 3; i++) pipe(s * 1.03, a - 1.6 - i * 0.6, a - 1.8 - i * 0.6, steel); break; }
    case 'choke': tip = end - 1.4; pipe(r, z0, tip + 2.8); rib(end); pipe(r * 1.18, tip + 2.8, tip, dark, r * 1.45); pipe(r * 1.35, tip + 3, tip + 2.7, trim); post(tip + 3.6); break;
    case 'sawn': tip = -14.2; pipe(r, z0, tip); rib(tip); pipe(r * 1.06, tip + 0.35, tip, trim); break;
    case 'brake': tip = end - 1.6; pipe(r, z0, end + 2.6); pipe(0.8, end + 3, end + 2.4, trim); for (const q of [1.7, -0.2]) box(g, dark, 2.5, 1.5, 1.3, 0, y, end + q, 0, 0.3); pipe(0.62, end + 2.4, tip, dark); break;
    case 'light': tip = -21.5; pipe(r * 0.85, z0, tip); for (let i = 0; i < 5; i++) pipe(r * 1.05, -12.4 - i * 1.5, -12.8 - i * 1.5, dark); pipe(r * 1.15, tip + 0.7, tip, trim); break;
    case 'slick': tip = -13; for (const s of [-1.5, 1.5]) { box(g, light, 0.45, 0.3, 12.6, s, 1, -6.5); box(g, trim, 0.55, 0.9, 0.5, s, 1, -12.6); } break;
    case 'spring': tip = -10; for (const s of [-1.5, 1.5]) { box(g, steel, 0.3, 0.25, 9, s, 1, -4.8); for (let i = 0; i < 9; i++) tube(g, i % 4 ? light : trim, 0.42, 0.28, s * 1.2, 1, -1.2 - i * 0.95); } break;
  }
  gun.parts.barrel = g; gun.muzzle.position.set(0, y, tip - 0.2);
}

/** Puts the chosen parts on a gun from buildGun. `accent` may come from a skin and only colors the trim rings. */
export function fitGun(gun: Gun, id: WeaponId, fit: Fit = STOCK, accent?: T.Material): Gun {
  const trim = accent ?? paint(0x8b949a, 0.35, 0.6);
  if (fit[0] !== 'std') { gun.parts.sight?.removeFromParent(); addOptic(gun, id, fit[0], trim); }
  if (fit[1] !== 'std') { gun.parts.tip?.removeFromParent(); addBarrel(gun, id, fit[1], trim); }
  for (const p of [gun.parts.optic, gun.parts.barrel]) if (p) p.userData.noSkin = true;
  return gun;
}
export const buildFitted = (id: WeaponId, fit: Fit = STOCK) => fitGun(buildGun(id), id, fit);

/** Choices for one weapon. It redraws itself, so the page around it keeps its scroll position. */
export function mountFitPicker(host: HTMLElement, id: WeaponId, get: () => Fit, set: (f: Fit) => void, picture: (id: WeaponId, fit: Fit) => string) {
  const root = h('div', 'fit', '', host), view = h('div', 'fitview', '', root), img = h('img', '', '', view) as HTMLImageElement, side = h('div', 'fitside', '', root);
  img.alt = `${WEAPONS[id].name} with the chosen parts`;
  const redraw = (): void => {
    const f = get(), at = side.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.k : undefined; img.src = picture(id, f); side.replaceChildren();
    const row = <K extends string>(label: string, ids: K[], cur: K, defs: Record<K, { name: string; text: string }>, make: (k: K) => Fit) => {
      const w = h('div', 'fitrow', '', side); w.setAttribute('role', 'group'); w.setAttribute('aria-label', label); h('b', '', label, w); const p = h('div', 'parts', '', w);
      for (const k of ids) { const b = h('button', k === cur ? 'on' : '', k === 'std' ? 'Standard' : defs[k].name, p); b.dataset.k = `${label}-${k}`; b.setAttribute('aria-pressed', String(k === cur)); b.onclick = () => { set(make(k)); redraw(); }; }
      if (cur !== 'std') h('p', '', defs[cur].text, w);
    };
    row('Sight', FITS[id].optics, f[0], OPTICS, (k) => [k, f[1]]); row('Barrel', FITS[id].barrels, f[1], BARRELS, (k) => [f[0], k]);
    const e = effects(id, f), t = h('div', 'trade', '', side); if (!e.length) h('p', '', 'Standard parts. No gains, no costs.', t);
    else for (const [n, good] of [['Gains', true], ['Costs', false]] as const) { const c = h('div', good ? 'gain' : 'cost', '', t); h('b', '', n, c); for (const x of e) if (x.good === good) h('span', '', x.text, c); }
    if (at) (side.querySelector(`[data-k="${at}"]`) as HTMLElement | null)?.focus();
  };
  redraw();
}
