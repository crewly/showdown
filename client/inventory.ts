// Where a player's skins and crates are kept. The game only talks to the Inventory interface, so moving from the
// browser to accounts on a server means writing one more class here.
import { addReward, isSkin, mergeCollections, newCollection, openCrate, readCollection, rewardFor, SKINS, type Collection, type MatchResult, type Pull, type Reward, type SkinId } from '../shared/skins.ts';
import type { WeaponId } from '../shared/weapons.ts';

export interface Inventory {
  /** false when nothing can be kept after the page closes, for example in some private windows. */
  readonly keeps: boolean;
  load(): Promise<Collection>;
  reward(m: MatchResult): Promise<Reward>;
  /** The result is saved before it is returned, so closing the page during the opening loses nothing. */
  open(): Promise<Pull | null>;
  wear(w: WeaponId, skin: SkinId | null): Promise<Collection>;
  seen(ids: SkinId[]): Promise<Collection>;
  /** Text that carries the collection to another device, and its counterpart. null: not a valid code. */
  exportCode(): Promise<string>;
  importCode(code: string): Promise<Collection | null>;
}

const KEY = 'showdown.collection', TAG = 'SHOWDOWN1.';
const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
const sum = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };

/** Keeps the collection in this browser. The player can edit it, which is acceptable only while skins are cosmetic and can't be traded. */
export class BrowserInventory implements Inventory {
  keeps = true; private memory: string | null = null;
  constructor(private key = KEY) { try { const k = key + '.test'; localStorage.setItem(k, '1'); localStorage.removeItem(k); } catch { this.keeps = false; } }
  private read(): Collection {
    let s = this.memory; if (this.keeps) try { s = localStorage.getItem(this.key); } catch { /* use the copy in memory */ }
    try { return s ? readCollection(JSON.parse(s)) : newCollection(); } catch { return newCollection(); }
  }
  /** Reads just before each change, so a second open tab does not undo the first. */
  private change<R>(f: (c: Collection) => R): R {
    const c = this.read(), r = f(c); this.memory = JSON.stringify(c);
    if (this.keeps) try { localStorage.setItem(this.key, this.memory); } catch { this.keeps = false; }
    return r;
  }
  async load() { return this.read(); }
  async reward(m: MatchResult) { return this.change((c) => { const r = rewardFor(c, m); addReward(c, r); return r; }); }
  async open() { return this.change((c) => openCrate(c, rand, Date.now())); }
  async wear(w: WeaponId, skin: SkinId | null) {
    return this.change((c) => { if (!skin) delete c.worn[w]; else if (isSkin(skin) && SKINS[skin].weapon === w && skin in c.owned) c.worn[w] = skin; return c; });
  }
  async seen(ids: SkinId[]) { return this.change((c) => { for (const id of ids) if (id in c.owned && !c.seen.includes(id)) c.seen.push(id); return c; }); }
  async exportCode() { const s = JSON.stringify(this.read()); return TAG + btoa(s).replace(/=+$/, '') + '.' + sum(s); }
  async importCode(code: string) {
    const t = code.replace(/\s+/g, ''), i = t.lastIndexOf('.'); if (!t.startsWith(TAG) || i < TAG.length) return null;
    try {
      const s = atob(t.slice(TAG.length, i)); if (sum(s) !== t.slice(i + 1)) return null;
      const got = readCollection(JSON.parse(s));
      return this.change((c) => Object.assign(c, mergeCollections(c, got)));
    } catch { return null; }
  }
}
