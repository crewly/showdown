// Bots produce the same button presses a person would. They see through a field of view with a reaction
// delay, hear what a player could hear, and have to walk, aim and manage recoil like anyone else.
import { CHARACTERS, CHAR_IDS } from './characters.ts';
import { DT, HULL, MOVE, RULES, TICK } from './config.ts';
import type { GadgetId } from './gadgets.ts';
import { DEFAULT_LOADOUT, NOBODY, type Brain, type Match, type Seat } from './match.ts';
import { randomWorn } from './skins.ts';
import { clamp, DEG, dist2, dist3, pitchTo, rng, wrap, yawTo, type V3 } from './math.ts';
import { CELL } from './nav.ts';
import { DRUM, OBJECTS, SPAN, type ObjKind } from './objects.ts';
import { snapPlacement } from './snap.ts';
import { B, currentSpread, eyeOf, eyePos, weaponOf, type Cmd, type PState } from './player.ts';
import type { Loadout } from './protocol.ts';
import { DISC, type WeaponId } from './weapons.ts';
import { FITS, STOCK, type Fit } from './attachments.ts';

export interface Skill {
  name: string; text: string;
  react: number; // seconds between something appearing and the bot knowing
  turn: number; // top turning speed, radians per second
  snap: number; // how sharply the aim closes in
  shake: number; // aiming error, radians
  recoil: number; // share of the kick that is pulled back down
  head: number; // how often it goes for the head
  move: number; // how much it dodges, 0 to 1
  sense: number; // decision quality, 0 to 1
  gadgets: number; // eagerness to use the kit
}
export const SKILLS: Skill[] = [
  { name: 'Rookie', text: 'Slow to react. Good for learning the maps.', react: 0.42, turn: 4.5, snap: 7, shake: 0.05, recoil: 0.35, head: 0.05, move: 0.25, sense: 0.3, gadgets: 0.35 },
  { name: 'Regular', text: 'Uses cover, checks corners, builds sensibly.', react: 0.29, turn: 7, snap: 10, shake: 0.028, recoil: 0.6, head: 0.2, move: 0.55, sense: 0.6, gadgets: 0.65 },
  { name: 'Veteran', text: 'Counter-strafes, flanks, punishes reloads.', react: 0.215, turn: 11, snap: 14, shake: 0.016, recoil: 0.82, head: 0.42, move: 0.85, sense: 0.85, gadgets: 0.9 },
  { name: 'Champion', text: 'Sharp, patient and hard to fool. Expect to lose rounds.', react: 0.165, turn: 16, snap: 19, shake: 0.0095, recoil: 0.94, head: 0.6, move: 1, sense: 1, gadgets: 1 },
];

/** Distance each weapon wants to fight at, and how it wants to move while shooting. */
const STYLE: Record<WeaponId, { near: number; far: number; still: boolean; burst: number }> = {
  carbine: { near: 260, far: 800, still: true, burst: 7 }, smg: { near: 110, far: 380, still: false, burst: 30 }, shotgun: { near: 0, far: 170, still: false, burst: 1 },
  longrifle: { near: 420, far: 1300, still: true, burst: 1 }, ricochet: { near: 160, far: 620, still: false, burst: 1 }, revolver: { near: 200, far: 700, still: true, burst: 1 },
  pistol: { near: 140, far: 560, still: false, burst: 1 }, autopistol: { near: 0, far: 210, still: false, burst: 18 }, blade: { near: 0, far: 40, still: false, burst: 1 },
};

const NAMES = ['Ash', 'Brick', 'Cinder', 'Dutch', 'Ember', 'Flint', 'Grit', 'Husk', 'Ivy', 'Jinx', 'Kite', 'Latch', 'Moss', 'Nickel', 'Onyx', 'Pike'];
/** A name no one in the match has yet. The word bot stays in it, so nobody takes one for a person. */
export function botName(m: Match, rand: () => number): string {
  const free = NAMES.filter((n) => !m.seats.some((s) => s.name === `${n} (bot)`)); return `${free[Math.floor(rand() * free.length)] ?? 'Spare'} (bot)`;
}
/** Seats bots in every empty place, with as many different fighters on a team as there are. */
export function fillWithBots(m: Match, skill: Skill, rand: () => number = Math.random) {
  for (const t of [0, 1]) while (m.hasRoom(t)) {
    const used = m.team(t).map((s) => s.char), fresh = CHAR_IDS.filter((c) => !used.includes(c)), pool = fresh.length ? fresh : CHAR_IDS;
    m.join(botName(m, rand), pool[Math.floor(rand() * pool.length)], NOBODY, new Bot(skill, Math.floor(rand() * 1e9)), { ...DEFAULT_LOADOUT, skins: randomWorn(rand) }, t);
  }
}

type Mood = 'hunt' | 'fight' | 'cover' | 'hold' | 'zone' | 'build';

export class Bot implements Brain {
  private rand: () => number;
  private seq = 0; private yaw = 0; private pitch = 0; private yv = 0; private pv = 0; private nx = 0; private ny = 0;
  private mood: Mood = 'build'; private moodT = 0;
  private track: { x: number; y: number; z: number; vx: number; vz: number; duck: number; vis: boolean; t: number }[] = [];
  private known: { x: number; y: number; z: number; t: number; sure: number } | null = null; // last idea of where the rival is
  private saw = 0; private visible = false; private aimHead = false; private headOnly = false; private covered = false; private fooled = 0;
  private path: number[] = []; private pi = 0; private goal = -1; private pathV = -1; private repath = 0;
  private strafe = 1; private strafeT = 0; private peekT = 0; private burst = 0; private rest = 0; private held = 0; private pressT = 0;
  private gadT = 0; private stuck = 0; private lx = 0; private lz = 0; private jumpT = 0; private lane = new Float32Array(16);
  private lastHp = 100; private slotWish = 0; private plan: { kind: ObjKind; x: number; z: number; rot: number; node: number; tries: number }[] = []; private glance = 0; private glanceT = 0; private slideT = 0;
  private styleBias = 0; private hurtAt = -9; private now = 0; private lostRounds = 0; private lastScore = 0; private tests = 0; private losCache = new Map<number, boolean>();

  constructor(public skill: Skill, seed = Math.floor(Math.random() * 1e9)) { this.rand = rng(seed); }

  private r(a: number, b: number) { return a + (b - a) * this.rand(); }
  hear(x: number, y: number, z: number) {
    if (this.visible) return;
    const e = 90 * (1.2 - this.skill.sense);
    if (!this.known || this.now - this.known.t > 3) this.heard = true;
    if (this.known && this.known.t > this.now - 0.4 && this.known.sure > 0.8) return;
    this.known = { x: x + this.r(-e, e), y, z: z + this.r(-e, e), t: this.now, sure: 0.6 };
  }
  hurt(x: number, z: number) { this.hurtAt = this.now; if (!this.visible) this.known = { x, y: 0, z, t: this.now, sure: 0.85 }; }

