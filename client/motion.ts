// Poses for the free hand, shared by your own view and the figure your rival sees, and the things it can hold.
// To add a motion: name it in shared/motions.ts, then give it a held pose and a path here for both views.
import * as T from 'three';
import { clamp } from '../shared/math.ts';
import { MOTION_TIME, motionOf, type ActId, type Motion } from '../shared/motions.ts';
import { group, paint } from './models.ts';

/** Time, then position, then three more numbers: a rotation in first person; in third person the turn of the trunk and two zeros. */
type Key = readonly [number, number, number, number, number, number, number];
interface Path { held: Key; keys: readonly Key[] }

/** First person, in camera space: -Z is ahead and the crosshair is x 0, y 0. The hand must never cross it. */
export const OWN: Record<Motion, Path> = {
  throw: { held: [0, -6, -1.6, -11, 0.5, 0, 0.35], keys: [[0, -6.2, 0.4, -9.5, 0.8, 0, 0.4], [0.08, -4.6, 1.4, -15.5, -0.7, 0.1, 0.2], [0.2, -4.6, -3, -15, -1.1, 0.2, 0], [0.42, -5, -9, -11, -0.6, 0, 0]] },
  raise: { held: [0, -5.4, -4.4, -12, 0.2, 0.3, 0.2], keys: [[0, -5.2, -6, -12, -0.3, 0.3, 0], [0.12, -5.2, -0.6, -14, 0.9, 0.3, 0.2], [0.28, -5.2, -1, -14, 0.9, 0.3, 0.2], [0.46, -5, -9, -11, 0, 0, 0]] },
  place: { held: [0, -5, -4, -12, 0.3, 0.2, 0.2], keys: [[0, -5, -3, -12, 0.3, 0.2, 0.2], [0.12, -4.2, -6.4, -16, -0.8, 0, 0], [0.26, -4.2, -6.6, -16, -0.8, 0, 0], [0.46, -5, -10, -11, 0, 0, 0]] },
  send: { held: [0, -6.2, -3.4, -11, 0.2, 0.5, 0.5], keys: [[0, -7, -3, -9.5, 0.2, 0.7, 0.6], [0.12, -4.4, -1.8, -17, -0.4, -0.2, 0.9], [0.26, -4.6, -2.2, -16.5, -0.4, -0.2, 0.9], [0.44, -5, -9, -11, 0, 0, 0]] },
  press: { held: [0, -5, -3.4, -12, 0.5, 0.35, 0], keys: [[0, -5, -3.2, -12, 0.5, 0.35, 0], [0.09, -4.8, -3.9, -12.6, 0.2, 0.35, 0], [0.3, -5, -3.3, -12, 0.5, 0.35, 0], [0.5, -5, -9, -11, 0, 0, 0]] },
  charge: { held: [0, -5.6, -4, -12, 0.4, 0.2, 0], keys: [[0, -6, -7, -11, 0, 0, 0], [0.16, -5.2, -1.6, -13, 0.6, 0.2, 0.1], [0.74, -5, -1.2, -12.6, 0.8, 0.2, 0.1], [0.95, -5, -9, -11, 0, 0, 0]] },
  dash: { held: [0, -7, -5, -9, 0, 0, 0], keys: [[0, -5, -5, -12, 0, 0, 0], [0.08, -7.4, -4.6, -9.5, 0.3, 0.3, 0.5], [0.18, -7.6, -5, -9, 0.3, 0.3, 0.5], [0.34, -6, -8, -11, 0, 0, 0]] },
};
/** Third person, from the hips: the left shoulder is at -9.5, 20, 0 and an arm reaches 22. Nothing goes above the head. */
export const SEEN: Record<Motion, Path> = {
  throw: { held: [0, -15, 28, 2, 0.35, 0, 0], keys: [[0, -14, 29, 1, 0.4, 0, 0], [0.09, -9, 28, -19, -0.35, 0, 0], [0.22, -5, 13, -18, -0.3, 0, 0], [0.42, -5, 13, -16, 0, 0, 0]] },
  raise: { held: [0, -10, 9, -14, 0, 0, 0], keys: [[0, -10, 7, -15, 0, 0, 0], [0.12, -11, 28, -17, -0.15, 0, 0], [0.3, -11, 28, -17, -0.15, 0, 0], [0.46, -6, 14, -16, 0, 0, 0]] },
  place: { held: [0, -11, 12, -15, 0, 0, 0], keys: [[0, -10, 15, -17, -0.1, 0, 0], [0.12, -9, 3, -13, -0.3, 0, 0], [0.28, -9, 3, -13, -0.3, 0, 0], [0.46, -6, 14, -16, 0, 0, 0]] },
  send: { held: [0, -18, 14, -7, 0.2, 0, 0], keys: [[0, -22, 20, -2, 0.35, 0, 0], [0.12, -10, 22, -21, -0.35, 0, 0], [0.28, -10, 22, -21, -0.35, 0, 0], [0.44, -6, 14, -16, 0, 0, 0]] },
  press: { held: [0, -8, 17, -15, 0, 0, 0], keys: [[0, -8, 18, -15, 0, 0, 0], [0.09, -8, 15, -16, 0, 0, 0], [0.32, -8, 18, -15, 0, 0, 0], [0.5, -6, 14, -16, 0, 0, 0]] },
  charge: { held: [0, -14, 20, -10, 0, 0, 0], keys: [[0, -10, 10, -14, 0, 0, 0], [0.16, -16, 28, -5, 0.15, 0, 0], [0.74, -16, 29, -5, 0.15, 0, 0], [0.95, -6, 14, -16, 0, 0, 0]] },
  dash: { held: [0, -16, 6, 9, 0, 0, 0], keys: [[0, -8, 10, -10, 0, 0, 0], [0.08, -17, 7, 10, 0.2, 0, 0], [0.2, -17, 7, 10, 0.2, 0, 0], [0.34, -8, 12, -12, 0, 0, 0]] },
};
/** Where the hand is at time t of a motion, written into o as six numbers. */
export function along(keys: readonly Key[], t: number, o: number[]) {
  let i = 1; while (i < keys.length - 1 && keys[i][0] < t) i++;
  const a = keys[i - 1], b = keys[i]; let k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1); k = k * k * (3 - 2 * k);
  for (let n = 0; n < 6; n++) o[n] = a[n + 1] + (b[n + 1] - a[n + 1]) * k;
}

