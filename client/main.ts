import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SKILLS } from '../shared/bot.ts';
import { CHARACTERS, CHAR_IDS } from '../shared/characters.ts';
import { applyMove } from '../shared/attachments.ts';
import { BUILD_EVERY, DEFAULT_BUILD, FEELS, MATCH_LENGTHS, MAX_TEAM, MOVE, RULES, type MoveConfig } from '../shared/config.ts';
import { GADGETS, GADGET_IDS } from '../shared/gadgets.ts';
import { MAPS, MAP_IDS } from '../shared/maps.ts';
import { BUILD_KINDS } from '../shared/objects.ts';
import { PRIMARIES, SIDEARMS, WEAPONS, type WeaponId } from '../shared/weapons.ts';
import { STOCK, validFit, type Fit } from '../shared/attachments.ts';
import { mountFitPicker } from './attachments.ts';
import { Sound } from './audio.ts';
import { CROSS_COLORS, CROSS_PRESETS, crossCode, crossFrom, drawCross, type Cross } from './crosshair.ts';
import { Game } from './game.ts';
import { gunPicture } from './pictures.ts';
import { icon } from './icons.ts';
import { refocus, wireUiSounds } from './uisound.ts';
import { Podium } from './podium.ts';
import { h, Hud } from './hud.ts';
import { Input } from './input.ts';
import stacked from './brand/logo-stacked.svg';
import wide from './brand/logo-wide.svg';
import { LocalLink, SocketLink, type Link } from './link.ts';
import { buildBody, type Body } from './models.ts';
import { ACTION_NAMES, isTouch, keyName, loadSettings, saveSettings, type Action } from './settings.ts';
import { School } from './school.ts';
import { Stage, type Quality } from './stage.ts';
import { crates, type Collection } from '../shared/skins.ts';
import { BrowserInventory, type Inventory } from './inventory.ts';
import { openLocker, rewardCard } from './locker.ts';
import { tickSkins } from './skins.ts';
import { startSurfaces } from './surfaces.ts';

// Empty: this page has no server. "same": the server that sent the page. Otherwise the server's address.
const SERVER = document.querySelector<HTMLMetaElement>('meta[name="showdown-server"]')?.content ?? '', ONLINE = !!SERVER, WS = SERVER === 'same' ? location.origin : SERVER;
const canvas = document.getElementById('view') as HTMLCanvasElement, ui = document.getElementById('ui')!;
const s = loadSettings(), touch = isTouch(), snd = new Sound(), input = new Input(canvas, s, touch), hud = new Hud(ui, s, input);
snd.volume = s.vol; wireUiSounds(snd);
// Each weapon remembers its own parts. Anything saved that no longer fits falls back to standard, so the server never refuses the loadout
if (!s.fits || typeof s.fits !== 'object') s.fits = {};
const fitOf = (id: WeaponId): Fit => validFit(id, s.fits[id]) ?? STOCK, useFits = () => { s.load = { ...s.load, fit: { primary: fitOf(s.load.primary), side: fitOf(s.load.side) } }; };
useFits();
const quality = (): Quality => (s.quality === 'auto' ? (touch || (navigator.hardwareConcurrency ?? 8) <= 4 ? 'low' : 'high') : s.quality);
let r: T.WebGLRenderer;
try { r = new T.WebGLRenderer({ canvas, antialias: quality() === 'high' || devicePixelRatio < 2, powerPreference: 'high-performance' }); } catch { h('div', 'sheet', '', ui).append(h('div', 'card small', 'This browser has WebGL switched off, so the game cannot draw. Turn on hardware acceleration and reload.')); throw new Error('no webgl'); }
r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 0.92; startSurfaces(r);
const pm = new T.PMREMGenerator(r), env = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
let W = 0, H = 0; const resize = () => { W = innerWidth; H = innerHeight; r.setPixelRatio(Math.min(devicePixelRatio, quality() === 'high' ? 2 : 1.35)); r.setSize(W, H, false); }; addEventListener('resize', resize); resize();

let game: Game | null = null, sheet: HTMLElement | null = null, tab: 'bot' | 'friend' = new URLSearchParams(location.search).get('join') ? 'friend' : 'bot';
const podium = new Podium();
let back: { stage: Stage; body: Body; char: string; map: string } | null = null, cam = new T.PerspectiveCamera(38, 1, 1, 9000), t0 = 0;

// ---------- backdrop: the chosen character in front of the chosen arena ----------
function backdrop() { if (back?.map === s.map && back.char === s.char) return; if (back?.map !== s.map) { podium.arena(null); back = { stage: new Stage(MAPS[s.map](), quality(), 0, env), body: null as unknown as Body, char: '', map: s.map }; podium.arena(back.stage.scene); } back!.body?.dispose(); back!.body = buildBody(s.char, null, s.load.primary, fitOf(s.load.primary), s.load.skins); back!.char = s.char; back!.stage.scene.add(back!.body.root); podium.fighter(back!.body.root, CHARACTERS[s.char].name, CHARACTERS[s.char].color); }