  phase(m: Match, me: Seat) {
    this.foe = null; this.path = []; this.goal = -1; this.track = []; this.visible = false; this.known = null; this.saw = 0; this.post = -1; this.heard = false; this.avoid = null; this.burst = this.rest = 0; this.moodT = 0; this.lastHp = 100; this.held = 0; this.slotWish = 0; this.losCache.clear();
    if (m.phase === 'build') {
      this.yaw = me.ps.yaw; this.pitch = 0; this.mood = 'build';
      if (m.round === 1) { this.lostRounds = 0; this.lastScore = 0; this.pickLoadout(m, me); }
      this.planBuild(m, me);
    }
    // Choose for the next round as this one ends, since not every round has a build phase
    if (m.phase === 'over') { if (this.lastScore === me.score) this.lostRounds++; else this.lostRounds = 0; this.lastScore = me.score; this.pickLoadout(m, me); }
    if (m.phase === 'count') { this.yaw = me.ps.yaw; for (let i = 0; i < 16; i++) this.lane[i] = this.rand() * 1.4 * this.skill.sense; this.styleBias = this.r(-0.3, 0.3); this.opening = this.rand(); this.mood = 'hunt'; this.moodT = 60; }
  }

  /** Keeps what works, changes plans after losing. Regular and up also answer the rival's weapon. */
  private pickLoadout(m: Match, me: Seat) {
    if (m.phase === 'over' && this.lostRounds === 0 && this.rand() < 0.75) return;
    const byChar: Record<string, WeaponId[]> = { vex: ['shotgun', 'smg'], mason: ['ricochet', 'carbine', 'shotgun'], iris: ['longrifle', 'carbine'], haze: ['smg', 'carbine'], wisp: ['smg', 'shotgun', 'ricochet'] };
    const pool: WeaponId[] = [...byChar[me.char], 'carbine', 'smg'];
    const foe = m.foe(me)?.load.primary;
    if (this.skill.sense > 0.5 && m.round > 1) { if (foe === 'longrifle') pool.push('smg', 'shotgun'); if (foe === 'shotgun') pool.push('carbine', 'longrifle', 'carbine'); }
    const gads: GadgetId[] = ['smoke', 'wall', 'breach', 'decoy', 'sensor', 'beacon', 'gravity', 'scanner', 'phase', 'pad'];
    const weight: Record<GadgetId, number> = { smoke: 3, wall: 3, breach: m.objects.size > 4 ? 3 : 1.5, decoy: 2, sensor: 2, beacon: 1.2, gravity: 0.6, scanner: 0.7, phase: m.objects.size > 4 ? 1.5 : 0.4, pad: 0.4 };
    const take = (): GadgetId => { let t = 0; for (const g of gads) t += weight[g]; let x = this.rand() * t; for (const g of gads) if ((x -= weight[g]) <= 0) { gads.splice(gads.indexOf(g), 1); return g; } return gads.pop()!; };
    const primary = pool[Math.floor(this.rand() * pool.length)];
    const side: WeaponId = primary === 'longrifle' ? (this.rand() < 0.6 ? 'autopistol' : 'pistol') : primary === 'shotgun' ? (this.rand() < 0.6 ? 'revolver' : 'pistol') : (['revolver', 'pistol', 'autopistol'] as WeaponId[])[Math.floor(this.rand() * 3)];
    const l: Loadout = { primary, side, gad: [take(), take()], fit: { primary: this.pickFit(primary), side: this.pickFit(side) } };
    m.message(me, { t: 'load', l });
  }

  /** Any part that fits. Sights go mostly on weapons it stands still to shoot, since it only aims at range. */
  private pickFit(id: WeaponId): Fit {
    const f = FITS[id], any = <V>(a: V[]) => a[Math.floor(this.rand() * a.length)];
    return [this.rand() < (STYLE[id].still ? 0.7 : 0.2) ? any(f.optics) : STOCK[0], any(f.barrels)];
  }

