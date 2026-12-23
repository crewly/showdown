// The weapon in your hands. All motion is procedural: springs for kick, and a short routine per weapon for reloads.
import * as T from 'three';
import { clamp } from '../shared/math.ts';
import { MOTION_TIME, motionOf, type ActId } from '../shared/motions.ts';
import { fitted, type Fit } from '../shared/attachments.ts';
import type { Worn } from '../shared/skins.ts';
import type { WeaponId } from '../shared/weapons.ts';
import { buildFitted } from './attachments.ts';
import { Hand, Items, OWN } from './motion.ts';
import { paint, type Gun } from './models.ts';
import { tex } from './textures.ts';

const KICK: Record<WeaponId, [number, number, number]> = { revolver: [4.4, 0.34, 0.09], pistol: [1.8, 0.12, 0.04], autopistol: [1, 0.05, 0.05], shotgun: [6, 0.26, 0.05], smg: [1.1, 0.03, 0.03], carbine: [1.7, 0.045, 0.03], longrifle: [6.5, 0.24, 0.05], ricochet: [3.4, 0.16, 0.04], blade: [0, 0, 0] };
const ease = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const span = (t: number, a: number, b: number) => ease((t - a) / (b - a));

/** A weapon with the hands on it, built once and kept, so that swapping back never stalls. */
interface Held { gun: Gun; rig: T.Group; hands: T.Group[]; arms: T.Group[] }
const ELBOW = new T.Vector3(-13, -15, -3), DOWN = new T.Vector3(-2.4, -4.2, 8.2).normalize(); // where the free arm comes from, and how it lies while on the weapon

