// Weapons and characters, built from simple shapes. The same gun model is used in first and third person.
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHARACTERS, type CharId } from '../shared/characters.ts';
import type { Fit } from '../shared/attachments.ts';
import { clamp } from '../shared/math.ts';
import { bodyShape } from '../shared/hit.ts';
import type { ActId } from '../shared/motions.ts';
import type { Worn } from '../shared/skins.ts';
import type { WeaponId } from '../shared/weapons.ts';
import { buildFitted } from './attachments.ts';
import { Hand, Items, SEEN } from './motion.ts';

const mats = new Map<string, T.MeshStandardMaterial>();
export function paint(color: number, rough = 0.6, metal = 0, glow = 0): T.MeshStandardMaterial {
  const k = `${color}|${rough}|${metal}|${glow}`; let m = mats.get(k);
  if (!m) { m = new T.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); if (glow) { m.emissive.setHex(color); m.emissiveIntensity = glow; } mats.set(k, m); }
  return m;
}
export const STEEL = () => zone('metal', paint(0x7d8890, 0.32, 0.6)), DARK = () => zone('dark', paint(0x2a2f33, 0.5, 0.35)), LIGHT = () => zone('metal', paint(0xd2d8d8, 0.25, 0.7)), GRIP = () => zone('grip', paint(0x2c2a29, 0.85));

/** A box with softened edges, so light catches the corners. */
function bevel(w: number, h: number, d: number, b = 0.12): T.BufferGeometry {
  b = Math.min(b, w / 2.2, h / 2.2);
  const s = new T.Shape(), x = w / 2 - b, y = h / 2 - b;
  s.moveTo(-x, -y - b); s.lineTo(x, -y - b); s.lineTo(x + b, -y); s.lineTo(x + b, y); s.lineTo(x, y + b); s.lineTo(-x, y + b); s.lineTo(-x - b, y); s.lineTo(-x - b, -y);
  const g = new T.ExtrudeGeometry(s, { depth: d - 2 * Math.min(b, d / 3), bevelEnabled: true, bevelSize: 0.001, bevelThickness: Math.min(b, d / 3), bevelSegments: 1 });
  g.translate(0, 0, -(d - 2 * Math.min(b, d / 3)) / 2); return g;
}
function add(p: T.Object3D, g: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): T.Mesh {
  const o = new T.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; p.add(o); return o;
}
export const box = (p: T.Object3D, m: T.Material, w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, b = 0.12) => add(p, bevel(w, h, d, b), m, x, y, z, rx);
export const tube = (p: T.Object3D, m: T.Material, r: number, l: number, x = 0, y = 0, z = 0, r2 = r, seg = 14) => add(p, new T.CylinderGeometry(r2, r, l, seg), m, x, y, z, -Math.PI / 2);
export const group = (p: T.Object3D, x = 0, y = 0, z = 0) => { const g = new T.Group(); g.position.set(x, y, z); p.add(g); return g; };

/** What a surface is for, so a skin knows what to repaint. Unmarked is the gun's main surface; 'keep' is never repainted. */
export function zone<M extends T.Material>(k: 'metal' | 'dark' | 'grip' | 'keep', m: M): M { m.name = k; return m; }

/**
 * A slab cut to a side profile. Points are [forward, up] pairs in inches, so real side views can be copied directly.
 * `w` is the thickness, `b` how far the edges are rounded, `cut` holes through it.
 */
function plate(p: T.Object3D, m: T.Material, w: number, pts: number[], x = 0, b = 0.08, cut: number[][] = []): T.Mesh {
  const trace = (o: T.Path, a: number[]) => { o.moveTo(a[0], a[1]); for (let i = 2; i < a.length; i += 2) o.lineTo(a[i], a[i + 1]); o.closePath(); };
  const s = new T.Shape(); trace(s, pts); for (const c of cut) { const h = new T.Path(); trace(h, c); s.holes.push(h); }
  b = Math.min(b, w / 2.2); const g = new T.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelOffset: -b, bevelThickness: b, bevelSegments: 2 });
  g.translate(0, 0, -(w - 2 * b) / 2); g.rotateY(Math.PI / 2); return add(p, g, m, x);
}
/** A tube along the barrel from `f0` to `f1` inches forward. */
const pipe = (p: T.Object3D, m: T.Material, r: number, f0: number, f1: number, y: number, x = 0, r2 = r, seg = 18) => add(p, new T.CylinderGeometry(r2, r, f1 - f0, seg), m, x, y, -(f0 + f1) / 2, -Math.PI / 2);
/** A block given by its extents forward and up. */
const slab = (p: T.Object3D, m: T.Material, w: number, f0: number, f1: number, y0: number, y1: number, x = 0, b = 0.06) => box(p, m, w, y1 - y0, f1 - f0, x, (y0 + y1) / 2, -(f0 + f1) / 2, 0, b);
/** A pin or knob lying across the gun. */
const pin = (p: T.Object3D, m: T.Material, r: number, w: number, f: number, y: number, x = 0, seg = 14) => add(p, new T.CylinderGeometry(r, r, w, seg), m, x, y, -f, 0, 0, Math.PI / 2);
/** Trigger guard loop and the trigger inside it. */
function guard(p: T.Object3D, m: T.Material, f0: number, f1: number, y0: number, y1: number, square = 0.35) {
  const ring = (d: number) => { const a: number[] = [], cx = (f0 + f1) / 2, cy = (y0 + y1) / 2, rx = (f1 - f0) / 2 - d, ry = (y1 - y0) / 2 - d; for (let i = 0; i < 20; i++) { const t = (i / 20) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), e = square; a.push(cx + rx * Math.sign(c) * Math.abs(c) ** (1 - e), cy + ry * Math.sign(s) * Math.abs(s) ** (1 - e)); } return a; };
  plate(p, m, 0.42, ring(0), 0, 0.04, [ring(0.14)]); const c = (f0 + f1) / 2; plate(p, m, 0.26, [c - 0.2, y1, c + 0.12, y1, c + 0.02, (y0 + y1) / 2, c + 0.2, y0 + 0.25, c + 0.05, y0 + 0.22, c - 0.18, (y0 + y1) / 2], 0, 0.03);
}

export interface Gun { root: T.Group; muzzle: T.Object3D; parts: Record<string, T.Object3D>; hand: [number, number, number]; off: [number, number, number] | null; pose: [number, number, number];
  mount: [number, number]; // height and z of the surface a sight sits on
  bore: { y: number; z: number; r: number; end: number }; // where the barrel leaves the body, how thick it is and where it ends
  aim?: [number, number, number]; // the point to look through, when a sight is fitted
  eye?: number; // how far in front of the eye that point is held while aiming
}

/**
 * Each gun follows the proportions of a real one, measured in inches, without maker's names or marks:
 * carbine M4A1, smg MP5, shotgun Remington 870, longrifle Remington 700, revolver Colt Python, pistol SIG P228,
 * autopistol Glock 18, ricochet M79, blade Ka-Bar. The barrel points along -Z. Moving parts rest at position 0.
 * parts.sight is the built-in sight and parts.tip is everything a different barrel replaces.
 */