  // ---------- building ----------
  /** Tries many spots in its own half for each piece and keeps the one where that piece does its job best. */
  private planBuild(m: Match, me: Seat) {
    this.plan = []; this.tried = 0; this.pressT = this.r(1.2, 2.4);
    const nav = m.nav, H = m.map.hx, foe = m.map.spawns[1 - me.team], sg = me.team ? 1 : -1, z0 = m.map.zone, primary = me.load.primary, mine = [...m.objects.values()].filter((o) => o.owner === me.id), team = [...m.objects.values()].filter((o) => o.owner !== me.id && m.seats[o.owner].team === me.team);
    // After losing with a layout, take part of it back and try something else
    if (this.lostRounds > 0) for (const o of mine.splice(0, 2)) m.message(me, { t: 'sell', id: o.id });
    let money = me.budget, room = m.cap(me) - m.countOf(me.id);
    const menu: [ObjKind, number][] = [['barrier', 2.5], ['wall', 2.5], ['slit', primary === 'longrifle' || primary === 'carbine' ? 3 : 1], ['bars', 1], ['steps', primary === 'longrifle' ? 1.2 : 0.5], ['drum', 1.2]];
    const have = (k: ObjKind) => this.plan.filter((p) => p.kind === k).length + mine.filter((o) => o.kind === k).length;
    // Lines of sight between the two halves. A wall is worth most where it cuts many of them
    const lines: number[][] = [], half = (s: number) => nav.nearest(s * this.r(40, H * 0.75), 0, this.r(-m.map.hz + 40, m.map.hz - 40));
    for (let i = 0; i < 90 * this.skill.sense; i++) { const a = half(sg), b = half(-sg); if (a >= 0 && b >= 0 && m.world.sees({ x: nav.cx(a), y: nav.y[a] + 60, z: nav.cz(a) }, { x: nav.cx(b), y: nav.y[b] + 45, z: nav.cz(b) })) lines.push([nav.cx(a), nav.cz(a), nav.cx(b), nav.cz(b)]); }
    const cuts = (x: number, z: number) => lines.filter(([ax, az, bx, bz]) => (ax - x) * (bx - x) < 0 && Math.abs(az + ((bz - az) * (x - ax)) / (bx - ax) - z) < SPAN / 2).length / (lines.length || 1);
    for (let t = 0; t < 14 && room > 0; t++) {
      const can = menu.filter(([k]) => OBJECTS[k].cost <= money && have(k) < (OBJECTS[k].most ?? 2));
      if (!can.length) break;
      let pick = this.rand() * can.reduce((q, [, w]) => q + w, 0), kind = can[0][0];
      for (const [k, w] of can) if ((pick -= w) <= 0) { kind = k; break; }
      let best = -1, bs = -1e9;
      for (let i = 0; i < 6 + 16 * this.skill.sense; i++) {
        const n = nav.nearest(sg * this.r(50, m.map.hx * 0.72), 0, this.r(-m.map.hz + 50, m.map.hz - 50));
        if (n < 0) continue;
        const x = nav.cx(n), z = nav.cz(n), y = nav.y[n], d = dist2(x, z, z0.x, z0.z);
        if ([...this.plan, ...mine, ...team].some((p) => dist2(p.x, p.z, x, z) < SPAN + 24)) continue;
        const open = m.world.sees({ x, y: y + 60, z }, { x: z0.x, y: z0.y + 50, z: z0.z }), lane = Math.min(...nav.crit.map((c) => dist2(x, z, nav.cx(c), nav.cz(c))));
        const s = this.r(0, 60) + (kind === 'slit' || kind === 'steps' ? (open ? 200 : 0) - Math.abs(d - H * 0.55) * 0.4
          : kind === 'barrier' ? (open ? 90 : 0) - Math.abs(d - H * 0.35) * 0.3
          : kind === 'wall' ? (open ? 60 : 0) + cuts(x, z) * 500 - Math.abs(d - H * 0.42) * 0.2
          : kind === 'drum' ? -lane * 0.5 - Math.abs(Math.abs(x) - H * 0.16) * 0.8 // by the middle, where the rival arrives and this bot doesn't wait
          : -lane * 0.5 - Math.abs(d - H * 0.4) * 0.2); // bars belong where people pass
        if (s > bs) { bs = s; best = n; }
      }
      if (best < 0) continue;
      const x = nav.cx(best), z = nav.cz(best), rot = Math.round(yawTo(foe.x * 0.3 - x, foe.z * 0.3 - z) / (15 * DEG) / 3) * 3;
      this.plan.push({ kind, x, z, rot, node: best, tries: 0 });
      money -= OBJECTS[kind].cost; room--;
    }
  }
  /** Places one planned piece at a time, at about the pace of a person with a mouse. */
  private build(m: Match, me: Seat) {
    const job = this.plan[0];
    if (!job) { if (!me.ready && m.left < RULES.buildTime - 4) m.message(me, { t: 'ready' }); return; }
    if ((this.pressT -= DT) > 0 || !m.turn()) return;
    const team = m.sizes[0] + m.sizes[1] > 2; // then one try at a time, so that many bots building don't hold the game up
    if (!team || !this.tried) this.pressT = this.r(0.8, 1.9) * (1.6 - this.skill.sense * 0.6);
    let done = false; const ctx = m.placeCtx(me, true);
    for (let i = this.tried; i < (team ? this.tried + 1 : 8) && !done; i++) {
      const w = i * 12, x = job.x + this.r(-w, w), z = job.z + this.r(-w, w), rot = job.rot + (i > 2 ? 3 * Math.floor(this.r(-1, 2)) : 0);
      const { ask, verdict } = snapPlacement({ kind: job.kind, x, y: 0, z, rot }, ctx);
      if (verdict.ok) done = m.place(me, ask.kind, ask.x, 0, ask.z, ask.rot);
    }
    if (team && !done && ++this.tried < 8) return;
    this.tried = 0; if (done || ++job.tries > 1) this.plan.shift();
  }
  private tried = 0;
  /** A place to wait behind one of its own gun slits or barriers. */
  private nest(m: Match, me: Seat): number {
    const sg = me.team ? 1 : -1, own = [...m.objects.values()].filter((o) => o.owner === me.id && (o.kind === 'slit' || o.kind === 'barrier'));
    for (const o of own.sort((a, b) => (a.kind === 'slit' ? 0 : 1) - (b.kind === 'slit' ? 0 : 1))) {
      const a = o.rot * 15 * DEG, nx = Math.sin(a), nz = Math.cos(a), k = nx * sg >= 0 ? 1 : -1, n = m.nav.nearest(o.x + nx * k * 38, o.y, o.z + nz * k * 38, 1);
      if (n >= 0 && Math.abs(m.nav.y[n] - o.y) < 5) return n;
    }
    return -1;
  }
  /** A drum the rival is standing too close to, and that this bot is not. */
  private drumBy(m: Match, p: PState, eye: V3, k: { x: number; z: number }) {
    for (const o of m.objects.values()) if (o.kind === 'drum' && !o.phase && dist2(o.x, o.z, k.x, k.z) < DRUM.radius * 0.6 && dist2(o.x, o.z, p.x, p.z) > DRUM.radius + 20) {
      const at = { x: o.x, y: o.y + 24, z: o.z }, t = m.world.trace(eye.x, eye.y, eye.z, at.x, at.y, at.z, 0, 0, scratch);
      if (t.brush?.obj === o.id) return at;
    }
    return null;
  }

  // ---------- senses ----------
  private foe: Seat | null = null;
  /** Against several rivals: the one to deal with now. Turning to another one costs the reaction time again. */
  private choose(m: Match, me: Seat, only: Seat): Seat {
    const all = m.foes(me); if (all.length < 2) return only;
    const cur = this.foe?.ps.alive ? this.foe : null; if (cur && (this.seq + me.id * 3) % 8) return cur;
    const p = me.ps, eye = eyePos(p), rate = (f: Seat) => {
      const d = dist3(f.ps, p), off = Math.abs(wrap(yawTo(f.ps.x - p.x, f.ps.z - p.z) - this.yaw)), at = { x: f.ps.x, y: f.ps.y + 56 - 18 * f.ps.duck, z: f.ps.z };
      const sees = off < 55 * DEG && m.world.sees(eye, at) && !m.smoked(eye, at);
      return (sees ? d : 3000 + d * 0.3 + (m.tick < f.revealed ? -800 : 0)) - (f === cur ? 220 : 0);
    };
    let best = cur, bs = Infinity; for (const f of all) if (f.ps.alive) { const s = rate(f); if (s < bs) { bs = s; best = f; } }
    if (best && best !== this.foe) { if (this.foe && !this.foe.ps.alive) { this.known = null; this.heard = false; this.setMood('hunt', this.r(2, 5)); } this.foe = best; this.track = []; this.visible = false; this.headOnly = this.covered = false; }
    return best ?? only;
  }
  private sense(m: Match, me: Seat, foe: Seat) {
    const p = me.ps, f = foe.ps, eye = eyePos(p);
    let vis = false;
    if (f.alive) {
      const head = eyePos(f), body = { x: f.x, y: f.y + 34 - 10 * f.duck, z: f.z };
      const d = dist3(eye, head), off = Math.abs(wrap(yawTo(f.x - p.x, f.z - p.z) - this.yaw));
      if (off < 55 * DEG || (d < 130 && off < 95 * DEG)) {
        const whole = m.world.sees(eye, body);
        vis = whole || m.world.sees(eye, head);
        // Behind a gun slit or a barrier only the head shows, and the cover works both ways
        this.headOnly = vis && !whole; this.covered = vis && !m.world.sees(head, { x: p.x, y: p.y + 34 - 10 * p.duck, z: p.z });
        if (vis && m.smoked(eye, body) && d > m.smokeSight(me)) vis = false;
      }
      if (m.tick < foe.revealed) this.known = { x: f.x, y: f.y, z: f.z, t: this.now, sure: 0.95 };
    }
    this.track.push({ x: f.x, y: f.y, z: f.z, vx: f.vx, vz: f.vz, duck: f.duck, vis, t: this.now });
    const lag = Math.round(this.skill.react * TICK);
    while (this.track.length > lag + 1) this.track.shift();
    const s = this.track[0], ready = this.track.length > lag;
    const was = this.visible;
    this.visible = ready && s.vis;
    if (this.visible) { this.known = { x: s.x, y: s.y, z: s.z, t: this.now, sure: 1 }; if (!was) { this.saw = this.now; this.aimHead = this.rand() < this.skill.head; this.burst = 0; } }
    if (this.visible && m.sizes[me.team] > 1 && this.seq % 48 === 0 && this.rand() < 0.4 + 0.6 * this.skill.sense) m.tell(me, this.known!); // calls it out to the team
    // Doubles are believable. Better players look twice.
    if (!this.visible) for (const e of m.ents) if ((e.k === 'decoy' || e.k === 'double') && m.seats[e.o].team !== me.team) {
      const at = { x: e.x, y: e.y + 50, z: e.z };
      if (Math.abs(wrap(yawTo(e.x - p.x, e.z - p.z) - this.yaw)) < 55 * DEG && e.clock > this.skill.react && m.world.sees(eye, at) && !m.smoked(eye, at)) {
        if (this.fooled !== e.id && this.tests !== e.id) { if (this.rand() > this.skill.sense * 0.6) this.fooled = e.id; else this.tests = e.id; }
        if (this.fooled === e.id) { this.known = { x: e.x, y: e.y, z: e.z, t: this.now, sure: 0.9 }; }
      }
    }
  }

