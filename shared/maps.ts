import { boxBrush, rampBrush, World, type Brush, type Mat } from './world.ts';

export interface Rect { x0: number; z0: number; x1: number; z1: number }
export interface MapDef {
  id: string; name: string; text: string; hx: number; hz: number;
  brushes: Brush[]; spawns: { x: number; z: number; yaw: number }[];
  protect: Rect[]; // nothing may ever be placed here: spawns, doors, ramp ends, the zone
  critical: { x: number; y: number; z: number }[]; // must always stay reachable
  zone: { x: number; y: number; z: number };
  open?: boolean; // practice only: placed things may close a route
  look: { sun: number; sky: number; haze: number; floor: number; wall: number; accent: number; prop: number };
}

/** Maps are drawn for the left half only and copied by a half turn, so both sides are identical. */
export class Draft {
  brushes: Brush[] = []; protect: Rect[] = []; critical: { x: number; y: number; z: number }[] = [];
  both = true;
  box(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, mat: Mat = 'plaster', color?: number) {
    const add = (a: number, b: number, c: number, d: number) => {
      const br = boxBrush((a + c) / 2, (y0 + y1) / 2, (b + d) / 2, (c - a) / 2, (y1 - y0) / 2, (d - b) / 2, 0, mat);
      br.color = color; this.brushes.push(br);
    };
    add(x0, z0, x1, z1);
    if (this.both) add(-x1, -z1, -x0, -z0);
  }
  ramp(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, dir: number, mat: Mat = 'concrete') {
    this.brushes.push(rampBrush(x0, z0, x1, z1, y0, y1, dir, mat));
    this.brushes.push(rampBrush(-x1, -z1, -x0, -z0, y0, y1, dir === 1 ? 2 : dir === 2 ? 1 : dir === 3 ? 4 : 3, mat));
  }
  keep(x0: number, z0: number, x1: number, z1: number) { this.protect.push({ x0, z0, x1, z1 }, { x0: -x1, z0: -z1, x1: -x0, z1: -z0 }); }
  crit(x: number, z: number, y = 0) { this.critical.push({ x, y, z }, { x: -x, y, z: -z }); }
  shell(hx: number, hz: number, h: number) {
    this.both = false;
    this.box(-hx - 64, -hz - 64, hx + 64, hz + 64, -32, 0, 'floor');
    this.both = true;
    this.box(-hx - 64, -hz - 64, -hx, hz + 64, 0, h, 'plaster');
    this.box(-hx, -hz - 64, hx, -hz, 0, h, 'plaster');
    // Unseen ceiling and side walls keep launched players inside
    this.both = false;
    this.box(-hx, -hz, hx, hz, 420, 440, 'clip');
    this.both = true;
    this.box(-hx - 64, -hz - 64, -hx, hz + 64, h, 440, 'clip');
    this.box(-hx, -hz - 64, hx, -hz, h, 440, 'clip');
  }
}

// Both arenas are laid out so that players can build between what is already there. A gap that is meant to
// take a piece is exactly one or two pieces wide (96 or 192). test/rules.ts lists them and tries each one.
function kiln(): MapDef {
  const d = new Draft(), hx = 800, hz = 544;
  d.shell(hx, hz, 208);
  // Spawn yard: a wall with a wide middle door that always stays open, and four doors one piece wide
  d.box(-592, -448, -576, -288, 0, 136);
  d.box(-592, -192, -576, -96, 0, 136);
  d.box(-592, 96, -576, 192, 0, 136);
  d.box(-592, 288, -576, 448, 0, 136);
  // Block in front of the middle door so spawns never see each other
  d.box(-448, -96, -416, 96, 0, 128, 'concrete');
  // High walk along the near side, one piece wide, with a ramp at each end
  d.ramp(-560, -544, -432, -448, 0, 96, 1);
  d.box(-432, -544, -144, -448, 0, 96, 'concrete');
  d.box(-384, -460, -288, -448, 96, 134, 'plaster');
  d.ramp(-144, -544, -16, -448, 0, 96, 2);
  // Low lane on the far side: a long building with a tunnel through it and a passage behind it
  d.box(-480, 288, -352, 448, 0, 144);
  d.box(-256, 288, -160, 448, 0, 144);
  d.box(-352, 288, -256, 448, 104, 144); // lintel over the tunnel
  d.box(-432, 192, -416, 288, 0, 112, 'metal'); // wing that cuts the view from door to door
  // Between the walk and the block
  d.box(-352, -352, -256, -336, 0, 112, 'metal');
  d.box(-320, -240, -288, -80, 0, 144, 'concrete');
  // Around the zone
  d.box(-192, -240, -160, -192, 0, 144, 'concrete');
  d.box(-208, 48, -184, 144, 0, 46, 'concrete');
  d.box(-320, 80, -304, 192, 0, 112, 'metal');
  d.keep(-800, -160, -608, 160); d.keep(-616, -96, -552, 96); d.keep(-16, -544, 40, -432);
  d.crit(-700, 0); d.crit(-650, -460); d.crit(-650, 460); d.crit(-304, 496); d.crit(-360, 150); d.crit(-500, 0); d.crit(-300, -496, 96); d.crit(0, -300);
  d.protect.push({ x0: -128, z0: -128, x1: 128, z1: 128 });
  d.critical.push({ x: 0, y: 0, z: 0 });
  return {
    id: 'kiln', name: 'Kiln', text: 'Prison boiler block. High walk on your right, tunnel on your left, open middle.', hx, hz, brushes: d.brushes,
    spawns: [{ x: -730, z: 0, yaw: -Math.PI / 2 }, { x: 730, z: 0, yaw: Math.PI / 2 }],
    protect: d.protect, critical: d.critical, zone: { x: 0, y: 0, z: 0 },
    look: { sun: 0xffecd0, sky: 0xa9bac0, haze: 0x3b4140, floor: 0x77736a, wall: 0x7d7a6c, accent: 0x40585a, prop: 0x9a978d },
  };
}

