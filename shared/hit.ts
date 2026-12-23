import type { V3 } from './math.ts';
import { lerp } from './math.ts';
import { HULL } from './config.ts';

export type Part = 'head' | 'body' | 'leg';
/** Body shape shared by hit detection and the drawn model, so what you see is what you hit.
 *  side: how far the head sits to the player's right. The chest follows by `chest` of that, the belly by `belly`. */
export function bodyShape(duck: number, lean = 0) {
  return { side: lean * HULL.lean, chest: 0.6, belly: 0.2, headY: lerp(64, 45, duck) - Math.abs(lean) * HULL.leanDrop, headR: 7.2, top: lerp(56, 38, duck), bodyR: 11.5, hip: lerp(29, 15, duck), legR: 9 };
}
function cylinder(o: V3, d: V3, cx: number, cz: number, r: number, y0: number, y1: number): number {
  const ox = o.x - cx, oz = o.z - cz, a = d.x * d.x + d.z * d.z, b = ox * d.x + oz * d.z, c = ox * ox + oz * oz - r * r;
  let best = Infinity;
  if (a > 1e-9) {
    const q = b * b - a * c;
    if (q < 0) return Infinity;
    const t = (-b - Math.sqrt(q)) / a, y = o.y + d.y * t;
    if (t > 0 && y >= y0 && y <= y1) best = t;
  }
  if (Math.abs(d.y) > 1e-6) for (const y of [y0, y1]) {
    const t = (y - o.y) / d.y;
    if (t > 0 && t < best && (ox + d.x * t) ** 2 + (oz + d.z * t) ** 2 <= r * r) best = t;
  }
  return best;
}
export function sphere(o: V3, d: V3, x: number, y: number, z: number, r: number): number {
  const ox = o.x - x, oy = o.y - y, oz = o.z - z, b = ox * d.x + oy * d.y + oz * d.z, q = b * b - (ox * ox + oy * oy + oz * oz - r * r);
  if (q < 0) return Infinity;
  const t = -b - Math.sqrt(q);
  return t > 0 ? t : Infinity;
}
/** Distance along a unit ray to a player at p, with the part it hits. */
export function hitBody(o: V3, d: V3, p: { x: number; y: number; z: number; duck: number; lean?: number; yaw?: number }): { t: number; part: Part } {
  const s = bodyShape(p.duck, p.lean), rx = Math.cos(p.yaw ?? 0) * s.side, rz = -Math.sin(p.yaw ?? 0) * s.side;
  const h = sphere(o, d, p.x + rx, p.y + s.headY, p.z + rz, s.headR), l = cylinder(o, d, p.x, p.z, s.legR, p.y, p.y + s.hip);
  let b = Infinity;
  if (!s.side) b = cylinder(o, d, p.x, p.z, s.bodyR, p.y + s.hip, p.y + s.top);
  else { const mid = p.y + (s.hip + s.top) / 2; b = Math.min(cylinder(o, d, p.x + rx * s.belly, p.z + rz * s.belly, s.bodyR, p.y + s.hip, mid), cylinder(o, d, p.x + rx * s.chest, p.z + rz * s.chest, s.bodyR, mid, p.y + s.top)); }
  const t = Math.min(h, b, l);
  return { t, part: t === h ? 'head' : t === b ? 'body' : 'leg' };
}