/** Follows whatever the free hand is doing and blends smoothly between holding, acting and going back to the weapon. */
export class Hand {
  /** 0: on the weapon. 1: fully in the motion. */
  w = 0; p = [0, 0, 0, 0, 0, 0]; item: ActId | null = null;
  private to = [0, 0, 0, 0, 0, 0];
  constructor(private paths: Record<Motion, Path>) {}
  update(dt: number, act: ActId | null, t: number, hold: ActId | null) {
    let want = 0, rate = 13; this.item = null;
    const m = act && motionOf(act);
    if (m && t < MOTION_TIME[m]) {
      along(this.paths[m].keys, t, this.to); if (t < MOTION_TIME[m] - 0.14) { want = 1; rate = 34; }
      // Something thrown leaves the hand at once, something put down leaves when the hand gets there
      if (t < { throw: 0.03, raise: 0.1, place: 0.12, send: 0.1, press: 0.4, charge: 0.8, dash: 0 }[m]) this.item = act;
    } else if (hold) { for (let n = 0; n < 6; n++) this.to[n] = this.paths[motionOf(hold)].held[n + 1]; want = 1; rate = 20; this.item = hold; }
    const k = this.w < 0.05 ? 1 : 1 - Math.exp(-dt * 42); for (let n = 0; n < 6; n++) this.p[n] += (this.to[n] - this.p[n]) * k;
    this.w += (want - this.w) * (1 - Math.exp(-dt * rate)); if (!want && this.w < 0.01) this.w = 0;
  }
}

/** Looks of thrown things in flight and in the hand, by the number the referee sends. */
export const throwMat = (n: number, glow: T.Material): T.Material => [paint(0xd8d2c4), paint(0xd9462c), glow, paint(0x9a7bff, 0.4, 0, 1)][n] ?? glow;
const THROWN: ActId[] = ['smoke', 'breach', 'sensor', 'gravity'];
/** The thing in the hand, at world size. Only one is shown at a time, and each is built once. */
export class Items {
  root = new T.Group(); private made = new Map<string, T.Group>(); private shown = '';
  constructor(private glow: T.Material, private shadow: boolean) {}
  show(id: ActId | null) {
    const m = id && motionOf(id), key = !id || !m ? '' : m === 'throw' ? id : m === 'send' ? (id === 'pulse' ? 'dart' : '') : m === 'dash' ? '' : m; if (key === this.shown) return;
    const old = this.made.get(this.shown); if (old) old.visible = false; this.shown = key; if (!key) return;
    let g = this.made.get(key); if (!g) { g = group(this.root); this.build(g, key as ActId | Motion | 'dart'); g.traverse((o) => { o.castShadow = this.shadow; }); this.made.set(key, g); } g.visible = true;
  }
  private build(g: T.Group, key: ActId | Motion | 'dart') {
    const add = (s: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0) => { const o = new T.Mesh(s, m); o.position.set(x, y, z); g.add(o); return o; }, dark = paint(0x2a3135, 0.5, 0.3);
    if (key === 'raise') { add(new T.BoxGeometry(6.4, 4.6, 1.6), paint(0x8fa3a8, 0.5, 0.4)); add(new T.BoxGeometry(5, 0.7, 1.9), this.glow); }
    else if (key === 'place') { add(new T.CylinderGeometry(3.6, 4.2, 1.8, 8), dark); add(new T.CylinderGeometry(2.4, 2.4, 0.7, 8), this.glow, 0, 1.1); }
    else if (key === 'press') { add(new T.BoxGeometry(4.4, 6, 1), dark); add(new T.BoxGeometry(3.4, 3.6, 0.3), this.glow, 0, 0.7, 0.6); }
    else if (key === 'charge') add(new T.IcosahedronGeometry(2.3, 1), this.glow);
    else if (key === 'dart') { const c = add(new T.ConeGeometry(1.1, 6, 8), dark, 0, 0, -2); c.rotation.x = -Math.PI / 2; add(new T.SphereGeometry(1.2, 8, 6), this.glow, 0, 0, 1.2); }
    else { add(new T.CylinderGeometry(2.3, 2.3, 6.2, 12), throwMat(THROWN.indexOf(key as ActId), this.glow)); add(new T.CylinderGeometry(1.2, 1.6, 1.4, 10), dark, 0, 3.7); add(new T.CylinderGeometry(2.36, 2.36, 0.8, 12), dark, 0, 1.6); }
  }
}