// ---------- skins and crates ----------
const inv: Inventory = new BrowserInventory(); let boxes = 0, locker = false, lockerBack = () => {};
/** Skins travel with the loadout, so the referee passes them on to the rival. */
function wearing(c: Collection) { s.load = { ...s.load, skins: c.worn }; boxes = crates(c); }
function collection(openNow = false) { if (locker) return; locker = true; void openLocker({ ui, inv, snd, shooter: s.load.side, onChange: wearing, onBack: (f) => { lockerBack = f; }, onClose: () => { locker = false; last = performance.now(); if (back) back.char = ''; draw(); } }, openNow); }

// ---------- menu ----------
const menu = h('div', 'menu', '', ui), css = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
/** Redraws a screen without losing the place of somebody on the keyboard. */
function keep(f: () => void) { const all = () => [...ui.querySelectorAll<HTMLElement>('button,input')], i = all().indexOf(document.activeElement as HTMLElement); f(); if (i >= 0) refocus(all()[i]); }
function pick<V extends string | number>(label: string, opts: [V, string][], cur: V, on: (v: V) => void) { const f = h('div', 'field'); if (label) h('span', '', label, f); const p = h('div', 'pick', '', f); for (const [v, t] of opts) { const b = h('button', v === cur ? 'on' : '', t, p); b.setAttribute('aria-pressed', String(v === cur)); b.onclick = () => keep(() => { on(v); saveSettings(s); draw(); }); } return f; }
/** One match setting in the bar at the bottom. Each press moves to the next choice. */
function cell<V extends string | number>(label: string, opts: [V, string][], cur: V, on: (v: V) => void) {
  const i = Math.max(0, opts.findIndex(([v]) => v === cur)), b = h('button', 'cell'), q = h('i', '', ''); h('small', '', label, b); h('b', '', opts[i][1], b); b.append(q); opts.forEach((_, k) => h('u', k === i ? 'on' : '', '', q));
  b.setAttribute('aria-label', `${label}: ${opts[i][1]}, ${i + 1} of ${opts.length}. Press for the next one.`); b.onclick = () => keep(() => { on(opts[(i + 1) % opts.length][0]); saveSettings(s); draw(); }); return b;
}
function entry(label: string, id: string, value: string, max: number, hint = '') { const l = h('label', 'cell in'); h('small', '', label, l); const i = h('input', '', '', l) as HTMLInputElement; i.id = id; i.value = value; i.maxLength = max; i.placeholder = hint; i.autocomplete = 'off'; i.spellcheck = false; return [l, i] as const; }
function draw() {
  backdrop(); menu.replaceChildren(); h('h1', 'brand', '', menu).innerHTML = stacked + wide; const c = CHARACTERS[s.char];
  const n = h('nav', 'nav', '', menu); for (const [t, f] of [['Loadout', loadout], ['Collection', collection], ['Training', () => school.open()], ['Crosshair', crosshair], ['Settings', settings]] as const) { const b = h('button', '', t, n); b.onclick = () => f(); if (f === collection && boxes) { h('sup', '', String(boxes), b); b.setAttribute('aria-label', `Collection, ${boxes} crate${boxes > 1 ? 's' : ''} to open`); } }
  const R = h('div', 'who', '', menu), offer = school.offer(draw); if (offer) R.append(offer);
  const t = h('div', '', '', R); h('h2', '', c.role, t); h('p', '', c.line, t); const d = h('dl', '', '', R); d.style.setProperty('--c', css(c.color)); for (const x of [c.passive, c.ability, c.ultimate]) { const q = h('div', '', '', d); h('dt', '', x.name, q); h('dd', '', x.text, q); }
  const row = h('div', 'chars', '', R); for (const id of CHAR_IDS) { const e = h('button', id === s.char ? 'on' : '', CHARACTERS[id].name, row); e.setAttribute('aria-pressed', String(id === s.char)); e.style.setProperty('--c', css(CHARACTERS[id].color)); e.onclick = () => keep(() => { s.char = id; saveSettings(s); draw(); }); }
  const B = h('div', 'bar1', '', menu), tabs = h('div', 'tabs', '', B); for (const [k, x] of [['bot', 'Bot'], ['friend', 'Friend']] as const) { const b = h('button', tab === k ? 'on' : '', x, tabs); b.setAttribute('aria-label', `Play a ${x.toLowerCase()}`); b.setAttribute('aria-pressed', String(tab === k)); b.onclick = () => keep(() => { tab = k; draw(); }); }
  const maps = cell('Arena', MAP_IDS.map((m) => [m, MAPS[m]().name] as [string, string]), s.map, (v) => { s.map = v; }), rounds = cell('First to', MATCH_LENGTHS.map((k) => [k, `${Math.ceil(k / 2)} wins`] as [number, string]), s.rounds, (v) => { s.rounds = v; }), builds = cell('Build every', BUILD_EVERY.map((k) => [k, k === 1 ? '1 round' : `${k} rounds`] as [number, string]), s.build, (v) => { s.build = v; });
  const teams = h('button', 'cell'); h('small', '', 'Teams', teams); h('b', '', versus(), teams); const men = h('i', 'men', '', teams); s.sizes.forEach((n, side) => { for (let k = 0; k < n; k++) h('u', side ? 'them' : 'us', '', men); }); teams.id = 'teams'; teams.setAttribute('aria-label', `Teams: ${s.sizes[0]} against ${s.sizes[1]}. Press to change.`); teams.onclick = teamSheet;
  const big = (x: string, id: string, f: () => void) => { const g = h('button', `go big${x.length > 5 ? ' long' : ''}`, x, B); g.id = id; g.onclick = f; };
  if (tab === 'bot') { const k = cell(s.sizes[0] + s.sizes[1] > 2 ? 'Bots' : 'Rival', SKILLS.map((q, i) => [i, q.name] as [number, string]), s.skill, (v) => { s.skill = v; }); k.title = SKILLS[s.skill].text; B.append(teams, k, maps, rounds, builds); big('Play', 'play', () => begin(new LocalLink({ feel: s.feel, map: s.map, sizes: s.sizes, rounds: s.rounds, build: s.build, skill: s.skill, name: s.name, char: s.char, load: s.load }))); }
  else if (!ONLINE) h('p', '', 'Matches against a friend need the game server, which this page does not have. Play a bot here, or open the game from the server’s own address.', B);
  else {
    const [nl, nm] = entry('Your name', 'name', s.name, 16), [cl, code] = entry('Join by code', 'code', new URLSearchParams(location.search).get('join') ?? '', 5, 'Code'), me = () => nm.value.trim() || 'Player'; nm.onchange = () => { s.name = me(); saveSettings(s); };
    const online = (c5: string) => begin(new SocketLink(WS, { touch, code: c5, map: s.map, sizes: s.sizes, skill: s.skill, rounds: s.rounds, build: s.build, name: me(), char: s.char, load: s.load }));
    B.append(nl, teams, maps, rounds, builds, cl); const j = h('button', 'go big', 'Join', B), join = () => { if (code.value.trim()) online(code.value.trim().toUpperCase()); else code.focus(); }; j.id = 'join'; j.onclick = join; const which = () => B.classList.toggle('joining', !!code.value.trim()); code.oninput = which; which(); // with a code typed, the host's settings make way for Join
    code.onkeydown = (e) => { if (e.key === 'Enter') join(); }; big('Create match', 'host', () => online(''));
  }
}

