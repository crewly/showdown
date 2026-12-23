// A practice session: the ordinary referee with rounds switched off, one lesson's steps on top, and a
// rival that does what the step tells it to. Movement, weapons and gadgets are the real ones.
import type { CharId } from './characters.ts';
import { DT, MOVE, RULES } from './config.ts';
import { GADGETS } from './gadgets.ts';
import { DEFAULT_LOADOUT, Match, validLoadout, type Brain, type Seat } from './match.ts';
import { clamp, dirFrom, dist2, pitchTo, wrap, yawTo, type V3 } from './math.ts';
import { OBJECTS, type ObjKind, type Placed } from './objects.ts';
import { B, currentSpread, eyeOf, weaponOf, type Cmd } from './player.ts';
import type { ClientMsg, Ev, Loadout, Rival, ServerMsg } from './protocol.ts';
import { fitted } from './attachments.ts';
import { spreadOf } from './weapons.ts';

export const EAST = -Math.PI / 2, WEST = Math.PI / 2; // looking towards +x and -x
export interface Spot { x: number; z: number; y?: number; yaw?: number }
/** What the practice rival does this tick. */
export interface Act { b?: number; at?: V3 | null; slot?: number }

/**
 * One thing to do. In `say`, a word in braces such as {jump} becomes the player's own key, or the name of the
 * touch control. `touch` replaces the sentence on a phone where the action itself is different.
 */
export interface Step {
  say: string; touch?: string; why?: string;
  start?(d: Drill): void; // runs again after every failed try
  tick?(d: Drill): void;
  done(d: Drill): boolean | number; // a number from 0 to 1 also shows as progress
  meter?(d: Drill): { label: string; value: number; good: boolean };
}
export interface Lesson {
  id: string; name: string; line: string; // line: what you will be able to do
  map: string; from: Spot; char?: CharId; load?: Partial<Loadout>; slot?: number;
  build?: boolean; // runs in the build phase
  clock?: boolean; // show the round clock
  free?: boolean; // no steps: the range
  ult?: boolean; // keeps the player's ultimate charged
  steps: Step[];
}

class Partner implements Brain {
  private seq = 0; yaw = 0; pitch = 0; heard = false;
  think(m: Match, me: Seat): Cmd {
    const d = m as unknown as Drill, a = d.habit?.(d) ?? {}, p = me.ps;
    if (a.at) { // turns at a human pace
      const y = yawTo(a.at.x - p.x, a.at.z - p.z), u = pitchTo(a.at.x - p.x, a.at.y - eyeOf(p), a.at.z - p.z);
      this.yaw = wrap(this.yaw + clamp(wrap(y - this.yaw), -0.12, 0.12)); this.pitch += clamp(u - this.pitch, -0.08, 0.08);
    }
    return { s: ++this.seq, b: d.t < 0.7 && !d.lesson.free ? (a.b ?? 0) & ~B.FIRE : m.tick < 40 ? 0 : a.b ?? 0, y: this.yaw, p: this.pitch, v: m.tick, w: a.slot ?? p.slot };
  }
  hear() { this.heard = true; } hurt() {} phase() {}
}

export class Drill extends Match {
  i = 0; t = 0; progress = 0; state: 'do' | 'good' | 'end' = 'do'; note = ''; tries = 0;
  mark: Spot | null = null; // the gold marker
  face: number | null = null; // a view direction for the client to take over
  hold = RULES.roundTime; // the round clock stands still here
  habit: ((d: Drill) => Act) | null = null; soft = 0.3; // share of damage the rival deals in practice
  evs: Ev[] = []; mem: Record<string, number> = {}; won = -1; private foeSpot: Spot = { x: 0, z: 0 }; private here = false; private downT = 0; private rest = 0; private partner: Partner;

  constructor(public lesson: Lesson, o: { name: string; char: CharId; load: Loadout; send: (m: ServerMsg) => void; seed?: number }) {
    super({ map: lesson.map, rounds: 3, seed: o.seed });
    const base = lesson.free ? o.load : DEFAULT_LOADOUT, l = validLoadout({ ...base, ...lesson.load }) ?? DEFAULT_LOADOUT, char = lesson.char ?? o.char;
    this.partner = new Partner();
    this.join(o.name, char, (m) => { if (m.t === 's') this.evs = m.ev; o.send(m); }, null, l);
    this.join('Practice rival', char === 'vex' ? 'mason' : 'vex', () => {}, this.partner);
  }
  get me() { return this.seats[0]; }
  get foe1() { return this.seats[1]; }
  get p() { return this.seats[0].ps; }
  get step1(): Step | undefined { return this.lesson.steps[this.i]; }