  // ---------- aim ----------
  private look(yaw: number, pitch: number, hurry: number) {
    const s = this.skill, k = s.snap * hurry, dy = wrap(yaw - this.yaw), dp = pitch - this.pitch;
    this.yv += (dy * k * k - this.yv * 2 * k * 0.86) * DT; this.pv += (dp * k * k - this.pv * 2 * k * 0.9) * DT;
    this.yv = clamp(this.yv, -s.turn, s.turn); this.pv = clamp(this.pv, -s.turn, s.turn);
    this.yaw = wrap(this.yaw + this.yv * DT); this.pitch = clamp(this.pitch + this.pv * DT, -1.5, 1.5);
  }

  // ---------- walking ----------
  private regionCost = (m: Match) => (n: number) => {
    const nav = m.nav, i = Math.floor(((nav.cx(n) + m.map.hx) / (m.map.hx * 2)) * 4), j = Math.floor(((nav.cz(n) + m.map.hz) / (m.map.hz * 2)) * 4);
    let c = this.lane[clamp(j, 0, 3) * 4 + clamp(i, 0, 3)];
    if (this.avoid && this.avoid.t > this.now) { const d = Math.abs(nav.cz(n) - this.avoid.z); if (d < 190 && Math.abs(nav.cx(n) - this.avoid.x) > 90) c += 2.5; } // flank: stay out of the rival's lane
    return c;
  };
  /** Buttons to move along a path to a node. */
  private walk(m: Match, me: Seat, goal: number, near: number): number {
    const p = me.ps, nav = m.nav;
    this.repath -= DT;
    if ((goal !== this.goal || this.pathV !== nav.version || !this.path.length || this.repath <= 0) && m.turn()) {
      this.goal = goal; this.pathV = nav.version; const team = m.sizes[0] + m.sizes[1] > 2; this.repath = team ? 3.5 : 2;
      this.path = nav.path(nav.nearest(p.x, p.y, p.z), goal, this.regionCost(m), team ? 1.6 : 1) ?? []; this.pi = 0;
    }
    if (!this.path.length) return 0;
    while (this.pi < this.path.length - 1 && dist2(p.x, p.z, nav.cx(this.path[this.pi]), nav.cz(this.path[this.pi])) < 20 && Math.abs(nav.y[this.path[this.pi]] - p.y) < 40) this.pi++;
    // Aim for the furthest point ahead that can be reached in a straight line
    let i = this.pi;
    for (let j = Math.min(this.path.length - 1, this.pi + 8); j > this.pi; j--) if (this.straight(m, p, this.path, this.pi, j)) { i = j; break; }
    const tx = nav.cx(this.path[i]), tz = nav.cz(this.path[i]), dx = tx - p.x, dz = tz - p.z, l = Math.hypot(dx, dz);
    if (this.pi >= this.path.length - 1 && l < Math.max(near, 10)) { this.path = []; return 0; }
    let b = this.push(dx / (l || 1), dz / (l || 1));
    const up = nav.y[this.path[Math.min(this.path.length - 1, this.pi + 1)]] - p.y;
    if (up > HULL.step + 1 && p.ground && l < 70) b |= B.JUMP;
    if (up > 40 && !p.ground) b |= B.CROUCH;
    // Stuck: hop, sidestep, then plan again
    if (dist2(p.x, p.z, this.lx, this.lz) > 14) { this.lx = p.x; this.lz = p.z; this.stuck = 0; } else this.stuck += DT;
    if (this.stuck > 0.45) { b |= this.now % 0.5 < 0.1 ? B.JUMP : 0; if (this.stuck > 0.9) { b = this.push(-dz / (l || 1) * this.strafe, dx / (l || 1) * this.strafe) | (this.now % 0.4 < 0.1 ? B.JUMP : 0); } if (this.stuck > 1.5) { this.stuck = 0; this.path = []; this.strafe *= -1; } }
    return b;
  }
  private straight(m: Match, p: { x: number; y: number; z: number }, path: number[], a: number, b: number) {
    const nav = m.nav;
    for (let k = a; k < b; k++) if (Math.abs(nav.y[path[k + 1]] - nav.y[path[k]]) > HULL.step) return false;
    const x = nav.cx(path[b]), z = nav.cz(path[b]), n = Math.ceil(dist2(p.x, p.z, x, z) / 10);
    let py = p.y;
    for (let i = 1; i <= n; i++) { const q = nav.nearest(p.x + ((x - p.x) * i) / n, py, p.z + ((z - p.z) * i) / n, 0); if (q < 0 || Math.abs(nav.y[q] - py) > HULL.step) return false; py = nav.y[q]; }
    return true;
  }
  /** Turns a world direction into the nearest of the eight key combinations. */
  private push(dx: number, dz: number): number {
    if (!dx && !dz) return 0;
    const a = wrap(yawTo(dx, dz) - this.yaw), o = Math.round(a / (Math.PI / 4));
    return [B.FWD, B.FWD | B.LEFT, B.LEFT, B.BACK | B.LEFT, B.BACK][Math.abs(o)] !== undefined
      ? (o >= 0 ? [B.FWD, B.FWD | B.LEFT, B.LEFT, B.BACK | B.LEFT, B.BACK][o] : [B.FWD, B.FWD | B.RIGHT, B.RIGHT, B.BACK | B.RIGHT, B.BACK][-o]) : B.FWD;
  }
  private brake(me: Seat): number { const p = me.ps, s = Math.hypot(p.vx, p.vz); return s > 45 ? this.push(-p.vx / s, -p.vz / s) : 0; }