export function buildGun(id: WeaponId): Gun {
  const root = new T.Group(), g = group(root), parts: Record<string, T.Object3D> = {};
  const black = paint(0x33383c, 0.42, 0.45), blued = paint(0x2f3a4a, 0.24, 0.7), poly = paint(0x34373a, 0.78, 0.05), walnut = paint(0x64351a, 0.42), nickel = paint(0xb9bfc2, 0.24, 0.75);
  const steel = STEEL(), dark = DARK(), light = LIGHT(), grip = GRIP(), brass = zone('keep', paint(0xd6a544, 0.3, 0.7)), shell = zone('keep', paint(0xb92f22, 0.5));
  let k = 1, mz: [number, number] = [10, 1.6], hand: [number, number] = [-1.2, -1.6], off: [number, number, number] | null = [-0.6, -2, -0.9], pose: [number, number, number] = [4.6, -5.4, -13]; // hands, muzzle and mount are [forward, up]
  let mount: [number, number] = [0, 2], bore: [number, number, number, number] = [5, 1.6, 0.3, 10]; // bore is [leaves body, up, radius, ends]
  const part = (name: string, f = 0, y = 0, on: T.Object3D = g) => (parts[name] = group(group(on, 0, y, -f)));
  switch (id) {
    case 'revolver': { // Six-inch barrel with the slotted rib and the full-length lug under it
      k = 1.18;
      plate(g, nickel, 0.78, [2.45, 2.62, -0.5, 2.62, -0.95, 2.2, -1.1, 1.55, -1.75, 1.15, -1.7, 0.6, -1.1, -0.3, -0.2, -0.3, 0.35, 0.2, 2.2, 0.3, 2.45, 0.7], 0, 0.1, [[0.35, 0.7, 2.05, 0.7, 2.05, 2.32, 0.35, 2.32]]);
      const tip = part('tip'); pipe(tip, nickel, 0.36, 2.4, 8.4, 2.07); pipe(tip, dark, 0.2, 8.38, 8.42, 2.07); plate(tip, nickel, 0.56, [2.4, 1.98, 8.25, 1.98, 8.3, 1.6, 8.1, 1.25, 7.7, 1.12, 2.4, 1.05], 0, 0.1); pipe(tip, steel, 0.12, 2.5, 5.2, 1.42);
      plate(tip, nickel, 0.32, [2.3, 2.36, 8.3, 2.36, 8.3, 2.68, 2.3, 2.68], 0, 0.03, [[3, 2.44, 4.1, 2.44, 4.1, 2.56, 3, 2.56], [4.6, 2.44, 5.7, 2.44, 5.7, 2.56, 4.6, 2.56], [6.2, 2.44, 7.3, 2.44, 7.3, 2.56, 6.2, 2.56]]);
      plate(tip, dark, 0.14, [6.9, 2.66, 8.1, 2.66, 8.1, 3.02, 7.95, 3.02], 0, 0.02); slab(part('sight'), dark, 0.6, -0.55, 0.15, 2.6, 2.84); guard(g, nickel, 0.1, 1.75, -0.65, 0.42, 0.1);
      plate(g, walnut, 1.2, [0.1, 0, 0.05, -0.75, -0.4, -1.7, -0.72, -2.7, -0.75, -3.6, -2.85, -3.42, -2.7, -2.6, -2.15, -1.4, -1.85, -0.4, -1.95, 0.4, -1.6, 0.95, -1.15, 0.5, -0.6, 0.3], 0, 0.3); for (const s of [-1, 1]) pin(g, brass, 0.2, 0.05, -1.35, -0.15, s * 0.6);
      add(g, new T.CylinderGeometry(0.84, 0.84, 0.2, 24), nickel, 0, 1.56, -0.22, Math.PI / 2); // recoil shield behind the cylinder
      const arm = part('cylinder', 1.2, 0.86), cyl = (parts.spin = group(arm, 0, 0.7, 0)), n = 6;
      const flute = new T.Shape(); for (let i = 0; i <= 72; i++) { const a = (i / 72) * Math.PI * 2, d = 0.8 - 0.12 * Math.max(0, Math.cos(a * n)) ** 3; i ? flute.lineTo(Math.cos(a) * d, Math.sin(a) * d) : flute.moveTo(d, 0); }
      add(cyl, new T.ExtrudeGeometry(flute, { depth: 1.05, bevelEnabled: false }), nickel, 0, 0, -0.8); add(cyl, new T.CylinderGeometry(0.8, 0.8, 0.56, 24), nickel, 0, 0, 0.52, Math.PI / 2);
      for (let i = 0; i < n; i++) { const a = (i * Math.PI) / 3 + Math.PI / 6; add(cyl, new T.CylinderGeometry(0.21, 0.21, 0.06, 10), brass, Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0.81, Math.PI / 2); add(cyl, new T.CylinderGeometry(0.17, 0.17, 0.04, 10), dark, Math.cos(a) * 0.5, Math.sin(a) * 0.5, -0.81, Math.PI / 2); }
      pipe(cyl, steel, 0.09, 0.8, 2.2, 0); plate(part('hammer', -0.7, 1.5), nickel, 0.28, [-0.1, -0.2, 0.2, 0, 0.25, 0.75, 0, 0.95, -0.55, 1.05, -0.6, 0.85, -0.2, 0.7, -0.2, 0], 0, 0.04);
      mz = [8.5, 2.07]; mount = [1, 2.62]; bore = [2.4, 2.07, 0.36, 8.4]; hand = [-1.5, -1.5]; off = [-0.7, -2.2, -1.3]; break;
    }
    case 'pistol': { // Compact service pistol: tall stamped slide, exposed hammer, curved guard
      k = 1.32; const frame = zone('metal', paint(0x565d63, 0.4, 0.5));
      const s = part('slide'); plate(s, black, 1.02, [-1.35, 1.12, -1.35, 1.75, -1.15, 2.12, 5.5, 2.12, 5.72, 1.95, 5.72, 1.12], 0, 0.14); for (let i = 0; i < 7; i++) slab(s, dark, 1.06, -1.15 + i * 0.16, -1.09 + i * 0.16, 1.2, 1.9, 0, 0.01);
      slab(s, light, 0.6, 1.7, 3, 1.72, 2.15, 0.24, 0.04); const si = part('sight', 0, 0, s), tip = part('tip'); slab(si, dark, 0.16, 5.1, 5.35, 2.1, 2.27); slab(si, dark, 0.6, -1.05, -0.8, 2.1, 2.3); pipe(tip, steel, 0.24, 4, 5.85, 1.66); pipe(tip, dark, 0.17, 5.84, 5.87, 1.66);
      plate(g, frame, 0.94, [-1.55, 1.12, 4.9, 1.12, 4.8, 0.62, 1.7, 0.42, 0, 0.35, -0.55, -0.6, -1.1, -2.85, -2.9, -2.5, -2.35, -0.6, -1.85, 0.35, -2, 0.85], 0, 0.1); guard(g, frame, -0.1, 2.05, -0.85, 0.6, 0.3);
      plate(g, grip, 1.24, [-0.35, 0.5, -0.65, -0.6, -1.15, -2.65, -2.78, -2.32, -2.25, -0.5, -1.75, 0.5], 0, 0.16); for (const x of [-1, 1]) for (let i = 0; i < 7; i++) add(g, new T.BoxGeometry(0.03, 0.06, 1.25), dark, x * 0.62, 0 - i * 0.32, 1.25 + i * 0.09, 0.22);
      slab(g, black, 0.12, 0.2, 1, 0.75, 0.92, -0.5); slab(g, black, 0.12, 1.5, 2, 0.75, 1, -0.5); plate(part('hammer', -1.4, 1.2), black, 0.26, [0.05, -0.1, 0.05, 0.55, -0.25, 0.85, -0.5, 0.75, -0.35, 0.45, -0.25, -0.1], 0, 0.04);
      const m = part('mag'); plate(m, dark, 0.8, [-0.75, -0.6, -1.25, -2.95, -2.75, -2.65, -2.1, -0.6], 0, 0.05); plate(m, poly, 1.05, [-1, -2.85, -1.05, -3.12, -3, -2.75, -2.9, -2.48], 0, 0.06); mz = [5.95, 1.66]; mount = [0.4, 2.12]; bore = [5.72, 1.66, 0.24, 5.87]; hand = [-1.6, -1.3]; off = [-0.7, -1.9, -1.2]; break;
    }
    case 'autopistol': { // Square slide on a polymer frame, selector at the rear, longer magazine
      k = 1.3;
      const s = part('slide'); slab(s, black, 1.05, -1.45, 5.95, 1.05, 2.05, 0, 0.09); for (let i = 0; i < 6; i++) slab(s, dark, 1.09, -1.2 + i * 0.2, -1.12 + i * 0.2, 1.12, 1.98, 0, 0.01); slab(s, steel, 0.62, 1.6, 2.9, 1.72, 2.08, 0.24, 0.03); for (let i = 0; i < 3; i++) slab(s, dark, 0.5, 4 + i * 0.42, 4.2 + i * 0.42, 1.95, 2.07, 0, 0.01);
      const si = part('sight', 0, 0, s), tip = part('tip'); slab(si, light, 0.14, 5.55, 5.72, 2.04, 2.2, 0, 0.02); slab(si, dark, 0.7, -1.3, -1.05, 2.04, 2.24); for (const x of [-0.22, 0.22]) slab(si, light, 0.07, -1.32, -1.29, 2.12, 2.21, x, 0.01); pin(s, light, 0.13, 0.1, -0.75, 1.35, -0.54); pipe(tip, steel, 0.25, 5, 6.35, 1.62); pipe(tip, dark, 0.17, 6.34, 6.37, 1.62);
      plate(g, poly, 1.1, [-1.75, 1.02, 5.8, 1.02, 5.75, 0.42, 2.6, 0.38, 0, 0.3, -0.45, -0.4, -1.3, -2.95, -3.05, -2.75, -2.25, -0.6, -1.7, 0.2, -2.1, 0.7], 0, 0.14); guard(g, poly, -0.2, 2.45, -0.85, 0.55, 0.65);
      for (let i = 0; i < 3; i++) slab(g, grip, 0.7, -0.66 - i * 0.26, -0.44 - i * 0.26, -1.2 - i * 0.75, -0.75 - i * 0.75, 0, 0.1); for (const x of [-1, 1]) plate(g, grip, 0.05, [-0.75, -0.4, -1.45, -2.6, -2.75, -2.4, -2.05, -0.4], x * 0.55, 0.01);
      const m = part('mag'); plate(m, dark, 0.85, [-0.7, -0.6, -1.6, -3.5, -3.1, -3.2, -2.1, -0.6], 0, 0.05); plate(m, poly, 1.08, [-1.42, -3.35, -1.55, -3.75, -3.35, -3.42, -3.22, -3.02], 0, 0.08); mz = [6.45, 1.62]; mount = [0.4, 2.05]; bore = [5.95, 1.62, 0.25, 6.37]; hand = [-1.7, -1.3]; off = [-0.7, -1.9, -1.2]; break;
    }
    case 'shotgun': { // Pump gun: round barrel over a tube magazine, ribbed walnut fore-end and stock
      k = 0.92;
      plate(g, blued, 1.35, [-1.3, 1.5, -0.3, 2.45, 7.2, 2.5, 7.4, 2.3, 7.4, 0.35, 6.9, 0.15, -1.2, 0.1], 0, 0.22); slab(g, dark, 0.1, 3, 5.7, 1.35, 2.15, 0.65, 0.02); const pt = part('port'); slab(pt, steel, 0.1, 3.1, 5.6, 1.42, 2.08, 0.68, 0.02);
      const tip = part('tip'); part('sight'); pipe(tip, blued, 0.46, 7.2, 24, 1.95, 0, 0.42); pipe(tip, dark, 0.35, 23.98, 24.04, 1.95); pipe(g, blued, 0.5, 7.2, 17.4, 0.85); pipe(g, steel, 0.54, 17.3, 18.2, 0.85, 0, 0.42); slab(g, blued, 0.5, 16.3, 16.9, 0.9, 1.9); add(tip, new T.SphereGeometry(0.14, 10, 8), brass, 0, 2.48, -23.5);
      plate(g, walnut, 1.4, [-1.1, 2, -2.4, 1.55, -3.6, 1.15, -4.7, 1.3, -13.6, 0.75, -13.6, -4.1, -12.6, -4.1, -5.6, -1.75, -4.9, -2.1, -4, -2.2, -3, -1.3, -1.7, 0.05, -1.1, 0.2], 0, 0.36); plate(g, zone('keep', paint(0x54281f, 0.9)), 1.38, [-13.6, 0.75, -14.4, 0.72, -14.4, -4.15, -13.6, -4.1], 0, 0.1); guard(g, blued, -0.4, 2.3, -1.05, 0.2, 0.25);
      const p = part('pump'); pipe(p, walnut, 0.88, 9, 15, 0.85, 0, 0.84); for (let i = 0; i < 12; i++) add(p, new T.TorusGeometry(0.87, 0.07, 6, 20), walnut, 0, 0.85, -9.5 - i * 0.45); for (const x of [-0.5, 0.5]) slab(p, steel, 0.08, 5.8, 9.2, 0.75, 0.95, x, 0.02);
      slab(g, dark, 0.08, 0.7, 6.1, 0.75, 1.75, -0.7, 0.02); for (let i = 0; i < 5; i++) { add(g, new T.CylinderGeometry(0.38, 0.38, 1.9, 12), shell, -1.06, 1.35, -1.3 - i * 1.02); add(g, new T.CylinderGeometry(0.41, 0.41, 0.5, 12), brass, -1.06, 0.3, -1.3 - i * 1.02); }
      mz = [24.2, 1.95]; mount = [3.4, 2.48]; bore = [7.3, 1.95, 0.46, 24]; hand = [-3.1, -0.7]; off = [-0.5, -0.1, 11.8]; pose = [4.6, -5.6, -15]; break;
    }
    case 'smg': { // Roller-locked SMG: cocking tube over the barrel, hooded front sight, curved magazine, fixed stock
      k = 1;
      plate(g, black, 1.35, [-3, 1.25, -3, 2.75, -2.6, 3, 8.4, 3, 8.4, 1.25], 0, 0.34); slab(g, dark, 1.42, -2.4, 7.6, 1.62, 1.78, 0, 0.03); plate(g, black, 1.12, [4, 1.4, 4, 0.05, 6.55, 0.15, 6.7, 1.4], 0, 0.08);
      plate(g, poly, 1.3, [-3.1, 1.35, 4.1, 1.35, 4, 0.7, 2.2, 0.55, -0.4, 0.5, -0.7, -0.6, -1.4, -2.9, -3.1, -2.55, -2.55, -0.7, -2.2, 0.35, -3.1, 0.7], 0, 0.2); guard(g, poly, -0.5, 2.5, -0.65, 0.75, 0.3); pin(g, light, 0.16, 1.36, -1.3, 0.95);
      pipe(g, poly, 0.86, 8.2, 14.2, 1.75, 0, 0.78); for (let i = 0; i < 7; i++) for (const x of [-0.8, 0.8]) slab(g, dark, 0.1, 9 + i * 0.65, 9.3 + i * 0.65, 1.3, 2.05, x, 0.02); pipe(g, black, 0.42, 7.5, 14.6, 2.72); pipe(g, dark, 0.3, 14.6, 14.7, 2.72);
      const tip = part('tip'); pipe(tip, steel, 0.33, 14, 17.2, 1.75); for (let i = 0; i < 3; i++) add(tip, new T.BoxGeometry(0.16, 0.14, 0.5), steel, Math.sin(i * 2.09) * 0.36, 1.75 + Math.cos(i * 2.09) * 0.36, -16, 0, 0, -i * 2.09); pipe(tip, dark, 0.2, 17.18, 17.23, 1.75);
      slab(g, black, 0.3, 13.9, 14.5, 3, 3.3); add(g, new T.TorusGeometry(0.46, 0.09, 8, 22), black, 0, 3.7, -14.2); slab(g, dark, 0.08, 14.15, 14.25, 3.2, 3.75, 0, 0.01); const si = part('sight'); slab(si, black, 0.7, -1.6, -0.4, 2.95, 3.15); add(si, new T.CylinderGeometry(0.42, 0.46, 0.7, 14), dark, 0, 3.45, 1, 0.25);
      const b = part('bolt'); pin(b, steel, 0.15, 0.9, 12.6, 2.8, -0.75); pin(b, poly, 0.24, 0.55, 12.6, 2.8, -1.2); const m = part('mag'); plate(m, dark, 0.85, [4.35, 1, 4.4, -1.4, 4.75, -3.4, 5.4, -5.2, 6.1, -6.5, 7.45, -5.85, 6.9, -4.7, 6.4, -3, 6.15, -1.2, 6.15, 1], 0, 0.07); for (const x of [-0.42, 0.42]) plate(m, steel, 0.05, [5.15, 0, 5.2, -1.4, 5.6, -3.4, 6.5, -5.8, 6.7, -5.7, 5.85, -3.3, 5.45, -1.3, 5.4, 0], x, 0.01);
      plate(g, poly, 1.15, [-3, 2.85, -11.6, 2.7, -11.9, 2.5, -11.9, -2.5, -11.2, -2.5, -9.8, -1.9, -5.4, 0.7, -3, 0.85], 0, 0.26); slab(g, light, 0.06, 1.4, 3, 2.1, 2.7, 0.66, 0.02); mz = [17.4, 1.75]; mount = [2.6, 3]; bore = [14.2, 1.75, 0.33, 17.2]; hand = [-2, -1.1]; off = [-0.5, 0.2, 10.6]; pose = [4.6, -6, -13]; break;
    }
    case 'carbine': { // Flat-top carbine: A-frame front sight, ribbed round handguard, curved magazine, sliding stock
      k = 0.96;
      plate(g, black, 1.25, [-2.7, 1.25, -2.7, 2.4, 5.2, 2.45, 5.2, 1.2, 2.2, 1.05], 0, 0.14); plate(g, black, 1.05, [-2.9, 1.3, 5.1, 1.3, 5.1, 0.1, 4.95, -0.75, 2.45, -0.75, 2.25, 0.1, -0.5, 0.2, -2.3, 0.2, -2.9, 0.7], 0, 0.09); plate(g, black, 1.2, [2.3, -0.4, 2.3, -0.8, 5.1, -0.8, 5.1, -0.4], 0, 0.05);
      slab(g, dark, 0.8, -2.4, 5.1, 2.42, 2.6, 0, 0.03); for (let i = 0; i < 15; i++) slab(g, dark, 0.86, -2.25 + i * 0.49, -2.0 + i * 0.49, 2.55, 2.75, 0, 0.03); slab(g, dark, 0.06, 0.9, 3.5, 1.45, 2.1, 0.63, 0.02); slab(part('port'), light, 0.06, 1, 3.4, 1.52, 2.03, 0.66, 0.02); pin(g, steel, 0.2, 0.5, -1.1, 1.95, 0.75); for (const f of [-2, 4.4]) pin(g, steel, 0.13, 1.1, f, 0.85); slab(g, steel, 0.1, 0.1, 0.9, 0.62, 0.8, -0.56, 0.02);
      add(g, new T.CylinderGeometry(1.12, 1.12, 0.35, 20), dark, 0, 1.75, -5.4, Math.PI / 2); pipe(g, poly, 1.05, 5.5, 12.1, 1.75, 0, 0.92); for (let i = 0; i < 11; i++) add(g, new T.TorusGeometry(1.05 - i * 0.011, 0.06, 6, 22), poly, 0, 1.75, -6.1 - i * 0.54); pipe(g, dark, 0.95, 12, 12.25, 1.75);
      plate(g, black, 0.5, [12.4, 1.2, 14.6, 1.2, 14.6, 2.1, 13.75, 4.1, 13.35, 4.1, 12.4, 2.15], 0, 0.06, [[13, 2.25, 14.1, 2.25, 13.6, 3.4, 13.5, 3.4]]); for (const x of [-0.24, 0.24]) slab(g, black, 0.08, 13.3, 13.8, 4, 4.45, x, 0.02); slab(g, steel, 0.09, 13.5, 13.6, 4, 4.38, 0, 0.01);
      const tip = part('tip'); pipe(tip, black, 0.37, 12, 19, 1.75); pipe(tip, dark, 0.38, 15.4, 16.6, 1.75); pipe(tip, dark, 0.44, 19, 20.9, 1.75, 0, 0.42); for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.62; add(tip, new T.BoxGeometry(0.09, 0.05, 1.1), steel, Math.sin(a) * 0.43, 1.75 + Math.cos(a) * 0.43, -20, 0, 0, -a); } slab(tip, black, 0.3, 14.7, 15.5, 1.05, 1.4);
      const si = part('sight'); slab(si, black, 0.7, -2.2, -1.1, 2.7, 2.95); plate(si, black, 0.5, [-2, 2.9, -1.2, 2.9, -1.4, 4.15, -1.8, 4.15], 0, 0.06, [[-1.72, 3.6, -1.48, 3.6, -1.5, 3.95, -1.7, 3.95]]);
      plate(g, poly, 0.95, [-0.55, 0.3, -0.85, -0.6, -0.75, -0.8, -1.15, -1.7, -1.8, -3.3, -3.35, -2.9, -2.65, -1, -2.5, -0.1, -3, 0.35], 0, 0.2); guard(g, black, -0.55, 2.4, -0.85, 0.35, 0.45);
      pipe(g, dark, 0.6, -8.8, -2.6, 1.75); add(g, new T.CylinderGeometry(0.75, 0.75, 0.3, 16), black, 0, 1.75, 2.95, Math.PI / 2); plate(g, poly, 1.35, [-5.4, 2.45, -10.9, 2.55, -11.2, 2.3, -11.2, -2.7, -10.5, -2.75, -9.2, -0.7, -7.2, 0.35, -5.4, 0.95], 0, 0.26, [[-9.4, 0.65, -10.4, 0.65, -10.4, -0.9]]); slab(g, dark, 1.38, -11.5, -11.15, -2.6, 2.4, 0, 0.08);
      const b = part('bolt'); slab(b, black, 0.4, -3.6, -2.4, 2.3, 2.52, 0, 0.03); slab(b, black, 1.5, -3.75, -3.35, 2.28, 2.54, 0, 0.06); const m = part('mag'); plate(m, steel, 0.88, [2.6, 0.2, 2.65, -2.4, 3, -4.6, 3.6, -6.9, 5.8, -6.3, 5.25, -4.2, 4.95, -2.2, 4.9, 0.2], 0, 0.06); for (const x of [-0.44, 0.44]) for (const d of [0, 0.75]) plate(m, dark, 0.05, [3.2 + d, -1, 3.25 + d, -2.5, 3.6 + d, -4.5, 4.05 + d, -6.2, 4.2 + d, -6.15, 3.75 + d, -4.5, 3.4 + d, -2.5, 3.35 + d, -1], x, 0.01); plate(m, dark, 1, [3.5, -6.75, 3.6, -7.1, 5.95, -6.45, 5.85, -6.1], 0, 0.05);
      mz = [21.1, 1.75]; mount = [1.6, 2.75]; bore = [12.3, 1.75, 0.37, 20.9]; hand = [-1.9, -1.4]; off = [-0.6, 0.1, 9.4]; pose = [4.6, -5.9, -13]; break;
    }
    case 'longrifle': { // Bolt-action hunting rifle: round receiver, long tapering barrel, one-piece walnut stock, scope
      k = 0.82;
      plate(g, walnut, 1.5, [17.2, 1.5, 17.6, 1.1, 17.2, 0.6, 15.5, 0.35, 7.5, -0.1, 5.5, -0.3, -0.2, -0.35, -1.6, -0.6, -2.6, -1.8, -3.6, -2.35, -4.6, -2.2, -5.4, -1.2, -13.8, -3.6, -13.8, 1.2, -6.6, 1.75, -5.2, 1.1, -3.6, 0.75, -2, 1.3, -1.6, 1.5], 0, 0.36); plate(g, dark, 1.4, [-13.8, 1.2, -14.5, 1.2, -14.5, -3.75, -13.8, -3.6], 0, 0.1); plate(g, dark, 1.42, [17.1, 1.5, 18.6, 1.4, 18.7, 1.1, 18.2, 0.75, 17.1, 0.6], 0, 0.3);
      for (const x of [-0.74, 0.74]) for (let i = 0; i < 6; i++) add(g, new T.BoxGeometry(0.04, 0.05, 3.4), grip, x, 0.75 - i * 0.14, -11.5 - i * 0.1);
      pipe(g, blued, 0.68, -1.4, 6.8, 1.85); pipe(g, blued, 0.62, 6.7, 9.5, 1.85, 0, 0.46); const tip = part('tip'); pipe(tip, blued, 0.46, 9.4, 29, 1.85, 0, 0.34); pipe(tip, dark, 0.2, 28.98, 29.04, 1.85); slab(g, dark, 0.1, 1.6, 4.8, 1.75, 2.35, 0.58, 0.02); guard(g, blued, -0.7, 1.9, -1.35, -0.25, 0.2); slab(g, blued, 0.9, 2, 5.6, -0.42, -0.25);
      const si = part('sight'); pipe(si, black, 0.5, -3.4, 7.8, 4.1); pipe(si, black, 0.52, 7.6, 9.2, 4.1, 0, 0.92); pipe(si, black, 0.92, 9.2, 11.6, 4.1); pipe(si, black, 0.78, -5.4, -3.2, 4.1, 0, 0.72); const glass = zone('keep', paint(0x9fdcff, 0.05, 0.2, 0.3)); pipe(si, glass, 0.8, 11.58, 11.63, 4.1); pipe(si, glass, 0.62, -5.44, -5.39, 4.1); add(si, new T.CylinderGeometry(0.42, 0.42, 0.7, 14), black, 0, 4.75, -2.4); pin(si, black, 0.42, 0.7, 2.4, 4.1, 0.65);
      for (const f of [0, 5.4]) { slab(si, blued, 0.7, f - 0.4, f + 0.4, 2.45, 3.6); add(si, new T.TorusGeometry(0.54, 0.14, 8, 18), blued, 0, 4.1, -f); }
      const b = part('bolt', -0.9, 1.85); pipe(b, light, 0.42, -1.3, 4.2, 0); pipe(b, blued, 0.5, -1.9, -0.9, 0); add(b, new T.CylinderGeometry(0.15, 0.17, 1.7, 10), light, 1.05, -0.42, 0.35, 0.35, 0, 1.15); add(b, new T.SphereGeometry(0.36, 14, 10), light, 1.85, -0.8, 0.7);
      mz = [29.2, 1.85]; mount = [2.7, 2.5]; bore = [9.4, 1.85, 0.46, 29]; hand = [-3.4, -0.7]; off = [-0.5, -0.4, 11]; pose = [4.6, -5.9, -14]; break;
    }
    case 'ricochet': { // Break-open 40 mm launcher: one fat barrel on a hinge, walnut fore-end and stock, folding ladder sight
      k = 0.98;
      plate(g, black, 1.5, [-1.4, 2.35, 0, 2.75, 2.6, 2.75, 2.7, 1.1, 4.6, 0.95, 4.7, 0.1, -0.6, -0.1, -1.4, 0.4], 0, 0.18); plate(part('lever', -0.9, 2.5), steel, 0.5, [-0.7, 0, 0.4, 0, 0.4, 0.3, -0.7, 0.35], 0, 0.05); guard(g, black, -0.4, 2.4, -1.25, 0, 0.2);
      plate(g, walnut, 1.6, [-1.2, 2.3, -2.6, 1.75, -4, 1.35, -5.2, 1.55, -12.4, 1.45, -12.4, -3.6, -11.6, -3.6, -5.6, -1.2, -4.6, -2.1, -3.7, -2.2, -2.7, -1.2, -1.6, 0.05, -1.2, 0.3], 0, 0.42); plate(g, zone('keep', paint(0x33302e, 0.95)), 1.6, [-12.4, 1.45, -13.4, 1.4, -13.4, -3.75, -12.4, -3.6], 0, 0.16);
      const a = part('barrel', 4.2, 0.5), A = (f: number) => f - 4.2, Y = (y: number) => y - 0.5; pipe(a, black, 1.0, A(2.8), A(5.2), Y(1.75)); const tip = part('tip', 0, 0, a), si = part('sight', 0, 0, a); pipe(tip, black, 0.92, A(5.2), A(17), Y(1.75), 0, 0.88); add(tip, new T.TorusGeometry(0.9, 0.08, 8, 24), black, 0, Y(1.75), -A(17)); pipe(tip, dark, 0.76, A(16.98), A(17.03), Y(1.75)); pipe(a, dark, 0.78, A(2.76), A(2.8), Y(1.75));
      plate(a, walnut, 1.75, [A(5), Y(1.7), A(12.6), Y(1.7), A(12.9), Y(1.3), A(12.3), Y(0.75), A(6), Y(0.25), A(5), Y(0.4)], 0, 0.42); slab(si, black, 0.7, A(9.4), A(10.4), Y(2.55), Y(2.8)); plate(si, black, 0.95, [A(9.6), Y(2.75), A(9.75), Y(2.75), A(9.75), Y(4.3), A(9.6), Y(4.3)], 0, 0.03); add(si, new T.BoxGeometry(0.6, 1.1, 0.2), dark, 0, Y(3.55), -A(9.67)); slab(tip, black, 0.2, A(16), A(16.6), Y(2.6), Y(3.2));
      const r = part('round', 2.6, 1.75); r.visible = false; pipe(r, brass, 0.72, -1.2, 0.5, 0); add(r, new T.SphereGeometry(0.7, 18, 10, 0, 6.3, 0, 1.57), zone('keep', paint(0xffb24a, 0.4, 0, 0.7)), 0, 0, -0.5, -Math.PI / 2);
      mz = [17.3, 1.75]; mount = [1.2, 2.75]; bore = [5.2, 1.75, 0.92, 17]; hand = [-3, -0.7]; off = [-0.5, 0, 9]; pose = [4.8, -5.7, -13]; break;
    }
    case 'blade': { // Seven-inch clip-point fighting knife, stacked leather handle
      k = 1.12;
      plate(g, black, 0.2, [0.1, 0.62, 4.5, 0.66, 5.6, 0.42, 7.1, -0.12, 6.4, -0.36, 5.4, -0.42, 0.1, -0.42], 0, 0.04); plate(g, light, 0.1, [0.4, -0.38, 5.4, -0.38, 6.4, -0.32, 7.12, -0.12, 6.5, -0.5, 5.5, -0.62, 0.4, -0.62], 0, 0.045); for (const x of [-0.1, 0.1]) slab(g, dark, 0.02, 0.4, 4.2, 0.18, 0.4, x, 0.005);
      plate(g, steel, 0.55, [-0.15, 1.05, 0.12, 1.05, 0.12, -1.1, -0.15, -1.1], 0, 0.06); const leather = zone('grip', paint(0x7a4424, 0.7)); add(g, new T.CapsuleGeometry(0.56, 3.6, 6, 16), leather, 0, 0, 2.4, Math.PI / 2).scale.set(0.85, 1, 1.05); for (let i = 0; i < 6; i++) add(g, new T.TorusGeometry(0.54, 0.035, 6, 20), dark, 0, 0, 0.9 + i * 0.6).scale.set(0.87, 1.07, 1); pipe(g, steel, 0.62, -4.95, -4.45, 0);
      mz = [7, 0]; hand = [-2.3, 0]; off = null; pose = [5.6, -5.4, -11]; break;
    }
  }
  g.scale.setScalar(k); const muzzle = group(root, 0, mz[1] * k, -mz[0] * k);
  return { root, muzzle, parts, hand: [0, hand[1] * k, -hand[0] * k], off: off && [off[0], off[1] * k, -off[2] * k], pose, mount: [mount[1] * k, -mount[0] * k], bore: { z: -bore[0] * k, y: bore[1] * k, r: bore[2] * k, end: -bore[3] * k } };
}

