// The build phase, seen from above: where the camera hangs, and what the cursor or finger points at.
import * as T from 'three';
import type { MapDef } from '../shared/maps.ts';
import { clamp } from '../shared/math.ts';
import { newTrace, type World } from '../shared/world.ts';

/** Screen edges covered by panels, in pixels. */
export interface Inset { l: number; r: number; t: number; b: number }
const FOV = 34, TILT = 0.24, ROOF = 300; // everything above ROOF is cut away
const tr = newTrace();

export class Board {
  cam = new T.PerspectiveCamera(FOV, 1, 10, 9000); zoom = 1; panF = 0; panR = 0;
  private f: number; private key = ''; private now: number[] | null = null; private mid = 0; private dist = 1500;
  /** side 0 owns the half with negative x. Your own half is always at the bottom of the screen, your rival's at the top. */
  constructor(private map: MapDef, side: number) { this.f = side ? -1 : 1; }
  reset() { this.now = null; this.zoom = 1; this.panF = this.panR = 0; }

  /** whole: show both halves, for the look at the finished arena. */
  aim(w: number, h: number, inset: Inset, whole: boolean, dt: number) {
    const c = this.cam, key = [w, h, inset.l, inset.r, inset.t, inset.b, whole].join();
    c.aspect = w / h;
    if (key !== this.key) {
      this.key = key; const near = -this.map.hx - 20, far = whole ? this.map.hx + 20 : this.map.hx * 0.24, iw = (w - inset.l - inset.r) / w, ih = (h - inset.t - inset.b) / h, v = new T.Vector3();
      this.mid = (near + far) / 2; this.dist = 1500; c.clearViewOffset();
      for (let i = 0; i < 24; i++) {
        this.put(this.mid, 0, this.dist); let x1 = 0, y0 = 9, y1 = -9;
        for (const a of [near, far]) for (const z of [-1, 1]) for (const y of [0, a === near ? 0 : 120]) { v.set(a * this.f, y, z * (this.map.hz + 10)).project(c); x1 = Math.max(x1, Math.abs(v.x)); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
        this.mid += ((y0 + y1) / 2) * this.dist * Math.tan((FOV * Math.PI) / 360) * 0.9; this.dist *= Math.max(x1 / iw, (y1 - y0) / 2 / ih);
      }
    }
    const to = [this.mid + (whole ? 0 : this.panF), whole ? 0 : this.panR, this.dist / (whole ? 1 : this.zoom), (inset.r - inset.l) / 2, (inset.b - inset.t) / 2], k = this.now ? 1 - Math.exp(-dt * (whole ? 5 : 22)) : 1;
    this.now = to.map((v, i) => (this.now ? this.now[i] + (v - this.now[i]) * k : v)); const [f, r, d, ox, oy] = this.now; c.setViewOffset(w, h, ox, oy, w, h); this.put(f, r, d);
  }
  private put(forward: number, right: number, d: number) {
    const c = this.cam, s = Math.sin(TILT), k = Math.cos(TILT), x = forward * this.f, z = right * this.f;
    c.position.set(x - this.f * s * d, k * d, z); c.up.set(this.f, 0, 0); c.lookAt(x, 0, z); c.near = Math.max(20, d - ROOF / k - Math.max(0, d * 0.02)); c.far = d * 3; c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
  /** Moves the view by a finger's travel. */
  drag(dx: number, dy: number, h: number) { const k = this.perPixel(h); this.panR = clamp(this.panR - dx * k, -this.map.hz * 0.7, this.map.hz * 0.7); this.panF = clamp(this.panF + dy * k, -this.map.hx * 0.5, this.map.hx * 0.6); }
  pinch(k: number) { this.zoom = clamp(this.zoom * k, 1, 3); if (this.zoom === 1) this.panF = this.panR = 0; }
  perPixel(h: number) { return (2 * (this.dist / this.zoom) * Math.tan((FOV * Math.PI) / 360)) / h; }
  /** Screen travel to arena travel. */
  toward(dx: number, dy: number, h: number) { const k = this.perPixel(h); return { x: -dy * k * this.f, z: dx * k * this.f }; }

  /** The floor or placed piece under a point on the screen. */
  pick(sx: number, sy: number, w: number, h: number, world: World): { x: number; z: number; obj: number } | null {
    const o = this.cam.position, d = new T.Vector3((sx / w) * 2 - 1, 1 - (sy / h) * 2, 0.5).unproject(this.cam).sub(o).normalize(); if (d.y > -0.05) return null;
    const a = (o.y - ROOF * 0.9) / -d.y, b = (o.y + 4) / -d.y, t = world.trace(o.x + d.x * a, o.y + d.y * a, o.z + d.z * a, o.x + d.x * b, o.y + d.y * b, o.z + d.z * b, 0, 0, tr, (q) => q.mat !== 'clip');
    return { x: t.x, z: t.z, obj: t.brush?.obj ?? 0 };
  }
  screen(x: number, y: number, z: number, w: number, h: number) { const v = new T.Vector3(x, y, z).project(this.cam); return { x: (v.x * 0.5 + 0.5) * w, y: (0.5 - v.y * 0.5) * h }; }
}
