// One match on screen: prediction, reconciliation, camera, and everything the referee's events set off.
import * as T from 'three';
import { applyMove } from '../shared/attachments.ts';
import { CHARACTERS } from '../shared/characters.ts';
import { DEFAULT_BUILD, DT, HULL, MOVE, RULES, TICK, type Sizes } from '../shared/config.ts';
import { GADGETS } from '../shared/gadgets.ts';
import { quickSpot } from '../shared/match.ts';
import { worldFor, type MapDef } from '../shared/maps.ts';
import { arenaFor } from '../shared/maps-large.ts';
import { actOf, heldAct, type ActId, type Out } from '../shared/motions.ts';
import { clamp, dirFrom, lerp, wrap, yawTo, pitchTo } from '../shared/math.ts';
import { Nav } from '../shared/nav.ts';
import { brushesFor, BUILD_KINDS, OBJECTS, ROT_STEPS, type ObjKind, type Placed } from '../shared/objects.ts';
import { checkPlacement, type PlaceAsk, type PlaceCtx, type Verdict } from '../shared/placement.ts';
import { snapPlacement } from '../shared/snap.ts';
import { applyKick, B, clonePlayer, currentSpread, eyeOf, eyePos, newOut, shotDir, stepPlayer, ultOn, weaponOf, type Cmd, type Field, type PState, type StepEnv } from '../shared/player.ts';
import { openRival, type EntNet, type Ev, type Phase, type Rival, type SeatInfo, type ServerMsg } from '../shared/protocol.ts';
import type { Worn } from '../shared/skins.ts';
import { WEAPONS } from '../shared/weapons.ts';
import { bulletFilter, newTrace, type World } from '../shared/world.ts';
import type { Sound } from './audio.ts';
import { Board } from './board.ts';
import { Fx } from './fx.ts';
import type { Hud } from './hud.ts';
import type { Input } from './input.ts';
import type { Link } from './link.ts';
import { Other } from './others.ts';
import { buildBody, type Body } from './models.ts';
import { piecePictures } from './pieces.ts';
import { saveSettings, type Settings } from './settings.ts';
import { Stage, TEAM, type Quality } from './stage.ts';
import { ViewModel } from './viewmodel.ts';

type Snap = Extract<ServerMsg, { t: 's' }>;
const tr = newTrace(), FRONT = 6; // a new piece faces the rival's side

const TRACER: Record<string, [number, number]> = { revolver: [0xffd9a0, 1.1], pistol: [0xffe7b0, 0.6], autopistol: [0xffe28a, 0.5], shotgun: [0xffc98a, 0.45], smg: [0xffe7b0, 0.5], carbine: [0xffdf9a, 0.7], longrifle: [0xcdf2ff, 1.8] };

export class Game {
  sizes: Sizes = [1, 1]; others = new Map<number, Other>(); // everyone else, by seat
  /** The team this player is on. */
  get side() { return this.seats[this.you]?.team ?? 0; }
  get teams() { return this.sizes[0] + this.sizes[1] > 2; }
  get waiting() { return this.seats.length < this.sizes[0] + this.sizes[1]; }
  mate(seat: number) { return this.seats[seat]?.team === this.side; }
  /** The teammate on screen after going down, or -1. */
  get watching() { return this.me && !this.me.alive && this.deadT > 1.1 ? this.snap?.w ?? -1 : -1; }
  landed = 0; // hits on the rival this match, used for crate points
  you = 0; map!: MapDef; world!: World; nav!: Nav; stage!: Stage; fx!: Fx; vm!: ViewModel; seats: SeatInfo[] = []; round = 1; rounds = 7; code = ''; ready = false; phase: Phase = 'wait'; left = 0; snap: Snap | null = null; objects = new Map<number, Placed>();
  me!: PState; cam = new T.PerspectiveCamera(70, 1, 1.5, 9000); paused = false; item: ObjKind | null = null; rot = FRONT; board!: Board; spot: { x: number; z: number } | null = null; hover = 0; pictures = new Map<ObjKind, string>(); high = 0; private show = false; ghostOk = false; ghostWhy = ''; fps = 60; ping = 0;
  private prev!: PState; private pend: Cmd[] = []; private seq = 0; private acc = 0; private err = new T.Vector3(); private rk = 0; private killer = -1; private eye: { x: number; y: number; z: number; yaw: number; pitch: number; of: number } | null = null; private batch: Cmd[] = []; private doubles = new Map<number, { b: Body; x: number; y: number; z: number; yaw: number; sp: number; act: ActId | null; t: number }>(); private lastAct: { id: ActId; at: number } | null = null; private punch = 0; private shake = 0; private deadT = 0; private ghostT = 0; private roll = 0; private bob = 0; private stride = 0; private snapEvery = 1; private step = 0; private lastLeft = 0; private won = 0; private reloadStage = 0; private lastWhiz = 0; private lastDry = 0; private sent = 0;
  constructor(private r: T.WebGLRenderer, public link: Link, private s: Settings, private input: Input, private snd: Sound, private hud: Hud, private quality: Quality, private env3: T.Texture | null) { link.onmsg = (m) => this.msg(m); link.onstate = (t) => hud.wait(t); snd.occluded = (p) => { if (!this.ready) return false; const c = this.cam.position; return this.world.trace(c.x, c.y, c.z, p.x, p.y + 30, p.z, 0, 0, newTrace()).t < 1; }; this.pinger = setInterval(() => { if (!link.local) link.send({ t: 'ping', c: performance.now() }); }, 2000); }
  private pinger: ReturnType<typeof setInterval>;