  // ---------- flow ----------
  override begin() {
    this.round = 1; for (const s of this.seats) this.spawn(s);
    if (this.lesson.slot !== undefined) this.p.slot = this.lesson.slot;
    this.me.budget = RULES.budget; this.world.gateOn = !!this.lesson.build;
    this.setPhase(this.lesson.build ? 'build' : 'live', this.hold); this.seatsChanged(); this.enter();
  }
  private enter() { this.t = 0; this.progress = 0; this.state = 'do'; this.mem = {}; this.won = -1; this.partner.heard = false; this.step1?.start?.(this); }
  /** Ends this try and sets the step up again. */
  retry(note: string) { this.note = note; this.tries++; this.enter(); }
  next() {
    if (this.state === 'end') return;
    this.note = ''; this.tries = 0; this.i++;
    if (this.i >= this.lesson.steps.length) { this.state = 'end'; this.mark = null; } else { this.mark = null; this.enter(); }
  }
  /** Leaves this step undone. A step that ends somewhere takes the player there, so the next one makes sense. */
  skip() { if (this.mark && this.p.alive) this.back2({ yaw: EAST, ...this.mark }); this.next(); }
  override step() {
    this.left = this.lesson.build ? RULES.buildTime : this.hold;
    super.step(); this.upkeep();
    if (this.lesson.free || this.state === 'end') return;
    this.t += DT;
    if (this.state === 'good') { if ((this.rest -= DT) <= 0) this.next(); return; }
    const s = this.step1!; if (!this.p.alive) return;
    s.tick?.(this); const r = s.done(this); this.progress = Math.max(0, Math.min(1, Number(r)));
    if (this.progress >= 1) { this.state = 'good'; this.progress = 1; this.note = ''; this.rest = 0.8; }
  }
  /** Endless ammunition and charges, and nobody stays down. */
  private upkeep() {
    for (const s of this.seats) {
      const p = s.ps; p.weapons.forEach((w, i) => { p.reserve[i] = fitted(w, p.fits[i]).reserve; });
      p.gad.forEach((g, i) => { if (p.gadN[i] <= 0 && p.gadCd[i] <= 0 && !this.mine(s, 'beacon')) p.gadN[i] = GADGETS[g].charges; });
      if (s === this.me && (this.lesson.ult || this.lesson.free) && p.ultT <= 0) s.ult = p.ult = RULES.ultRounds;
      if (p.abN <= 0) p.abCd = Math.min(p.abCd, 1.5);
    }
    if (!this.p.alive) { if ((this.downT += DT) > 1.6) { this.downT = 0; this.revive(this.me, this.lesson.from); if (!this.lesson.free) this.retry('You went down. Try again.'); } }
    else if (this.tick % 16 === 0 && this.p.hp < 100) this.p.hp = Math.min(100, this.p.hp + 3);
    const f = this.foe1; if (this.here && !f.ps.alive && (f.revealed = 0, this.back += DT) > 1.1) { this.back = 0; this.revive(f, this.foeSpot); }
  }
  private back = 0;
  protected override endRound(win: number) { if (this.seats.every((s) => s.ps.alive)) this.won = win; } // a kill does not end practice, a captured zone is noted
  override damage(to: Seat, by: Seat | null, amt: number, w: string, head: boolean, x: number, y: number, z: number) { super.damage(to, by, to === this.me && by !== to ? amt * (by ? this.soft : 1) : amt, w, head, x, y, z); }
  override rival(s: Seat): Rival | null { return s === this.me && !this.here ? null : super.rival(s); }
  override message(s: Seat, m: ClientMsg) {
    if (this.lesson.free && m?.t === 'load') { const l = validLoadout(m.l); if (l) { s.load = l; this.equip(s); } return; }
    if (this.lesson.free && m?.t === 'char') { s.char = m.char; this.equip(s); this.seatsChanged(); return; }
    super.message(s, m);
  }

