// What the pieces players build look like, and their pictures for the build panel. Shapes follow the
// collision boxes in shared/objects.ts, so a shot that looks blocked is blocked.
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { OBJECTS, SLIT, STEPS, type ObjKind } from '../shared/objects.ts';
import type { Paintwork } from './hall.ts';
import { paint } from './models.ts';

type Skin = 'concrete' | 'steel' | 'dark' | 'rust' | 'wood' | 'hazard' | 'fuel' | 'team';
/** What the pieces are made of: the same worn surfaces as the arena, in bare metal so they stand apart from its painted walls. */
function skinOf(s: Skin, team: number, pw: Paintwork): T.Material {
  switch (s) {
    case 'concrete': return pw.worn('concrete', 0xf2ece0);
    case 'steel': return pw.worn('steelBare');
    case 'dark': return pw.worn('steelBare', 0x6b6b6b);
    case 'rust': return pw.worn('steelBare', 0xd09a78);
    case 'fuel': return pw.worn('steelBare', 0xff5038);
    case 'wood': return pw.worn('planks');
    case 'hazard': return paint(0xc8941c, 0.8);
    default: return paint(team, 0.6, 0, 0.25);
  }
}

/** Texture coordinates from the shape itself, so the pattern keeps its size and moves with the piece. */
function unwrap(g0: T.BufferGeometry, wood: boolean): T.BufferGeometry {
  const g = g0.index ? g0.toNonIndexed() : g0; g.computeVertexNormals(); const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2), k = wood ? 50 : 128, off = wood ? 25 : 512; // timber is drawn to fill one face of a crate
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) + off, y = p.getY(i), z = p.getZ(i) + off, a = Math.abs(n.getX(i)), b = Math.abs(n.getY(i)), c = Math.abs(n.getZ(i)); if (b > a && b > c) { uv[i * 2] = x / k; uv[i * 2 + 1] = z / k; } else if (a > c) { uv[i * 2] = z / k; uv[i * 2 + 1] = y / k; } else { uv[i * 2] = x / k; uv[i * 2 + 1] = y / k; } }
  g.setAttribute('uv', new T.BufferAttribute(uv, 2)); for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a); return g;
}

class Kit {
  private by = new Map<Skin, T.BufferGeometry[]>();
  add(s: Skin, g: T.BufferGeometry, x = 0, y = 0, z = 0) { g.translate(x, y, z); const l = this.by.get(s) ?? []; l.push(unwrap(g, s === 'wood')); this.by.set(s, l); return this; }
  /** A box from its floor-centre, with an edge that catches light. */
  box(s: Skin, w: number, h: number, d: number, x = 0, y = 0, z = 0, b = 0) {
    if (!b) return this.add(s, new T.BoxGeometry(w, h, d), x, y + h / 2, z);
    const q = new T.Shape(), a = w / 2 - b, c = h / 2 - b; q.moveTo(-a, -c - b); q.lineTo(a, -c - b); q.lineTo(a + b, -c); q.lineTo(a + b, c); q.lineTo(a, c + b); q.lineTo(-a, c + b); q.lineTo(-a - b, c); q.lineTo(-a - b, -c);
    const g = new T.ExtrudeGeometry(q, { depth: d - 2 * b, bevelEnabled: true, bevelSize: 0.01, bevelThickness: b, bevelSegments: 1 }); g.translate(0, 0, -(d - 2 * b) / 2); return this.add(s, g, x, y + h / 2, z);
  }
  rod(s: Skin, r: number, l: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'y', seg = 10, r2 = r) { const g = new T.CylinderGeometry(r2, r, l, seg); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return this.add(s, g, x, y, z); }
  /** A side outline pushed along the length of the piece. */
  run(s: Skin, pts: [number, number][], len: number, x = 0) { const q = new T.Shape(); pts.forEach(([z, y], i) => (i ? q.lineTo(z, y) : q.moveTo(z, y))); const g = new T.ExtrudeGeometry(q, { depth: len, bevelEnabled: false }); g.translate(0, 0, -len / 2); g.rotateY(Math.PI / 2); return this.add(s, g, x); }
  done(team: number, pw: Paintwork): T.Group { const g = new T.Group(); for (const [s, l] of this.by) { const m = new T.Mesh(mergeGeometries(l), skinOf(s, team, pw)); m.castShadow = m.receiveShadow = true; g.add(m); } return g; }
}

