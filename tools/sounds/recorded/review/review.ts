import { Sound } from '../../../../client/audio.ts';
import { AFTER_SHOT } from '../../../../client/reward-player.ts';
import { CRATE_SOUNDS } from '../../../../client/cratesounds.ts';
import { room } from '../room.ts';

const $ = (id: string) => document.getElementById(id)!;
type Row = [string, string, string?];
const GUNS: [string, string, string, string, number][] = [['carbine', 'M4A1', 'Lancer', 'an AR-15', 0.1], ['smg', 'MP5', 'Ratchet', 'a Carl Gustav M45, also 9 mm', 0.072], ['shotgun', 'Remington 870', 'Doorman', 'a Winchester Model 12 pump', 0.86], ['longrifle', 'Remington 700', 'Longbow', 'a Tikka T3 bolt action', 1.25], ['revolver', 'Colt Python', 'Magistrate', 'a S&W 642 revolver', 0.46], ['pistol', 'SIG P228', 'Sidestep', 'a Walther PPQ, also 9 mm', 0.17], ['autopistol', 'Glock 18', 'Hornet', 'a Bersa .380', 0.058], ['ricochet', 'M79 launcher', 'Bank Shot', 'a fireworks mortar', 0.55]];
const GV: Row[] = [['now', 'Current', 'What the game has now'], ['raw', 'Real, sharp', 'The crack of the shot leads'], ['heavy', 'Real, heavy', 'More push from below, softer crack']];
const HV: Row[] = [['now', 'Current', 'What the game has now'], ['steel', 'Real steel', 'A struck metal bar and a punch'], ['crack', 'Real crack', 'Breaking wood and stone, and a punch']];
const ONE: Record<string, string> = { hit: 'Punches on a heavy bag, wet slap on top', round: 'A heavy metal door slams', match: 'Two door slams and a gong' };
const EVENTS: Row[] = [['head', 'Headshot'], ['hit', 'Body hit'], ['headkill', 'Headshot kill'], ['kill', 'Kill'], ['round', 'Round win'], ['match', 'Match win']];
const FIGHT: Row[] = [['now', 'Current', 'The game as it is'], ['steel', 'Real, steel hits', 'Recordings, plus the room echo'], ['crack', 'Real, crack hits', 'Recordings, plus the room echo']];
const GMODES: Row[] = [['one', 'One shot'], ['burst', 'Keep firing']], HMODES: Row[] = [['alone', 'Alone'], ['gun', 'With the gun'], ['row', '6 in a row']];
const ECHO: Row[] = [['0', 'None'], ['0.5', 'Light'], ['1', 'Cell block']];
// recorded name, label, what was recorded, how the game makes it today
type Now = (s: any) => void; const p = (n: string): Now => (s) => s.play(n), cue = (f: any): Now => (s) => s.cue(f);
const WORLD: [string, string, string, Now][] = [
  ['step', 'Footstep', 'Shoes on stone', (s) => s.step(null, 1)], ['grate', 'Step on metal', 'Shoes, metal plate', (s) => s.step(null, 1, true)], ['land', 'Landing', 'Shoes, a dull slam', p('land')], ['slide', 'Slide', 'Shoes scuffing sand', p('slide')],
  ['hurt', 'You are hit', 'Punch, wet cloth', p('hurt')], ['chip', 'Bullet hits a wall', 'Stones knocked together', p('impact')], ['casing', 'Casings', 'Small metal parts dropped', p('casings')], ['dry', 'Empty gun', 'Metal button', p('dry')],
  ['magout', 'Magazine out', 'Airsoft rifle', p('out')], ['magin', 'Magazine in', 'Ammo clip', p('in')], ['rack', 'Rack the bolt', 'Airsoft rifle', p('rack')], ['shell', 'Load a shell', 'Single round loaded', p('shell')],
  ['place', 'Piece placed', 'Slam, falling grit', p('place')], ['breakwood', 'Wood breaks', 'Boards snapping', p('break')], ['breakmetal', 'Metal breaks', 'Sheet metal, scrap falling', p('break')], ['breakstone', 'Concrete breaks', 'Rocks breaking', p('break')],
  ['glass', 'Glass breaks', 'Real panes', p('glass')], ['boom', 'Explosion', 'Fireworks mortar, slowed shotgun', p('boom')], ['bounce', 'Grenade bounce', 'Metal clink', p('bounce')], ['crate', 'Crate lands', 'Heavy wood hits', cue(CRATE_SOUNDS.land)], ['crack', 'Crate cracks', 'Wood splitting', cue(CRATE_SOUNDS.crack)],
];
const nameOf = (l: Row[], id?: string) => l.find((x) => x[0] === id)?.[1];
const KEY = 'real-sound-picker';
const st = { gun: 'carbine', gmode: 'one', ev: 'head', hmode: 'gun', echo: '0.5', heard: 'raw', picks: {} as Record<string, string>, world: {} as Record<string, string> };
const restore = (s: any) => {
  if (!s || typeof s !== 'object') return; const has = (l: any[], id: unknown) => l.some((x) => x[0] === id);
  if (has(GUNS, s.gun)) st.gun = s.gun; if (has(GMODES, s.gmode)) st.gmode = s.gmode; if (has(EVENTS, s.ev)) st.ev = s.ev; if (has(HMODES, s.hmode)) st.hmode = s.hmode; if (has(ECHO, s.echo)) st.echo = s.echo; if (has(GV, s.heard) && s.heard !== 'now') st.heard = s.heard;
  if (has(GV, s.picks?.guns)) st.picks.guns = s.picks.guns; for (const [e] of EVENTS) if (has(HV, s.picks?.[e])) st.picks[e] = s.picks[e]; for (const [w] of WORLD) if (s.world?.[w] === 'now' || s.world?.[w] === 'real') st.world[w] = s.world[w];
};
try { restore(JSON.parse(localStorage.getItem(KEY)!)); } catch { /* private window */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private window */ } };

