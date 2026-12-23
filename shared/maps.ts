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

// Both arenas are small, and most of the floor between the two yards is open, so that the pieces players build
// decide what can be seen and where people walk. A gap that is meant to take a piece is exactly one or two
// pieces wide (128 or 256). test/rules.ts lists them and tries each one.
function kiln(): MapDef {
  const d = new Draft(), hx = 576, hz = 384;
  d.shell(hx, hz, 208);
  // One solid block in front of the spawn, so spawns never see each other, and a way out two pieces wide on each side
  d.box(-448, -128, -432, 128, 0, 136);
  // High walk along the near side with a ramp at each end
  d.ramp(-416, -384, -288, -256, 0, 96, 1);
  d.box(-288, -384, -128, -256, 0, 96, 'concrete');
  d.box(-240, -268, -176, -256, 96, 134, 'plaster');
  d.ramp(-128, -384, 0, -256, 0, 96, 2);
  // Covered passage along the far side
  d.box(-320, 240, -128, 256, 0, 144);
  d.box(-320, 256, -128, 384, 104, 144);
  // Two tall blocks hide one yard from the other. Between them is the front line: open, and exactly two pieces wide
  d.box(-304, -256, -272, -128, 0, 144, 'concrete');
  d.box(-304, 128, -272, 240, 0, 144, 'concrete');
  d.keep(-576, -128, -464, 128); d.keep(-464, -384, -400, -256); d.keep(-16, -384, 48, -256);
  d.crit(-520, 0); d.crit(-500, -330); d.crit(-500, 330); d.crit(-224, 328); d.crit(-200, 190); d.crit(-368, 0); d.crit(-208, -330, 96); d.crit(-40, -200);
  d.protect.push({ x0: -96, z0: -96, x1: 96, z1: 96 });
  d.critical.push({ x: 0, y: 0, z: 0 });
  return {
    id: 'kiln', name: 'Kiln', text: 'Prison boiler block. High walk on your right, tunnel on your left, open middle.', hx, hz, brushes: d.brushes,
    spawns: [{ x: -520, z: 0, yaw: -Math.PI / 2 }, { x: 520, z: 0, yaw: Math.PI / 2 }],
    protect: d.protect, critical: d.critical, zone: { x: 0, y: 0, z: 0 },
    look: { sun: 0xffecd0, sky: 0xa9bac0, haze: 0x3b4140, floor: 0x77736a, wall: 0x7d7a6c, accent: 0x40585a, prop: 0x9a978d },
  };
}

function overpass(): MapDef {
  const d = new Draft(), hx = 512, hz = 352;
  d.shell(hx, hz, 224);
  // A solid block in front of the spawn, and a way out two pieces wide on each side
  d.box(-400, -96, -384, 96, 0, 150);
  // Bridge over the middle, running across the lanes
  d.both = false;
  d.box(-64, -224, 64, 224, 104, 120, 'metal');
  d.both = true;
  d.box(-64, -240, -48, -224, 0, 120, 'concrete'); d.box(48, -240, 64, -224, 0, 120, 'concrete');
  // Landing at each end of the bridge, reached by a ramp from the owner's side
  d.box(-64, -352, 64, -224, 104, 120, 'concrete');
  d.box(-64, -352, 64, -320, 0, 104, 'concrete');
  d.ramp(-224, -352, -64, -256, 0, 120, 1);
  // Rails with gaps
  d.box(-64, -200, -56, -72, 120, 156, 'metal'); d.box(-64, 40, -56, 168, 120, 156, 'metal');
  // Screens under the bridge cut the long views between the yards
  d.box(-8, -256, 8, -128, 0, 104, 'concrete');
  // Ground cover
  d.box(-256, -128, -224, 0, 0, 112, 'concrete');
  d.box(-272, 128, -224, 224, 0, 98, 'wood');
  d.keep(-512, -128, -416, 128);
  d.keep(-272, -352, 80, -256); d.keep(-80, -256, 80, 240); d.protect.push({ x0: -96, z0: -96, x1: 96, z1: 96 });
  d.crit(-460, 0); d.crit(-450, -290); d.crit(-450, 290); d.crit(-330, 0); d.crit(-150, 290); d.crit(0, -290, 120); d.crit(-180, -190);
  d.critical.push({ x: 0, y: 0, z: 0 }, { x: 0, y: 120, z: 0 });
  return {
    id: 'overpass', name: 'Overpass', text: 'Old wash block with a steel bridge over the zone. Tight, quick, two levels.', hx, hz, brushes: d.brushes,
    spawns: [{ x: -460, z: 0, yaw: -Math.PI / 2 }, { x: 460, z: 0, yaw: Math.PI / 2 }],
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