  private msg(m: ServerMsg) {
    switch (m.t) {
      case 'full': this.setup(m); break;
      case 'seats': this.seats = m.seats; this.round = m.round; this.ot = m.ot; this.hud.seats(this); break;
      case 'pong': this.ping = performance.now() - m.c; break;
      case 'err': this.hud.fail(m.why); break;
      case 's': this.onSnap(m); break;
    }
  }
  private setup(m: Extract<ServerMsg, { t: 'full' }>) {
    const was = this.side, same = !!this.stage && this.phase === 'wait' && !this.ready && !m.objects.length && this.map.id === m.map && this.sizes.join() === m.sizes.join();
    applyMove(m.move); this.you = m.you; this.seats = m.seats; this.sizes = m.sizes; this.batch = []; this.round = m.round; this.ot = m.ot; this.rounds = m.rounds; this.every = m.build; this.code = m.code; this.snapEvery = m.snapEvery;
    if (same && was === this.side) { this.hud.begin(this); return; } // people coming and going before the start change nothing in the arena
    this.map = arenaFor(m.map, m.sizes); this.world = worldFor(this.map); this.nav = new Nav(this.map, this.world); this.objects.clear(); this.stage = new Stage(this.map, this.quality, this.side, this.env3); this.stage.teamOf = (s) => this.seats[s]?.team ?? s; this.board = new Board(this.map, this.side); this.pictures = piecePictures(this.r, BUILD_KINDS, TEAM.me, this.stage.paint); this.item = this.spot = null; this.high = 0; this.fx = new Fx(this.stage.scene, this.quality === 'low'); this.lastAct = null;
    this.stage.handOf = (seat) => (seat === this.you ? (this.me?.alive && this.vm.ready ? this.vm.handWorld(this.cam, new T.Vector3()) : null) : this.others.get(seat)?.hand() ?? null);
    this.vm = new ViewModel(CHARACTERS[m.seats[m.you].char].color, this.map.look.sun, this.map.look.sky, this.env3); this.vm.worn = m.seats[m.you].skins ?? {}; for (const o of m.objects) this.addObj(o); this.ready = false; this.pend = []; this.others.clear(); this.doubles.clear(); this.phase = 'wait'; this.input.yaw = this.map.spawns[this.side].yaw; this.input.pitch = 0; this.hud.begin(this);
  }
  private addObj(o: Placed) { this.dropObj(o.id); const b = brushesFor(o); this.objects.set(o.id, o); this.world.dynamics.push(...b); this.nav.refresh(b); this.stage.setObject(o); }
  private dropObj(id: number) { const old = this.world.dynamics.filter((b) => b.obj === id); this.objects.delete(id); if (!old.length) return; this.world.dynamics = this.world.dynamics.filter((b) => b.obj !== id); this.nav.refresh(old); this.stage.dropObject(id); }

