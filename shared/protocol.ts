import type { CharId } from './characters.ts';
import type { GadgetId } from './gadgets.ts';
import type { MoveConfig, Sizes } from './config.ts';
import type { ObjKind, Placed } from './objects.ts';
import type { Cmd, PState } from './player.ts';
import type { Fit, Fits } from './attachments.ts';
import type { ActId } from './motions.ts';
import type { Worn } from './skins.ts';
import type { WeaponId } from './weapons.ts';

export type Phase = 'wait' | 'build' | 'count' | 'live' | 'over' | 'done';
export interface Loadout { primary: WeaponId; side: WeaponId; gad: [GadgetId, GadgetId]; fit?: Fits; skins?: Worn }
/** score belongs to the whole team. down: times put down. dealt: damage dealt this match. */
export interface SeatInfo { team: number; kills: number; down: number; dealt: number; name: string; char: CharId; bot: boolean; score: number; budget: number; ready: boolean; online: boolean; again: boolean; cap: number; touch: boolean; skins?: Worn }

export type EntKind = 'disc' | 'nade' | 'smoke' | 'breach' | 'sensor' | 'dart' | 'beacon' | 'gravity' | 'decoy' | 'double' | 'pad';
/** id, kind, owner, x, y, z, yaw, seconds left, state */
/** The last two are only on copies of a player: the gun it holds and the parts on it. */
export type EntNet = [number, EntKind, number, number, number, number, number, number, number, WeaponId?, Fit?];

export interface Rival { x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number; pitch: number; duck: number; ground: boolean; weapon: WeaponId; fit: Fit; slide: boolean; alive: boolean; scope: number; lean: number; sprintT: number; vault: boolean; reload: boolean; revealed: boolean; hp: number;
  act: [ActId, number] | null; // what the hands did last and how many seconds ago, while that still shows
  hold: ActId | null; // held ready, not used yet
  load: number; draw: number; // reload done and draw left, both 0 to 1
}

export type Ev =
  | { k: 'shot'; p: number; w: WeaponId; o: number[]; r: number[][]; fake?: boolean; quiet?: boolean } // ray: end x y z, normal x y z, surface
  | { k: 'hit'; amt: number; head: boolean; x: number; y: number; z: number; kill: boolean; decoy?: boolean }
  | { k: 'hurt'; amt: number; x: number; z: number; head: boolean }
  | { k: 'die'; p: number; by: number; w: string; head: boolean; x: number; y: number; z: number; dx: number; dz: number }
  | { k: 'step' | 'land' | 'jump' | 'slide' | 'dash' | 'reload' | 'draw'; p: number; x: number; y: number; z: number; vol: number; ripple?: boolean }
  | { k: 'obj'; o: Placed } | { k: 'objx'; id: number; broke: boolean } | { k: 'objh'; id: number; hp: number }
  | { k: 'phase'; id: number; on: boolean }
  | { k: 'fx'; n: 'throw' | 'bounce' | 'boom' | 'pop' | 'ping' | 'hum' | 'tele' | 'scan' | 'pad' | 'smoke' | 'gravity' | 'beep' | 'plant' | 'jam' | 'ult'; p: number; x: number; y: number; z: number }
  | { k: 'deny'; why: string }
  | { k: 'round'; win: number; why: string } | { k: 'phasechange'; ph: Phase } | { k: 'zone' };

// Players travel as short lists, since a full match sends nine of them to everybody many times a second
export type RivalNet = [id: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, yaw: number, pitch: number, flags: number, duck: number, lean: number, scope: number, sprintT: number, load: number, draw: number, weapon: WeaponId, fit: Fit, act: [ActId, number] | 0, hold: ActId | 0];
export const packRival = (id: number, r: Rival): RivalNet => [id, r.x, r.y, r.z, r.vx, r.vy, r.vz, r.yaw, r.pitch, (r.ground ? 1 : 0) | (r.slide ? 2 : 0) | (r.alive ? 4 : 0) | (r.vault ? 8 : 0) | (r.reload ? 16 : 0) | (r.revealed ? 32 : 0), r.duck, r.lean, r.scope, r.sprintT, r.load, r.draw, r.weapon, r.fit, r.act ?? 0, r.hold ?? 0];
export function openRival(n: RivalNet): Rival {
  const f = n[9];
  return { x: n[1], y: n[2], z: n[3], vx: n[4], vy: n[5], vz: n[6], yaw: n[7], pitch: n[8], ground: !!(f & 1), slide: !!(f & 2), alive: !!(f & 4), vault: !!(f & 8), reload: !!(f & 16), revealed: !!(f & 32), hp: f & 4 ? 1 : 0,
    duck: n[10], lean: n[11], scope: n[12], sprintT: n[13], load: n[14], draw: n[15], weapon: n[16], fit: n[17], act: n[18] || null, hold: n[19] || null };
}

/** Set by the build from the contents of shared/. Tests run without it. */
declare const RULES_VERSION: string;
export const VERSION = typeof RULES_VERSION === 'string' ? RULES_VERSION : 'dev';

/** pl: everyone else this player may know about. w: the teammate they watch after going down, or -1. up: one bit per player who is standing. */
export type ServerMsg =
  | { t: 'full'; v: string; you: number; sizes: Sizes; map: string; rounds: number; build: number; round: number; ot: boolean; objects: Placed[]; move: MoveConfig; seats: SeatInfo[]; code: string; snapEvery: number }
  | { t: 'seats'; seats: SeatInfo[]; round: number; ot: boolean }
  | { t: 's'; k: number; a: number; me: PState; pl: RivalNet[]; w: number; up: number; en: EntNet[]; ev: Ev[]; ph: Phase; tl: number; zp: [number, number]; zo: boolean; pr: number }
  | { t: 'pong'; c: number }
  | { t: 'err'; why: string };

export type ClientMsg =
  | { t: 'c'; c: Cmd[] }
  | { t: 'place'; kind: ObjKind; x: number; y: number; z: number; rot: number }
  | { t: 'sell'; id: number }
  | { t: 'load'; l: Loadout }
  | { t: 'ready' } | { t: 'again' }
  | { t: 'team' } | { t: 'start' } // while waiting: change sides, and begin with bots in the empty places
  | { t: 'char'; char: CharId }
  | { t: 'ping'; c: number }
  | { t: 'tune'; move: Partial<MoveConfig> };
