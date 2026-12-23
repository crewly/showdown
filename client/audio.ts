// Gunshots and most rewards are files made by tools/sounds. Everything else is synthesised as it plays.
import type { WeaponId } from '../shared/weapons.ts';
import { REWARDS, type Reward, type Synth } from './rewards.ts';
import { Guns, type GunId } from './gun-player.ts';
import { AFTER_SHOT, GAME_GAIN, Rewards, type RewardEvent } from './reward-player.ts';
import { sample } from './samples.ts';

const GUN_IDS: GunId[] = ['carbine', 'pistol', 'revolver', 'smg', 'shotgun', 'longrifle', 'autopistol', 'ricochet'];
/** Rewards that have a chosen sound, and how long they wait. A win waits for the kill that earned it to be heard. */
const CHOSEN: Partial<Record<Reward, [RewardEvent, number]>> = { body: ['hit', 0], head: ['head', 0], kill: ['kill', 0], headKill: ['headkill', 0], roundWin: ['round', 0.6], matchWin: ['match', 0.6] };

type At = { x: number; y: number; z: number } | null;
export class Sound {
  ctx: AudioContext | null = null; private out!: GainNode; private direct!: GainNode; private noise!: AudioBuffer; volume = 0.7; private master!: GainNode; private shots!: GainNode; private guns!: Guns; private rewards!: Rewards; private shotAt = -9; private wind: GainNode | null = null; occluded: (p: { x: number; y: number; z: number }) => boolean = () => false;
  /** Browsers only allow audio after a click or tap. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const A = window.AudioContext ?? (window as any).webkitAudioContext; if (!A) return;
    const c = (this.ctx = new A({ latencyHint: 'interactive' })), k = c.createDynamicsCompressor(); k.threshold.value = -14; k.ratio.value = 5; k.attack.value = 0.002; k.release.value = 0.12;
    this.out = c.createGain(); this.out.gain.value = 0.7; this.out.connect(k);
    // Gunshots join after the compressor, which would flatten their punch. Rewards join after the dip they cause.
    const up = c.createGain(), dip = c.createGain(), limit = c.createDynamicsCompressor(); this.shots = c.createGain(); this.master = c.createGain(); up.gain.value = GAME_GAIN; this.master.gain.value = this.volume * 0.93; // headroom, the limiter can overshoot a little
    limit.threshold.value = -3; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.08;
    k.connect(up); up.connect(dip); this.shots.connect(dip); dip.connect(limit); limit.connect(this.master); this.master.connect(c.destination);
    const get = (name: string) => sample(c, name); this.guns = new Guns(c, this.shots, get); this.rewards = new Rewards(c, dip.gain, limit, get); this.rewards.emphasis = 'strong'; this.rewards.rising = true;
    // Until a sound is ready, or if it can't be decoded, the synthesised one plays.
    this.rewards.load('', ['hit', 'head', 'kill', 'headkill', 'reload', 'place', 'round', 'match']).catch((e) => console.warn(e)); for (const id of GUN_IDS) this.guns.load('', id).catch((e) => console.warn(e));
    this.direct = c.createGain(); this.direct.gain.value = 0.56; this.direct.connect(limit);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const n = c.createBufferSource(), f = c.createBiquadFilter(); n.buffer = this.noise; n.loop = true; f.type = 'lowpass'; f.frequency.value = 260; this.wind = c.createGain(); this.wind.gain.value = 0.008; n.connect(f); f.connect(this.wind); this.wind.connect(this.out); n.start();
  }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v * 0.93, this.ctx.currentTime, 0.02); }
  listener(x: number, y: number, z: number, yaw: number) {
    const l = this.ctx?.listener; if (!l) return; const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (l.positionX) { l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z; l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = fz; l.upY.value = 1; l.upZ.value = 0; l.upX.value = 0; } else { l.setPosition(x, y, z); l.setOrientation(fx, 0, fz, 0, 1, 0); }
  }
  private bus(at: At, gain: number, ref = 220, to: AudioNode = this.out): AudioNode {
    const c = this.ctx!, g = c.createGain(); g.gain.value = gain;
    if (!at) { g.connect(to); return g; }
    const p = c.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1.3; p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z;
    if (this.occluded(at)) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1100; g.connect(f); f.connect(p); g.gain.value *= 0.8; } else g.connect(p);
    p.connect(to); return g;
  }
  private hiss(o: AudioNode, t: number, type: BiquadFilterType, f0: number, f1: number, q: number, len: number, g: number, att = 0.001) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain(); s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + len);
    e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(g, t + att); e.gain.exponentialRampToValueAtTime(0.0001, t + len); s.connect(f); f.connect(e); e.connect(o); s.start(t, Math.random() * 1.5, len + 0.05);
  }
  private tone(o: AudioNode, t: number, type: OscillatorType, f0: number, f1: number, len: number, g: number, att = 0.001) {
    const c = this.ctx!, s = c.createOscillator(), e = c.createGain(); s.type = type; s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len); e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(g, t + att); e.gain.exponentialRampToValueAtTime(0.0001, t + len); s.connect(e); e.connect(o); s.start(t); s.stop(t + len + 0.02);
  }
  private click(o: AudioNode, t: number, f: number, g: number) { this.hiss(o, t, 'bandpass', f, f * 0.7, 4, 0.03, g); this.tone(o, t, 'square', f * 0.35, f * 0.2, 0.015, g * 0.2); }

  shot(w: WeaponId, at: At, quiet = false) {
    if (!this.ctx) return; const t = this.ctx.currentTime, own = !at; if (own) this.shotAt = t;
    if (quiet) { const q = this.bus(at, own ? 0.5 : 0.55, 130); this.hiss(q, t, 'lowpass', 1500, 220, 0.7, 0.11, 1); this.tone(q, t, 'sine', 150, 60, 0.07, 0.5); this.click(q, t + 0.02, 1900, 0.25); return; }
    if (w !== 'blade' && this.guns.has('', w)) { this.guns.shot('', w, 0, 0, at ? this.bus(at, 0.9, 420, this.shots) : this.shots); return; }
    const o = this.bus(at, own ? 0.75 : 1.25, 420), v = 0.94 + Math.random() * 0.12;
    switch (w) {
      case 'revolver': this.hiss(o, t, 'lowpass', 7000, 300, 0.6, 0.34, 1.2); this.tone(o, t, 'sine', 170 * v, 36, 0.3, 1.25); this.tone(o, t, 'triangle', 620, 90, 0.07, 0.6); this.hiss(o, t + 0.05, 'bandpass', 900, 240, 0.7, 0.85, 0.24); if (own) this.click(o, t + 0.24, 2600, 0.22); break;
      case 'pistol': this.hiss(o, t, 'lowpass', 6500, 900, 0.6, 0.13, 0.85); this.tone(o, t, 'sine', 240 * v, 60, 0.12, 0.75); this.hiss(o, t + 0.02, 'bandpass', 1400, 500, 0.8, 0.28, 0.13); break;
      case 'autopistol': this.hiss(o, t, 'highpass', 1800, 2600, 0.5, 0.07, 0.6); this.tone(o, t, 'square', 330 * v, 90, 0.05, 0.3); this.tone(o, t, 'sine', 210, 70, 0.07, 0.5); break;
      case 'shotgun': this.hiss(o, t, 'lowpass', 4200, 160, 0.5, 0.5, 1.5); this.tone(o, t, 'sine', 120 * v, 28, 0.4, 1.4); this.hiss(o, t + 0.06, 'bandpass', 600, 180, 0.6, 0.9, 0.28); { const k = this.bus(at, own ? 0.7 : 0.4); this.click(k, t + 0.36, 1500, 0.6); this.click(k, t + 0.52, 2000, 0.6); } break;
      case 'smg': this.hiss(o, t, 'lowpass', 4600, 1100, 0.7, 0.075, 0.7); this.hiss(o, t + 0.02, 'bandpass', 800, 380, 0.8, 0.16, 0.1); this.tone(o, t, 'sine', 190 * v, 65, 0.09, 0.7); if (own) this.click(o, t + 0.03, 3300, 0.14); break;
      case 'carbine': this.hiss(o, t, 'lowpass', 8000, 700, 0.6, 0.17, 1); this.tone(o, t, 'sine', 200 * v, 45, 0.16, 0.95); this.tone(o, t, 'sawtooth', 420, 80, 0.045, 0.35); this.hiss(o, t, 'highpass', 3500, 5000, 0.5, 0.03, 0.7); this.hiss(o, t + 0.03, 'bandpass', 1000, 300, 0.7, 0.4, 0.15); if (own) this.tone(o, t + 0.02, 'triangle', 1180, 1090, 0.07, 0.045); break; // the last part is the buffer spring
      case 'longrifle': this.hiss(o, t, 'highpass', 900, 300, 0.4, 0.26, 1.2); this.tone(o, t, 'sine', 210 * v, 26, 0.45, 1.3); this.hiss(o, t + 0.05, 'bandpass', 1300, 160, 0.6, 1.5, 0.3); if (own) { this.click(o, t + 0.5, 2200, 0.3); this.click(o, t + 0.8, 1700, 0.35); } break;
      case 'ricochet': this.tone(o, t, 'sine', 230 * v, 74, 0.16, 1.3, 0.004); this.tone(o, t, 'triangle', 340 * v, 150, 0.1, 0.4); this.hiss(o, t, 'lowpass', 1500, 260, 1.6, 0.16, 0.9); this.hiss(o, t + 0.05, 'bandpass', 420, 180, 1.2, 0.35, 0.2); break; // a hollow thump
      case 'blade': this.hiss(o, t, 'bandpass', 900, 3600, 1.6, 0.15, 0.5, 0.05); break;
    }
  }
  /** Small wins that sit on top of the ordinary sound of the action. */
  done(n: 'reload' | 'place') { if (this.ctx) this.rewards.play('', n); }
  reward(n: Reward) { if (!this.ctx) return; const pick = CHOSEN[n]; if (pick && this.rewards.play('', pick[0], pick[1] || Math.max(0, this.shotAt + AFTER_SHOT - this.ctx.currentTime))) return; this.cue(REWARDS[n]); }
  private tickAt = -9; private pressAt = -9;
  /** Pointing at a control: a dry fingernail on steel, 12 ms, far below everything else. on: the choice already made sounds a shade lower. */
  uiTick(on = false) {
    if (!this.ctx) return; const t = this.ctx.currentTime; if (t - this.tickAt < 0.028) return; this.tickAt = t; const o = this.direct, v = (on ? 0.82 : 1) * (0.985 + Math.random() * 0.03);
    this.hiss(o, t, 'bandpass', 5200 * v, 3600 * v, 2.2, 0.012, 0.2, 0.0004); this.tone(o, t, 'triangle', 2350 * v, 1500 * v, 0.011, 0.075, 0.0004);
  }
  /** Pressing one: a small latch going home. heavy: the main action, with the weight of a cell door behind it. */
  uiPress(heavy = false) {
    if (!this.ctx) return; const t = this.ctx.currentTime; if (t - this.pressAt < 0.09) return; this.pressAt = this.tickAt = t; const o = this.direct;
    this.hiss(o, t, 'bandpass', 2600, 1500, 1.6, 0.022, 0.42, 0.0005); this.tone(o, t, 'sine', heavy ? 190 : 260, heavy ? 58 : 120, heavy ? 0.13 : 0.05, heavy ? 0.6 : 0.34, 0.001);
    this.hiss(o, t + 0.028, 'bandpass', heavy ? 1500 : 3400, heavy ? 800 : 2600, 2.4, heavy ? 0.05 : 0.016, heavy ? 0.4 : 0.2, 0.0005);
    if (heavy) { this.tone(o, t + 0.028, 'triangle', 587, 575, 0.16, 0.09); this.hiss(o, t, 'lowpass', 1200, 200, 0.7, 0.09, 0.4); }
  }
  /** Plays any sound written like the ones in rewards.ts. */
  cue(f: (s: Synth, t: number) => void) { if (!this.ctx) return; f({ tone: (t, ty, a, b, l, g, k) => this.tone(this.direct, t, ty, a, b, l, g, k), noise: (t, f, a, b, q, l, g, k) => this.hiss(this.direct, t, f, a, b, q, l, g, k) }, this.ctx.currentTime); }
  step(at: At, vol: number, metal = false) { if (!this.ctx) return; const t = this.ctx.currentTime, o = this.bus(at, (at ? 1.5 : 0.22) * vol, 190), v = 0.85 + Math.random() * 0.3; this.hiss(o, t, 'lowpass', 1500 * v, 300, 0.8, 0.075, 0.55); this.tone(o, t, 'sine', 105 * v, 48, 0.06, 0.6); if (metal) this.tone(o, t, 'triangle', 420 * v, 380, 0.09, 0.1); this.hiss(o, t + 0.045, 'highpass', 3200, 4200, 0.6, 0.035, 0.1); }
  play(n: string, at: At = null, vol = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime, o = this.bus(at, vol * (at ? 1.2 : 0.7), 260);
    switch (n) {
      case 'hurt': this.tone(o, t, 'sine', 160, 60, 0.13, 0.9); this.hiss(o, t, 'lowpass', 900, 200, 1, 0.12, 0.7); break;
      case 'land': this.hiss(o, t, 'lowpass', 800, 160, 0.8, 0.14, 0.8); this.tone(o, t, 'sine', 90, 38, 0.12, 0.9); break;
      case 'jump': this.hiss(o, t, 'bandpass', 700, 1300, 1, 0.09, 0.25); break;
      case 'slide': this.hiss(o, t, 'bandpass', 1300, 480, 0.7, 0.55, 0.5, 0.04); break;
      case 'dash': this.hiss(o, t, 'bandpass', 500, 3000, 1, 0.24, 0.8, 0.03); this.tone(o, t, 'sine', 220, 70, 0.22, 0.4); break;
      case 'dry': this.click(o, t, 2800, 0.5); break;
      case 'draw': this.click(o, t, 1900, 0.3); this.hiss(o, t, 'bandpass', 2200, 1400, 1.5, 0.09, 0.16); break;
      case 'out': this.click(o, t, 1500, 0.5); this.hiss(o, t + 0.02, 'bandpass', 1800, 900, 2, 0.08, 0.22); break;
      case 'in': this.click(o, t, 1100, 0.7); this.tone(o, t, 'sine', 180, 90, 0.05, 0.5); break;
      case 'rack': this.click(o, t, 2000, 0.6); this.click(o, t + 0.09, 1400, 0.7); break;
      case 'ult': this.tone(o, t, 'sawtooth', 90, 360, 0.75, 0.3, 0.05); this.tone(o, t, 'sine', 180, 720, 0.75, 0.35, 0.05); this.hiss(o, t, 'bandpass', 400, 3200, 1.2, 0.78, 0.5, 0.3); this.tone(o, t + 0.78, 'sine', 120, 40, 0.4, 1.1); this.hiss(o, t + 0.78, 'lowpass', 2400, 200, 0.7, 0.35, 0.8); break;
      case 'boltOpen': this.click(o, t, 2300, 0.45); this.hiss(o, t + 0.05, 'bandpass', 1700, 2600, 2.5, 0.09, 0.25); this.click(o, t + 0.14, 1500, 0.55); break;
      case 'boltShut': this.hiss(o, t, 'bandpass', 2600, 1700, 2.5, 0.08, 0.25); this.click(o, t + 0.08, 1400, 0.65); this.click(o, t + 0.17, 2100, 0.5); break;
      case 'slap': this.hiss(o, t, 'lowpass', 1600, 500, 0.8, 0.05, 0.5); this.click(o, t + 0.015, 1700, 0.9); this.tone(o, t + 0.015, 'triangle', 900, 780, 0.09, 0.14); break;
      case 'hinge': this.click(o, t, 1700, 0.5); this.click(o, t + 0.09, 800, 0.7); this.tone(o, t + 0.12, 'triangle', 1500, 1420, 0.14, 0.1); break;
      case 'round': this.hiss(o, t, 'bandpass', 900, 1500, 2, 0.09, 0.4); this.tone(o, t + 0.07, 'sine', 210, 120, 0.09, 0.6); this.click(o, t + 0.07, 950, 0.5); break;
      case 'snap': this.click(o, t, 1200, 0.9); this.tone(o, t, 'sine', 170, 80, 0.07, 0.7); this.click(o, t + 0.04, 2200, 0.35); break;
      case 'shell': this.click(o, t, 1300, 0.6); this.tone(o, t, 'triangle', 520, 380, 0.05, 0.25); break;
      case 'spin': for (let i = 0; i < 7; i++) this.click(o, t + i * 0.028 * (1 + i * 0.12), 3000 - i * 90, 0.22); break;
      case 'casings': for (let i = 0; i < 6; i++) this.tone(o, t + 0.1 + Math.random() * 0.25, 'triangle', 2600 + Math.random() * 1600, 2300, 0.07, 0.11); break;
      case 'place': this.tone(o, t, 'sine', 140, 55, 0.13, 0.9); this.hiss(o, t, 'lowpass', 1800, 300, 0.8, 0.11, 0.6); break;
      case 'deny': this.tone(o, t, 'square', 210, 200, 0.07, 0.18); this.tone(o, t + 0.09, 'square', 160, 150, 0.1, 0.18); break;
      case 'tick': this.tone(o, t, 'triangle', 880, 860, 0.05, 0.3); break;
      case 'go': this.tone(o, t, 'triangle', 660, 660, 0.1, 0.4); this.tone(o, t + 0.1, 'triangle', 990, 990, 0.3, 0.5); break;
      case 'zone': [440, 554, 659].forEach((f, i) => this.tone(o, t + i * 0.12, 'sawtooth', f, f, 0.3, 0.13)); break;
      case 'break': this.hiss(o, t, 'lowpass', 3500, 200, 0.7, 0.45, 1.1); for (let i = 0; i < 6; i++) this.hiss(o, t + Math.random() * 0.25, 'bandpass', 500 + Math.random() * 1500, 300, 3, 0.09, 0.6); break;
      case 'glass': for (let i = 0; i < 12; i++) this.tone(o, t + Math.random() * 0.22, 'triangle', 2200 + Math.random() * 4200, 2000, 0.1, 0.12); this.hiss(o, t, 'highpass', 4500, 3000, 1, 0.25, 0.6); break;
      case 'impact': this.hiss(o, t, 'bandpass', 2600, 900, 1.2, 0.05, 0.5); break;
      case 'boom': this.hiss(o, t, 'lowpass', 3000, 70, 0.5, 1.1, 1.8); this.tone(o, t, 'sine', 105, 22, 0.7, 1.7); break;
      case 'beep': this.tone(o, t, 'square', 1750, 1750, 0.06, 0.3); break;
      case 'ping': this.tone(o, t, 'sine', 1250, 1240, 0.4, 0.45); this.tone(o, t + 0.09, 'sine', 1870, 1860, 0.35, 0.25); break;
      case 'smoke': this.hiss(o, t, 'bandpass', 1500, 400, 0.6, 1.1, 0.7, 0.03); break;
      case 'gravity': this.tone(o, t, 'sine', 80, 320, 0.8, 0.6, 0.1); this.tone(o, t, 'triangle', 121, 484, 0.8, 0.2, 0.1); break;
      case 'tele': this.tone(o, t, 'sine', 1400, 180, 0.35, 0.5); this.hiss(o, t, 'bandpass', 3000, 500, 1.5, 0.35, 0.6); break;
      case 'hum': this.tone(o, t, 'sawtooth', 110, 440, 0.6, 0.25, 0.1); break;
      case 'scan': this.tone(o, t, 'sine', 700, 1900, 0.55, 0.35, 0.05); this.tone(o, t + 0.2, 'sine', 700, 1900, 0.5, 0.18, 0.05); break;
      case 'pad': this.tone(o, t, 'triangle', 180, 900, 0.22, 0.7); this.hiss(o, t, 'bandpass', 800, 2600, 1, 0.2, 0.5); break;
      case 'pop': this.hiss(o, t, 'bandpass', 1900, 700, 1, 0.14, 0.7); this.tone(o, t, 'square', 700, 120, 0.12, 0.2); break;
      case 'bounce': this.tone(o, t, 'triangle', 900 + Math.random() * 300, 600, 0.09, 0.35); break;
      case 'plant': this.click(o, t, 1000, 0.7); this.tone(o, t, 'sine', 200, 110, 0.07, 0.4); break;
      case 'throw': this.hiss(o, t, 'bandpass', 700, 1700, 1.2, 0.13, 0.4, 0.03); break;
      case 'ui': if (t - this.pressAt > 0.35) this.uiPress(); break; // a control that was clicked has already sounded
      case 'whiz': this.hiss(o, t, 'bandpass', 3800, 1100, 4, 0.12, 0.8, 0.02); break;
    }
  }
}
