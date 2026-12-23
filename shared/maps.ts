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

function kiln(): MapDef {
  const d = new Draft(), hx = 800, hz = 544;
  d.shell(hx, hz, 208);
  // Spawn yard: a wall with three gaps
  d.box(-592, -400, -576, -88, 0, 136);
  d.box(-592, 88, -576, 400, 0, 136);
  // Block in front of the middle gap so spawns never see each other
  d.box(-464, -104, -416, 104, 0, 128, 'concrete');
  // High walk along the near side, with a ramp at each end
  d.ramp(-560, -544, -432, -416, 0, 96, 1);
  d.box(-432, -544, -144, -416, 0, 96, 'concrete');
  d.box(-400, -428, -272, -416, 96, 134, 'plaster');
  d.ramp(-144, -544, -16, -432, 0, 96, 2);
  // Low lane on the far side: a long building with a passage behind it
  d.box(-432, 248, -304, 392, 0, 144);
  d.box(-208, 248, -112, 392, 0, 144);
  d.box(-304, 248, -208, 392, 104, 144); // lintel over a short tunnel
  // Screens that cut the long views between the gaps
  d.box(-330, -186, -310, -76, 0, 112, 'metal');
  d.box(-520, 330, -500, 470, 0, 112, 'metal');
  d.box(-396, 118, -376, 208, 0, 112, 'metal');
  d.box(-500, -330, -400, -312, 0, 88, 'metal');
  // Around the zone
  d.box(-200, -232, -152, -184, 0, 144, 'concrete');
  d.box(-176, 72, -160, 176, 0, 46, 'concrete');
  d.box(-296, -40, -248, 8, 0, 52, 'wood');
  d.box(-344, -296, -248, -280, 0, 88, 'metal');
  d.keep(-800, -160, -592, 160); d.keep(-600, -544, -560, -400); d.keep(-616, -88, -552, 88); d.keep(-616, 400, -552, 544);
  d.keep(-304, 220, -208, 420); d.keep(-16, -544, 40, -420); d.keep(-600, -544, -430, -416);
  d.crit(-700, 0); d.crit(-650, -460); d.crit(-650, 460); d.crit(-256, 460); d.crit(-256, 200); d.crit(-500, 0); d.crit(-300, -480, 96); d.crit(0, -300);
  d.protect.push({ x0: -130, z0: -130, x1: 130, z1: 130 });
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
  // Spawn yard
  d.box(-520, -512, -504, -300, 0, 150);
  d.box(-520, -150, -504, 150, 0, 150);
  d.box(-520, 300, -504, 512, 0, 150);
  // Bridge over the middle, running across the lanes
  d.both = false;
  d.box(-64, -272, 64, 272, 104, 120, 'metal');
  d.both = true;
  d.box(-64, -288, -48, -272, 0, 120, 'concrete'); d.box(48, -288, 64, -272, 0, 120, 'concrete');
  // Landing at each end of the bridge, reached by a ramp from the owner's side
  d.box(-64, -512, 64, -272, 104, 120, 'concrete');
  d.box(-64, -512, 64, -480, 0, 104, 'concrete');
  d.ramp(-224, -512, -64, -400, 0, 120, 1);
  // Rails with gaps
  d.box(-64, -240, -56, -96, 120, 156, 'metal'); d.box(-64, 40, -56, 180, 120, 156, 'metal');
  // Screens under the bridge cut the long views between the doors
  d.box(-8, -256, 8, -150, 0, 104, 'concrete');
  // Ground cover
  d.box(-344, -72, -296, 150, 0, 112, 'concrete');
  d.box(-430, -236, -410, -128, 0, 112, 'metal');
  d.box(-300, -390, -280, -296, 0, 112, 'metal');
  d.box(-456, 330, -436, 420, 0, 112, 'metal');
  d.box(-232, 184, -120, 216, 0, 112);
  d.box(-232, 216, -200, 344, 0, 112);
  d.box(-200, -168, -152, -120, 0, 50, 'wood');
  d.box(-400, -264, -304, -248, 0, 46, 'concrete');
  d.box(-376, 330, -328, 378, 0, 98, 'wood');
  d.keep(-704, -150, -520, 150); d.keep(-552, -300, -472, -150); d.keep(-552, 150, -472, 300);
  d.keep(-270, -512, 80, -390); d.keep(-80, -300, 80, 300); d.protect.push({ x0: -130, z0: -130, x1: 130, z1: 130 });
  d.crit(-620, 0); d.crit(-600, -400); d.crit(-600, 400); d.crit(-440, 0); d.crit(-160, 420); d.crit(0, -420, 120); d.crit(-250, -330);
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
