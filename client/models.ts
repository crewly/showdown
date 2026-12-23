// Weapons and characters, built from simple shapes. The same gun model is used in first and third person.
import * as T from 'three';
import { CHARACTERS, type CharId } from '../shared/characters.ts';
import type { Fit } from '../shared/attachments.ts';
import type { WeaponId } from '../shared/weapons.ts';
import { buildFitted } from './attachments.ts';

const mats = new Map<string, T.MeshStandardMaterial>();
export function paint(color: number, rough = 0.6, metal = 0, glow = 0): T.MeshStandardMaterial {
  const k = `${color}|${rough}|${metal}|${glow}`; let m = mats.get(k);
  if (!m) { m = new T.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); if (glow) { m.emissive.setHex(color); m.emissiveIntensity = glow; } mats.set(k, m); }
  return m;
}
export const STEEL = () => paint(0x7d8890, 0.32, 0.6), DARK = () => paint(0x3c454b, 0.5, 0.35), LIGHT = () => paint(0xd2d8d8, 0.25, 0.7), GRIP = () => paint(0x4a4542, 0.85);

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

export interface Gun { root: T.Group; muzzle: T.Object3D; parts: Record<string, T.Object3D>; hand: [number, number, number]; off: [number, number, number] | null; pose: [number, number, number]; aim?: [number, number, number]; mount: [number, number]; bore: Bore }
// aim: the point to look through, when a sight is fitted
/** Bore height, where the barrel leaves the body, its radius, and where the standard barrel ends. */
export interface Bore { y: number; z: number; r: number; end: number }
/** Where parts attach. Keep these in step with the shapes in buildGun: a sight sits at [height, z] and a new barrel grows from bore.z. */
const MOUNT: Record<WeaponId, [number, number]> = { revolver: [2, -1.6], pistol: [2.45, -0.9], autopistol: [2.45, -0.7], shotgun: [1.95, -2], smg: [2.35, -3], carbine: [2.65, -3.4], longrifle: [2.35, -2.8], ricochet: [2.55, -7.4], blade: [0, 0] };
const BORE: Record<WeaponId, Bore> = {
  revolver: { y: 1.75, z: -3.6, r: 0.62, end: -11.8 }, pistol: { y: 1.75, z: -6.6, r: 0.42, end: -7.6 }, autopistol: { y: 1.75, z: -6.1, r: 0.42, end: -8 }, shotgun: { y: 1.55, z: -4.6, r: 0.72, end: -21.5 }, smg: { y: 1.3, z: -7.8, r: 0.6, end: -13.1 },
  carbine: { y: 1.2, z: -14.8, r: 0.42, end: -22.4 }, longrifle: { y: 1.75, z: -6.6, r: 0.55, end: -28.9 }, ricochet: { y: 1, z: -6.5, r: 0.95, end: -10 }, blade: { y: 0, z: 0, r: 0, end: 0 },
};
const ACCENT: Record<WeaponId, number> = { revolver: 0xc98b3c, pistol: 0x2f8f8a, autopistol: 0xe3b52f, shotgun: 0xb4482f, smg: 0x3f7fb5, carbine: 0x6e7d4a, longrifle: 0x8a5a3a, ricochet: 0xe8623a, blade: 0xe9e2d2 };