let s: any, c: AudioContext, wet: GainNode, gunOut: GainNode, worldOut: GainNode, hitSend: GainNode, index: any = null, turn = 0, timers: number[] = [];
const strips = new Map<string, Promise<void>>(), bufs = new Map<string, AudioBuffer[]>(), live = new Set<AudioBufferSourceNode>();
const json = fetch('real/index.json').then((r) => r.json()).then((j) => { index = j; });
/** The context is created on the first tap, because phones refuse sound before one. */
function audio() {
  if (s) { void s.ctx.resume(); return; }
  s = new Sound(); s.volume = 0.9; s.start(); c = s.ctx; const echo = c.createConvolver(); echo.buffer = room(c); wet = c.createGain(); wet.gain.value = 1; echo.connect(wet); wet.connect(s.shots);
  const send = (gain: number) => { const g = c.createGain(); g.gain.value = gain; g.connect(echo); return g; };
  gunOut = c.createGain(); gunOut.connect(s.shots); gunOut.connect(send(0.6)); worldOut = c.createGain(); worldOut.connect(s.shots); worldOut.connect(send(0.45)); hitSend = send(0); s.rewards.bus.connect(hitSend); setEcho();
}
const setEcho = () => { if (s) wet.gain.value = +st.echo; };
function strip(name: string) {
  let q = strips.get(name); if (q) return q;
  q = (async () => {
    const r = await fetch(`real/${name}.mp3`); if (!r.ok) throw new Error(`${name}: ${r.status}`); await json; const all = await c.decodeAudioData(await r.arrayBuffer()), sr = all.sampleRate, d = all.getChannelData(0);
    // The click at 0.05 s shows how much silence this browser's MP3 decoder put in front.
    const zero = d.findIndex((v) => Math.abs(v) > 0.4) / sr - 0.05;
    for (const [key, takes] of Object.entries<[number, number][]>(index[name])) bufs.set(`${name}/${key}`, takes.map(([at, len], i) => {
      const from = Math.max(0, Math.round((zero + at) * sr)), b = c.createBuffer(all.numberOfChannels, Math.ceil(len * sr), sr); for (let ch = 0; ch < all.numberOfChannels; ch++) b.copyToChannel(all.getChannelData(ch).subarray(from, from + b.length), ch);
      if (name === 'guns-raw' || name === 'guns-heavy') s.guns.ready.set(`${name.slice(5)}-${key}${i + 1}`, b); return b;
    }));
    if (name === 'hits') for (const v of ['steel', 'crack']) { for (const e of ['head', 'hit']) for (let i = 0; i < 3; i++) s.rewards.ready.set(`${v}-${e}${i + 1}`, bufs.get(e === 'hit' ? 'hits/hit' : `hits/${v}-head`)![i]); for (const e of ['kill', 'headkill']) s.rewards.ready.set(`${v}-${e}`, bufs.get(`hits/${v}-${e}`)![0]); for (const e of ['round', 'match']) s.rewards.ready.set(`${v}-${e}`, bufs.get(`hits/${e}`)![0]); }
  })(); strips.set(name, q); q.catch(() => strips.delete(name)); return q;
}
const last: Record<string, number> = {};
function world(name: string, gain = 1) {
  const takes = bufs.get(`world/${name}`); if (!takes) return; let i = Math.floor(Math.random() * takes.length); if (takes.length > 1 && i === last[name]) i = (i + 1) % takes.length; last[name] = i;
  const n = c.createBufferSource(), g = c.createGain(); n.buffer = takes[i]; n.playbackRate.value = 0.97 + Math.random() * 0.06; g.gain.value = gain; n.connect(g); g.connect(worldOut); n.start(); live.add(n); n.onended = () => { live.delete(n); g.disconnect(); };
}
const thing = (v: string, name: string, gain = 1) => { if (v === 'now') WORLD.find((w) => w[0] === name)![3](s); else world(name, gain); };
const fire = (v: string, id: string) => { s.shotAt = c.currentTime; if (v === 'now') s.shot(id, null); else s.guns.shot(`${v}-`, id, 0, 0, gunOut); };
const reward = (v: string, e: string, wait = 0) => { hitSend.gain.value = v === 'now' ? 0 : 0.3; s.rewards.play(v === 'now' ? '' : `${v}-`, e, wait); };
const say = (id: string, t: string) => { $(id).textContent = t; };
const lit = (el?: Element) => { document.querySelectorAll('.live').forEach((x) => x.classList.remove('live')); el?.classList.add('live'); };
const hush = () => { turn++; timers.forEach(clearTimeout); timers = []; lit(); if (s) { s.rewards.stop(); s.guns.stop(); live.forEach((n) => n.stop()); } };
async function run(el: Element, status: string, need: string[], what: () => number, text: string) {
  audio(); hush(); const my = turn; lit(el); say(status, 'Loading…');
  try { await Promise.all([...need.map(strip), s.guns.load('', st.gun), s.guns.load('', 'carbine'), s.rewards.load('', EVENTS.map((e) => e[0]))]); } catch { if (my === turn) { lit(); say(status, 'That sound did not load. Check your connection and tap it again.'); } return; }
  if (my !== turn) return; say(status, text); at(what(), () => lit());
}
const at = (t: number, f: () => void) => { timers.push(window.setTimeout(f, t * 1000)); };
const gunStrip = (v: string) => (v === 'now' ? [] : [`guns-${v}`]);
const gunFor = (v: string) => (v === 'now' ? 'now' : st.picks.guns && st.picks.guns !== 'now' ? st.picks.guns : st.heard);

