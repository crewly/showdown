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
// decide what can be seen and where people walk. The front line of each half is a gap
// exactly three pieces wide (384), so pieces fit into it without a crack. test/rules.ts tries them there.
// The block in front of each spawn is long on purpose: a shorter one lets two players who run straight out
// see each other across the whole arena within half a second.
function kiln(): MapDef {
  const d = new Draft(), hx = 448, hz = 320;
  d.shell(hx, hz, 208);
  // One solid block in front of the spawn, so spawns never see each other, and a way out on each side
  d.box(-352, -184, -336, 184, 0, 136);
  // High walk along the near side with a ramp at each end
  d.ramp(-336, -320, -208, -224, 0, 96, 1);
  d.box(-208, -320, -112, -224, 0, 96, 'concrete');
  d.box(-192, -236, -128, -224, 96, 134, 'plaster');
  d.ramp(-112, -320, 0, -224, 0, 96, 2);
  // Covered passage along the far side
  d.box(-256, 208, -96, 224, 0, 144);
  d.box(-256, 224, -96, 320, 104, 144);
  // The two ends of the front line
  d.box(-240, -224, -208, -192, 0, 144, 'concrete');
  d.box(-240, 192, -208, 208, 0, 144, 'concrete');
  d.keep(-448, -96, -368, 96); d.keep(-376, -320, -320, -224); d.keep(-16, -320, 48, -224);
  d.crit(-400, 0); d.crit(-400, -270); d.crit(-400, 270); d.crit(-176, 272); d.crit(-150, 140); d.crit(-290, 0); d.crit(-160, -270, 96); d.crit(-40, -150);
  d.protect.push({ x0: -96, z0: -96, x1: 96, z1: 96 });
  d.critical.push({ x: 0, y: 0, z: 0 });
  return {
    id: 'kiln', name: 'Kiln', text: 'Prison boiler block. High walk on your right, tunnel on your left, open middle.', hx, hz, brushes: d.brushes,
    spawns: [{ x: -400, z: 0, yaw: -Math.PI / 2 }, { x: 400, z: 0, yaw: Math.PI / 2 }],
    protect: d.protect, critical: d.critical, zone: { x: 0, y: 0, z: 0 },
    look: { sun: 0xffecd0, sky: 0xa9bac0, haze: 0x3b4140, floor: 0x77736a, wall: 0x7d7a6c, accent: 0x40585a, prop: 0x9a978d },
  };
}

function overpass(): MapDef {
  const d = new Draft(), hx = 416, hz = 288;
  d.shell(hx, hz, 224);
  // A solid block in front of the spawn, and a way out on each side
  d.box(-336, -176, -320, 176, 0, 150);
  // Bridge over the middle, running across the lanes
  d.both = false;
  d.box(-48, -160, 48, 160, 104, 120, 'metal');
  d.both = true;
  d.box(-48, -176, -32, -160, 0, 120, 'concrete'); d.box(32, -176, 48, -160, 0, 120, 'concrete');
  // Landing at each end of the bridge, reached by a ramp from the owner's side
  d.box(-48, -288, 48, -160, 104, 120, 'concrete');
  d.box(-48, -288, 48, -256, 0, 104, 'concrete');
  d.ramp(-208, -288, -48, -192, 0, 120, 1);
  // Rails with gaps
  d.box(-48, -144, -40, -48, 120, 156, 'metal'); d.box(-48, 32, -40, 128, 120, 156, 'metal');
  // Screens under the bridge cut the long views between the yards
  d.box(-8, -192, 8, -96, 0, 104, 'concrete');
  // The front line runs from the ramp to these crates
  d.box(-216, 192, -168, 288, 0, 98, 'wood');
  d.keep(-416, -96, -352, 96);
  d.keep(-256, -288, 64, -192); d.keep(-64, -192, 64, 192); d.protect.push({ x0: -96, z0: -96, x1: 96, z1: 96 });
  d.crit(-376, 0); d.crit(-370, -240); d.crit(-370, 240); d.crit(-280, 0); d.crit(-110, 240); d.crit(0, -228, 120); d.crit(-140, -150);
  d.critical.push({ x: 0, y: 0, z: 0 }, { x: 0, y: 120, z: 0 });
  return {
    id: 'overpass', name: 'Overpass', text: 'Old wash block with a steel bridge over the zone. Tight, quick, two levels.', hx, hz, brushes: d.brushes,
    spawns: [{ x: -376, z: 0, yaw: -Math.PI / 2 }, { x: 376, z: 0, yaw: Math.PI / 2 }],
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
