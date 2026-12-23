import { Sound } from './audio.js';
import { Rewards, AFTER_SHOT, GAME_GAIN } from './reward-player.js';
import { Guns } from './gun-player.js';

const $ = (id) => document.getElementById(id);
const SETS = [
  ['impact', 'Impact', 'Realistic, short and dry'],
  ['helmet', 'Helmet', 'Steel ring, hard contact'],
  ['crunch', 'Crunch', 'Dry double crack, no note'],
  ['crystal', 'Crystal', 'Glass chime, in tune'],
  ['rimshot', 'Rimshot', 'Snare rim and drums'],
  ['pulse', 'Pulse', 'Fat synth pop, jumps up'],
  ['bolt', 'Bolt', 'Machined click-clack'],
];
const EVENTS = [['head', 'Headshot'], ['hit', 'Body hit'], ['headkill', 'Headshot kill'], ['kill', 'Kill'], ['round', 'Round win'], ['match', 'Match win'], ['reload', 'Reload done'], ['place', 'Piece placed'], ['ability', 'Ability lands']];
const MODES = [['alone', 'Alone'], ['game', 'In game'], ['row', '8 in a row'], ['fight', 'Full fight']];
const EMPH = [['subtle', 'Subtle', 'Hit sounds sit under the gunfire.'], ['balanced', 'Balanced', 'Hit sounds sit level with the gunfire, which dips very slightly.'], ['strong', 'Strong', 'Gunfire dips clearly so the hit sound cuts through.']];
// id, real gun it is based on, game name, seconds between shots
const GUNS = [['carbine', 'M4A1', 'Lancer', 0.1], ['smg', 'MP5', 'Ratchet', 0.072], ['shotgun', 'Remington 870', 'Doorman', 0.86], ['longrifle', 'Remington 700', 'Longbow', 1.25], ['revolver', 'Colt Python', 'Magistrate', 0.46], ['pistol', 'SIG P228', 'Sidestep', 0.17], ['autopistol', 'Glock 18', 'Hornet', 0.058], ['ricochet', 'M79 launcher', 'Bank Shot', 0.55]];
const VERSIONS = [['tight', 'Tight', 'Close and dry, short punch'], ['arena', 'Arena', 'Same punch, concrete room behind it'], ['heavy', 'Heavy', 'Deepest thump, softest crack'], ['old', 'Current', 'What the game has now']];
const GMODES = [['one', 'One shot'], ['burst', 'Keep firing'], ['far', 'Rival firing']];
const nameOf = (list, id) => list.find((x) => x[0] === id)?.[1];

const KEY = 'hit-sound-picker';
let st = { ev: 'head', mode: 'alone', gun: 'carbine', gmode: 'one', version: null, heard: 'arena', emph: 'balanced', rising: false, picks: {} };
const has = (list, id) => list.some((x) => x[0] === id);
function restore(s) {
  if (!s || typeof s !== 'object') return;
  if (has(EVENTS, s.ev)) st.ev = s.ev; if (has(MODES, s.mode)) st.mode = s.mode; if (has(GUNS, s.gun)) st.gun = s.gun; if (has(GMODES, s.gmode)) st.gmode = s.gmode; if (has(VERSIONS, s.version)) st.version = s.version; if (has(VERSIONS, s.heard)) st.heard = s.heard; if ('heard' in s && has(EMPH, s.emph)) st.emph = s.emph; st.rising = !!s.rising;
  for (const [e] of EVENTS) if (has(SETS, s.picks?.[e])) st.picks[e] = s.picks[e];
}
try { restore(JSON.parse(localStorage.getItem(KEY))); } catch { /* private window */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private window */ } };

