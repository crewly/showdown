// The collection screen, crate opening and the crate meter on the result screen.
import { CRATE, crates, RARITIES, RARITY, SKIN_IDS, SKINS, type Collection, type Reward, type SkinId } from '../shared/skins.ts';
import { PRIMARIES, SIDEARMS, WEAPONS, type WeaponId } from '../shared/weapons.ts';
import type { Sound } from './audio.ts';
import { Showcase } from './crate.ts';
import { CRATE_SOUNDS } from './cratesounds.ts';
import { h } from './hud.ts';
import type { Inventory } from './inventory.ts';
import { gunPicture } from './pictures.ts';

const css = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const GUNS: WeaponId[] = [...PRIMARIES, ...SIDEARMS, 'blade'];
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export interface LockerDeps { ui: HTMLElement; inv: Inventory; snd: Sound; shooter: WeaponId; onChange: (c: Collection) => void; onClose: () => void; /** Hands over what the back button does while this screen is open. */ onBack: (f: () => void) => void }

/** Opens the full-screen collection. openNow: go straight to opening a crate. */
export async function openLocker(d: LockerDeps, openNow = false) {
  const { inv, snd } = d; let c = await inv.load(), weapon: WeaponId = GUNS.find((w) => c.worn[w]) ?? d.shooter, skin: SkinId | null = c.worn[weapon] ?? null, busy = false;
  const root = h('div', 'lk', '', d.ui), canvas = h('canvas', 'lk-stage', '', root) as HTMLCanvasElement; let show: Showcase;
  try { show = new Showcase(canvas, snd, d.shooter); } catch { root.remove(); d.onClose(); return; }
  (window as any).__lk = { show, get c() { return c; } };
  const tag = h('div', 'lk-tag', '', root), hint = h('div', 'lk-hint hide', '', root), skip = h('button', 'lk-skip hide', 'Skip', root), exit = h('button', 'go alt lk-exit hide', 'Main menu', root), panel = h('div', 'lk-panel', '', root), live = h('div', 'lk-live', '', root); live.setAttribute('aria-live', 'polite');
  const pics = new Map<string, HTMLImageElement>(); let pump = 0;
  const share = () => { show.panel = busy ? 0 : panel.offsetWidth / root.clientWidth; };
  const changed = (n: Collection) => { c = n; d.onChange(c); };

  // Pictures are drawn one per frame, nearest first, so the list never blocks
  const need: [HTMLImageElement, WeaponId, SkinId | null][] = [];
  const work = () => { pump = 0; if (busy || !root.isConnected) return; const top = panel.getBoundingClientRect(); need.sort((a, b) => Math.abs(a[0].getBoundingClientRect().top - top.top) - Math.abs(b[0].getBoundingClientRect().top - top.top)); const n = need.shift(); if (!n) return; n[0].src = gunPicture(n[1], undefined, n[2], 320, 150); if (need.length) pump = window.setTimeout(work, 16); };
  const picture = (w: WeaponId, s: SkinId | null) => { const k = `${w}|${s}`; let i = pics.get(k); if (!i) { i = document.createElement('img'); i.alt = ''; pics.set(k, i); need.push([i, w, s]); } return i; };

  const look = (w: WeaponId, s: SkinId | null) => { weapon = w; skin = s; show.show(w, s); drawTag(); mark(); if (s && s in c.owned && !c.seen.includes(s)) void inv.seen([s]).then((n) => { changed(n); drawPanel(); }); };
  const wear = async () => { snd.cue(CRATE_SOUNDS.equip); changed(await inv.wear(weapon, skin)); drawTag(); drawPanel(); };
  function drawTag(fresh?: { refund: number; crate: boolean }) {
    tag.replaceChildren(); const def = skin ? SKINS[skin] : null, w = WEAPONS[weapon], has = !def || def.id in c.owned, on = (c.worn[weapon] ?? null) === skin;
    if (def) { const r = h('span', 'lk-rar', RARITY[def.rarity].name, tag); r.style.setProperty('--r', css(RARITY[def.rarity].color)); } h('h2', '', def ? def.name : `Standard ${w.name}`, tag); h('p', '', def ? `${w.name}, ${w.kind}. ${def.blurb}` : `${w.kind}. The look it left the workshop with.`, tag);
    if (fresh?.refund) h('p', 'lk-note', `You already have every ${RARITY[def!.rarity].name.toLowerCase()} skin, so this one adds ${fresh.refund} points to your next crate${fresh.crate ? ', which filled it' : ''}.`, tag);
    const row = h('div', 'lk-row', '', tag); if (has) { const b = h('button', 'go', on ? 'Equipped' : 'Equip', row) as HTMLButtonElement; b.disabled = on; b.id = 'lk-equip'; b.onclick = wear; } else h('p', 'lk-note', 'Not found yet. It can come out of any crate.', row);
    // After a crate the panel is away, so the ways on belong to this row every time it is drawn
    if (root.classList.contains('out')) { const n = crates(c); if (n) h('button', 'go alt', `Open another (${n})`, row).onclick = () => { busy = false; void openOne(); }; h('button', 'go alt', 'Collection', row).onclick = back; }
  }
  const reveal = (on: boolean) => { root.classList.toggle('out', on); exit.classList.toggle('hide', !on); };
  /** From a fresh skin to the whole collection. */
  function back() { busy = false; root.classList.remove('opening'); reveal(false); share(); drawTag(); drawPanel(); }
  const tiles: [HTMLElement, WeaponId, SkinId | null][] = []; function mark() { for (const [e, w, s] of tiles) { const on = w === weapon && s === skin; e.classList.toggle('on', on); e.setAttribute('aria-pressed', String(on)); } }
  function drawPanel() {
    const y = panel.scrollTop; panel.replaceChildren(); tiles.length = 0; const n = crates(c), have = Object.keys(c.owned).length;
    const top = h('div', 'head', '', panel); h('h2', '', 'Collection', top); const x = h('button', 'go alt lk-done', 'Done', top); x.id = 'done'; x.onclick = close;
    const o = h('button', 'go lk-open', n ? `Open a crate (${n})` : 'No crates yet', panel) as HTMLButtonElement; o.id = 'lk-open'; o.disabled = !n; o.onclick = () => void openOne();
    const m = h('div', 'lk-meter', '', panel); h('i', '', '', m).style.width = `${(100 * c.meter) / CRATE.cost}%`; h('p', 'lk-sub', c.matches ? `${c.meter} of ${CRATE.cost} points to the next crate. Every finished match adds some.` : 'Finish a match, against a bot or a friend, and the first crate is yours.', panel);
    if (!inv.keeps) h('p', 'lk-warn', 'This page can’t save. Skins you find here will be gone when you close it.', panel);
    h('h3', '', `${have} of ${SKIN_IDS.length} skins found`, panel);
    for (const w of GUNS) { const g = h('div', 'lk-gun', '', panel); h('b', '', WEAPONS[w].name, g); const t = h('div', 'lk-tiles', '', g);
      for (const s of [null, ...SKIN_IDS.filter((i) => SKINS[i].weapon === w)]) { const has = !s || s in c.owned, e = h('button', `lk-tile${has ? '' : ' miss'}`, '', t); e.append(picture(w, s)); h('span', '', s ? SKINS[s].name : 'Standard', e); if (s) e.style.setProperty('--r', css(RARITY[SKINS[s].rarity].color)); if (!has) e.setAttribute('aria-label', `${SKINS[s!].name}, ${RARITY[SKINS[s!].rarity].name}, not found yet`); if ((c.worn[w] ?? null) === s) h('em', '', 'On', e); else if (s && has && !c.seen.includes(s)) h('em', 'new', 'New', e); e.onclick = () => { snd.start(); snd.play('ui'); look(w, s); }; tiles.push([e, w, s]); } }
    const od = h('details', 'lk-more', '', panel); h('summary', '', 'What’s in a crate', od); const tb = h('div', 'lk-odds', '', od); for (const r of RARITIES) { const e = h('span', 'lk-rar', RARITY[r].name, tb); e.style.setProperty('--r', css(RARITY[r].color)); h('span', '', `${+(RARITY[r].chance * 100).toFixed(1)}%`, tb); h('span', '', plural(SKIN_IDS.filter((i) => SKINS[i].rarity === r).length, 'skin'), tb); }
    h('p', '', `One skin per crate. You get no repeats until you own every skin of that rarity. After that, a repeat gives ${CRATE.repeat} points. An epic or legendary comes at least once every ${CRATE.promise} crates. Crates can’t be bought, and skins never change how a weapon handles.`, od);
    const mv = h('details', 'lk-more', '', panel); h('summary', '', 'Move to another device', mv); h('p', '', 'Your collection is kept in this browser. Clearing its data erases it. To bring it to your phone or computer, copy this code and paste it there. Pasting adds skins and never removes any.', mv);
    const r1 = h('div', 'row', '', mv), cp = h('button', 'go alt lk-small', 'Copy my code', r1), out = h('input', 'txt', '', r1) as HTMLInputElement; out.readOnly = true; out.id = 'lk-code'; out.setAttribute('aria-label', 'Your collection code'); void inv.exportCode().then((v) => { out.value = v; }); cp.onclick = () => { out.select(); const ok = () => { cp.textContent = 'Copied'; }, no = () => { cp.textContent = 'Select and copy it'; }; navigator.clipboard ? navigator.clipboard.writeText(out.value).then(ok, no) : no(); };
    const r2 = h('div', 'row', '', mv), inp = h('input', 'txt', '', r2) as HTMLInputElement, ad = h('button', 'go alt lk-small', 'Add', r2); inp.placeholder = 'Paste a code'; inp.id = 'lk-paste'; inp.setAttribute('aria-label', 'Code from another device'); ad.onclick = async () => { const got = await inv.importCode(inp.value); if (!got) { ad.textContent = 'Not a valid code'; setTimeout(() => { ad.textContent = 'Add'; }, 1600); return; } changed(got); snd.cue(CRATE_SOUNDS.earned); drawPanel(); drawTag(); live.textContent = 'Collection added.'; };
    panel.scrollTop = y; mark(); if (!pump) pump = window.setTimeout(work, 60);
  }

  async function openOne() {
    if (busy) return; snd.start(); busy = true; reveal(false); root.classList.add('opening'); tag.classList.add('hide'); const p = await inv.open(); if (!p) { busy = false; root.classList.remove('opening'); tag.classList.remove('hide'); return; }
    changed(await inv.load()); share(); skip.classList.remove('hide'); hint.classList.remove('hide'); show.onHits = (n) => { hint.textContent = n === 4 ? 'Shoot it open' : n === 1 ? 'One more' : n ? `${n} more` : ''; };
    await show.play(p); hint.classList.add('hide'); skip.classList.add('hide'); weapon = SKINS[p.skin].weapon; skin = p.skin; reveal(true); drawTag(p); if (!p.fresh) setTimeout(() => snd.cue(CRATE_SOUNDS.refund), 900);
    live.textContent = `${RARITY[p.rarity].name}: ${SKINS[p.skin].name}, for the ${WEAPONS[weapon].name}.`; tag.classList.remove('hide', 'pop'); void tag.offsetWidth; tag.classList.add('pop'); if (p.skin in c.owned) changed(await inv.seen([p.skin]));
  }
  skip.onclick = () => show.skip(); exit.onclick = close;
  const out = () => { if (!busy) close(); else if (root.classList.contains('out')) back(); else show.skip(); }; d.onBack(out);
  const key = (e: KeyboardEvent) => { if (e.target instanceof HTMLInputElement) return; if (e.code === 'Escape') { e.stopImmediatePropagation(); out(); } else if (e.code === 'Space' && busy && !root.classList.contains('out')) { e.preventDefault(); e.stopImmediatePropagation(); show.shoot(); } };
  const size = () => share(); addEventListener('keydown', key, true); addEventListener('resize', size);
  function close() { removeEventListener('keydown', key, true); removeEventListener('resize', size); clearTimeout(pump); show.dispose(); root.remove(); d.onClose(); }
  drawPanel(); share(); look(weapon, skin); if (openNow && crates(c)) void openOne();
}

