// Draws fitted sights and barrels on a gun, and the picker that chooses them.
// Order when dressing a gun: buildGun, then any skin on its body, then fitGun.
import * as T from 'three';
import { BARRELS, effects, FITS, OPTICS, STOCK, type BarrelId, type Fit, type OpticId } from '../shared/attachments.ts';
import type { SkinId } from '../shared/skins.ts';
import { WEAPONS, type WeaponId } from '../shared/weapons.ts';
import { h } from './hud.ts';
import { box, buildGun, DARK, group, LIGHT, paint, STEEL, tube, type Gun } from './models.ts';
import { applySkin, carrySkin, skinAccent, type SkinView } from './skins.ts';

let glass: T.MeshBasicMaterial | null = null;
/** Nearly clear, so what is behind it keeps its colors. */
const lens = () => (glass ??= new T.MeshBasicMaterial({ color: 0xaee4ff, transparent: true, opacity: 0.07, depthWrite: false }));

/** Extra height for a red dot. It lifts the line of aim clear of the gun, and of the fixed front sight on the two that have one. */
const RISER: Partial<Record<WeaponId, number>> = { carbine: 1.55, smg: 0.85, shotgun: 0.45, ricochet: 0.45, revolver: 0.3 };
/** Where the eye goes behind the built-in sights: height and how far forward, in the gun's inches. */
const IRON: Partial<Record<WeaponId, [number, number]>> = { carbine: [4.42, -1.5], smg: [3.95, -1], shotgun: [2.78, 1], ricochet: [4.42, 4], revolver: [3.08, -0.3], pistol: [2.36, -0.9], autopistol: [2.3, -1.1] };
/** A group inside a moving part that is still drawn in the gun's own units, whatever scale and offset the part has. */
function inside(gun: Gun, part: T.Object3D): T.Group {
  gun.root.updateMatrixWorld(true); const g = group(part);
  g.applyMatrix4(part.matrixWorld.clone().invert().multiply(gun.root.matrixWorld)); return g;
}

function addOptic(gun: Gun, id: WeaponId, o: OpticId, trim: T.Material) {
  const [y0, z] = gun.mount, up = o === 'dot' ? RISER[id] ?? 0 : 0, y = y0 + up, k = 0.8, wrap = inside(gun, gun.parts.slide ?? gun.parts.barrel ?? gun.root), g = group(wrap, 0, y, z), dark = DARK(), front = paint(0x9fdcff, 0.05, 0.2, 0.3); g.scale.setScalar(k);
  if (up) box(g, dark, 0.8, up / k + 0.1, 2, 0, -up / k / 2, 0);
  if (o === 'dot') {
    // A wide window in a thin frame. The dot itself is drawn by the HUD at the exact point of aim, so it is always small and sharp
    box(g, dark, 1.2, 0.3, 2.4, 0, 0.15, 0); for (const s of [-1, 1]) box(g, dark, 0.11, 1.8, 0.6, s * 1.12, 1.15, -0.5, 0, 0.04); for (const q of [0.29, 2.05]) box(g, dark, 2.35, 0.11, 0.6, 0, q, -0.5, 0, 0.04); box(g, trim, 1.3, 0.2, 0.2, 0, 0.14, -1.25, 0, 0.05);
    const p = new T.Mesh(new T.PlaneGeometry(2.14, 1.66), lens()); p.position.set(0, 1.17, -0.6); g.add(p);
  } else {
    const L = o === 'scope' ? 5.6 : 5, r = o === 'scope' ? 0.62 : 0.72, c = 1.5;
    tube(g, dark, r, L, 0, c, 0); tube(g, dark, r * 1.5, 1.7, 0, c, -L / 2 - 0.5, r * 1.15); tube(g, dark, r * 1.35, 1.3, 0, c, L / 2 + 0.3); tube(g, trim, r * 1.53, 0.25, 0, c, -L / 2 - 1.2); tube(g, front, r * 1.25, 0.1, 0, c, -L / 2 - 1.36);
    box(g, dark, 0.45, 0.5, 0.45, 0, c + r + 0.15, -0.2); for (const q of [-1.5, 1.5]) box(g, dark, 0.5, c - 0.2, 0.7, 0, (c - 0.2) / 2, q);
  }
  gun.parts.optic = wrap; gun.aim = [0, y + (o === 'dot' ? 1.2 : 1.5) * k, z]; if (o === 'dot') gun.eye = 8;
}

