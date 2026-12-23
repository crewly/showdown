// Plays recorded-style gunshots from files, close up for the player and dulled by distance for the rival.
import type { WeaponId } from '../shared/weapons.ts';
export type GunId = Exclude<WeaponId, 'blade'>;
const TAKES = 3;
export class Guns {
  private ready = new Map<string, AudioBuffer>(); private wait = new Map<string, Promise<void>>(); private live = new Set<AudioBufferSourceNode>(); private last = 0;
  constructor(private ctx: AudioContext, private out: AudioNode, private url: (name: string) => string) {}
  async load(version: string, id: GunId) {
    await Promise.all(Array.from({ length: TAKES }, (_, i) => `${version}-${id}${i + 1}`).map((k) => {
      let p = this.wait.get(k); if (!p) { p = fetch(this.url(k)).then((r) => { if (!r.ok) throw new Error(`${k}: ${r.status}`); return r.arrayBuffer(); }).then((b) => this.ctx.decodeAudioData(b)).then((b) => { this.ready.set(k, b); }); this.wait.set(k, p); p.catch(() => this.wait.delete(k)); } return p;
    }));
  }
  /** far: 0 is your own gun, 1 is the other end of the arena. Air and walls take the crack first and leave the thump. */
  shot(version: string, id: GunId, far = 0, pan = 0) {
    const c = this.ctx; this.last = (this.last + 1 + Math.floor(Math.random() * (TAKES - 1))) % TAKES; const buf = this.ready.get(`${version}-${id}${this.last + 1}`); if (!buf) return;
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = buf; s.playbackRate.value = 0.985 + Math.random() * 0.03; g.gain.value = 1 - 0.68 * far; let n: AudioNode = s;
    if (far) { const f = c.createBiquadFilter(), p = c.createStereoPanner(); f.type = 'lowpass'; f.frequency.value = 9000 * (1 - far) ** 2 + 1100; p.pan.value = pan; n.connect(f); f.connect(p); n = p; }
    n.connect(g); g.connect(this.out); s.start(); this.live.add(s); s.onended = () => { this.live.delete(s); g.disconnect(); };
  }
  stop() { for (const s of this.live) try { s.stop(); } catch { /* already ended */ } this.live.clear(); }
}
