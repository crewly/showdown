// Everything drawn over the 3D view during a match.
import * as T from 'three';
import { CHARACTERS } from '../shared/characters.ts';
import { RULES, MOVE } from '../shared/config.ts';
import { GADGETS } from '../shared/gadgets.ts';
import { clamp, wrap } from '../shared/math.ts';
import { BUILD_KINDS, OBJECTS } from '../shared/objects.ts';
import { currentSpread, weaponOf } from '../shared/player.ts';
import type { Ev } from '../shared/protocol.ts';
import { spreadOf, WEAPONS, type WeaponId } from '../shared/weapons.ts';
import { drawCross, drawDot } from './crosshair.ts';
import { icon, type IconId } from './icons.ts';
import type { Game } from './game.ts';
import type { Input } from './input.ts';
import { keyName, type Settings } from './settings.ts';

export const h = (tag: string, cls = '', text = '', parent?: Element): HTMLElement => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; parent?.append(e); return e; };
const set = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; };
const ot0 = (g: Game) => g.phase === 'live' && g.left <= 0;
const SIGNS: Record<string, IconId> = { fire: 'fire', jump: 'jump', crouch: 'crouch', alt: 'alt', reload: 'reload', swap: 'swap', leanL: 'leanL', leanR: 'leanR' };
const CAUSE: Record<string, string> = { breach: 'Breach charge', overtime: 'Sudden death' };