export function buildGun(id: WeaponId): Gun {
  const root = new T.Group(), parts: Record<string, T.Object3D> = {}, acc = paint(ACCENT[id], 0.5, 0.15);
  let mz: [number, number, number] = [0, 1.6, -10], hand: [number, number, number] = [0, -2.2, 1.2], off: [number, number, number] | null = [-0.6, -2.2, 0.6], pose: [number, number, number] = [4.6, -5.4, -13];
  const wood = paint(0x7a4526, 0.55), steel = STEEL(), dark = DARK(), light = LIGHT(), grip = GRIP();
  // Pieces a fitted sight or barrel replaces
  const tip = (parts.tip = group(root)), sight = (parts.sight = group(root));
  switch (id) {
    case 'revolver': {
      box(root, light, 1.3, 1.9, 5.2, 0, 1, -1.4); tube(tip, light, 0.62, 8.4, 0, 1.75, -7.6); box(tip, light, 0.5, 0.55, 8, 0, 2.45, -7.4); box(tip, steel, 0.8, 0.8, 7, 0, 0.85, -7.2);
      box(tip, dark, 0.22, 0.6, 0.7, 0, 2.95, -11.1); box(root, light, 1.2, 2.1, 2.2, 0, 0.35, 1.5, 0.2); box(root, wood, 1.3, 4.4, 2.1, 0, -1.9, 2, 0.32, 0.35); box(root, acc, 1.36, 0.5, 2.15, 0, -4.1, 2.75, 0.32);
      const arm = (parts.cylinder = group(root, 0.55, 0.2, -2.3)), cyl = (parts.spin = group(arm, -0.55, 0.95, 0));
      const c = add(cyl, new T.CylinderGeometry(1.32, 1.32, 2.9, 12), steel, 0, 0, 0, Math.PI / 2); void c;
      for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; add(cyl, new T.CylinderGeometry(0.33, 0.33, 0.12, 8), acc, Math.cos(a) * 0.85, Math.sin(a) * 0.85, 1.48, Math.PI / 2); add(cyl, new T.CylinderGeometry(0.2, 0.2, 3.1, 6), dark, Math.cos(a + 0.52) * 1.27, Math.sin(a + 0.52) * 1.27, -0.4, Math.PI / 2); }
      const h = (parts.hammer = group(root, 0, 1, 1.9)); box(h, dark, 0.35, 1.5, 0.6, 0, 0.7, 0.2, 0.4);
      add(root, new T.TorusGeometry(0.85, 0.14, 6, 14), steel, 0, -0.55, -0.6, 0, Math.PI / 2); mz = [0, 1.75, -12]; hand = [0, -1.6, 2]; off = [-0.7, -2.4, 1.6]; break;
    }
    case 'pistol': case 'autopistol': {
      const auto = id === 'autopistol', s = (parts.slide = group(root)), len = auto ? 7.6 : 8.6;
      box(s, auto ? dark : light, 1.35, 1.45, len, 0, 1.75, -2.6); for (let i = 0; i < 5; i++) box(s, dark, 1.4, 1, 0.16, 0, 1.75, 0.2 + i * 0.32); box(s, dark, 0.2, 0.35, 0.3, 0, 2.6, -2.4 - len / 2 + 0.5); box(s, dark, 0.9, 0.35, 0.3, 0, 2.6, 1.1);
      box(root, acc, 1.2, 0.95, len - 1.2, 0, 0.65, -2.2); tube(tip, dark, 0.42, 1, 0, 1.75, -2.6 - len / 2 - 0.2); box(root, grip, 1.25, 4.3, 2, 0, -1.7, 1, 0.24, 0.3);
      const m = (parts.mag = group(root)); box(m, dark, 0.9, auto ? 5.8 : 4, 1.3, 0, auto ? -2.9 : -1.9, auto ? 1.35 : 1, 0.24); if (auto) { box(root, dark, 0.9, 2.6, 0.9, 0, -0.9, -4.4, 0.1); tube(tip, steel, 0.62, 1.4, 0, 1.75, -7.3); }
      add(root, new T.TorusGeometry(0.75, 0.13, 6, 12), dark, 0, -0.35, -0.9, 0, Math.PI / 2); mz = [0, 1.75, -7.8]; hand = [0, -1.6, 1.1]; break;
    }
    case 'shotgun': {
      box(root, steel, 1.7, 2.5, 7.5, 0, 0.7, -1.5); tube(tip, steel, 0.72, 17, 0, 1.55, -13); tube(tip, dark, 0.62, 13.5, 0, 0.1, -11.4); box(tip, dark, 0.18, 0.4, 0.4, 0, 2.4, -21);
      box(root, acc, 1.6, 2.6, 8, 0, -0.9, 6.6, 0.16, 0.35); box(root, dark, 1.62, 3.3, 0.7, 0, -1.5, 10.8, 0.1); box(root, acc, 1.3, 3.4, 1.7, 0, -1.7, 2.3, 0.4, 0.3);
      const p = (parts.pump = group(root)); box(p, acc, 2, 1.9, 5.4, 0, 0.05, -9.6, 0, 0.4); for (let i = 0; i < 6; i++) box(p, dark, 2.06, 1.5, 0.22, 0, 0.05, -11.6 + i * 0.8);
      for (let i = 0; i < 4; i++) add(root, new T.CylinderGeometry(0.38, 0.38, 1.7, 8), paint(0xd13b2a, 0.5), 1.05, 0.9, -3.6 + i * 1.1); mz = [0, 1.55, -22]; hand = [0, -1.8, 2.2]; off = [-0.4, -1, -9.6]; pose = [5, -6, -13]; break;
    }
    case 'smg': {
      box(root, dark, 1.8, 2.7, 10, 0, 1, -3); box(root, acc, 1.9, 1, 7, 0, 1.4, -3.6); tube(tip, steel, 0.95, 5.4, 0, 1.3, -10.4); for (let i = 0; i < 4; i++) tube(tip, dark, 1.02, 0.35, 0, 1.3, -8.8 - i * 1.1);
      box(root, grip, 1.2, 4, 1.8, 0, -2, 1.2, 0.26, 0.3); const m = (parts.mag = group(root)); box(m, steel, 1, 6.4, 1.7, 0, -3, -4.6, -0.1); box(root, grip, 1, 2.8, 1.1, 0, -1.6, -8.2, 0, 0.3);
      box(root, dark, 0.5, 0.5, 6, 0, 1.4, 4.8); box(root, dark, 1, 3, 0.7, 0, 0.6, 7.7); const b = (parts.bolt = group(root)); box(b, light, 0.5, 0.4, 0.8, 1, 1.9, -2.6); box(sight, dark, 1, 0.9, 2.2, 0, 2.9, -3); box(sight, paint(0xff5a3a, 0.4, 0, 1.4), 0.24, 0.24, 0.1, 0, 3.05, -1.85); mz = [0, 1.3, -13.4]; hand = [0, -1.8, 1.4]; off = [-0.3, -2.2, -8]; break;
    }
    case 'carbine': {
      box(root, dark, 1.7, 2.6, 9, 0, 0.9, -2.5); box(root, acc, 1.8, 1.8, 8.6, 0, 1.2, -11, 0, 0.35); for (let i = 0; i < 5; i++) box(root, dark, 1.86, 0.5, 0.9, 0, 1.2, -14 + i * 1.5); tube(tip, steel, 0.42, 7, 0, 1.2, -18); tube(tip, dark, 0.68, 2, 0, 1.2, -21.4);
      box(root, grip, 1.2, 4, 1.8, 0, -2, 1.4, 0.3, 0.3); const m = (parts.mag = group(root)); box(m, steel, 1.05, 5.4, 2.4, 0, -2.6, -4.2, -0.22); box(m, acc, 1.1, 0.7, 2.5, 0, -5.1, -3.6, -0.22);
      box(root, acc, 1.4, 2.6, 5, 0, 0.3, 6.6, 0.06, 0.35); box(root, dark, 1.4, 1.4, 3, 0, 1, 3.2); box(root, dark, 1.5, 3.6, 0.7, 0, 0, 9.2); const b = (parts.bolt = group(root)); box(b, light, 0.5, 0.4, 0.9, 1, 1.6, -1.8);
      box(root, dark, 1.2, 0.5, 3.6, 0, 2.4, -3.4); box(sight, dark, 1.3, 1.5, 0.25, 0, 3.3, -4.4); box(sight, paint(0x6fd6ff, 0.1, 0, 0.35), 0.95, 1.05, 0.28, 0, 3.35, -4.4); mz = [0, 1.2, -22.6]; hand = [0, -1.8, 1.6]; off = [-0.4, -0.1, -10.6]; pose = [4.8, -5.7, -13]; break;
    }
    case 'longrifle': {
      box(root, wood, 1.7, 2.3, 21, 0, 0.1, -5, 0, 0.4); box(root, dark, 1.4, 1.5, 9, 0, 1.6, -2.4); tube(tip, steel, 0.55, 20, 0, 1.75, -16.6); tube(tip, dark, 0.85, 3, 0, 1.75, -27.4);
      box(root, wood, 1.6, 3.4, 7.6, 0, -1.1, 8.6, 0.14, 0.45); box(root, dark, 1.65, 3.9, 0.6, 0, -1.8, 12.4, 0.08); box(root, wood, 1.3, 3.2, 1.8, 0, -1.8, 2.8, 0.5, 0.35);
      tube(sight, dark, 0.85, 9, 0, 4, -3); tube(sight, dark, 1.25, 2.4, 0, 4, -8, 0.95); tube(sight, dark, 1.15, 1.8, 0, 4, 1.8); tube(sight, paint(0x9fdcff, 0.05, 0.2, 0.3), 1.05, 0.1, 0, 4, -9.22); box(sight, dark, 0.5, 1.6, 0.8, 0, 2.8, -5); box(sight, dark, 0.5, 1.6, 0.8, 0, 2.8, -0.8);
      const b = (parts.bolt = group(root, 0, 1.8, 0.4)); tube(b, light, 0.4, 4, 0, 0, -0.6); add(b, new T.CylinderGeometry(0.2, 0.2, 2.2, 8), light, 1.1, -0.35, 0.8, 0, 0, 1.2); add(b, new T.SphereGeometry(0.45, 10, 8), acc, 2, -0.75, 0.8);
      const m = (parts.mag = group(root)); box(m, dark, 1.1, 1.8, 3, 0, -1.6, -2.6); mz = [0, 1.75, -29]; hand = [0, -1.6, 3]; off = [-0.4, -1, -10]; pose = [4.9, -5.9, -13]; break;
    }
    case 'ricochet': {
      box(root, acc, 3.2, 2.2, 8, 0, 0.9, -3.4, 0, 0.5); box(root, dark, 3.8, 0.7, 9.6, 0, 2.2, -4.6); box(root, dark, 3.8, 0.7, 9.6, 0, -0.2, -4.6); box(tip, light, 0.5, 0.35, 9, 1.5, 1, -4.8); box(tip, light, 0.5, 0.35, 9, -1.5, 1, -4.8);
      box(root, grip, 1.25, 4, 1.9, 0, -2.1, 1.4, 0.28, 0.3); box(root, dark, 1.6, 2.4, 4, 0, 0.6, 3); const s = (parts.spin = group(root, 0, 3.1, -2.6)); add(s, new T.CylinderGeometry(1.9, 1.9, 1.5, 18), dark, 0, 0, 0);
      for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; add(s, new T.CylinderGeometry(0.4, 0.4, 1.6, 8), paint(0xffd27a, 0.4, 0, 0.8), Math.cos(a) * 1.25, 0.05, Math.sin(a) * 1.25); } box(root, grip, 1.1, 2.6, 1.2, 0, -1.6, -7, 0, 0.3); mz = [0, 1, -10]; off = [-0.4, -2.2, -6.8]; break;
    }
    case 'blade': {
      const s = new T.Shape(); s.moveTo(-0.7, 0); s.lineTo(0.7, 0); s.lineTo(0.75, 6.8); s.lineTo(-0.35, 9.6); s.lineTo(-0.75, 7.4);
      add(root, new T.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelSize: 0.16, bevelThickness: 0.12, bevelSegments: 1 }), light, 0, 0.6, -1, -Math.PI / 2, 0, 0); box(root, acc, 2.4, 0.6, 0.6, 0, 0.6, -0.8); box(root, grip, 1, 1.2, 4.2, 0, 0.5, 1.4, 0, 0.4); hand = [0, 0.2, 1.4]; off = null; mz = [0, 0.6, -9]; pose = [5.6, -5.4, -11]; break;
    }
  }
  const muzzle = group(root, ...mz);
  return { root, muzzle, parts, hand, off, pose, mount: MOUNT[id], bore: BORE[id] };
}

