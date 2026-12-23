// Side views of the real weapon models, for the loadout screen.
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { WeaponId } from '../shared/weapons.ts';
import { STOCK, type Fit } from '../shared/attachments.ts';
import type { SkinId } from '../shared/skins.ts';
import { buildFitted } from './attachments.ts';

const done = new Map<string, string>(), plain = new Map<string, number>(); let r: T.WebGLRenderer | null = null, scene: T.Scene, cam: T.OrthographicCamera, timer = 0;
export function gunPicture(id: WeaponId, fit: Fit = STOCK, skin: SkinId | null = null, w = 480, h = 190): string {
  const size = `${id}|${w}`; if (!plain.has(size) && `${fit}` !== `${STOCK}`) gunPicture(id, STOCK, skin, w, h); const key = `${id}|${fit}|${w}|${skin ?? ''}`, old = done.get(key); if (old) return old;
  if (!r) { r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.toneMapping = T.ACESFilmicToneMapping; scene = new T.Scene(); const p = new T.PMREMGenerator(r); scene.environment = p.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.75; const d = new T.DirectionalLight(0xfff1dc, 2.6); d.position.set(-6, 9, 5); scene.add(d); cam = new T.OrthographicCamera(); }
  const g = buildFitted(id, fit, skin, 'show').root; g.rotation.set(0, Math.PI / 2 - 0.32, 0); g.updateMatrixWorld(true); const b = new T.Box3().setFromObject(g), c = b.getCenter(new T.Vector3()), s = b.getSize(new T.Vector3()); scene.add(g);
  // Never drawn larger than the standard gun, so a short barrel looks short
  const own = Math.max(s.x / 2, ((s.y / 2) * w) / h) * 1.06, half = Math.max(own, plain.get(size) ?? 0); if (`${fit}` === `${STOCK}`) plain.set(size, own); cam.left = -half; cam.right = half; cam.top = (half * h) / w; cam.bottom = -cam.top; cam.near = 0.1; cam.far = 200; cam.position.set(c.x, c.y + 14, c.z + 80); cam.lookAt(c); cam.updateProjectionMatrix();
  r.setSize(w, h, false); r.render(scene, cam); const url = r.domElement.toDataURL('image/png'); scene.remove(g); done.set(key, url);
  clearTimeout(timer); timer = window.setTimeout(() => { r?.dispose(); r?.forceContextLoss(); r = null; }, 3000); return url;
}
(window as any).__gun = gunPicture;