function playGun(el: Element, v: string) {
  const [id, real, name, from, gap] = GUNS.find((g) => g[0] === st.gun)!, n = st.gmode === 'one' ? 1 : gap < 0.15 ? 12 : gap < 0.6 ? 6 : 3; if (v !== 'now') { st.heard = v; save(); }
  void run(el, 'gsay', gunStrip(v), () => { for (let i = 0; i < n; i++) at(i * gap, () => fire(v, id)); return n * gap + 0.7; }, v === 'now' ? `Current ${name} (${real}), computer-made` : `${name} (${real}), recorded from ${from}`);
}
function playHit(el: Element, v: string) {
  const e = st.ev, big = e === 'round' || e === 'match', g = gunFor(v), gap = Math.max(GUNS.find((x) => x[0] === st.gun)![4], e === 'hit' ? 0.11 : 0.4), n = st.hmode === 'row' && !big ? 6 : 1;
  void run(el, 'hsay', v === 'now' ? [] : ['hits', ...gunStrip(g)], () => {
    if (st.hmode === 'alone') { reward(v, e); return big ? 2.4 : 0.9; }
    if (big) { fire(g, st.gun); reward(v, 'headkill', AFTER_SHOT); at(0.75, () => reward(v, e)); return 3.2; }
    for (let i = 0; i < n; i++) at(i * gap, () => { fire(g, st.gun); reward(v, e, AFTER_SHOT); }); return n * gap + 0.9;
  }, `${nameOf(HV, v)}: ${nameOf(EVENTS, e)!.toLowerCase()}`);
}
function playFight(el: Element, v: string) {
  const g = gunFor(v), W = (t: number, n: string, k = 1) => at(t, () => thing(v, n, k)), S = (t: number, e?: string) => at(t, () => { fire(g, 'carbine'); if (e) reward(v, e, AFTER_SHOT); });
  void run(el, 'fsay', v === 'now' ? [] : ['world', 'hits', ...gunStrip(g)], () => {
    let t = 0; for (let i = 0; i < 6; i++) W(t + i * 0.3, 'step'); t = 1.8; W(t, 'land'); W(t + 0.35, 'place'); t = 2.7;
    ['', '', 'hit', 'hit', '', 'hit', 'hit'].forEach((e, i) => { S(t + i * 0.1, e || undefined); if (!e) W(t + i * 0.1 + 0.03, 'chip', 0.6); }); W(t + 0.9, 'casing'); W(t + 1.05, 'hurt'); W(t + 1.3, 'slide'); W(t + 2, 'magout'); W(t + 2.6, 'magin'); W(t + 3, 'rack'); t = 6.3;
    S(t, 'head'); S(t + 0.1); W(t + 0.13, 'chip', 0.6); W(t + 0.5, 'breakwood'); W(t + 1.2, 'glass'); t = 8.2; S(t); W(t + 0.03, 'chip', 0.6); S(t + 0.1, 'hit'); S(t + 0.2, 'headkill'); at(t + 0.95, () => reward(v, 'round')); return t + 2.8;
  }, `${nameOf(FIGHT, v)}: walk, build, shoot, reload, headshot, break cover, win`);
}

