// The menu's centrepiece: the arena dimmed, the character's name as large as the screen allows, and the fighter in front of it.
import * as T from 'three';

const FRONT = 1; // the layer that holds the fighter, so the name can stand between them and the arena
export class Podium {
  private flat = new T.Scene(); private view = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); private word: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>; private name = ''; private color = 0; private ratio = 1; private slide = 1; private body: T.Object3D | null = null;
  constructor() {
    const dim = new T.Mesh(new T.PlaneGeometry(2, 2), new T.MeshBasicMaterial({ color: 0x0e1213, transparent: true, opacity: 0.62, depthTest: false, depthWrite: false, toneMapped: false }));
    this.word = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false })); this.word.renderOrder = 1; this.flat.add(dim, this.word);
    void document.fonts?.load('900 italic 200px Strike', 'VEX').then(() => { if (this.name) this.paint(); }, () => {});
  }
  /** Lights have to shine on both layers. */
  arena(scene: T.Scene | null) { scene?.traverse((o) => { if ((o as T.Light).isLight) o.layers.enable(FRONT); }); }
  fighter(root: T.Object3D, name: string, color: number) { this.body = root; root.traverse((o) => o.layers.set(FRONT)); if (name === this.name && color === this.color) return; this.name = name; this.color = color; this.slide = 0; this.paint(); }
  private paint() {
    const c = document.createElement('canvas'), g = c.getContext('2d')!, font = '900 italic 560px Strike, Impact, sans-serif', text = this.name.toUpperCase(); g.font = font; const m = g.measureText(text), pad = 30;
    c.width = Math.ceil(m.actualBoundingBoxLeft + m.actualBoundingBoxRight) + pad * 2; c.height = Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) + pad * 2; g.font = font; g.fillStyle = `#${this.color.toString(16).padStart(6, '0')}`; g.fillText(text, pad + m.actualBoundingBoxLeft, pad + m.actualBoundingBoxAscent);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; this.word.material.map?.dispose(); this.word.material.map = t; this.word.material.needsUpdate = true; this.ratio = c.width / c.height;
  }
  render(r: T.WebGLRenderer, scene: T.Scene, cam: T.PerspectiveCamera, aspect: number, dt: number) {
    this.slide = Math.min(1, this.slide + dt / 0.28); const k = 1 - (1 - this.slide) ** 4, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Above the menu, between the logo and the abilities. Two units across and two up
    const low = innerHeight <= 480, tall = low ? 0.52 : 0.6; let w = low ? 0.92 : 1.16, hgt = (w * aspect) / this.ratio; if (hgt > tall) { w *= tall / hgt; hgt = tall; } this.word.scale.set(w, hgt, 1); this.word.position.set((calm ? 0 : (1 - k) * 0.5) + (low ? 0 : 0.02), 0.95 - tall / 2, 0); this.word.material.opacity = calm ? 1 : k;
    const bg = scene.background, auto = r.autoClear; cam.layers.set(0); r.autoClear = true; r.render(scene, cam); r.autoClear = false; r.render(this.flat, this.view); r.clearDepth(); scene.background = null; cam.layers.set(FRONT); if (this.body) r.render(scene, cam); scene.background = bg; cam.layers.set(0); r.autoClear = auto;
  }
}