function rivets(k: Kit, xs: number[], ys: number[], z: number) { for (const x of xs) for (const y of ys) for (const s of [-1, 1]) k.rod('dark', 1.5, 1.2, x, y, z * s, 'z', 6); }
/** Diagonal warning paint on a flat face that looks along z. */
function stripes(k: Kit, x0: number, x1: number, y0: number, y1: number, z: number) { const h = y1 - y0, w = 9; for (let x = x0; x + w * 2 <= x1 + 0.1; x += w * 2) for (const s of [-1, 1]) { const q = new T.Shape(); q.moveTo(x, y0); q.lineTo(x + w, y0); q.lineTo(x + w + h * 0.6, y1); q.lineTo(x + h * 0.6, y1); const g = new T.ExtrudeGeometry(q, { depth: 0.5, bevelEnabled: false }); g.translate(0, 0, s > 0 ? z : -z - 0.5); k.add('hazard', g); } }

/** Built around the middle of the piece's footprint, standing on y = 0. */
export function buildPiece(kind: ObjKind, team: number, pw: Paintwork): T.Group {
  const o = OBJECTS[kind], k = new Kit(), w = o.w, h = o.h, d = o.d;
  switch (kind) {
    case 'barrier':
      k.run('concrete', [[-11, 0], [11, 0], [11, 7], [8.6, 17], [7.6, h - 2], [5.6, h], [-5.6, h], [-7.6, h - 2], [-8.6, 17], [-11, 7]], w);
      for (const x of [-w * 0.32, w * 0.32]) { k.box('dark', 13, 4.5, d + 0.6, x, 0); k.rod('rust', 1.1, 7, x - 4, h + 1.5, 0).rod('rust', 1.1, 7, x + 4, h + 1.5, 0).rod('rust', 1.1, 9, x, h + 4.5, 0, 'x'); }
      for (const s of [-1, 1]) k.box('dark', 1.4, h - 9, 17, s * (w / 2 - 0.2), 4); k.box('team', w - 14, 3.2, 16.4, 0, h - 11); break;
    case 'wall':
      for (const s of [-1, 1]) { k.box('dark', 9, h, d, s * (w / 2 - 4.5), 0, 0, 1); k.box('rust', w / 2 - 11, h - 20, 5.4, s * (w / 4 - 4), 10); }
      k.box('dark', w - 18, 9, d, 0, 0, 0, 1).box('dark', w - 18, 9, d, 0, h - 9, 0, 1).box('steel', 8, h - 18, 8, 0, 9); for (const y of [34, 63]) k.box('steel', w - 18, 6, 8.4, 0, y);
      const e = w / 2; rivets(k, [-e + 10, -e + 26, -e + 42, e - 42, e - 26, e - 10], [37, 66], 4.4); rivets(k, [-e + 4.5, e - 4.5], [12, 30, 49, 68, 86], d / 2); k.box('team', w - 22, 3.4, 9.2, 0, 77); break;
    case 'slit': {
      const { y0, y1, post } = SLIT, e = w / 2 - post / 2; k.box('concrete', w, y0, d, 0, 0, 0, 1.4).box('concrete', w, h - y1, d, 0, y1, 0, 1.4); for (const s of [-1, 1]) k.box('concrete', post, y1 - y0, d - 0.6, s * e, y0);
      for (const y of [y0 - 3.4, y1]) k.box('dark', w - post * 2 + 8, 3.4, d + 2, 0, y); for (const s of [-1, 1]) k.box('dark', 3, y1 - y0, d + 2, s * (w / 2 - post - 1), y0);
      stripes(k, 12 - w / 2, w / 2 - 20, 38, 46, d / 2); for (const x of [10 - w / 2, w / 2 - 10]) for (const y of [12, 88]) for (const s of [-1, 1]) k.rod('dark', 2.2, 0.8, x, y, (s * d) / 2, 'z', 8); k.box('team', w - 6, 3.2, d + 0.8, 0, h - 10); break;
    }
    case 'bars':
      for (const y of [3, h / 2 - 2, h - 8]) k.box('steel', w, 5, 5.5, 0, y); for (const s of [-1, 1]) k.box('dark', 6, h, d, s * (w / 2 - 3), 0, 0, 0.8);
      for (let i = 0, n = Math.round((w - 12) / 10.5); i <= n; i++) { const x = 6 - w / 2 + (i * (w - 12)) / n; k.rod('steel', 1.7, h - 6, x, h / 2, 0, 'y', 8); } k.box('dark', 15, 19, d, 26, 36, 0, 1).rod('hazard', 2, d + 1, 26, 47, 0, 'z', 10).box('team', w - 12, 3, 6.4, 0, h - 7); break;
    case 'steps': {
      const lw = STEPS.lowW, hw = w - lw, lx = -(w - lw) / 2, hx = lw / 2; k.box('concrete', lw, STEPS.low, d, lx, 0, 0, 1.2).box('concrete', hw, h, d, hx, 0, 0, 1.2);
      k.box('dark', 3.5, 3.5, d + 0.8, lx - lw / 2 + 1.5, STEPS.low - 3.2).box('dark', 3.5, 3.5, d + 0.8, hx - hw / 2 + 1.5, h - 3.2).box('hazard', 5, 0.7, d - 6, lx - lw / 2 + 6.5, STEPS.low - 0.2).box('hazard', 5, 0.7, d - 6, hx - hw / 2 + 6.5, h - 0.2);
      for (const s of [-1, 1]) for (const [x, y] of [[hx - hw / 2 + 9, 14], [hx + hw / 2 - 9, 14], [hx - hw / 2 + 9, 60], [hx + hw / 2 - 9, 60], [lx, 14]]) k.rod('dark', 2, 0.8, x, y, (s * d) / 2, 'z', 8); k.box('team', hw - 4, 3.2, d + 0.8, hx, h - 12); break;
    }
    case 'drum':
      k.rod('fuel', 13, h - 1, 0, h / 2, 0, 'y', 22); for (const y of [1.2, 14, 28, h - 1.2]) k.rod(y > 2 && y < h - 3 ? 'fuel' : 'dark', 14, 2.2, 0, y, 0, 'y', 22);
      k.rod('rust', 11.8, 0.8, 0, h - 0.2, 0, 'y', 20).rod('dark', 2.6, 2, 6, h + 0.5, 0, 'y', 8).rod('hazard', 13.35, 7, 0, 21, 0, 'y', 22).rod('team', 13.4, 2.6, 0, 35, 0, 'y', 22); break;
    case 'crate':
      k.box('wood', w - 3, h - 3, d - 3, 0, 1.5); for (const x of [-1, 1]) for (const z of [-1, 1]) k.box('wood', 6, h, 6, x * (w / 2 - 3), 0, z * (d / 2 - 3)); for (const y of [0, h - 6]) for (const s of [-1, 1]) k.box('wood', w - 12, 6, 4, 0, y, s * (d / 2 - 2)).box('wood', 4, 6, d - 12, s * (w / 2 - 2), y, 0); k.box('team', w + 0.4, 2.6, d + 0.4, 0, h - 11); break;
    default:
      k.box('steel', w, h, d - 3, 0, 0, 0, 1); for (const s of [-1, 1]) k.box('dark', 7, h, d, s * (w / 2 - 3.5), 0, 0, 1); for (const y of [10, h - 18]) k.box('dark', w - 14, 6, d, 0, y); stripes(k, -36, 30, h / 2 - 7, h / 2 + 7, d / 2 - 1.4); k.box('team', w - 14, 3, d + 0.4, 0, h - 7);
  }
  return k.done(team, pw);
}