function overpass(): MapDef {
  const d = new Draft(), hx = 704, hz = 512;
  d.shell(hx, hz, 224);
  // Spawn yard: a long wall in front of the spawn, and four doors one piece wide
  d.box(-512, -416, -496, -288, 0, 150);
  d.box(-512, -192, -496, 192, 0, 150);
  d.box(-512, 288, -496, 416, 0, 150);
  // Bridge over the middle, running across the lanes
  d.both = false;
  d.box(-64, -272, 64, 272, 104, 120, 'metal');
  d.both = true;
  d.box(-64, -288, -48, -272, 0, 120, 'concrete'); d.box(48, -288, 64, -272, 0, 120, 'concrete');
  // Landing at each end of the bridge, reached by a ramp from the owner's side
  d.box(-64, -512, 64, -272, 104, 120, 'concrete');
  d.box(-64, -512, 64, -448, 0, 104, 'concrete');
  d.ramp(-224, -512, -64, -416, 0, 120, 1);
  // Rails with gaps
  d.box(-64, -240, -56, -96, 120, 156, 'metal'); d.box(-64, 40, -56, 180, 120, 156, 'metal');
  // Screens under the bridge cut the long views between the doors
  d.box(-8, -352, 8, -160, 0, 104, 'concrete');
  // Ground cover
  d.box(-400, -96, -352, 96, 0, 112, 'concrete');
  d.box(-368, -320, -352, -192, 0, 112, 'metal');
  d.box(-192, -128, -176, -32, 0, 112, 'metal');
  d.box(-256, 64, -160, 96, 0, 112);
  d.box(-256, 96, -224, 192, 0, 112);
  d.box(-400, 320, -352, 416, 0, 98, 'wood');
  d.keep(-704, -160, -528, 160);
  d.keep(-272, -512, 80, -400); d.keep(-80, -288, 80, 288); d.protect.push({ x0: -128, z0: -128, x1: 128, z1: 128 });
  d.crit(-620, 0); d.crit(-600, -400); d.crit(-600, 400); d.crit(-448, -150); d.crit(-160, 420); d.crit(0, -420, 120); d.crit(-250, -330);
  d.critical.push({ x: 0, y: 0, z: 0 }, { x: 0, y: 120, z: 0 });
  return {
    id: 'overpass', name: 'Overpass', text: 'Old wash block with a steel bridge over the zone. Tight, quick, two levels.', hx, hz, brushes: d.brushes,
    spawns: [{ x: -640, z: 0, yaw: -Math.PI / 2 }, { x: 640, z: 0, yaw: Math.PI / 2 }],
    protect: d.protect, critical: d.critical, zone: { x: 0, y: 0, z: 0 },
    look: { sun: 0xf6f4e2, sky: 0xa4b9c0, haze: 0x394142, floor: 0x74756c, wall: 0x86897d, accent: 0x75362a, prop: 0x9a988e },
  };
}

export const MAPS: Record<string, () => MapDef> = { kiln, overpass };
export const MAP_IDS = Object.keys(MAPS);

export function worldFor(map: MapDef): World {
  const w = new World();
  w.statics = map.brushes;
  w.gate = [boxBrush(0, 220, 0, 6, 220, map.hz, 0, 'clip')];
  return w;
}
