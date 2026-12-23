import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SKILLS } from '../shared/bot.ts';
import { CHARACTERS, CHAR_IDS } from '../shared/characters.ts';
import { applyMove } from '../shared/attachments.ts';
import { FEELS, MATCH_LENGTHS, MOVE, RULES, type MoveConfig } from '../shared/config.ts';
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
snd.volume = s.vol;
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
let back: { stage: Stage; body: Body; char: string; map: string } | null = null, cam = new T.PerspectiveCamera(38, 1, 1, 9000), t0 = 0;

// ---------- backdrop: the chosen character standing in the chosen arena ----------
function backdrop() { if (back?.map === s.map && back.char === s.char) return; if (back?.map !== s.map) back = { stage: new Stage(MAPS[s.map](), quality(), 0, env), body: null as unknown as Body, char: '', map: s.map }; back!.body?.dispose(); back!.body = buildBody(s.char, null, s.load.primary, fitOf(s.load.primary), s.load.skins); back!.char = s.char; back!.stage.scene.add(back!.body.root); }

// ---------- skins and crates ----------
const inv: Inventory = new BrowserInventory(); let boxes = 0, locker = false;
/** Skins travel with the loadout, so the referee passes them on to the rival. */
function wearing(c: Collection) { s.load = { ...s.load, skins: c.worn }; boxes = crates(c); }
function collection(openNow = false) { if (locker) return; locker = true; void openLocker({ ui, inv, snd, shooter: s.load.side, onChange: wearing, onClose: () => { locker = false; last = performance.now(); if (back) back.char = ''; draw(); } }, openNow); }

// ---------- menu ----------
const menu = h('div', 'menu', '', ui);
function pick<V extends string | number>(label: string, opts: [V, string][], cur: V, on: (v: V) => void) { const f = h('div', 'field'); if (label) h('span', '', label, f); const p = h('div', 'pick', '', f); for (const [v, t] of opts) { const b = h('button', v === cur ? 'on' : '', t, p); b.onclick = () => { snd.start(); snd.play('ui'); on(v); saveSettings(s); draw(); }; } return f; }
function draw() {
  backdrop(); menu.replaceChildren(); const L = h('div', 'side', '', menu); h('h1', '', '', L).innerHTML = stacked + wide; h('p', 'sub', 'One rival. Build the arena, then break it.', L); const offer = school.offer(draw); if (offer) L.append(offer);
  const tabs = h('div', 'tabs', '', L); for (const [k, t] of [['bot', 'Against a bot'], ['friend', 'Against a friend']] as const) { const b = h('button', tab === k ? 'on' : '', t, tabs); b.onclick = () => { tab = k; draw(); }; }
  const maps = pick('Arena', MAP_IDS.map((m) => [m, MAPS[m]().name] as [string, string]), s.map, (v) => { s.map = v; }), rounds = pick('Match', MATCH_LENGTHS.map((n, i) => [n, `${i ? 'To' : 'First to'} ${Math.ceil(n / 2)}`] as [number, string]), s.rounds, (v) => { s.rounds = v; });
  if (tab === 'bot') { L.append(pick('Rival', SKILLS.map((k, i) => [i, k.name] as [number, string]), s.skill, (v) => { s.skill = v; })); h('div', 'note', SKILLS[s.skill].text, L); L.append(maps, rounds); const g = h('button', 'go', 'Play', L); g.id = 'play'; g.onclick = () => begin(new LocalLink({ feel: s.feel, map: s.map, rounds: s.rounds, skill: s.skill, name: s.name, char: s.char, load: s.load })); }
  else if (!ONLINE) { h('p', '', 'Matches against a friend need the game server, which this page does not have. Play a bot here, or open the game from the server’s own address.', L); }
  else { const n = h('div', 'field', '', L); h('span', '', 'Your name', n); const nm = h('input', 'txt', '', n) as HTMLInputElement; nm.maxLength = 16; nm.value = s.name; nm.onchange = () => { s.name = nm.value.trim() || 'Player'; saveSettings(s); }; L.append(maps, rounds); const host = h('button', 'go', 'Create match', L); host.id = 'host'; host.onclick = () => begin(new SocketLink(WS, { touch, code: '', map: s.map, rounds: s.rounds, name: nm.value.trim() || 'Player', char: s.char, load: s.load })); const j = h('div', 'row', '', L), code = h('input', 'txt', '', j) as HTMLInputElement; code.placeholder = 'Match code'; code.maxLength = 5; code.id = 'code'; code.value = new URLSearchParams(location.search).get('join') ?? ''; const go = h('button', 'go alt', 'Join', j); go.id = 'join'; go.onclick = () => { if (code.value.trim()) begin(new SocketLink(WS, { touch, code: code.value.trim().toUpperCase(), map: s.map, rounds: s.rounds, name: nm.value.trim() || 'Player', char: s.char, load: s.load })); else code.focus(); }; }
  const k = h('div', 'links', '', L); for (const [t, f] of [[`Collection${boxes ? ` (${boxes})` : ''}`, collection], ['Loadout', loadout], ['Crosshair', crosshair], ['Settings', settings], ['Training', () => school.open()]] as const) h('button', '', t, k).onclick = () => { snd.start(); snd.play('ui'); f(); };
  const R = h('div', 'roster', '', menu), c = CHARACTERS[s.char], b = h('div', 'bio fade', '', R), hd = h('h2', '', c.name, b); h('small', '', c.role, hd); const p1 = h('p', '', '', b); h('b', '', c.passive.name, p1); p1.append(`  ${c.passive.text}`); const p2 = h('p', '', '', b); h('b', '', c.ability.name, p2); p2.append(`  ${c.ability.text}`); const p3 = h('p', '', '', b); h('b', '', c.ultimate.name, p3); p3.append(`  ${c.ultimate.text}`);
  const row = h('div', 'chars', '', R); for (const id of CHAR_IDS) { const e = h('button', id === s.char ? 'on' : '', CHARACTERS[id].name, row); e.style.background = `#${CHARACTERS[id].color.toString(16).padStart(6, '0')}`; e.onclick = () => { snd.start(); snd.play('ui'); s.char = id; saveSettings(s); draw(); }; }
}

