// Training: the lesson list, the panel that coaches you through a lesson, the practice range, and the tips
// during a first match. The lessons themselves are in shared/lessons.ts.
import * as T from 'three';
import { CHARACTERS, CHAR_IDS, type CharId } from '../shared/characters.ts';
import { applyMove } from '../shared/attachments.ts';
import { DEFAULT_BUILD, FEELS, RULES } from '../shared/config.ts';
import { Drill, harass, pace, WEST, type Lesson } from '../shared/drill.ts';
import { GADGETS, type GadgetId } from '../shared/gadgets.ts';
import { FIRST, GROUPS, LESSONS, RANGE } from '../shared/lessons.ts';
import { weaponOf } from '../shared/player.ts';
import type { ClientMsg, Loadout, ServerMsg } from '../shared/protocol.ts';
import { YARD } from '../shared/yard.ts';
import type { Sound } from './audio.ts';
import type { Game } from './game.ts';
import { h, type Hud } from './hud.ts';
import type { Input } from './input.ts';
import { LocalLink, type Link } from './link.ts';
import { keyName, type Settings } from './settings.ts';

/** A lesson runs inside the page, like a bot match. */
class DrillLink implements Link {
  local = true; onmsg: (m: ServerMsg) => void = () => {}; onstate: (s: string) => void = () => {}; drill: Drill;
  constructor(l: Lesson, o: { name: string; char: CharId; load: Loadout }) {
    applyMove(FEELS.grounded); // the lessons teach the real movement, whatever bot matches are set to
    this.drill = new Drill(l, { ...o, send: (m) => this.onmsg(JSON.parse(JSON.stringify(m))) });
    queueMicrotask(() => { this.drill.sendFull(this.drill.me); this.drill.begin(); });
  }
  send(m: ClientMsg) { this.drill.message(this.drill.me, m); }
  step() { this.drill.step(); }
  close() { this.onmsg = () => {}; }
}

// ---------- what has been learned ----------
const KEY = 'showdown-training';
interface Saved { done: string[]; skipped: boolean }
function load(): Saved { try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return { done: Array.isArray(s.done) ? s.done.filter((x: unknown) => typeof x === 'string') : [], skipped: !!s.skipped }; } catch { return { done: [], skipped: false }; } }

export interface Desk { ui: HTMLElement; s: Settings; input: Input; snd: Sound; hud: Hud; save(): void; begin(l: Link): void; leave(): void; resume(): void; open(small?: boolean): HTMLElement; close(): void; head(c: HTMLElement, t: string, done: () => void, label?: string): void; loadout(): void; settings(): void; game(): Game | null }

// ---------- tips during the first match ----------
interface Tip { say: string; touch?: string; when(g: Game): boolean; done(g: Game): boolean; time?: number }
const live = (g: Game) => g.phase === 'live' && g.me.alive;
const TIPS: Tip[] = [
  { say: 'Put a piece or two where you want cover. Then press {ready} to start.', when: (g) => g.phase === 'build' && g.round === 1, done: (g) => g.phase !== 'build', time: 99 },
  { say: `What you built is still standing. You build again before round ${DEFAULT_BUILD + 1}.`, when: (g) => live(g) && g.round === DEFAULT_BUILD, done: () => false, time: 6 },
  { say: 'Time to build again. Mend what was broken, or try another spot.', when: (g) => g.phase === 'build' && g.round > 1 && !g.ot, done: (g) => g.phase !== 'build', time: 99 },
  { say: 'One round decides it. Everything built is gone, so place new cover.', when: (g) => g.phase === 'build' && g.ot, done: (g) => g.phase !== 'build', time: 99 },
  { say: 'Find your rival. Sprinting is fast but loud, so walk when you get close.', when: live, done: () => false, time: 6 },
  { say: 'Aim before you shoot. Hold {alt}, and stand still for the first bullet.', touch: 'Aim before you shoot. Tap {alt}, and stand still for the first bullet.', when: (g) => live(g) && !!weaponOf(g.me).zoom && g.me.scope < 0.3 && g.me.ammo[g.me.slot] < weaponOf(g.me).mag, done: (g) => g.me.scope > 0.6, time: 6 },
  { say: 'You were hit. The red arc points at whoever did it.', when: (g) => live(g) && g.me.hp < 100, done: () => false, time: 5 },
  { say: 'Running low. Reload with {reload} behind cover, or switch with {w2}.', when: (g) => live(g) && weaponOf(g.me).mag > 3 && g.me.ammo[g.me.slot] <= weaponOf(g.me).mag * 0.3, done: (g) => g.me.reloadT > 0, time: 6 },
  { say: `The centre is open. Stand in it alone for ${RULES.zoneHold} seconds to win.`, when: (g) => live(g) && !!g.snap?.zo, done: () => false, time: 8 },
  { say: 'Hold {g1} to aim your gadget, and let go to use it.', when: (g) => live(g) && g.round > 1 && g.left < RULES.roundTime - 5 && g.me.gadN[0] > 0, done: (g) => g.me.gadCd[0] > 0, time: 8 },
  { say: 'Try your ability with {ability}.', when: (g) => live(g) && g.round > 1 && g.left < RULES.roundTime - 14 && g.me.abN > 0, done: (g) => g.me.abN === 0, time: 8 },
  { say: 'Your ultimate is ready. Use it with {ult}.', when: (g) => live(g) && g.me.ult >= RULES.ultRounds, done: (g) => g.me.ultT > 0, time: 9 },
];