/** Grows a new barrel from gun.bore, in the finish the old one had. */
function addBarrel(gun: Gun, id: WeaponId, b: BarrelId, metal: T.Material, trim: T.Material) {
  const { y, z: z0, r, end } = gun.bore, g = inside(gun, gun.parts.barrel ?? gun.root), dark = DARK(), light = LIGHT(), len = z0 - end;
  const pipe = (rad: number, a: number, e: number, m: T.Material = metal, r2 = rad) => tube(g, m, rad, a - e, 0, y, (a + e) / 2, r2, 18), hole = (e: number, rad = r * 0.6) => pipe(rad, e + 0.02, e - 0.02, dark);
  let tip = end;
  // The revolver's lug, rib and blade, and the shotgun's bead, follow the barrel to its new end
  const dress = (e: number) => { if (id === 'revolver') { const m = (z0 + e) / 2, l = z0 - e - 0.15; box(g, metal, 0.66, 1.05, l, 0, y - 0.62, m, 0, 0.12); box(g, metal, 0.38, 0.4, l, 0, y + 0.52, m, 0, 0.04); box(g, dark, 0.17, 0.4, 0.8, 0, y + 0.9, e + 0.7, 0, 0.03); } if (id === 'shotgun') box(g, trim, 0.2, 0.25, 0.25, 0, y + r + 0.1, e + 0.5, 0, 0.08); };
  switch (b) {
    case 'long': tip = end - Math.max(1.8, len * 0.38); pipe(r, z0, tip); dress(tip); pipe(r * 1.22, tip + 0.7, tip, trim); break;
    case 'short': tip = z0 - len * 0.4; pipe(r, z0, tip); dress(tip); pipe(r * 1.22, tip + 0.3, tip, trim); break;
    case 'comp': { const s = Math.max(0.58, r * 1.55), a = end + 0.3; tip = a - 2.3; pipe(r, z0, a); dress(a); pipe(s, a, tip, dark); for (let i = 0; i < 3; i++) { const q = a - 0.55 - i * 0.6; box(g, light, s * 1.1, 0.12, 0.28, 0, y + s * 0.95, q, 0, 0.04); for (const x of [-1, 1]) box(g, light, 0.12, s * 0.8, 0.28, x * s * 0.95, y, q, 0, 0.04); } pipe(s * 1.06, a, a - 0.22, trim); break; }
    case 'quiet': { const s = id === 'carbine' ? 0.8 : 0.72, a = end + (id === 'carbine' ? 2.2 : 0.15); tip = a - (id === 'carbine' ? 7.4 : 6); pipe(r, z0, a); pipe(s, a, tip, dark); pipe(s * 1.06, a, a - 0.5, trim); for (let i = 0; i < 3; i++) pipe(s * 1.03, a - 1.1 - i * 0.45, a - 1.25 - i * 0.45, STEEL()); break; }
    case 'choke': tip = end - 1.2; pipe(r, z0, end + 1); dress(end + 1.2); pipe(r * 1.15, end + 1, tip, dark, r * 1.5); pipe(r * 1.3, end + 1.2, end + 0.95, trim); break;
    case 'sawn': tip = -17.2; pipe(r, z0, tip); pipe(r * 1.08, tip + 0.3, tip, trim); break;
    case 'brake': tip = end - 1.6; pipe(r, z0, end + 1.4, metal, r * 0.85); pipe(r * 1.35, end + 1.6, end + 1.2, trim); pipe(r, end + 1.3, tip, dark); for (const q of [0.5, -0.9]) box(g, dark, 1.7, 1, 0.9, 0, y, end + q, 0, 0.2); break;
    case 'light': tip = end + 4; pipe(r * 0.85, z0, tip, metal, r * 0.7); for (let i = 0; i < 4; i++) pipe(r * 0.95, -15.8 - i * 0.9, -16.1 - i * 0.9, dark); pipe(r * 0.95, tip + 0.4, tip, trim); break;
    case 'tube': tip = end - 3.6; pipe(r, z0, tip); for (let i = 0; i < 3; i++) pipe(r * 1.05, end + 2 - i * 1.6, end + 1.6 - i * 1.6, dark); pipe(r * 1.1, tip + 0.6, tip, trim); break;
    case 'stub': tip = -13.2; pipe(r, z0, tip); pipe(r * 1.12, tip + 0.4, tip, trim); break;
  }
  hole(tip, b === 'tube' || b === 'stub' ? r * 0.84 : r * 0.6); gun.parts.fitBarrel = g; gun.muzzle.position.set(0, y, tip - 0.2);
}

/**
 * Puts the chosen parts on a gun from buildGun. `accent` may come from a skin and only colors the trim rings.
 * Parts live in parts.optic and parts.fitBarrel; parts.barrel is the launcher's own hinge.
 */
export function fitGun(gun: Gun, id: WeaponId, fit: Fit = STOCK, accent?: T.Material): Gun {
  const trim = accent ?? paint(0x8b949a, 0.35, 0.6), { sight, tip } = gun.parts;
  if (fit[0] !== 'std') { sight?.removeFromParent(); addOptic(gun, id, fit[0], trim); }
  if (fit[1] !== 'std') { const old = tip?.children.find((o) => o instanceof T.Mesh) as T.Mesh | undefined; tip?.removeFromParent(); addBarrel(gun, id, fit[1], (old?.material as T.Material) ?? STEEL(), trim); }
  if (!gun.aim && IRON[id]) { const k = gun.root.children[0].scale.x, [y, f] = IRON[id]!; gun.aim = [0, y * k, -f * k]; }
  for (const p of [gun.parts.optic, gun.parts.fitBarrel]) if (p) p.userData.noSkin = true;
  return gun;
}
/** A gun ready to show. The skin goes on before the parts, so a new barrel takes over the finish of the old one. */
export function buildFitted(id: WeaponId, fit: Fit = STOCK, skin?: SkinId | null, view: SkinView = 'show'): Gun {
  const gun = buildGun(id); applySkin(gun.root, skin, view); fitGun(gun, id, fit, skinAccent(skin));
  if (gun.parts.fitBarrel) carrySkin(gun.root, gun.parts.fitBarrel); return gun;
}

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