  /** Finds a nearby place the rival cannot see right now. */
  private findCover(m: Match, me: Seat, from: V3, r: number): number {
    const nav = m.nav, p = me.ps; let best = -1, bs = 1e9;
    for (let i = 0; i < 36; i++) {
      const a = this.rand() * 6.283, d = this.r(40, r), n = nav.nearest(p.x + Math.cos(a) * d, p.y, p.z + Math.sin(a) * d, 1);
      if (n < 0) continue;
      const at = { x: nav.cx(n), y: nav.y[n] + 50, z: nav.cz(n) };
      if (m.world.sees(from, at)) continue;
      const fd = dist3(from, at), s = dist2(p.x, p.z, at.x, at.z) + (fd < 150 ? 200 : 0) + this.r(0, 40) + ([...m.objects.values()].some((o) => o.kind === 'drum' && dist2(o.x, o.z, at.x, at.z) < 120) ? 250 : 0);
      if (s < bs) { bs = s; best = n; }
    }
    return best;
  }
  private setMood(x: Mood, t: number) { this.mood = x; this.moodT = t; this.goal = -1; this.path = []; }

  // ---------- main ----------
  think(m: Match, me: Seat, foe: Seat): Cmd {
    this.now += DT; this.seq++;
    const p = me.ps, w = weaponOf(p);
    let b = 0; this.slotWish = p.slot;
    if (m.phase === 'build') this.build(m, me);
    else if (m.phase === 'live' && p.alive) b = this.fightRound(m, me, foe);
    else if (m.phase === 'over') b = this.now % 1.4 < 0.7 ? B.CROUCH : 0;
    if (m.phase === 'build' && this.plan.length === 0) { const l = this.ahead(m, me); this.look(l.y, l.p, 0.4); }
    // Unsteady hands: smooth noise that grows while moving fast or under fire
    const s = this.skill, k = Math.exp(-DT * 3.2), g = s.shake * (1 + Math.hypot(p.vx, p.vz) / 400 + (this.now - this.hurtAt < 0.4 ? 0.8 : 0));
    this.nx = this.nx * k + (this.rand() + this.rand() - 1) * g * 0.6; this.ny = this.ny * k + (this.rand() + this.rand() - 1) * g * 0.45;
    void w;
    return { s: this.seq, b, y: wrap(this.yaw + this.nx - p.punchY * s.recoil), p: clamp(this.pitch + this.ny - p.punchP * s.recoil, -1.5, 1.5), v: m.tick, w: this.slotWish };
  }

  private ahead(m: Match, me: Seat) {
    const p = me.ps, nav = m.nav;
    const i = Math.min(this.path.length - 1, this.pi + 14);
    if (i >= 0) { const x = nav.cx(this.path[i]), z = nav.cz(this.path[i]); if (dist2(x, z, p.x, p.z) > 25) return { y: yawTo(x - p.x, z - p.z), p: clamp(pitchTo(x - p.x, nav.y[this.path[i]] - p.y, z - p.z), -0.4, 0.4) }; }
    return { y: this.yaw, p: 0 };
  }