export class School {
  private saved = load(); private tab = 'start'; private lesson: Lesson | null = null; private link: DrillLink | null = null; private firstMatch = false; private tips: Tip[] = []; private tip: Tip | null = null; private tipT = 0;
  private panel = h('div', 'coach hide'); private meter = h('div', 'meter hide'); private way = h('div', 'way hide'); private spray = h('canvas', 'spray hide') as HTMLCanvasElement; private key = ''; private ended = false; private beam: T.Group | null = null; private stage: unknown = null; private shape = { act: 'still', far: 300 };
  constructor(private d: Desk) {
    d.hud.root.append(this.panel, this.meter, this.way, this.spray);
    addEventListener('keydown', (e) => { if (e.code === 'Backspace' && this.link && d.input.active && (e.target as HTMLElement).tagName !== 'INPUT') { e.preventDefault(); this.skip(); } });
  }
  /** A lesson or the range is on screen. */
  get on() { return !!this.link; }
  get free() { return !!this.lesson?.free; }
  private knows(id: string) { return this.saved.done.includes(id); }
  private store() { try { localStorage.setItem(KEY, JSON.stringify(this.saved)); } catch { /* private window */ } }
  private learned(id: string) { if (!this.knows(id)) { this.saved.done.push(id); this.store(); } }