  // ---------- from the referee ----------
  private onSnap(m: Snap) {
    if (!this.stage) return; this.snap = m; if (m.ph !== this.phase) this.onPhase(m.ph); this.left = m.tl; this.world.gateOn = m.ph === 'build';
    for (const n of m.pl) { let o = this.others.get(n[0]); if (!o) this.others.set(n[0], (o = new Other(this.teams, this.quality === 'low'))); o.push(m.k, openRival(n)); } for (const o of this.others.values()) if (o.last < m.k) o.lose(); // out of sight
    for (const e of m.ev) this.event(e);
    if (!this.ready) { this.me = clonePlayer(m.me); this.prev = clonePlayer(m.me); this.ready = true; this.rk = m.k; this.seq = Math.max(this.seq, m.a); this.input.yaw = m.me.yaw; return; }
    // Take the referee's answer, then replay what it has not seen yet
    const was = { x: this.me.x, y: this.me.y, z: this.me.z }; this.pend = this.pend.filter((c) => c.s > m.a); const p = clonePlayer(m.me);
    for (const c of this.pend) { const o = newOut(); stepPlayer(p, c, this.env(), o); for (let i = 0; i < o.shots; i++) applyKick(p, c.s); }
    const dx = was.x - p.x, dy = was.y - p.y, dz = was.z - p.z, d = Math.hypot(dx, dy, dz); if (d > 90) { this.err.set(0, 0, 0); this.prev = clonePlayer(p); } else if (d > 0.01) { this.err.x += dx; this.err.y += dy; this.err.z += dz; this.prev.x -= dx; this.prev.y -= dy; this.prev.z -= dz; if (this.err.length() > 60) this.err.set(0, 0, 0); } this.me = p;
  }
  /** Everyone else in sight and standing, where the referee last had them. */
  private near() { const a: Rival[] = []; for (const o of this.others.values()) { const r = o.latest; if (r?.alive) a.push(r); } return a; }
  private env(): StepEnv { const f: Field[] = []; for (const e of this.snap?.en ?? []) if (e[1] === 'gravity' || e[1] === 'pad') f.push({ k: e[1], x: e[3], y: e[4], z: e[5], yaw: e[6] }); return { world: this.world, fields: f, others: this.near(), armed: this.phase === 'live', frozen: this.phase === 'build' || this.phase === 'count' || this.phase === 'wait' || this.phase === 'done' }; }
  private onPhase(p: Phase) {
    this.show = p === 'count' && this.phase === 'build'; this.phase = p; if (p === 'build' || p === 'count') { this.pend = []; this.deadT = 0; this.eye = null; this.input.yaw = this.map.spawns[this.side].yaw; this.input.pitch = 0; this.err.set(0, 0, 0); this.ready = false; for (const o of this.others.values()) o.up(); }
    if (p === 'build') { this.item = this.spot = null; this.rot = FRONT; this.board.reset(); this.fx.clearMarks(); this.input.cx ||= innerWidth / 2; this.input.cy ||= innerHeight / 2; this.input.release(); }
    this.input.board = p === 'build' ? { tap: (x, y) => this.tapAt(x, y), drag: (x, y) => this.dragBy(x, y), pinch: (k, x, y) => { this.board.pinch(k); this.board.drag(x, y, innerHeight); } } : null; if (p === 'live') this.snd.play('go'); if (p !== 'build') this.stage.showGhost(null, 'ok'); this.hud.phase(this);
  }
  private event(e: Ev) {
    const mine = 'p' in e && e.p === this.you, who = 'p' in e ? this.others.get(e.p) : undefined, fx = this.fx, wallC = this.map.look.prop;
    switch (e.k) {
      case 'shot': {
        const foe = new T.Vector3(); if (!mine) { if (who?.shown && !e.fake) { who.body!.muzzle(foe); } else foe.set(e.o[0], e.o[1] - 6, e.o[2]); this.snd.shot(e.w, { x: e.o[0], y: e.o[1], z: e.o[2] }, e.quiet); if (e.w !== 'blade' && !e.quiet) fx.muzzle(foe, e.w === 'shotgun' || e.w === 'longrifle' ? 46 : 28, false); }
        if (!mine && !e.fake) who?.body?.fire(e.w); if (e.fake) for (const d of this.doubles.values()) if (Math.hypot(d.x - e.o[0], d.z - e.o[2]) < 60) d.b.fire(e.w); // a decoy's false shots kick like real ones
        for (const r of e.r) { if (e.w !== 'blade' || r[6] === 2) fx.impact(r, wallC); if (!mine && e.w !== 'blade') { const b = new T.Vector3(r[0], r[1], r[2]), t = TRACER[e.w]; if (t && !e.quiet) fx.tracer(foe, b, t[0], t[1] * 1.5, e.w === 'longrifle' ? 0.35 : 0.1); if (!this.mate(e.p)) this.whiz(foe, b); } }
        if (e.r.length && e.r[0][6] === 1) this.snd.play('impact', { x: e.r[0][0], y: e.r[0][1], z: e.r[0][2] }, 0.6); break;
      }
      case 'hit': this.landed++; if (!e.decoy) this.closest(e)?.body?.flinch(); this.hud.hit(e, this.cam); this.snd.reward(e.decoy ? 'double' : e.kill ? (e.head ? 'headKill' : 'kill') : e.head ? 'head' : 'body'); break;
      case 'hurt': this.hud.hurt(e.amt, yawTo(e.x - this.me.x, e.z - this.me.z), this); this.snd.play('hurt', null, 1); this.shake = Math.min(1, this.shake + e.amt / 60); break;
      case 'die': if (mine) { this.deadT = 0.001; this.killer = e.by === this.you ? -1 : e.by; } else { who?.fell(e.dx, e.dz); fx.burst(e.x, e.y + 45, e.z, e.dx, 0.6, e.dz, 40, 220, 0xff6a45, 5, 0.7); } this.hud.death(e, this); break;
      case 'step': this.snd.step(e, e.vol, e.y > 60 && this.map.id === 'overpass'); if (e.ripple) fx.ring(e.x, e.y, e.z, 34, TEAM.foe, 0.7, true); break;
      case 'land': case 'jump': case 'slide': case 'dash': this.snd.play(e.k, e, e.vol); break;
      case 'reload': this.snd.play('out', e, e.vol); break;
      case 'obj': this.addObj(e.o); this.snd.play('place', this.phase === 'build' ? null : e.o, 0.8); if (e.o.owner === this.you) this.snd.done('place'); fx.ring(e.o.x, e.o.y, e.o.z, 70, this.mate(e.o.owner) ? TEAM.me : TEAM.foe, 0.4); break;
      case 'objx': { const o = this.objects.get(e.id); if (o && e.broke) { const d = OBJECTS[o.kind]; fx.debris(o.x, o.y, o.z, d.w * 0.7, d.h, new T.MeshStandardMaterial({ color: d.mat === 'wood' ? 0xc99455 : d.mat === 'metal' ? 0x8fa3a8 : 0xd9d6cd, roughness: 0.8 }), this.quality === 'low' ? 7 : 16); this.snd.play('break', o); } this.dropObj(e.id); break; }
      case 'objh': { const o = this.objects.get(e.id); if (o) o.hp = e.hp; break; }
      case 'phase': { const o = this.objects.get(e.id); if (o) { o.phase = e.on ? 1 : 0; for (const b of this.world.dynamics) if (b.obj === e.id) b.off = e.on; this.stage.phase(e.id, e.on); } break; }
      case 'fx': this.fxEvent(e); break;
      case 'deny': this.vm.refuse(); this.lastAct = null; this.hud.toast(e.why); this.snd.play('deny'); break;
      case 'zone': this.hud.banner('Zone open', 'Hold the centre for five seconds to win the round', 2.6); this.snd.play('zone'); break;
      case 'round': { const w = e.win === this.side; const over = (this.seats.find((s) => s.team === e.win)?.score ?? 0) + 1 >= Math.ceil(this.rounds / 2); if (e.win < 0) this.snd.play('zone'); else this.snd.reward(over ? (w ? 'matchWin' : 'matchLose') : w ? 'roundWin' : 'roundLose'); this.hud.roundEnd(e.win, e.why, this); this.won = w ? 1 : 0; break; }
    }
  }
  /** Whoever stands nearest to a point, for a hit that landed there. */
  private closest(p: { x: number; z: number }) { let best: Other | undefined, d = 1e9; for (const [id, o] of this.others) if (o.now && !this.mate(id)) { const q = Math.hypot(o.now.x - p.x, o.now.z - p.z); if (q < d) { d = q; best = o; } } return best; }
  private whiz(a: T.Vector3, b: T.Vector3) { const c = this.cam.position, d = b.clone().sub(a), t = clamp(c.clone().sub(a).dot(d) / d.lengthSq(), 0, 1), p = a.clone().addScaledVector(d, t); if (t < 1 && p.distanceTo(c) < 60 && performance.now() - this.lastWhiz > 60) { this.lastWhiz = performance.now(); this.snd.play('whiz', p, 0.9); } }
  private fxEvent(e: Extract<Ev, { k: 'fx' }>) {
    const f = this.fx, c = this.mate(e.p) ? TEAM.me : TEAM.foe, own = e.p === this.you && Math.hypot(e.x - this.me.x, e.z - this.me.z) < 40;
    if (e.n !== 'jam') this.snd.play(e.n, own && e.n !== 'boom' ? null : e, 1);
    if (e.n === 'ult') { const who = this.seats[e.p], u = CHARACTERS[who.char].ultimate; f.ring(e.x, e.y - 38, e.z, 160, c, 0.8, true); if (e.p === this.you) this.hud.toast(u.name); else if (!this.mate(e.p)) { if (this.teams) this.hud.toast(`Rival ${who.name}: ${u.name}`); else this.hud.banner(u.name, u.counter, 2.2); } }
    if (e.n === 'boom') { f.boom(e.x, e.y, e.z); const d = Math.hypot(e.x - this.me.x, e.y - this.me.y, e.z - this.me.z); this.shake = Math.min(1, this.shake + Math.max(0, 1 - d / 700)); }
    if (e.n === 'pop') f.burst(e.x, e.y + 10, e.z, 0, 0.5, 0, 24, 130, 0x9fe8e0, 5, 0.5); if (e.n === 'ping') f.ring(e.x, e.y, e.z, 330, c, 0.8); if (e.n === 'scan') f.ring(e.x, e.y, e.z, 1400, c, 1.2, true); if (e.n === 'tele') { f.burst(e.x, e.y + 36, e.z, 0, 1, 0, 40, 130, 0xb7fff2, 6, 0.7); f.ring(e.x, e.y, e.z, 60, c, 0.5); } if (e.n === 'pad') f.ring(e.x, e.y, e.z, 70, 0xffffff, 0.4); if (e.n === 'plant') f.ring(e.x, e.y, e.z, 26, c, 0.3); if (e.n === 'hum') f.ring(e.x, e.y, e.z, 50, c, 0.6); if (e.n === 'bounce') f.burst(e.x, e.y, e.z, 0, 0.3, 0, 5, 90, 0xffc27a, 3, 0.25);
  }

