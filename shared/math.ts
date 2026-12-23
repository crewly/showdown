export interface V3 { x: number; y: number; z: number }
export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const wrap = (a: number) => {
  a = (a + Math.PI) % (Math.PI * 2);
  return a < 0 ? a + Math.PI : a - Math.PI;
};
export const dist2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
export const dist3 = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const DEG = Math.PI / 180;

// yaw 0 looks along -Z, positive yaw turns left, positive pitch looks up (same as three.js YXZ).
export function dirFrom(yaw: number, pitch: number, o: V3 = v3()): V3 {
  const c = Math.cos(pitch);
  o.x = -Math.sin(yaw) * c; o.y = Math.sin(pitch); o.z = -Math.cos(yaw) * c;
  return o;
}
export const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);
export const pitchTo = (dx: number, dy: number, dz: number) => Math.atan2(dy, Math.hypot(dx, dz));

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