  private fightRound(m: Match, me: Seat, only: Seat): number {
    const foe = this.choose(m, me, only);
    const p = me.ps, sk = this.skill, w = weaponOf(p), st = STYLE[w.id];
    this.sense(m, me, foe);
    this.moodT -= DT; this.gadT -= DT; this.jumpT -= DT; this.slideT -= DT; this.rest -= DT;
    const eye = eyePos(p), k = this.known, fresh = k ? this.now - k.t : 99, dist = k ? dist3(k, p) : 9999;
    const inZone = m.inZone(p), low = p.hp < 42, empty = w.mag > 0 && p.ammo[p.slot] === 0;
    let b = 0;

    // --- decide ---
    const urgent = m.zoneOpen && (m.zone[foe.team] > 1.2 || m.left < 22);
    if (this.visible) {
      const losing = low && foe.ps.hp > p.hp + 25;
      if (this.mood !== 'cover' && this.mood !== 'fight') this.setMood('fight', 9);
      if (this.mood === 'fight' && (losing || (empty && dist > 260)) && this.rand() < sk.sense * 0.05) { const c = this.findCover(m, me, { x: k!.x, y: k!.y + 60, z: k!.z }, 320); if (c >= 0) { this.setMood('cover', 2.2); this.goal = c; } }
    } else if (this.mood === 'fight' && fresh > 0.5) {
      if (k && (low || p.ammo[p.slot] < w.mag * 0.4) && this.rand() < sk.sense) { const c = this.findCover(m, me, { x: k.x, y: k.y + 60, z: k.z }, 280); this.setMood('cover', 2); this.goal = c; }
      else if (this.rand() < 0.4 * sk.sense) this.setMood('hold', this.r(1, 2.4)); else this.setMood('hunt', 6);
    }
    // Two in the zone are enough. The others keep watch around it, unless time is nearly up
    const held = m.sizes[me.team] > 2 && m.left > 8 && m.seats.filter((s) => s !== me && s.team === me.team && m.inZone(s.ps)).length >= 2;
    if (!this.visible && m.zoneOpen && !held && this.mood !== 'zone' && this.mood !== 'cover' && (urgent || this.moodT <= 0)) this.setMood('zone', 6);
    // A new sound: listen and hold an angle, go around, or push
    if (this.heard && k) {
      this.heard = false;
      if (!this.visible && !m.zoneOpen && this.mood !== 'cover' && dist > 260) {
        const roll = this.rand();
        if (roll < 0.55 * sk.sense) this.setMood('hold', this.r(2, 5.5));
        else if (roll < 0.85 * sk.sense) { this.avoid = { x: k.x, z: k.z, t: this.now + 6 }; this.setMood('hunt', 7); }
        else this.setMood('hunt', 6);
      }
    }
    if (this.moodT <= 0 && !this.visible) {
      if (this.mood === 'cover') this.setMood(this.rand() < 0.5 ? 'hold' : 'hunt', this.r(1.2, 3));
      else if (this.mood === 'hold') this.setMood(m.zoneOpen && !held ? 'zone' : 'hunt', 7);
      else this.setMood(this.rand() < 0.22 * sk.sense ? 'hold' : 'hunt', this.r(3, 6));
    }

    // --- pick a weapon ---
    this.slotWish = this.pickSlot(me, dist);
    if (p.reloadT <= 0 && w.mag > 0 && p.ammo[p.slot] < w.mag * (this.visible ? 0 : fresh > 2.5 ? 0.75 : 0.35) && p.reserve[p.slot] > 0 && (!this.visible || dist > 350)) b |= B.RELOAD & (this.now % 0.3 < 0.05 ? 0xffff : 0);

    // --- aim ---
    let shoot = false, onTarget = 99; let drum: V3 | null = null;
    const seen = this.track[0];
    if (this.visible && seen) {
      // Works from what it saw a moment ago, carried forward by the speed it saw
      const lead = sk.react * (0.55 + 0.4 * sk.sense), flight = w.id === 'ricochet' ? dist / (w.disc ?? DISC).speed : 0;
      const tx = seen.x + seen.vx * (lead + flight), tz = seen.z + seen.vz * (lead + flight);
      const headish = this.headOnly || (w.id === 'revolver' || w.id === 'carbine' || w.id === 'pistol' ? this.aimHead : w.id === 'longrifle' ? this.aimHead && sk.sense > 0.9 : false);
      const ty = seen.y + (headish ? 64 - 19 * seen.duck : 44 - 16 * seen.duck);
      const yaw = yawTo(tx - p.x, tz - p.z), pitch = pitchTo(tx - p.x, ty - eye.y, tz - p.z);
      this.look(yaw, pitch, 1);
      onTarget = Math.hypot(wrap(yaw - this.yaw - this.nx) * Math.cos(pitch), pitch - this.pitch - this.ny) * Math.max(dist, 40);
      const spreadR = Math.tan(currentSpread(p)) * dist, size = headish ? 9 : 13;
      shoot = onTarget < size * (w.pellets > 1 ? 2.2 : 1.5) && (w.pellets > 1 ? dist < 420 : spreadR < size * (w.auto ? 3 : 1.8) || dist < 140);
      if (w.id === 'blade') shoot = dist < 78;
      if (w.aimMove !== undefined) {
        // Up close there is no time to raise the sights. Worse players raise them too late or not at all
        const near = w.id === 'shotgun' ? 230 : w.id === 'longrifle' ? 90 : w.id === 'carbine' || w.id === 'revolver' ? 90 : 150;
        if (dist > near * (1.5 - 0.5 * sk.sense)) { b |= B.ALT; shoot = shoot && p.scope > (w.id === 'longrifle' ? 0.99 : 0.8); }
      } else if (w.zoom && w.id !== 'longrifle') { if (dist > (st.still ? 380 : 520)) b |= B.ALT; }
      else if (w.zoom) { if (dist > 200) b |= B.ALT; shoot = shoot && (p.scope >= 1 || dist < 90); }
    } else if (k && fresh < 1.1 && sk.sense > 0.5 && w.id !== 'blade' && w.id !== 'ricochet' && p.ammo[p.slot] > 0 && (drum = this.drumBy(m, p, eye, k))) {
      const yaw = yawTo(drum.x - p.x, drum.z - p.z), pitch = pitchTo(drum.x - p.x, drum.y - eye.y, drum.z - p.z);
      this.look(yaw, pitch, 0.9); shoot = Math.hypot(wrap(yaw - this.yaw), pitch - this.pitch) * dist < 12;
    } else if (k && fresh < 5 && (fresh < 2.5 || dist < 500)) {
      this.look(yawTo(k.x - p.x, k.z - p.z), pitchTo(k.x - p.x, k.y + 56 - eye.y, k.z - p.z), 0.75);
      if (w.zoom && (this.mood === 'hold' || (w.aimMove !== undefined && fresh < 1.2 && dist > 150 && sk.sense > 0.5))) b |= B.ALT;
      // Shoot through a crate, or clear a wall the rival is hiding behind
      if (fresh < 1.4 && k.sure >= 0.85 && sk.sense > 0.5 && p.ammo[p.slot] > w.mag * 0.4) {
        const t = m.world.trace(eye.x, eye.y, eye.z, k.x, k.y + 40, k.z, 0, 0, scratch);
        const o = t.brush?.obj ? m.objects.get(t.brush.obj) : undefined;
        if (o && OBJECTS[o.kind].pen <= w.pen && dist < 700) shoot = this.rand() < 0.5;
      }
    } else {
      // Look where it is going, and check the sides now and then
      const a = this.ahead(m, me);
      this.glanceT -= DT;
      if (this.glanceT <= 0) { this.glanceT = this.r(0.8, 2.2); this.glance = this.rand() < 0.4 * sk.sense ? this.r(-1.1, 1.1) : 0; }
      if (this.mood === 'hold') { const e = m.map.zone; a.y = k ? yawTo(k.x - p.x, k.z - p.z) : yawTo(e.x - p.x + 0.1, e.z - p.z); this.glance *= 0.98; }
      this.look(a.y + (this.glanceT < 0.45 ? this.glance : 0), a.p, 0.55);
    }

    // --- trigger ---
    if (shoot && p.reloadT > 0 && w.shellReload && p.ammo[p.slot] > 0) b |= this.now % 0.2 < 0.03 ? B.FIRE : 0;
    if (w.auto) {
      if (shoot && this.rest <= 0) { b |= B.FIRE; this.burst += DT / w.interval; if (st.still && dist > 320 && this.burst > st.burst + this.styleBias * 6) { this.rest = this.r(0.16, 0.3); this.burst = 0; } }
      else if (!shoot) this.burst = Math.max(0, this.burst - DT * 12);
    } else if (shoot && p.next <= 0 && p.drawT <= 0 && this.rest <= 0) { if (!(p.prev & B.FIRE)) { b |= B.FIRE; this.rest = w.id === 'pistol' ? this.r(0.02, 0.1) * (2 - sk.sense) : 0; } }

    // --- move ---
    const nav = m.nav;
    if (this.mood === 'fight' && k) {
      const wantNear = st.near, wantFar = Math.max(st.far, 60);
      this.strafeT -= DT;
      if (this.strafeT <= 0) { this.strafe = this.rand() < 0.72 ? -this.strafe : this.strafe; this.strafeT = this.r(0.22, 0.62) * (1.5 - sk.move * 0.5); }
      const dx = (k.x - p.x) / (dist || 1), dz = (k.z - p.z) / (dist || 1);
      const about = p.next < 0.16 && shoot; // about to shoot
      const dug = this.visible && this.covered && sk.sense > 0.5 && w.id !== 'shotgun' && w.id !== 'blade' && dist > 200 && !urgent; // good cover: keep it
      if (dug) b |= this.brake(me);
      else if (st.still && dist > 170 && (about || (w.auto && this.burst > 0 && shoot))) { b |= this.brake(me); if (w.auto && this.burst > 2 && dist > 450 && this.rand() < 0.7) b |= B.CROUCH; }
      else if (dist > wantFar || !this.visible) b |= this.walk(m, me, nav.nearest(k.x, k.y, k.z), 40) | (dist > wantFar + 250 && !this.visible ? B.SPRINT : 0);
      else {
        const in_ = dist < wantNear ? -0.8 : dist > (wantNear + wantFar) / 2 ? 0.45 : 0;
        let mx = -dz * this.strafe + dx * in_, mz = dx * this.strafe + dz * in_; const l = Math.hypot(mx, mz); mx /= l; mz /= l;
        const q = nav.nearest(p.x + mx * 44, p.y, p.z + mz * 44, 1);
        if (q < 0 || Math.abs(nav.y[q] - p.y) > 40 || !m.world.free(p.x + mx * 20, p.y + 19, p.z + mz * 20, 16, 50)) { this.strafe *= -1; this.strafeT = 0.35; }
        if (this.rand() < sk.move * 1.4 || sk.move > 0.7) b |= this.push(mx, mz);
        if (!st.still && sk.move > 0.5 && this.jumpT <= 0 && this.rand() < 0.012 * sk.move) { if (!MOVE.aiming) b |= B.JUMP; this.jumpT = 1.6; }
        if (sk.move > 0.5 && this.now - this.hurtAt < 0.15 && this.rand() < 0.03) this.slideT = 0.25;
      }
      if (w.id === 'shotgun' && dist > 230 && dist < 420 && p.slideCd <= 0 && sk.move > 0.6) { b |= B.SPRINT; if (Math.hypot(p.vx, p.vz) > 245 && this.rand() < 0.08) this.slideT = 0.5; }
    } else if (this.mood === 'cover') {
      if (this.goal < 0) this.setMood('hunt', 3);
      else { b |= this.walk(m, me, this.goal, 12) | B.SPRINT; if (!this.path.length) { b |= p.ammo[p.slot] < w.mag ? (this.now % 0.3 < 0.05 ? B.RELOAD : 0) : 0; if (k && fresh > 1.2 && p.reloadT <= 0) this.setMood('hold', 1.6); } }
    } else if (this.mood === 'hold') {
      this.peekT -= DT;
      if (this.peekT <= 0) { this.peekT = this.r(0.5, 1.3); this.strafe *= -1; }
      if (k && fresh < 6 && this.peekT < 0.22) b |= this.push(-(k.z - p.z) / dist * this.strafe, (k.x - p.x) / dist * this.strafe); else { b |= this.brake(me); if (this.styleBias > 0.1) b |= B.CROUCH; }
    } else {
      let goal = this.goal;
      // Opening: most rounds start by taking a position and watching before moving on
      if (this.opening < 0.62 * sk.sense + 0.1 && this.mood === 'hunt' && !k && m.phase === 'live') {
        if (this.post < 0 && this.rand() < sk.sense * 0.7) this.post = this.nest(m, me);
        if (this.post < 0) { const c = m.nav.crit, sg = me.team ? 1 : -1; for (let i = 0; i < 20 && this.post < 0; i++) { const n = c[Math.floor(this.rand() * c.length)], x = m.nav.cx(n) * sg; if (x > m.map.hx * 0.16 && x < m.map.hx * 0.72) this.post = n; } }
        goal = this.post; if (goal < 0 || dist2(m.nav.cx(goal), m.nav.cz(goal), p.x, p.z) < 40) { this.opening = 1; this.post = -1; this.setMood('hold', this.r(2.5, 7)); return b; }
      } else      if (this.mood === 'zone') { const z = m.map.zone; const n = m.sizes[me.team], a = me.id * 2.4; goal = n > 1 ? nav.nearest(z.x + Math.cos(a) * 58, z.y, z.z + Math.sin(a) * 58) : nav.nearest(z.x + this.strafe * 34, z.y, z.z + this.strafe * 20); }
      else if (k && fresh < 7) goal = nav.nearest(k.x, k.y, k.z);
      else if (goal < 0 || !this.path.length) goal = this.patrol(m, me);
      if (this.mood === 'zone' && inZone) { this.peekT -= DT; if (this.peekT <= 0) { this.peekT = this.r(0.6, 1.6); this.glance = this.r(-2.5, 2.5); this.glanceT = 0.44; this.strafe *= -1; } b |= this.brake(me) | (sk.sense > 0.5 ? B.CROUCH : 0); }
      else {
        b |= this.walk(m, me, goal, 30);
        const close = k !== null && fresh < 5 && dist < 520;
        const ownHalf = (me.team ? 1 : -1) * p.x > m.map.hx * 0.22;
        if (urgent || (!close && (ownHalf || sk.sense < 0.4 || this.styleBias > 0.12))) b |= B.SPRINT;
        else if (sk.sense > 0.8 && dist < 300 && fresh < 2.5) b |= B.CROUCH;
        else if (sk.sense > 0.5 && close && !m.zoneOpen) b |= B.WALK; // quiet approach
        // Long clear run: slide or hop for speed
        if (sk.move > 0.7 && !close && this.path.length - this.pi > 16 && p.slideCd <= 0 && Math.hypot(p.vx, p.vz) > 270 && this.rand() < 0.02) this.slideT = 0.55;
      }
    }
    if (this.slideT > 0) b |= B.CROUCH;

    b |= this.leaning(m, p, k, dist, fresh);
    if (b & (B.LEANL | B.LEANR | B.ALT)) b &= ~B.SPRINT;

    // --- kit ---
    b |= this.kit(m, me, foe, eye, k, fresh, dist, low);
    this.lastHp = p.hp;
    return b;
  }

