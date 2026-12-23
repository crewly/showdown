// Renders finished sounds. The same name always gives the same sound, so what was reviewed is what ships.
import { type Buf, Mix, filter, level, presence, room, trim } from './dsp.ts';
import { GUNS, type GunId, type Version, shot } from './guns.ts';
import { EVENTS, type EventId, LEVELS, SETS, lengthOf } from './sets.ts';

/** The most each event may lose on a phone speaker (dB). The headshot has to survive almost whole. */
export const PHONE: Partial<Record<EventId, number>> = { head: -1, headkill: -2, hit: -2, place: -5 };
export function reward(id: string, ev: EventId, take: number): Buf[] {
  const si = SETS.findIndex((s) => s.id === id), ei = EVENTS.indexOf(ev), set = SETS[si]; if (!set) throw new Error(`No sound set called ${id}`);
  const m = new Mix(lengthOf(ev) + 0.1, 1000 * si + 10 * ei + take + 1); set.play[ev](m, take); m.eq('hp', 55);
  return trim(level(presence(room(m.buf, ...set.room, si * 7 + ei + 1), PHONE[ev] ?? -3), LEVELS[ev]));
}
export function gun(version: Version, id: GunId, take: number): Buf[] {
  const raw = shot(id, version, take, 9000 + Object.keys(GUNS).indexOf(id) * 10 + take);
  return trim(level(presence(raw.map((c) => filter(c, 'hp', 32)), -6), GUNS[id].level));
}
