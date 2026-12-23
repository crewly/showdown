import { Sound } from './audio.js';
import { Rewards, AFTER_SHOT, GAME_GAIN } from './rewards.js';

const $ = (id) => document.getElementById(id);
const SETS = [
  ['helmet', 'Helmet', 'Steel ring, hard contact'],
  ['crunch', 'Crunch', 'Dry double crack, no note'],
  ['crystal', 'Crystal', 'Glass chime, in tune'],
  ['rimshot', 'Rimshot', 'Snare rim and drums'],
  ['pulse', 'Pulse', 'Fat synth pop, jumps up'],
  ['bolt', 'Bolt', 'Machined click-clack'],
];
const EVENTS = [['head', 'Headshot'], ['hit', 'Body hit'], ['headkill', 'Headshot kill'], ['kill', 'Kill'], ['round', 'Round win'], ['match', 'Match win'], ['reload', 'Reload done'], ['place', 'Piece placed'], ['ability', 'Ability lands']];
const MODES = [['alone', 'Alone'], ['game', 'In game'], ['row', '8 in a row'], ['fight', 'Full fight']];
const EMPH = [['balanced', 'Balanced', 'Rewards sit level with the action.'], ['strong', 'Strong', 'Gunfire dips for a moment so the reward cuts through.'], ['huge', 'Huge', 'Louder rewards and a deep dip in everything else.']];
const GUNS = [['carbine', 'Lancer, assault carbine', 0.1], ['revolver', 'Magistrate, revolver', 0.46], ['pistol', 'Sidestep, pistol', 0.16], ['smg', 'Ratchet, SMG', 0.072], ['shotgun', 'Doorman, shotgun', 0.86], ['longrifle', 'Longbow, precision rifle', 1.25]];
const nameOf = (list, id) => list.find((x) => x[0] === id)?.[1];

const KEY = 'hit-sound-picker';
let st = { ev: 'head', mode: 'alone', gun: 'carbine', emph: 'strong', rising: false, picks: {} };
const has = (list, id) => list.some((x) => x[0] === id);
function restore(s) {
  if (!s || typeof s !== 'object') return;
  if (has(EVENTS, s.ev)) st.ev = s.ev; if (has(MODES, s.mode)) st.mode = s.mode; if (has(GUNS, s.gun)) st.gun = s.gun; if (has(EMPH, s.emph)) st.emph = s.emph; st.rising = !!s.rising;
  for (const [e] of EVENTS) if (has(SETS, s.picks?.[e])) st.picks[e] = s.picks[e];
}
try { restore(JSON.parse(localStorage.getItem(KEY))); } catch { /* private window */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private window */ } };

// Audio. The context is created on the first tap, because phones refuse sound before one.
let sound, rewards, timers = [], shapes = {}, turn = 0;
function audio() {
  if (sound) { void sound.ctx.resume(); return; }
  sound = new Sound(); sound.start(); const c = sound.ctx;
  // Same chain as the game, with a gain in front that rewards can pull down.
  const makeup = c.createGain(), duck = c.createGain(), comp = c.createDynamicsCompressor(), limit = c.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.12;
  limit.threshold.value = -3; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.08;
  sound.out.disconnect(); sound.out.connect(comp); makeup.gain.value = GAME_GAIN; comp.connect(makeup); makeup.connect(duck); duck.connect(limit); limit.connect(c.destination); sound.wind.gain.value = 0;
  rewards = new Rewards(c, duck.gain, limit, (set, name) => `sounds/${set}-${name}.wav`);
}
const FIGHT = ['head', 'hit', 'headkill', 'round', 'reload', 'place'];
const say = (t) => { $('now').textContent = t; };
const live = (set) => document.querySelectorAll('.pad').forEach((p) => p.classList.toggle('live', p.dataset.set === set));