  // ---------- menus ----------
  /** The offer newcomers see above the match settings, until they take it or wave it away. */
  offer(redraw: () => void): HTMLElement | null {
    if (this.saved.skipped || (this.knows('basics') && this.knows(FIRST.id))) return null;
    const half = this.knows('basics'), b = h('div', 'new'), go = h('button', 'go', half ? 'Play your first match' : 'Learn to play', b); go.id = 'learn'; go.onclick = () => { this.d.snd.start(); if (half) this.first(); else this.play('basics'); };
    const r = h('div', 'row', '', b); h('span', '', half ? FIRST.line : 'Three minutes, then a first match.', r); h('button', '', 'I know how', r).onclick = () => { this.saved.skipped = true; this.store(); redraw(); };
    return b;
  }
  open() {
    const { d } = this, c = d.open(); c.classList.add('sc'); d.head(c, 'Training', () => (d.game() ? this.pause() : d.close()));
    const tabs = h('div', 'sc-tabs', '', c), g = GROUPS.find((x) => x.id === this.tab) ?? GROUPS[0];
    for (const x of GROUPS) { const b = h('button', x === g ? 'on' : '', x.name, tabs); h('small', '', `${x.lessons.filter((l) => this.knows(l.id)).length}/${x.lessons.length}`, b); b.onclick = () => { d.snd.start(); d.snd.play('ui'); this.tab = x.id; this.open(); }; }
    h('p', '', g.text, c); const list = h('div', 'sc-list', '', c), next = g.lessons.find((l) => !this.knows(l.id));
    for (const l of g.lessons) {
      const b = h('button', `opt${l === next ? ' next' : ''}`, '', list); b.dataset.lesson = l.id; h('b', '', l.name, b); h('span', '', l.line, b);
      if (l.id.startsWith('gad:')) h('span', 'no', `Counter: ${GADGETS[l.id.slice(4) as GadgetId].counter}`, b);
      if (l.id.startsWith('char:')) { const k = CHARACTERS[l.id.slice(5) as CharId]; h('span', '', `${k.passive.name}. ${k.passive.text}`, b); h('span', '', `${k.ultimate.name}. ${k.ultimate.text}`, b); }
      if (this.knows(l.id)) h('span', 'ok', 'Done. Play again', b);
      b.onclick = () => { d.snd.start(); d.snd.play('ui'); if (l.id === FIRST.id) this.first(); else this.play(l.id); };
    }
    const f = h('div', 'sc-foot', '', c), r = h('button', 'go alt', RANGE.name, f); r.id = 'range'; r.onclick = () => { d.snd.start(); this.play('range'); }; h('span', '', RANGE.line, f);
  }
  /** Replaces the pause menu while a lesson runs. */
  pause() {
    const { d } = this, g = d.game(); if (!g) return; g.paused = true; const c = d.open(true); h('h2', '', this.lesson!.name, c); const b = (t: string, f: () => void, a = 'alt') => (h('button', `go ${a}`, t, c).onclick = f);
    b('Resume', () => d.resume(), ''); c.lastElementChild!.id = 'back'; if (this.free) { b('Set up the range', () => this.setup()); b('Loadout', () => d.loadout()); } else { b('Skip this step', () => { this.skip(); if (!this.ended) d.resume(); }); b('Start again', () => this.play(this.lesson!.id)); }
    b('All lessons', () => this.open()); b('Settings', () => d.settings()); b('Main menu', () => d.leave());
  }
  /** The range: who you are, and what stands in front of you. */
  setup() {
    const { d } = this, D = this.link!.drill, c = d.open(); d.head(c, 'Practice range', () => d.resume(), 'Start');
    const row = <V extends string | number>(label: string, o: [V, string][], cur: V, on: (v: V) => void) => { const f = h('div', 'field', '', c); h('span', '', label, f); const p = h('div', 'pick', '', f); for (const [v, t] of o) h('button', v === cur ? 'on' : '', t, p).onclick = () => { d.snd.play('ui'); on(v); this.arrange(); this.setup(); }; };
    row('Character', CHAR_IDS.map((x) => [x, CHARACTERS[x].name] as [CharId, string]), D.me.char, (v) => { D.message(D.me, { t: 'char', char: v }); });
    const k = CHARACTERS[D.me.char]; for (const [n, t] of [[k.passive.name, k.passive.text], [k.ability.name, k.ability.text], [k.ultimate.name, k.ultimate.text]]) { const p = h('p', '', '', c); h('b', '', n, p); p.append(`  ${t}`); }
    row('Target', [['still', 'Stands still'], ['move', 'Runs side to side'], ['shoot', 'Shoots back']], this.shape.act, (v) => { this.shape.act = v; }); row('Distance', [[150, 'Close'], [300, 'Middle'], [700, 'Far']], this.shape.far, (v) => { this.shape.far = v; });
    const b = h('button', 'go alt', 'Choose weapons and gadgets', c); b.onclick = () => d.loadout();
  }
  private arrange() {
    const D = this.link!.drill, x = YARD.range.start + this.shape.far, z = YARD.range.z, a = this.shape.act;
    D.rivalAt({ x, z, yaw: WEST }, a === 'move' ? pace({ x, z: z - 70 }, { x, z: z + 70 }) : a === 'shoot' ? harass : null);
  }

