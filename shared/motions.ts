// Which motion the hands make for each thing a player can do. A few motions are shared by everything, and anything
// not listed still gets one, so a new gadget, ability or character is animated without touching this file.
// Motions are follow-through only: the action itself has already happened when one starts, so they never slow it down.
import { CHARACTERS, type AbilityId } from './characters.ts';
import { GADGETS, type GadgetId } from './gadgets.ts';
import type { PState } from './player.ts';

export type Motion = 'throw' | 'raise' | 'place' | 'send' | 'press' | 'charge' | 'dash';
/** Everything a hand can be busy with. 'return' and 'trade' are the second use of a beacon and of a double. */
export type ActId = GadgetId | AbilityId | 'return' | 'trade' | 'ult' | 'build';

const MOTIONS: Partial<Record<ActId, Motion>> = {
  wall: 'raise', fabricate: 'raise', build: 'raise', pad: 'place', beacon: 'place', decoy: 'send', swap: 'send', pulse: 'send', veil: 'send', ult: 'charge', dash: 'dash',
};
export const motionOf = (id: ActId): Motion => MOTIONS[id] ?? (GADGETS[id as GadgetId]?.throwSpeed ? 'throw' : 'press');
/** Seconds each motion takes until the hand is back on the weapon. */
export const MOTION_TIME: Record<Motion, number> = { throw: 0.42, raise: 0.46, place: 0.46, send: 0.44, press: 0.5, charge: 0.95, dash: 0.34 };

/** Does this player have a beacon or a double out? Their second use is a different action. */
export type Out = (k: 'beacon' | 'double') => boolean;
const gadget = (id: GadgetId, out: Out): ActId => (id === 'beacon' && out('beacon') ? 'return' : id);
function ability(p: PState, out: Out): ActId | null { const id = CHARACTERS[p.char].ability.id; return id === 'swap' && out('double') ? 'trade' : p.abN > 0 ? id : null; }

/** The action behind StepOut.use, or null when nothing was left to use. */
export function actOf(p: PState, use: number, out: Out): ActId | null { return use === 3 ? 'ult' : use === 2 ? ability(p, out) : use >= 0 ? gadget(p.gad[use], out) : null; }

/** What the free hand holds ready while a key is held down, before letting go. `held` are the keys G1, G2 and ability. */
export function heldAct(p: PState, held: [boolean, boolean, boolean], out: Out): ActId | null {
  for (const i of [0, 1]) if (held[i] && p.gadN[i] > 0 && p.gadCd[i] <= 0) return gadget(p.gad[i], out);
  const a = held[2] ? ability(p, out) : null; return a === 'dash' ? null : a; // a dash starts on the press, so it is never held
}