  // ---------- local simulation ----------
  private tick() {
    const inp = this.input; let bits = inp.bits(); if (this.phase === 'build') bits = 0; else if (inp.touch && this.s.autofire && this.wantFire && (weaponOf(this.me).auto || !(this.me.prev & B.FIRE))) bits |= B.FIRE;
    if (inp.touch && this.s.autoLean && MOVE.lean && bits & B.ALT && !(bits & (B.LEANL | B.LEANR))) bits |= this.corner();
    const c: Cmd = { s: ++this.seq, b: bits, y: inp.yaw, p: inp.pitch, v: this.rk, w: inp.slot }; inp.slot = -1; this.prev = clonePlayer(this.me); const o = newOut(), p = this.me, was = p.slot;
    if (this.phase === 'live' && p.ammo[p.slot] === 0 && p.reserve[p.slot] === 0 && c.w < 0 && p.slot < 2) c.w = p.slot === 0 && p.ammo[1] + p.reserve[1] > 0 ? 1 : 2;
    stepPlayer(p, c, this.env(), o); for (let i = 0; i < o.shots; i++) this.localShot(c.s);
    const did = o.dashed ? 'dash' : o.use >= 0 ? actOf(p, o.use, this.out) : null; if (did) { this.vm.act(did); this.lastAct = { id: did, at: performance.now() }; } // at once, without waiting for the referee
    const s = this.snd; if (o.stepped && p.duck < 0.5) s.step(null, p.char === 'wisp' && ultOn(p) ? 0.15 : p.sprint ? 1.1 : 0.8, p.y > 60 && this.map.id === 'overpass'); if (o.landed > 180) { s.play('land', null, Math.min(1, o.landed / 500)); this.vmDip(o.landed); } if (o.jumped || o.vaulted) s.play('jump', null, 0.7); if (o.slid) s.play('slide', null, 0.8); if (o.dashed) s.play('dash'); if (o.drew || p.slot !== was) s.play('draw'); if (o.reloadShell) s.play('shell'); if (o.reloadDone) s.done('reload'); if (o.reloadDone && weaponOf(p).id === 'longrifle') s.play('boltShut'); if (o.dry) s.play('dry');
    const w = weaponOf(p); if (o.reloadStart) { this.reloadStage = 1; if (w.id === 'longrifle') s.play('boltOpen'); else if (!w.shellReload) s.play(w.id === 'revolver' ? 'casings' : w.id === 'ricochet' ? 'hinge' : w.id === 'smg' ? 'boltOpen' : 'out'); } if (p.reloadT <= 0) this.reloadStage = 0; else if (!w.shellReload) { const t = 1 - p.reloadT / w.reload; if (this.reloadStage === 1 && t > 0.58) { this.reloadStage = 2; s.play(w.id === 'ricochet' ? 'round' : 'in'); } if (this.reloadStage === 2 && t > 0.8) { this.reloadStage = 3; s.play(w.id === 'revolver' ? 'spin' : w.id === 'ricochet' ? 'snap' : w.id === 'smg' ? 'slap' : 'rack'); } }
    this.pend.push(c); if (this.pend.length > 128) this.pend.shift(); this.batch.push(c); const n = this.link.local || !this.teams ? 1 : this.snapEvery; if (this.batch.length >= n) { this.link.send({ t: 'c', c: this.batch }); this.batch = []; } this.link.step?.(); // in a full room, as often as the referee answers
  }
  /** Touch only: which way to lean when cover blocks the view ahead and a lean would clear it. */
  private corner(): number {
    const p = this.me, d = dirFrom(p.yaw, p.pitch), far = (lean: number) => { const e = eyePos({ ...p, lean }), t = this.world.trace(e.x, e.y, e.z, e.x + d.x * 700, e.y + d.y * 700, e.z + d.z * 700, 0, 0, tr); return t.solid ? 0 : t.t * 700; };
    const now = far(0); if (now > 130) return 0; const l = far(-1), r = far(1); return Math.max(l, r) < now + 200 ? 0 : l > r ? B.LEANL : B.LEANR;
  }
  private dip = 0; private vmDip(v: number) { this.dip = Math.min(8, v / 70); this.vm.land(v); }
  private out: Out = (k) => !!this.snap?.en.some((e) => e[1] === k && e[2] === this.you);
  private held(): ActId | null { const b = this.me.prev; return this.phase === 'live' ? heldAct(this.me, [!!(b & B.G1), !!(b & B.G2), !!(b & B.ABILITY)], this.out) : null; }
  private localShot(seq: number) {
    const p = this.me, w = weaponOf(p), at = eyePos(p), eye = new T.Vector3(at.x, at.y, at.z); this.vm.fire(w.quiet); this.snd.shot(w.id, null, w.quiet);
    if (w.id !== 'blade') { const m = this.vm.muzzleWorld(this.cam, new T.Vector3()); if (!w.quiet) this.fx.muzzle(m, 10, true); const t = TRACER[w.id]; if (t && !w.quiet) for (let i = 0; i < w.pellets; i++) { const d = shotDir(p, Math.random() * 6.28, currentSpread(p) * Math.sqrt(Math.random())), h = this.world.trace(eye.x, eye.y, eye.z, eye.x + d.x * 3000, eye.y + d.y * 3000, eye.z + d.z * 3000, 0, 0, tr, bulletFilter); this.fx.tracer(m, new T.Vector3(h.x, h.y, h.z), t[0], t[1], w.id === 'longrifle' ? 0.3 : 0.08); } }
    applyKick(p, seq); this.shake = Math.min(1, this.shake + { shotgun: 0.16, longrifle: 0.2, revolver: 0.12 }[w.id as string]! || 0);
  }