const versus = () => `${s.sizes[0]}v${s.sizes[1]}`;
/** Who plays: equal teams in one press, or any size on either side. */
function teamSheet() {
  const c = open(); head(c, 'Teams', () => { close(); draw(); }); const five = Array.from({ length: MAX_TEAM }, (_, i) => i + 1), again = () => keep(teamSheet), [a, b] = s.sizes, all = a + b, friend = tab === 'friend';
  c.append(pick('Equal teams', five.map((n) => [n, `${n}v${n}`] as [number, string]), a === b ? a : 0, (n) => { s.sizes = [n, n]; again(); }));
  c.append(pick(friend ? 'First team' : 'Your team, you included', five.map((n) => [n, String(n)] as [number, string]), a, (n) => { s.sizes = [n, b]; again(); }), pick(friend ? 'Second team' : 'Rivals', five.map((n) => [n, String(n)] as [number, string]), b, (n) => { s.sizes = [a, n]; again(); }));
  if (friend && all > 2) c.append(pick('Bots in empty places', SKILLS.map((q, i) => [i, q.name] as [number, string]), s.skill, (v) => { s.skill = v; again(); }));
  const say = all === 2 ? 'One against one, in the small arenas.' : `${friend ? 'Friends join with your code, and bots take the places left empty.' : 'Bots play in every other place.'} Teammates can’t hurt each other. A round ends when a whole team is down or holds the zone. Everyone builds, with fewer pieces each than in a duel.${a !== b ? ' The bigger team has a clear advantage.' : ''}`;
  h('p', 'fine', say, c);
}
/** Everybody in the match, one table for each team. */
function scoreboard(g: Game, c: HTMLElement) {
  const box = h('div', 'boards', '', c);
  for (const t of [g.side, 1 - g.side]) {
    const T2 = h('table', `res sb ${t === g.side ? 'us' : 'them'}`, '', box), row = (k: string, cls: string, ...x: string[]) => { const tr = h('tr', cls, '', T2); x.forEach((v) => h(k, '', v, tr)); };
    row('th', '', t === g.side ? 'Your team' : 'Rivals', 'Kills', 'Downs', 'Damage'); g.seats.map((q, i) => ({ q, i })).filter(({ q }) => q.team === t).sort((x, y) => y.q.kills - x.q.kills || y.q.dealt - x.q.dealt).forEach(({ q, i }) => row('td', i === g.you ? 'me' : '', i === g.you ? 'You' : q.name, String(q.kills), String(q.down), String(q.dealt)));
  }
}
function scores() { const g = game!, c = open(); head(c, `${g.seats[g.you].score} – ${g.seats.find((q) => q.team !== g.side)?.score ?? 0}`, pause); scoreboard(g, c); }

