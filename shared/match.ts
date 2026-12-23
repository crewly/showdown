// The referee. It owns the real state of a match and never trusts a client. The same class runs in the
// Node server for online matches and inside the browser for matches against a bot.
import { DEFAULT_BUILD, DT, helped, HULL, MOVE, RULES, shareOf, TICK, type Sizes } from './config.ts';
import { CHARACTERS, CHAR_IDS, type CharId } from './characters.ts';
import { BREACH_R, GADGETS, GRAV_R, SENSOR_R, SMOKE_R, type GadgetId } from './gadgets.ts';
import { hitBody, sphere, type Part } from './hit.ts';
import { worldFor, type MapDef } from './maps.ts';
import { arenaFor, spawnAt } from './maps-large.ts';
import { clamp, dirFrom, dist3, lerp, DEG, rng, wrap, type V3 } from './math.ts';
import { Nav } from './nav.ts';
import { brushesFor, BUILD_KINDS, DRUM, OBJECTS, type ObjKind, type Placed } from './objects.ts';
import { checkPlacement, type PlaceCtx } from './placement.ts';
import { applyKick, B, currentSpread, eyeOf, eyePos, hullH, newOut, newPlayer, shotDir, stepPlayer, weaponOf, type Cmd, type Field, type PState, type StepEnv, ultOn } from './player.ts';
import { actOf, heldAct, MOTION_TIME, motionOf, type ActId, type Out } from './motions.ts';
import { packRival, VERSION } from './protocol.ts';
import type { ClientMsg, EntKind, EntNet, Ev, Loadout, Phase, Rival, SeatInfo, ServerMsg } from './protocol.ts';
import { validWorn } from './skins.ts';
import { DISC, falloff, PRIMARIES, SIDEARMS, WEAPONS, type WeaponDef, type WeaponId } from './weapons.ts';
import { applyMove, fitted, STOCK_FITS, validFit, type Fit } from './attachments.ts';
import { bulletFilter, newTrace, World, type Brush } from './world.ts';

export interface Ent {
  id: number; k: EntKind; o: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number;
  t: number; st: number; gad?: GadgetId; ps?: PState; dmg?: number; bounces?: number; maxBounces?: number; clock: number;
}
export interface Seat {
  id: number; team: number; name: string; char: CharId; load: Loadout; ps: PState; queue: Cmd[]; credit: number; ack: number; ev: Ev[];
  hist: { k: number; x: number; y: number; z: number; duck: number; lean: number; yaw: number }[];
  score: number; // rounds won by this player's team, the same for everyone on it
  budget: number; kept: number; ready: boolean; again: boolean; online: boolean; brain: Brain | null;
  send: (m: ServerMsg) => void; revealed: number; jammed: number; teleAt: number; placeCredit: number; burnt: number;
  stats: { shots: number; hits: number; damage: number; heads: number; kills: number; down: number };
}
const noStats = (): Seat['stats'] => ({ shots: 0, hits: 0, damage: 0, heads: 0, kills: 0, down: 0 });
/** For seats that nobody listens to, such as bots. The referee then skips working out what they could see. */
export const NOBODY = () => {};
export interface Brain { think(m: Match, me: Seat, foe: Seat): Cmd; hear(x: number, y: number, z: number): void; hurt(x: number, z: number): void; phase(m: Match, me: Seat): void }
export interface MatchOpts { map: string; sizes?: Sizes; // players on each team
  rounds: number; build?: number; seed?: number; code?: string; snapEvery?: number; tunable?: boolean; onDone?: (win: number) => void }

export const DEFAULT_LOADOUT: Loadout = { primary: 'carbine', side: 'revolver', gad: ['wall', 'smoke'] };
const tr = newTrace(), tr2 = newTrace();
const n2 = (v: number) => Math.round(v * 100) / 100;

export function validLoadout(l: unknown): Loadout | null {
  const a = l as Loadout;
  if (!a || !PRIMARIES.includes(a.primary) || !SIDEARMS.includes(a.side) || !Array.isArray(a.gad) || a.gad.length !== 2) return null;
  if (!a.gad.every((g) => typeof g === 'string' && Object.hasOwn(GADGETS, g)) || a.gad[0] === a.gad[1]) return null;
  if (a.fit !== undefined && (typeof a.fit !== 'object' || !a.fit)) return null;
  const f = a.fit ?? STOCK_FITS, primary = validFit(a.primary, f.primary), side = validFit(a.side, f.side);
  if (!primary || !side) return null;
  return { primary: a.primary, side: a.side, gad: [a.gad[0], a.gad[1]], fit: { primary, side }, skins: validWorn(a.skins) };
}

export class Match {
  map: MapDef; world: World; nav: Nav; seats: Seat[] = []; objects = new Map<number, Placed>(); ents: Ent[] = [];
  tick = 0; phase: Phase = 'wait'; left = 0; round = 0; zone: [number, number] = [0, 0]; zoneOpen = false; over = 0;
  fields: Field[] = []; rand: () => number; log: ((s: string) => void) | null = null; history: { win: number; why: string; time: number }[] = [];
  private blasts: { at: number; o: Placed; by: Seat | null }[] = [];
  get sizes(): Sizes { return this.opts.sizes ?? [1, 1]; }
  /** Bots share the slow thinking, such as finding a way or trying out a piece: in team matches one of them gets a turn per tick. */
  turn() { return this.sizes[0] + this.sizes[1] < 3 || this.turns-- > 0; }
  private turns = 1; private nextId = 1; private brushes = new Map<number, Brush[]>();

  constructor(public opts: MatchOpts) {
    this.map = arenaFor(opts.map, this.sizes); this.world = worldFor(this.map); this.nav = new Nav(this.map, this.world);
    this.rand = rng(opts.seed ?? Math.floor(Math.random() * 2 ** 31));
  }

  join(name: string, char: CharId, send: (m: ServerMsg) => void, brain: Brain | null = null, load: Loadout = DEFAULT_LOADOUT, team = this.emptier()): Seat {
    const id = this.seats.length;
    if (!CHAR_IDS.includes(char)) char = 'vex';
    const s: Seat = {
      ult: 0, ultAt: 0, seen: [], touch: false, watch: -1, held: 0,
      id, team, name: String(name).slice(0, 16) || 'Player', char, load, ps: newPlayer(char, load.primary, load.side, load.gad, load.fit), queue: [], credit: 0, ack: 0, ev: [], hist: [], score: 0, budget: 0, kept: 0,
      ready: false, again: false, online: true, brain, send, revealed: 0, jammed: 0, teleAt: 0, placeCredit: 5, burnt: 0, stats: noStats(),
    };
    this.seats.push(s);
    this.spawn(s);
    return s;
  }
  // ---------- teams ----------
  team(t: number) { return this.seats.filter((s) => s.team === t); }
  /** Everyone on the other side. */
  foes(s: Seat) { return this.seats.filter((o) => o.team !== s.team); }
  get complete() { return this.seats.length >= this.sizes[0] + this.sizes[1]; }
  hasRoom(t: number) { return this.team(t).length < this.sizes[t]; }
  /** The team a newcomer joins: the one with fewer players, as long as it has room. */
  private emptier() { const [a, b] = [0, 1].map((t) => this.team(t).length); return !this.hasRoom(0) ? 1 : !this.hasRoom(1) ? 0 : b < a ? 1 : 0; }
  /** Somebody left before the match began. */
  drop(s: Seat) { if (this.phase !== 'wait') return; this.seats = this.seats.filter((o) => o !== s); this.seats.forEach((o, i) => { o.id = i; this.spawn(o); }); for (const o of this.seats) this.sendFull(o); }
  /** Another player takes over a seat, in the middle of a match too. Their own fighter and weapons come with the next round. */
  replace(s: Seat, by: { name: string; char?: CharId; load?: Loadout; brain: Brain | null; send: Seat['send'] }) {
    s.name = String(by.name).slice(0, 16) || 'Player'; s.brain = by.brain; s.send = by.send; s.queue = []; s.ack = 0; s.online = true; s.ev = []; s.ready = s.again = false;
    if (by.load) s.load = by.load; if (by.char && CHAR_IDS.includes(by.char)) s.next = by.char;
  }
  begin() { this.round = 0; this.overtime = false; for (const s of this.seats) { s.score = 0; s.ult = 0; s.again = false; s.stats = noStats(); } this.clearAll(); this.nextRound(); }
  info(): SeatInfo[] { return this.seats.map((s) => ({ team: s.team, kills: s.stats.kills, down: s.stats.down, dealt: s.stats.damage, name: s.name, char: s.char, bot: !!s.brain, score: s.score, budget: s.budget, ready: s.ready, online: s.online, again: s.again, cap: this.cap(s), touch: s.touch, skins: s.load.skins })); }
  /** How many placed objects this player may keep. */
  /** Pieces a player may have. Whoever caught up on score keeps the extra one they already own. */
  cap(s: Seat) { return Math.max(shareOf(this.sizes[s.team]).pieces + (this.behind(s) ? 1 : 0), s.kept); }
  /** Does this player get the help for a team that is behind? In a big team only the first two do. */
  private behind(s: Seat) { const f = this.seats.find((o) => o.team !== s.team), n = this.sizes[s.team]; return !!f && s.score < f.score && (n < 3 || this.team(s.team).indexOf(s) < helped(n)); }
  sendFull(s: Seat) { s.ev = []; s.send({ t: 'full', v: VERSION, you: s.id, sizes: this.sizes, map: this.map.id, rounds: this.opts.rounds, build: this.every, round: this.round, ot: this.overtime, objects: [...this.objects.values()], move: { ...MOVE }, seats: this.info(), code: this.opts.code ?? '', snapEvery: this.opts.snapEvery ?? 1 }); }
  seatsChanged() { for (const s of this.seats) s.send({ t: 'seats', seats: this.info(), round: this.round, ot: this.overtime }); }
  /** The rival that matters most to this player: the nearest one alive. With one on each side, always the same one. */
  foe(s: Seat): Seat | undefined {
    let best: Seat | undefined, bd = Infinity;
    for (const o of this.seats) if (o.team !== s.team) { const d = dist3(o.ps, s.ps) + (o.ps.alive ? 0 : 1e6); if (d < bd) { bd = d; best = o; } }
    return best;
  }

