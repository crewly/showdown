// Draws the arena: map surfaces, placed objects, zone and gadgets.
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RULES } from '../shared/config.ts';
import { GRAV_H, GRAV_R, SMOKE_R } from '../shared/gadgets.ts';
import type { MapDef } from '../shared/maps.ts';
import { brushesFor, DRUM, OBJECTS, type Placed } from '../shared/objects.ts';
import type { EntNet } from '../shared/protocol.ts';
import { boxBrush } from '../shared/world.ts';
import { brushGeo, buildHall, Paintwork } from './hall.ts';
import { paint } from './models.ts';
import { buildPiece } from './pieces.ts';
import { throwMat } from './motion.ts';
import { tex } from './textures.ts';

export type Quality = 'low' | 'high';
export const TEAM = { me: 0x2aa7a0, foe: 0xff5a36 };

export class Stage {
  scene = new T.Scene(); sun: T.DirectionalLight; root = new T.Group(); private objs = new Map<number, { g: T.Group; o: Placed; drop: number }>(); private ents = new Map<number, EntView>();
  private zone!: { ring: T.Mesh; wall: T.Mesh; fill: T.Mesh }; private grid!: T.Mesh; time = 0; paint: Paintwork; private roof: T.Group; ghost: T.Group; private ghostMat: T.MeshBasicMaterial; private ghostKey = ''; private ghostLine = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }); private fill = new T.AmbientLight(0xffffff, 0);
  constructor(public map: MapDef, public quality: Quality, public side: number, env: T.Texture | null = null) {
    const L = map.look, S = this.scene; S.add(this.root); this.paint = new Paintwork(map, quality === 'high'); S.environment = env; S.environmentIntensity = 0.25;
    S.fog = new T.Fog(L.haze, 900, 4200); S.background = new T.Color(L.haze);
    S.add(new T.HemisphereLight(L.sky, L.floor, 1.25)); S.add(new T.AmbientLight(L.sun, 0.35), this.fill);
    const sun = (this.sun = new T.DirectionalLight(L.sun, 3.3)); sun.position.set(-330, 1150, 400); S.add(sun, sun.target);
    sun.castShadow = true; const q = quality === 'high' ? 3072 : 1024; sun.shadow.mapSize.set(q, q); const c = sun.shadow.camera; const r = Math.hypot(map.hx, map.hz) + 40; c.left = -r; c.right = r; c.top = r * 0.8; c.bottom = -r * 0.8; c.near = 100; c.far = 3000; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 1.6; sun.shadow.radius = 2.5;
    this.build(); const hall = buildHall(map, this.paint); this.roof = hall.roof; this.root.add(hall.walls, hall.roof); this.markers();
    this.ghostMat = new T.MeshBasicMaterial({ color: 0x36d07a, transparent: true, opacity: 0.45, depthWrite: false }); this.ghost = new T.Group(); this.ghost.visible = false; S.add(this.ghost);
  }
  private build() {
    const by = new Map<string, { m: T.Material; g: T.BufferGeometry[] }>();
    for (const b of this.map.brushes) { if (b.mat === 'clip') continue; const m = this.paint.of(b); const e = by.get(b.mat) ?? { m, g: [] }; e.g.push(brushGeo(b)); by.set(b.mat, e); }
    for (const { m, g } of by.values()) { const o = new T.Mesh(mergeGeometries(g), m); o.castShadow = o.receiveShadow = true; this.root.add(o); }
    // Caps on walls and soft contact shadows
    const caps: T.BufferGeometry[] = [], soft: T.BufferGeometry[] = [], tint = [TEAM.me, TEAM.foe];
    for (const b of this.map.brushes) {
      if (b.mat === 'clip' || b.mat === 'floor' || b.ramp) continue;
      const outer = Math.abs(b.cx) > this.map.hx || Math.abs(b.cz) > this.map.hz;
      if (!outer && b.minY < 2) soft.push(skirt(b.cx, 0.35, b.cz, b.hx, b.hz, 0));
      if (!outer && b.mat === 'plaster' && b.maxY > 60) { caps.push(brushGeo(boxBrush(b.cx, b.maxY + 1.5, b.cz, b.hx + 2.5, 2.5, b.hz + 2.5))); }
    }
    if (caps.length) { const m = new T.Mesh(mergeGeometries(caps), this.paint.worn('concrete', 0xb9b6ae)); m.castShadow = m.receiveShadow = true; this.root.add(m); }
    if (soft.length) { const m = new T.Mesh(mergeGeometries(soft), this.softMat()); m.renderOrder = 1; this.root.add(m); }
    // Colour bands tell you which half you are in
    for (const s of [0, 1]) {
      const m = new T.MeshStandardMaterial({ color: tint[s === this.side ? 0 : 1], roughness: 0.75 }), x = (s ? 1 : -1) * (this.map.hx - 0.6), g = new T.PlaneGeometry(this.map.hz * 2, 16), o = new T.Mesh(g, m); o.position.set(x, 118, 0); o.rotation.y = s ? -Math.PI / 2 : Math.PI / 2; o.receiveShadow = true; this.root.add(o);
      const pad = new T.Mesh(new T.RingGeometry(38, 44, 40), new T.MeshBasicMaterial({ color: tint[s === this.side ? 0 : 1], transparent: true, opacity: 0.75, depthWrite: false })), sp = this.map.spawns[s]; pad.rotation.x = -Math.PI / 2; pad.position.set(sp.x, 0.5, sp.z); this.root.add(pad);
    }
  }
  private sm?: T.MeshBasicMaterial; private softMat() { return (this.sm ??= new T.MeshBasicMaterial({ map: tex('soft'), color: 0x1a1008, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 })); }
  private markers() {
    const z = this.map.zone, R = RULES.zoneRadius, ring = new T.Mesh(new T.RingGeometry(R - 5, R, 72), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.set(z.x, z.y + 0.7, z.z);
    const fill = new T.Mesh(new T.CircleGeometry(R - 5, 56), new T.MeshBasicMaterial({ color: 0xffd86b, transparent: true, opacity: 0.0, depthWrite: false })); fill.rotation.x = -Math.PI / 2; fill.position.set(z.x, z.y + 0.6, z.z);
    const wall = new T.Mesh(new T.CylinderGeometry(R, R, 70, 72, 1, true), glowMat(0xffd86b, 0.5)); wall.position.set(z.x, z.y + 35, z.z); wall.visible = false; this.scene.add(ring, wall, fill); this.zone = { ring, wall, fill };
    // Buildable ground, shown while building: a light grid where pieces can go, red hatching where they never can
    const c = document.createElement('canvas'), W = 2048, k = W / (this.map.hx * 2), H = Math.round(this.map.hz * 2 * k), g = c.getContext('2d')!, x0 = this.side ? W / 2 + 24 * k : 0, w = W / 2 - 24 * k; c.width = W; c.height = H;
    g.save(); g.beginPath(); g.rect(x0, 0, w, H); g.clip(); g.fillStyle = 'rgba(70,205,195,.13)'; g.fillRect(x0, 0, w, H); g.strokeStyle = 'rgba(190,240,235,.26)'; g.lineWidth = 1.5; for (let x = (W / 2) % (64 * k); x < W; x += 64 * k) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } for (let y = (H / 2) % (64 * k); y < H; y += 64 * k) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    const zones = new Path2D(); for (const r of this.map.protect) zones.rect((r.x0 + this.map.hx) * k, (r.z0 + this.map.hz) * k, (r.x1 - r.x0) * k, (r.z1 - r.z0) * k);
    g.save(); g.clip(zones); g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(120,20,10,.22)'; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(240,84,58,.5)'; g.lineWidth = 6; for (let q = -H; q < W; q += 30) { g.beginPath(); g.moveTo(q, 0); g.lineTo(q + H, H); g.stroke(); } g.restore();
    g.strokeStyle = 'rgba(90,225,214,.9)'; g.lineWidth = 6; g.strokeRect(x0 + 3, 3, w - 6, H - 6); g.restore(); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
    this.grid = new T.Mesh(new T.PlaneGeometry(this.map.hx * 2, this.map.hz * 2), new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })); this.grid.rotation.x = -Math.PI / 2; this.grid.position.y = 0.45; this.scene.add(this.grid);
  }
  // ---------- placed objects ----------
  setObject(o: Placed) {
    this.dropObject(o.id); const d = OBJECTS[o.kind], g = buildPiece(o.kind, this.teamOf(o.owner) === this.side ? TEAM.me : TEAM.foe, this.paint), s = new T.Mesh(skirt(0, 0.4, 0, d.w / 2, d.d / 2, 0), this.softMat()); s.renderOrder = 1; g.add(s);
    g.position.set(o.x, o.y, o.z); g.rotation.y = (o.rot * Math.PI) / 12; this.scene.add(g); this.objs.set(o.id, { g, o, drop: 1 }); if (o.phase) this.phase(o.id, true);
  }
  dropObject(id: number) { const e = this.objs.get(id); if (!e) return; e.g.traverse((c) => (c as T.Mesh).geometry?.dispose()); this.scene.remove(e.g); this.objs.delete(id); }
  phase(id: number, on: boolean) { const e = this.objs.get(id); if (!e) return; if (!on) { this.setObject({ ...e.o, phase: 0 }); return; } const m = new T.MeshBasicMaterial({ color: 0xb79cff, transparent: true, opacity: 0.16, depthWrite: false }); e.g.traverse((c) => { if ((c as T.Mesh).isMesh) { (c as T.Mesh).material = m; c.castShadow = false; } }); }
  /** The see-through piece: green where it can go, red where it cannot, white over a piece that would be picked up. */
  showGhost(o: Placed | null, look: 'ok' | 'bad' | 'pick') {
    this.ghost.visible = !!o; if (!o) return;
    if (o.kind !== this.ghostKey) {
      this.ghostKey = o.kind; this.ghost.traverse((c) => (c as T.Mesh).geometry?.dispose()); this.ghost.clear(); const g = buildPiece(o.kind, 0xffffff, this.paint); g.traverse((c) => { if ((c as T.Mesh).isMesh) { (c as T.Mesh).material = this.ghostMat; c.castShadow = c.receiveShadow = false; } }); this.ghost.add(g);
      for (const b of brushesFor({ ...o, x: 0, y: 0, z: 0, rot: 0, id: 1, phase: 0 })) { const l = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(b.hx * 2, b.hy * 2, b.hz * 2)), this.ghostLine); l.position.set(b.cx, b.cy, b.cz); l.renderOrder = 7; this.ghost.add(l); }
      if (o.kind === 'drum') { const m = new T.Mesh(new T.RingGeometry(DRUM.radius - 5, DRUM.radius, 64), new T.MeshBasicMaterial({ color: 0xff7a3c, transparent: true, opacity: 0.8, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = 1.5; this.ghost.add(m); }
    }
    this.ghost.position.set(o.x, o.y + 0.3, o.z); this.ghost.rotation.y = (o.rot * Math.PI) / 12; this.ghostMat.color.setHex(look === 'ok' ? 0x2fd67c : look === 'bad' ? 0xf23c32 : 0xffffff); this.ghostMat.opacity = look === 'pick' ? 0.35 : 0.6;
  }
  /** 1: looking down on the whole arena. 0: through a player's eyes. */
  above(k: number, roofOff: boolean) { this.openRoof(roofOff); const f = this.scene.fog as T.Fog; f.near = 900 + k * 20000; f.far = 4200 + k * 40000; this.fill.intensity = k * 1.1; }
  /** Takes the roof and lamps away, for a camera that looks down from above. */
  openRoof(on: boolean) { this.roof.visible = !on; }
  // ---------- per frame ----------
  /** Where a player's throwing hand is now, so that what they throw is seen leaving it. Only the picture is moved, and only briefly. */
  handOf: (seat: number) => T.Vector3 | null = () => null;
  teamOf: (seat: number) => number = (s) => s;
  update(dt: number, build: boolean, zoneOpen: boolean, zone: [number, number], ents: EntNet[], cam: T.Camera, reveal: boolean) {
    this.time += dt; this.grid.visible = build;
    for (const e of this.objs.values()) if (e.drop > 0) { e.drop = Math.max(0, e.drop - dt * 5); e.g.position.y = e.o.y + 90 * e.drop * e.drop; }
    const z = this.zone, me = zone[this.side], foe = zone[1 - this.side], col = me > foe && me > 0 ? TEAM.me : foe > 0 ? TEAM.foe : 0xffd86b, k = Math.max(me, foe) / RULES.zoneHold;
    z.wall.visible = zoneOpen; (z.wall.material as T.ShaderMaterial).uniforms.c.value.setHex(col); (z.wall.material as T.ShaderMaterial).uniforms.o.value = 0.45 + 0.15 * Math.sin(this.time * 4); (z.ring.material as T.MeshBasicMaterial).opacity = zoneOpen ? 0.95 : 0.3; (z.ring.material as T.MeshBasicMaterial).color.setHex(zoneOpen ? col : 0xffffff); (z.fill.material as T.MeshBasicMaterial).color.setHex(col); (z.fill.material as T.MeshBasicMaterial).opacity = zoneOpen ? 0.12 + 0.4 * k : 0; z.fill.scale.setScalar(zoneOpen ? Math.max(k, 0.02) : 1);
    const seen = new Set<number>();
    for (const e of ents) { if (e[1] === 'decoy' || e[1] === 'double') continue; seen.add(e[0]); let v = this.ents.get(e[0]); if (!v) { v = makeEnt(e, this.teamOf(e[2]) === this.side); this.ents.set(e[0], v); v.root.position.set(e[3], e[4], e[5]); const from = e[1] === 'nade' ? this.handOf(e[2]) : null; if (from && from.distanceTo(v.root.position) < 90) { v.from = new T.Group(); v.from.position.copy(from).sub(v.root.position); v.from.add(v.root); } this.scene.add(v.from ?? v.root); } v.from?.position.multiplyScalar(Math.exp(-dt * 11)); v.update(e, dt, cam, reveal && e[2] !== this.side); }
    for (const [id, v] of this.ents) if (!seen.has(id)) { if (v.fade && v.fade(dt)) continue; this.scene.remove(v.from ?? v.root); this.ents.delete(id); }
  }
}
function skirt(x: number, y: number, z: number, hx: number, hz: number, rot: number) { const p = 15, g = new T.PlaneGeometry(hx * 2 + p * 2, hz * 2 + p * 2).toNonIndexed(); g.rotateX(-Math.PI / 2); g.rotateY(rot); g.translate(x, y, z); return g; }
export function glowMat(color: number, o: number) { return new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { c: { value: new T.Color(color) }, o: { value: o } }, vertexShader: 'varying float v; void main(){v=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float v; uniform vec3 c; uniform float o; void main(){gl_FragColor=vec4(c,o*pow(1.-v,1.6));\n#include <colorspace_fragment>\n}' }); }