export class Hud {
  root = h('div', 'hud hide'); onWait: (s: string) => void = () => {}; onFail: (s: string) => void = () => {}; onDone: (g: Game) => void = () => {}; onBegin: () => void = () => {}; onBuild: () => void = () => {}; onLoad: () => void = () => {}; onPause: () => void = () => {};
  private e: Record<string, HTMLElement> = {}; private nums: { el: HTMLElement; p: T.Vector3; t: number }[] = []; private arcs: { el: HTMLElement; a: number; t: number }[] = []; private hm = 0; private toastT = 0; private bannerT = 0; private vigT = 0; private cg: CanvasRenderingContext2D; private xk = ''; private xgap = 0; private items: HTMLElement[] = []; private slots: HTMLElement[] = []; private tb: Record<string, HTMLElement> = {}; private touch: HTMLElement; private knob: HTMLElement; private lastWeapon = 1; private wasSlot = -1; private gunT = 0; private had = -1;
  constructor(ui: HTMLElement, private s: Settings, private input: Input) {
    const r = this.root, E = this.e; ui.append(r); E.fog = h('div', 'fog', '', r); E.vig = h('div', 'vig', '', r); E.scope = h('div', 'scope hide', '', r);
    const top = h('div', 'top', '', r), a = h('div', 'team', '', top), c = (E.clock = h('div', 'clock', '', top)), b = h('div', 'team foe', '', top); E.an = h('span', '', '', a); E.ar = h('i', '', '', a); E.as = h('b', '', '0', a); E.ct = h('b', '', '', c); E.cl = h('span', '', '', c); E.bn = h('span', '', '', b); E.br = h('i', '', '', b); E.bs = h('b', '', '0', b); E.ap = h('em', '', '', a); E.bp = h('em', '', '', b); E.feed = h('div', 'feed', '', r); E.watch = h('div', 'watch hide', '', r); E.wb = h('b', '', '', E.watch); E.wt = h('span', '', '', E.watch);
    E.zb = h('div', 'zonebar hide', '', r); E.za = h('i', 'a', '', E.zb); E.zc = h('i', 'b', '', E.zb);
    E.vital = h('div', 'vital', '', r); E.hp = h('b', '', '100', E.vital); E.spd = h('div', 'spd', '', E.vital);
    E.ammo = h('div', 'ammo', '', r); E.wn = h('span', '', '', E.ammo); E.am = h('b', '', '', E.ammo); E.rs = h('em', '', '', E.ammo);
    E.kit = h('div', 'kit', '', r); for (let i = 0; i < 4; i++) { const s = h('div', 'slot', '', E.kit); s.append(h('span')); h('kbd', '', '', s); h('b', '', '', s); h('i', '', '', s); this.slots.push(s); }
    E.cross = h('canvas', 'cross', '', r); this.cg = (E.cross as HTMLCanvasElement).getContext('2d')!; E.hitm = h('div', 'hitm', '', r); for (let i = 0; i < 4; i++) { const l = h('i', '', '', E.hitm); l.style.transform = `rotate(${45 + i * 90}deg) translateY(-13px)`; }
    E.banner = h('div', 'banner hide', '', r); E.bt = h('b', '', '', E.banner); E.bx = h('span', '', '', E.banner);
    // Building: pieces on the left, actions on the right, and the arena in between
    E.build = h('div', 'build hide', '', r); const sh = (E.shelf = h('div', 'shelf', '', E.build)), m = (E.money = h('div', 'money', '', sh)); h('small', '', 'Budget left', m); E.cash = h('b', '', '', m); E.spent = h('em', '', '', m); E.cnt = h('span', '', '', m); const it = h('div', 'items', '', sh);
    BUILD_KINDS.forEach((k, i) => {
      const d = OBJECTS[k], x = h('button', 'item', '', it); x.setAttribute('aria-label', `${d.name}, ${d.cost}. ${d.text}`); h('img', '', '', x); h('span', '', d.name, x); h('kbd', '', String(i + 1), x); h('b', '', `$${d.cost}`, x); x.onclick = () => { const g = this.g!; g.choose(g.item === k && !this.pulled ? null : k); }; this.items.push(x);
      x.addEventListener('touchstart', () => { this.pulled = false; }, { passive: true }); x.addEventListener('touchmove', (e) => { const t = e.changedTouches[0], g = this.g; if (!g || g.phase !== 'build' || t.clientX < sh.getBoundingClientRect().right + 8) return; if (!this.pulled) { this.pulled = true; g.choose(k); } g.pull(t.clientX, t.clientY); }, { passive: true });
    });
    E.about = h('p', 'about', '', sh); const ac = h('div', 'acts', '', E.build), act = (id: string, t: string, f: () => void, cls = 'go alt') => { const b = h('button', cls, t, ac); b.onclick = f; E[id] = b; };
    act('bKit', 'Loadout', () => this.onLoad()); act('bReady', 'Ready', () => this.g?.link.send({ t: 'ready' }), 'go'); act('bSnap', 'Snap on', () => this.g?.setSnap()); E.keys = h('div', 'keys', '', ac); act('bTurn', 'Rotate', () => this.g?.turn()); act('bDrop', 'Remove', () => this.g?.remove()); act('bPlace', 'Place', () => this.g?.place(), 'go');
    E.tip = h('div', 'tip hide', '', E.build); E.cur = h('div', 'cur hide', '', E.build); E.toast = h('div', 'toast', '', r); E.perf = h('div', 'perf', '', r);
    this.touch = h('div', 'touch hide', '', r); this.knob = h('div', 'knob rest', '', this.touch); h('i', '', '', this.knob); this.buttons();
  }
  /** Is the pointer over a panel instead of the arena? */
  get over() { const i = this.input; return !i.touch && [this.e.shelf, ...this.e.build.querySelectorAll('.acts > *')].some((q) => { const b = q.getBoundingClientRect(); return i.cx >= b.left && i.cx <= b.right && i.cy >= b.top && i.cy <= b.bottom; }); }
  /** How much of each screen edge the build panels cover. */
  inset() { const a = this.e.shelf.getBoundingClientRect(), b = this.e.bKit.parentElement!.getBoundingClientRect(), t = this.root.querySelector('.top')!.getBoundingClientRect(); return { l: a.right + 6, r: innerWidth - b.left + 6, t: Math.max(t.bottom, this.root.querySelector('.coach:not(.hide)')?.getBoundingClientRect().bottom ?? 0) + 4, b: 8 }; }
  private pulled = false; private aim: HTMLElement | null = null; private g: Game | null = null;
  private buttons() {
    const b = (id: string, label: string, size: number, right: number, bottom: number, a: Parameters<Input['button']>[1], mode: 'hold' | 'tap' | 'toggle' = 'hold') => { const e = h('div', `tb ${id}`, '', this.touch); if (id in SIGNS) e.append(icon(SIGNS[id])); else e.textContent = label; if (id in SIGNS && label) h('em', '', label, e); e.style.cssText = `width:${size}px;height:${size}px;${right >= 0 ? `right:calc(${right}px + env(safe-area-inset-right))` : `left:calc(${-right}px + env(safe-area-inset-left))`};bottom:${bottom}px`; if (a) this.input.button(e, a, mode); this.tb[id] = e; return e; };
    b('fire', 'Fire', 84, 74, 62, 'fire'); b('jump', 'Jump', 62, 12, 20, 'jump'); b('crouch', 'Crouch', 58, 84, 4, 'crouch'); b('leanL', 'Lean left', 58, -14, 200, 'leanL', 'toggle'); b('leanR', 'Lean right', 58, -84, 200, 'leanR', 'toggle'); b('alt', 'Aim', 54, 14, 92, 'alt', 'toggle'); b('reload', 'Reload', 50, 166, 40, 'reload', 'tap'); b('swap', 'Swap', 50, 170, 98, null as never);
    b('g1', '', 58, 120, 158, 'g1'); b('g2', '', 58, 54, 164, 'g2'); b('ability', '', 62, 4, 222, 'ability'); b('ult', '', 60, 72, 228, 'ult');
    this.tap(this.tb.swap, () => { const g = this.g; if (g?.me) this.input.slot = g.me.slot === 0 ? 1 : 0; });
    const p = h('div', 'tb', '', this.touch); p.append(icon('menu')); p.setAttribute('aria-label', 'Menu'); p.style.cssText = 'width:46px;height:46px;top:6px;left:calc(10px + env(safe-area-inset-left))'; this.tap(p, () => this.onPause());
  }
  private tap(e: HTMLElement, f: () => void) { e.addEventListener('touchstart', (ev) => { ev.preventDefault(); ev.stopPropagation(); e.classList.add('on'); f(); }, { passive: false }); e.addEventListener('touchend', () => e.classList.remove('on')); }
  begin(g: Game) { this.g = g; this.root.classList.remove('hide'); this.root.classList.toggle('teams', g.teams); this.root.classList.remove('watching'); this.e.feed.replaceChildren(); this.news = []; this.e.banner.classList.add('hide'); BUILD_KINDS.forEach((k, i) => { (this.items[i].firstChild as HTMLImageElement).src = g.pictures.get(k) ?? ''; }); this.seats(g); this.item(g); this.onBegin(); }
  end() { this.root.classList.add('hide'); this.g = null; for (const n of this.nums) n.el.remove(); this.nums = []; }
  wait(s: string) { this.onWait(s); } fail(s: string) { this.onFail(s); }
  seats(g: Game) {
    const a = g.seats[g.you], b = g.seats.find((s) => s.team !== a?.team), E = this.e; if (!a) return;
    if (g.teams) { // whole teams instead of names, with one bar for each player who is standing
      const ready = (t: number) => { const q = g.seats.filter((s) => s.team === t); return g.phase === 'build' ? `${q.filter((s) => s.ready).length}/${q.length} ready` : ''; };
      set(E.an, 'Your team'); set(E.bn, 'Rivals'); set(E.as, String(a.score)); set(E.bs, String(b?.score ?? 0)); set(E.ar, ready(a.team)); set(E.br, ready(1 - a.team)); this.item(g); if (g.phase === 'done') this.onDone(g); return;
    }
    set(E.an, a.name); set(E.as, String(a.score)); set(E.bn, b?.name ?? 'Waiting'); set(E.bs, String(b?.score ?? 0)); set(E.ar, g.phase === 'build' && a.ready ? 'Ready' : ''); set(E.br, b && !b.online ? 'Away' : g.phase === 'build' && b?.ready ? 'Ready' : b?.touch ? 'Touch' : ''); this.item(g);
    if (g.phase === 'done') this.onDone(g);
  }
  item(g: Game) { set(this.e.bSnap, this.s.snap ? 'Snap on' : 'Snap off'); this.e.bSnap.classList.toggle('off', !this.s.snap); this.e.bSnap.setAttribute('aria-pressed', String(this.s.snap)); this.items.forEach((e, i) => { const k = BUILD_KINDS[i]; e.classList.toggle('on', g.item === k); e.classList.toggle('no', !!g.cannot(k)); }); }
  phase(g: Game) {
    const E = this.e, b = g.phase === 'build', k = this.s.binds; E.build.classList.toggle('hide', !b); for (const x of [E.vital, E.ammo, E.kit, E.cross]) x.classList.toggle('hide', b); E.keys.replaceChildren();
    for (const [key, t] of [['Click', 'place or move'], [`${keyName(k.turn)} or wheel`, 'rotate'], [keyName(k.snap), 'snapping'], ['Right-click', 'remove'], [keyName(k.load), 'loadout'], [keyName(k.ready), 'ready']]) { const l = h('div', '', '', E.keys); h('kbd', '', key, l); l.append(` ${t}`); }
    if (b) { this.onBuild(); this.had = -1; }
    if (b) this.banner(g.ot ? 'Overtime' : `Round ${g.round}`, g.ot ? 'The arena is empty again. Build for the last round' : 'Build your side of the arena', g.ot ? 3 : 1.8); if (g.phase === 'count') this.banner(`Round ${g.round}`, g.ot ? 'Overtime. Winner takes the match' : `First to ${Math.ceil(g.rounds / 2)}`, 2.6); if (g.phase === 'live') this.banner('Fight', '', 0.8); this.seats(g); if (g.phase === 'done') { this.e.banner.classList.add('hide'); this.onDone(g); }
    for (const id of ['fire', 'jump', 'crouch', 'alt', 'reload', 'swap', 'g1', 'g2', 'ability', 'ult']) this.tb[id].classList.toggle('hide', b); for (const id of ['leanL', 'leanR']) this.tb[id].classList.toggle('hide', b || !MOVE.lean); this.knob.classList.toggle('hide', b);
  }
  private when(g: Game) { const n = g.buildIn(); return n === null ? 'Overtime' : `Next build: round ${g.round + n + 1}`; }
  /** A round banner is on screen, so tips wait. */
  get busy() { return this.bannerT > 0; }
  banner(t: string, sub: string, time: number, tone = '') { this.e.banner.classList.remove('hide', 'fade', 'won', 'lost'); if (tone) this.e.banner.classList.add(tone); void this.e.banner.offsetWidth; this.e.banner.classList.add('fade'); set(this.e.bt, t); set(this.e.bx, sub); this.e.bx.classList.toggle('hide', !sub); this.bannerT = time; }
  roundEnd(win: number, why: string, g: Game) { this.banner(win < 0 ? 'Draw' : win === g.side ? 'Round won' : 'Round lost', why, 4, win < 0 ? '' : win === g.side ? 'won' : 'lost'); }
  toast(t: string) { set(this.e.toast, t); this.e.toast.style.opacity = '1'; this.toastT = 1.6; }
  private news: { el: HTMLElement; t: number }[] = [];
  /** Team matches: who put whom down, for a few seconds. */
  private report(e: Extract<Ev, { k: 'die' }>, g: Game, w: string) {
    const l = h('div', e.p === g.you || e.by === g.you ? 'me' : '', '', this.e.feed), who = (i: number) => h('b', g.mate(i) ? 'us' : 'them', i === g.you ? 'You' : g.seats[i]?.name.replace(' (bot)', '') ?? '', l);
    if (e.by >= 0 && e.by !== e.p) who(e.by); h('span', '', `${w}${e.head ? ' · head' : ''}`, l); who(e.p); this.news.push({ el: l, t: 5 }); if (this.news.length > 4) this.news.shift()!.el.remove();
  }
  death(e: Extract<Ev, { k: 'die' }>, g: Game) { const w = WEAPONS[e.w as WeaponId]?.name ?? CAUSE[e.w] ?? ''; if (g.teams) { this.report(e, g, w); if (e.p !== g.you) return; } if (e.by !== e.p) this.toast(e.p === g.you ? `Down to ${w}${e.head ? ', headshot' : ''}` : `${g.seats[e.p].name} down. ${w}${e.head ? ', headshot' : ''}`); }
  hit(e: Extract<Ev, { k: 'hit' }>, _c: T.Camera) {
    this.hm = e.kill ? 0.34 : 0.2; this.e.hitm.className = `hitm${e.kill ? ' kill' : e.head ? ' head' : ''}`; if (e.decoy) { this.toast('That was a double'); return; }
    const last = this.nums[this.nums.length - 1]; if (last && last.t < 0.22 && !e.head) { last.el.textContent = String(+last.el.textContent! + e.amt); last.p.set(e.x, e.y + 12, e.z); last.t = 0; return; }
    const el = h('div', `num${e.head ? ' head' : ''}`, String(e.amt), this.root); this.nums.push({ el, p: new T.Vector3(e.x, e.y + 12, e.z), t: 0 });
  }
  hurt(amt: number, dir: number, _g: Game) { const el = h('div', 'arc', '', this.root); h('i', '', '', el); this.arcs.push({ el, a: dir, t: 0 }); this.vigT = Math.min(1, this.vigT + amt / 45); }
  /** Bars for the players still standing, and who is being watched. */
  private crowd(g: Game, dt: number) {
    const E = this.e, up = g.snap?.up ?? 0, n = [0, 0], all = [0, 0]; g.seats.forEach((s, i) => { const k = s.team === g.side ? 0 : 1; all[k]++; if (up & (1 << i)) n[k]++; });
    const key = `${n}|${all}`; if (E.ap.dataset.k !== key) { E.ap.dataset.k = key; [E.ap, E.bp].forEach((e, k) => { e.replaceChildren(); for (let i = 0; i < all[k]; i++) h('u', i < n[k] ? 'on' : '', '', e); e.setAttribute('aria-label', `${n[k]} of ${all[k]} standing`); }); }
    this.news = this.news.filter((q) => { q.t -= dt; if (q.t <= 0) q.el.remove(); else if (q.t < 0.5) q.el.style.opacity = String(q.t * 2); return q.t > 0; });
    const w = g.watching, show = w >= 0 && (g.phase === 'live' || g.phase === 'over'); E.watch.classList.toggle('hide', !show); this.root.classList.toggle('watching', show); if (show) { set(E.wb, g.seats[w]?.name ?? ''); set(E.wt, n[0] > 1 ? `${this.input.touch ? 'Tap Fire' : 'Click'} for the next teammate` : ''); }
  }
  frame(g: Game, dt: number) {
    const E = this.e, p = g.me, w = weaponOf(p), W = innerWidth, H = innerHeight; if (g.teams) this.crowd(g, dt); const t = this.input.touch; this.root.classList.toggle('t', t); // Only what matters now: names and keys before the fight, the weapon's name after a switch, the clock's note when it has news
    const live = g.phase === 'live', intro = g.phase === 'count' || (live && g.left > RULES.roundTime - 3); this.root.classList.toggle('names', intro); this.root.classList.toggle('live', live); this.root.classList.toggle('news', !live || ot0(g) || !!g.snap?.zo);
    if (p.slot !== this.wasSlot) { this.wasSlot = p.slot; this.gunT = 1.6; } this.gunT -= dt; E.ammo.classList.toggle('named', intro || this.gunT > 0 || p.reloadT > 0); E.spd.classList.toggle('hide', !this.s.fps); this.touch.classList.toggle('hide', !t);
    const left = Math.max(0, g.left), ot = g.phase === 'live' && g.left <= 0; set(E.ct, g.phase === 'live' || g.phase === 'build' ? (ot ? '0:00' : `${Math.floor(Math.ceil(left) / 60)}:${String(Math.ceil(left) % 60).padStart(2, '0')}`) : g.phase === 'count' ? String(Math.ceil(left)) : `R${g.round}`); set(E.cl, g.phase === 'build' ? 'Build' : ot ? 'Sudden death' : g.snap?.zo ? 'Zone open' : g.phase === 'live' || g.phase === 'count' ? this.when(g) : 'Round'); E.clock.classList.toggle('hot', g.phase === 'live' && left < 15);
    E.zb.classList.toggle('hide', !(g.snap?.zo && g.phase === 'live')); const z = g.snap?.zp ?? [0, 0]; E.za.style.width = `${(z[g.side] / RULES.zoneHold) * 100}%`; E.zc.style.width = `${(z[1 - g.side] / RULES.zoneHold) * 100}%`;
    set(E.hp, String(Math.max(0, p.hp))); E.vital.classList.toggle('well', p.hp >= 100); E.vital.classList.toggle('low', p.hp <= 35); set(E.spd, `${Math.round(Math.hypot(p.vx, p.vz))} u/s`);
    set(E.wn, p.reloadT > 0 ? 'Reloading' : w.name); set(E.am, w.mag ? String(p.ammo[p.slot]) : '–'); E.am.classList.toggle('dry', w.mag > 0 && p.ammo[p.slot] <= w.mag * 0.25); set(E.rs, w.mag ? String(p.reserve[p.slot]) : '');
    const ab = CHARACTERS[p.char].ability; const S = (i: number, sign: IconId, name: string, key: string, n: number, cd: number, max: number, b: string) => { const e = this.slots[i], c = e.children as unknown as HTMLElement[]; set(c[0], name); set(c[1], key); if (e.dataset.i !== sign) { e.dataset.i = sign; e.querySelector('.ico')?.remove(); e.append(icon(sign)); } set(c[2], n > 0 && cd <= 0 ? String(n) : cd > 0 ? String(Math.ceil(cd)) : '0'); c[3].style.height = cd > 0 ? `${clamp(cd / max, 0, 1) * 100}%` : '0'; e.classList.toggle('off', n <= 0 && cd <= 0); e.classList.toggle('wait', cd > 0); if (t) { const q = this.tb[b]; const s = `${name}|${n}|${Math.ceil(cd)}`; if (q.dataset.s !== s) { q.dataset.s = s; q.replaceChildren(icon(sign)); h('em', '', name, q); h('small', '', cd > 0 ? `${Math.ceil(cd)}s` : String(n), q); q.classList.toggle('off', n <= 0 && cd <= 0); } } };
    S(0, ab.id, ab.name, keyName(this.s.binds.ability), p.abN, p.abN ? 0 : p.abCd, ab.cooldown, 'ability'); for (let i = 0; i < 2; i++) { const d = GADGETS[p.gad[i]]; S(i + 1, d.id, d.name, keyName(this.s.binds[i ? 'g2' : 'g1']), p.gadN[i], p.gadCd[i], d.cooldown, i ? 'g2' : 'g1'); } { const u = CHARACTERS[p.char].ultimate, on = p.ultT > 0, full = p.ult >= RULES.ultRounds, txt = on ? `${Math.ceil(p.ultT)}s` : full ? 'Ready' : `${p.ult}/${RULES.ultRounds}`; S(3, `ult-${p.char}`, u.name, keyName(this.s.binds.ult), full || on ? 1 : 0, 0, 1, 'ult'); set(this.slots[3].children[2] as HTMLElement, txt); this.slots[3].classList.toggle('full', full); for (const q of [this.slots[3], this.tb.ult]) q.classList.toggle('using', on); if (t) { const m = this.tb.ult.querySelector('small'); if (m) set(m as HTMLElement, txt); this.tb.ult.classList.toggle('full', full); } }
    if (t) { this.tb.alt.classList.toggle('hide', !w.zoom || g.phase === 'build'); if (!w.zoom && this.lastWeapon) this.tb.alt.classList.remove('on'); }
    this.root.classList.toggle('above', g.high > 0); if (g.phase === 'build') this.board(g, t);
    // The crosshair opens as wide as the real shot cone, so it never lies about accuracy
    const sc = w.sight === 'tube' && p.scope >= 0.85, hip = w.id === 'longrifle', dot = w.sight === 'dot' && p.scope >= 0.8, iron = !w.sight && w.aimMove !== undefined && p.scope >= 0.6; E.scope.classList.toggle('hide', !sc || !p.alive); const c = this.s.cross, px = (r: number) => (Math.tan(r) / Math.tan((g.cam.fov * Math.PI) / 360)) * (H / 2), sp = Math.hypot(p.vx, p.vz);
    const full = px(currentSpread(p)), rest = px(spreadOf(w, 0, true, p.duck, 0, p.scope)), noBloom = px(spreadOf(w, sp, p.ground, p.duck, 0, p.scope)), want = hip || dot ? 0 : (w.pellets > 1 || w.aimMove !== undefined ? rest : 0) + (c.move ? noBloom - rest : 0) + (c.fire ? full - noBloom : 0); this.xgap += (want - this.xgap) * Math.min(1, dt * 30);
    const dpr = Math.min(3, devicePixelRatio || 1), vis = p.alive && g.high === 0 && !sc && !iron, key = `${vis}|${Math.round(this.xgap * 4)}|${dpr}|${p.sprint}|${hip}|${dot && H}|${JSON.stringify(c)}`;
    if (key !== this.xk) { this.xk = key; const v = E.cross as HTMLCanvasElement; if (v.width !== 480 * dpr) v.width = v.height = 480 * dpr; this.cg.clearRect(0, 0, v.width, v.height); if (vis && dot) drawDot(this.cg, v.width / 2, v.height / 2, H, dpr); else if (vis) drawCross(this.cg, hip ? { ...c, len: 0, dot: Math.max(2, c.dot) } : p.sprint ? { ...c, opacity: c.opacity * 0.5 } : c, v.width / 2, v.height / 2, Math.min(200, Math.max(0, this.xgap)), dpr); }
    this.hm -= dt; E.hitm.style.opacity = this.hm > 0 ? '1' : '0'; E.hitm.style.transform = `scale(${1 + Math.max(0, this.hm) * 1.6})`; this.vigT *= Math.exp(-dt * 3); E.vig.style.opacity = String(Math.min(0.9, this.vigT) + (p.alive && p.hp < 30 ? 0.22 : 0));
    this.arcs = this.arcs.filter((a) => { a.t += dt; if (a.t > 1.1) { a.el.remove(); return false; } a.el.style.transform = `rotate(${(-wrap(a.a - this.input.yaw) * 180) / Math.PI}deg)`; a.el.style.opacity = String(1 - a.t / 1.1); return true; });
    const v = new T.Vector3(); this.nums = this.nums.filter((n) => { n.t += dt; if (n.t > 0.85) { n.el.remove(); return false; } v.copy(n.p).project(g.cam); const vis = v.z < 1; n.el.style.cssText = `left:${(v.x * 0.5 + 0.5) * W}px;top:${(-v.y * 0.5 + 0.5) * H - n.t * 44}px;opacity:${vis ? 1 - n.t * n.t : 0}`; return true; });
    if ((this.toastT -= dt) <= 0) E.toast.style.opacity = '0'; if ((this.bannerT -= dt) <= 0) E.banner.classList.add('hide'); set(E.perf, this.s.fps ? `${Math.round(g.fps)} fps${g.link.local ? '' : `  ${Math.round(g.ping)} ms`}` : '');
    if (t) { const s = this.input.stickView, k = this.knob; k.classList.toggle('rest', s.id < 0); k.style.left = `${s.id < 0 ? 110 : s.x}px`; k.style.top = `${s.id < 0 ? H - 100 : s.y}px`; (k.firstChild as HTMLElement).style.transform = `translate(calc(-50% + ${s.dx * 40}px),calc(-50% + ${s.dy * 40}px))`; }
  }
  private board(g: Game, touch: boolean) {
    const E = this.e, me = g.seats[g.you], i = this.input, cap = me?.cap ?? RULES.maxObjects; const cash = Math.max(0, me?.budget ?? 0); set(E.cash, `$${cash}`); set(E.cnt, `${g.count()} of ${cap} pieces placed`);
    if (cash !== this.had) { if (this.had >= 0) { const by = cash - this.had; set(E.spent, by < 0 ? `−$${-by}` : `+$${by}`); E.money.classList.remove('less', 'more'); void E.money.offsetWidth; E.money.classList.add(by < 0 ? 'less' : 'more'); } this.had = cash; } BUILD_KINDS.forEach((q, n) => this.items[n].classList.toggle('dear', OBJECTS[q].cost > cash)); set(E.bReady, me?.ready ? 'Not ready' : 'Ready');
    const hit = !touch && i.locked ? (document.elementsFromPoint(i.cx, i.cy).map((q) => q.closest('button')).find(Boolean) ?? null) : null; if (hit !== this.aim) { this.aim?.classList.remove('aim'); (this.aim = hit)?.classList.add('aim'); hit?.dispatchEvent(new Event('ui-aim', { bubbles: true })); }
    const at = this.items.findIndex((e) => e === hit || (!touch && !i.locked && e.matches(':hover'))), k = at >= 0 ? BUILD_KINDS[at] : g.hover ? g.objects.get(g.hover)?.kind : g.item; set(E.about, k ? OBJECTS[k].text : touch ? 'Drag a piece into the arena, or tap one of yours to move it. Two fingers zoom.' : 'Pick a piece, or click one of yours to move it.');
    E.cur.classList.toggle('hide', touch || !i.locked); E.cur.style.transform = `translate(${i.cx}px,${i.cy}px)`; const held = !!g.item && !!g.spot; for (const b of [E.bTurn, E.bDrop, E.bPlace]) b.classList.toggle('hide', !touch || !g.item); E.bPlace.classList.toggle('off', !g.ghostOk);
    const o = g.hover ? g.objects.get(g.hover) : null, text = o ? 'Click to move, right-click to remove' : held && !this.over ? g.ghostWhy : '', p = o ?? g.spot; E.tip.classList.toggle('hide', !text || !p); if (text && p) { set(E.tip, text); const q = g.board.screen(p.x, 0, p.z, innerWidth, innerHeight); E.tip.style.transform = `translate(calc(${q.x}px - 50%),${q.y + 38}px)`; E.tip.classList.toggle('bad', !o); }
  }
}