  // ---------- building ----------
  /** Whole steps of 8 units, so that pieces line up easily. */
  private ask(kind: ObjKind): PlaceAsk { const p = this.spot!; return { kind, x: Math.round(p.x / 8) * 8, y: 0, z: Math.round(p.z / 8) * 8, rot: ((this.rot % ROT_STEPS) + ROT_STEPS) % ROT_STEPS }; }
  private own(id: number) { const o = this.objects.get(id); return o && o.owner === this.you ? o : null; }
  private at(x: number, y: number) { return this.board.pick(x, y, innerWidth, innerHeight, this.world); }
  /** Touch: a tap picks up one of your pieces, or puts the held piece there. */
  private tapAt(x: number, y: number) { const p = this.at(x, y); if (!p) return; if (this.own(p.obj)) this.pickUp(p.obj); else if (this.item) this.spot = { x: p.x, z: p.z }; }
  /** Touch: the held piece moves as far as the finger does, wherever the finger is, so the finger never has to cover it. */
  private dragBy(dx: number, dy: number) { if (!this.item || !this.spot) { this.board.drag(dx, dy, innerHeight); return; } const d = this.board.toward(dx, dy, innerHeight); this.spot.x = clamp(this.spot.x + d.x, -this.map.hx, this.map.hx); this.spot.z = clamp(this.spot.z + d.z, -this.map.hz, this.map.hz); }
  /** Touch: pulling a piece out of the panel holds it above the finger. */
  pull(x: number, y: number) { const p = this.at(x, y - 64); if (p) this.spot = { x: p.x, z: p.z }; }
  choose(k: ObjKind | null) { if (this.phase !== 'build') return; this.item = k; this.hover = 0; if (k && this.input.touch && !this.spot) { const p = this.at(innerWidth / 2, innerHeight * 0.55); if (p) this.spot = { x: p.x, z: p.z }; } if (!k) this.spot = null; this.snd.play('ui'); this.hud.item(this); }
  turn(n = 1) { this.rot += 3 * n; this.snd.play('ui'); }
  private pickUp(id: number) { const o = this.own(id); if (!o) return; this.link.send({ t: 'sell', id }); this.item = o.kind; this.rot = o.rot; this.spot = { x: o.x, z: o.z }; this.hover = 0; this.snd.play('pop'); this.hud.item(this); }
  private ctx(build: boolean): PlaceCtx { const ps = [this.me, ...this.near()]; return { map: this.map, world: this.world, nav: this.nav, owner: this.you, side: this.side, from: this.me, players: ps, keepClear: (this.snap?.en ?? []).filter((e) => e[1] === 'beacon' || e[1] === 'pad' || e[1] === 'double').map((e) => ({ x: e[3], y: e[4], z: e[5], r: 34 })), building: build }; }
  private preview(dt: number) {
    this.ghostT -= dt; if (this.ghostT > 0) return; this.ghostT = this.phase === 'build' ? 0.016 : 0.04; const held = this.me.prev, p = this.me; let kind: ObjKind | null = null; const build = this.phase === 'build'; this.ghostWhy = '';
    if (build) {
      if (!this.input.touch) { const q = this.at(this.input.cx, this.input.cy); this.spot = q ? { x: q.x, z: q.z } : null; this.hover = q && !this.hud.over && this.own(q.obj) ? q.obj : 0; }
      if (this.hover) { this.ghostOk = false; this.stage.showGhost(this.objects.get(this.hover)!, 'pick'); return; } kind = this.spot && !this.hud.over ? this.item : null;
    } else if (this.phase === 'live' && p.alive) { if ((held & B.G1 && p.gad[0] === 'wall' && p.gadN[0] > 0) || (held & B.G2 && p.gad[1] === 'wall' && p.gadN[1] > 0)) kind = 'snapwall'; else if (held & B.ABILITY && CHARACTERS[p.char].ability.id === 'fabricate' && p.abN > 0) kind = 'crate'; }
    if (!kind) { this.ghostOk = false; this.stage.showGhost(null, 'ok'); return; }
    const a = build ? this.ask(kind) : quickSpot(p, this.world, kind), key = [a.kind, a.x, a.z, a.rot, this.nav.version, build, build ? this.s.snap : `${p.x | 0},${p.y | 0},${p.z | 0}`].join(); let r = this.checked;
    if (key !== this.checkKey || !r) {
      const was = this.snapped; this.checkKey = key; if (build && this.s.snap) { const q = snapPlacement(a, this.ctx(true)); this.put = q.ask; this.snapped = q.snapped; r = q.verdict; } else { this.put = a; this.snapped = false; r = checkPlacement(a, this.ctx(build)); }
      this.checked = r; if (this.snapped && !was && r.ok) this.snd.play('ui');
    }
    const why = (build && this.cannot(kind)) || (r.ok ? '' : r.why);
    this.ghostOk = !why; this.ghostWhy = why; this.stage.showGhost(r.ok ? r.obj : { id: 0, kind, owner: this.you, x: this.put.x, y: r.y, z: this.put.z, rot: a.rot, hp: 1, max: 1, until: 0, phase: 0 }, why ? 'bad' : 'ok');
  }
  private checkKey = ''; private checked: Verdict | null = null; private put!: PlaceAsk; private snapped = false; // put: where the held piece would go, after snapping
  setSnap() { this.s.snap = !this.s.snap; saveSettings(this.s); this.snd.play('ui'); this.hud.item(this); }
  /** Why this kind of piece can't be bought right now, or nothing. */
  cannot(k: ObjKind): string { const s = this.seats[this.you], d = OBJECTS[k]; if (!s) return ''; if (this.count() >= s.cap) return `All ${s.cap} pieces are placed`; if (d.most && this.count(k) >= d.most) return `Only ${d.most} of these`; return s.budget < d.cost ? 'Not enough budget' : ''; }
  /** Rounds still to play before the next build phase, after the current one. Null when no more building comes. */
  buildIn(): number | null { return this.ot ? null : this.every - 1 - ((this.round - 1) % this.every); }
  ot = false; every = DEFAULT_BUILD;
  count(k?: ObjKind) { let n = 0; for (const o of this.objects.values()) if (o.owner === this.you && !o.until && (!k || o.kind === k)) n++; return n; }
  place() {
    if (this.phase !== 'build') return; if (this.hover) { this.pickUp(this.hover); return; } if (!this.item || !this.spot || this.hud.over) return;
    if (!this.ghostOk) { if (this.phase !== 'build') this.hud.toast(this.ghostWhy || 'Not here'); this.snd.play('deny'); return; }
    this.link.send({ t: 'place', ...this.put }); if (this.input.touch) { this.item = null; this.spot = null; this.hud.item(this); }
  }
  /** Mouse: takes back the piece under the cursor, or puts away the one in hand. Touch: puts it away. */
  remove() { if (this.phase !== 'build') return; if (this.hover) { this.link.send({ t: 'sell', id: this.hover }); this.hover = 0; this.snd.play('pop'); } else if (this.item) this.choose(null); }

