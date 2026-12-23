// Characters are data: a passive (a set of modifiers), one signature ability and an ultimate.
// Ultimates charge by rounds played, warn the rival before they start, and never do damage themselves.
// Add a character by adding an entry.
export type CharId = 'vex' | 'mason' | 'iris' | 'haze' | 'wisp';
export type AbilityId = 'dash' | 'fabricate' | 'pulse' | 'veil' | 'swap';
export interface CharDef {
  id: CharId; name: string; role: string; color: number; line: string;
  passive: { name: string; text: string };
  ability: { id: AbilityId; name: string; text: string; cooldown: number; charges: number };
  ultimate: { name: string; text: string; counter: string; time: number };
  mods: { drawMul?: number; slideCd?: number; budget?: number; objHp?: number; hearing?: number; smokeSight?: number; stepRange?: number };
}
export const CHARACTERS: Record<CharId, CharDef> = {
  vex: {
    id: 'vex', name: 'Vex', role: 'Duelist', color: 0xe8503a, line: 'Gets there first.',
    passive: { name: 'Slipstream', text: 'Slides recharge twice as fast and weapons come up 30% sooner.' },
    ability: { id: 'dash', name: 'Burst', text: 'Dash the way you are moving. Keeps part of the speed.', cooldown: 9, charges: 1 },
    ultimate: { name: 'Overdrive', text: 'Six seconds of 12% more speed, with Burst back almost at once.', counter: 'Hold an angle until it runs out.', time: 6 },
    mods: { drawMul: 0.7, slideCd: 0.5 },
  },
  mason: {
    id: 'mason', name: 'Mason', role: 'Engineer', color: 0xe0a030, line: 'The room is the weapon.',
    passive: { name: 'Contractor', text: '25% more build budget, and everything built is 35% tougher.' },
    ability: { id: 'fabricate', name: 'Fabricate', text: 'Raise a crate in front of you that stays until it is broken.', cooldown: 14, charges: 2 },
    ultimate: { name: 'Stronghold', text: 'Three walls rise around the way you face and stand for twelve seconds.', counter: 'Go around, or bring them down.', time: 12 },
    mods: { budget: 1.25, objHp: 1.35 },
  },
  iris: {
    id: 'iris', name: 'Iris', role: 'Recon', color: 0x3c9be0, line: 'Already knows.',
    passive: { name: 'Keen ear', text: 'Loud steps nearby show as a ripple, even behind walls.' },
    ability: { id: 'pulse', name: 'Pulse dart', text: 'Fires a dart that sweeps twice. It reveals only what it can see, and it can be shot.', cooldown: 18, charges: 1 },
    ultimate: { name: 'Full sweep', text: 'Five pulses across the whole arena. Each shows a rival who is moving upright.', counter: 'Crouch or stand still when it pulses.', time: 4.5 },
    mods: { hearing: 520 },
  },
  haze: {
    id: 'haze', name: 'Haze', role: 'Controller', color: 0x9a6fd0, line: 'Decides what you see.',
    passive: { name: 'Clear lungs', text: 'Sees a rival through smoke at close range.' },
    ability: { id: 'veil', name: 'Veil', text: 'Draws a line of smoke across the arena, up to where you aim.', cooldown: 20, charges: 1 },
    ultimate: { name: 'Nightfall', text: 'Buries the ground ahead in smoke for eight seconds. You see much further through it.', counter: 'Leave the cloud and make Haze come out.', time: 8 },
    mods: { smokeSight: 190 },
  },
  wisp: {
    id: 'wisp', name: 'Wisp', role: 'Trickster', color: 0x35b08a, line: 'Not where you shot.',
    passive: { name: 'Soft soles', text: 'Footsteps carry half as far.' },
    ability: { id: 'swap', name: 'Switch', text: 'Send a double running ahead. Press again to trade places with it.', cooldown: 18, charges: 1 },
    ultimate: { name: 'Hall of mirrors', text: 'Three doubles break away from you, and your steps make no sound for seven seconds.', counter: 'Any hit pops a double. A scanner clears them all.', time: 7 },
    mods: { stepRange: 0.5 },
  },
};
export const CHAR_IDS = Object.keys(CHARACTERS) as CharId[];