// Audio. The context is created on the first tap, because phones refuse sound before one.
let sound, rewards, guns, gturn = 0, timers = [], shapes = {}, turn = 0;
function audio() {
  if (sound) { void sound.ctx.resume(); return; }
  sound = new Sound(); sound.start(); const c = sound.ctx;
  // Same chain as the game, with a gain in front that rewards can pull down.
  const makeup = c.createGain(), duck = c.createGain(), comp = c.createDynamicsCompressor(), limit = c.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.12;
  limit.threshold.value = -3; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.08;
  sound.out.disconnect(); sound.out.connect(comp); makeup.gain.value = GAME_GAIN; comp.connect(makeup); makeup.connect(duck); duck.connect(limit); const master = c.createGain(); master.gain.value = 0.85; limit.connect(master); master.connect(c.destination); // headroom: the limiter can overshoot a little sound.wind.gain.value = 0;
  const wave = async (name) => { const r = await fetch(`sounds/${name}.wav`); if (!r.ok) throw new Error(`${name}: ${r.status}`); return c.decodeAudioData(await r.arrayBuffer()); };
  guns = new Guns(c, duck, (name) => wave(`gun-${name}`));
  rewards = new Rewards(c, duck.gain, limit, wave);
}
const FIGHT = ['head', 'hit', 'headkill', 'round', 'reload', 'place'];
const say = (t) => { $('now').textContent = t; };
const live = (set) => document.querySelectorAll('#pads .pad').forEach((p) => p.classList.toggle('live', p.dataset.set === set));

// The gun under the hit sounds is the version chosen, or else the one heard last.
const version = () => st.version ?? st.heard;
const loadGun = (v, id) => (v === 'old' ? Promise.resolve() : guns.load(`${v}-`, id));
const fire = (v, id, far = 0, pan = 0) => { if (v === 'old') sound.shot(id, far ? { x: 420, y: 0, z: -520 } : null); else guns.shot(`${v}-`, id, far, pan); };
const liveGun = (v) => document.querySelectorAll('#gpads .pad').forEach((p) => p.classList.toggle('live', p.dataset.v === v));
const gsay = (t) => { $('gnow').textContent = t; };
const hush = () => { turn++; gturn++; timers.forEach(clearTimeout); timers = []; rewards?.stop(); guns?.stop(); live(); liveGun(); };

async function playGun(v) {
  audio(); hush(); const my = gturn, [id, real, name, gap] = GUNS.find((g) => g[0] === st.gun), title = nameOf(VERSIONS, v); st.heard = v; save(); liveGun(v); gsay('Loading…');
  try { await loadGun(v, id); } catch { if (my === gturn) { liveGun(); gsay('That sound did not load. Check your connection and tap it again.'); } return; }
  if (my !== gturn) return;
  const n = st.gmode === 'one' ? 1 : gap < 0.15 ? 12 : gap < 0.6 ? 6 : 3, far = st.gmode === 'far' ? 0.7 : 0; gsay(`${title}: ${real} (${name})`);
  // Someone holding the trigger, or tapping: never perfectly even when tapping.
  for (let i = 0; i < (far ? Math.min(n, 7) : n); i++) timers.push(setTimeout(() => fire(v, id, far, -0.5), i * gap * 1000));
  timers.push(setTimeout(() => { liveGun(); }, n * gap * 1000 + 700));
}

