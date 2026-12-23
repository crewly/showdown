import { DEG } from './math.ts';
import { boxBrush, type Brush, type Mat } from './world.ts';

export type ObjKind = 'barrier' | 'wall' | 'slit' | 'bars' | 'steps' | 'drum' | 'crate' | 'snapwall';
export interface ObjDef { kind: ObjKind; name: string; text: string; w: number; h: number; d: number; cost: number; hp: number; pen: number; mat: Mat; build: boolean; most?: number }
/** Every long piece players build is this wide, and the gaps between the arenas' fixed cover are one or two of these. */
export const SPAN = 128;
/** Few pieces, and no two that do the same job. build: false means only a gadget or an ability makes it. */
export const OBJECTS: Record<ObjKind, ObjDef> = {
  barrier: { kind: 'barrier', name: 'Barrier', text: 'Stops every bullet. Crouch behind it, shoot over it, or jump it.', w: SPAN, h: 46, d: 22, cost: 100, hp: 520, pen: 9, mat: 'concrete', build: true },
  wall: { kind: 'wall', name: 'Steel wall', text: 'Closes a sightline. Only the Longbow shoots through.', w: SPAN, h: 98, d: 10, cost: 150, hp: 420, pen: 2, mat: 'metal', build: true },
  slit: { kind: 'slit', name: 'Gun slit', text: 'Shoot through the gap at standing height. Your head is all they can hit.', w: SPAN, h: 104, d: 18, cost: 200, hp: 380, pen: 9, mat: 'concrete', build: true },
  bars: { kind: 'bars', name: 'Cell bars', text: 'Stops feet, not bullets. Sends your rival the long way round.', w: SPAN, h: 96, d: 8, cost: 75, hp: 160, pen: 0, mat: 'mesh', build: true },
  steps: { kind: 'steps', name: 'Steps', text: 'Climb up and shoot over the walls, in plain view.', w: SPAN, h: 78, d: 60, cost: 150, hp: 600, pen: 9, mat: 'concrete', build: true },
  drum: { kind: 'drum', name: 'Fuel drum', text: 'Shoot it and it blows up. Hurts anyone close, you included.', w: 28, h: 42, d: 28, cost: 75, hp: 45, pen: 9, mat: 'metal', build: true, most: 2 },
  crate: { kind: 'crate', name: 'Crate', text: '', w: 50, h: 50, d: 50, cost: 0, hp: 190, pen: 1, mat: 'wood', build: false },
  snapwall: { kind: 'snapwall', name: 'Snap wall', text: '', w: 96, h: 84, d: 10, cost: 0, hp: 240, pen: 9, mat: 'metal', build: false },
};
export const BUILD_KINDS = (Object.keys(OBJECTS) as ObjKind[]).filter((k) => OBJECTS[k].build);
export const ROT_STEPS = 24; // 15 degrees each
export const SLIT = { y0: 52, y1: 68, post: 12 }; // the gap, and the concrete left at each side of it
export const STEPS = { low: 40, lowW: 48 }; // height and width of the first step
/** A burning drum. Two of them can never take a healthy player down on their own. */
export const DRUM = { radius: 165, damage: 45, objects: 260, fuse: 0.12, again: 1, own: 0.5 }; // own: share of the damage its builder takes, since drums stand on the builder's half

export interface Placed {
  id: number; kind: ObjKind; owner: number; x: number; y: number; z: number; rot: number;
  hp: number; max: number; until: number; phase: number; // ticks; 0 for never
}

export function brushesFor(o: Placed): Brush[] {
  const d = OBJECTS[o.kind], a = o.rot * 15 * DEG;
  const part = (lx: number, y0: number, y1: number, w: number) => boxBrush(o.x + Math.cos(a) * lx, o.y + (y0 + y1) / 2, o.z - Math.sin(a) * lx, w / 2, (y1 - y0) / 2, d.d / 2, a, d.mat, o.id);
  let out: Brush[];
  if (o.kind === 'slit') { const p = SLIT.post, e = d.w / 2 - p / 2; out = [part(0, 0, SLIT.y0, d.w), part(-e, SLIT.y0, SLIT.y1, p), part(e, SLIT.y0, SLIT.y1, p), part(0, SLIT.y1, d.h, d.w)]; }
  else if (o.kind === 'steps') out = [part(-(d.w - STEPS.lowW) / 2, 0, STEPS.low, STEPS.lowW), part(STEPS.lowW / 2, 0, d.h, d.w - STEPS.lowW)];
  else out = [part(0, 0, d.h, d.w)];
  if (o.phase) for (const b of out) b.off = true;
  return out;
}