export interface Body { root: T.Group; gun(): T.Object3D; arms: T.Object3D[]; update(dt: number, s: BodyState): void; setGun(w: WeaponId, fit?: Fit): void; muzzle(o: T.Vector3): T.Vector3; dispose(): void;
  fire(w: WeaponId): void; flinch(): void; hand(o: T.Vector3): T.Vector3 } // hand is the free one, the one that throws
export interface BodyState { x: number; y: number; z: number; yaw: number; pitch: number; vx: number; vz: number; duck: number; ground: boolean; slide: boolean; dead: number; fallX: number; fallZ: number;
  vy?: number; act?: [ActId, number] | null; hold?: ActId | null; load?: number; draw?: number; scope?: number; lean?: number; sprintT?: number; vault?: boolean }

/**
 * Joins parts that never move against each other into one mesh per material, so that many figures at once stay cheap to draw.
 * Groups stay, since they are what moves. `skip` is left alone, with everything in it. Returns what to dispose of.
 */
export function fuse(root: T.Object3D, skip: (o: T.Object3D) => boolean = () => false): T.BufferGeometry[] {
  const made: T.BufferGeometry[] = [];
  const visit = (g: T.Object3D) => {
    if (skip(g)) return; const by = new Map<T.Material, T.Mesh[]>();
    for (const c of g.children) if ((c as T.Mesh).isMesh && !c.children.length && c.visible && !Array.isArray((c as T.Mesh).material)) { const m = (c as T.Mesh).material as T.Material; by.set(m, [...(by.get(m) ?? []), c as T.Mesh]); }
    for (const [m, list] of by) if (list.length > 1) {
      const parts = list.map((o) => { o.updateMatrix(); const q = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q.applyMatrix4(o.matrix); });
      const one = mergeGeometries(parts); for (const q of parts) q.dispose(); if (!one) continue;
      made.push(one); g.remove(...list); const o = new T.Mesh(one, m); o.castShadow = list[0].castShadow; g.add(o);
    }
    for (const c of [...g.children]) visit(c);
  };
  visit(root); return made;
}