// ---------- sheets ----------
function open(small = false) { close(); sheet = h('div', 'sheet', '', ui); input.active = false; input.unlock(); return h('div', `card fade${small ? ' small' : ''}`, '', sheet); }
function close() { sheet?.remove(); sheet = null; }
function resume() { close(); if (game) { game.paused = false; input.active = true; input.lock(); } }
function head(c: HTMLElement, t: string, done: () => void, label = 'Done') { const d = h('div', 'head', '', c); h('h2', '', t, d); const b = h('button', 'go alt', label, d); b.style.cssText = 'padding:9px 18px;font-size:24px'; b.onclick = done; b.id = 'done'; }
function loadout() {
  const top = sheet?.dataset.is === 'loadout' ? sheet.firstElementChild!.scrollTop : 0, c = open(), live = game; head(c, 'Loadout', () => { if (live) { live.link.send({ t: 'load', l: s.load }); resume(); } else { close(); back!.char = ''; draw(); } });
  const picture = (id: WeaponId, fit: Fit) => gunPicture(id, fit, s.load.skins?.[id]);
  const wep = (title: string, ids: WeaponId[], cur: WeaponId, on: (w: WeaponId) => void) => { const f = h('div', '', '', c); h('h3', '', title, f); const g = h('div', 'opts', '', f); for (const id of ids) { const w = WEAPONS[id], e = h('button', `opt${id === cur ? ' on' : ''}`, '', g); (h('img', '', '', e) as HTMLImageElement).src = picture(id, fitOf(id)); h('b', '', w.name, e); h('span', '', `${w.kind}. ${w.blurb}`, e); const B = h('div', 'bars', '', e); for (const [n, v] of [['Damage', Math.min(1, (w.damage * w.pellets) / 108)], ['Rate', Math.min(1, 0.075 / w.interval + 0.05)], ['On the move', Math.max(0.05, 1 - w.moveSpread / 5)]] as const) { h('span', '', n, B); h('i', '', '', B).style.setProperty('--v', `${v * 100}%`); } e.onclick = () => { on(id); useFits(); snd.play('draw'); saveSettings(s); loadout(); }; }
    mountFitPicker(f, cur, () => fitOf(cur), (n) => { s.fits = { ...s.fits, [cur]: n }; useFits(); saveSettings(s); snd.start(); snd.play('ui'); (g.querySelector('.on img') as HTMLImageElement).src = picture(cur, n); }, picture); };
  wep('Primary', PRIMARIES, s.load.primary, (w) => { s.load = { ...s.load, primary: w }; }); wep('Sidearm', SIDEARMS, s.load.side, (w) => { s.load = { ...s.load, side: w }; });
  const f = h('div', '', '', c); h('h3', '', 'Gadgets, choose two', f); const g = h('div', 'opts', '', f); for (const id of GADGET_IDS) { const d = GADGETS[id], i = s.load.gad.indexOf(id), e = h('button', `opt${i >= 0 ? ' on' : ''}`, '', g); h('b', '', `${d.name}${i >= 0 ? ` (${i + 1})` : ''}`, e); h('span', '', `${d.text} ${d.charges > 1 ? `${d.charges} charges.` : 'One charge.'}`, e); h('span', '', `Counter: ${d.counter}`, e).style.color = '#a83322'; e.onclick = () => { if (i < 0) s.load = { ...s.load, gad: [s.load.gad[1], id] }; saveSettings(s); snd.play('ui'); loadout(); }; }
  sheet!.dataset.is = 'loadout'; c.scrollTop = top;
}
function settings() {
  const c = open(); head(c, 'Settings', () => (game ? pause() : (close(), draw()))); const g = h('div', 'setgrid', '', c);
  const range = (n: string, k: 'sens' | 'scopeSens' | 'fov' | 'vol' | 'touchSens' | 'assist' | 'bob', a: number, b: number, st: number, f = (v: number) => v.toFixed(2)) => { const l = h('label', '', n, g), i = h('input', '', '', l) as HTMLInputElement, o = h('span', '', f(s[k]), l); i.type = 'range'; i.min = String(a); i.max = String(b); i.step = String(st); i.value = String(s[k]); i.oninput = () => { s[k] = +i.value; o.textContent = f(s[k]); if (k === 'vol') snd.setVolume(s.vol); saveSettings(s); }; };
  range('Mouse sensitivity', 'sens', 0.1, 4, 0.05); range('Scoped sensitivity', 'scopeSens', 0.2, 2, 0.05); range('Field of view', 'fov', 80, 120, 1, (v) => String(v)); range('View movement when walking', 'bob', 0, 1, 0.1, (v) => (v ? v.toFixed(1) : 'Off')); range('Volume', 'vol', 0, 1, 0.05); range('Touch sensitivity', 'touchSens', 0.3, 3, 0.05); range('Touch aim assist', 'assist', 0, 1, 0.1, (v) => (v ? v.toFixed(1) : 'Off'));
  const chk = (n: string, k: 'autofire' | 'fps' | 'rivalSkins' | 'aimToggle' | 'leanToggle' | 'autoLean') => { const l = h('label', '', n, g), i = h('input', '', '', l) as HTMLInputElement; i.type = 'checkbox'; i.checked = s[k]; i.onchange = () => { s[k] = i.checked; saveSettings(s); }; }; chk('Touch: fire when on target', 'autofire'); if (touch) chk('Touch: lean by itself when aiming beside cover', 'autoLean'); else { chk('Aim: press once to hold', 'aimToggle'); chk('Lean: press once to hold', 'leanToggle'); } chk('Show frame rate', 'fps'); chk('Show rival’s skins', 'rivalSkins');
  c.append(pick('Feel, in matches against bots', [['grounded', 'Grounded'], ['arena', 'First version, with bunny hops']], s.feel, (v) => { s.feel = v; if (!game) applyMove(FEELS[v]); settings(); }), pick('Graphics', [['auto', 'Automatic'], ['low', 'Fast'], ['high', 'Detailed']], s.quality, (v) => { s.quality = v; resize(); settings(); })); { const b = h('button', 'go alt', 'Edit crosshair', c); b.onclick = crosshair; }
  if (!touch) { const f = h('div', '', '', c); h('h3', '', 'Keys', f); const b = h('div', 'binds', '', f); for (const a in ACTION_NAMES) { const d = h('div', '', ACTION_NAMES[a as Action], b), k = h('button', 'key', keyName(s.binds[a as Action]), d); k.onclick = () => { k.textContent = '...'; addEventListener('keydown', (e) => { e.preventDefault(); e.stopPropagation(); if (e.code !== 'Escape') s.binds[a as Action] = e.code; saveSettings(s); settings(); }, { once: true, capture: true }); }; } }
}
function crosshair() {
  const c = open(); head(c, 'Crosshair', () => (game ? pause() : (close(), draw()))); const x = s.cross, box = h('div', 'xprev', '', c); for (const col of ['#a5492e', '#c9ab84', '#1d6f66', '#9cc4dc', '#dcd6cc']) h('div', '', '', box).style.background = col; const cv = h('canvas', '', '', box) as HTMLCanvasElement;
  const paintX = () => { const d = Math.min(3, devicePixelRatio || 1), b = box.getBoundingClientRect(); cv.width = b.width * d; cv.height = b.height * d; const g = cv.getContext('2d')!; for (let i = 0; i < 5; i++) { const cx = ((i + 0.5) / 5) * cv.width; drawCross(g, s.cross, cx, cv.height * 0.32, 0, d); if (s.cross.move || s.cross.fire) drawCross(g, s.cross, cx, cv.height * 0.72, 7, d); } code.value = crossCode(s.cross); };
  h('p', '', 'Top: standing still. Bottom: opened by movement or firing, if you keep that on.', c).style.fontSize = '15px'; const up = (v: Partial<Cross>, redo = false) => { s.cross = { ...s.cross, ...v }; saveSettings(s); if (redo) crosshair(); else paintX(); };
  c.append(pick('Start from', CROSS_PRESETS.map(([n], i) => [i, n] as [number, string]), CROSS_PRESETS.findIndex(([, p]) => crossCode(p) === crossCode(x)), (i) => { s.cross = { ...CROSS_PRESETS[i][1] }; crosshair(); }), pick('Colour', CROSS_COLORS, x.color, (v) => up({ color: v }, true)));
  const g = h('div', 'setgrid', '', c), own = h('label', '', 'Any other colour', g), ci = h('input', '', '', own) as HTMLInputElement; ci.type = 'color'; ci.value = x.color; ci.oninput = () => up({ color: ci.value });
  const R = (n: string, k: 'opacity' | 'outline' | 'len' | 'thick' | 'gap' | 'dot', a: number, b: number, st: number) => { const l = h('label', '', n, g), i = h('input', '', '', l) as HTMLInputElement, o = h('span', '', String(x[k]), l); i.type = 'range'; i.min = String(a); i.max = String(b); i.step = String(st); i.value = String(x[k]); i.oninput = () => { o.textContent = i.value; up({ [k]: +i.value }); }; };
  R('Line length', 'len', 0, 30, 1); R('Thickness', 'thick', 1, 8, 1); R('Gap', 'gap', 0, 30, 1); R('Centre dot', 'dot', 0, 10, 1); R('Outline', 'outline', 0, 3, 0.5); R('Opacity', 'opacity', 0.1, 1, 0.05);
  const K = (n: string, k: 'tee' | 'move' | 'fire') => { const l = h('label', '', n, g), i = h('input', '', '', l) as HTMLInputElement; i.type = 'checkbox'; i.checked = x[k]; i.onchange = () => up({ [k]: i.checked }); }; K('Open when moving', 'move'); K('Open when firing', 'fire'); K('Hide the top line', 'tee');
  const row = h('div', 'row', '', c), code = h('input', 'txt', '', row) as HTMLInputElement; code.setAttribute('aria-label', 'Crosshair code'); const use = h('button', 'go alt', 'Use code', row); use.style.cssText = 'white-space:nowrap;font-size:22px;padding:10px 16px'; use.onclick = () => { const n = crossFrom(code.value); if (n) { s.cross = n; saveSettings(s); crosshair(); } else { use.textContent = 'Not a valid code'; setTimeout(() => { use.textContent = 'Use code'; }, 1500); } }; requestAnimationFrame(paintX);
}
function help() {
  const c = open(); head(c, 'How to play', () => (game ? pause() : close())); const g = h('div', 'help', '', c), k = s.binds;
  const sec = (t: string, ...ps: string[]) => { const d = h('div', '', '', g); h('h3', '', t, d); for (const p of ps) h('p', '', p, d); };
  sec('A round', `Before every ${RULES.buildEvery}rd round, starting with the first, you get ${RULES.buildTime} seconds to place cover on your own half. What you build stays until somebody breaks it.`, 'If the match is tied one win short, overtime clears the arena and both players build once more.', 'With 50 seconds left the zone in the centre opens. Hold it alone for five seconds to win. After time runs out, standing outside it costs health.');
  sec('Building', touch ? 'You see the arena from above. Drag a piece out of the panel, then drag anywhere to adjust it, and tap Place. Tap one of your pieces to move or remove it.' : `You see the arena from above. Pick a piece with the mouse or keys 1 to ${BUILD_KINDS.length}, click to place it. ${keyName(k.turn)} or the wheel rotates. Click one of your pieces to move it, right-click to remove it.`, `Your budget covers everything you have standing, up to ${RULES.maxObjects} pieces. Taking a piece back returns all of its cost.`, 'Green can be placed. Red tells you why not. No piece can close a route or shut anyone in: the game checks every placement.');
  sec('Moving', touch ? 'Left thumb moves. Push it all the way to sprint, or only halfway to walk without a sound. Drag on the right to look.' : `WASD to move, ${keyName(k.sprint)} to sprint, ${keyName(k.walk)} to walk without a sound, ${keyName(k.crouch)} to crouch. Crouch while sprinting to slide.`, touch ? 'Face low cover and tap Jump to climb over it. Lean left and Lean right look around a corner while most of you stays hidden.' : `${keyName(k.jump)} jumps, or climbs over low cover right in front of you. ${keyName(k.leanL)} and ${keyName(k.leanR)} lean around a corner while most of you stays hidden.`, 'After sprinting, the weapon needs a moment to come up. Heavier guns need longer.');
  sec('Fighting', touch ? 'Tap Aim to look down the sights. Dragging from the Fire button also turns the view.' : `Left mouse fires, right mouse aims down the sights, ${keyName(k.reload)} reloads. 1, 2 and 3 switch weapons.`, 'Aim for anything past a few steps: shots from the hip spread wide, and moving makes it worse. The Ratchet and the sidearms suffer least.', 'Heavy rounds go through crates and thin metal. Everything placed can be destroyed.', touch ? 'Hold a gadget to preview it, let go to use it.' : `${keyName(k.g1)} and ${keyName(k.g2)} use gadgets, ${keyName(k.ability)} your ability. Hold to preview, let go to use.`, `Your ultimate${touch ? '' : ` (${keyName(k.ult)})`} is ready after ${RULES.ultRounds} rounds, win or lose. Your rival hears it coming just before it starts.`);
}
const school = new School({ ui, s, input, snd, hud, save: () => saveSettings(s), begin, leave, resume, open, close, head, loadout, settings, game: () => game });
function pause() { if (!game) return; if (school.on) { school.pause(); return; } game.paused = game.link.local; const c = open(true); h('h2', '', game.link.local ? 'Paused' : 'Menu', c); const b = (t: string, f: () => void, a = '') => (h('button', `go ${a}`, t, c).onclick = f); b('Resume', resume); b(['build', 'count'].includes(game.phase) ? 'Loadout' : 'Loadout for next round', loadout, 'alt'); b('Crosshair', crosshair, 'alt'); b('Settings', settings, 'alt'); b('How to play', help, 'alt'); if (game.link.local) b('Tune movement', tune, 'alt'); b('Leave match', leave, 'alt'); }
/** Live movement tuning for bot matches. */
function tune() {
  const c = open(); head(c, 'Tune movement', () => pause()); h('p', '', 'Changes apply at once in this bot match. Copy the values to keep them.', c); const g = h('div', 'setgrid', '', c);
  for (const k of Object.keys(MOVE) as (keyof MoveConfig)[]) { const l = h('label', '', k, g), i = h('input', '', '', l) as HTMLInputElement, o = h('span', '', String(MOVE[k]), l), v = MOVE[k]; i.type = 'range'; i.min = '0'; i.max = String(['autoBhop', 'aiming', 'lean'].includes(k) ? 1 : +(v * 2.5 || 2).toPrecision(2)); i.step = String(['autoBhop', 'aiming', 'lean'].includes(k) ? 1 : v > 50 ? 1 : 0.01); i.value = String(v); i.oninput = () => { applyMove({ [k]: +i.value }); o.textContent = i.value; game?.link.send({ t: 'tune', move: { [k]: +i.value } }); }; }
  const b = h('button', 'go alt', 'Copy values', c); b.onclick = () => { navigator.clipboard?.writeText(JSON.stringify(MOVE, null, 2)).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = 'Copy was blocked'; }); };
}
let shown = false;
function results(g: Game) {
  if (shown) return; shown = true; const me = g.seats[g.you], foe = g.seats[1 - g.you], earned = inv.reward({ rounds: g.round, roundsWon: Math.min(me.score, g.round), won: me.score > (foe?.score ?? 0), hits: g.landed, bot: g.link.local ? s.skill : null }).then(async (r) => { wearing(await inv.load()); return r; }); g.landed = 0; setTimeout(() => {
    if (game !== g) return; const c = open(true), a = g.seats[g.you], b = g.seats[1 - g.you], won = a.score > b.score; const t = h('h2', '', won ? 'You win the match' : 'Match lost', c); t.style.color = won ? 'var(--teal)' : 'var(--coral)'; h('p', '', `${a.name} ${a.score}, ${b?.name ?? 'Rival'} ${b?.score ?? 0}`, c).style.fontSize = '22px'; if (g.link.local) { const m = (g.link as LocalLink).match, st = m.seats.map((q) => q.stats), T2 = h('table', 'res', '', c); const row = (...x: string[]) => { const tr = h('tr', '', '', T2); x.forEach((v, i) => h(i && T2.childElementCount > 1 ? 'td' : i ? 'th' : 'td', '', v, tr)); }; row('', 'You', 'Rival'); row('Damage', ...st.map((q) => String(q.damage))); row('Accuracy', ...st.map((q) => `${q.shots ? Math.round((100 * q.hits) / q.shots) : 0}%`)); row('Headshots', ...st.map((q) => String(q.heads))); }
    const spot = h('div', '', ''); c.insertBefore(spot, c.children[2] ?? null); void earned.then((r) => { if (spot.isConnected) rewardCard(spot, r, boxes, snd, () => { leave(); collection(true); }); });
    const again = h('button', 'go', 'Rematch', c); again.id = 'again'; again.onclick = () => { again.textContent = 'Waiting for your rival'; g.link.send({ t: 'again' }); }; school.results(c); h('button', 'go alt', 'Main menu', c).onclick = leave;
  }, 900);
}