/** Draws each piece once, for the build panel, with the game's own renderer because the surfaces live on its graphics context. */
export function piecePictures(r: T.WebGLRenderer, kinds: ObjKind[], team: number, pw: Paintwork, w = 288, h = 208): Map<ObjKind, string> {
  const out = new Map<ObjKind, string>(), p = new T.PMREMGenerator(r), s = new T.Scene(), sun = new T.DirectionalLight(0xffe9cc, 5), rim = new T.DirectionalLight(0x9fc4dd, 2.4), to = new T.WebGLRenderTarget(w, h, { samples: 4, colorSpace: T.SRGBColorSpace });
  s.environment = p.fromScene(new RoomEnvironment(), 0.04).texture; s.environmentIntensity = 0.9; sun.position.set(-5, 9, 7); rim.position.set(8, 3, -5); s.add(sun, rim, new T.AmbientLight(0xffffff, 0.8));
  const F = 88, c = new T.OrthographicCamera(-F, F, (F * h) / w, (-F * h) / w, 1, 900), px = new Uint8Array(w * h * 4), cv = document.createElement('canvas'), g2 = cv.getContext('2d')!, was = r.getRenderTarget(), clear = r.getClearAlpha(), sh = r.shadowMap.enabled; cv.width = w; cv.height = h; r.setClearAlpha(0); r.shadowMap.enabled = false;
  for (const k of kinds) {
    const g = buildPiece(k, team, pw), o = OBJECTS[k]; s.add(g); c.zoom = k === 'drum' ? 2 : k === 'barrier' ? 1.08 : 0.98; c.position.set(170, 190 + o.h / 2, 330); c.lookAt(0, o.h / 2, 0); c.updateProjectionMatrix();
    r.setRenderTarget(to); r.clear(); r.render(s, c); r.readRenderTargetPixels(to, 0, 0, w, h, px); const im = g2.createImageData(w, h);
    for (let y = 0; y < h; y++) im.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); g2.putImageData(im, 0, 0); out.set(k, cv.toDataURL('image/png')); s.remove(g); g.traverse((m) => (m as T.Mesh).geometry?.dispose());
  }
  r.setRenderTarget(was); r.setClearAlpha(clear); r.shadowMap.enabled = sh; to.dispose(); p.dispose(); return out;
}
