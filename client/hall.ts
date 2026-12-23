// The cell block around an arena: galleries, roof, lamps, doors, and the light that falls on the floor.
// Nothing here is solid. It all lies outside the space players can reach, or flat against a wall, so play is unaffected.
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MapDef } from '../shared/maps.ts';
import { rng } from '../shared/math.ts';
import type { ObjKind } from '../shared/objects.ts';
import { boxBrush, type Brush, type Mat } from '../shared/world.ts';
import { surface, type SurfaceId } from './surfaces.ts';
import { tex } from './textures.ts';

const ROOF = 452, DEEP = 96, SPREAD = 160; // roof height, gallery depth, how far the light map reaches past the walls
interface Theme { floor: SurfaceId; wall: SurfaceId; metal: SurfaceId; lamp: number; cold: number; wet: number; block: string }
const THEMES: Record<string, Theme> = {
  kiln: { floor: 'slab', wall: 'paintwall', metal: 'steel', lamp: 0xffe4bd, cold: 0xa9bcc4, wet: 0.5, block: 'A' },
  overpass: { floor: 'tiles', wall: 'tilewall', metal: 'steelRed', lamp: 0xe9f2d8, cold: 0x9fb6bd, wet: 0.62, block: 'C' },
};
const themeOf = (m: MapDef) => THEMES[m.id] ?? THEMES.kiln;
/** World size of one repeat of each surface. Timber is stretched to fit its box. */
const SCALE: Record<Mat, number> = { floor: 256, concrete: 128, plaster: 256, metal: 128, wood: 50, glass: 64, mesh: 14, trim: 64, clip: 64 };

/** Geometry for one brush with texture coordinates in world units. */
export function brushGeo(b: Brush, scale = SCALE[b.mat]): T.BufferGeometry {
  let g: T.BufferGeometry;
  if (b.ramp) {
    const s = new T.Shape(), alongX = b.ramp < 3, run = alongX ? b.hx * 2 : b.hz * 2, dep = alongX ? b.hz * 2 : b.hx * 2, rise = b.hy * 2;
    s.moveTo(0, 0); s.lineTo(run, 0); s.lineTo(run, rise);
    g = new T.ExtrudeGeometry(s, { depth: dep, bevelEnabled: false }); g.translate(-run / 2, -rise / 2, -dep / 2);
    g.rotateY(b.ramp === 1 ? 0 : b.ramp === 2 ? Math.PI : b.ramp === 3 ? -Math.PI / 2 : Math.PI / 2);
    if (g.index) g = g.toNonIndexed(); g.computeVertexNormals();
  } else g = new T.BoxGeometry(b.hx * 2, b.hy * 2, b.hz * 2).toNonIndexed();
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, wood = b.mat === 'wood', local = b.obj > 0 || wood;
  const ox = local ? b.hx : b.cx + 4096, oy = local ? b.hy : b.cy, oz = local ? b.hz : b.cz + 4096;
  const kx = wood ? b.hx * 2 : scale, ky = wood ? b.hy * 2 : scale, kz = wood ? b.hz * 2 : scale;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + ox, y = p.getY(i) + oy, z = p.getZ(i) + oz, nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    if (ny > nx && ny > nz) uv.setXY(i, x / kx, z / kz); else if (nx > nz) uv.setXY(i, z / kz, y / ky); else uv.setXY(i, x / kx, y / ky);
  }
  if (b.rot) g.rotateY(b.rot);
  g.translate(b.cx, b.cy, b.cz);
  g.deleteAttribute('uv1'); return g;
}

/** Lamp positions, the same for both halves of the arena. */
function lamps(m: MapDef) { const out: { x: number; z: number; k: number }[] = [{ x: 0, z: 0, k: 1.15 }]; const dx = m.hx * 0.52, dz = m.hz * 0.62; for (const [x, z, k] of [[dx, dz, 0.95], [dx, -dz, 0.95], [0, dz, 0.8], [m.hx * 0.86, 0, 0.9]]) out.push({ x, z, k }, { x: -x, z: -z, k }); return out; }