interface EntView { root: T.Object3D; from?: T.Group; update(e: EntNet, dt: number, cam: T.Camera, reveal: boolean): void; fade?: (dt: number) => boolean }
function makeEnt(e: EntNet, ours: boolean): EntView {
  const root = new T.Group(), col = ours ? TEAM.me : TEAM.foe, glow = paint(col, 0.4, 0, 1.4), dark = paint(0x2a3135, 0.5, 0.3), m = (g: T.BufferGeometry, mt: T.Material, x = 0, y = 0, z = 0) => { const o = new T.Mesh(g, mt); o.position.set(x, y, z); o.castShadow = true; root.add(o); return o; };
  const tag = new T.Sprite(new T.SpriteMaterial({ map: tex('puff'), color: 0xff5a36, depthTest: false, transparent: true, opacity: 0.8 })); tag.scale.setScalar(26); tag.visible = false;
  let t = 0; const slide = (n: EntNet, dt: number, k = 30) => { const p = root.position, a = 1 - Math.exp(-dt * k); if (Math.hypot(n[3] - p.x, n[4] - p.y, n[5] - p.z) > 200) p.set(n[3], n[4], n[5]); else p.set(p.x + (n[3] - p.x) * a, p.y + (n[4] - p.y) * a, p.z + (n[5] - p.z) * a); };
  switch (e[1]) {
    case 'disc': { const c = m(new T.CapsuleGeometry(3, 5, 6, 14), paint(0xffb24a, 0.4, 0, 1.2)); c.rotation.z = Math.PI / 2; const h = m(new T.TorusGeometry(3.6, 0.8, 6, 20), glow); h.rotation.y = Math.PI / 2; return { root, update(n, dt) { slide(n, dt, 60); root.rotation.y += dt * 30; root.scale.setScalar(1 + n[8] * 0.12); } }; }
    case 'smoke': {
      const mat = new T.ShaderMaterial({
        transparent: true, depthWrite: false, side: T.FrontSide, uniforms: { r: { value: 1 }, t: { value: 0 }, o: { value: 1 }, c: { value: new T.Vector3() }, cam: { value: new T.Vector3() }, col: { value: new T.Color(0xdcd6cc).lerp(new T.Color(col), 0.12) } },
        vertexShader: 'varying vec3 w; void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
        fragmentShader: `varying vec3 w; uniform float r,t,o; uniform vec3 c,cam,col; float h(vec3 p){return fract(sin(dot(p,vec3(17.1,113.5,71.7)))*43758.5);} float n(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
          void main(){ vec3 d=normalize(w-cam),q=cam-c; float b=dot(q,d),g=b*b-dot(q,q)+r*r; if(g<=0.)discard; float s=sqrt(g),a=max(-b-s,0.),e=-b+s,l=max(e-a,0.)/r; float T=1.,k0=.5,hy=0.; vec3 acc=vec3(0.); float st=(e-a)/7.; for(int i=0;i<7;i++){ vec3 p=(cam+d*(a+st*(float(i)+.5))-c)/r; float R=length(p); float k=n(p*2.6+vec3(0,-t*.22,t*.08)+c*.01)*.62+n(p*6.5-t*.18)*.38; float den=smoothstep(1.,.62,R+(k-.5)*.75)*9.; float A=1.-exp(-den*st/r); vec3 sh=col*(.66+.42*k+.2*p.y); acc+=T*A*sh; T*=1.-A; } float f=1.-T; if(f<.01)discard; gl_FragColor=vec4(acc/max(f,.001),f*o);
          #include <colorspace_fragment>
          }`,
      });
      const ball = m(new T.SphereGeometry(1, 40, 28), mat); ball.castShadow = false; ball.renderOrder = 5; let size = 0.1;
      return { root, update(n, dt, cam) { t += dt; root.position.set(n[3], n[4], n[5]); size += (1 - size) * (1 - Math.exp(-dt * 7)); const R = SMOKE_R * size; ball.scale.setScalar(R); const u = mat.uniforms; u.r.value = R; u.t.value = t; u.c.value.copy(root.position); u.cam.value.setFromMatrixPosition(cam.matrixWorld); u.o.value = Math.min(1, n[7] / 0.9); const inside = u.cam.value.distanceTo(root.position) < R + 3; mat.side = inside ? T.BackSide : T.FrontSide; mat.depthTest = !inside; } };
    }
    case 'gravity': { const w = m(new T.CylinderGeometry(GRAV_R, GRAV_R, GRAV_H, 48, 1, true), glowMat(0x9a7bff, 0.5), 0, GRAV_H / 2); w.castShadow = false; const n = 60, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const r = Math.sqrt(Math.random()) * GRAV_R, q = Math.random() * 6.3; a[i * 3] = Math.cos(q) * r; a[i * 3 + 1] = Math.random() * GRAV_H; a[i * 3 + 2] = Math.sin(q) * r; } const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(a, 3)); const pts = new T.Points(g, new T.PointsMaterial({ color: 0xc9b8ff, size: 4, transparent: true, opacity: 0.8, map: tex('puff'), depthWrite: false })); root.add(pts); m(new T.CylinderGeometry(9, 12, 5, 12), paint(0x9a7bff, 0.4, 0, 1.2), 0, 2.5); return { root, update(e2, dt) { root.position.set(e2[3], e2[4], e2[5]); for (let i = 0; i < n; i++) { a[i * 3 + 1] += dt * 45; if (a[i * 3 + 1] > GRAV_H) a[i * 3 + 1] = 0; } g.attributes.position.needsUpdate = true; } }; }
    case 'pad': { m(new T.CylinderGeometry(26, 29, 4, 6), dark, 0, 2); m(new T.CylinderGeometry(20, 20, 1, 6), glow, 0, 4.6); const ar = [0, 1].map((i) => { const c = m(new T.ConeGeometry(8, 11, 3), paint(0xffffff, 0.5, 0, 0.8), 0, 6, 7 - i * 13); c.rotation.x = -Math.PI / 2; c.scale.z = 0.12; return c; }); root.rotation.y = e[6]; return { root, update(n, dt) { t += dt; root.position.set(n[3], n[4], n[5]); ar.forEach((a, i) => (a.position.y = 6 + Math.max(0, Math.sin(t * 5 - i)) * 3)); } }; }
    case 'beacon': { m(new T.CylinderGeometry(9, 11, 4, 8), dark, 0, 2); const c = m(new T.OctahedronGeometry(5), glow, 0, 13); const r = m(new T.TorusGeometry(16, 0.7, 6, 32), glow, 0, 1); r.rotation.x = Math.PI / 2; root.add(tag); tag.position.y = 13; return { root, update(n, dt, _c, rv) { t += dt; root.position.set(n[3], n[4], n[5]); c.rotation.y = t * 3; c.position.y = 13 + Math.sin(t * 3) * 2; tag.visible = rv; } }; }
    default: { // nade, breach, sensor, dart
      const k = e[1]; if (k === 'breach') { m(new T.BoxGeometry(9, 9, 9), paint(0xd9462c, 0.6)); m(new T.BoxGeometry(9.6, 2, 9.6), dark); } else if (k === 'nade') m(new T.CylinderGeometry(2.6, 2.6, 7, 10), throwMat(e[8], glow)); else m(new T.SphereGeometry(4.6, 14, 10), dark);
      const l = m(new T.SphereGeometry(2, 10, 8), glow, 0, k === 'nade' ? 4 : 5); root.add(tag);
      const ring = k === 'breach' ? m(new T.SphereGeometry(1, 24, 16), new T.MeshBasicMaterial({ color: 0xff5a36, transparent: true, opacity: 0.1, depthWrite: false })) : null; if (ring) { ring.castShadow = false; ring.scale.setScalar(125); }
      return { root, update(n, dt, _c, rv) { t += dt; slide(n, dt, 40); if (k === 'nade') root.rotation.set(t * 9, t * 5, 0); l.visible = k === 'breach' ? t % 0.22 < 0.11 : t % 1 < 0.6; tag.visible = rv; } };
    }
  }
}