  // ---------- drawing ----------
  frame(dt: number, w: number, h: number) {
    if (!this.stage) return; this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.05; const run = this.ready && !this.paused;
    if (run) { this.acc = Math.min(this.acc + dt, 0.12); while (this.acc >= DT) { this.acc -= DT; if (this.ready) this.tick(); else { this.link.step?.(); } } } else if (!this.paused) { this.acc += dt; while (this.acc >= DT) { this.acc -= DT; this.link.step?.(); } }
    if (!this.me) return; const last = this.snap?.k ?? 0, delay = this.link.local ? 1 : this.snapEvery * 1.5 + 1.5, want = last - delay; if (!this.paused) this.rk += dt * TICK; const off = want - this.rk; if (Math.abs(off) > 24) this.rk = want; else this.rk += off * Math.min(1, dt * (this.link.local ? 20 : 3));
    const a = this.ready ? clamp(this.acc / DT, 0, 1) : 1, p = this.me, q = this.prev, e = this.err, P = eyePos(p), Q = eyePos(q); e.multiplyScalar(Math.exp(-dt * 14)); this.dip *= Math.exp(-dt * 9); this.shake *= Math.exp(-dt * 6);
    let x = lerp(Q.x, P.x, a) + e.x, y = lerp(Q.y, P.y, a) + e.y, z = lerp(Q.z, P.z, a) + e.z; if (this.step === 0 || Math.abs(y - this.step) > 30 || !p.ground) this.step = y; else this.step += (y - this.step) * Math.min(1, dt * 28); y = this.step - this.dip; // smooths stairs
    // Steps are felt in the view: a small rise and fall that aiming and the setting take away
    const pace = p.ground && p.slideT <= 0 && MOVE.aiming ? clamp(Math.hypot(p.vx, p.vz) / 300, 0, 1) * this.s.bob * (1 - 0.8 * p.scope) : 0; this.bob += (pace - this.bob) * Math.min(1, dt * 8); this.stride += dt * (8 + 5 * p.sprintT); y -= Math.abs(Math.sin(this.stride)) * 1.5 * this.bob;
    for (const o of this.others.values()) o.at(this.rk); const c = this.cam, W = weaponOf(p), base = 2 * Math.atan(Math.tan((this.s.fov * Math.PI) / 360) * 0.5625), zoom = W.zoom && p.scope > 0 ? lerp(1, W.zoom, p.scope) : 1, fov = 2 * Math.atan(Math.tan(base / 2) / zoom); this.input.scale = zoom > 1.6 || !MOVE.aiming ? (zoom > 1.05 ? this.s.scopeSens / zoom : 1) : 1 / zoom;
    const side = clamp(((p.vx * Math.cos(p.yaw) - p.vz * Math.sin(p.yaw)) / 300) * -0.012, -0.02, 0.02) - (p.slideT > 0 ? 0.05 : 0) - p.lean * 0.16 + (p.vaultT > 0 ? 0.05 : 0) + Math.sin(this.stride) * 0.004 * this.bob; this.roll += (side - this.roll) * Math.min(1, dt * 9); const sh = this.shake * 0.02, live = p.alive || this.phase === 'build';
    if (this.deadT > 0 && !p.alive) { this.deadT += dt; const k = Math.min(1, this.deadT / 0.7); y = lerp(y, p.y + 18, k * k); const t = this.others.get(this.killer)?.now ?? (this.teams ? null : [...this.others.values()][0]?.now) ?? { x: 0, y: 0, z: 0 }; const wy = yawTo(t.x - x, t.z - z), wp = pitchTo(t.x - x, t.y + 40 - y, t.z - z); if (this.deadT > 0.5) { this.input.yaw = wrap(this.input.yaw + wrap(wy - this.input.yaw) * Math.min(1, dt * 4)); this.input.pitch += (wp - this.input.pitch) * Math.min(1, dt * 4); } this.roll = k * 0.35; }
    if (this.high === 0) c.clearViewOffset(); c.near = 1.5; c.position.set(x, y, z); c.rotation.set(this.input.pitch + p.punchP + (Math.random() - 0.5) * sh, this.input.yaw + p.punchY + (Math.random() - 0.5) * sh, this.roll, 'YXZ'); c.fov = (fov * 180) / Math.PI; c.aspect = w / h; if (this.follow(c, dt)) { x = c.position.x; y = c.position.y; z = c.position.z; } this.rise(c, dt, w, h); c.updateProjectionMatrix(); c.updateMatrixWorld(); this.fx.setScale(this.r.domElement.height, c.fov); this.snd.listener(x, y, z, this.eye?.yaw ?? this.input.yaw);
    this.drawOthers(dt); this.drawDoubles(dt); if (run) this.preview(dt); if (this.input.touch) this.assist(dt);
    this.vm.look(this.input.dx, this.input.dy); this.input.dx = this.input.dy = 0; const ents: EntNet[] = this.snap?.en ?? [];
    this.stage.update(dt, this.phase === 'build', this.snap?.zo ?? false, this.snap?.zp ?? [0, 0], ents, c, !!((this.snap?.pr ?? 0) & 1)); this.fx.update(dt, new T.Vector3());
    const cd = Math.ceil(this.left); if ((this.phase === 'count' || (this.phase === 'build' && cd <= 5)) && cd !== this.lastLeft && cd > 0) this.snd.play('tick'); this.lastLeft = cd;
    this.r.autoClear = false; this.r.clear(); this.r.render(this.stage.scene, c);
    if (live && this.phase !== 'done' && p.alive && this.high === 0 && !(W.sight === 'tube' && p.scope > 0.85)) { this.vm.update(dt, { weapon: W.id, fit: p.fits[p.slot], aim: p.scope, speed: Math.hypot(p.vx, p.vz), ground: p.ground, sprint: p.sprint, draw: p.drawT, reload: p.reloadT, duck: p.duck, slide: p.slideT > 0, armed: this.phase !== 'build', side: 1, hold: this.held(), low: MOVE.sprintIn ? p.sprintT : undefined, vault: p.vaultT > 0, drift: clamp((p.vx * Math.cos(p.yaw) - p.vz * Math.sin(p.yaw)) / 250, -1, 1) }, w / h); if (this.phase !== 'build') { this.r.clearDepth(); this.r.render(this.vm.scene, this.vm.cam); } }
    this.hud.frame(this, dt);
  }
  /** Lifts the camera above the arena to build, and after building flies it back down into the player's eyes. */
  private rise(c: T.PerspectiveCamera, dt: number, w: number, h: number) {
    const t = this.phase === 'build' ? 1 : this.show ? clamp((this.left - 2) / 1.3, 0, 1) : 0, k = (this.high = t * t * (3 - 2 * t)), b = this.board; this.stage.above(k, k > 0);
    if (!k) return; b.aim(w, h, this.phase === 'build' ? this.hud.inset() : { l: 0, r: 0, t: 60, b: 10 }, this.phase !== 'build', dt); const q = b.cam;
    c.position.lerp(q.position, k); c.quaternion.slerp(q.quaternion, k); c.fov = lerp(c.fov, q.fov, k); c.near = lerp(1.5, q.near, k * k); if (q.view) c.setViewOffset(w, h, q.view.offsetX * k, q.view.offsetY * k, w, h);
  }
  /** What a player wears on their weapons, on every copy of them, so a decoy never gives itself away. */
  private wornBy(p: number): Worn { return p === this.you || this.s.rivalSkins ? this.seats[p]?.skins ?? {} : {}; }
  private drawOthers(dt: number) {
    for (const [id, o] of this.others) { const q = this.seats[id]; if (q) o.draw(this.stage.scene, dt, q.char, this.mate(id), this.wornBy(id), this.high === 0 && this.phase !== 'over' && id !== this.watching); }
  }
  /** After going down: the camera hangs behind a teammate who is still standing. */
  private follow(c: T.PerspectiveCamera, dt: number): boolean {
    const id = this.watching, r = id >= 0 ? this.others.get(id)?.now : null; if (!r) { this.eye = null; return false; }
    const k = this.eye?.of === id ? 1 - Math.exp(-dt * 12) : 1, e = (this.eye ??= { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, of: id }); e.of = id; e.yaw = wrap(e.yaw + wrap(r.yaw - e.yaw) * k); e.pitch += (r.pitch * 0.7 - e.pitch) * k; e.x += (r.x - e.x) * k; e.y += (r.y + 70 - 18 * r.duck - e.y) * k; e.z += (r.z - e.z) * k;
    const d = dirFrom(e.yaw, e.pitch - 0.12), sx = Math.cos(e.yaw) * 20, sz = -Math.sin(e.yaw) * 20, t = this.world.trace(e.x, e.y, e.z, e.x - d.x * 105 + sx, e.y - d.y * 105, e.z - d.z * 105 + sz, 5, 5, tr, (b) => !b.off && b.mat !== 'clip');
    c.position.set(t.x, t.y + 3, t.z); c.rotation.set(e.pitch - 0.08, e.yaw, 0, 'YXZ'); return true;
  }
  /** A rival's double copies what its owner's hands do, or the motion would tell them apart. */
  private drawDoubles(dt: number) {
    const seen = new Set<number>(); for (const e of this.snap?.en ?? []) { if (e[1] !== 'decoy' && e[1] !== 'double') continue; seen.add(e[0]); let d = this.doubles.get(e[0]); const own = e[2] === this.you, foe = this.others.get(e[2])?.now ?? null; if (!d) { d = { b: buildBody(this.seats[e[2]].char, this.mate(e[2]) ? TEAM.me : TEAM.foe, e[9]!, e[10], this.wornBy(e[2])), x: e[3], y: e[4], z: e[5], yaw: e[6], sp: 0, act: own ? this.lastAct?.id ?? null : foe?.act?.[0] ?? null, t: own ? (performance.now() - (this.lastAct?.at ?? 0)) / 1000 : foe?.act?.[1] ?? 0 }; this.stage.scene.add(d.b.root); this.doubles.set(e[0], d); }
      const k = 1 - Math.exp(-dt * 25), jump = Math.hypot(e[3] - d.x, e[5] - d.z) > 100, nx = jump ? e[3] : lerp(d.x, e[3], k), nz = jump ? e[5] : lerp(d.z, e[5], k), v = Math.min(300, Math.hypot(nx - d.x, nz - d.z) / Math.max(dt, 0.001)); d.sp += (v - d.sp) * 0.2; d.x = nx; d.z = nz; d.y = jump ? e[4] : lerp(d.y, e[4], k); d.yaw += wrap(e[6] - d.yaw) * k; d.b.update(dt, { x: d.x, y: d.y, z: d.z, yaw: d.yaw, pitch: 0, vx: -Math.sin(d.yaw) * d.sp, vz: -Math.cos(d.yaw) * d.sp, duck: 0, ground: true, slide: false, dead: 0, fallX: 0, fallZ: 0, act: d.act && [d.act, (d.t += dt)], hold: own ? null : foe?.hold, load: own ? 0 : foe?.load, draw: own ? 0 : foe?.draw, scope: own ? 0 : foe?.scope }); d.b.root.visible = !own || Math.hypot(d.x - this.cam.position.x, d.z - this.cam.position.z) > 44; } // yours starts inside your own view
    for (const [id, d] of this.doubles) if (!seen.has(id)) { d.b.dispose(); this.doubles.delete(id); }
  }
  /** Touch only: the view turns slower over a visible rival and follows part of their movement. It never snaps. */
  private assist(dt: number) {
    const inp = this.input, k = this.s.assist; inp.friction = 1; this.wantFire = false; if (!k || this.phase !== 'live' || !this.me.alive) return; const c = this.cam.position;
    // A double gets the same help as the real rival, so the help never gives a double away
    const all: { id: number; x: number; y: number; z: number; duck: number }[] = []; for (const [id, o] of this.others) if (o.now?.alive && !this.mate(id)) all.push({ ...o.now, id: -1 - id }); for (const e of this.snap?.en ?? []) { const d = this.doubles.get(e[0]); if (d && !this.mate(e[2])) all.push({ id: e[0], x: d.x, y: d.y, z: d.z, duck: 0 }); }
    const miss = (o: { x: number; y: number; z: number }) => Math.hypot(wrap(yawTo(o.x - c.x, o.z - c.z) - inp.yaw), pitchTo(o.x - c.x, o.y + 48 - c.y, o.z - c.z) - inp.pitch), op = all.sort((a, b) => miss(a) - miss(b))[0]; if (!op) { this.on = false; return; } if (op.id !== this.helped) { this.helped = op.id; this.on = false; }
    const dx = op.x - c.x, dy = op.y + 48 - 14 * op.duck - c.y, dz = op.z - c.z, d = Math.hypot(dx, dy, dz), ay = wrap(yawTo(dx, dz) - inp.yaw - this.me.punchY), ap = pitchTo(dx, dy, dz) - inp.pitch - this.me.punchP, off = Math.hypot(ay, ap), cone = Math.atan(34 / d) + 0.035;
    if (off > cone * 2 || !this.world.sees(c, { x: op.x, y: op.y + 48, z: op.z }) || this.smoked(op)) { this.on = false; return; } const n = 1 - off / (cone * 2); inp.friction = 1 - 0.5 * k * n; const sy = yawTo(dx, dz); if (this.on) { inp.yaw = wrap(inp.yaw + clamp(wrap(sy - this.lastA), -0.05, 0.05) * 0.55 * k * n); inp.yaw = wrap(inp.yaw + ay * Math.min(1, dt * 1.6 * k * n)); inp.pitch += ap * Math.min(1, dt * 1.6 * k * n); } this.lastA = sy; this.on = true;
    if (this.s.autofire) { const ok = off < Math.atan(12 / d); if (ok) this.autoT += dt; else this.autoT = 0; this.wantFire = ok && this.autoT > 0.12; }
  }
  private helped = 0; private on = false; private lastA = 0; private autoT = 0; wantFire = false;
  private smoked(o: { x: number; y: number; z: number }) { const c = this.cam.position; for (const e of this.snap?.en ?? []) if (e[1] === 'smoke') { const dx = o.x - c.x, dy = o.y + 40 - c.y, dz = o.z - c.z, t = clamp(((e[3] - c.x) * dx + (e[4] - c.y) * dy + (e[5] - c.z) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1); if (Math.hypot(c.x + dx * t - e[3], c.y + dy * t - e[4], c.z + dz * t - e[5]) < 90) return true; } return false; }
  destroy() { clearInterval(this.pinger); this.link.close(); this.stage?.scene.traverse((o) => { const m = o as T.Mesh; m.geometry?.dispose?.(); }); this.stage?.sun.shadow.map?.dispose(); }
}
void HULL; void GADGETS; void WEAPONS;
