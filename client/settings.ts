import type { Fit } from '../shared/attachments.ts';
import type { WeaponId } from '../shared/weapons.ts';
import type { CharId } from '../shared/characters.ts';
import type { Loadout } from '../shared/protocol.ts';
import { CROSS_DEFAULT, type Cross } from './crosshair.ts';
import { DEFAULT_LOADOUT } from '../shared/match.ts';

export type Action = 'fwd' | 'back' | 'left' | 'right' | 'jump' | 'crouch' | 'sprint' | 'reload' | 'ability' | 'g1' | 'g2' | 'w1' | 'w2' | 'w3' | 'load' | 'ready' | 'turn';
export const DEFAULT_BINDS: Record<Action, string> = { fwd: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', crouch: 'KeyC', sprint: 'ShiftLeft', reload: 'KeyR', ability: 'KeyE', g1: 'KeyQ', g2: 'KeyF', w1: 'Digit1', w2: 'Digit2', w3: 'Digit3', load: 'KeyB', ready: 'Enter', turn: 'KeyR' };
export const ACTION_NAMES: Record<Action, string> = { fwd: 'Forward', back: 'Back', left: 'Left', right: 'Right', jump: 'Jump', crouch: 'Crouch and slide', sprint: 'Sprint', reload: 'Reload', ability: 'Ability', g1: 'Gadget 1', g2: 'Gadget 2', w1: 'Primary', w2: 'Sidearm', w3: 'Blade', load: 'Change loadout', ready: 'Ready', turn: 'Rotate object' };
export interface Settings { sens: number; scopeSens: number; fov: number; vol: number; quality: 'auto' | 'low' | 'high'; cross: Cross; binds: Record<Action, string>; touchSens: number; assist: number; autofire: boolean; name: string; char: CharId; load: Loadout; fits: Partial<Record<WeaponId, Fit>>; map: string; rounds: number; skill: number; fps: boolean; rivalSkins: boolean }
const DEF: Settings = { sens: 1, scopeSens: 0.8, fov: 100, vol: 0.7, quality: 'auto', cross: CROSS_DEFAULT, binds: DEFAULT_BINDS, touchSens: 1, assist: 0.6, autofire: false, name: 'Player', char: 'vex', load: DEFAULT_LOADOUT, fits: {}, map: 'kiln', rounds: 7, skill: 1, fps: false, rivalSkins: true };
export function loadSettings(): Settings { try { const s = JSON.parse(localStorage.getItem('showdown') ?? '{}'); return { ...DEF, ...s, cross: { ...CROSS_DEFAULT, ...(typeof s.cross === 'object' ? s.cross : {}) }, binds: { ...DEFAULT_BINDS, ...s.binds } }; } catch { return { ...DEF, binds: { ...DEFAULT_BINDS } }; } }
export function saveSettings(s: Settings) { try { localStorage.setItem('showdown', JSON.stringify(s)); } catch { /* private window */ } }
export const keyName = (c: string) => c.replace(/^Key|^Digit/, '').replace('ShiftLeft', 'Shift').replace('Space', 'Space').replace('Arrow', '');
export const isTouch = () => matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