/** A figure whose head, trunk and legs line up with the hit shapes in shared/hit.ts. */
export function buildBody(char: CharId, rim: number | null, weapon: WeaponId, fit?: Fit, worn: Worn = {}): Body {
  const c = CHARACTERS[char].color, root = new T.Group(), owned: T.Material[] = [];
  const edge = (m: T.MeshStandardMaterial) => {
    if (rim === null) return m;
    const k = m.clone(), col = new T.Color(rim); owned.push(k);
    k.onBeforeCompile = (s) => { s.uniforms.uRim = { value: col }; s.fragmentShader = 'uniform vec3 uRim;\n' + s.fragmentShader.replace('#include <opaque_fragment>', 'float rimK = pow(1. - saturate(dot(normalize(vViewPosition), normal)), 1.7); outgoingLight += uRim * rimK * 1.5;\n#include <opaque_fragment>'); };
    return k;
  };
  const suit = edge(paint(new T.Color(c).multiplyScalar(0.95).getHex(), 0.7)), pants = edge(paint(0x6a7278, 0.85)), pad = edge(paint(0xe8dfce, 0.6)), skin = edge(paint(0x2b3034, 0.45, 0.2)), glow = paint(rim ?? 0x8ff0e0, 0.4, 0, 1.6);
  const hips = group(root, 0, 32, 0), torso = group(hips, 0, 2, 0), head = group(torso, 0, 30, 0);
  add(torso, new T.CylinderGeometry(9.6, 7.4, 17, 10), suit, 0, 14, 0).scale.set(1, 1, 0.66); add(torso, new T.CylinderGeometry(7.6, 7.2, 8, 10), pants, 0, 3, 0).scale.set(1, 1, 0.72);
  box(torso, pad, 13, 10, 3, 0, 16, -5.2, 0.08, 1.4); box(torso, skin, 12.4, 2, 10.4, 0, 1.5, 0, 0, 0.5); box(torso, glow, 5, 0.8, 0.3, 0, 18, -6.8);
  for (const s of [-1, 1]) add(torso, new T.SphereGeometry(4.4, 12, 9), pad, s * 10, 20.5, 0).scale.set(1, 0.85, 1);
  add(head, new T.SphereGeometry(6.4, 18, 14), suit, 0, 0, 0).scale.set(0.95, 1.08, 1); add(head, new T.SphereGeometry(6.1, 18, 10, 0, 6.3, 1.0, 0.85), skin, 0, 0.6, -0.9); add(head, new T.CylinderGeometry(3, 4, 4, 10), skin, 0, -6.5, 0);
  add(head, new T.TorusGeometry(5.9, 0.7, 6, 20, 2.2), glow, 0, 0.9, -0.7, Math.PI / 2, 0, -Math.PI / 2 - 1.1);
  if (char === 'vex') for (const s of [-1, 1]) add(head, new T.ConeGeometry(1.5, 9, 5), pad, s * 4.4, 4.5, 4.2, 1.1, 0, -s * 0.25);
  if (char === 'mason') { add(head, new T.SphereGeometry(7.1, 16, 8, 0, 6.3, 0, 1.45), paint(0xf0b83a, 0.5), 0, 1.4, 0); add(head, new T.CylinderGeometry(8.2, 8.2, 0.7, 18), paint(0xf0b83a, 0.5), 0, 2, -0.8); box(torso, pants, 13, 15, 6, 0, 14, 8.4, 0, 1.2); }
  if (char === 'iris') { tube(head, skin, 2.1, 4, 2.6, 1, -6.4); tube(head, glow, 1.5, 0.4, 2.6, 1, -8.5); add(head, new T.CylinderGeometry(0.25, 0.25, 9, 5), pad, 5.6, 7, 1.5); }
  if (char === 'haze') { add(head, new T.SphereGeometry(7.8, 16, 12, 0, 6.3, 0, 1.75), pants, 0, 0.2, 1.4, 0.42); for (const s of [-1, 1]) add(torso, new T.CapsuleGeometry(2.6, 10, 4, 10), pad, s * 3.6, 14, 8.4); }
  if (char === 'wisp') { for (const s of [-1, 1]) add(head, new T.ConeGeometry(2, 6.5, 4), suit, s * 4, 7, 0.6, 0, 0, -s * 0.35); add(head, new T.SphereGeometry(6.7, 16, 10, 3.6, 2.2, 0.7, 1.4), paint(0xf7f3ea, 0.35), 0, 0, -0.3); }
  const legs = [-1, 1].map((s) => { const th = group(hips, s * 4.2, 0, 0); add(th, new T.CapsuleGeometry(3.7, 9.5, 4, 10), pants, 0, -8, 0); const sh = group(th, 0, -16, 0); add(sh, new T.CapsuleGeometry(3, 9, 4, 10), pants, 0, -6.5, 0); box(sh, pad, 5, 5, 2, 0, -1, -3, 0, 0.8); const ft = group(sh, 0, -14.5, 0); box(ft, skin, 5, 3.4, 10, 0, 0.2, -1.8, 0, 0.9); return { th, sh, ft }; });
  const hold = group(torso, 5.5, 17, -9); let gun = buildFitted(weapon, fit, worn[weapon], 'third'), kick = 0;
  const arms = [1, -1].map((s) => { const g = group(torso, s * 9.5, 20, 0), up = new T.Mesh(new T.CapsuleGeometry(2.5, 9, 4, 8), suit), lo = new T.Mesh(new T.CapsuleGeometry(2.2, 8.5, 4, 8), skin); up.castShadow = lo.castShadow = true; g.add(up, lo); return { g, up, lo }; });
  const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), up = V(0, 1, 0), tmp = V(), tmp2 = V();
  const mount = () => { hold.clear(); gun.root.scale.setScalar(1.12); gun.root.traverse((o) => { o.castShadow = true; }); hold.add(gun.root); };
  mount();
  let phase = 0, swing = 0, lean = 0, flinch = 0, land = 0, air = false, fell = 0, tilt = 0, aim = 0, brace = 0, climb = 0, slash = 1, side = 1, since = 9;
  const free = new Hand(SEEN), items = new Items(glow, true), palm = V(-6, 14, -16); arms[1].g.add(items.root);
  const limb = (m: T.Mesh, a: T.Vector3, b: T.Vector3) => { m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(up, tmp2.copy(b).sub(a).normalize()); };
  return {
    root, gun: () => gun.root, arms: arms.map((a) => a.g),
    setGun(w, f) { gun = buildFitted(w, f, worn[w], 'third'); mount(); },
    fire(w) { since = 0; if (w === 'blade') { slash = 0; side = -side; } else kick = Math.min(1.6, kick + ({ shotgun: 1.4, longrifle: 1.5, revolver: 1.2, ricochet: 1.1 }[w as string] ?? 0.55)); },
    flinch() { flinch = 1; },
    hand: (o) => arms[1].g.localToWorld(o.copy(palm)),
    muzzle: (o) => gun.muzzle.getWorldPosition(o),
    dispose() { root.removeFromParent(); for (const m of owned) m.dispose(); },
    update(dt, s) {
      root.position.set(s.x, s.y, s.z); root.rotation.set(0, s.yaw, 0); // all three, or the tilt from a death stays into the next round
      const sp = Math.hypot(s.vx, s.vz), sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), f = (-s.vx * sy - s.vz * cy) / 250, r = (s.vx * cy - s.vz * sy) / 250;
      phase += sp * dt * 0.062; const run = s.ground && !s.slide ? Math.min(1, sp / 200) : 0; swing += (run - swing) * Math.min(1, dt * 14); lean += (r - lean) * Math.min(1, dt * 10); kick *= Math.exp(-dt * 14);
      const ease = (k: number) => 1 - Math.exp(-dt * k), load = s.load ?? 0; since += dt; flinch *= Math.exp(-dt * 11); land *= Math.exp(-dt * 9); slash = Math.min(1, slash + dt / 0.3);
      if (!s.ground) { air = true; fell = s.vy ?? 0; } else if (air) { air = false; land = clamp(-fell / 420, 0, 1); }
      free.update(dt, s.act?.[0] ?? null, s.act?.[1] ?? 0, s.hold ?? null); items.show(s.dead > 0 ? null : free.item); const turn = free.p[3] * free.w;
      tilt += ((load > 0 ? 1 : 0) - tilt) * ease(14); aim += ((s.scope ?? 0) - aim) * ease(16); brace += ((s.slide && since > 0.35 && !load ? 1 : 0) - brace) * ease(12); climb += ((s.vault ? 1 : 0) - climb) * ease(20); const low = s.sprintT ?? 0;
      const d = s.duck, hipY = 32 - 15 * d + Math.abs(Math.sin(phase)) * 1.6 * swing - land * 2.2;
      hips.position.y = hipY; torso.position.y = 2 - 1.5 * d; torso.scale.y = 1; head.position.y = 30 - 1.6 * d; const tall = head.position.y, h = bodyShape(d, s.lean ?? 0), bend = Math.asin(clamp(h.side / tall, -0.9, 0.9)), sway = -lean * 0.12;
      torso.rotation.set(-0.16 * d - f * 0.1, turn, sway - bend, 'ZXY'); torso.position.y += tall * (1 - Math.cos(bend)) + h.headY - bodyShape(d).headY; torso.position.x = tall * Math.sin(sway) * 0.85; torso.position.z = -head.position.y * Math.sin(torso.rotation.x) * 0.85; // leans from the hips, so the head stays where shots count. Peeking bends at the waist until the head is where the hit shape has it
      head.rotation.set(s.pitch * 0.6, -turn, flinch * 0.22 + bend * 0.45); // the head keeps looking ahead while the trunk turns
      legs.forEach((l, i) => {
        const a = phase + i * Math.PI, sw = Math.sin(a) * swing, lift = Math.max(0, Math.cos(a)) * swing, dir = f >= -0.1 ? 1 : -1;
        let th = sw * 0.75 * Math.min(1, Math.abs(f) + 0.15) * dir + d * 1.25, sh = -lift * 0.95 - d * 2.05; const out = sw * 0.4 * r; th += land * 0.45; sh -= land * 0.8;
        if (!s.ground) { th = 0.5 + i * 0.35 + d * 0.8; sh = -0.9 - d; } if (s.slide) { th = i ? 1.5 : 1.15; sh = i ? -0.2 : -1.6; }
        l.th.rotation.set(th, 0, out); l.sh.rotation.x = sh; l.ft.rotation.x = -(th + sh) * 0.8;
      });
      hold.position.set(5.2, 17 - Math.sin(phase * 2) * 0.4 * swing, -9 + kick * 2.5); hold.rotation.set(s.pitch * 0.95 * (1 - low) + 0.16 * d + kick * 0.15 - low * 0.5, 0.06 + low * 0.75, low * 0.2); hold.position.y -= low * 1.5; hold.position.z += low * 1.5; // sprinting carries it low across the chest, and it is level again exactly when it can fire
      // The weapon comes up after a swap, tips over for a reload, comes to the eye to aim, and stays on its line while the trunk turns
      const up1 = (s.draw ?? 0) ** 2, cut = Math.sin(slash * Math.PI); hold.position.x -= aim * 2.6 + cut * 7 * (side > 0 ? 1 : 0.3); hold.position.y += aim * 3 - up1 * 7 - tilt * 1.5 + cut * 3 - land * 1.5; hold.position.z -= cut * 5; hold.rotation.x += tilt * 0.3 - up1 * 0.9; hold.rotation.y += cut * 1.1 * side - turn; hold.rotation.z += tilt * 0.35 + flinch * 0.15; if (turn) hold.position.applyAxisAngle(up, -turn);
      const pull = clamp((load - 0.1) / 0.25, 0, 1) - clamp((load - 0.5) / 0.18, 0, 1); if (gun.parts.mag) gun.parts.mag.position.y = -pull * 7;
      for (let i = 0; i < 2; i++) {
        const A = arms[i], h = i === 0 ? gun.hand : gun.off; A.g.updateMatrix(); const t = h ? tmp.set(...h).multiplyScalar(1.12).applyEuler(hold.rotation).add(hold.position).sub(A.g.position).clone() : V(2, -18, 2 + sw2(phase) * 6 * swing);
        if (i) { // the free hand: to the belt and back in a reload, out for balance in a slide, or wherever the motion takes it
          t.lerp(tmp.set(1, -15, -5), pull).lerp(tmp.set(-9, -9, 7), brace).lerp(tmp.set(1, -15, -12), climb); // a bent trunk lifts one shoulder, so the hand is kept below the top of the head
          const cap = (tall * Math.cos(bend) - 1 + free.p[0] * Math.sin(bend)) / Math.cos(bend);
          t.lerp(tmp.set(free.p[0], Math.min(free.p[1], cap), free.p[2]).sub(A.g.position), free.w); palm.copy(t); items.root.position.copy(t);
        }
        const el = t.clone().multiplyScalar(0.5); el.y -= 5; el.x += i === 0 ? 3.5 : -3; limb(A.up, V(0, 0, 0), el); limb(A.lo, el, t);
      }
      if (s.dead > 0) { const k = Math.min(1, s.dead * 2.4), e = 1 - (1 - k) * (1 - k); const ax = tmp.set(s.fallZ, 0, -s.fallX).normalize(); root.quaternion.setFromAxisAngle(ax, e * 1.45).multiply(new T.Quaternion().setFromAxisAngle(up, s.yaw)); root.position.y = s.y + e * 6 + Math.sin(k * Math.PI) * 5; } 
    },
  };
  function sw2(p: number) { return Math.sin(p); }
}