  // ---------- messages ----------
  message(s: Seat, m: ClientMsg) {
    switch (m?.t) {
      case 'c': {
        if (!Array.isArray(m.c)) return;
        for (const c of m.c.slice(0, 32)) {
          if (!c || ![c.s, c.b, c.y, c.p, c.v, c.w].every(Number.isFinite)) continue;
          const last = s.queue.length ? s.queue[s.queue.length - 1].s : s.ack;
          if (c.s > last && s.queue.length < 64) s.queue.push({ s: c.s, b: c.b | 0, y: c.y, p: clamp(c.p, -1.55, 1.55), v: c.v, w: c.w | 0 });
        }
        return;
      }
      case 'place': this.place(s, m.kind, m.x, m.y, m.z, m.rot); return;
      case 'sell': this.sell(s, m.id); return;
      case 'load': {
        const l = validLoadout(m.l);
        if (l) { s.load = m.l.skins ? l : { ...l, skins: s.load.skins }; // a new loadout without skins keeps the old ones
          if (this.phase === 'build' || this.phase === 'count') this.equip(s); }
        return;
      }
      case 'ready': if (this.phase === 'build') { s.ready = !s.ready; this.seatsChanged(); if (this.complete && this.seats.every((a) => a.ready)) this.left = Math.min(this.left, 0.5); } return;
      case 'char': if ((this.phase === 'done' || this.phase === 'wait') && CHAR_IDS.includes(m.char)) { s.char = m.char; this.seatsChanged(); } return;
      case 'again': if (this.phase === 'done') { s.again = true; for (const o of this.seats) if (o.brain) o.again = true; if (this.seats.every((a) => a.again)) this.begin(); else this.seatsChanged(); } return;
      case 'team': if (this.phase === 'wait' && this.hasRoom(1 - s.team)) { s.team = 1 - s.team; this.spawn(s); for (const o of this.seats) this.sendFull(o); } return;
      case 'ping': s.send({ t: 'pong', c: m.c }); return;
      case 'tune': if (this.opts.tunable && m.move && typeof m.move === 'object') applyMove(m.move); return;
    }
  }

  // ---------- building ----------
  placeCtx(s: Seat, building: boolean): PlaceCtx {
    return { map: this.map, world: this.world, nav: this.nav, owner: s.id, side: s.team, from: s.ps, players: this.seats.filter((a) => a.ps.alive).map((a) => a.ps), keepClear: this.keepClear(), building };
  }
  keepClear() { return this.ents.filter((e) => e.k === 'beacon' || e.k === 'pad' || e.k === 'double').map((e) => ({ x: e.x, y: e.y, z: e.z, r: 34 })); }
  countOf(id: number) { let n = 0; for (const o of this.objects.values()) if (o.owner === id && !o.until) n++; return n; }

  /** What this player's standing pieces cost together. */
  worth(id: number) { let n = 0; for (const o of this.objects.values()) if (o.owner === id) n += OBJECTS[o.kind].cost; return n; }

  place(s: Seat, kind: ObjKind, x: number, y: number, z: number, rot: number): boolean {
    if (this.phase !== 'build') { this.deny(s, 'Building is over'); return false; }
    if (s.placeCredit < 1) { this.deny(s, 'Slow down'); return false; }
    s.placeCredit--;
    if (typeof kind !== 'string' || !BUILD_KINDS.includes(kind)) { this.deny(s, 'Invalid request'); return false; }
    if (s.budget < OBJECTS[kind].cost) { this.deny(s, 'Not enough budget'); return false; }
    if (this.countOf(s.id) >= this.cap(s)) { this.deny(s, `Limit of ${this.cap(s)} objects reached`); return false; }
    const most = OBJECTS[kind].most;
    if (most && [...this.objects.values()].filter((o) => o.owner === s.id && o.kind === kind).length >= most) { this.deny(s, `Only ${most} of these`); return false; }
    const r = checkPlacement({ kind, x, y, z, rot }, this.placeCtx(s, true));
    if (!r.ok) { this.deny(s, r.why); return false; }
    s.budget -= OBJECTS[kind].cost;
    this.addObject(r.obj);
    this.act(s, 'build');
    this.seatsChanged();
    return true;
  }
  private sell(s: Seat, id: number) {
    const o = this.objects.get(id);
    if (this.phase !== 'build' || !o || o.owner !== s.id) return;
    s.budget += OBJECTS[o.kind].cost;
    this.removeObject(id, false); this.seatsChanged();
  }
  private denied = 0;
  private deny(s: Seat, why: string) { this.denied++; s.ev.push({ k: 'deny', why }); }

  addObject(o: Placed) {
    o.id = this.nextId++;
    const mul = CHARACTERS[this.seats[o.owner].char].mods.objHp ?? 1;
    o.hp = o.max = Math.round(o.max * mul);
    this.objects.set(o.id, o);
    this.syncObject(o); this.all({ k: 'obj', o: { ...o } });
  }
  private syncObject(o: Placed | null, gone?: number) {
    const id = o?.id ?? gone!;
    const old = this.brushes.get(id) ?? [], now = o ? brushesFor(o) : [];
    if (o) this.brushes.set(id, now); else this.brushes.delete(id);
    this.world.dynamics = this.world.dynamics.filter((b) => b.obj !== id).concat(now);
    if (!o || !old.length) this.nav.refresh(old.concat(now));
  }
  removeObject(id: number, broke: boolean) {
    if (!this.objects.delete(id)) return;
    this.syncObject(null, id); this.all({ k: 'objx', id, broke });
  }
  hurtObject(id: number, dmg: number, by: Seat | null = null) {
    const o = this.objects.get(id);
    if (!o) return;
    o.hp -= dmg;
    if (o.hp <= 0) { if (o.kind === 'drum') this.blasts.push({ at: this.tick + Math.round(DRUM.fuse * TICK), o, by }); this.removeObject(id, true); } else this.all({ k: 'objh', id, hp: Math.round(o.hp) });
  }
  /** A drum going up. Cover protects from it, and so does distance. Other drums in reach follow a moment later. */
  private blast(o: Placed, by: Seat | null) {
    const at = { x: o.x, y: o.y + 26, z: o.z };
    for (const s of this.seats) {
      const p = s.ps, to = { x: p.x, y: p.y + 40, z: p.z }, l = dist3(at, to);
      if (!p.alive || l > DRUM.radius || this.tick < s.burnt || !this.world.sees(at, to)) continue;
      const k = 1 - l / DRUM.radius;
      s.burnt = this.tick + DRUM.again * TICK;
      p.vx += ((to.x - at.x) / (l || 1)) * 380 * k; p.vz += ((to.z - at.z) / (l || 1)) * 380 * k; p.vy += 160 * k; p.ground = false;
      this.damage(s, by, DRUM.damage * Math.min(1, k * 1.6) * (s.team === this.seats[o.owner].team ? DRUM.own : 1), 'drum', false, at.x, at.y, at.z);
    }
    for (const q of [...this.objects.values()]) { const l = Math.hypot(q.x - at.x, q.y + OBJECTS[q.kind].h / 2 - at.y, q.z - at.z); if (l < DRUM.radius) this.hurtObject(q.id, DRUM.objects * (1 - l / DRUM.radius), by); }
    this.fx('boom', o.owner, at.x, at.y, at.z); this.noise(at.x, at.y, at.z, 3000, by?.id ?? o.owner);
  }
  private clearAll() { for (const id of [...this.objects.keys()]) this.removeObject(id, false); }