// ---------- sheets ----------
function open(small = false) { close(); sheet = h('div', 'sheet', '', ui); menu.inert = true; input.active = false; input.unlock(); const c = h('div', `card fade${small ? ' small' : ''}`, '', sheet); c.tabIndex = -1; c.focus({ preventScroll: true }); return c; }
function close() { sheet?.remove(); sheet = null; menu.inert = false; }
function resume() { close(); if (game) { game.paused = false; input.active = true; input.lock(); } }
function head(c: HTMLElement, t: string, done: () => void, label = 'Done') { const d = h('div', 'head', '', c); h('h2', '', t, d); const b = h('button', 'go alt', label, d); b.onclick = done; b.id = 'done'; }
let bag: 'primary' | 'side' | 'gad' = 'primary';
function loadout() {
  const top = sheet?.dataset.is === `loadout-${bag}` ? sheet.querySelector('.lo-list,.lo-gad')!.scrollTop : 0, c = open(), live = game; c.classList.add('lo'); if (top || sheet) c.classList.toggle('fade', !top);
  head(c, 'Loadout', () => { if (live) { live.link.send({ t: 'load', l: s.load }); resume(); } else { close(); back!.char = ''; draw(); } });
  const again = () => keep(loadout), picture = (id: WeaponId, fit: Fit) => gunPicture(id, fit, s.load.skins?.[id]);
  const tabs = h('div', 'lo-tabs', '', c); for (const [k, t, v] of [['primary', 'Primary', WEAPONS[s.load.primary].name], ['side', 'Sidearm', WEAPONS[s.load.side].name], ['gad', 'Gadgets', s.load.gad.map((g) => GADGETS[g].name).join(' + ')]] as const) { const b = h('button', `cell${bag === k ? ' on' : ''}`, '', tabs); b.dataset.tab = k; b.setAttribute('aria-pressed', String(bag === k)); h('small', '', t, b); h('b', '', v, b); b.onclick = () => { bag = k; again(); }; }
  let list: HTMLElement;
  if (bag === 'gad') {
    const f = (list = h('div', 'lo-gad', '', c)); h('p', 'fine', 'Choose two. A new pick replaces the older one.', f).style.marginBottom = '10px'; const g = h('div', 'opts', '', f);
    for (const id of GADGET_IDS) { const d = GADGETS[id], i = s.load.gad.indexOf(id), e = h('button', `opt${i >= 0 ? ' on' : ''}`, '', g); e.setAttribute('aria-pressed', String(i >= 0)); e.append(icon(id)); h('b', '', d.name, e); h('span', '', `${d.text} ${d.charges > 1 ? `${d.charges} charges.` : 'One charge.'}`, e); h('em', '', `Counter: ${d.counter}`, e); e.onclick = () => { if (i < 0) s.load = { ...s.load, gad: [s.load.gad[1], id] }; saveSettings(s); again(); }; }
  } else {
    const slot = bag, ids: WeaponId[] = slot === 'primary' ? PRIMARIES : SIDEARMS, cur: WeaponId = s.load[slot], m = h('div', 'lo-main', '', c); list = h('div', 'lo-list', '', m);
    for (const id of ids) { const e = h('button', `opt${id === cur ? ' on' : ''}`, '', list), i = h('img', '', '', e) as HTMLImageElement; i.alt = ''; i.src = picture(id, fitOf(id)); e.setAttribute('aria-pressed', String(id === cur)); h('b', '', WEAPONS[id].name, e); h('span', '', WEAPONS[id].kind, e); e.onclick = () => { s.load = { ...s.load, [slot]: id }; useFits(); snd.play('draw'); saveSettings(s); again(); }; }
    const w = WEAPONS[cur], v = h('div', 'lo-show', '', m); h('h2', '', w.name, v); h('p', '', `${w.kind}. ${w.blurb}`, v);
    const B = h('div', 'bars', '', v); for (const [n, x] of [['Damage', Math.min(1, (w.damage * w.pellets) / 108)], ['Fire rate', Math.min(1, 0.075 / w.interval + 0.05)], ['Accuracy on the move', Math.max(0.05, 1 - w.moveSpread / 5)]] as const) { h('span', '', n, B); h('i', '', '', B).style.setProperty('--v', `${x * 100}%`); }
    mountFitPicker(v, cur, () => fitOf(cur), (n) => { s.fits = { ...s.fits, [cur]: n }; useFits(); saveSettings(s); (list.querySelector('.on img') as HTMLImageElement).src = picture(cur, n); }, picture);
  }
  sheet!.dataset.is = `loadout-${bag}`; list.scrollTop = top;
}
/** Shows a slider's position in its own fill. */
const fill = (i: HTMLInputElement) => { const f = () => i.style.setProperty('--v', `${(100 * (+i.value - +i.min)) / (+i.max - +i.min)}%`); f(); i.addEventListener('input', f); };
function settings() {
  const c = open(); head(c, 'Settings', () => (game ? pause() : (close(), draw()))); const g = h('div', 'setgrid', '', c);
  const range = (n: string, k: 'sens' | 'scopeSens' | 'fov' | 'vol' | 'touchSens' | 'assist' | 'bob', a: number, b: number, st: number, f = (v: number) => v.toFixed(2)) => { const l = h('label', '', n, g), i = h('input', '', '', l) as HTMLInputElement, o = h('span', '', f(s[k]), l); i.type = 'range'; i.min = String(a); i.max = String(b); i.step = String(st); i.value = String(s[k]); fill(i); i.oninput = () => { s[k] = +i.value; o.textContent = f(s[k]); if (k === 'vol') snd.setVolume(s.vol); saveSettings(s); }; };
  range('Mouse sensitivity', 'sens', 0.1, 4, 0.05); range('Scoped sensitivity', 'scopeSens', 0.2, 2, 0.05); range('Field of view', 'fov', 80, 120, 1, (v) => String(v)); range('View movement when walking', 'bob', 0, 1, 0.1, (v) => (v ? v.toFixed(1) : 'Off')); range('Volume', 'vol', 0, 1, 0.05); range('Touch sensitivity', 'touchSens', 0.3, 3, 0.05); range('Touch aim assist', 'assist', 0, 1, 0.1, (v) => (v ? v.toFixed(1) : 'Off'));
  const chk = (n: string, k: 'autofire' | 'fps' | 'rivalSkins' | 'aimToggle' | 'leanToggle' | 'autoLean') => { const l = h('label', '', n, g), i = h('input', '', '', l) as HTMLInputElement; i.type = 'checkbox'; i.checked = s[k]; i.onchange = () => { s[k] = i.checked; saveSettings(s); }; }; chk('Touch: fire when on target', 'autofire'); if (touch) chk('Touch: lean by itself when aiming beside cover', 'autoLean'); else { chk('Aim: press once to hold', 'aimToggle'); chk('Lean: press once to hold', 'leanToggle'); } chk('Show frame rate', 'fps'); chk('Show rival’s skins', 'rivalSkins');
  c.append(pick('Feel, in matches against bots', [['grounded', 'Grounded'], ['arena', 'First version, with bunny hops']], s.feel, (v) => { s.feel = v; if (!game) applyMove(FEELS[v]); settings(); }), pick('Graphics', [['auto', 'Automatic'], ['low', 'Fast'], ['high', 'Detailed']], s.quality, (v) => { s.quality = v; resize(); settings(); })); { const q = h('div', 'row', '', c); q.style.paddingLeft = '5px'; h('button', 'go alt', 'Edit crosshair', q).onclick = crosshair; h('button', 'go alt', 'How to play', q).onclick = help; }
  if (!touch) { const f = h('div', '', '', c); h('h3', '', 'Keys', f); const b = h('div', 'binds', '', f); for (const a in ACTION_NAMES) { const d = h('div', '', ACTION_NAMES[a as Action], b), k = h('button', 'key', keyName(s.binds[a as Action]), d); k.onclick = () => { k.textContent = '...'; addEventListener('keydown', (e) => { e.preventDefault(); e.stopPropagation(); if (e.code !== 'Escape') s.binds[a as Action] = e.code; saveSettings(s); settings(); }, { once: true, capture: true }); }; } }
}
function crosshair() {
  const c = open(); head(c, 'Crosshair', () => (game ? pause() : (close(), draw()))); const x = s.cross, box = h('div', 'xprev', '', c); for (const col of ['#8c8a7e', '#40544c', '#75362a', '#6b6b67', '#2c3130']) h('div', '', '', box).style.background = col; const cv = h('canvas', '', '', box) as HTMLCanvasElement;
  const paintX = () => { const d = Math.min(3, devicePixelRatio || 1), b = box.getBoundingClientRect(); cv.width = b.width * d; cv.height = b.height * d; const g = cv.getContext('2d')!; for (let i = 0; i < 5; i++) { const cx = ((i + 0.5) / 5) * cv.width; drawCross(g, s.cross, cx, cv.height * 0.32, 0, d); if (s.cross.move || s.cross.fire) drawCross(g, s.cross, cx, cv.height * 0.72, 7, d); } code.value = crossCode(s.cross); };
  h('p', '', 'Top: standing still. Bottom: opened by movement or firing, if you keep that on.', c).className = 'fine'; const up = (v: Partial<Cross>, redo = false) => { s.cross = { ...s.cross, ...v }; saveSettings(s); if (redo) crosshair(); else paintX(); };
  c.append(pick('Start from', CROSS_PRESETS.map(([n], i) => [i, n] as [number, string]), CROSS_PRESETS.findIndex(([, p]) => crossCode(p) === crossCode(x)), (i) => { s.cross = { ...CROSS_PRESETS[i][1] }; crosshair(); }), pick('Colour', CROSS_COLORS, x.color, (v) => up({ color: v }, true)));
  const g = h('div', 'setgrid', '', c), own = h('label', '', 'Any other colour', g), ci = h('input', '', '', own) as HTMLInputElement; ci.type = 'color'; ci.value = x.color; ci.oninput = () => up({ color: ci.value });
  const R = (n: string, k: 'opacity' | 'outline' | 'len' | 'thick' | 'gap' | 'dot', a: number, b: number, st: number) => { const l = h('label', '', n, g), i = h('input', '', '', l) as HTMLInputElement, o = h('span', '', String(x[k]), l); i.type = 'range'; i.min = String(a); i.max = String(b); i.step = String(st); i.value = String(x[k]); fill(i); i.oninput = () => { o.textContent = i.value; up({ [k]: +i.value }); }; };
  R('Line length', 'len', 0, 30, 1); R('Thickness', 'thick', 1, 8, 1); R('Gap', 'gap', 0, 30, 1); R('Centre dot', 'dot', 0, 10, 1); R('Outline', 'outline', 0, 3, 0.5); R('Opacity', 'opacity', 0.1, 1, 0.05);
  const K = (n: string, k: 'tee' | 'move' | 'fire') => { const l = h('label', '', n, g), i = h('input', '', '', l) as HTMLInputElement; i.type = 'checkbox'; i.checked = x[k]; i.onchange = () => up({ [k]: i.checked }); }; K('Open when moving', 'move'); K('Open when firing', 'fire'); K('Hide the top line', 'tee');
  const row = h('div', 'row', '', c), code = h('input', 'txt', '', row) as HTMLInputElement; code.setAttribute('aria-label', 'Crosshair code'); const use = h('button', 'go alt', 'Use code', row); use.classList.add('lk-small'); use.onclick = () => { const n = crossFrom(code.value); if (n) { s.cross = n; saveSettings(s); crosshair(); } else { use.textContent = 'Not a valid code'; setTimeout(() => { use.textContent = 'Use code'; }, 1500); } }; requestAnimationFrame(paintX);
}
function help() {
  const c = open(); head(c, 'How to play', () => (game ? pause() : settings())); const g = h('div', 'help', '', c), k = s.binds;
  const sec = (t: string, ...ps: string[]) => { const d = h('div', '', '', g); h('h3', '', t, d); for (const p of ps) h('p', '', p, d); };
  sec('A round', `Before the first round, and then every ${DEFAULT_BUILD} rounds, you get ${RULES.buildTime} seconds to place cover on your own half. “Build every” in the menu changes how often. What you build stays until somebody breaks it.`, 'If the match is tied one win short, overtime clears the arena and both players build once more.', 'With 50 seconds left the zone in the centre opens. Hold it alone for five seconds to win. After time runs out, standing outside it costs health.');
  sec('Building', touch ? 'You see the arena from above. Drag a piece out of the panel, then drag anywhere to adjust it, and tap Place. Tap one of your pieces to move or remove it.' : `You see the arena from above. Pick a piece with the mouse or keys 1 to ${BUILD_KINDS.length}, click to place it. ${keyName(k.turn)} or the wheel rotates. Click one of your pieces to move it, right-click to remove it.`, `Your budget covers everything you have standing, up to ${RULES.maxObjects} pieces. Taking a piece back returns all of its cost.`, `Pieces snap to each other and to the arena’s own walls. ${touch ? 'The Snap button' : keyName(k.snap)} turns that off and on.`, 'Green can be placed. Red tells you why not. No piece can close a route or shut anyone in: the game checks every placement.');
  sec('Teams', 'Matches can have up to five players on each side. Teammates carry a small mark over their head, and you can’t hurt each other. When you are down, you watch a teammate until the round ends.', 'In bigger teams each player builds fewer pieces, so talk about who closes what.');
  sec('Moving', touch ? 'Left thumb moves. Push it all the way to sprint, or only halfway to walk without a sound. Drag on the right to look.' : `WASD to move, ${keyName(k.sprint)} to sprint, ${keyName(k.walk)} to walk without a sound, ${keyName(k.crouch)} to crouch. Crouch while sprinting to slide.`, touch ? 'Face low cover and tap Jump to climb over it. Lean left and Lean right look around a corner while most of you stays hidden.' : `${keyName(k.jump)} jumps, or climbs over low cover right in front of you. ${keyName(k.leanL)} and ${keyName(k.leanR)} lean around a corner while most of you stays hidden.`, 'After sprinting, the weapon needs a moment to come up. Heavier guns need longer.');
  sec('Fighting', touch ? 'Tap Aim to look down the sights. Dragging from the Fire button also turns the view.' : `Left mouse fires, right mouse aims down the sights, ${keyName(k.reload)} reloads. 1, 2 and 3 switch weapons.`, 'Aim for anything past a few steps: shots from the hip spread wide, and moving makes it worse. The Ratchet and the sidearms suffer least.', 'Heavy rounds go through crates and thin metal. Everything placed can be destroyed.', touch ? 'Hold a gadget to preview it, let go to use it.' : `${keyName(k.g1)} and ${keyName(k.g2)} use gadgets, ${keyName(k.ability)} your ability. Hold to preview, let go to use.`, `Your ultimate${touch ? '' : ` (${keyName(k.ult)})`} is ready after ${RULES.ultRounds} rounds, win or lose. Your rival hears it coming just before it starts.`);
}
const school = new School({ ui, s, input, snd, hud, save: () => saveSettings(s), begin, leave, resume, open, close, head, loadout, settings, game: () => game });
function pause() { if (!game) return; if (school.on) { school.pause(); return; } game.paused = game.link.local; const c = open(true); h('h2', '', game.link.local ? 'Paused' : 'Menu', c); const b = (t: string, f: () => void, a = '') => (h('button', `go ${a}`, t, c).onclick = f); b('Resume', resume); c.lastElementChild!.id = 'back'; if (game.teams) b('Scoreboard', scores, 'alt'); b(['build', 'count'].includes(game.phase) ? 'Loadout' : 'Loadout for next round', loadout, 'alt'); b('Crosshair', crosshair, 'alt'); b('Settings', settings, 'alt'); b('How to play', help, 'alt'); if (game.link.local) b('Tune movement', tune, 'alt'); b('Leave match', leave, 'alt'); }
/** Live movement tuning for bot matches. */
function tune() {
  const c = open(); head(c, 'Tune movement', () => pause()); h('p', '', 'Changes apply at once in this bot match. Copy the values to keep them.', c); const g = h('div', 'setgrid', '', c);
  for (const k of Object.keys(MOVE) as (keyof MoveConfig)[]) { const l = h('label', '', k, g), i = h('input', '', '', l) as HTMLInputElement, o = h('span', '', String(MOVE[k]), l), v = MOVE[k]; i.type = 'range'; i.min = '0'; i.max = String(['autoBhop', 'aiming', 'lean'].includes(k) ? 1 : +(v * 2.5 || 2).toPrecision(2)); i.step = String(['autoBhop', 'aiming', 'lean'].includes(k) ? 1 : v > 50 ? 1 : 0.01); i.value = String(v); fill(i); i.oninput = () => { applyMove({ [k]: +i.value }); o.textContent = i.value; game?.link.send({ t: 'tune', move: { [k]: +i.value } }); }; }
  const b = h('button', 'go alt', 'Copy values', c); b.onclick = () => { navigator.clipboard?.writeText(JSON.stringify(MOVE, null, 2)).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = 'Copy was blocked'; }); };
}
let shown = false;
function results(g: Game) {
  if (shown) return; shown = true; const me = g.seats[g.you], foe = g.seats.find((q) => q.team !== g.side), people = g.seats.filter((q) => !q.bot).length, earned = inv.reward({ rounds: g.round, roundsWon: Math.min(me.score, g.round), won: me.score > (foe?.score ?? 0), hits: g.landed, bot: g.link.local || people < 2 ? s.skill : null }).then(async (r) => { wearing(await inv.load()); return r; }); g.landed = 0; setTimeout(() => {
    if (game !== g) return; const c = open(), a = g.seats[g.you], b = g.seats.find((q) => q.team !== g.side)!, won = a.score > b.score; c.classList.toggle('sides', g.teams); sheet!.classList.add('end'); c.classList.remove('fade'); c.style.setProperty('--c', won ? 'var(--teal)' : 'var(--strike)');
    const L = h('div', 'left', '', c), R = h('div', 'right', '', c); h('h2', '', won ? 'You win' : 'You lose', L); h('b', '', `${a.score} – ${b?.score ?? 0}`, L); h('p', '', g.teams ? `Your team of ${g.sizes[g.side]} against ${g.sizes[1 - g.side]}` : `${a.name} against ${b?.name ?? 'Rival'}`, L);
    if (g.teams) scoreboard(g, R); else if (g.link.local) { const m = (g.link as LocalLink).match, st = m.seats.map((q) => q.stats), T2 = h('table', 'res', '', R); const row = (...x: string[]) => { const tr = h('tr', '', '', T2); x.forEach((v, i) => h(i && T2.childElementCount > 1 ? 'td' : i ? 'th' : 'td', '', v, tr)); }; row('', 'You', 'Rival'); row('Damage', ...st.map((q) => String(q.damage))); row('Accuracy', ...st.map((q) => `${q.shots ? Math.round((100 * q.hits) / q.shots) : 0}%`)); row('Headshots', ...st.map((q) => String(q.heads))); }
    const spot = h('div', '', '', R); void earned.then((r) => { if (spot.isConnected) rewardCard(spot, r, boxes, snd, () => { leave(); collection(true); }); });
    const acts = h('div', 'acts2', '', R), again = h('button', 'go', 'Rematch', acts); again.id = 'again'; again.onclick = () => { again.textContent = g.teams ? 'Waiting for the others' : 'Waiting for your rival'; g.link.send({ t: 'again' }); }; const m = h('button', 'go alt', 'Main menu', acts); m.id = 'back'; m.onclick = leave; school.results(acts);
  }, 900);
}

