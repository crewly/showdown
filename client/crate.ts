// The stage behind the collection screen: a gun on a turntable, and the crate you shoot open.
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { wrap } from '../shared/math.ts';
import { RARITIES, RARITY, SKINS, type Pull, type SkinId } from '../shared/skins.ts';
import type { WeaponId } from '../shared/weapons.ts';
import type { Sound } from './audio.ts';
import { CRATE_SOUNDS } from './cratesounds.ts';
import { buildGun } from './models.ts';
import { applySkin, tickSkins } from './skins.ts';
import { tex } from './textures.ts';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const GLOW = RARITIES.map((r) => (r === 'legendary' ? 0xff8f14 : RARITY[r].color)); // a deeper gold, since light adds up to yellow
const DAY = new T.Color(0x24393a), NIGHT = new T.Color(0x0c1416);
const SIZE = 15, HITS = 3, RISE = 3.2; // crate edge length, shots before the one that opens it, and how high the skin floats above its name
interface Bit { o: T.Mesh; v: T.Vector3; w: T.Vector3; r: number }
interface Plank { o: T.Mesh; out: T.Vector3; loose: boolean }

function rays() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!; g.translate(256, 256);
  for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283 + Math.sin(i * 7.1) * 0.1, w = 0.035 + 0.05 * Math.abs(Math.sin(i * 3.3)), l = 170 + 80 * Math.abs(Math.sin(i * 5.7)), q = g.createRadialGradient(0, 0, 20, 0, 0, l); q.addColorStop(0, 'rgba(255,255,255,.75)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, l, a - w, a + w); g.fill(); }
  return new T.CanvasTexture(c);
}
/** Brightest in the middle, so the light inside looks hot and not flat. */
function coreTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!, q = g.createRadialGradient(64, 64, 4, 64, 64, 88); q.addColorStop(0, '#fff'); q.addColorStop(0.35, '#b9b9b9'); q.addColorStop(1, '#4a4a4a'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}
function plankTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d')!; g.fillStyle = '#d9b583'; g.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 70; i++) { const y = Math.random() * 128; g.strokeStyle = `rgba(92,54,24,${0.05 + Math.random() * 0.2})`; g.lineWidth = 0.6 + Math.random() * 1.6; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(170, y + (Math.random() - 0.5) * 16, 340, y + (Math.random() - 0.5) * 16, 512, y); g.stroke(); }
  for (const x of [22, 490]) for (const y of [34, 94]) { g.fillStyle = 'rgba(35,28,24,.85)'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.arc(x - 2, y - 2, 2, 0, 7); g.fill(); }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class Showcase {
  private r: T.WebGLRenderer; private scene = new T.Scene(); private cam = new T.PerspectiveCamera(30, 1, 1, 400); private table = new T.Group(); private gun: T.Group | null = null; private yaw = 0.5; private tilt = 0.12; private spin = 0; private dragging = false;
  private box: T.Group | null = null; private planks: Plank[] = []; private bits: Bit[] = []; private core!: T.Mesh; private coreMat!: T.MeshBasicMaterial; private lamp = new T.PointLight(0xffffff, 0, 90, 1.4); private flash = new T.PointLight(0xffd9a0, 0, 120, 1.2); private halo: T.Sprite; private burst: T.Sprite; private ring: T.Mesh; private sparks: T.Points; private sv: Float32Array; private sl: Float32Array;
  private pull: Pull | null = null; private done: (() => void) | null = null; private state: 'idle' | 'fall' | 'ready' | 'hold' | 'out' = 'idle'; private t = 0; private hits = 0; private level = 0; private shake = 0; private fallV = 0; private holdLen = 0; private glow = 0; private shown = 0; private grow = 1; private raf = 0; private last = 0; private shift = 0; private plankTex = plankTexture(); private coreTex = coreTexture(); private dark = 0; private floorMat!: T.MeshStandardMaterial; private owned: { dispose(): void }[] = [];
  onHits: (left: number) => void = () => {};
  /** weapon: the gun used to shoot the crate, for its sound. */
  constructor(private canvas: HTMLCanvasElement, private snd: Sound, public weapon: WeaponId) {
    const r = (this.r = new T.WebGLRenderer({ canvas, antialias: true })), S = this.scene; r.toneMapping = T.ACESFilmicToneMapping; r.shadowMap.enabled = true;
    const p = new T.PMREMGenerator(r), room = new RoomEnvironment(), env = p.fromScene(room, 0.04); p.dispose(); S.environment = env.texture; S.environmentIntensity = 0.6; this.owned.push(env, this.plankTex, this.coreTex);
    S.background = DAY.clone(); S.fog = new T.Fog(0x24393a, 70, 150);
    const sun = new T.DirectionalLight(0xfff0d8, 2.5); sun.position.set(-14, 30, 22); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); const c = sun.shadow.camera; c.left = c.bottom = -26; c.right = c.top = 26; c.far = 90; sun.shadow.bias = -0.002; sun.shadow.normalBias = 0.05; S.add(sun, this.lamp, this.flash, this.table);
    const floor = new T.Mesh(new T.CircleGeometry(150, 48), new T.MeshStandardMaterial({ color: 0x3f5f5e, roughness: 0.9, map: tex('concrete') })); const fm = (this.floorMat = floor.material as T.MeshStandardMaterial); fm.map = fm.map!.clone(); fm.map.repeat.set(9, 9); floor.rotation.x = -Math.PI / 2; floor.position.y = -8; floor.receiveShadow = true; fm.depthWrite = false; floor.renderOrder = -1; /* drawn first, so the glow is not cut off at the ground */ S.add(floor); this.owned.push(fm, fm.map, floor.geometry);
    const rt = rays(), add = (map: T.Texture) => { const m = new T.SpriteMaterial({ map, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0, fog: false }), s = new T.Sprite(m); S.add(s); this.owned.push(m); return s; };
    this.burst = add(rt); this.halo = add(tex('puff')); this.burst.position.set(0, 0, -9); this.halo.position.set(0, 0, -7); this.owned.push(rt);
    this.ring = new T.Mesh(new T.RingGeometry(0.86, 1, 64), new T.MeshBasicMaterial({ transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide })); this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = -7.8; S.add(this.ring);
    const N = 260, g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 3).fill(-999), 3)); this.sv = new Float32Array(N * 3); this.sl = new Float32Array(N); this.sparks = new T.Points(g, new T.PointsMaterial({ size: 0.75, map: tex('puff'), transparent: true, blending: T.AdditiveBlending, depthWrite: false })); this.sparks.frustumCulled = false; S.add(this.sparks);
    canvas.addEventListener('pointerdown', (e) => { if (this.state === 'ready') { this.shoot(e); return; } if (this.state === 'idle' || this.state === 'out') { this.dragging = true; canvas.setPointerCapture(e.pointerId); } });
    canvas.addEventListener('pointermove', (e) => { if (!this.dragging) return; this.yaw += e.movementX * 0.011; this.tilt = T.MathUtils.clamp(this.tilt + e.movementY * 0.008, -0.7, 0.9); this.spin = 0; });
    for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => { this.dragging = false; });
    this.last = performance.now(); const loop = (n: number) => { this.raf = requestAnimationFrame(loop); this.frame(Math.min(0.05, (n - this.last) / 1000)); this.last = n; }; this.raf = requestAnimationFrame(loop);
  }
  /** Share of the width covered by the panel on the right, so the gun is centred in what is left. */
  set panel(v: number) { this.shift = v; }
  show(w: WeaponId, skin: SkinId | null) {
    this.clearCrate(); this.state = 'idle'; this.burst.material.opacity = this.halo.material.opacity = 0; this.mount(w, skin); this.grow = calm() ? 1 : 0.86; this.yaw = 0.42; this.tilt = 0.12;
  }
  private mount(w: WeaponId, skin: SkinId | null) {
    this.table.clear(); const g = (this.gun = buildGun(w).root); applySkin(g, skin, 'show'); g.updateMatrixWorld(true); const b = new T.Box3().setFromObject(g), s = b.getSize(new T.Vector3()), c = b.getCenter(new T.Vector3()), k = 21 / Math.max(s.z, s.y * 1.6, 13), hold = new T.Group();
    g.position.sub(c); hold.scale.setScalar(k); hold.rotation.set(0, Math.PI / 2, 0); hold.add(g); this.table.add(hold);
  }

  // ---------- the crate ----------
  /** Drops a crate and resolves once the skin is out. The result is already decided and saved. */
  play(p: Pull): Promise<void> {
    this.clearCrate(); this.table.clear(); this.pull = p; this.level = 0; this.hits = 0; this.glow = 0; this.shown = 0; this.t = 0; this.fallV = 0; this.burst.material.opacity = this.halo.material.opacity = 0;
    this.buildCrate(); this.state = 'fall'; this.box!.position.y = calm() ? 0 : 34; this.onHits(HITS + 1);
    return new Promise((ok) => { this.done = ok; });
  }
  skip() { if (this.pull && this.state !== 'idle' && this.state !== 'out') this.open(); }
  /** One shot at the crate. Without a pointer position it hits near the middle. */
  shoot(e?: { clientX: number; clientY: number }) {
    if (this.state !== 'ready' || !this.box) return;
    const at = new T.Vector3(), out = new T.Vector3(0, 0, 1), b = this.canvas.getBoundingClientRect(), q = e ? new T.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2) : new T.Vector2((Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 0.2), rc = new T.Raycaster(); rc.setFromCamera(q, this.cam);
    const hit = rc.intersectObjects(this.planks.map((p) => p.o), false)[0]; if (hit) at.copy(hit.point); else at.set(T.MathUtils.clamp(rc.ray.direction.x * 60, -6, 6), T.MathUtils.clamp(rc.ray.direction.y * 60, -6, 6), SIZE / 2);
    out.copy(this.cam.position).sub(at).normalize(); this.snd.shot(this.weapon, null); this.snd.cue(CRATE_SOUNDS.crack);
    this.flash.position.copy(at).addScaledVector(out, 5); this.flash.intensity = 1600; this.shake = calm() ? 0 : 1; this.hits++; this.splinter(at, out, 12); this.spark(at, 14, 26, 0xffd9a0); this.onHits(HITS + 1 - this.hits);
    if (this.hits > HITS) { this.startHold(); return; }
    // The nearest planks go, and the light inside can turn into a better one
    const loose = this.planks.filter((p) => !p.loose).sort((a, c) => a.o.getWorldPosition(new T.Vector3()).distanceTo(at) - c.o.getWorldPosition(new T.Vector3()).distanceTo(at)).slice(0, 2 + this.hits); for (const p of loose) this.free(p, 1);
    const best = RARITIES.indexOf(this.pull!.rarity), next = Math.min(best, this.hits - 1), up = next > this.level || this.hits === 1; this.level = next; this.glow = 0.35 + this.hits * 0.2; this.tint(); if (up) { this.snd.cue(CRATE_SOUNDS.climb(next)); this.shown = 1; }
    this.box.rotation.z += (at.x > 0 ? -1 : 1) * 0.03; this.box.rotation.x -= 0.02;
  }
  private startHold() {
    const best = RARITIES.indexOf(this.pull!.rarity); this.state = 'hold'; this.t = 0; this.holdLen = calm() ? 0.2 : [0.32, 0.4, 0.55, 0.85, 1.35][best]; this.snd.cue(CRATE_SOUNDS.hold(best, this.holdLen));
  }
  private open() {
    const p = this.pull!, best = RARITIES.indexOf(p.rarity), O = new T.Vector3(0, RISE, 0); this.level = best; this.tint(); this.state = 'out'; this.t = 0; this.grow = 0.25; this.yaw = calm() ? 0.42 : -2.6; this.tilt = 0.12; this.spin = calm() ? 0 : 9; this.snd.cue(CRATE_SOUNDS.reveal(best));
    for (const q of this.planks) if (!q.loose) this.free(q, 1.5 + best * 0.12); if (this.box) { this.box.removeFromParent(); this.box = null; }
    const col = GLOW[best]; this.spark(O, 60 + best * 50, 34 + best * 7, col); if (best > 3) this.spark(O, 60, 22, 0xffffff); this.flash.position.set(0, 3, 14); this.flash.color.setHex(col); this.flash.intensity = calm() ? 400 : 2600 + best * 900; this.shake = calm() ? 0 : 1.3 + best * 0.45;
    (this.ring.material as T.MeshBasicMaterial).color.setHex(col); (this.ring.material as T.MeshBasicMaterial).opacity = 0.9; this.ring.scale.setScalar(4); this.mount(SKINS[p.skin].weapon, p.skin); const ok = this.done; this.done = null; ok?.();
  }
  private tint() { const c = GLOW[this.level]; this.coreMat?.color.setHex(c).multiplyScalar(2.6); this.lamp.color.setHex(c); this.halo.material.color.setHex(c); this.burst.material.color.setHex(c); }
  private buildCrate() {
    const box = (this.box = new T.Group()), H = SIZE / 2, mk = (w: number, h: number, d: number, tone: number) => { const m = new T.MeshStandardMaterial({ map: this.plankTex, color: tone, roughness: 0.82 }), g = new T.BoxGeometry(w, h, d), o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = true; this.owned.push(m, g); return o; };
    const faces: [T.Vector3, T.Euler][] = [[new T.Vector3(0, 0, 1), new T.Euler()], [new T.Vector3(0, 0, -1), new T.Euler(0, Math.PI, 0)], [new T.Vector3(1, 0, 0), new T.Euler(0, Math.PI / 2, 0)], [new T.Vector3(-1, 0, 0), new T.Euler(0, -Math.PI / 2, 0)], [new T.Vector3(0, 1, 0), new T.Euler(-Math.PI / 2, 0, 0)], [new T.Vector3(0, -1, 0), new T.Euler(Math.PI / 2, 0, 0)]];
    for (const [out, rot] of faces) {
      const f = new T.Group(); f.position.copy(out).multiplyScalar(H); f.rotation.copy(rot); box.add(f); const put = (o: T.Mesh, x: number, y: number, z: number, rz = 0) => { o.position.set(x, y, z); o.rotation.z = rz; f.add(o); this.planks.push({ o, out, loose: false }); };
      for (let i = 0; i < 5; i++) { const k = 0.82 + Math.random() * 0.26; put(mk(SIZE - 1.4, SIZE / 5 - 0.42, 0.7, new T.Color(k, k * 0.97, k * 0.92).getHex()), 0, (i - 2) * (SIZE / 5) * 0.97, -0.25, (Math.random() - 0.5) * 0.012); }
      for (const s of [-1, 1]) { put(mk(SIZE + 0.5, 1.9, 0.9, 0xc98d55), 0, s * (H - 0.8), 0.35); put(mk(SIZE - 3.2, 1.9, 0.9, 0xc98d55), s * (H - 0.8), 0, 0.36, Math.PI / 2); }
      if (Math.abs(out.y) < 0.5) { const m = this.stencil(), g = new T.PlaneGeometry(6.4, 6.4), o = new T.Mesh(g, m); this.owned.push(m, g); o.position.set(0, 0, 0.18); f.add(o); this.planks.push({ o, out, loose: false }); }
    }
    this.coreMat = new T.MeshBasicMaterial({ map: this.coreTex, fog: false }); this.core = new T.Mesh(new T.BoxGeometry(SIZE - 2.4, SIZE - 2.4, SIZE - 2.4), this.coreMat); this.owned.push(this.coreMat, this.core.geometry); this.core.visible = false; box.add(this.core); box.rotation.y = 0.55; this.scene.add(box);
  }
  private stencilMat: T.MeshStandardMaterial | null = null;
  private stencil() {
    if (this.stencilMat) return this.stencilMat; const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!; g.fillStyle = '#e8503a'; g.beginPath(); g.arc(128, 128, 118, 0, 7); g.arc(128, 128, 96, 0, 7, true); g.fill(); g.fillRect(74, 66, 42, 124); g.fillRect(142, 104, 42, 86); g.clearRect(0, 124, 256, 5); g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 500; i++) { g.globalAlpha = Math.random() * 0.7; g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 7, 1 + Math.random() * 2); }
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; this.owned.push(t); return (this.stencilMat = new T.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
  }
  private free(p: Plank, power: number) {
    p.loose = true; const o = p.o, out = p.out.clone().applyEuler(this.box!.rotation); this.scene.attach(o); if (o.geometry.type === 'PlaneGeometry') { o.removeFromParent(); return; }
    const at = o.getWorldPosition(new T.Vector3()).normalize(); this.bits.push({ o, r: 0.6, v: out.multiplyScalar(17 * power).add(at.multiplyScalar(9 * power)).add(new T.Vector3((Math.random() - 0.5) * 14, 6 + Math.random() * 15 * power, (Math.random() - 0.5) * 14)), w: new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(13 * power) });
  }
  private splinter(at: T.Vector3, out: T.Vector3, n: number) {
    for (let i = 0; i < n; i++) { const g = new T.BoxGeometry(0.25 + Math.random() * 0.3, 0.2, 0.8 + Math.random() * 2.2), m = new T.MeshStandardMaterial({ color: 0xe0bb86, roughness: 0.9 }), o = new T.Mesh(g, m); this.owned.push(g, m); o.position.copy(at); o.rotation.set(Math.random() * 6, Math.random() * 6, 0); o.castShadow = true; this.scene.add(o); this.bits.push({ o, r: 0.2, v: out.clone().multiplyScalar(12 + Math.random() * 14).add(new T.Vector3((Math.random() - 0.5) * 30, Math.random() * 22, (Math.random() - 0.5) * 12)), w: new T.Vector3(Math.random() * 20 - 10, Math.random() * 20 - 10, 0) }); }
  }
  private nextSpark = 0;
  private spark(at: T.Vector3, n: number, speed: number, color: number) {
    (this.sparks.material as T.PointsMaterial).color.setHex(color); const p = this.sparks.geometry.attributes.position as T.BufferAttribute, N = this.sl.length;
    for (let i = 0; i < n; i++) { const k = this.nextSpark++ % N, a = Math.random() * 6.283, y = Math.random() * 1.7 - 0.5, h = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y))), v = speed * (0.35 + Math.random() * 0.75); p.setXYZ(k, at.x, at.y, at.z); this.sv.set([Math.cos(a) * h * v, y * v, Math.sin(a) * h * v], k * 3); this.sl[k] = 0.6 + Math.random() * 1.3; }
  }
  private clearCrate() { for (const b of this.bits) b.o.removeFromParent(); this.bits = []; for (const p of this.planks) p.o.removeFromParent(); this.planks = []; this.box?.removeFromParent(); this.box = null; this.lamp.intensity = 0; this.glow = 0; }

  // ---------- drawing ----------
  frame(dt: number) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return; const pr = Math.min(devicePixelRatio || 1, 2), sz = this.r.getSize(new T.Vector2()); if (sz.x !== w || sz.y !== h || this.r.getPixelRatio() !== pr) { this.r.setPixelRatio(pr); this.r.setSize(w, h, false); }
    this.t += dt; tickSkins(dt); const dim = this.state === 'out' || this.state === 'hold' ? 1 : this.state === 'ready' && this.hits ? 0.35 : 0; this.dark += (dim - this.dark) * Math.min(1, dt * 7); (this.scene.background as T.Color).lerpColors(DAY, NIGHT, this.dark); this.scene.fog!.color.copy(this.scene.background as T.Color); this.floorMat.color.setHex(0x3f5f5e).multiplyScalar(1 - 0.62 * this.dark); const free = w * (1 - this.shift), asp = free / h; this.cam.aspect = w / h; this.cam.fov = asp > 1.5 ? 27 : asp > 1.1 ? 33 : 42; if (this.shift) this.cam.setViewOffset(w, h, (this.shift * w) / 2, 0, w, h); else this.cam.clearViewOffset();
    this.shake *= Math.exp(-dt * 9); const k = this.shake; this.cam.position.set(Math.sin(this.t * 71) * k * 0.6, 5 + Math.sin(this.t * 83) * k * 0.5, 58 - k * 1.2); this.cam.lookAt(Math.sin(this.t * 61) * k * 0.3, 0, 0); this.cam.updateProjectionMatrix(); this.flash.intensity *= Math.exp(-dt * 13); this.shown *= Math.exp(-dt * 6);
    if (this.box) {
      const b = this.box; if (this.state === 'fall') { this.fallV -= 150 * dt; b.position.y += this.fallV * dt; if (b.position.y <= 0) { b.position.y = 0; if (Math.abs(this.fallV) > 30) { this.snd.cue(CRATE_SOUNDS.land); this.shake = calm() ? 0 : 0.8; this.fallV *= -0.16; this.dust(); } else { this.fallV = 0; this.state = 'ready'; this.t = 0; } } }
      b.rotation.x *= Math.exp(-dt * 5); b.rotation.z *= Math.exp(-dt * 5); let s = 1;
      if (this.state === 'hold') { const u = Math.min(1, this.t / this.holdLen), best = RARITIES.indexOf(this.pull!.rarity), lv = Math.min(best, Math.floor(u * (best + 1))); if (lv > this.level) { this.level = lv; this.shown = 1; this.tint(); } if (!calm()) { b.position.set(Math.sin(this.t * 90) * 0.28 * u, Math.sin(this.t * 77) * 0.2 * u, 0); s = 1 - 0.07 * u * u; } this.glow = 0.9 + u * 1.6; if (u >= 1) { this.open(); return; } }
      b.scale.setScalar(s); this.core.visible = this.glow > 0; this.lamp.position.set(0, 0, SIZE / 2 + 1.5); this.lamp.intensity = this.glow * 420 * (1 + this.shown); this.halo.material.opacity = Math.min(0.8, this.glow * 0.3 + this.shown * 0.3); this.halo.scale.setScalar(34 + this.glow * 12 + this.shown * 10);
    } else if (this.state === 'out') {
      const best = this.level, e = Math.min(1, this.t / 0.5), fade = 0.35 + 0.65 * Math.exp(-this.t * 0.9); this.lamp.position.set(0, 3, 14); this.lamp.intensity = 260 * Math.exp(-this.t * 1.6); this.burst.material.opacity = e * fade * [0.05, 0.12, 0.28, 0.5, 0.75][best]; this.burst.material.rotation = this.t * 0.09; this.burst.scale.setScalar(44 + best * 7 + e * 10); this.halo.material.opacity = fade * [0.12, 0.2, 0.3, 0.42, 0.55][best]; this.halo.scale.setScalar(46 + best * 5);
      const m = this.ring.material as T.MeshBasicMaterial; m.opacity *= Math.exp(-dt * 3.4); this.ring.scale.setScalar(this.ring.scale.x + dt * 70);
    }
    this.grow += (1 - this.grow) * Math.min(1, dt * 9); this.spin *= Math.exp(-dt * 3.1); if (!this.dragging) { this.yaw += this.spin * dt; const rest = 0.36 + Math.sin(this.t * 0.45) * 0.42; this.yaw += wrap(rest - this.yaw) * Math.min(1, dt * (this.spin > 1 ? 0 : 1.4)); this.tilt += (0.12 - this.tilt) * Math.min(1, dt * 0.7); }
    this.table.rotation.set(this.tilt, this.yaw, 0); this.table.scale.setScalar(this.grow * (this.state === 'out' ? 1.12 : 1)); const lift = this.state === 'out' ? RISE : 0; this.table.position.y = lift + (calm() ? 0 : Math.sin(this.t * 1.3) * 0.25); this.burst.position.y = this.halo.position.y = lift;
    // The wreck clears away so that nothing stands between the player and the skin
    if (this.state === 'out' && this.t > 0.55) { const k = Math.max(0, 1 - (this.t - 0.55) / 0.7); for (const b of this.bits) b.o.scale.setScalar(k); if (!k) { for (const b of this.bits) b.o.removeFromParent(); this.bits = []; } }
    for (const b of this.bits) { b.v.y -= 62 * dt; b.o.position.addScaledVector(b.v, dt); b.o.rotation.x += b.w.x * dt; b.o.rotation.y += b.w.y * dt; b.o.rotation.z += b.w.z * dt; if (b.o.position.y < -8 + b.r) { b.o.position.y = -8 + b.r; b.v.y *= -0.32; b.v.x *= 0.6; b.v.z *= 0.6; b.w.multiplyScalar(0.45); if (Math.abs(b.v.y) < 3) b.v.y = 0; } }
    const p = this.sparks.geometry.attributes.position as T.BufferAttribute, d = Math.exp(-dt * 1.7); for (let i = 0; i < this.sl.length; i++) { if (this.sl[i] <= 0) continue; this.sl[i] -= dt; if (this.sl[i] <= 0) { p.setXYZ(i, 0, -999, 0); continue; } this.sv[i * 3 + 1] -= 24 * dt; for (let j = 0; j < 3; j++) this.sv[i * 3 + j] *= d; p.setXYZ(i, p.getX(i) + this.sv[i * 3] * dt, Math.max(-7.8, p.getY(i) + this.sv[i * 3 + 1] * dt), p.getZ(i) + this.sv[i * 3 + 2] * dt); } p.needsUpdate = true;
    this.r.render(this.scene, this.cam);
  }
  private dust() { this.spark(new T.Vector3(0, -7, 0), 40, 20, 0x9a8f7d); }
  /** For automated checks: stop the clock and move it by hand. */
  freeze() { cancelAnimationFrame(this.raf); }
  dispose() { cancelAnimationFrame(this.raf); this.clearCrate(); this.scene.traverse((o) => { const m = o as T.Mesh; if (m.isMesh) m.geometry.dispose(); }); for (const o of this.owned) o.dispose(); this.r.dispose(); this.r.forceContextLoss(); }
}
