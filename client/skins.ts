// Puts a skin on a gun. Shapes stay exactly as they are; only materials are replaced. Glowing parts, lenses,
// shells and fitted attachments keep their own look, so sights read the same with every skin.
import * as T from 'three';
import type { SkinId } from '../shared/skins.ts';
import { ART, COMMON, type Zone } from './skinart.ts';

/** first: in your hands. third: on a player in the arena, without glow and never very dark. show: collection and crates. */
export type SkinView = 'first' | 'third' | 'show';
const time = { value: 0 };
/** Moves the animated skins. Call once per frame with the time since the last one. */
export function tickSkins(dt: number) { time.value = (time.value + dt) % 3600; }

const ORDER: Zone[] = ['main', 'dark', 'metal', 'grip'];
function zoneOf(m: T.Material): Zone | null {
  const s = m as T.MeshStandardMaterial; if (!s.isMeshStandardMaterial || s.transparent || (s.emissiveIntensity > 0 && s.emissive.getHex() !== 0)) return null;
  return s.name === 'keep' ? null : ORDER.includes(s.name as Zone) ? (s.name as Zone) : 'main';
}
const glsl = (src: string) => src.replace(/#([0-9a-f]{6})/g, (_, h) => { const c = new T.Color(parseInt(h, 16)); return `vec3(${[c.r, c.g, c.b].map((v) => v.toFixed(4)).join(',')})`; });

const mats = new Map<string, T.MeshStandardMaterial>(), painted = new WeakSet<T.Material>();
function material(id: SkinId, zone: Zone, view: SkinView): T.MeshStandardMaterial {
  const key = `${id}|${zone}|${view}`, old = mats.get(key); if (old) return old;
  const art = ART[id], [color, rough, metal] = art.trim[zone], covered = art.cover.includes(zone);
  const m = new T.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); m.name = key;
  if (covered) {
    painted.add(m);
    const third = view === 'third';
    m.onBeforeCompile = (s) => {
      s.uniforms.uT = time; s.uniforms.uZone = { value: ORDER.indexOf(zone) };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 gunP, gunN; varying vec3 vGp, vGn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGp = gunP; vGn = gunN;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vGp, vGn; uniform float uT, uZone;\n${COMMON}\nvoid paintSkin(vec2 q, vec3 p, vec3 n, float z, float t, float nv, vec3 V, inout Surf s) {${glsl(art.code)}\n}\nSurf sk;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          { vec2 q = vec2(vGp.z, vGp.y + abs(vGp.x) * .9); px = max(length(vec2(dFdx(q.x), dFdy(q.x))), length(vec2(dFdx(q.y), dFdy(q.y)))) * .75 + 1e-5; vec3 V = normalize(vViewPosition);
          sk = Surf(diffuseColor.rgb, roughness, metalness, vec3(0), 0.); paintSkin(q, vGp, normalize(vGn), uZone, uT, clamp(dot(normalize(vNormal), V), 0., 1.), V, sk);
          diffuseColor.rgb = clamp(sk.c, 0., 1.) * mix(.66, 1., clamp(sk.m, 0., 1.))${third ? ' ; diffuseColor.rgb = max(diffuseColor.rgb, vec3(.028))' : ''}; }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(sk.r, .05, 1.);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = clamp(sk.m, 0., 1.);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec3 a = dFdx(-vViewPosition), b = dFdy(-vViewPosition), r1 = cross(b, normal), r2 = cross(normal, a); float det = dot(a, r1); vec2 dh = clamp(vec2(dFdx(sk.h), dFdy(sk.h)), -px * .8, px * .8);
          vec3 g = sign(det) * (dh.x * r1 + dh.y * r2); normal = normalize(abs(det) * normal - g); }`)
        .replace('#include <emissivemap_fragment>', third ? '' : '#include <emissivemap_fragment>\ntotalEmissiveRadiance += sk.e;');
    };
    m.customProgramCacheKey = () => `skin|${id}|${view === 'third'}`;
  }
  mats.set(key, m); return m;
}

interface Kept { mat: T.Material }
/** Stores each vertex's place on the whole gun, so patterns run across parts and stay put when a part moves. */
function anchor(o: T.Mesh, root: T.Object3D) {
  let g = o.geometry; if (g.userData.gunFor === o.uuid) return;
  if (g.userData.gunFor) { g = o.geometry = g.clone(); g.userData = {}; }
  const m = new T.Matrix4(); for (let n: T.Object3D | null = o; n && n !== root; n = n.parent) { n.updateMatrix(); m.premultiply(n.matrix); }
  const p = (g.attributes.position as T.BufferAttribute).clone().applyMatrix4(m), n = (g.attributes.normal as T.BufferAttribute).clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(m));
  g.setAttribute('gunP', p); g.setAttribute('gunN', n); g.userData.gunFor = o.uuid;
}
/** Dresses every part under root. Pass null to restore the standard look. Safe to call again after parts are added. */
export function applySkin(root: T.Object3D, skin: SkinId | null | undefined, view: SkinView) {
  const walk = (o: T.Object3D) => {
    if (o.userData.noSkin) return;
    const mesh = o as T.Mesh;
    if (mesh.isMesh && !Array.isArray(mesh.material)) {
      const kept = (mesh.userData.skinKept ??= { mat: mesh.material }) as Kept, zone = zoneOf(kept.mat);
      if (!skin || !zone) mesh.material = kept.mat; else { anchor(mesh, root); mesh.material = material(skin, zone, view); }
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
}
/** For a part that was built later with a skin's material: runs the pattern on across it. */
export function carrySkin(root: T.Object3D, part: T.Object3D) { part.traverse((o) => { const m = o as T.Mesh; if (m.isMesh && painted.has(m.material as T.Material)) anchor(m, root); }); }
/** One plain material in the skin's accent, for the trim of fitted sights and barrels. */
export function skinAccent(skin: SkinId | null | undefined): T.MeshStandardMaterial | undefined {
  if (!skin) return undefined;
  const key = `${skin}|accent`; let m = mats.get(key); if (m) return m;
  const hex = ACCENTS[skin]; m = new T.MeshStandardMaterial({ color: hex[0], roughness: 0.3, metalness: hex[1] }); mats.set(key, m); return m;
}
const ACCENTS: Record<SkinId, [number, number]> = {
  verdigris: [0xc77a4c, 1], nightcourt: [0xf0bd57, 1], kilnheart: [0xd4481a, 0.2], lobbyfloor: [0xd3a65a, 1], siteplan: [0x2c56a4, 0], herringrun: [0x8fb8c4, 0.9], papernest: [0xa58c6c, 0], dartfrog: [0xffcf1f, 0], ambercomb: [0xe08a14, 0.2], wetpaint: [0x1c8a63, 0], welcomemat: [0xb8321f, 0], chapeldoor: [0x0f4fb8, 0.1], tapedup: [0x2f78c4, 0], geartrain: [0xe6b765, 1],
  circuitgarden: [0xe08d50, 1], fieldstitch: [0xa4553a, 0], tiltyard: [0xe2b254, 1], highground: [0xc98f56, 0], thunderhead: [0x6d8fd0, 0.4], birch: [0xf0ece2, 0], mended: [0xf3bf55, 1], astronomer: [0xf5c562, 1], chalktalk: [0xffc94f, 0], breakshot: [0x14905f, 0], lastball: [0xff2e63, 0.1], hammerforged: [0x8a949b, 1], thousandfolds: [0xaeb8be, 1], tidewater: [0x3cc3bd, 0.2],
};