// ---------- match flow ----------
function begin(link: Link) { snd.start(); menu.classList.add('hide'); close(); shown = false; if (touch) (async () => { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); await (screen.orientation as any)?.lock?.('landscape'); })().catch(() => { /* not offered here */ }); game = new Game(r, link, s, input, snd, hud, quality(), env); wait('Setting up the arena'); if (!touch) input.lock(); }
function wait(t: string) { const c = open(true); h('h2', '', t, c); if (game && !game.link.local) exit('Cancel', c); }
/** The button that leaves for the menu, on screens that offer nothing else. */
function exit(t: string, c: HTMLElement, a = 'go alt') { const b = h('button', a, t, c); b.id = 'back'; b.onclick = leave; }
hud.onWait = wait; hud.onFail = (t) => { const c = open(true); h('h2', '', 'Match ended', c); h('p', '', t, c); exit('Main menu', c, 'go'); };
hud.onBegin = () => { const g = game!; if (g.waiting) { const c = open(!g.teams); if (g.teams) { lobby(g, c); return; } h('h2', '', 'Waiting for your rival', c); h('p', '', 'Send this link, or read out the code.', c); const u = `${location.origin}${location.pathname}?join=${g.code}`; h('div', 'txt', u, c); h('div', 'code', g.code, c); const b = h('button', 'go', 'Copy link', c); b.onclick = () => navigator.clipboard?.writeText(u).then(() => { b.textContent = 'Copied'; }, () => {}); exit('Cancel', c); } else { shown = false; close(); input.active = true; if (!touch && !input.locked) input.lock(); } };
/** Before a team match online: who is on which side, and the way to begin without waiting for everybody. */
function lobby(g: Game, c: HTMLElement) {
  c.classList.add('lobby'); const u = `${location.origin}${location.pathname}?join=${g.code}`, top = h('div', 'head', '', c); h('h2', '', g.code, top); const cp = h('button', 'go alt', 'Copy link', top); cp.onclick = () => navigator.clipboard?.writeText(u).then(() => { cp.textContent = 'Copied'; }, () => {});
  h('p', 'fine', 'Send the link, or read out the code. The match starts by itself once every place is taken.', c);
  const two = h('div', 'boards', '', c); for (const t of [g.side, 1 - g.side]) { const d = h('div', `side ${t === g.side ? 'us' : 'them'}`, '', two); h('h3', '', t === g.side ? 'Your team' : 'Rivals', d); const q = g.seats.map((x, i) => ({ x, i })).filter(({ x }) => x.team === t); for (const { x, i } of q) h('p', '', `${x.name}${i === g.you ? ' (you)' : x.online ? '' : ' (away)'}`, d); for (let i = q.length; i < g.sizes[t]; i++) h('p', 'free', 'Empty', d); }
  const n = g.sizes[0] + g.sizes[1] - g.seats.length, row = h('div', 'row acts2', '', c);
  if (g.you === 0) { const b = h('button', 'go', `Start with ${n} bot${n > 1 ? 's' : ''}`, row); b.id = 'start'; b.onclick = () => g.link.send({ t: 'start' }); } else h('p', 'fine', `${g.seats[0].name} can start the match early. Bots take the empty places.`, row);
  if (g.seats.filter((q) => q.team !== g.side).length < g.sizes[1 - g.side]) { const b = h('button', 'go alt', 'Change team', row); b.id = 'swap'; b.onclick = () => g.link.send({ t: 'team' }); } exit('Cancel', row);
}
hud.onBuild = () => { if (shown) { shown = false; resume(); } }; hud.onDone = (g) => results(g); hud.onPause = pause; hud.onLoad = () => { if (game?.phase === 'build') loadout(); };
function leave() { school.reset(); game?.destroy(); game = null; hud.end(); input.active = false; input.unlock(); close(); menu.classList.remove('hide'); draw(); }
input.onLockLost = () => { if (game && !sheet) pause(); };
input.onAction = (a) => {
  const g = game; if (!g || sheet) return true; const b = g.phase === 'build';
  if (a === 'place') { if (b) g.place(); return b; } if (a === 'remove') { if (b) g.remove(); return b; }
  if (a === 'wheel+' || a === 'wheel-') { const d = a === 'wheel+' ? 1 : -1; if (b) g.turn(d); else input.slot = ((g.me?.slot ?? 0) + d + 3) % 3; return true; }
  if (a.startsWith('item')) { const i = +a.slice(4) - 1; if (b && BUILD_KINDS[i]) g.choose(BUILD_KINDS[i]); return b; }
  if (a === 'turn') { if (b) g.turn(); return true; } if (a === 'snap') { if (b) g.setSnap(); return b; } if (a === 'reload') return b; if (a === 'load') { if (b || g.phase === 'over' || school.free) loadout(); return true; } if (a === 'ready') { if (b) g.link.send({ t: 'ready' }); return true; } return false;
};
addEventListener('keydown', (e) => { if (e.code === 'Escape' && !input.locked) { if (sheet) sheet.querySelector<HTMLElement>('#done')?.click(); else if (game) pause(); } });
// A phone's back button closes what is open instead of leaving the page. That takes one spare history entry, put there by
// a press, because browsers skip entries that a page adds by itself.
const inside = () => locker || !!sheet || !!game, guard = () => { if (inside() && !history.state?.inside) history.pushState({ inside: true }, ''); };
addEventListener('click', () => setTimeout(guard)); addEventListener('pointerup', guard);
addEventListener('popstate', () => { if (locker) lockerBack(); else if (sheet) sheet.querySelector<HTMLElement>('#done,#back')?.click(); else if (game) pause(); guard(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && game?.link.local && !sheet) pause(); });

