// Another player as this page sees them: where the referee had them lately, and the figure drawn there.
import * as T from 'three';
import type { CharId } from '../shared/characters.ts';
import { DT } from '../shared/config.ts';
import { clamp, lerp, wrap } from '../shared/math.ts';
import type { Rival } from '../shared/protocol.ts';
import type { Worn } from '../shared/skins.ts';
import { buildBody, fuse, type Body } from './models.ts';
import { TEAM } from './stage.ts';
import { tex } from './textures.ts';

const SMOOTH = ['x', 'y', 'z', 'vx', 'vz', 'pitch', 'duck', 'scope', 'lean', 'sprintT', 'load', 'draw'] as const;
let arrow: T.SpriteMaterial | null = null, blob: T.MeshBasicMaterial | null = null;
/** The small mark over a teammate. It shows through walls and keeps its size on the screen. */
function mark(): T.Sprite {
  if (!arrow) { const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = c.height = 64; g.beginPath(); g.moveTo(10, 16); g.lineTo(54, 16); g.lineTo(32, 48); g.closePath(); g.lineWidth = 8; g.lineJoin = 'round'; g.strokeStyle = '#0e1213'; g.stroke(); g.fillStyle = '#3fe0d4'; g.fill(); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; arrow = new T.SpriteMaterial({ map: t, depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false, fog: false, toneMapped: false }); }
  const s = new T.Sprite(arrow); s.scale.setScalar(0.034); s.renderOrder = 9; return s;
}

export class Other {
  body: Body | null = null; now: Rival | null = null; last = 0; // now: at the moment being drawn. last: tick of the newest news
  private xray: Body | null = null; private snaps: { k: number; r: Rival }[] = []; private key = ''; private gun = ''; private dead = 0; private fall = { x: 0, z: 0 }; private tag: T.Sprite | null = null; private shade: T.Mesh | null = null; private made: T.BufferGeometry[] = []; private madeGun: T.BufferGeometry[] = [];
  /** crowd: many figures at once, so each is drawn with fewer parts. plain: and without a real shadow. */
  constructor(private crowd: boolean, private plain: boolean) {}
  get latest(): Rival | null { return this.snaps[this.snaps.length - 1]?.r ?? null; }
  get shown() { return !!this.body?.root.visible; }
  hand() { return this.shown ? this.body!.hand(new T.Vector3()) : null; }
  push(k: number, r: Rival) { const l = this.latest; if (l && Math.hypot(l.x - r.x, l.z - r.z, l.y - r.y) > 120) this.snaps = []; this.snaps.push({ k, r }); if (this.snaps.length > 40) this.snaps.shift(); this.last = k; }
  lose() { this.snaps = []; }
  up() { this.dead = 0; }
  fell(x: number, z: number) { this.dead = 0.001; this.fall = { x, z }; }

  /** Works out where they were at this tick, between two reports. */
  at(k: number) {
    const q = this.snaps; this.now = q[0]?.r ?? null;
    for (let i = q.length - 1; i > 0; i--) if (q[i - 1].k <= k) {
      const a = q[i - 1], b = q[i], f = clamp((k - a.k) / (b.k - a.k), 0, 1.5), o = { ...b.r }; for (const n of SMOOTH) o[n] = lerp(a.r[n], b.r[n], f);
      o.yaw = a.r.yaw + wrap(b.r.yaw - a.r.yaw) * f; o.act = a.r.act && [a.r.act[0], a.r.act[1] + (k - a.k) * DT]; if (b.r.load < a.r.load) o.load = b.r.load; if (b.r.draw > a.r.draw) o.draw = b.r.draw;
      this.now = o; return;
    }
  }

  private trim() { for (const g of this.madeGun) g.dispose(); this.madeGun = []; if (this.crowd) this.madeGun = fuse(this.body!.gun()); if (this.plain && this.crowd) this.body!.root.traverse((o) => { o.castShadow = false; }); }
  draw(scene: T.Scene, dt: number, char: CharId, mate: boolean, worn: Worn, tagged: boolean) {
    const r = this.now; if (!r) { for (const o of [this.body?.root, this.xray?.root, this.tag, this.shade]) if (o) o.visible = false; return; }
    const key = `${char}${mate}`, gun = r.weapon + r.fit;
    if (this.key !== key) {
      this.dispose(); this.key = key; this.gun = gun; this.body = buildBody(char, mate ? TEAM.me : TEAM.foe, r.weapon, r.fit, worn); scene.add(this.body.root);
      if (this.crowd) { const b = this.body; this.made = fuse(b.root, (o) => o === b.gun() || b.arms.includes(o)); } this.trim();
      if (mate) scene.add((this.tag = mark()));
      if (this.crowd && this.plain) { blob ??= new T.MeshBasicMaterial({ map: tex('soft'), color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }); this.shade = new T.Mesh(new T.PlaneGeometry(52, 52), blob); this.shade.rotation.x = -Math.PI / 2; this.shade.renderOrder = 1; scene.add(this.shade); }
    }
    if (this.gun !== gun) { this.gun = gun; this.body!.setGun(r.weapon, r.fit); this.trim(); if (this.xray) { this.xray.dispose(); this.xray = null; } }
    this.body!.root.visible = true; if (this.dead > 0) this.dead += dt; const st = { ...r, dead: r.alive ? 0 : Math.max(this.dead, 0.001), fallX: this.fall.x, fallZ: this.fall.z }; this.body!.update(dt, st);
    const seen = r.revealed && r.alive && !mate;
    if (seen && !this.xray) { const m = new T.MeshBasicMaterial({ color: TEAM.foe, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false }); this.xray = buildBody(char, null, r.weapon, r.fit); this.xray.root.traverse((o) => { if ((o as T.Mesh).isMesh) { (o as T.Mesh).material = m; o.castShadow = false; o.renderOrder = 8; } }); scene.add(this.xray.root); }
    if (this.xray) { this.xray.root.visible = seen; if (seen) this.xray.update(dt, st); }
    if (this.tag) { this.tag.visible = tagged && r.alive; this.tag.position.set(r.x, r.y + 88 - 18 * r.duck, r.z); }
    if (this.shade) { this.shade.visible = r.ground; this.shade.position.set(r.x, r.y + 0.8, r.z); }
  }
  dispose() { this.body?.dispose(); this.xray?.dispose(); this.tag?.removeFromParent(); this.shade?.removeFromParent(); for (const g of this.made) g.dispose(); for (const g of this.madeGun) g.dispose(); this.made = []; this.madeGun = []; this.xray = this.tag = this.shade = null; }
}