// ---------- match flow ----------
function begin(link: Link) { snd.start(); menu.classList.add('hide'); close(); shown = false; if (touch) (async () => { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); await (screen.orientation as any)?.lock?.('landscape'); })().catch(() => { /* not offered here */ }); game = new Game(r, link, s, input, snd, hud, quality(), env); wait('Setting up the arena'); if (!touch) input.lock(); }
function wait(t: string) { const c = open(true); h('h2', '', t, c); if (game && !game.link.local) h('button', 'go alt', 'Cancel', c).onclick = leave; }
hud.onWait = wait; hud.onFail = (t) => { const c = open(true); h('h2', '', 'Match ended', c); h('p', '', t, c); h('button', 'go', 'Main menu', c).onclick = leave; };
hud.onBegin = () => { const g = game!; if (g.seats.length < 2) { const c = open(true); h('h2', '', 'Waiting for your rival', c); h('p', '', 'Send this link, or read out the code.', c); const u = `${location.origin}${location.pathname}?join=${g.code}`; h('div', 'txt', u, c); h('div', '', g.code, c).style.cssText = 'font:900 64px/1 var(--disp);color:var(--coral);letter-spacing:.06em'; const b = h('button', 'go', 'Copy link', c); b.onclick = () => navigator.clipboard?.writeText(u).then(() => { b.textContent = 'Copied'; }, () => {}); h('button', 'go alt', 'Cancel', c).onclick = leave; } else { shown = false; close(); input.active = true; if (!touch && !input.locked) input.lock(); } };
hud.onBuild = () => { if (shown) { shown = false; resume(); } }; hud.onDone = (g) => results(g); hud.onPause = pause; hud.onLoad = () => { if (game?.phase === 'build') loadout(); };
function leave() { school.reset(); game?.destroy(); game = null; hud.end(); input.active = false; input.unlock(); close(); menu.classList.remove('hide'); draw(); }
input.onLockLost = () => { if (game && !sheet) pause(); };
input.onAction = (a) => {
  const g = game; if (!g || sheet) return true; const b = g.phase === 'build';
  if (a === 'place') { if (b) g.place(); return b; } if (a === 'remove') { if (b) g.remove(); return b; }
  if (a === 'wheel+' || a === 'wheel-') { const d = a === 'wheel+' ? 1 : -1; if (b) g.turn(d); else input.slot = ((g.me?.slot ?? 0) + d + 3) % 3; return true; }
  if (a.startsWith('item')) { const i = +a.slice(4) - 1; if (b && BUILD_KINDS[i]) g.choose(BUILD_KINDS[i]); return b; }
  if (a === 'turn') { if (b) g.turn(); return true; } if (a === 'reload') return b; if (a === 'load') { if (b || g.phase === 'over' || school.free) loadout(); return true; } if (a === 'ready') { if (b) g.link.send({ t: 'ready' }); return true; } return false;
};
addEventListener('keydown', (e) => { if (e.code === 'Escape' && game && !input.locked) { if (sheet) { if (sheet.querySelector('#done')) (sheet.querySelector('#done') as HTMLElement).click(); } else pause(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && game?.link.local && !sheet) pause(); });

// ---------- loop ----------
let last = performance.now(), hold = false;
function render(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now; if (locker) return; tickSkins(dt); if (game?.stage) { game.frame(dt, W, H); if (game) school.frame(game, dt); return; } if (!back || game) return; t0 += dt;
  const a = -0.5 + Math.sin(t0 * 0.12) * 0.22, z = back.stage.map.zone, off = 128; cam.aspect = W / H; cam.setViewOffset(W, H, -W * 0.075, 0, W, H); cam.position.set(z.x + Math.sin(a) * off, 58, z.z + Math.cos(a) * off + 30); cam.lookAt(z.x, 40, z.z + 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  back.body.update(dt, { x: z.x, y: 0, z: z.z, yaw: Math.PI - 0.35, pitch: -0.12 + Math.sin(t0) * 0.02, vx: 0, vz: 0, duck: 0, ground: true, slide: false, dead: 0, fallX: 0, fallZ: 0 }); back.stage.update(dt, false, false, [0, 0], [], cam, false); r.autoClear = true; r.render(back.stage.scene, cam);
}
r.setAnimationLoop((n) => { if (!hold) render(n); });
draw(); document.querySelector('#loading')?.remove(); void inv.load().then((c) => { wearing(c); if (back) back.char = ''; if (!game) draw(); });
// Hooks for automated checks
(window as any).__sd = { get game() { return game; }, input, s, inv, collection, hold: (v: boolean) => { hold = v; last = performance.now(); }, step: (ms: number, n = 1) => { for (let i = 0; i < n; i++) render(last + ms); }, hud, snd, school };