  // ---------- running ----------
  play(id: string) {
    const l = id === 'range' ? RANGE : LESSONS.find((x) => x.id === id); if (!l) return; const { d } = this; if (d.game()) d.leave();
    this.reset(); this.lesson = l; this.link = new DrillLink(l, { name: d.s.name, char: d.s.char, load: d.s.load }); d.begin(this.link);
    if (l.free) queueMicrotask(() => { this.arrange(); });
  }
  /** A real match against the easiest bot, on the first arena, with tips. */
  first() { const { d } = this; if (d.game()) d.leave(); this.reset(); this.firstMatch = true; this.tips = [...TIPS]; d.begin(new LocalLink({ map: 'kiln', rounds: 5, build: DEFAULT_BUILD, skill: 0, name: d.s.name, char: d.s.char, load: d.s.load })); }
  /** Called when any match ends or is left. */
  reset() { this.lesson = null; this.link = null; this.firstMatch = false; this.tip = null; this.tips = []; this.ended = false; this.key = ''; this.beam = null; this.stage = null; for (const e of [this.panel, this.meter, this.way, this.spray]) e.classList.add('hide'); this.d.hud.root.classList.remove('drill', 'timed'); this.pulse([]); }
  /** The first match is over. Adds what comes next to the result screen. */
  results(c: HTMLElement) { if (!this.firstMatch) return; this.learned(FIRST.id); const b = h('button', 'go alt', 'Learn to move better', c); b.onclick = () => { this.d.leave(); this.tab = 'move'; this.open(); }; }
  private skip() { const D = this.link?.drill; if (!D || this.free) return; D.skip(); this.d.snd.play('ui'); if (D.state === 'end') this.finish(true); }
  private finish(skipped = false) {
    if (this.ended) return; this.ended = true; const { d } = this, l = this.lesson!, g = d.game()!; g.paused = true; this.learned(l.id); if (!skipped) d.snd.reward('roundWin');
    const c = d.open(true); h('h2', '', skipped ? l.name : 'Lesson done', c); if (l.id.startsWith('gad:')) h('p', '', `To beat it: ${GADGETS[l.id.slice(4) as GadgetId].counter}`, c); else if (!skipped) h('p', '', l.line, c);
    const group = GROUPS.find((x) => x.lessons.some((y) => y.id === l.id))!, i = group.lessons.findIndex((y) => y.id === l.id), next = [...group.lessons.slice(i + 1), ...group.lessons.slice(0, i)].find((y) => !this.knows(y.id));
    if (next) { const b = h('button', 'go', next.id === FIRST.id ? 'Play your first match' : `Next: ${next.name}`, c); b.id = 'next'; b.onclick = () => (next.id === FIRST.id ? this.first() : this.play(next.id)); } else h('p', '', `That was the last one in ${group.name}.`, c);
    h('button', 'go alt', 'All lessons', c).onclick = () => { d.leave(); this.tab = group.id; this.open(); }; h('button', 'go alt', 'Start again', c).onclick = () => this.play(l.id); h('button', 'go alt', 'Main menu', c).onclick = () => d.leave();
  }