  // ---------- rounds ----------
  protected equip(s: Seat) {
    const old = s.ps, p = newPlayer(s.char, s.load.primary, s.load.side, s.load.gad, s.load.fit);
    p.x = old.x; p.y = old.y; p.z = old.z; p.vx = old.vx; p.vy = old.vy; p.vz = old.vz; p.yaw = old.yaw; p.pitch = old.pitch; p.prev = old.prev; p.ground = old.ground; p.ducked = old.ducked; p.duck = old.duck; p.ult = s.ult;
    s.ps = p;
  }
  protected spawn(s: Seat) {
    const team = this.team(s.team), a = spawnAt(this.map, s.team, team.indexOf(s), Math.max(team.length, this.sizes[s.team]));
    if (s.next) { s.char = s.next; s.next = undefined; }
    s.ps = newPlayer(s.char, s.load.primary, s.load.side, s.load.gad, s.load.fit);
    s.ps.x = a.x; s.ps.y = 0.05; s.ps.z = a.z; s.ps.yaw = a.yaw; s.ps.ult = s.ult; s.ultAt = 0; s.seen = []; s.watch = -1; s.hist = []; s.act = null; s.revealed = s.jammed = s.teleAt = s.scan = s.burnt = 0;
  }
  protected setPhase(p: Phase, left: number) { this.phase = p; this.left = left; this.all({ k: 'phasechange', ph: p }); for (const s of this.seats) s.brain?.phase(this, s); }
  overtime = false; // tied one win short of the match. The arena starts empty again
  /** Opens the next round: with a build phase when one is due, otherwise straight to the countdown. */
  private nextRound() {
    this.round++;
    const last = this.need() - 1, fresh = !this.overtime && last > 0 && this.seats.every((s) => s.score === last);
    if (fresh) { this.overtime = true; this.clearAll(); }
    this.reset();
    if (fresh || (!this.overtime && (this.round - 1) % this.every === 0)) this.startBuild(); else this.startLive();
    this.seatsChanged();
  }
  private reset() {
    this.ents = []; this.blasts = []; this.zone = [0, 0]; this.zoneOpen = false; this.over = 0;
    for (const o of [...this.objects.values()]) if (o.until || !OBJECTS[o.kind].build) this.removeObject(o.id, false); else if (o.phase) { o.phase = 0; this.syncObject(o); this.all({ k: 'phase', id: o.id, on: false }); }
    for (const s of this.seats) { s.ready = false; s.placeCredit = 5; }
  }
  private startBuild() {
    this.world.gateOn = true;
    for (const o of this.objects.values()) if (o.hp < o.max) { o.hp = o.max; this.all({ k: 'objh', id: o.id, hp: o.hp }); }
    for (const s of this.seats) {
      // Never below zero: somebody no longer behind on score can own more than the normal budget, and must be able to move it
      s.budget = Math.max(0, Math.round(shareOf(this.sizes[s.team]).budget * (CHARACTERS[s.char].mods.budget ?? 1)) + (this.behind(s) ? RULES.behindBonus : 0) - this.worth(s.id)); s.kept = this.countOf(s.id);
      this.spawn(s);
    }
    this.setPhase('build', RULES.buildTime);
  }
  private startLive(look = 0) {
    this.world.gateOn = false;
    for (const s of this.seats) this.spawn(s);
    this.setPhase('count', RULES.liveCountdown + look);
  }
  /** win is a team, or -1 for a draw. */
  protected endRound(win: number, why: string) {
    if (this.phase !== 'live') return;
    for (const s of this.seats) if (s.team === win) s.score++;
    for (const s of this.seats) s.ult = Math.min(RULES.ultRounds, s.ult + 1);
    this.history.push({ win, why, time: RULES.roundTime - this.left + this.over });
    this.all({ k: 'round', win, why });
    this.setPhase('over', RULES.roundEndTime); this.seatsChanged();
  }
  forfeit(s: Seat) { const w = 1 - s.team; if (this.phase === 'done' || !this.team(w).length) return; this.all({ k: 'round', win: w, why: `${s.name} left` }); for (const o of this.team(w)) o.score = this.need(); this.setPhase('done', 0); this.seatsChanged(); }
  /** Rounds from one build phase to the next. */
  get every() { return this.opts.build ?? DEFAULT_BUILD; }
  need() { return Math.ceil(this.opts.rounds / 2); }

  // ---------- main loop ----------
  step() {
    this.tick++; this.turns = 1;
    if (!this.complete || this.phase === 'wait') { this.flush(); return; }
    if (this.phase !== 'done') this.left -= DT;
    if (this.phase === 'build' && this.left <= 0) this.startLive(RULES.revealTime);
    else if (this.phase === 'count' && this.left <= 0) this.setPhase('live', RULES.roundTime);
    else if (this.phase === 'over' && this.left <= 0) {
      if (this.seats.some((s) => s.score >= this.need())) { this.setPhase('done', 0); this.seatsChanged(); this.opts.onDone?.(this.seats.find((s) => s.score >= this.need())!.team); }
      else this.nextRound();
    }
    this.fields = [];
    for (const e of this.ents) if (e.k === 'gravity' || e.k === 'pad') this.fields.push({ k: e.k, x: e.x, y: e.y, z: e.z, yaw: e.yaw });

    // Neither player may gain from being handled first: the order swaps every tick, and damage lands after both have acted
    this.held = [];
    for (const s of this.tick & 1 ? this.seats : [...this.seats].reverse()) {
      s.placeCredit = Math.min(5, s.placeCredit + DT * 5);
      if (s.brain) s.queue.push(s.brain.think(this, s, this.foe(s)!));
      s.credit = Math.min(16, s.credit + 1);
      while (s.queue.length && s.credit >= 1) { s.credit--; this.run(s, s.queue.shift()!); }
    }
    const held = this.held; this.held = null; for (const f of held) f();
    if (this.phase === 'live') for (const s of this.seats) this.stepUlt(s);
    for (const s of this.seats) { s.hist.push({ k: this.tick, x: s.ps.x, y: s.ps.y, z: s.ps.z, duck: s.ps.duck, lean: s.ps.lean, yaw: s.ps.yaw }); if (s.hist.length > 40) s.hist.shift(); }
    this.stepEnts();
    for (const b of this.blasts.filter((b) => this.tick >= b.at)) { this.blasts.splice(this.blasts.indexOf(b), 1); if (this.phase === 'live' || this.phase === 'over') this.blast(b.o, b.by); }
    if (this.phase === 'live') this.stepRules();
    for (const o of [...this.objects.values()]) {
      if (o.until && this.tick >= o.until) this.removeObject(o.id, false);
      else if (o.phase && this.tick >= o.phase) this.unphase(o);
    }
    this.flush();
  }

  env(s: Seat): StepEnv {
    return { world: this.world, fields: this.fields, others: this.seats.filter((o) => o !== s && o.ps.alive).map((o) => o.ps), armed: this.phase === 'live', frozen: this.phase === 'build' || this.phase === 'count' || this.phase === 'wait' || this.phase === 'done' };
  }

