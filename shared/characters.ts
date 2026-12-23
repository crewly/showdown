// Characters are data: a passive (a set of modifiers) and one signature ability.
// PROVISIONAL: the character section of the brief is still to come, so numbers and abilities here are placeholders
// that show the range the system covers. Add a character by adding an entry.
export type CharId = 'vex' | 'mason' | 'iris' | 'haze' | 'wisp';
export type AbilityId = 'dash' | 'fabricate' | 'pulse' | 'veil' | 'swap';
export interface CharDef {
  id: CharId; name: string; role: string; color: number; line: string;
  passive: { name: string; text: string };
  ability: { id: AbilityId; name: string; text: string; cooldown: number; charges: number };
  mods: { drawMul?: number; slideCd?: number; budget?: number; objHp?: number; hearing?: number; smokeSight?: number; stepRange?: number };
}
export const CHARACTERS: Record<CharId, CharDef> = {
  vex: {
    id: 'vex', name: 'Vex', role: 'Duelist', color: 0xe8503a, line: 'Gets there first.',
    passive: { name: 'Slipstream', text: 'Slides recharge twice as fast and weapons come up 30% sooner.' },
    ability: { id: 'dash', name: 'Burst', text: 'Dash the way you are moving. Keeps part of the speed.', cooldown: 9, charges: 1 },
    mods: { drawMul: 0.7, slideCd: 0.5 },
  },
  mason: {
    id: 'mason', name: 'Mason', role: 'Engineer', color: 0xe0a030, line: 'The room is the weapon.',
    passive: { name: 'Contractor', text: '25% more build budget, and everything built is 35% tougher.' },
    ability: { id: 'fabricate', name: 'Fabricate', text: 'Raise a crate in front of you that stays until it is broken.', cooldown: 14, charges: 2 },
    mods: { budget: 1.25, objHp: 1.35 },
  },
  iris: {
    id: 'iris', name: 'Iris', role: 'Recon', color: 0x3c9be0, line: 'Already knows.',
    passive: { name: 'Keen ear', text: 'Loud steps nearby show as a ripple, even behind walls.' },
    ability: { id: 'pulse', name: 'Pulse dart', text: 'Fires a dart that sweeps twice. It reveals only what it can see, and it can be shot.', cooldown: 18, charges: 1 },
    mods: { hearing: 520 },
  },
  haze: {
    id: 'haze', name: 'Haze', role: 'Controller', color: 0x9a6fd0, line: 'Decides what you see.',
    passive: { name: 'Clear lungs', text: 'Sees a rival through smoke at close range.' },
    ability: { id: 'veil', name: 'Veil', text: 'Draws a line of smoke across the arena, up to where you aim.', cooldown: 20, charges: 1 },
    mods: { smokeSight: 190 },
  },
  wisp: {
    id: 'wisp', name: 'Wisp', role: 'Trickster', color: 0x35b08a, line: 'Not where you shot.',
    passive: { name: 'Soft soles', text: 'Footsteps carry half as far.' },
    ability: { id: 'swap', name: 'Switch', text: 'Send a double running ahead. Press again to trade places with it.', cooldown: 18, charges: 1 },
    mods: { stepRange: 0.5 },
  },
};
export const CHAR_IDS = Object.keys(CHARACTERS) as CharId[];