async function play(set) {
  audio(); hush(); const my = turn, ver = version(); rewards.emphasis = st.emph; rewards.rising = st.rising;
  const { ev, mode } = st, need = mode === 'fight' ? FIGHT : mode === 'game' && (ev === 'round' || ev === 'match') ? [ev, 'headkill'] : [ev];
  live(set); say(`Loading ${nameOf(SETS, set)}…`);
  try { await Promise.all([rewards.load(`${set}-`, need), loadGun(ver, st.gun), mode === 'fight' && loadGun(ver, 'carbine')]); } catch { if (my === turn) { live(); say('That sound did not load. Check your connection and tap it again.'); } return; }
  if (my !== turn) return;
  const at = (t, f) => timers.push(setTimeout(f, t * 1000)), R = (e) => { rewards.play(`${set}-`, e, AFTER_SHOT); }, shot = (e) => { fire(ver, st.gun); if (e) R(e); };
  const gap = GUNS.find((g) => g[0] === st.gun)[3], label = nameOf(EVENTS, ev), title = nameOf(SETS, set); let end = 1;
  const inGame = (t) => {
    if (['head', 'hit', 'kill', 'headkill'].includes(ev)) at(t, () => shot(ev));
    else if (ev === 'round' || ev === 'match') { at(t, () => shot('headkill')); at(t + 0.75, () => R(ev)); }
    else if (ev === 'reload') { at(t, () => sound.play('out')); at(t + 0.45, () => sound.play('in')); at(t + 0.62, () => R(ev)); }
    else at(t, () => { sound.play(ev === 'place' ? 'place' : 'dash'); R(ev); });
  };
  say(`${title}: ${label.toLowerCase()}`);
  if (mode === 'alone') { rewards.play(`${set}-`, ev); end = ev === 'match' ? 3 : ev === 'round' ? 1.8 : 0.9; }
  else if (mode === 'game') { inGame(0); end = ev === 'match' ? 3.6 : ev === 'round' ? 2.4 : 1.4; }
  else if (mode === 'row') { const g = Math.max(gap, ev === 'hit' ? 0.1 : 0.34); for (let i = 0; i < 8; i++) inGame(i * g); end = 8 * g + 0.8; }
  else {
    const cue = (t, text, f) => at(t, () => { say(`${title}: ${text}`); f(); }); let t = 0;
    cue(t, 'piece placed', () => { sound.play('place'); R('place'); }); t += 0.8;
    for (let i = 0; i < 9; i++) at(t + 0.12 + i * 0.1, () => fire(ver, 'carbine', 0.7, 0.5));
    const n = gap > 0.4 ? 3 : 6; for (let i = 0; i < n; i++) { const hit = n === 3 ? i > 0 : i > 1 && i !== 4; cue(t + i * gap, hit ? 'body hit' : 'miss', () => shot(hit ? 'hit' : null)); } t += n * gap + 0.45;
    at(t, () => sound.play('out')); at(t + 0.5, () => sound.play('in')); cue(t + 0.68, 'reload done', () => R('reload')); t += 1.3;
    for (let i = 0; i < 5; i++) at(t - 0.15 + i * 0.1, () => fire(ver, 'carbine', 0.7, 0.5));
    cue(t, 'headshot', () => shot('head')); t += Math.max(0.6, gap);
    cue(t, 'miss', () => shot(null)); t += Math.max(0.3, gap);
    cue(t, 'headshot kill', () => shot('headkill')); t += 1;
    cue(t, 'round win', () => R('round')); end = t + 1.8;
  }
  at(end, () => { live(); say(idle()); });
}
const idle = () => st.mode === 'fight' ? 'A pad now plays its whole set through a short fight.' : 'Tap any pad.';

