import { DEG } from './math.ts';
import { boxBrush, type Brush, type Mat } from './world.ts';

export type ObjKind = 'barrier' | 'sandbag' | 'crate' | 'wall' | 'window' | 'pillar' | 'fence' | 'snapwall';
export interface ObjDef { kind: ObjKind; name: string; text: string; w: number; h: number; d: number; cost: number; hp: number; pen: number; mat: Mat; build: boolean }
export const OBJECTS: Record<ObjKind, ObjDef> = {
  barrier: { kind: 'barrier', name: 'Concrete barrier', text: 'Chest-high. Jump it, or crouch behind it.', w: 96, h: 46, d: 22, cost: 100, hp: 520, pen: 9, mat: 'concrete', build: true },
  sandbag: { kind: 'sandbag', name: 'Low cover', text: 'Cheap cover for a crouching player.', w: 56, h: 34, d: 24, cost: 50, hp: 260, pen: 9, mat: 'plaster', build: true },
  crate: { kind: 'crate', name: 'Crate', text: 'Climbable. Heavy rounds go straight through.', w: 50, h: 50, d: 50, cost: 75, hp: 190, pen: 1, mat: 'wood', build: true },
  wall: { kind: 'wall', name: 'Metal wall', text: 'Closes a sightline. Only heavy rounds pass.', w: 112, h: 98, d: 10, cost: 200, hp: 420, pen: 2, mat: 'metal', build: true },
  window: { kind: 'window', name: 'Window', text: 'A wall you can see through, until somebody breaks the glass.', w: 112, h: 98, d: 12, cost: 150, hp: 340, pen: 1.4, mat: 'plaster', build: true },
  pillar: { kind: 'pillar', name: 'Pillar', text: 'Tall, thin and very tough.', w: 36, h: 128, d: 36, cost: 125, hp: 700, pen: 9, mat: 'concrete', build: true },
  fence: { kind: 'fence', name: 'Mesh fence', text: 'Stops feet, not bullets.', w: 112, h: 88, d: 8, cost: 75, hp: 160, pen: 0, mat: 'mesh', build: true },
  snapwall: { kind: 'snapwall', name: 'Snap wall', text: '', w: 104, h: 84, d: 10, cost: 0, hp: 240, pen: 9, mat: 'metal', build: false },
};
export const BUILD_KINDS = (Object.keys(OBJECTS) as ObjKind[]).filter((k) => OBJECTS[k].build);
export const ROT_STEPS = 24; // 15 degrees each

export interface Placed {
  id: number; kind: ObjKind; owner: number; x: number; y: number; z: number; rot: number;
  hp: number; max: number; glass: boolean; until: number; phase: number; // ticks; 0 for never
}

export function brushesFor(o: Placed): Brush[] {
  const d = OBJECTS[o.kind], a = o.rot * 15 * DEG;
  const part = (lx: number, y0: number, y1: number, w: number, mat: Mat, dep = d.d) => {
    const b = boxBrush(o.x + Math.cos(a) * lx, o.y + (y0 + y1) / 2, o.z - Math.sin(a) * lx, w / 2, (y1 - y0) / 2, dep / 2, a, mat, o.id);
    return b;
  };
  let out: Brush[];
  if (o.kind === 'window') {
    out = [part(0, 0, 38, d.w, 'plaster'), part(-d.w / 2 + 7, 38, 86, 14, 'plaster'), part(d.w / 2 - 7, 38, 86, 14, 'plaster'), part(0, 86, d.h, d.w, 'plaster')];
    // The pane never lets a player through, broken or not, so breaking glass cannot change the routes
    const pane = part(0, 38, 86, d.w - 28, 'glass', 4);
    if (o.glass) { pane.mat = 'clip'; pane.bullets = false; }
    out.push(pane);
  } else out = [part(0, 0, d.h, d.w, d.mat)];
  if (o.phase) for (const b of out) b.off = true;
  return out;
}