/** Light on the ground seen from above, with wet patches in alpha. Turning it by half gives the same picture, so neither side is darker. */
function lightField(m: MapDef): T.DataTexture {
  const th = themeOf(m), W = 160, H = Math.round((W * (m.hz + SPREAD)) / (m.hx + SPREAD)), d = new Uint8Array(W * H * 4), L = lamps(m), warm = new T.Color(th.lamp), cold = new T.Color(th.cold), r = rng(m.id.length * 31), N = 24, v = Array.from({ length: N * N }, r);
  const n = (x: number, z: number) => { const fx = ((x / 150) % N + N) % N, fz = ((z / 150) % N + N) % N, i = Math.floor(fx), j = Math.floor(fz), s = (t: number) => t * t * (3 - 2 * t), u = s(fx - i), w = s(fz - j), q = (a: number, b: number) => v[(b % N) * N + (a % N)]; return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - w) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * w; };
  const wet = (x: number, z: number) => n(x, z) * 0.6 + n(x * 2.3 + 700, z * 2.3) * 0.28 + n(x * 6 + 90, z * 6) * 0.12;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = ((i + 0.5) / W * 2 - 1) * (m.hx + SPREAD), z = ((j + 0.5) / H * 2 - 1) * (m.hz + SPREAD); let k = 0; for (const l of L) { const q = Math.hypot(x - l.x, z - l.z) / 230; k += l.k / (1 + q * q) ** 2; }
    const o = (j * W + i) * 4, a = 0.5, w = Math.max(wet(x, z), wet(-x, -z)), p = Math.min(1, Math.max(0, (w - th.wet - 0.06) / 0.05));
    d[o] = Math.min(255, (cold.r * a + warm.r * k) * 127); d[o + 1] = Math.min(255, (cold.g * a + warm.g * k) * 127); d[o + 2] = Math.min(255, (cold.b * a + warm.b * k) * 127); d[o + 3] = p * 255;
  }
  const t = new T.DataTexture(d, W, H); t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; return t;
}

