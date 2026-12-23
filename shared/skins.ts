// Weapon skins, crates and how they are earned. These are plain rules with no storage and no drawing, so a
// server can run the same code later. Skins never change how a weapon handles.
import type { WeaponId } from './weapons.ts';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
export const RARITY: Record<Rarity, { name: string; color: number; chance: number }> = {
  common: { name: 'Common', color: 0xb9c2c6, chance: 0.48 },
  uncommon: { name: 'Uncommon', color: 0x4fc06a, chance: 0.28 },
  rare: { name: 'Rare', color: 0x3f9bf5, chance: 0.15 },
  epic: { name: 'Epic', color: 0xb765ff, chance: 0.07 },
  legendary: { name: 'Legendary', color: 0xffb52e, chance: 0.02 },
};

export interface SkinDef { id: SkinId; weapon: WeaponId; rarity: Rarity; name: string; blurb: string }
const LIST = [
  ['verdigris', 'revolver', 'uncommon', 'Verdigris', 'Bare copper, left out in the rain on purpose.'],
  ['nightcourt', 'revolver', 'epic', 'Night Court', 'Midnight enamel under gold fans. Dress code applies.'],
  ['kilnheart', 'revolver', 'legendary', 'Kilnheart', 'Black glaze that never finished cooling.'],
  ['lobbyfloor', 'pistol', 'common', 'Lobby Floor', 'Polished terrazzo with brass strips.'],
  ['siteplan', 'pistol', 'common', 'Site Plan', 'An architect’s drawing of somewhere to hide.'],
  ['herringrun', 'pistol', 'rare', 'Herring Run', 'Silver scales that change color as you turn.'],
  ['papernest', 'autopistol', 'common', 'Paper Nest', 'Chewed wood, one thin layer at a time.'],
  ['dartfrog', 'autopistol', 'uncommon', 'Dart Frog', 'Nature’s way of saying keep your distance.'],
  ['ambercomb', 'autopistol', 'rare', 'Amber Comb', 'Every cell filled to a different depth.'],
  ['wetpaint', 'shotgun', 'common', 'Wet Paint', 'Two coats of door green. Do not touch.'],
  ['welcomemat', 'shotgun', 'uncommon', 'Welcome Mat', 'Coarse, woven, and not sincere.'],
  ['chapeldoor', 'shotgun', 'rare', 'Chapel Door', 'Leaded glass, one pane per sin.'],
  ['tapedup', 'smg', 'common', 'Taped Up', 'Holding together better than it looks.'],
  ['geartrain', 'smg', 'uncommon', 'Gear Train', 'Meshing brass wheels cut into dark steel.'],
  ['circuitgarden', 'smg', 'epic', 'Circuit Garden', 'Copper vines with a slow pulse.'],
  ['fieldstitch', 'carbine', 'common', 'Field Stitch', 'Canvas patches, sewn in a hurry.'],
  ['tiltyard', 'carbine', 'uncommon', 'Tilt Yard', 'Tournament colors for a very short joust.'],
  ['highground', 'carbine', 'rare', 'High Ground', 'Every contour line is worth fighting for.'],
  ['thunderhead', 'carbine', 'epic', 'Thunderhead', 'A storm that lights itself from inside.'],
  ['birch', 'longrifle', 'common', 'Birch', 'White bark, dark notches.'],
  ['mended', 'longrifle', 'rare', 'Mended', 'Broken porcelain, rejoined with gold.'],
  ['astronomer', 'longrifle', 'legendary', 'Astronomer', 'A deep sky with its constellations drawn in.'],
  ['chalktalk', 'ricochet', 'common', 'Chalk Talk', 'Angles worked out on a slate.'],
  ['breakshot', 'ricochet', 'uncommon', 'Break Shot', 'Billiard cloth, ivory and rosewood.'],
  ['lastball', 'ricochet', 'epic', 'Last Ball', 'A pinball table that is still in play.'],
  ['hammerforged', 'blade', 'common', 'Hammer Forged', 'Every dent was a decision.'],
  ['thousandfolds', 'blade', 'uncommon', 'Thousand Folds', 'Two steels folded until neither wins.'],
  ['tidewater', 'blade', 'epic', 'Tidewater', 'Light moving over shallow water.'],
] as const;
export type SkinId = (typeof LIST)[number][0];
export const SKINS = Object.fromEntries(LIST.map(([id, weapon, rarity, name, blurb]) => [id, { id, weapon, rarity, name, blurb }])) as Record<SkinId, SkinDef>;
export const SKIN_IDS = LIST.map((a) => a[0]) as SkinId[];
export const isSkin = (id: unknown): id is SkinId => typeof id === 'string' && Object.hasOwn(SKINS, id);

/** The skin worn on each weapon. A weapon without an entry has its standard look. */
export type Worn = Partial<Record<WeaponId, SkinId>>;
/** Keeps only entries that exist and fit their weapon. Use it on anything that came over the network. */
export function validWorn(w: unknown): Worn {
  const o: Worn = {};
  if (w && typeof w === 'object') for (const s of LIST) if ((w as Worn)[s[1]] === s[0] && Object.hasOwn(w, s[1])) o[s[1]] = s[0];
  return o;
}

/** A random outfit for bots: most weapons stay standard. */
export function randomWorn(rand: () => number): Worn {
  const o: Worn = {}; for (const s of LIST) if (rand() < RARITY[s[2]].chance * 0.6) o[s[1]] = s[0]; return o;
}