  // ---------- setting a scene ----------
  protected override spawn(s: Seat) { super.spawn(s); if (s === this.me) this.put(s, this.lesson.from); else s.ps.alive = this.here; }
  private revive(s: Seat, at: Spot) { const slot = s.ps.slot; super.spawn(s); s.ps.slot = slot; this.put(s, at); }
  put(s: Seat, a: Spot) {
    const p = s.ps; p.x = a.x; p.y = (a.y ?? 0) + 0.05; p.z = a.z; p.vx = p.vy = p.vz = 0; p.slideT = p.dashT = 0; s.hist = [];
    if (a.yaw !== undefined) { p.yaw = a.yaw; if (s === this.me) this.face = a.yaw; else this.partner.yaw = a.yaw; }
  }
  /** Stands the player at a spot, for another try from the same place. */
  back2(a: Spot) { this.put(this.me, a); }
  rivalAt(a: Spot | null, act: ((d: Drill) => Act) | null = null) {
    this.habit = act; const f = this.foe1; this.here = !!a; f.revealed = 0; this.partner.heard = false; this.partner.pitch = 0;
    if (a) { this.foeSpot = a; this.back = 0; this.revive(f, a); } else f.ps.alive = false;
  }
  piece(owner: 0 | 1, kind: ObjKind, x: number, z: number, rot = 6) {
    const d = OBJECTS[kind], o: Placed = { id: 0, kind, owner, x, y: 0, z, rot, hp: d.hp, max: d.hp, glass: false, until: 0, phase: 0 };
    this.addObject(o); return o.id;
  }
  /** A rival's gadget, already in place. */
  gadget(k: Parameters<Match['mine']>[1], x: number, z: number, y = 0, t = 999, o = 1) { return this.spawnEnt({ k, o, x, y, z, t, clock: 0 }).id; }
  decoy() { this.double(this.foe1, 'decoy', 60); }
  clear() { for (const id of [...this.objects.keys()]) this.removeObject(id, false); this.ents = []; }

  // ---------- questions a step can ask ----------
  get speed() { return Math.hypot(this.p.vx, this.p.vz); }
  get full() { return MOVE.maxSpeed * weaponOf(this.p).speed; } // running speed with this weapon out
  get heard() { return this.partner.heard; } set heard(v: boolean) { this.partner.heard = v; }
  holds(b: number) { return (this.p.prev & b) !== 0; }
  near(a: Spot, r = 48) { return dist2(this.p.x, this.p.z, a.x, a.z) < r && Math.abs(this.p.y - (a.y ?? 0)) < 40; }
  has(k: Parameters<Match['mine']>[1], o = 0) { return this.ents.find((e) => e.o === o && e.k === k); }
  ev<K extends Ev['k']>(k: K): Extract<Ev, { k: K }>[] { return this.evs.filter((e) => e.k === k) as Extract<Ev, { k: K }>[]; }
  get killed() { return this.ev('hit').some((e) => e.kill); }
  shots() { return this.ev('shot').filter((e) => e.p === 0).length; }
  add(k: string, n = 1) { return (this.mem[k] = (this.mem[k] ?? 0) + n); }
  get(k: string) { return this.mem[k] ?? 0; }
  /** How far the view is off a point, in radians. */
  off(a: V3) { const p = this.p, d = dirFrom(p.yaw, p.pitch), x = a.x - p.x, y = a.y - eyeOf(p), z = a.z - p.z, l = Math.hypot(x, y, z) || 1; return Math.acos(clamp((d.x * x + d.y * y + d.z * z) / l, -1, 1)); }
  eye(s: Seat): V3 { return { x: s.ps.x, y: eyeOf(s.ps), z: s.ps.z }; }
  chest(s: Seat): V3 { return { x: s.ps.x, y: s.ps.y + 40, z: s.ps.z }; }
  /** True when the rival has a clear line to the player. */
  get exposed() { const a = this.eye(this.foe1), b = this.chest(this.me); return this.world.sees(a, b) && !this.smoked(a, b); }
  /** Are shots landing where the player aims? */
  get steady() { const p = this.p; return currentSpread(p) <= spreadOf(weaponOf(p), 0, true, p.duck, p.bloom, p.scope) * 1.25 + 0.002; }

}

// ---------- things the rival can do ----------
export const pace = (a: Spot, b: Spot) => { let to = b; return (d: Drill): Act => { const p = d.foe1.ps; if (dist2(p.x, p.z, to.x, to.z) < 26) to = to === a ? b : a; const at = { x: to.x, y: 60, z: to.z }; return { at, b: Math.abs(wrap(yawTo(to.x - p.x, to.z - p.z) - p.yaw)) < 0.5 ? B.FWD : 0 }; }; };
/** Short bursts that mostly miss, aimed at the player or at a double. */
export const harass = (d: Drill): Act => {
  const fake = d.has('decoy') ?? d.has('double'), a = fake ? { x: fake.x, y: fake.y + 40, z: fake.z } : d.chest(d.me), k = d.tick / 40;
  const see = d.world.sees(d.eye(d.foe1), a) && !d.smoked(d.eye(d.foe1), a);
  return { at: { x: a.x, y: a.y + Math.sin(k * 1.7) * 26, z: a.z + Math.sin(k) * 34 }, b: see && d.tick % 130 < 34 ? B.FIRE : 0 };
};
export const watch = (d: Drill): Act => ({ at: d.chest(d.me) });