async function play(set) {
  const my = ++turn; timers.forEach(clearTimeout); timers = []; audio(); rewards.stop(); rewards.emphasis = st.emph; rewards.rising = st.rising;
  const { ev, mode } = st, need = mode === 'fight' ? FIGHT : mode === 'game' && (ev === 'round' || ev === 'match') ? [ev, 'headkill'] : [ev];
  live(set); say(`Loading ${nameOf(SETS, set)}…`);
  try { await rewards.load(set, need); } catch { if (my === turn) { live(); say('That sound did not load. Check your connection and tap it again.'); } return; }
  if (my !== turn) return;
  const at = (t, f) => timers.push(setTimeout(f, t * 1000)), R = (e) => { rewards.play(set, e, AFTER_SHOT); }, shot = (e) => { sound.shot(st.gun, null); if (e) R(e); };
  const gap = GUNS.find((g) => g[0] === st.gun)[2], label = nameOf(EVENTS, ev), title = nameOf(SETS, set); let end = 1;
  const inGame = (t) => {
    if (['head', 'hit', 'kill', 'headkill'].includes(ev)) at(t, () => shot(ev));
    else if (ev === 'round' || ev === 'match') { at(t, () => shot('headkill')); at(t + 0.75, () => R(ev)); }
    else if (ev === 'reload') { at(t, () => sound.play('out')); at(t + 0.45, () => sound.play('in')); at(t + 0.62, () => R(ev)); }
    else at(t, () => { sound.play(ev === 'place' ? 'place' : 'dash'); R(ev); });
  };
  say(`${title}: ${label.toLowerCase()}`);
  if (mode === 'alone') { rewards.play(set, ev); end = ev === 'match' ? 3 : ev === 'round' ? 1.8 : 0.9; }
  else if (mode === 'game') { inGame(0); end = ev === 'match' ? 3.6 : ev === 'round' ? 2.4 : 1.4; }
  else if (mode === 'row') { const g = Math.max(gap, ev === 'hit' ? 0.1 : 0.34); for (let i = 0; i < 8; i++) inGame(i * g); end = 8 * g + 0.8; }
  else {
    const cue = (t, text, f) => at(t, () => { say(`${title}: ${text}`); f(); }), far = { x: 420, y: 0, z: -520 }; let t = 0;
    cue(t, 'piece placed', () => { sound.play('place'); R('place'); }); t += 0.8;
    for (let i = 0; i < 9; i++) at(t + 0.12 + i * 0.1, () => sound.shot('carbine', far));
    const n = gap > 0.4 ? 3 : 6; for (let i = 0; i < n; i++) { const hit = n === 3 ? i > 0 : i > 1 && i !== 4; cue(t + i * gap, hit ? 'body hit' : 'miss', () => shot(hit ? 'hit' : null)); } t += n * gap + 0.45;
    at(t, () => sound.play('out')); at(t + 0.5, () => sound.play('in')); cue(t + 0.68, 'reload done', () => R('reload')); t += 1.3;
    for (let i = 0; i < 5; i++) at(t - 0.15 + i * 0.1, () => sound.shot('carbine', far));
    cue(t, 'headshot', () => shot('head')); t += Math.max(0.6, gap);
    cue(t, 'miss', () => shot(null)); t += Math.max(0.3, gap);
    cue(t, 'headshot kill', () => shot('headkill')); t += 1;
    cue(t, 'round win', () => R('round')); end = t + 1.8;
  }
  at(end, () => { live(); say(idle()); });
}
const idle = () => st.mode === 'fight' ? 'A pad now plays its whole set through a short fight.' : 'Tap any pad.';