  private run(s: Seat, c: Cmd) {
    s.ack = c.s;
    const p = s.ps;
    if (!p.alive) { if (c.b & ~s.held & B.FIRE) this.watchNext(s); s.held = c.b; return; }
    s.held = c.b;
    const out = newOut();
    stepPlayer(p, c, this.env(s), out);
    const quiet = CHARACTERS[s.char].mods.stepRange ?? 1;
    if (out.stepped && p.duck < 0.5 && !(s.char === 'wisp' && ultOn(p))) this.sound(s, 'step', (p.sprint ? 720 : 500) * quiet, p.sprint ? 1 : 0.7);
    if (out.landed > 250) this.sound(s, 'land', 800 * quiet, 0.9);
    if (out.jumped || out.vaulted) this.sound(s, 'jump', 600 * quiet, 0.6);
    if (out.slid) this.sound(s, 'slide', 900, 0.8);
    if (out.dashed) this.sound(s, 'dash', 1100, 1);
    if (out.reloadStart || out.reloadShell) this.sound(s, 'reload', 600, 0.8);
    if (out.padded) this.fx('pad', s.id, p.x, p.y, p.z);
    for (let i = 0; i < out.shots; i++) this.fire(s, c);
    if (out.dashed) this.act(s, 'dash');
    if (out.use >= 0) { const a = actOf(p, out.use, this.outOf(s)), n = this.denied; this.use(s, out.use); if (a && n === this.denied) this.act(s, a); }
  }

