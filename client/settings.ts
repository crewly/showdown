import type { Fit } from '../shared/attachments.ts';
import type { WeaponId } from '../shared/weapons.ts';
import { BUILD_EVERY, DEFAULT_BUILD, DEFAULT_LENGTH, FEELS, MATCH_LENGTHS, validSizes, type Feel, type Sizes } from '../shared/config.ts';
import type { CharId } from '../shared/characters.ts';
import type { Loadout } from '../shared/protocol.ts';
import { CROSS_DEFAULT, type Cross } from './crosshair.ts';
import { DEFAULT_LOADOUT } from '../shared/match.ts';

export type Action = 'fwd' | 'back' | 'left' | 'right' | 'jump' | 'crouch' | 'sprint' | 'reload' | 'ability' | 'ult' | 'walk' | 'leanL' | 'leanR' | 'g1' | 'g2' | 'w1' | 'w2' | 'w3' | 'load' | 'ready' | 'turn' | 'snap';
export const DEFAULT_BINDS: Record<Action, string> = { fwd: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', crouch: 'KeyC', sprint: 'ShiftLeft', reload: 'KeyR', leanL: 'KeyQ', leanR: 'KeyE', ability: 'KeyF', ult: 'KeyX', walk: 'KeyZ', g1: 'KeyG', g2: 'KeyV', w1: 'Digit1', w2: 'Digit2', w3: 'Digit3', load: 'KeyB', ready: 'Enter', turn: 'KeyR', snap: 'KeyT' };
export const ACTION_NAMES: Record<Action, string> = { fwd: 'Forward', back: 'Back', left: 'Left', right: 'Right', jump: 'Jump and climb over cover', crouch: 'Crouch and slide', sprint: 'Sprint', reload: 'Reload', ability: 'Ability', ult: 'Ultimate', walk: 'Walk quietly', leanL: 'Lean left', leanR: 'Lean right', g1: 'Gadget 1', g2: 'Gadget 2', w1: 'Primary', w2: 'Sidearm', w3: 'Blade', load: 'Change loadout', ready: 'Ready', turn: 'Rotate object', snap: 'Snapping on and off' };
export interface Settings { sens: number; scopeSens: number; fov: number; vol: number; quality: 'auto' | 'low' | 'high'; cross: Cross; binds: Record<Action, string>; touchSens: number; assist: number; autofire: boolean; name: string; char: CharId; load: Loadout; fits: Partial<Record<WeaponId, Fit>>; map: string; sizes: Sizes; rounds: number; build: number; skill: number; fps: boolean; rivalSkins: boolean; aimToggle: boolean; leanToggle: boolean; autoLean: boolean; snap: boolean; bob: number; feel: Feel; keys: number }
const DEF: Settings = { sens: 1, scopeSens: 0.8, fov: 100, vol: 0.7, quality: 'auto', cross: CROSS_DEFAULT, binds: DEFAULT_BINDS, touchSens: 1, assist: 0.6, autofire: false, name: 'Player', char: 'vex', load: DEFAULT_LOADOUT, fits: {}, map: 'kiln', sizes: [1, 1], rounds: DEFAULT_LENGTH, build: DEFAULT_BUILD, skill: 1, fps: false, rivalSkins: true, aimToggle: false, leanToggle: false, autoLean: true, snap: true, bob: 1, feel: 'grounded', keys: 2 };
export function loadSettings(): Settings { try { const s = JSON.parse(localStorage.getItem('showdown') ?? '{}'); if (!MATCH_LENGTHS.includes(s.rounds)) s.rounds = DEFAULT_LENGTH; s.sizes = validSizes(s.sizes); if (!BUILD_EVERY.includes(s.build)) s.build = DEFAULT_BUILD; if (!(s.feel in FEELS)) delete s.feel;
  // Leaning took Q and E, so keys that were still where the first version had them move to their new places
  if (s.binds && s.keys !== 2) { const old: Partial<Record<Action, string>> = { ability: 'KeyE', g1: 'KeyQ', g2: 'KeyF' }; for (const a in old) if (s.binds[a] === old[a as Action]) delete s.binds[a]; for (const a of ['leanL', 'leanR', 'ability', 'g1', 'g2'] as Action[]) if (!s.binds[a] && Object.values(s.binds).includes(DEFAULT_BINDS[a])) s.binds[a] = ''; }
  s.keys = 2; return { ...DEF, ...s, cross: { ...CROSS_DEFAULT, ...(typeof s.cross === 'object' ? s.cross : {}) }, binds: { ...DEFAULT_BINDS, ...s.binds } }; } catch { return { ...DEF, binds: { ...DEFAULT_BINDS } }; } }
export function saveSettings(s: Settings) { try { localStorage.setItem('showdown', JSON.stringify(s)); } catch { /* private window */ } }
export const keyName = (c: string) => !c ? 'None' : c.replace(/^Key|^Digit/, '').replace('ShiftLeft', 'Shift').replace('Space', 'Space').replace('Arrow', '');
export const isTouch = () => matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