  /** Leans toward the side that opens a line to the rival, and stays there while it fights from it. */
  private leaning(m: Match, p: Seat['ps'], k: V3 | null, dist: number, fresh: number): number {
    if (!MOVE.lean || !k || fresh > 4 || dist < 130 || !p.ground || p.slideT > 0 || this.skill.sense < 0.5) { this.leanSide = 0; return 0; }
    if ((this.leanT -= DT) <= 0) {
      this.leanT = this.r(0.25, 0.5); const at = { x: k.x, y: k.y + 50, z: k.z }, open = (lean: number) => m.world.sees(eyePos({ ...p, lean }), at);
      if (open(0)) { if (!this.visible || this.mood === 'fight') this.leanSide = 0; }
      else { const l = open(-1), r = open(1); this.leanSide = l && r ? this.leanSide || (this.rand() < 0.5 ? 1 : -1) : l ? -1 : r ? 1 : 0; }
    }
    return this.leanSide ? (this.leanSide > 0 ? B.LEANR : B.LEANL) : 0;
  }
  private leanSide = 0; private leanT = 0;

  private patrol(m: Match, me: Seat): number {
    const c = m.nav.crit, sg = me.team ? -1 : 1;
    for (let i = 0; i < 12; i++) { const n = c[Math.floor(this.rand() * c.length)]; const x = m.nav.cx(n) * sg; if (x > (this.now % 60 < 30 ? -0.13 : -0.4) * m.map.hx && x < m.map.hx * 0.8 && dist2(m.nav.cx(n), m.nav.cz(n), me.ps.x, me.ps.z) > 180) return n; }
    return m.nav.start[1 - me.team];
  }