  // ---------- the panel ----------
  /** Names the control for a word in braces, on the device in use. */
  private control(k: string): string {
    const { s, input } = this.d, p = this.d.game()?.me, b = s.binds as Record<string, string>, gad = (i: number) => (p ? GADGETS[p.gad[i]].name : 'Gadget');
    if (input.touch) { const t: Record<string, string> = { move: 'your left thumb', fwd: 'left thumb up', left: 'left thumb left', right: 'left thumb right', sprint: 'left thumb all the way', walk: 'left thumb halfway', fire: 'Fire', alt: 'Aim', leanL: 'Lean left', leanR: 'Lean right', jump: 'Jump', crouch: 'Crouch', reload: 'Reload', w1: 'Swap', w2: 'Swap', ready: 'Ready', turn: 'Rotate', place: 'Place', remove: 'Remove', items: 'a piece', g1: gad(0), g2: gad(1), ability: p ? CHARACTERS[p.char].ability.name : 'Ability', ult: p ? CHARACTERS[p.char].ultimate.name : 'Ultimate' }; return t[k] ?? k; }
    if (k === 'move') return [b.fwd, b.left, b.back, b.right].map(keyName).join(' '); return ({ fire: 'Left click', alt: 'Right click', place: 'Left click', remove: 'Right click', items: 'the number keys' } as Record<string, string>)[k] ?? (b[k] ? keyName(b[k]) : k);
  }
  private write(e: HTMLElement, text: string) { for (const [i, t] of text.split(/\{(\w+)\}/).entries()) if (i % 2) h('kbd', '', this.control(t), e); else e.append(t); }
  /** Makes the on-screen buttons a step needs stand out. */
  private pulse(keys: string[]) { const map: Record<string, string> = { turn: 'turnb', remove: 'sell', ready: 'readyb', w1: 'swap', w2: 'swap' }, want = keys.map((k) => map[k] ?? k); for (const e of this.d.hud.root.querySelectorAll('.tb')) e.classList.toggle('pulse', want.some((k) => e.classList.contains(k))); }
  private show(say: string, o: { why?: string; note?: string; at?: number; of?: number; good?: boolean; skip?: boolean; bar?: boolean }) {
    const t = this.d.input.touch, key = JSON.stringify([say, o, t, this.d.s.binds]); if (key === this.key) return; this.key = key; const e = this.panel; e.replaceChildren(); e.className = `coach${o.good ? ' good' : ''}${this.lesson?.clock || this.firstMatch ? ' low' : ''}`;
    if (o.of && o.of > 1) { const q = h('div', 'dots', '', e); for (let i = 0; i < o.of; i++) h('i', i < o.at! ? 'on' : i === o.at ? 'now' : '', '', q); }
    this.write(h('div', '', '', e), say); if (o.note) h('div', 'note', o.note, e); else if (o.why) h('i', 'why', o.why, e); if (o.bar) h('i', '', '', h('div', 'bar', '', e));
    if (o.skip) { const b = h('div', 'skip', t ? 'Skip' : 'Backspace skips this step', e); if (t) b.addEventListener('touchstart', (ev) => { ev.preventDefault(); ev.stopPropagation(); this.skip(); }, { passive: false }); }
    this.pulse(t && !o.good ? [...say.matchAll(/\{(\w+)\}/g)].map((m) => m[1]) : []);
  }
  /** Once per drawn frame, after the game. */
  frame(g: Game, dt: number) {
    if (this.firstMatch) { this.coach(g, dt); return; } if (!this.link || !g.me) return; const D = this.link.drill, l = this.lesson!, R = this.d.hud.root;
    R.classList.add('drill'); R.classList.toggle('timed', !!l.clock); if (D.face !== null && g.ready) { this.d.input.yaw = D.face; this.d.input.pitch = 0; D.face = null; }
    this.marker(g, D, dt); if (l.free) { this.show('Everything recharges here. Open the menu to change character, target or loadout.', { why: this.d.input.touch ? undefined : 'Escape opens the menu.' }); return; }
    if (D.state === 'end') { this.finish(); return; } const s = D.step1!, t = this.d.input.touch, good = D.state === 'good', say = t && s.touch ? s.touch : s.say;
    const was = this.key; this.show(good ? 'Good.' : say, { why: good ? undefined : s.why, note: good ? '' : D.note, at: D.i + (good ? 1 : 0), of: l.steps.length, good, skip: !good, bar: !good && D.progress > 0 && D.progress < 1 }); if (good && was !== this.key) this.d.snd.play('ui');
    const b = this.panel.querySelector<HTMLElement>('.bar i'); if (b) b.style.width = `${D.progress * 100}%`;
    const m = good ? undefined : s.meter?.(D); this.meter.classList.toggle('hide', !m); if (m) { if (!this.meter.childElementCount) { h('span', '', '', this.meter); h('i', '', '', h('div', 'bar', '', this.meter)); } this.meter.classList.toggle('good', m.good); this.meter.firstElementChild!.textContent = m.label; this.meter.querySelector<HTMLElement>('i')!.style.width = `${Math.min(1, m.value) * 100}%`; }
    this.pattern(g, l.id === 'recoil');
  }
  private coach(g: Game, dt: number) {
    if (!g.me || !g.ready) return; this.tipT += dt; if (this.tip && (this.tip.done(g) || this.tipT > (this.tip.time ?? 6) || (this.tip.time !== 99 && !live(g)))) this.tip = null;
    if (!this.tip && !this.d.hud.busy) { const n = this.tips.find((t) => t.when(g)); if (n) { this.tip = n; this.tipT = 0; this.tips = this.tips.filter((t) => t !== n); } }
    if (this.tip) this.show((this.d.input.touch && this.tip.touch) || this.tip.say, {}); else if (this.key) { this.key = ''; this.panel.classList.add('hide'); this.pulse([]); }
  }
  /** A gold beam in the world, and a label at the edge of the screen when it is out of view. */
  private marker(g: Game, D: Drill, dt: number) {
    if (this.stage !== g.stage) { this.stage = g.stage; const b = (this.beam = new T.Group()), m = (o: number) => new T.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: o, depthWrite: false, side: T.DoubleSide }), ring = new T.Mesh(new T.RingGeometry(24, 32, 40), m(0.95)), col = new T.Mesh(new T.CylinderGeometry(24, 24, 130, 28, 1, true), m(0.24)); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.9; col.position.y = 65; b.add(ring, col); g.stage.scene.add(b); }
    const k = D.state === 'do' ? D.mark : null, b = this.beam!; b.visible = !!k; this.way.classList.toggle('hide', !k); if (!k) return; b.position.set(k.x, k.y ?? 0, k.z); b.rotation.y += dt;
    const v = new T.Vector3(k.x, (k.y ?? 0) + 92, k.z).applyMatrix4(g.cam.matrixWorldInverse), behind = v.z > 0; v.applyMatrix4(g.cam.projectionMatrix); let x = v.x, y = v.y; if (behind) { x = x > 0 ? -1 : 1; y = 0; }
    const out = behind || Math.abs(x) > 0.9, W = innerWidth, H = innerHeight; x = Math.max(-0.9, Math.min(this.d.input.touch ? 0.45 : 0.9, x)); y = Math.max(-0.5, Math.min(0.45, y)); this.way.style.left = `${(x * 0.5 + 0.5) * W}px`; this.way.style.top = `${(-y * 0.5 + 0.5) * H}px`;
    const n = `${Math.max(0, Math.round(Math.hypot(k.x - g.me.x, k.z - g.me.z) / 39.4))} m`, txt = out ? (x > 0 ? `${n}  ›` : `‹  ${n}`) : n; if (this.way.textContent !== txt) this.way.textContent = txt;
  }
  private drawn = -1;
  /** The way to pull: the gun's own kick turned upside down, with the current shot marked. */
  private pattern(g: Game, on: boolean) {
    this.spray.classList.toggle('hide', !on); if (!on) return; const w = weaponOf(g.me), n = Math.min(14, w.recoil.length), at = Math.min(n - 1, Math.floor(g.me.shot)); if (at === this.drawn) return; this.drawn = at;
    const c = this.spray, q = Math.min(3, devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight; if (!W) { this.drawn = -1; return; } c.width = W * q; c.height = H * q; const x = c.getContext('2d')!; x.scale(q, q); const pts: [number, number][] = [[0, 0]]; for (let i = 0; i < n; i++) { const [a, b] = pts[i]; pts.push([a - w.recoil[i][1], b + w.recoil[i][0]]); }
    const mx = Math.max(...pts.map((p) => Math.abs(p[0])), 1), my = pts[n][1], k = Math.min((W / 2 - 14) / mx, (H - 48) / my), X = (i: number) => W / 2 + pts[i][0] * k, Y = (i: number) => 34 + pts[i][1] * k;
    x.fillStyle = '#f3ead8'; x.font = '600 14px Archivo, sans-serif'; x.textAlign = 'center'; x.fillText('Pull this way', W / 2, 18); x.strokeStyle = 'rgba(243,234,216,.55)'; x.lineWidth = 2; x.setLineDash([3, 4]); x.beginPath(); for (let i = 0; i <= n; i++) x.lineTo(X(i), Y(i)); x.stroke(); x.setLineDash([]);
    for (let i = 0; i <= n; i++) { x.fillStyle = i <= at && g.me.shot > 0 ? '#ffd86b' : '#f3ead8'; x.beginPath(); x.arc(X(i), Y(i), i === at && g.me.shot > 0 ? 5 : 2.6, 0, 7); x.fill(); }
  }
}