/** The meter on the result screen. Fills with a rising tick, and offers the crate when it is full. */
export function rewardCard(parent: HTMLElement, r: Reward, waiting: number, snd: Sound, open: () => void) {
  const box = h('div', 'lk-reward', '', parent); if (!r.points) { h('p', '', 'No crate points this time. Win a round or land a hit to earn some.', box); return; }
  h('p', '', r.lines.map((l) => `${l.label} +${l.points}`).join(', '), box); const m = h('div', 'lk-meter', '', box), bar = h('i', '', '', m), note = h('p', 'lk-sub', '', box), end = r.crates * CRATE.cost + r.to, T0 = performance.now(), len = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 1100; let last = -1, got = 0;
  const step = () => {
    if (!box.isConnected) return; const u = Math.min(1, (performance.now() - T0) / len), v = r.from + (end - r.from) * (1 - (1 - u) ** 2), full = Math.floor(v / CRATE.cost), here = v - full * CRATE.cost; bar.style.width = `${u >= 1 ? r.to : here}%`; const k = Math.floor(v / 9); if (k !== last && len > 1) { last = k; snd.cue(CRATE_SOUNDS.fill(here / CRATE.cost)); }
    if (full > got) { got = full; snd.cue(CRATE_SOUNDS.earned); box.classList.add('full'); } note.textContent = `${Math.round(u >= 1 ? r.to : here)} of ${CRATE.cost} points to the next crate`; if (u < 1) { requestAnimationFrame(step); return; }
    if (waiting) { const b = h('button', 'go', r.crates ? 'Open your new crate' : `Open a crate (${waiting})`, box); b.id = 'lk-earned'; b.onclick = open; if (!r.crates) b.classList.add('alt'); }
  }; step();
}