function drawPads() {
  $('pads').innerHTML = SETS.map(([id, name, text]) => {
    const s = shapes[`${id}-${st.ev}`] ?? [], longest = Math.max(1, ...SETS.map(([k]) => shapes[`${k}-${st.ev}`]?.length ?? 0)), w = 300 / longest;
    const bars = s.map((v, i) => { const h = Math.max(1, v * 0.5); return `M${(i * w).toFixed(1)} ${50 - h}h${(w * 0.72).toFixed(2)}v${2 * h}h-${(w * 0.72).toFixed(2)}z`; }).join('');
    const on = st.picks[st.ev] === id;
    return `<div class="cell"><button class="pad" data-set="${id}"><b>${name}</b><span>${text}</span><svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true"><path d="${bars}"/></svg></button><button class="choose" data-pick="${id}" aria-pressed="${on}" aria-label="Choose ${name} for ${nameOf(EVENTS, st.ev).toLowerCase()}">${on ? 'Chosen' : 'Choose'}</button></div>`;
  }).join('');
}
const buttons = (id, list, cur) => { $(id).innerHTML = list.map(([k, n]) => `<button data-k="${k}" aria-pressed="${k === cur}">${n}</button>`).join(''); };
const press = (id, cur) => { for (const b of $(id).children) b.setAttribute('aria-pressed', b.dataset.k === cur); };
const once = () => st.ev === 'round' || st.ev === 'match';
function sync() {
  if (st.mode === 'row' && once()) st.mode = 'game';
  press('events', st.ev); press('modes', st.mode); press('emph', st.emph); $('modes').querySelector('[data-k=row]').disabled = once();
  $('emphText').textContent = EMPH.find((e) => e[0] === st.emph)[2]; $('gun').value = st.gun; $('rising').checked = st.rising;
  $('picks').innerHTML = EVENTS.map(([e, n]) => `<dt>${n}</dt><dd>${nameOf(SETS, st.picks[e]) ?? 'Not chosen'}</dd>`).join('');
  const h = st.picks.head; $('fill').hidden = !h || EVENTS.every(([e]) => st.picks[e]); if (h) $('fill').textContent = `Fill the rest with ${nameOf(SETS, h)}`; save();
}
const quiet = () => { turn++; timers.forEach(clearTimeout); timers = []; rewards?.stop(); live(); say(idle()); };
$('events').onclick = (e) => { const k = e.target.dataset.k; if (!k) return; st.ev = k; quiet(); sync(); drawPads(); say(idle()); e.target.scrollIntoView({ inline: 'center', block: 'nearest' }); };
$('modes').onclick = (e) => { const k = e.target.dataset.k; if (!k) return; st.mode = k; quiet(); sync(); };
$('emph').onclick = (e) => { const k = e.target.dataset.k; if (!k) return; st.emph = k; sync(); };
$('gun').onchange = (e) => { st.gun = e.target.value; sync(); };
$('rising').onchange = (e) => { st.rising = e.target.checked; sync(); };
$('pads').onclick = (e) => {
  const pad = e.target.closest('.pad'), pick = e.target.closest('.choose');
  if (pad) void play(pad.dataset.set);
  if (pick) { const id = pick.dataset.pick; if (st.picks[st.ev] === id) delete st.picks[st.ev]; else st.picks[st.ev] = id; sync(); for (const b of document.querySelectorAll('.choose')) { const on = st.picks[st.ev] === b.dataset.pick; b.setAttribute('aria-pressed', on); b.textContent = on ? 'Chosen' : 'Choose'; } }
};
$('fill').onclick = () => { for (const [e] of EVENTS) st.picks[e] ??= st.picks.head; sync(); drawPads(); $('copy').focus(); };
$('clear').onclick = () => { st.picks = {}; sync(); drawPads(); $('copied').textContent = ''; };
$('copy').onclick = async () => {
  const chosen = EVENTS.filter(([e]) => st.picks[e]); if (!chosen.length) { $('copied').textContent = 'Choose at least one sound first.'; return; }
  const text = `My sound picks: ${chosen.map(([e, n]) => `${n} = ${nameOf(SETS, st.picks[e])}`).join(', ')}. Emphasis = ${nameOf(EMPH, st.emph)}. Climbing body hits = ${st.rising ? 'on' : 'off'}.`;
  try { await navigator.clipboard.writeText(text); $('copied').textContent = 'Copied. Paste it into the chat.'; } catch { $('copied').textContent = text; }
};

async function start(saved) {
  restore(saved); buttons('events', EVENTS, st.ev); buttons('modes', MODES, st.mode); buttons('emph', EMPH, st.emph); $('gun').innerHTML = GUNS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
  sync(); drawPads();
  try { shapes = await (await fetch('sounds/shapes.json')).json(); drawPads(); } catch { /* the pads still play without their pictures */ }
  say(idle());
}
const hot = window.claude?.hot; hot?.snapshot?.(() => st);
if (hot?.ready) hot.ready(start); else start(hot?.data);