export class ViewModel {
  worn: Worn = {};
  scene = new T.Scene(); cam = new T.PerspectiveCamera(54, 1, 0.5, 200); private rig!: T.Group; private gun!: Gun; private kept = new Map<string, Held>();
  private old: T.Group | null = null; private oldT = 0; private oldFor = 0; private drawFor = 1; private spr = 0; private sl = 0; private brace = 0; private climb = 0; private drift = 0; private dive = 0; private vd = 0;
  private free = new Hand(OWN); private items: Items; private acting: ActId | null = null; private actT = 0; private m4 = new T.Matrix4(); private q = new T.Quaternion(); private e = new T.Euler(); private v = new T.Vector3(); private id: WeaponId | null = null; private fit = ''; private flash: T.Sprite; private ft = 0; private hands: T.Group[] = []; private arms: T.Group[] = [];
  private kz = 0; private kr = 0; private kt = 0; private vz = 0; private vr = 0; private sx = 0; private sy = 0; private bob = 0; private air = 0; private shotAt = 9; private time = 0; private slash = 1; private slashDir = 1; private skin: T.Material; private cuff: T.Material; private spinV = 0; private light: T.PointLight;
  constructor(color: number, sun: number, sky: number, env: T.Texture | null) {
    this.scene.environment = env; this.scene.environmentIntensity = 0.7;
    this.scene.add(new T.HemisphereLight(sky, 0xb49a80, 1.5)); const d = new T.DirectionalLight(sun, 2.8); d.position.set(-5, 9, 6); this.scene.add(d); this.light = new T.PointLight(0xffc070, 0, 60, 1.5); this.scene.add(this.light);
    this.skin = paint(0x2b3034, 0.7, 0.1); this.cuff = paint(color, 0.8);
    this.items = new Items(paint(color, 0.4, 0, 1.2), false); this.items.root.scale.setScalar(0.5); this.items.root.position.set(1.3, 0.6, -0.5);
    this.flash = new T.Sprite(new T.SpriteMaterial({ map: tex('flash'), transparent: true, blending: T.AdditiveBlending, depthWrite: false })); this.flash.visible = false;
  }
  private set(id: WeaponId, fit: Fit) {
    this.id = id; this.fit = fit.join(); const key = `${id}|${this.fit}|${this.worn[id]}`; let k = this.kept.get(key); if (!k) this.kept.set(key, (k = this.make(id, fit)));
    if (this.rig) this.rig.visible = false; this.rig = k.rig; this.gun = k.gun; this.hands = k.hands; this.arms = k.arms; this.rig.visible = true; this.gun.muzzle.add(this.flash); this.hands[1].add(this.items.root); this.slash = 1; this.shotAt = 9;
  }
  private make(id: WeaponId, fit: Fit): Held {
    const gun = buildFitted(id, fit, this.worn[id], 'first'), rig = new T.Group(), hands: T.Group[] = [], arms: T.Group[] = []; gun.root.traverse((o) => { o.castShadow = false; }); rig.add(gun.root); this.scene.add(rig);
    const mk = (at: [number, number, number], s: number) => {
      const g = new T.Group(); g.position.set(...at); const palm = new T.Mesh(new T.SphereGeometry(1.5, 12, 10), this.skin); palm.scale.set(0.95, 1.15, 1.25); g.add(palm);
      for (let i = 0; i < 4; i++) { const f = new T.Mesh(new T.CapsuleGeometry(0.44, 1.5, 3, 8), this.skin); f.position.set(-s * 0.95, 0.95 - i * 0.72, -0.75); f.rotation.set(0, 0.3 * s, Math.PI / 2); g.add(f); }
      const arm = new T.Group(); g.add(arm); arms.push(arm); const a = new T.Mesh(new T.CapsuleGeometry(1.6, 13, 4, 12), this.cuff); a.position.set(s * 2.4, -4.2, 8.2); a.rotation.set(1.1, s * 0.12, s * -0.2, 'YXZ'); arm.add(a); const b = new T.Mesh(new T.CylinderGeometry(1.85, 1.7, 1.6, 12), this.skin); b.position.set(s * 0.8, -1.4, 2.9); b.rotation.set(1.1, s * 0.12, s * -0.2, 'YXZ'); arm.add(b); if (s < 0) { a.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), DOWN); b.quaternion.copy(a.quaternion); } rig.add(g); hands.push(g);
    };
    mk(gun.hand, 1); mk(gun.off ?? [-9, -7, 3], -1); return { gun, rig, hands, arms };
  }
  /** Starts the free hand's motion for something that was just used. */
  act(id: ActId) { this.acting = id; this.actT = 0; }
  /** The referee refused it: the hand goes straight back. */
  refuse() { if (this.actT < 0.35) this.acting = null; }
  /** Touching down at this speed pushes the weapon down a little. */
  land(v: number) { this.vd += Math.min(34, v * 0.07); }
  get ready() { return !!this.gun; }
  handWorld(cam: T.Camera, o: T.Vector3) { return this.hands[1].getWorldPosition(o).applyMatrix4(cam.matrixWorld); }
  fire(quiet = false) {
    if (!this.id) return; const k = KICK[this.id]; this.vz += k[0] * 26; this.vr += k[1] * 26; this.kt += (Math.random() - 0.5) * k[2] * 2; this.shotAt = 0;
    if (this.id === 'blade') { this.slash = 0; this.slashDir *= -1; return; } this.spinV = 14; if (quiet) return; this.flash.visible = true; this.ft = 0.04; (this.flash.material as T.SpriteMaterial).rotation = Math.random() * 6; this.flash.scale.setScalar({ revolver: 10, shotgun: 12, longrifle: 11, carbine: 7, smg: 6 }[this.id as string] ?? 5); this.light.intensity = 900;
  }
  look(dx: number, dy: number) { this.sx = clamp(this.sx + dx * 9, -1.6, 1.6); this.sy = clamp(this.sy + dy * 9, -1.4, 1.4); }
  muzzleWorld(cam: T.Camera, o: T.Vector3) { if (!this.gun) return o.setFromMatrixPosition(cam.matrixWorld); this.gun.muzzle.getWorldPosition(o); o.x *= 1; o.applyMatrix4(cam.matrixWorld); return o; }
  update(dt: number, s: { weapon: WeaponId; fit: Fit; aim: number; speed: number; ground: boolean; sprint: boolean; draw: number; reload: number; duck: number; slide: boolean; armed: boolean; side: number; hold?: ActId | null;
    low?: number; vault?: boolean; drift?: number }, aspect: number) {
    if (s.weapon !== this.id || s.fit.join() !== this.fit) {
      const swap = this.rig && s.draw > 0 && s.weapon !== this.id ? this.rig : null; if (this.old) this.old.visible = false; this.set(s.weapon, s.fit); this.drawFor = Math.max(s.draw, 0.01);
      this.old = swap; if (swap) { swap.visible = true; swap.userData.y = swap.position.y; swap.userData.x = swap.rotation.x; this.oldT = 0; this.oldFor = Math.min(0.11, s.draw * 0.35); } else this.oldFor = 0;
    }
    // A swap lowers the old weapon in the first part of the draw time, then raises the new one in the rest of it
    if (this.old) { this.oldT += dt; const k = Math.min(1, this.oldT / this.oldFor); this.old.position.y = this.old.userData.y - k * k * 9; this.old.rotation.x = this.old.userData.x - k * k * 0.8; if (k >= 1 || s.draw <= 0) { this.old.visible = false; this.old = null; } }
    this.rig.visible = !this.old;
    this.time += dt; this.shotAt += dt; const g = this.gun, w = fitted(s.weapon, s.fit), p = g.parts; this.cam.aspect = aspect; this.cam.updateProjectionMatrix();
    if ((this.ft -= dt) <= 0) { this.flash.visible = false; this.light.intensity = 0; }
    // Kick springs
    for (let i = 0; i < 2; i++) { const h = dt / 2; this.vz += (-this.kz * 320 - this.vz * 26) * h; this.kz += this.vz * h; this.vr += (-this.kr * 260 - this.vr * 22) * h; this.kr += this.vr * h; } this.kt *= Math.exp(-dt * 12);
    for (let i = 0; i < 2; i++) { const h = dt / 2; this.vd += (-this.dive * 210 - this.vd * 20) * h; this.dive += this.vd * h; }
    // Heavier guns trail further behind the view and take longer to catch up
    const heavy = clamp((1 - w.speed) / 0.18, 0, 1), catchUp = Math.exp(-dt * (10 - 3.5 * heavy)); this.sx *= catchUp; this.sy *= catchUp; this.drift += ((s.drift ?? 0) - this.drift) * Math.min(1, dt * (9 - 3 * heavy)); this.climb += ((s.vault ? 1 : 0) - this.climb) * Math.min(1, dt * 18);
    this.bob += dt * s.speed * 0.036; const b = s.ground && !s.slide ? Math.min(1, s.speed / 250) : 0; this.air += ((s.ground ? 0 : 1) - this.air) * Math.min(1, dt * 9);
    const spr = (this.spr = s.low !== undefined ? ease(s.low) : this.spr + ((s.sprint && s.speed > 200 ? 1 : 0) - this.spr) * Math.min(1, dt * 11)), // with a sprint delay the pose is the delay, so a level weapon always means it can fire
      stride = b * (1 + 1.3 * spr + 0.3 * heavy), sl = (this.sl += ((s.slide ? 1 : 0) - this.sl) * Math.min(1, dt * 10));
    this.actT += dt; if (this.acting && this.actT > MOTION_TIME[motionOf(this.acting)]) this.acting = null; this.free.update(dt, this.acting, this.actT, s.hold ?? null); const busy = this.free.w; this.items.show(this.free.item);
    this.brace += ((s.slide && this.shotAt > 0.35 && s.reload <= 0 ? 1 : 0) - this.brace) * Math.min(1, dt * 12);
    const dn = s.armed ? ease(s.draw / Math.max(0.01, Math.max(s.draw, this.drawFor) - this.oldFor)) : 0.85, narrow = clamp(aspect / 1.6, 0.6, 1);
    let x = g.pose[0] * narrow + Math.cos(this.bob) * 0.32 * stride - this.sx * (0.5 + 0.25 * heavy) - this.drift * 0.45, y = g.pose[1] - Math.abs(Math.sin(this.bob)) * 0.34 * stride + this.sy * 0.45 + Math.sin(this.time * 1.6) * 0.05 - this.air * 0.5, z = g.pose[2] + this.kz * 0.55;
    let rx = this.kr + this.sy * 0.045 - dn * 0.9 + this.air * 0.05, ry = 0.035 - this.sx * 0.05 + spr * 0.6, rz = this.kt - this.sx * 0.06 - sl * 0.35 - this.drift * 0.05 + spr * (0.22 + Math.cos(this.bob) * 0.05); y -= dn * 7 + spr * 1.7 + this.dive + this.climb * 2.5; rx -= spr * 0.2 + this.dive * 0.03 + this.climb * 0.25;
    { const g2 = busy * Math.min(1, this.shotAt / 0.3); x += g2 * 0.5; y -= g2 * 0.7; rz -= g2 * 0.1; if (this.acting === 'dash') { z += g2 * 1.8; rz -= g2 * 0.2; } } // one hand carries the weapon for a moment, unless it is firing
    // Reload routines, t runs 0 to 1
    const t = s.reload > 0 ? 1 - s.reload / w.reload : -1, off = this.hands[1]; let ox = 0, oy = 0, oz = 0;
    if (p.mag) p.mag.position.set(0, 0, 0); if (p.cylinder) p.cylinder.rotation.z = 0;
    if (t >= 0) {
      const lift = span(t, 0, 0.16) - span(t, 0.84, 1);
      if (s.weapon === 'revolver') { const open = span(t, 0.05, 0.17) - span(t, 0.8, 0.88), dump = span(t, 0.17, 0.28) - span(t, 0.4, 0.52); rx += dump * 0.95 - lift * 0.05; rz += lift * 0.35 - open * 0.15; y += dump * 1.6 + lift; x -= lift * 1.6; p.cylinder.rotation.z = open * 1.5; oy = -span(t, 0.38, 0.5) * 7 + span(t, 0.52, 0.68) * 8.4 - span(t, 0.86, 1) * 1.4; ox = -open * 1.6; oz = -2 * open; if (t > 0.82) this.spinV = Math.max(this.spinV, 26); }
      else if (s.weapon === 'longrifle') { p.bolt.rotation.z = 1; p.bolt.position.z = 3; rz += 0.3; rx += 0.1; y += 0.5; const c = Math.sin(t * Math.PI); ox = 0.4; oy = 1.8 + c * 1.6 - t * 0.6; oz = 7 + c; }
      else if (s.weapon === 'shotgun') { rz += 0.5; rx += 0.14; y += 0.6; x -= 1; const c = Math.sin(t * Math.PI); oy = -3 - c * 1.6 + t * 2.4; oz = 6 - c * 2; }
      else if (s.weapon === 'ricochet') { const open = span(t, 0.04, 0.2) - span(t, 0.8, 0.9), load = span(t, 0.42, 0.62), dip = span(t, 0.2, 0.36) - span(t, 0.62, 0.78); p.barrel.rotation.x = -open * 0.5; p.lever.rotation.y = open * 0.5; p.round.visible = t > 0.3 && t < 0.82; p.round.position.set(-(1 - load) * 1.5, (1 - load) * 2.6 - dip * 0.2, (1 - load) * 3); rx += lift * 0.3; rz += lift * 0.3; x -= lift * 1.2; y += lift * 0.6; ox = -dip * 0.8; oy = dip * (1.6 + (1 - load) * 2) - span(t, 0.2, 0.3) * (1 - span(t, 0.3, 0.42)) * 6; oz = dip * 7; }
      else { const m = span(t, 0.12, 0.3) - span(t, 0.5, 0.66); if (p.mag) p.mag.position.set(-m * 0.8, -m * 9, m * 1.5); rx += lift * 0.3; rz += lift * (0.32 - 0.2 * span(t, 0.66, 0.72)); x -= lift * 1.1; y += lift * 0.9; const smg = s.weapon === 'smg', rack = smg ? span(t, 0.02, 0.1) - span(t, 0.8, 0.84) : span(t, 0.74, 0.8) - span(t, 0.84, 0.9), grab = smg ? span(t, 0, 0.04) - span(t, 0.1, 0.14) + span(t, 0.7, 0.79) - span(t, 0.86, 0.96) : rack; if (p.slide) p.slide.position.z = rack * 1.8; if (p.bolt) p.bolt.position.z = rack * 2.2; oy = -m * 8 + grab * 2.6; ox = smg ? -grab * 0.8 : 0; oz = grab * (g.off ? { smg: -2, carbine: 3.4 - g.off[2] }[s.weapon as string] ?? 0.4 - g.off[2] : 0) + (g.off ? (g.hand[2] - g.off[2]) * 0.45 * m : 0); }
    } else {
      const c = this.shotAt; if (p.slide) p.slide.position.z = 1.8 * Math.max(0, 1 - Math.abs(c - 0.02) / 0.045); if (p.bolt && s.weapon !== 'longrifle') p.bolt.position.z = 0; if (p.port && !p.pump) p.port.position.z = 1.6 * Math.max(0, 1 - c / 0.05);
      if (p.barrel) { p.barrel.rotation.x = 0; p.lever.rotation.y = 0; p.round.visible = false; }
      // The pump and the bolt always finish before the next shot can be fired
      if (p.pump) { const q = c * Math.max(1, 0.62 / w.interval), k = span(q, 0.28, 0.4) - span(q, 0.46, 0.6); p.pump.position.z = k * 3.4; p.port.position.z = k * 2.4; oz = k * 4; rx += k * 0.08; rz += k * 0.1; }
      if (s.weapon === 'longrifle') { const q = c * Math.max(1, 1 / w.interval), u = span(q, 0.4, 0.5) - span(q, 0.86, 0.96), k = span(q, 0.5, 0.62) - span(q, 0.72, 0.86); p.bolt.rotation.z = u * 1; p.bolt.position.z = k * 3; rz += u * 0.16; rx += u * 0.07; this.hands[0].position.set(g.hand[0] + u * 1.4, g.hand[1] + u * 2.6, g.hand[2] + k * 3 - u); }
      if (p.hammer) p.hammer.rotation.x = c < 0.05 ? -0.1 : 0.75 * span(c, 0.22, 0.34);
    }
    if (p.spin) { this.spinV *= Math.exp(-dt * 9); p.spin.rotation.z += this.spinV * dt; }
    if (g.off) off.position.set(g.off[0] + ox, g.off[1] + oy, g.off[2] + oz);
    if (s.weapon === 'blade') { this.slash = Math.min(1, this.slash + dt / 0.3); const k = Math.sin(this.slash * Math.PI), d = this.slashDir; ry += k * 1.2 * d; rz += k * 0.9 * d; x -= k * 6 * (d > 0 ? 1 : 0.4); z -= k * 6; y += k * 2.2; rx += 0.5 - k * 0.7; }
    // Aiming brings the fitted sight onto the center line. The kick stays, but small, so the sight never hides the target
    if (s.aim > 0 && g.aim) { const k = ease(s.aim), m = (a: number, b: number) => a + (b - a) * k; x = m(x, -g.aim[0]); y = m(y, -g.aim[1]); z = m(z, -(g.eye ?? 11) - g.aim[2] + this.kz * 0.3); rx = m(rx, this.kr * 0.08); ry = m(ry, 0); rz = m(rz, 0); }
    this.rig.position.set(x * s.side, y, z); this.rig.rotation.set(rx, ry, rz);
    // The free hand leaves the weapon for its motions. They are set in front of the camera, so they look the same with every weapon
    const steady = Math.max(this.brace, this.climb) * (1 - busy), up = this.climb / Math.max(0.01, this.climb + this.brace), take = Math.max(busy, steady); off.visible = !!g.off || take > 0.02; off.quaternion.identity(); this.arms[1].quaternion.identity(); this.arms[1].position.set(0, 0, 0); if (!g.off) off.position.set(-9, -7, 3);
    if (take > 0) {
      const f = this.free.p, k = busy / (busy + steady); this.rig.updateMatrix(); this.m4.copy(this.rig.matrix).invert();
      const bx = -8 + up * 2.4, by = -4.6 + up * 0.8, bz = -11.5 - up * 3; // out for balance in a slide, down on the ledge in a climb
      this.v.set((bx + (f[0] - bx) * k) * narrow, by + (f[1] - by) * k - s.aim * 1.5, bz + (f[2] - bz) * k).applyMatrix4(this.m4); off.position.lerp(this.v, take);
      this.q.setFromEuler(this.e.set(0.3 + (f[3] - 0.3) * k, 0.2 + (f[4] - 0.2) * k, 0.9 + (f[5] - 0.9) * k)).premultiply(this.rig.quaternion.clone().invert()); off.quaternion.slerp(this.q, take);
      // The forearm always comes from below on the left, however the hand is turned, so it never swings across the view
      this.v.copy(ELBOW).applyMatrix4(this.m4).sub(off.position).normalize().applyQuaternion(this.q.copy(off.quaternion).invert()); this.arms[1].position.copy(this.v).multiplyScalar(-1.2 * take); this.arms[1].quaternion.slerp(this.q.setFromUnitVectors(DOWN, this.v), take);
    }
  }
}