export interface Body { root: T.Group; update(dt: number, s: BodyState): void; setGun(w: WeaponId, fit?: Fit): void; muzzle(o: T.Vector3): T.Vector3; dispose(): void }
export interface BodyState { x: number; y: number; z: number; yaw: number; pitch: number; vx: number; vz: number; duck: number; ground: boolean; slide: boolean; dead: number; fallX: number; fallZ: number }

/** A figure whose head, trunk and legs line up with the hit shapes in shared/hit.ts. */
export function buildBody(char: CharId, rim: number | null, weapon: WeaponId, fit?: Fit): Body {
  const c = CHARACTERS[char].color, root = new T.Group(), owned: T.Material[] = [];
  const edge = (m: T.MeshStandardMaterial) => {
    if (rim === null) return m;
    const k = m.clone(), col = new T.Color(rim); owned.push(k);
    k.onBeforeCompile = (s) => { s.uniforms.uRim = { value: col }; s.fragmentShader = 'uniform vec3 uRim;\n' + s.fragmentShader.replace('#include <opaque_fragment>', 'float rimK = pow(1. - saturate(dot(normalize(vViewPosition), normal)), 2.2); outgoingLight += uRim * rimK * .95;\n#include <opaque_fragment>'); };
    return k;
  };
  const suit = edge(paint(new T.Color(c).multiplyScalar(0.95).getHex(), 0.7)), pants = edge(paint(0x3a3f45, 0.85)), pad = edge(paint(0xe8dfce, 0.6)), skin = edge(paint(0x2b3034, 0.45, 0.2)), glow = paint(rim ?? 0x8ff0e0, 0.4, 0, 1.6);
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
  const hold = group(torso, 5.5, 17, -9); let gun = buildFitted(weapon, fit), kick = 0;
  const arms = [1, -1].map((s) => { const g = group(torso, s * 9.5, 20, 0), up = new T.Mesh(new T.CapsuleGeometry(2.5, 9, 4, 8), suit), lo = new T.Mesh(new T.CapsuleGeometry(2.2, 8.5, 4, 8), skin); up.castShadow = lo.castShadow = true; g.add(up, lo); return { g, up, lo }; });
  const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), up = V(0, 1, 0), tmp = V(), tmp2 = V();
  const mount = () => { hold.clear(); gun.root.scale.setScalar(1.12); gun.root.traverse((o) => { o.castShadow = true; }); hold.add(gun.root); };
  mount();
  let phase = 0, swing = 0, lean = 0;
  const limb = (m: T.Mesh, a: T.Vector3, b: T.Vector3) => { m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(up, tmp2.copy(b).sub(a).normalize()); };
  return {
    root,
    setGun(w, f) { gun = buildFitted(w, f); mount(); },
    muzzle: (o) => gun.muzzle.getWorldPosition(o),
    dispose() { root.removeFromParent(); for (const m of owned) m.dispose(); },
    update(dt, s) {
      root.position.set(s.x, s.y, s.z); root.rotation.y = s.yaw;
      const sp = Math.hypot(s.vx, s.vz), sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), f = (-s.vx * sy - s.vz * cy) / 250, r = (s.vx * cy - s.vz * sy) / 250;
      phase += sp * dt * 0.062; const run = s.ground && !s.slide ? Math.min(1, sp / 200) : 0; swing += (run - swing) * Math.min(1, dt * 14); lean += (r - lean) * Math.min(1, dt * 10); kick *= Math.exp(-dt * 14);
      const d = s.duck, hipY = 32 - 15 * d + Math.abs(Math.sin(phase)) * 1.6 * swing;
      hips.position.y = hipY; torso.position.y = 2 - 1.5 * d; torso.scale.y = 1; head.position.y = 30 - 1.6 * d; torso.rotation.set(-0.16 * d - f * 0.1, 0, -lean * 0.12); head.rotation.x = s.pitch * 0.6;
      legs.forEach((l, i) => {
        const a = phase + i * Math.PI, sw = Math.sin(a) * swing, lift = Math.max(0, Math.cos(a)) * swing, dir = f >= -0.1 ? 1 : -1;
        let th = sw * 0.75 * Math.min(1, Math.abs(f) + 0.15) * dir + d * 1.25, sh = -lift * 0.95 - d * 2.05; const side = sw * 0.4 * r;
        if (!s.ground) { th = 0.5 + i * 0.35 + d * 0.8; sh = -0.9 - d; } if (s.slide) { th = i ? 1.5 : 1.15; sh = i ? -0.2 : -1.6; }
        l.th.rotation.set(th, 0, side); l.sh.rotation.x = sh; l.ft.rotation.x = -(th + sh) * 0.8;
      });
      hold.position.set(5.2, 17 - Math.sin(phase * 2) * 0.4 * swing, -9 + kick * 2.5); hold.rotation.set(s.pitch * 0.95 + 0.16 * d + kick * 0.15, 0.06, 0);
      for (let i = 0; i < 2; i++) {
        const A = arms[i], h = i === 0 ? gun.hand : gun.off; A.g.updateMatrix(); const t = h ? tmp.set(...h).multiplyScalar(1.12).applyEuler(hold.rotation).add(hold.position).sub(A.g.position).clone() : V(2, -18, 2 + sw2(phase) * 6 * swing);
        const el = t.clone().multiplyScalar(0.5); el.y -= 5; el.x += i === 0 ? 3.5 : -3; limb(A.up, V(0, 0, 0), el); limb(A.lo, el, t);
      }
      if (s.dead > 0) { const k = Math.min(1, s.dead * 2.4), e = 1 - (1 - k) * (1 - k); const ax = tmp.set(s.fallZ, 0, -s.fallX).normalize(); root.quaternion.setFromAxisAngle(ax, e * 1.45).multiply(new T.Quaternion().setFromAxisAngle(up, s.yaw)); root.position.y = s.y + e * 6 + Math.sin(k * Math.PI) * 5; } 
    },
  };
  function sw2(p: number) { return Math.sin(p); }
}