const pic = (k: string) => { const d = index?.shape?.[k]; return d ? `<svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true"><path d="${d.map((v: number, i: number) => { const w = 300 / Math.max(60, d.length), h = Math.max(1, v * 0.5); return `M${(i * w).toFixed(1)} ${(50 - h).toFixed(1)}h${(w * 0.72).toFixed(2)}v${(2 * h).toFixed(1)}h-${(w * 0.72).toFixed(2)}z`; }).join('')}"/></svg>` : ''; };
const pads = (list: Row[], group: string, pickable: boolean, cur?: string, img?: (v: string) => string) => list.map(([v, n, t]) => `<div class="cell"><button class="pad${v === 'now' ? ' was' : ''}" data-play="${group}" data-v="${v}"><b>${n}</b><span>${t}</span>${img && v !== 'now' ? img(v) : ''}</button>${pickable ? `<button class="choose" data-pick="${group}" data-v="${v}" aria-pressed="${cur === v}" aria-label="Choose ${n}">${cur === v ? 'Chosen' : 'Choose'}</button>` : ''}</div>`).join('');
const seg = (id: string, l: any[], cur: string) => { $(id).innerHTML = l.map(([k, n]) => `<button data-seg="${id}" data-k="${k}" aria-pressed="${k === cur}">${n}</button>`).join(''); };
const hitPads = () => (ONE[st.ev] ? [HV[0], ['steel', 'Real', ONE[st.ev]] as Row] : HV);
const hitImg = (v: string) => pic(`hits/${ONE[st.ev] ? st.ev : `${v}-${st.ev}`}`);
const pickName = (k: string) => { const v = st.picks[k]; return !v ? 'Not chosen' : k !== 'guns' && ONE[k] ? (v === 'now' ? 'Current' : 'Real') : nameOf(k === 'guns' ? GV : HV, v)!; };
const ALL: Row[] = [['guns', 'Gunshots'], ...EVENTS];
function sync() {
  for (const [id, cur] of Object.entries<string>({ guns: st.gun, gmodes: st.gmode, events: st.ev, hmodes: st.hmode, echo: st.echo })) for (const b of $(id).children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.k === cur));
  ($('hmodes').querySelector('[data-k=row]') as HTMLButtonElement).disabled = st.ev === 'round' || st.ev === 'match';
  for (const b of document.querySelectorAll<HTMLElement>('[data-w]')) b.setAttribute('aria-pressed', String((st.world[b.dataset.w!] ?? 'real') === 'now'));
  $('picks').innerHTML = ALL.map(([k, n]) => `<dt>${n}</dt><dd>${pickName(k)}</dd>`).join(''); save();
}
const drawGuns = () => { $('gpads').innerHTML = pads(GV, 'guns', true, st.picks.guns, (v) => pic(`guns-${v}/${st.gun}`)); }, drawHits = () => { $('hpads').innerHTML = pads(hitPads(), 'hits', true, st.picks[st.ev], hitImg); };
function draw() {
  seg('guns', GUNS.map((g) => [g[0], g[2]]), st.gun); seg('gmodes', GMODES, st.gmode); seg('events', EVENTS, st.ev); seg('hmodes', HMODES, st.hmode); seg('echo', ECHO, st.echo);
  $('fpads').innerHTML = pads(FIGHT, 'fight', false);
  $('world').innerHTML = WORLD.map(([k, n, t]) => `<li><div><b>${n}</b><span>${t}</span></div><button class="mini was" data-play="world" data-v="now" data-n="${k}" aria-label="${n}, current">Current</button><button class="mini" data-play="world" data-v="real" data-n="${k}" aria-label="${n}, real">Real</button><button class="keep" data-w="${k}" aria-label="Keep the current ${n.toLowerCase()} sound">Keep current</button></li>`).join('');
  drawGuns(); drawHits(); sync();
}
document.addEventListener('click', (ev) => {
  const b = (ev.target as Element).closest('button') as HTMLElement | null; if (!b) return; const d = b.dataset, v = d.v!;
  if (d.play === 'guns') playGun(b, v); else if (d.play === 'hits') playHit(b, v); else if (d.play === 'fight') playFight(b, v);
  else if (d.play === 'world') void run(b, 'wsay', v === 'now' ? [] : ['world'], () => { thing(v, d.n!); if (d.n === 'step' || d.n === 'grate') for (let i = 1; i < 4; i++) at(i * 0.32, () => thing(v, d.n!)); return 1; }, `${WORLD.find((w) => w[0] === d.n)![1]}: ${v === 'now' ? 'current' : 'real'}`);
  else if (d.pick) { const k = d.pick === 'guns' ? 'guns' : st.ev; if (st.picks[k] === v) delete st.picks[k]; else st.picks[k] = v; if (k === 'guns') drawGuns(); else drawHits(); sync(); document.querySelector<HTMLElement>(`[data-pick="${d.pick}"][data-v="${v}"]`)?.focus(); }
  else if (d.w) { if (st.world[d.w] === 'now') delete st.world[d.w]; else st.world[d.w] = 'now'; sync(); }
  else if (d.seg) { const k = d.k!; if (d.seg === 'echo') { st.echo = k; setEcho(); } else { hush(); if (d.seg === 'guns') { st.gun = k; drawGuns(); say('gsay', 'Tap a pad to fire it.'); } if (d.seg === 'events') { st.ev = k; drawHits(); say('hsay', 'Tap any pad.'); } if (d.seg === 'gmodes') st.gmode = k; if (d.seg === 'hmodes') st.hmode = k; } sync(); if (d.seg === 'guns' || d.seg === 'events') b.scrollIntoView({ inline: 'center', block: 'nearest' }); }
});
$('copy').onclick = async () => {
  const done = ALL.filter(([k]) => st.picks[k]), keep = WORLD.filter(([k]) => st.world[k] === 'now').map((w) => w[1]);
  const text = `My real sound picks: ${done.length ? done.map(([k, n]) => `${n} = ${pickName(k)}`).join(', ') : 'no gun or hit chosen'}. Echo = ${nameOf(ECHO, st.echo)}. Arena sounds = Real${keep.length ? `, but keep current: ${keep.join(', ')}` : ''}.`;
  try { await navigator.clipboard.writeText(text); say('copied', 'Copied. Paste it into the chat.'); } catch { say('copied', text); }
};
const start = (saved?: unknown) => { restore(saved); draw(); json.then(() => { drawGuns(); drawHits(); }).catch(() => { /* the pads still play without their pictures */ }); };
const hot = (window as any).claude?.hot; hot?.snapshot?.(() => st); if (hot?.ready) hot.ready(start); else start(hot?.data);