  // ---------- shooting ----------
  private where(s: Seat, tick: number) {
    const h = s.hist, k = clamp(tick, this.tick - RULES.maxRewind * TICK, this.tick);
    for (let i = h.length - 1; i > 0; i--) if (h[i - 1].k <= k) {
      const a = h[i - 1], b = h[i], f = clamp((k - a.k) / (b.k - a.k), 0, 1);
      if (dist3(a, b) > 100) return f < 1 ? a : b;
      return { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), z: lerp(a.z, b.z, f), duck: lerp(a.duck, b.duck, f), lean: lerp(a.lean, b.lean, f), yaw: a.yaw + wrap(b.yaw - a.yaw) * f };
    }
    return s.ps;
  }

  private fire(s: Seat, c: Cmd) {
    const p = s.ps, w = weaponOf(p), rad = currentSpread(p);
    const eye = eyePos(p);
    if (w.id === 'ricochet') {
      const d = shotDir(p, this.rand() * 6.283, rad * Math.sqrt(this.rand())), disc = w.disc ?? DISC;
      this.spawnEnt({ k: 'disc', o: s.id, x: eye.x + d.x * 14, y: eye.y - 4 + d.y * 14, z: eye.z + d.z * 14, vx: d.x * disc.speed, vy: d.y * disc.speed, vz: d.z * disc.speed, t: DISC.life, dmg: w.damage, bounces: 0, maxBounces: disc.bounces });
      this.all({ k: 'shot', p: s.id, w: w.id, o: [eye.x, eye.y, eye.z].map(n2), r: [] });
    } else {
      const marks = this.foes(s).filter((f) => f.ps.alive).map((f) => ({ seat: f, at: this.where(f, c.v) })), rays: number[][] = [], hurt = new Map<Seat, { dmg: number; head: boolean; at: number[] }>();
      let decoy: number[] | null = null;
      for (let i = 0; i < w.pellets; i++) {
        const d = shotDir(p, w.pellets > 1 ? (i / w.pellets) * 6.283 * 2.4 + this.rand() * 0.6 : this.rand() * 6.283, rad * (w.pellets > 1 ? Math.sqrt((i + this.rand()) / w.pellets) : Math.sqrt(this.rand())));
        const r = this.ray(s, eye, d, w, marks);
        rays.push(r.ray);
        if (r.decoy) decoy = r.ray;
        if (r.hit) {
          if (w.id === 'blade') { const f = dirFrom(r.hit.ps.yaw, 0); if (f.x * d.x + f.z * d.z > 0.4) r.dmg *= 2; }
          const h = hurt.get(r.hit) ?? { dmg: 0, head: false, at: r.ray }; h.dmg += r.dmg; h.head ||= r.part === 'head'; h.at = r.ray; hurt.set(r.hit, h);
        }
      }
      this.all({ k: 'shot', p: s.id, w: w.id, o: [eye.x, eye.y, eye.z].map(n2), r: rays, ...(w.quiet && { quiet: true }) });
      s.stats.shots++;
      if (decoy) s.ev.push({ k: 'hit', amt: 0, head: false, x: decoy[0], y: decoy[1], z: decoy[2], kill: false, decoy: true });
      else if (hurt.size) { s.stats.hits++; if ([...hurt.values()].some((h) => h.head)) s.stats.heads++; for (const [f, h] of hurt) this.damage(f, s, h.dmg, w.id, h.head, h.at[0], h.at[1], h.at[2]); }
    }
    this.noise(p.x, p.y, p.z, w.id === 'blade' ? 200 : w.noise ?? 2500, s.id);
    applyKick(p, c.s);
  }

  /** Follows one bullet through whatever it can pass. Teammates and their gadgets are not in its way. */
  private ray(s: Seat, o: V3, d: V3, w: WeaponDef, marks: { seat: Seat; at: { x: number; y: number; z: number; duck: number; lean: number; yaw: number } }[]) {
    let power = 1, pen = w.pen, from = 0;
    const skip = new Set<number>(), range = w.range;
    for (let pass = 0; pass < 4; pass++) {
      const t = this.world.trace(o.x + d.x * from, o.y + d.y * from, o.z + d.z * from, o.x + d.x * range, o.y + d.y * range, o.z + d.z * range, 0, 0, tr, (b) => bulletFilter(b) && !(b.obj && skip.has(b.obj)));
      const wall = t.solid ? from : from + (range - from) * t.t, brush = t.brush, nx = t.nx, ny = t.ny, nz = t.nz;
      const end = (l: number, m: number) => [o.x + d.x * l, o.y + d.y * l, o.z + d.z * l, nx, ny, nz, m].map(n2);
      let b = { t: Infinity, part: 'body' as Part }, hit: Seat | null = null;
      for (const q of marks) { const h = hitBody(o, d, q.at); if (h.t < b.t) { b = h; hit = q.seat; } }
      // Gadgets and doubles can be shot
      let ent: Ent | null = null, et = Math.min(wall, b.t);
      for (const e of this.ents) {
        if (this.seats[e.o].team === s.team && e.k !== 'breach') continue;
        const q = e.k === 'decoy' || e.k === 'double' ? hitBody(o, d, { x: e.x, y: e.y, z: e.z, duck: 0 }).t
          : e.k === 'sensor' || e.k === 'dart' || e.k === 'breach' ? sphere(o, d, e.x, e.y, e.z, 7) : e.k === 'beacon' || e.k === 'pad' ? sphere(o, d, e.x, e.y + 5, e.z, 12) : Infinity;
        if (q < et) { et = q; ent = e; }
      }
      if (ent) { this.popEnt(ent); const isD = ent.k === 'decoy' || ent.k === 'double'; return { ray: end(et, 3), dmg: 0, part: (isD ? 'body' : null) as Part | null, hit: null, decoy: isD }; }
      if (b.t < wall) {
        const mul = b.part === 'head' ? w.head : b.part === 'leg' ? w.leg : 1;
        return { ray: end(b.t, 2), dmg: w.damage * mul * power * falloff(w, b.t), part: b.part as Part | null, hit, decoy: false };
      }
      if (!brush || t.t >= 1) return { ray: end(wall, 0), dmg: 0, part: null, hit: null, decoy: false };
      if (!brush.obj) return { ray: end(wall, 1), dmg: 0, part: null, hit: null, decoy: false };
      const obj = this.objects.get(brush.obj);
      if (!obj) return { ray: end(wall, 1), dmg: 0, part: null, hit: null, decoy: false };
      const need = OBJECTS[obj.kind].pen;
      this.hurtObject(obj.id, w.damage * w.objMul * power * falloff(w, wall), s);
      if (pen < need) return { ray: end(wall, 1), dmg: 0, part: null, hit: null, decoy: false };
      pen -= need; power *= 0.65; skip.add(brush.obj); from = wall + 0.1;
    }
    return { ray: [o.x + d.x * from, o.y + d.y * from, o.z + d.z * from, 0, 1, 0, 1].map(n2), dmg: 0, part: null as Part | null, hit: null, decoy: false };
  }

  private held: (() => void)[] | null = null;
  damage(to: Seat, by: Seat | null, amt: number, w: string, head: boolean, x: number, y: number, z: number) {
    if (this.held) { this.held.push(() => this.damage(to, by, amt, w, head, x, y, z)); return; }
    if (!to.ps.alive || this.phase !== 'live' || (by && by !== to && by.team === to.team)) return; // teammates can't hurt each other
    amt = Math.max(1, Math.round(amt));
    to.ps.hp -= amt;
    const kill = to.ps.hp <= 0, src = by && by !== to ? by.ps : { x, z };
    if (kill) to.ps.hp = 0;
    if (by && by !== to) { by.stats.damage += amt; by.ev.push({ k: 'hit', amt, head, x: n2(x), y: n2(y), z: n2(z), kill }); }
    to.ev.push({ k: 'hurt', amt, x: src.x, z: src.z, head });
    // A hit knocks the view up a little, more when aiming would otherwise be free
    if (MOVE.aiming && by && by !== to) to.ps.punchP += Math.min(1.5, 0.35 + amt * 0.018) * DEG;
    to.brain?.hurt(src.x, src.z);
    if (kill) {
      to.ps.alive = false; to.stats.down++; if (by && by !== to) by.stats.kills++; this.watchNext(to);
      const dx = to.ps.x - src.x, dz = to.ps.z - src.z, l = Math.hypot(dx, dz) || 1;
      this.all({ k: 'die', p: to.id, by: by ? by.id : -1, w, head, x: to.ps.x, y: to.ps.y, z: to.ps.z, dx: dx / l, dz: dz / l });
    }
  }

  // ---------- gadgets and abilities ----------
  protected spawnEnt(e: Partial<Ent> & { k: EntKind; o: number; x: number; y: number; z: number; t: number }): Ent {
    const full: Ent = { id: this.nextId++, vx: 0, vy: 0, vz: 0, yaw: 0, st: 0, clock: 0, ...e };
    this.ents.push(full); return full;
  }
  private popEnt(e: Ent) {
    this.fx('pop', e.o, e.x, e.y, e.z);
    if (e.k === 'beacon') this.spendBeacon(this.seats[e.o]);
    e.t = 0; this.ents = this.ents.filter((a) => a !== e);
  }
  private spendBeacon(s: Seat) { const i = s.ps.gad.indexOf('beacon'); if (i >= 0) { s.ps.gadN[i] = 0; s.teleAt = 0; } }
  private outOf(s: Seat): Out { return (k) => !!this.mine(s, k); }
  private act(s: Seat, id: ActId) { s.act = { id, at: this.tick }; }
  mine(s: Seat, k: EntKind) { return this.ents.find((e) => e.o === s.id && e.k === k); }

  private use(s: Seat, i: number) {
    const p = s.ps, d = dirFrom(p.yaw, p.pitch), eye = eyePos(p);
    if (i === 2) { this.ability(s, eye, d); return; }
    if (i === 3) { s.ult = 0; s.ultAt = this.tick + Math.round(RULES.ultWarn * TICK); this.fx('ult', s.id, p.x, p.y + 40, p.z); this.noise(p.x, p.y, p.z, 5000, s.id); return; }
    const id = p.gad[i], def = GADGETS[id];
    const pay = () => { p.gadN[i]--; p.gadCd[i] = def.cooldown; };
    const toss = (gad: GadgetId) => {
      pay();
      const v = def.throwSpeed!;
      this.spawnEnt({ k: 'nade', gad, st: ['smoke', 'breach', 'sensor', 'gravity'].indexOf(gad), o: s.id, x: eye.x + d.x * 10, y: eye.y - 6 + d.y * 10, z: eye.z + d.z * 10, vx: d.x * v + p.vx * 0.5, vy: d.y * v + 120, vz: d.z * v + p.vz * 0.5, t: 6 });
      this.fx('throw', s.id, eye.x, eye.y, eye.z);
    };
    switch (id) {
      case 'smoke': case 'breach': case 'sensor': case 'gravity': toss(id); break;
      case 'wall': if (this.quickPlace(s, 'snapwall', 12)) pay(); break;
      case 'decoy': pay(); this.double(s, 'decoy', 7); break;
      case 'beacon': {
        const b = this.mine(s, 'beacon');
        if (b) { if (!s.teleAt) { if (this.tick < s.jammed) { this.deny(s, 'Jammed by a scanner'); break; } s.teleAt = this.tick + Math.round(0.6 * TICK); p.gadCd[i] = 1; this.fx('hum', s.id, b.x, b.y, b.z); this.fx('hum', s.id, p.x, p.y, p.z); } }
        else if (!p.ground) this.deny(s, 'Stand on the ground first');
        else { this.spawnEnt({ k: 'beacon', o: s.id, x: p.x, y: p.y, z: p.z, t: 15 }); p.gadCd[i] = def.cooldown; this.fx('plant', s.id, p.x, p.y, p.z); }
        break;
      }
      case 'scanner': {
        pay(); s.scan = this.tick + 8 * TICK;
        for (const f of this.foes(s)) f.jammed = this.tick + 4 * TICK;
        for (const e of this.ents.filter((e) => this.seats[e.o].team !== s.team && (e.k === 'decoy' || e.k === 'double'))) this.popEnt(e);
        this.fx('scan', s.id, p.x, p.y, p.z); break;
      }
      case 'phase': {
        const t = this.world.trace(eye.x, eye.y, eye.z, eye.x + d.x * 700, eye.y + d.y * 700, eye.z + d.z * 700, 0, 0, tr2), o = t.brush?.obj ? this.objects.get(t.brush.obj) : undefined;
        if (!o) { this.deny(s, 'Aim at a placed object'); break; }
        pay(); o.phase = this.tick + 4 * TICK; this.syncObject(o); this.all({ k: 'phase', id: o.id, on: true }); this.fx('hum', s.id, o.x, o.y + 30, o.z); break;
      }
      case 'pad': {
        const x = p.x + d.x * 60, z = p.z + d.z * 60, t = this.world.trace(p.x, p.y + 20, p.z, x, p.y + 20, z, 14, 10, tr2);
        const g = this.world.trace(t.x, p.y + 20, t.z, t.x, p.y - 30, t.z, 14, 10, tr2);
        if (g.t >= 1 || g.ny < 0.99 || Math.hypot(t.x - p.x, t.z - p.z) < 34) { this.deny(s, 'Needs level ground ahead'); break; }
        pay(); this.spawnEnt({ k: 'pad', o: s.id, x: g.x, y: g.y, z: g.z, yaw: p.yaw, t: 25 }); this.fx('plant', s.id, g.x, g.y, g.z); break;
      }
    }
  }
  private quickPlace(s: Seat, kind: ObjKind, life: number): boolean {
    const a = quickSpot(s.ps, this.world, kind), r = checkPlacement(a, this.placeCtx(s, false));
    if (!r.ok) { this.deny(s, r.why); return false; }
    if (life) r.obj.until = this.tick + life * TICK;
    this.addObject(r.obj); this.fx('plant', s.id, r.obj.x, r.obj.y, r.obj.z);
    return true;
  }
  /** The gun a copy is seen with. Copies never hold the blade. */
  private shown(p: PState): [WeaponId, Fit] { const i = p.slot === 2 ? 0 : p.slot; return [p.weapons[i], p.fits[i]]; }
  protected double(s: Seat, k: 'decoy' | 'double', life: number) {
    const ps = newPlayer(s.char, s.load.primary, s.load.side, s.load.gad, s.load.fit);
    // The guns in hand, since the loadout may already hold the choice for the next round
    Object.assign(ps, { weapons: [...s.ps.weapons], fits: [...s.ps.fits], x: s.ps.x, y: s.ps.y, z: s.ps.z, vx: s.ps.vx, vy: s.ps.vy, vz: s.ps.vz, yaw: s.ps.yaw, slot: s.ps.slot, ducked: s.ps.ducked, duck: s.ps.duck });
    this.spawnEnt({ k, o: s.id, x: ps.x, y: ps.y, z: ps.z, yaw: ps.yaw, t: life, ps });
  }
  private ability(s: Seat, eye: V3, d: V3) {
    const p = s.ps, ab = CHARACTERS[s.char].ability, pay = () => { if (p.abN === ab.charges) p.abCd = ab.cooldown; p.abN--; };
    if (ab.id === 'swap') {
      const e = this.mine(s, 'double');
      if (e?.ps) {
        if (this.world.free(e.x, e.y + 0.1, e.z, HULL.half, hullH(p))) {
          const a = { x: p.x, y: p.y, z: p.z };
          this.fx('tele', s.id, p.x, p.y, p.z); this.fx('tele', s.id, e.x, e.y, e.z);
          p.x = e.x; p.y = e.y + 0.1; p.z = e.z; Object.assign(e.ps, a); Object.assign(e, a); e.t = Math.min(e.t, 1.5); e.k = 'decoy';
        } else this.deny(s, 'No room to switch');
        return;
      }
    }
    if (p.abN <= 0) return;
    switch (ab.id) {
      case 'fabricate': if (this.countAll(s.id) >= shareOf(this.sizes[s.team]).pieces + 4) this.deny(s, 'Too many objects'); else if (this.quickPlace(s, 'crate', 0)) pay(); break;
      case 'pulse': {
        pay(); const t = this.world.trace(eye.x, eye.y, eye.z, eye.x + d.x * 1400, eye.y + d.y * 1400, eye.z + d.z * 1400, 0, 0, tr2, bulletFilter);
        this.spawnEnt({ k: 'dart', o: s.id, x: t.x + t.nx * 4, y: t.y + t.ny * 4, z: t.z + t.nz * 4, t: 3.6 }); this.fx('plant', s.id, t.x, t.y, t.z); break;
      }
      case 'veil': {
        pay(); const l = Math.hypot(d.x, d.z) || 1, t = this.world.trace(eye.x, eye.y, eye.z, eye.x + d.x * 620, eye.y + d.y * 620, eye.z + d.z * 620, 0, 0, tr2, bulletFilter);
        const far = Math.hypot(t.x - p.x, t.z - p.z), n = clamp(Math.round(far / 110), 1, 4);
        for (let i = 0; i < n; i++) { const q = far * (n === 1 ? 1 : 0.3 + (0.7 * i) / (n - 1)); this.spawnEnt({ k: 'smoke', o: s.id, x: p.x + (d.x / l) * q, y: p.y + 45, z: p.z + (d.z / l) * q, t: 7 }); }
        this.fx('smoke', s.id, t.x, t.y, t.z); break;
      }
      case 'swap': pay(); this.double(s, 'double', 6); this.fx('throw', s.id, p.x, p.y, p.z); break;
    }
  }
  /** Moving upright. Sensors and sweeps miss anyone who crouches or stands still. */
  private stands(p: PState) { return Math.hypot(p.vx, p.vz) > 60 && !p.ducked; }
  /** Starts an ultimate once its warning is over, and runs Iris's pulses. */
  private stepUlt(s: Seat) {
    const p = s.ps;
    if (!p.alive) { s.ultAt = 0; return; }
    if (s.char === 'iris' && ultOn(p) && Math.floor(p.ultT / 0.9) !== Math.floor((p.ultT + DT) / 0.9)) {
      this.fx('scan', s.id, p.x, p.y, p.z);
      for (const f of this.foes(s)) if (f.ps.alive && this.tick >= s.jammed && this.stands(f.ps)) { f.revealed = this.tick + Math.round(0.6 * TICK); this.tell(s, f.ps, true); }
    }
    if (!s.ultAt || this.tick < s.ultAt) return;
    s.ultAt = 0;
    if (s.char === 'mason') {
      let n = 0;
      for (const [turn, far] of [[0, 110], [0.95, 105], [-0.95, 105]]) {
        const a = p.yaw + turn, r = checkPlacement({ kind: 'snapwall', x: p.x - Math.sin(a) * far, y: p.y, z: p.z - Math.cos(a) * far, rot: Math.round(a / (Math.PI / 12)) }, this.placeCtx(s, false));
        if (!r.ok) continue;
        r.obj.until = this.tick + CHARACTERS.mason.ultimate.time * TICK; r.obj.max *= 1.5; this.addObject(r.obj); this.fx('plant', s.id, r.obj.x, r.obj.y, r.obj.z); n++;
      }
      if (!n) { this.deny(s, 'No room here. Your ultimate is still ready'); s.ult = p.ult = RULES.ultRounds; p.ultT = 0; }
    } else if (s.char === 'haze') {
      const d = dirFrom(p.yaw, 0), eye = eyeOf(p), t = this.world.trace(p.x, eye, p.z, p.x + d.x * 330, eye, p.z + d.z * 330, 0, 0, tr2, bulletFilter);
      for (let i = 0; i < 5; i++) { const a = (i * Math.PI) / 2 + p.yaw, r = i < 4 ? 125 : 0; this.spawnEnt({ k: 'smoke', o: s.id, x: t.x + Math.cos(a) * r, y: p.y + 45, z: t.z + Math.sin(a) * r, t: CHARACTERS.haze.ultimate.time }); }
      this.fx('smoke', s.id, t.x, t.y, t.z);
    } else if (s.char === 'wisp') for (const turn of [-0.9, 0, 0.9]) { this.double(s, 'decoy', CHARACTERS.wisp.ultimate.time); const e = this.ents[this.ents.length - 1]; e.yaw = e.ps!.yaw = p.yaw + turn; }
  }
  /** How far this player sees through smoke. */
  smokeSight(s: Seat) { return s.char === 'haze' && ultOn(s.ps) ? 420 : CHARACTERS[s.char].mods.smokeSight ?? 0; }
  /** Could this player see the rival about now? Generous, so that nobody pops into view around a corner. */
  private inSight(s: Seat, f: Seat): boolean {
    const a = s.ps, b = f.ps, dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, px = (-dz / l) * 20, pz = (dx / l) * 20, side = b.lean * (HULL.lean + 8), at = eyePos(a);
    for (const q of [0, 0.25]) {
      const eye = { x: at.x + a.vx * q, y: at.y, z: at.z + a.vz * q };
      for (const [x, z] of [[0, 0], [px, pz], [-px, -pz], [b.vx * 0.25, b.vz * 0.25], [Math.cos(b.yaw) * side, -Math.sin(b.yaw) * side]]) for (const y of [62, 8]) if (this.world.sees(eye, { x: b.x + x, y: b.y + y, z: b.z + z })) return true;
    }
    return false;
  }
  private countAll(id: number) { let n = 0; for (const o of this.objects.values()) if (o.owner === id) n++; return n; }

  smoked(a: V3, b: V3): boolean {
    for (const e of this.ents) if (e.k === 'smoke' && e.clock > 0.4) {
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = dx * dx + dy * dy + dz * dz || 1;
      const t = clamp(((e.x - a.x) * dx + (e.y - a.y) * dy + (e.z - a.z) * dz) / l, 0, 1);
      if (Math.hypot(a.x + dx * t - e.x, a.y + dy * t - e.y, a.z + dz * t - e.z) < SMOKE_R * 0.85) return true;
    }
    return false;
  }

  private stepEnts() {
    for (const e of [...this.ents]) {
      if (!this.ents.includes(e)) continue;
      e.t -= DT; e.clock += DT;
      const own = this.seats[e.o];
      if (e.k === 'disc') this.stepDisc(e, own);
      else if (e.k === 'nade') {
        e.vy -= MOVE.gravity * 0.9 * DT;
        const t = this.world.trace(e.x, e.y, e.z, e.x + e.vx * DT, e.y + e.vy * DT, e.z + e.vz * DT, 0, 0, tr, (b) => !b.off && b.mat !== 'mesh');
        e.x = t.x; e.y = t.y; e.z = t.z;
        if (t.t < 1) {
          const stick = e.gad === 'sensor' || e.gad === 'breach';
          e.x += t.nx * 2; e.y += t.ny * 2; e.z += t.nz * 2;
          if (stick && t.brush?.mat !== 'clip') { this.ents = this.ents.filter((a) => a !== e); this.spawnEnt({ k: e.gad as 'sensor' | 'breach', o: e.o, x: e.x, y: e.y, z: e.z, t: e.gad === 'sensor' ? 40 : 1.3 }); this.fx('plant', e.o, e.x, e.y, e.z); continue; }
          const k = (e.vx * t.nx + e.vy * t.ny + e.vz * t.nz) * 1.4;
          e.vx = (e.vx - t.nx * k) * 0.72; e.vy = (e.vy - t.ny * k) * 0.72; e.vz = (e.vz - t.nz * k) * 0.72;
          this.fx('bounce', e.o, e.x, e.y, e.z);
        }
        const slow = Math.hypot(e.vx, e.vy, e.vz) < 90;
        if ((e.gad === 'smoke' && (e.clock > 1.1 || slow)) || (e.gad === 'gravity' && (e.clock > 0.9 || slow))) {
          this.ents = this.ents.filter((a) => a !== e);
          const f = this.world.trace(e.x, e.y, e.z, e.x, e.y - 400, e.z, 0, 0, tr);
          if (e.gad === 'smoke') { this.spawnEnt({ k: 'smoke', o: e.o, x: e.x, y: Math.min(e.y, f.y + 50) + 10, z: e.z, t: 9 }); this.fx('smoke', e.o, e.x, e.y, e.z); }
          else { this.spawnEnt({ k: 'gravity', o: e.o, x: e.x, y: f.y, z: e.z, t: 8 }); this.fx('gravity', e.o, e.x, f.y, e.z); }
          continue;
        }
      } else if (e.k === 'breach') {
        if (Math.floor(e.clock / 0.22) !== Math.floor((e.clock - DT) / 0.22)) this.fx('beep', e.o, e.x, e.y, e.z);
        if (e.t <= 0) {
          for (const o of [...this.objects.values()]) { const h = OBJECTS[o.kind]; if (Math.hypot(o.x - e.x, o.y + h.h / 2 - e.y, o.z - e.z) < BREACH_R + h.w * 0.3) this.hurtObject(o.id, 1e6, own); }
          for (const s of this.seats) {
            const dx = s.ps.x - e.x, dy = s.ps.y + 36 - e.y, dz = s.ps.z - e.z, l = Math.hypot(dx, dy, dz) || 1;
            if (l < BREACH_R) { const k = 1 - l / BREACH_R; s.ps.vx += (dx / l) * 420 * k; s.ps.vz += (dz / l) * 420 * k; s.ps.vy += 220 * k; s.ps.ground = false; this.damage(s, own, 30 * k, 'breach', false, e.x, e.y, e.z); }
          }
          this.fx('boom', e.o, e.x, e.y, e.z); this.noise(e.x, e.y, e.z, 3000, e.o);
        }
      } else if (e.k === 'sensor' || e.k === 'dart') {
        const every = e.k === 'dart' ? 1.5 : 1;
        if (this.tick >= own.jammed && Math.floor(e.clock / every) !== Math.floor((e.clock - DT) / every)) {
          let found = e.k === 'dart' && this.foes(own).some((f) => f.ps.alive);
          for (const foe of this.foes(own)) if (foe.ps.alive) {
            const p = foe.ps, at = { x: p.x, y: p.y + 40, z: p.z }, me = { x: e.x, y: e.y, z: e.z };
            if (dist3(at, me) < (e.k === 'dart' ? 900 : SENSOR_R) && (e.k === 'dart' || this.stands(p)) && this.world.sees(me, at) && !this.smoked(me, at)) {
              foe.revealed = this.tick + Math.round((e.k === 'dart' ? 1.2 : 0.7) * TICK); this.tell(own, p, true); found = true;
            }
          }
          if (found) this.fx('ping', e.o, e.x, e.y, e.z);
        }
      } else if (e.ps) {
        // Doubles use the real movement code: run ahead and turn away from walls
        const p = e.ps, before = { x: p.x, z: p.z }, out = newOut();
        stepPlayer(p, { s: 0, b: B.FWD | (e.clock % 2.6 < 0.05 ? B.JUMP : 0), y: p.yaw, p: 0, v: 0, w: -1 }, { world: this.world, fields: this.fields, others: [], armed: false, frozen: false }, out);
        if (e.clock > 0.3 && Math.hypot(p.x - before.x, p.z - before.z) < 1.5) p.yaw += (e.id & 1 ? 1 : -1) * 0.2;
        e.x = p.x; e.y = p.y; e.z = p.z; e.yaw = p.yaw;
        if (out.stepped) for (const foe of this.foes(own)) { foe.ev.push({ k: 'step', p: e.o, x: p.x, y: p.y, z: p.z, vol: 0.8 }); if (dist3(foe.ps, p) < 700) foe.brain?.hear(p.x, p.y, p.z); }
        if (e.k === 'decoy' && e.clock > 1 && e.clock % 1.7 < 0.4 && Math.floor(e.clock * 9) !== Math.floor((e.clock - DT) * 9)) {
          const [w, fit] = this.shown(p), def = fitted(w, fit); this.all({ k: 'shot', p: e.o, w, o: [p.x, p.y + 60, p.z].map(n2), r: [], fake: true, ...(def.quiet && { quiet: true }) }); this.noise(p.x, p.y, p.z, def.noise ?? 2500, e.o);
        }
      } else if (e.k === 'beacon') {
        if (e.t <= 0) this.spendBeacon(own);
        else if (own.teleAt && this.tick >= own.teleAt) {
          own.teleAt = 0;
          if (own.ps.alive && this.world.free(e.x, e.y + 0.2, e.z, HULL.half, hullH(own.ps))) {
            this.fx('tele', e.o, own.ps.x, own.ps.y, own.ps.z); this.fx('tele', e.o, e.x, e.y, e.z);
            own.ps.x = e.x; own.ps.y = e.y + 0.2; own.ps.z = e.z; own.ps.vx = own.ps.vy = own.ps.vz = 0; e.t = 0; this.spendBeacon(own);
          } else if (own.ps.alive) this.deny(own, 'Beacon is blocked');
        }
      }
      if (e.t <= 0) this.ents = this.ents.filter((a) => a !== e);
    }
  }

  private stepDisc(e: Ent, own: Seat) {
    let left = DT;
    for (let i = 0; i < 3 && left > 1e-5; i++) {
      const sp = Math.hypot(e.vx, e.vy, e.vz), d = { x: e.vx / sp, y: e.vy / sp, z: e.vz / sp };
      const t = this.world.trace(e.x, e.y, e.z, e.x + e.vx * left, e.y + e.vy * left, e.z + e.vz * left, 0, 0, tr, bulletFilter), len = sp * left * t.t, b = t.brush;
      const n = { x: t.nx, y: t.ny, z: t.nz, t: t.t, px: t.x, py: t.y, pz: t.z };
      for (const s of this.seats) {
        if (!s.ps.alive || (s === own ? !e.bounces : s.team === own.team)) continue;
        const h = hitBody(e, d, s.ps); // a disc is wide, so also try either side
        const h2 = h.t <= len ? h : [-DISC.radius, DISC.radius].map((k) => hitBody({ x: e.x + d.z * k, y: e.y, z: e.z - d.x * k }, d, s.ps)).find((q) => q.t <= len) ?? h;
        if (h2.t <= len + 0.5) {
          const dmg = Math.min(DISC.maxDamage, e.dmg! + DISC.perBounce * e.bounces!) * (h2.part === 'head' ? WEAPONS.ricochet.head : 1);
          if (s !== own) { own.stats.hits++; }
          this.damage(s, own, s === own ? dmg * 0.5 : dmg, 'ricochet', h2.part === 'head', e.x + d.x * h2.t, e.y + d.y * h2.t, e.z + d.z * h2.t);
          e.t = 0; return;
        }
      }
      for (const o of this.ents) if (this.seats[o.o].team !== own.team && o !== e && (o.k === 'decoy' || o.k === 'double') && hitBody(e, d, { x: o.x, y: o.y, z: o.z, duck: 0 }).t <= len) { this.popEnt(o); e.t = 0; return; }
      e.x = n.px; e.y = n.py; e.z = n.pz;
      if (n.t >= 1) return;
      if (b?.obj) {
        this.hurtObject(b.obj, 28, own);
      }
      if (++e.bounces! > (e.maxBounces ?? DISC.bounces)) { e.t = 0; this.fx('pop', e.o, e.x, e.y, e.z); return; }
      const k = 2 * (e.vx * n.x + e.vy * n.y + e.vz * n.z);
      e.vx -= n.x * k; e.vy -= n.y * k; e.vz -= n.z * k; e.x += n.x * 0.1; e.y += n.y * 0.1; e.z += n.z * 0.1;
      e.st = e.bounces!; left *= 1 - n.t; this.fx('bounce', e.o, e.x, e.y, e.z);
    }
  }

  private unphase(o: Placed) {
    // Never close on top of somebody
    o.phase = 0;
    const bs = brushesFor(o);
    const hit = this.seats.some((s) => s.ps.alive && bs.some((b) => { const w = new World(); w.dynamics = [b]; return !w.free(s.ps.x, s.ps.y, s.ps.z, HULL.half + 2, HULL.stand); }));
    if (hit) { o.phase = this.tick + 8; return; }
    this.syncObject(o); this.all({ k: 'phase', id: o.id, on: false });
  }

  // ---------- win conditions ----------
  inZone(p: PState) { const z = this.map.zone; return p.alive && Math.hypot(p.x - z.x, p.z - z.z) < RULES.zoneRadius && p.y < z.y + 70; }
  private stepRules() {
    const dead = [0, 1].map((t) => !this.seats.some((s) => s.team === t && s.ps.alive));
    if (dead[0] || dead[1]) { this.endRound(dead[0] && dead[1] ? -1 : dead[0] ? 1 : 0, dead[0] && dead[1] ? 'Both down' : 'Elimination'); return; }
    if (!this.zoneOpen && this.left <= RULES.zoneOpensAt) { this.zoneOpen = true; this.all({ k: 'zone' }); }
    if (this.zoneOpen) {
      const inz = [0, 1].map((t) => this.seats.some((s) => s.team === t && this.inZone(s.ps)));
      for (const i of [0, 1]) {
        if (inz[i] && !inz[1 - i]) this.zone[i] += DT; else if (!inz[i]) this.zone[i] = Math.max(0, this.zone[i] - DT * 0.5);
        if (this.zone[i] >= RULES.zoneHold) { this.endRound(i, 'Zone captured'); return; }
      }
      if (this.left <= 0) {
        this.over += DT;
        if (this.tick % 32 === 0) for (const s of this.seats) if (!this.inZone(s.ps) || this.over > 25) this.damage(s, null, RULES.overtimeDrain / 2, 'overtime', false, s.ps.x, s.ps.y, s.ps.z);
      }
    }
  }

  // ---------- output ----------
  private all(e: Ev) { for (const s of this.seats) s.ev.push(e); }
  private fx(n: Extract<Ev, { k: 'fx' }>['n'], p: number, x: number, y: number, z: number) { this.all({ k: 'fx', n, p, x: n2(x), y: n2(y), z: n2(z) }); }
  private sound(s: Seat, k: 'step' | 'land' | 'jump' | 'slide' | 'dash' | 'reload', range: number, vol: number) {
    for (const f of this.seats) if (f !== s) {
      const d = dist3((this.view(f) ?? f).ps, s.ps), mate = f.team === s.team;
      if (d >= range) continue;
      f.ev.push({ k, p: s.id, x: n2(s.ps.x), y: n2(s.ps.y), z: n2(s.ps.z), vol: mate ? vol * 0.35 : vol, ripple: (!mate && d < (CHARACTERS[f.char].mods.hearing ?? 0)) || undefined }); // teammates are quiet, so a loud step is a rival's
      if (this.phase === 'live' && !mate) f.brain?.hear(s.ps.x, s.ps.y, s.ps.z);
    }
  }
  /** Passes a rival's position on to the bots on this player's team, and to the player's own one when asked to. */
  tell(s: Seat, at: V3, self = false) { for (const o of this.seats) if (o.team === s.team && (self || o !== s) && o.ps.alive) o.brain?.hear(at.x, at.y, at.z); }

  // ---------- after going down ----------
  /** The teammate somebody watches while they are down. */
  view(s: Seat): Seat | null { const w = this.seats[s.watch]; return s.ps.alive || !w ? null : w; }
  private watchNext(s: Seat) {
    const n = this.seats.length; s.watch = -1;
    for (let i = 1; i < n; i++) { const o = this.seats[((s.watched ?? s.id) + i) % n]; if (o !== s && o.team === s.team && o.ps.alive) { s.watch = s.watched = o.id; return; } }
  }
  private noise(x: number, y: number, z: number, range: number, by: number) { if (by >= 0) for (const f of this.foes(this.seats[by])) if (dist3(f.ps, { x, y, z }) < range) f.brain?.hear(x, y, z); }

  /** What a player may know about another one now. Teammates are always known. Whoever is down knows what the teammate they watch knows. */
  rival(s: Seat, f = this.foe(s)): Rival | null {
    if (!f) return null;
    const v = this.view(s) ?? s, mate = f.team === s.team, p = f.ps, d = dist3(p, v.ps), eye = eyePos(v.ps), at = { x: p.x, y: p.y + 45, z: p.z };
    const shown = !mate && (this.tick < f.revealed || (d < this.smokeSight(v) && this.world.sees(eye, at) && this.smoked(eye, at)));
    // A changed client must not be able to show a rival behind a wall, so a hidden rival is not sent at all
    if (this.phase === 'live' && p.alive && v.ps.alive && !mate && !shown) {
      // With many players, pairs take turns to be checked. A glimpse lasts half a second, so nobody flickers
      if ((this.seats.length < 5 || (Math.floor(this.tick / (this.opts.snapEvery ?? 1)) + f.id) % 3 === 0 || v.seen[f.id] === undefined) && this.inSight(v, f)) v.seen[f.id] = this.tick;
      v.seen[f.id] ??= -1e9; if (this.tick - v.seen[f.id] > TICK / 2) return null;
    }
    const w = weaponOf(p), ago = f.act ? (this.tick - f.act.at) * DT : 0, acting = f.act && p.alive && ago < MOTION_TIME[motionOf(f.act.id)];
    return { x: n2(p.x), y: n2(p.y), z: n2(p.z), vx: n2(p.vx), vy: n2(p.vy), vz: n2(p.vz), yaw: n2(p.yaw), pitch: n2(p.pitch), duck: n2(p.duck), ground: p.ground, weapon: p.weapons[p.slot], fit: p.fits[p.slot], slide: p.slideT > 0, alive: p.alive, scope: n2(p.scope), lean: n2(p.lean), sprintT: n2(p.sprintT), vault: p.vaultT > 0, reload: p.reloadT > 0, revealed: shown, hp: p.alive ? 1 : 0,
      act: acting ? [f.act!.id, n2(ago)] : null, hold: this.phase === 'live' ? heldAct(p, [!!(p.prev & B.G1), !!(p.prev & B.G2), !!(p.prev & B.ABILITY)], this.outOf(f)) : null, load: p.reloadT > 0 ? n2(1 - p.reloadT / w.reload) : 0, draw: n2(Math.min(1, p.drawT / w.draw)) };
  }
  private flush() {
    if (this.tick % (this.opts.snapEvery ?? 1)) return;
    const en: EntNet[] = this.ents.map((e) => [e.id, e.k, e.o, n2(e.x), n2(e.y), n2(e.z), n2(e.yaw), n2(e.t), e.st, ...(e.ps ? this.shown(e.ps) : [])] as EntNet);
    let up = 0; for (const s of this.seats) if (s.ps.alive) up |= 1 << s.id;
    for (const s of this.seats) {
      if (s.send === NOBODY) { s.ev = []; continue; }
      if (s.watch >= 0 && !this.seats[s.watch]?.ps.alive) this.watchNext(s);
      const pl = this.seats.flatMap((f) => { const r = f === s ? null : this.rival(s, f); return r ? [packRival(f.id, r)] : []; });
      s.send({ t: 's', k: this.tick, a: s.ack, me: this.opts.snapEvery ? slim(s.ps) : s.ps, pl, w: this.view(s)?.id ?? -1, up, en, ev: s.ev, ph: this.phase, tl: n2(this.left), zp: [n2(this.zone[0]), n2(this.zone[1])], zo: this.zoneOpen, pr: (this.tick < s.scan! ? 1 : 0) | (this.tick < s.jammed ? 2 : 0) | (s.teleAt ? 4 : 0) });
      s.ev = [];
    }
  }
}
/** A copy with fewer digits for the network. Whole ticks survive exactly, so timers end when the referee's do. */
function slim(p: PState): PState { const o = { ...p } as unknown as Record<string, unknown>; for (const k in o) { const v = o[k]; if (typeof v === 'number') o[k] = Math.round(v * 1e6) / 1e6; } for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'step', 'punchP', 'punchY']) o[k] = Math.round((o[k] as number) * 1e4) / 1e4; return o as unknown as PState; }
export interface Seat { watch: number; watched?: number; held: number; next?: CharId; // held: buttons down last tick, next: the fighter from the next round on
  scan?: number; ult: number; ultAt: number; seen: number[]; touch: boolean; act?: { id: ActId; at: number } | null }

const qt = newTrace();
/** Where a wall or crate dropped in a hurry goes: on the floor where you look, 62 to 170 units ahead. */
export function quickSpot(p: PState, world: World, kind: ObjKind) {
  const d = dirFrom(p.yaw, p.pitch), l = Math.hypot(d.x, d.z) || 1, ey = eyeOf(p);
  let far = 95;
  if (d.y < -0.05) far = clamp(((ey - p.y) / -d.y) * l, 64, 170);
  far = Math.max(far, 34 + OBJECTS[kind].d / 2 + 16);
  const t = world.trace(p.x, ey, p.z, p.x + (d.x / l) * far, ey, p.z + (d.z / l) * far, 0, 0, qt);
  return { kind, x: t.x, y: p.y, z: t.z, rot: Math.round(p.yaw / (Math.PI / 12)) };
}
export { GRAV_R };
