// Plays the sounds that tell a player they did well, and makes room for them: the rest of the game dips for a moment so they cut through.
export type RewardEvent = 'hit' | 'head' | 'kill' | 'headkill' | 'round' | 'match' | 'reload' | 'place' | 'ability';
/** gain: how loud rewards are. duck: what is left of the game's own sound at the deepest point of the dip. */
export const EMPHASIS = { subtle: { gain: 0.5, duck: 1 }, balanced: { gain: 0.7, duck: 0.8 }, strong: { gain: 1, duck: 0.5 } };
export type Emphasis = keyof typeof EMPHASIS;
/** The game's own sounds come out about 15 dB under these, so its bus needs this much gain for gunfire and rewards to share a mix. */
export const GAME_GAIN = 2.5;
const TAKES: Partial<Record<RewardEvent, number>> = { hit: 3, head: 3 };
/** How long the dip holds, in seconds. Small moments barely move the mix. */
const HOLD: Record<RewardEvent, number> = { hit: 0.02, head: 0.09, kill: 0.14, headkill: 0.2, round: 0.5, match: 1, reload: 0, place: 0, ability: 0 };
/** The gun's own crack lasts a few milliseconds. Starting just after it keeps the reward's attack audible and still feels instant. */
export const AFTER_SHOT = 0.018;

export class Rewards {
  emphasis: Emphasis = 'balanced'; rising = false;
  private bufs = new Map<string, Promise<AudioBuffer>>(); private ready = new Map<string, AudioBuffer>(); private live = new Set<AudioBufferSourceNode>(); private last = -1; private streak = 0; private streakAt = -9; private bus: GainNode;
  /** game is the gain node that carries every other sound. Rewards go to out directly, past the game's compressor. */
  constructor(private ctx: AudioContext, private game: AudioParam, out: AudioNode, private url: (set: string, name: string) => string) { this.bus = ctx.createGain(); this.bus.connect(out); }

  static files(ev: RewardEvent) { const n = TAKES[ev]; return n ? Array.from({ length: n }, (_, i) => `${ev}${i + 1}`) : [ev]; }
  async load(set: string, evs: RewardEvent[]) {
    await Promise.all(evs.flatMap((e) => Rewards.files(e)).map((name) => {
      const k = `${set}-${name}`; let p = this.bufs.get(k);
      if (!p) { p = fetch(this.url(set, name)).then((r) => { if (!r.ok) throw new Error(`${k}: ${r.status}`); return r.arrayBuffer(); }).then((b) => this.ctx.decodeAudioData(b)); this.bufs.set(k, p); p.then((b) => this.ready.set(k, b), () => this.bufs.delete(k)); }
      return p;
    }));
  }
  play(set: string, ev: RewardEvent, delay = 0) {
    const names = Rewards.files(ev); let i = Math.floor(Math.random() * names.length); if (names.length > 1 && i === this.last) i = (i + 1) % names.length; this.last = i;
    const buf = this.ready.get(`${set}-${names[i]}`); if (!buf) return;
    const c = this.ctx, t = c.currentTime + delay, m = EMPHASIS[this.emphasis], s = c.createBufferSource(), g = c.createGain(); s.buffer = buf; g.gain.value = m.gain;
    if (ev === 'hit') { this.streak = t - this.streakAt < 1.2 ? this.streak + 1 : 0; this.streakAt = t; if (this.rising) s.playbackRate.value = 2 ** (Math.min(this.streak, 7) / 12); }
    s.connect(g); g.connect(this.bus); s.start(t); this.live.add(s); s.onended = () => { this.live.delete(s); g.disconnect(); };
    if (m.duck < 1 && HOLD[ev]) { const to = ev === 'hit' ? (1 + m.duck) / 2 : m.duck; this.game.cancelScheduledValues(t); this.game.setTargetAtTime(to, t, 0.004); this.game.setTargetAtTime(1, t + HOLD[ev], 0.07); }
  }
  stop() { for (const s of this.live) try { s.stop(); } catch { /* already ended */ } this.live.clear(); this.streakAt = -9; this.game.cancelScheduledValues(0); this.game.value = 1; }
}