/** Hands out the materials of one arena. */
export class Paintwork {
  field: T.DataTexture; private made = new Map<string, T.MeshStandardMaterial>(); private th: Theme;
  constructor(private map: MapDef, private relief: boolean) { this.field = lightField(map); this.th = themeOf(map); }
  /** What a brush is made of. Placed pieces pass their kind, so sandbags and window frames do not look alike. */
  of(b: Brush, kind?: ObjKind): T.MeshStandardMaterial {
    if (b.mat === 'glass') return this.keep('glass', () => new T.MeshStandardMaterial({ color: 0xa8d2d4, transparent: true, opacity: 0.2, roughness: 0.08, metalness: 0.1, depthWrite: false }));
    if (b.mat === 'mesh') return this.keep('mesh', () => new T.MeshStandardMaterial({ map: tex('mesh'), color: 0xa39a90, alphaTest: 0.4, side: T.DoubleSide, roughness: 0.55, metalness: 0.5 }));
    if (b.mat === 'floor') return this.worn(this.th.floor);
    if (b.mat === 'wood') return this.worn('planks');
    if (b.mat === 'metal') return this.worn(kind ? 'steelBare' : this.th.metal);
    if (b.mat === 'concrete') return this.worn('concrete', kind ? 0xffffff : 0xe2e0da);
    return kind === 'sandbag' ? this.worn('sandbag') : this.worn(kind ? 'paintwall' : this.th.wall);
  }
  scale(b: Brush, kind?: ObjKind) { return kind === 'sandbag' ? 56 : SCALE[b.mat]; }
  private keep(k: string, f: () => T.MeshStandardMaterial) { let m = this.made.get(k); if (!m) this.made.set(k, (m = f())); return m; }
  worn(id: SurfaceId, color = 0xffffff, glow = 0): T.MeshStandardMaterial {
    return this.keep(`${id}${color}`, () => {
      const s = surface(id, this.relief), metal = id.startsWith('steel') ? 0.25 : 0, m = new T.MeshStandardMaterial({ map: s.map, normalMap: s.normal, color, roughness: 1, metalness: metal });
      if (glow) { m.emissive.setHex(0xffffff); m.emissiveMap = s.map; m.emissiveIntensity = glow; }
      const wet = id === this.th.floor, bump = !!s.normal, field = { value: this.field }, k = { value: new T.Vector2(0.5 / (this.map.hx + SPREAD), 0.5 / (this.map.hz + SPREAD)) };
      m.onBeforeCompile = (p) => {
        p.uniforms.fieldMap = field; p.uniforms.fieldK = k;
        p.vertexShader = p.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.)).xyz; vWn = mat3(modelMatrix) * normal;');
        let f = p.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn; uniform sampler2D fieldMap; uniform vec2 fieldK;')
          .replace('#include <map_fragment>', `#include <map_fragment>\nvec4 fieldAt = texture2D(fieldMap, vWp.xz * fieldK + .5); diffuseColor.rgb *= fieldAt.rgb * 2.; if (vWn.y < .5) diffuseColor.rgb *= mix(.6, 1., smoothstep(-2., 46., vWp.y));${wet ? '\nfloat wetAt = fieldAt.a * step(.5, vWn.y); diffuseColor.rgb *= 1. - .52 * wetAt;' : ''}`)
          .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * sampledDiffuseColor.a;${wet ? ' roughnessFactor = mix(roughnessFactor, .3, wetAt);' : ''}`);
        if (wet) f = f.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColorBlended *= 1. - .5 * wetAt; material.specularF90 *= 1. - .82 * wetAt;');
        if (wet && bump) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, wetAt * .85));');
        p.fragmentShader = f;
      };
      m.customProgramCacheKey = () => `worn${wet}${bump}`; return m;
    });
  }
}

const solidAt = (m: MapDef, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => m.brushes.some((b) => b.mat !== 'clip' && b.mat !== 'floor' && Math.abs(b.cx) < m.hx && Math.abs(b.cz) < m.hz && b.maxX > x0 && b.minX < x1 && b.maxY > y0 && b.minY < y1 && b.maxZ > z0 && b.minZ < z1);

export function buildHall(m: MapDef, pw: Paintwork): { walls: T.Group; roof: T.Group } {
  const root = new T.Group(), roof = new T.Group(), th = themeOf(m), parts = new Map<T.Material, T.BufferGeometry[]>(), top = Math.max(...m.brushes.filter((b) => b.mat === 'plaster').map((b) => b.maxY));
  const add = (mat: T.Material, g: T.BufferGeometry) => { const a = parts.get(mat) ?? []; a.push(g); parts.set(mat, a); };
  const flush = (to: T.Group) => { for (const [mat, g] of parts) { const o = new T.Mesh(mergeGeometries(g), mat); o.matrixAutoUpdate = false; to.add(o); for (const q of g) q.dispose(); } parts.clear(); };
  const box = (mat: T.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, like: Mat = 'concrete') => add(mat, brushGeo(boxBrush((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, 0, like)));
  const stone = pw.worn('concrete', 0xb9b6ae), dark = pw.worn('concrete', 0x6f6e6a), wall = pw.worn(th.wall), iron = pw.worn(th.metal, 0x8d8d8d), door = pw.worn('door'), pane = pw.worn('window', 0xffffff, 0.75);
  const HX = m.hx, HZ = m.hz;
  /** A flat picture on a wall. `out` is the wall's normal: 0 +x, 1 -x, 2 +z, 3 -z. */
  const panel = (mat: T.Material, out: number, along: number, y: number, face: number, w: number, h: number, uv?: [number, number, number, number]) => { const g = new T.PlaneGeometry(w, h).toNonIndexed(); if (uv) { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, uv[0] + a.getX(i) * uv[2], uv[1] + a.getY(i) * uv[3]); } g.rotateY([Math.PI / 2, -Math.PI / 2, 0, Math.PI][out]); if (out < 2) g.translate(face, y, along); else g.translate(along, y, face); add(mat, g); };
  const signs = stencils(th.block), sign = new T.MeshStandardMaterial({ map: signs, transparent: true, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }); let count = 0;
  const plate = (out: number, along: number, y: number, face: number, big = false) => { const n = big ? 15 : count++ % 15, u = (n % 4) / 4, v = 1 - (Math.floor(n / 4) + 1) / 4; panel(sign, out, along, y, face, big ? 74 : 26, big ? 74 : 26, [u, v, 0.25, 0.25]); };

  // Four sides, each: ground-floor cell doors and barred windows, then a gallery set back behind the wall
  for (let s = 0; s < 4; s++) {
    const alongX = s >= 2, sign1 = s % 2 ? 1 : -1, half = alongX ? HX : HZ, edge = (alongX ? HZ : HX) * sign1, inn = edge - sign1 * 0.5, back = edge + sign1 * DEEP, lo = Math.min(edge, back), hi = Math.max(edge, back), ends = half + DEEP;
    const span = (mat: T.Material, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, like: Mat = 'concrete') => alongX ? box(mat, a0, a1, y0, y1, Math.min(d0, d1), Math.max(d0, d1), like) : box(mat, Math.min(d0, d1), Math.max(d0, d1), y0, y1, a0, a1, like);
    const free = (a: number, w: number, y0: number, y1: number) => { const p = 8; return alongX ? !solidAt(m, a - w / 2 - p, a + w / 2 + p, y0, y1, edge - p, edge + p) : !solidAt(m, edge - p, edge + p, y0, y1, a - w / 2 - p, a + w / 2 + p); };
    span(stone, -ends, ends, top - 1, top + 5, lo - 3, hi); span(wall, -ends, ends, top, ROOF + 20, back, back + sign1 * 10, 'plaster');
    const step = 128, n = Math.floor((half - 40) / step);
    for (let i = -n; i <= n; i++) {
      const a = i * step; if (i % 2 === 0 && free(a, 52, 0, 104)) { panel(door, s, a, 52, inn, 52, 104); plate(s, a + 40, 78, inn); }
      if (alongX && i % 2 !== 0 && free(a, 60, 140, 190)) panel(pane, s, a, 168, inn, 60, 40);
      panel(door, s, a, top + 5 + 52, back - sign1 * 0.6, 52, 104); plate(s, a + 42, top + 80, back - sign1 * 0.6); if (i < n) panel(pane, s, a + step / 2, top + 150, back - sign1 * 0.6, 44, 34);
    }
    // Railing and posts
    for (const y of [22, 40]) span(iron, -half, half, top + 5 + y, top + 8 + y, edge + sign1 * 4, edge + sign1 * 7, 'metal');
    for (let a = -half; a <= half; a += 32) span(iron, a - 1, a + 1, top + 5, top + 46, edge + sign1 * 4.5, edge + sign1 * 6.5, 'metal');
    for (let a = -half; a <= half + 1; a += half / 3) span(stone, a - 9, a + 9, top + 5, ROOF, edge + sign1 * 10, edge + sign1 * 28);
    for (const [y, r] of [[ROOF - 40, 5], [ROOF - 56, 3]]) { const g = new T.CylinderGeometry(r, r, half * 2, 8, 1, true).toNonIndexed(); if (alongX) g.rotateZ(Math.PI / 2); else g.rotateX(Math.PI / 2); g.translate(alongX ? 0 : edge + sign1 * 34, y, alongX ? edge + sign1 * 34 : 0); add(iron, g); }
    if (!alongX) plate(s, half * 0.62, 176, inn, true);
  }
  flush(root);
  // Roof: beams, dark panels and two long skylights
  box(dark, -HX - DEEP, HX + DEEP, ROOF, ROOF + 12, -HZ - DEEP, HZ + DEEP);
  const nb = Math.round(HX / 110); for (let i = -nb; i <= nb; i++) { const x = (i * HX) / nb; box(iron, x - 7, x + 7, ROOF - 24, ROOF - 18, -HZ - DEEP, HZ + DEEP, 'metal'); box(iron, x - 2, x + 2, ROOF - 20, ROOF, -HZ - DEEP, HZ + DEEP, 'metal'); }
  for (const s of [-1, 1]) for (let i = -nb; i < nb; i++) { const g = new T.PlaneGeometry(HX / nb - 22, 92).toNonIndexed(); g.rotateX(Math.PI / 2); g.translate(((i + 0.5) * HX) / nb, ROOF - 1, s * HZ * 0.31); add(pane, g); }
  // Lamps hang just above the reach of a launched player
  const shade = new T.MeshStandardMaterial({ color: 0x2f3634, roughness: 0.6, metalness: 0.3, side: T.DoubleSide }), bulb = new T.MeshBasicMaterial({ color: new T.Color(th.lamp).multiplyScalar(2.6), fog: false });
  for (const l of lamps(m)) { const c = new T.CylinderGeometry(7, 26, 13, 20, 1, true).toNonIndexed(); c.translate(l.x, 430, l.z); add(shade, c); const w = new T.CylinderGeometry(1, 1, 18, 6).toNonIndexed(); w.translate(l.x, 443, l.z); add(shade, w); const b = new T.CircleGeometry(21, 20).toNonIndexed(); b.rotateX(Math.PI / 2); b.translate(l.x, 425, l.z); add(bulb, b); }
  flush(roof); return { walls: root, roof };
}

/** Cell numbers and a large block letter, sprayed through a stencil. */
function stencils(block: string): T.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!, r = rng(block.charCodeAt(0)); g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < 16; i++) { const x = (i % 4) * 128 + 64, y = Math.floor(i / 4) * 128 + 64; g.fillStyle = 'rgba(28,30,28,.82)'; g.font = `700 ${i === 15 ? 112 : 58}px "Arial Narrow", Impact, sans-serif`; g.fillText(i === 15 ? block : String(101 + i * 3), x, y); }
  g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${0.3 + r() * 0.7})`; g.beginPath(); g.arc(r() * 512, r() * 512, 0.5 + r() * r() * 4, 0, 7); g.fill(); }
  for (let i = 0; i < 4; i++) g.fillRect(0, i * 128 + 62, 512, i === 3 ? 0 : 3);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}
