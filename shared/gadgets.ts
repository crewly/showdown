export type GadgetId = 'wall' | 'smoke' | 'breach' | 'decoy' | 'sensor' | 'beacon' | 'gravity' | 'scanner' | 'phase' | 'pad';
export interface GadgetDef { id: GadgetId; name: string; text: string; counter: string; charges: number; cooldown: number; throwSpeed?: number }
export const GADGETS: Record<GadgetId, GadgetDef> = {
  wall: { id: 'wall', name: 'Snap wall', text: 'Cover, right now. Lasts 12 seconds.', counter: 'Shoot it down, breach it or wait it out.', charges: 2, cooldown: 3 },
  smoke: { id: 'smoke', name: 'Smoke', text: 'Blocks sight for 9 seconds.', counter: 'Bullets still pass. The edge gives you away.', charges: 2, cooldown: 2, throwSpeed: 720 },
  breach: { id: 'breach', name: 'Breach charge', text: 'Beeps, then clears every placed object close by.', counter: 'Loud fuse. Step away, or shoot it off the wall.', charges: 2, cooldown: 3, throwSpeed: 760 },
  decoy: { id: 'decoy', name: 'Decoy', text: 'A double that runs and fakes gunfire.', counter: 'One hit pops it. Its shots leave no marks.', charges: 2, cooldown: 4 },
  sensor: { id: 'sensor', name: 'Sensor', text: 'Pings a rival who moves fast in its sight.', counter: 'Crouch past it, or shoot it.', charges: 2, cooldown: 2, throwSpeed: 760 },
  beacon: { id: 'beacon', name: 'Beacon', text: 'Drop it, then use it again within 15 seconds to return.', counter: 'It hums before a return. Camp it or break it.', charges: 1, cooldown: 1 },
  gravity: { id: 'gravity', name: 'Gravity well', text: 'Low gravity in a small area for 8 seconds.', counter: 'Works on both of you. Floating players are easy targets.', charges: 1, cooldown: 3, throwSpeed: 700 },
  scanner: { id: 'scanner', name: 'Scanner', text: 'Shows rival gadgets for 8 seconds and jams them for 4.', counter: 'The sweep can be heard, so you know it was used.', charges: 2, cooldown: 6 },
  phase: { id: 'phase', name: 'Phase key', text: 'Aim at a placed object. It turns to mist for 4 seconds.', counter: 'Opens both ways, for bullets and for feet.', charges: 2, cooldown: 3 },
  pad: { id: 'pad', name: 'Launch pad', text: 'Throws anyone who steps on it high and forward.', counter: 'Either player can use it. Shoot it to remove it.', charges: 1, cooldown: 2 },
};
export const GADGET_IDS = Object.keys(GADGETS) as GadgetId[];
export const SMOKE_R = 105, GRAV_R = 135, GRAV_H = 190, BREACH_R = 125, SENSOR_R = 330;