  private pickSlot(me: Seat, dist: number): number {
    const p = me.ps, has = (i: number) => p.ammo[i] > 0, any = (i: number) => p.ammo[i] + p.reserve[i] > 0;
    if (p.reloadT > 0 && !this.visible) return p.slot;
    const pr = p.weapons[0], fits = (i: number) => dist <= STYLE[p.weapons[i]].far * 1.4;
    if (this.visible) {
      if (dist < 60 && !has(0) && !has(1)) return 2;
      if (pr === 'longrifle' && dist < 230 && has(1)) return 1;
      if (pr === 'shotgun' && dist > 480 && has(1)) return 1;
      if (p.slot === 1 && has(1) && !fits(0)) return 1;
      if (p.slot === 0 && !has(0) && has(1) && dist < 600) return 1; // faster than reloading
      if (p.slot === 1 && has(1) && this.now - this.saw < 1.5) return 1;
    }
    if (any(0)) return 0;
    return any(1) ? 1 : 2;
  }

  /** Gadgets and abilities. Holding a key for a few ticks then letting go uses it. */
  private kit(m: Match, me: Seat, foe: Seat, eye: V3, k: { x: number; y: number; z: number; sure: number } | null, fresh: number, dist: number, low: boolean): number {
    const p = me.ps, keys = [B.G1, B.G2, B.ABILITY];
    if (this.held > 0) {
      this.held--;
      return this.held > 0 ? this.key : 0;
    }
    if (this.gadT > 0) return 0;
    this.gadT = 0.15;
    if (this.rand() > this.skill.gadgets) return 0;
    const hurt = this.now - this.hurtAt < 0.5;
    const press = (i: number, wait: number) => { this.key = keys[i]; this.held = 5; this.gadT = wait; };
    const wall = k ? m.world.trace(eye.x, eye.y, eye.z, k.x, k.y + 40, k.z, 0, 0, scratch).brush : null, behind = wall?.obj ? m.objects.get(wall.obj) : undefined;
    const off = k ? Math.abs(wrap(yawTo(k.x - p.x, k.z - p.z) - this.yaw)) : 9;
    for (let i = 0; i < 2; i++) {
      if (p.gadN[i] <= 0 || p.gadCd[i] > 0) continue;
      const g = p.gad[i];
      if (g === 'wall' && this.visible && hurt && off < 0.4 && dist > 170 && (low || p.reloadT > 0)) { press(i, 2); return this.key; }
      if (g === 'smoke' && k && off < 0.5 && ((hurt && low) || (this.mood === 'zone' && !this.visible && fresh < 5 && dist > 300) || (this.visible && foe.load.primary === 'longrifle' && dist > 500))) { press(i, 5); return this.key; }
      if (g === 'breach' && behind && fresh < 3 && off < 0.25 && dist2(p.x, p.z, behind.x, behind.z) > 150 && dist < 650) { press(i, 4); return this.key; }
      if (g === 'phase' && behind && behind.phase === 0 && fresh < 2 && off < 0.12 && dist < 700) { press(i, 3); return this.key; }
      if (g === 'decoy' && k && !this.visible && fresh < 5 && dist < 700 && dist > 180) { press(i, 8); return this.key; }
      if (g === 'sensor' && !this.visible && (this.mood === 'hold' || this.mood === 'zone')) { press(i, 9); return this.key; }
      if (g === 'beacon') {
        const b = m.mine(me, 'beacon');
        if (!b ? this.mood === 'hunt' && p.ground && fresh < 6 && dist < 650 && !this.visible : low && hurt && dist2(p.x, p.z, b.x, b.z) > 220 && !m.world.sees({ x: b.x, y: b.y + 50, z: b.z }, { x: foe.ps.x, y: foe.ps.y + 60, z: foe.ps.z })) { press(i, 2); return this.key; }
      }
      if (g === 'gravity' && this.visible && dist < 480 && dist > 200 && STYLE[p.weapons[p.slot]].still) { press(i, 6); return this.key; }
      if (g === 'scanner' && !this.visible && (m.ents.some((e) => m.seats[e.o].team !== me.team && (e.k === 'sensor' || e.k === 'decoy' || e.k === 'double' || e.k === 'beacon')) || (this.mood === 'zone' && this.rand() < 0.05))) { press(i, 6); return this.key; }
      if (g === 'pad' && this.mood === 'hunt' && p.ground && fresh > 6 && this.path.length - this.pi > 24 && this.rand() < 0.1) { press(i, 10); return this.key; }
    }
    if (p.ult >= RULES.ultRounds) {
      const go = { vex: this.visible && dist > 140 && dist < 650, mason: this.visible && hurt && off < 0.6, iris: !this.visible && fresh > 1.5, haze: k !== null && off < 0.5 && dist > 220 && dist < 600 && fresh < 3, wisp: k !== null && !this.visible && fresh < 5 && dist < 800 }[me.char];
      if (go) { this.key = B.ULT; this.held = 3; this.gadT = 1; return this.key; }
    }
    const ab = CHARACTERS[me.char].ability.id;
    const dbl = ab === 'swap' ? m.mine(me, 'double') : undefined;
    if (p.abN > 0 || dbl) {
      if (ab === 'dash' && ((this.visible && hurt && low) || (this.visible && p.weapons[0] === 'shotgun' && dist > 180 && dist < 420))) { press(2, 1.5); return this.key; }
      if (ab === 'fabricate' && k && off < 0.5 && ((hurt && dist > 170) || (this.mood === 'zone' && fresh < 4 && this.rand() < 0.1))) { press(2, 3); return this.key; }
      if (ab === 'pulse' && !this.visible && ((k && fresh < 5 && fresh > 0.8) || this.mood === 'zone' || (this.mood === 'hunt' && this.rand() < 0.03))) { press(2, 5); return this.key; }
      if (ab === 'veil' && k && off < 0.5 && ((hurt && low) || (this.mood === 'zone' && !this.visible && dist > 250))) { press(2, 5); return this.key; }
      if (ab === 'swap') { if (!dbl) { if (k && fresh < 4 && dist > 200 && dist < 750) { press(2, 1.2); return this.key; } } else if (dbl.clock > 1 && ((hurt && low) || (dbl.clock > 2 && dist2(dbl.x, dbl.z, k?.x ?? 0, k?.z ?? 0) < 300 && !this.visible))) { press(2, 6); return this.key; } }
    }
    return 0;
  }
  private key = 0; private opening = 1; private heard = false; private avoid: { x: number; z: number; t: number } | null = null; private post = -1;
}
import { newTrace } from './world.ts';
const scratch = newTrace();
void CELL;