// ---------- loop ----------
let last = performance.now(), hold = false;
function render(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now; if (locker) return; tickSkins(dt); if (game?.stage) { game.frame(dt, W, H); if (game) school.frame(game, dt); return; } if (!back || game) return; t0 += dt;
  const low = H <= 480, a = -0.5 + Math.sin(t0 * 0.12) * 0.12, z = back.stage.map.zone, off = low ? 92 : 98; cam.aspect = W / H; cam.setViewOffset(W, H, W * 0.012, 0, W, H); cam.position.set(z.x + Math.sin(a) * off, 58, z.z + Math.cos(a) * off + 26); cam.lookAt(z.x, low ? 40 : 39, z.z); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  back.body.update(dt, { x: z.x, y: 0, z: z.z, yaw: Math.PI - 0.35, pitch: -0.12 + Math.sin(t0) * 0.02, vx: 0, vz: 0, duck: 0, ground: true, slide: false, dead: 0, fallX: 0, fallZ: 0 }); back.stage.update(dt, false, false, [0, 0], [], cam, false); podium.render(r, back.stage.scene, cam, W / H, dt);
}
r.setAnimationLoop((n) => { if (!hold) render(n); });
draw(); document.querySelector('#loading')?.remove(); void inv.load().then((c) => { wearing(c); if (back) back.char = ''; if (!game) draw(); });
// Hooks for automated checks
(window as any).__sd = { get game() { return game; }, input, s, inv, collection, hold: (v: boolean) => { hold = v; last = performance.now(); }, step: (ms: number, n = 1) => { for (let i = 0; i < n; i++) render(last + ms); }, hud, snd, school };