// ---------- what a player owns ----------
export interface Collection {
  v: 1;
  owned: Partial<Record<SkinId, number>>; // when each skin was unboxed, in ms
  seen: SkinId[]; // owned skins the player has looked at
  worn: Worn;
  earned: number; opened: number; // crates, over all time
  meter: number; // progress to the next crate, 0 to CRATE.cost
  dry: number; // crates since the last epic or legendary
  matches: number;
}
export const newCollection = (): Collection => ({ v: 1, owned: {}, seen: [], worn: {}, earned: 0, opened: 0, meter: 0, dry: 0, matches: 0 });
export const crates = (c: Collection) => c.earned - c.opened;

export const CRATE = {
  cost: 100, // points for one crate
  round: 6, roundWon: 7, matchWon: 18, // points
  bot: [0.5, 0.7, 0.9, 1], // multiplier by bot level, easiest first
  promise: 12, // an epic or legendary comes at least this often
  repeat: 50, // points back when a finished rarity comes up again
};

const count = (v: unknown, max = 1e6) => Math.max(0, Math.min(max, Math.floor(Number(v)) || 0));
/** Reads a saved collection of any quality and returns a valid one. */
export function readCollection(raw: unknown): Collection {
  const c = newCollection(), r = raw as Partial<Collection> | null;
  if (!r || typeof r !== 'object') return c;
  if (r.owned && typeof r.owned === 'object') for (const id of SKIN_IDS) if (Object.hasOwn(r.owned, id)) c.owned[id] = count(r.owned[id], 1e14);
  if (Array.isArray(r.seen)) c.seen = SKIN_IDS.filter((id) => id in c.owned && r.seen!.includes(id));
  const w = validWorn(r.worn); for (const k in w) if (w[k as WeaponId]! in c.owned) c.worn[k as WeaponId] = w[k as WeaponId];
  c.earned = count(r.earned); c.opened = Math.min(c.earned, count(r.opened)); c.meter = count(r.meter, CRATE.cost - 1); c.dry = count(r.dry, CRATE.promise); c.matches = count(r.matches);
  return c;
}
/** Joins two copies of a collection, for example from a phone and a computer. Joining the same copy twice adds nothing. */
export function mergeCollections(a: Collection, b: Collection): Collection {
  const o = readCollection(a);
  for (const id of SKIN_IDS) if (id in b.owned) o.owned[id] = Math.min(o.owned[id] ?? Infinity, b.owned[id]!);
  o.seen = SKIN_IDS.filter((id) => a.seen.includes(id) || b.seen.includes(id)); o.worn = { ...b.worn, ...a.worn };
  const more = b.earned > a.earned || (b.earned === a.earned && b.meter > a.meter) ? b : a;
  o.earned = more.earned; o.meter = more.meter; o.opened = Math.min(o.earned, Math.max(a.opened, b.opened)); o.dry = Math.max(a.dry, b.dry); o.matches = Math.max(a.matches, b.matches);
  return o;
}

export interface MatchResult { rounds: number; roundsWon: number; won: boolean; hits: number; bot: number | null } // bot: level from 0, or null against a person
export interface Reward { lines: { label: string; points: number }[]; points: number; from: number; to: number; crates: number }

/** Points for a finished match. Someone who never hit anything and never won a round gets none, so idling earns nothing. */
export function rewardFor(c: Collection, m: MatchResult): Reward {
  const lines: Reward['lines'] = [], played = m.roundsWon > 0 || m.hits > 0, k = m.bot === null ? 1 : CRATE.bot[Math.max(0, Math.min(CRATE.bot.length - 1, m.bot))];
  const line = (label: string, p: number) => { p = Math.round(p * k); if (p > 0) lines.push({ label, points: p }); };
  if (played && m.rounds > 0) {
    line(`${m.rounds} ${m.rounds === 1 ? 'round' : 'rounds'} played`, m.rounds * CRATE.round);
    line(`${m.roundsWon} won`, m.roundsWon * CRATE.roundWon);
    if (m.won) line('Match won', CRATE.matchWon);
    const sum = lines.reduce((a, l) => a + l.points, 0);
    if (!c.matches && c.meter + sum < CRATE.cost) lines.push({ label: 'First match', points: CRATE.cost - c.meter - sum });
  }
  const points = lines.reduce((a, l) => a + l.points, 0), total = c.meter + points;
  return { lines, points, from: c.meter, to: total % CRATE.cost, crates: Math.floor(total / CRATE.cost) };
}
export function addReward(c: Collection, r: Reward) { if (!r.points) return; c.matches++; c.earned += r.crates; c.meter = r.to; }

export interface Pull { skin: SkinId; rarity: Rarity; fresh: boolean; refund: number; crate: boolean } // crate: the refund filled the meter
/** Opens one crate. Within a rarity you always get a skin you don't have yet, until that rarity is complete. */
export function openCrate(c: Collection, rand: () => number, now: number): Pull | null {
  if (crates(c) < 1) return null;
  const sure = c.dry >= CRATE.promise - 1, pool = sure ? RARITIES.slice(3) : RARITIES;
  let roll = rand() * pool.reduce((a, r) => a + RARITY[r].chance, 0), rarity = pool[pool.length - 1];
  for (const r of pool) { roll -= RARITY[r].chance; if (roll < 0) { rarity = r; break; } }
  const all = SKIN_IDS.filter((id) => SKINS[id].rarity === rarity), left = all.filter((id) => !(id in c.owned)), from = left.length ? left : all;
  const skin = from[Math.min(from.length - 1, Math.floor(rand() * from.length))], fresh = left.length > 0;
  c.opened++; c.dry = rarity === 'epic' || rarity === 'legendary' ? 0 : c.dry + 1;
  let crate = false;
  if (fresh) c.owned[skin] = now; else { c.meter += CRATE.repeat; if (c.meter >= CRATE.cost) { c.meter -= CRATE.cost; c.earned++; crate = true; } }
  return { skin, rarity, fresh, refund: fresh ? 0 : CRATE.repeat, crate };
}
