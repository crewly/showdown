// The practice yard: four lanes side by side. It is registered here and not in maps.ts, so it never
// shows up as an arena for real matches.
import { Draft, MAPS, type MapDef } from './maps.ts';

/** Where things are, so lessons do not repeat coordinates. x runs along the lanes, start at the low end. */
export const YARD = {
  id: 'yard',
  course: { z: -550, start: -840, wall: -192, beam: 70 }, // first steps: a wall to jump, a beam to crouch under
  hop: { z: -260, start: -840 }, // long and empty
  slide: { z: 20, start: -840, beams: [-350, 50, 450] },
  range: { z: 430, start: -500 },
  screen: { x: 158, z0: 110, z1: 330 }, // blocks the view in one part of the range
  ledge: { x0: 300, x1: 500, z: 590, h: 96 }, // too high for any jump
};

function yard(): MapDef {
  const d = new Draft(), hx = 900, hz = 640, Y = YARD;
  d.shell(hx, hz, 208); d.both = false;
  for (const z of [-460, -70, 100]) d.box(-hx, z, 790, z + 10, 0, 150);
  d.box(Y.course.wall - 8, -hz, Y.course.wall + 8, -460, 0, 42, 'concrete');
  d.box(Y.course.beam - 10, -hz, Y.course.beam + 10, -460, 62, 150, 'metal');
  for (const x of Y.slide.beams) d.box(x - 12, -60, x + 12, 100, 60, 150, 'metal');
  d.box(Y.screen.x - 8, Y.screen.z0, Y.screen.x + 8, Y.screen.z1, 0, 130, 'metal');
  d.box(Y.ledge.x0, 540, Y.ledge.x1, hz, 0, Y.ledge.h, 'concrete');
  return {
    id: Y.id, name: 'Practice yard', text: 'Lanes for running, shooting and trying things out.', hx, hz, brushes: d.brushes,
    spawns: [{ x: -780, z: Y.range.z, yaw: -Math.PI / 2 }, { x: 780, z: Y.range.z, yaw: Math.PI / 2 }],
    protect: [], critical: [{ x: 0, y: 0, z: Y.range.z }], zone: { x: 0, y: -60, z: Y.range.z }, // below the floor: no zone here
    open: true, // the lanes are narrow, and a refused wall would leave a beginner stuck
    look: { sun: 0xfff0d2, sky: 0x74b4d8, haze: 0xe6e3d6, floor: 0xc3b79d, wall: 0x5f8f9a, accent: 0xe0903a, prop: 0xefe6d2 },
  };
}
MAPS[YARD.id] = yard;