const pic = (s, longest) => { if (!s) return ''; const w = 300 / longest; return `<svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true"><path d="${s.map((v, i) => { const h = Math.max(1, v * 0.5), b = (w * 0.72).toFixed(2); return `M${(i * w).toFixed(1)} ${50 - h}h${b}v${2 * h}h-${b}z`; }).join('')}"/></svg>`; };
function drawPads() {
  const longest = Math.max(1, ...SETS.map(([k]) => shapes[`${k}-${st.ev}`]?.length ?? 0));
  $('pads').innerHTML = SETS.map(([id, name, text]) => {
    const on = st.picks[st.ev] === id;
    return `<div class="cell"><button class="pad" data-set="${id}"><b>${name}</b><span>${text}</span>${pic(shapes[`${id}-${st.ev}`], longest)}</button><button class="choose" data-pick="${id}" aria-pressed="${on}" aria-label="Choose ${name} for ${nameOf(EVENTS, st.ev).toLowerCase()}">${on ? 'Chosen' : 'Choose'}</button></div>`;
  }).join('');
}
function drawGuns() {
  const longest = Math.max(1, ...VERSIONS.map(([v]) => shapes[`${v}-${st.gun}`]?.length ?? 0));
  $('gpads').innerHTML = VERSIONS.map(([v, name, text]) => { const s = shapes[`${v}-${st.gun}`], on = st.version === v; return `<div class="cell"><button class="pad" data-v="${v}"><b>${name}</b><span>${text}</span>${pic(s, longest)}</button><button class="choose" data-gv="${v}" aria-pressed="${on}" aria-label="Choose ${name} gunshots">${on ? 'Chosen' : 'Choose'}</button></div>`; }).join('');
}
const buttons = (id, list, cur) => { $(id).innerHTML = list.map(([k, n]) => `<button data-k="${k}" aria-pressed="${k === cur}">${n}</button>`).join(''); };
const press = (id, cur) => { for (const b of $(id).children) b.setAttribute('aria-pressed', b.dataset.k === cur); };
const once = () => st.ev === 'round' || st.ev === 'match';
function sync() {
  if (st.mode === 'row' && once()) st.mode = 'game';
  press('guns', st.gun); press('gmodes', st.gmode); press('events', st.ev); press('modes', st.mode); press('emph', st.emph); $('modes').querySelector('[data-k=row]').disabled = once();
  $('emphText').textContent = EMPH.find((e) => e[0] === st.emph)[2]; $('rising').checked = st.rising;
  $('picks').innerHTML = `<dt>Gunshots</dt><dd>${nameOf(VERSIONS, st.version) ?? 'Not chosen'}</dd>` + EVENTS.map(([e, n]) => `<dt>${n}</dt><dd>${nameOf(SETS, st.picks[e]) ?? 'Not chosen'}</dd>`).join('');
  const h = st.picks.head; $('fill').hidden = !h || EVENTS.every(([e]) => st.picks[e]); if (h) $('fill').textContent = `Fill the rest with ${nameOf(SETS, h)}`; save();
}
const quiet = () => { hush(); say(idle()); };
$('guns').onclick = (e) => { const k = e.target.closest('button')?.dataset.k; if (!k) return; st.gun = k; hush(); sync(); drawGuns(); gsay('Tap a pad to fire it.'); e.target.scrollIntoView({ inline: 'center', block: 'nearest' }); };
$('gmodes').onclick = (e) => { const k = e.target.dataset.k; if (!k) return; st.gmode = k; hush(); sync(); };
$('gpads').onclick = (e) => { const pad = e.target.closest('.pad'), pick = e.target.closest('.choose'); if (pad) void playGun(pad.dataset.v); if (pick) { const v = pick.dataset.gv; st.version = st.version === v ? null : v; sync(); for (const b of document.querySelectorAll('#gpads .choose')) { const on = st.version === b.dataset.gv; b.setAttribute('aria-pressed', on); b.textContent = on ? 'Chosen' : 'Choose'; } } };
$('events').onclick = (e) => { const k = e.target.dataset.k; if (!k) return; st.ev = k; quiet(); sync(); drawPads(); say(idle()); e.target.scrollIntoView({ inline: 'center', block: 'nearest' }); };
$('modes').onclick = (e) => { const k = e.target.dataset.k; if (!k) return; st.mode = k; quiet(); sync(); };
$('emph').onclick = (e) => { const k = e.target.dataset.k; if (!k) return; st.emph = k; sync(); };
$('rising').onchange = (e) => { st.rising = e.target.checked; sync(); };
$('pads').onclick = (e) => {
  const pad = e.target.closest('.pad'), pick = e.target.closest('.choose');
  if (pad) void play(pad.dataset.set);
  if (pick) { const id = pick.dataset.pick; if (st.picks[st.ev] === id) delete st.picks[st.ev]; else st.picks[st.ev] = id; sync(); for (const b of document.querySelectorAll('#pads .choose')) { const on = st.picks[st.ev] === b.dataset.pick; b.setAttribute('aria-pressed', on); b.textContent = on ? 'Chosen' : 'Choose'; } }
};
$('fill').onclick = () => { for (const [e] of EVENTS) st.picks[e] ??= st.picks.head; sync(); drawPads(); $('copy').focus(); };
$('clear').onclick = () => { st.picks = {}; st.version = null; sync(); drawPads(); drawGuns(); $('copied').textContent = ''; };
$('copy').onclick = async () => {
  const chosen = EVENTS.filter(([e]) => st.picks[e]); if (!chosen.length && !st.version) { $('copied').textContent = 'Choose at least one sound first.'; return; }
  const text = `My sound picks: ${[...(st.version ? [`Gunshots = ${nameOf(VERSIONS, st.version)}`] : []), ...chosen.map(([e, n]) => `${n} = ${nameOf(SETS, st.picks[e])}`)].join(', ')}. Emphasis = ${nameOf(EMPH, st.emph)}. Climbing body hits = ${st.rising ? 'on' : 'off'}.`;
  try { await navigator.clipboard.writeText(text); $('copied').textContent = 'Copied. Paste it into the chat.'; } catch { $('copied').textContent = text; }
};

async function start(saved) {
  restore(saved); buttons('events', EVENTS, st.ev); buttons('modes', MODES, st.mode); buttons('emph', EMPH, st.emph); buttons('guns', GUNS, st.gun); buttons('gmodes', GMODES, st.gmode);
  sync(); drawPads(); drawGuns();
  try { shapes = await (await fetch('sounds/shapes.json')).json(); drawPads(); drawGuns(); } catch { /* the pads still play without their pictures */ }
  say(idle());
}
const hot = window.claude?.hot; hot?.snapshot?.(() => st);
if (hot?.ready) hot.ready(start); else start(hot?.data);
