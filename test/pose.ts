// The figure on screen has to stand where the shots land. Compares the drawn body with the hit shapes in every pose.
import assert from 'node:assert/strict';
import * as T from 'three';
import { buildBody, type BodyState } from '../client/models.ts';
import { CHAR_IDS } from '../shared/characters.ts';
import { bodyShape, hitBody } from '../shared/hit.ts';
import { WEAPONS, type WeaponId } from '../shared/weapons.ts';

const stand: BodyState = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, duck: 0, ground: true, slide: false, dead: 0, fallX: 1, fallZ: 0 };
const POSES: Record<string, Partial<BodyState>> = {
  stand: {}, run: { vz: -300 }, back: { vz: 250 }, strafe: { vx: 250 }, crouch: { duck: 1 }, halfCrouch: { duck: 0.5 }, crouchWalk: { duck: 1, vz: -100 }, slide: { duck: 1, slide: true, vz: -365 },
  jump: { ground: false, vz: -300 }, crouchJump: { ground: false, duck: 1, vz: -300 }, lookUp: { pitch: 1.2 }, lookDown: { pitch: -1.2 }, crouchLookDown: { duck: 1, pitch: -1.2 }, turned: { yaw: 2.4 }, sprint: { vz: -300, sprintT: 1 }, climb: { duck: 1, ground: false, vault: true, sprintT: 1 }, aim: { scope: 1 },
  leanLeft: { lean: -1 }, leanRight: { lean: 1 }, halfLean: { lean: 0.5 }, crouchLeanLeft: { duck: 1, lean: -1 }, crouchLeanRight: { duck: 1, lean: 1 }, leanWalk: { lean: 1, vx: 120, vz: -80 }, leanTurned: { lean: 1, yaw: 2.4 }, leanLookDown: { lean: -1, pitch: -1.2 },
};
const V = new T.Vector3(), up = { x: 0, y: 0, z: 0, duck: 0 };
let worst = { d: 0, at: '' }, low = { share: 1, at: '' };
for (const id of CHAR_IDS) for (const w of id === 'vex' ? (Object.keys(WEAPONS) as WeaponId[]) : ['carbine' as WeaponId]) {
  const b = buildBody(id, null, w), torso = b.root.children[0].children[0] as T.Object3D, head = torso.children.find((o) => (o as T.Group).isGroup && Math.abs(o.position.y - 30) < 0.01)!;
  // One death first: nothing of the fall may be left when the next round starts
  for (let i = 0; i < 60; i++) b.update(1 / 60, { ...stand, dead: i / 60 });
  for (const [name, p] of Object.entries(POSES)) {
    const s = { ...stand, ...p }, h = bodyShape(s.duck, s.lean), hx = Math.cos(s.yaw) * h.side, hz = -Math.sin(s.yaw) * h.side; for (let i = 0; i < 90; i++) { b.update(1 / 60, s); b.root.updateMatrixWorld(true);
      if (i < 40) continue; head.getWorldPosition(V); const d = Math.hypot(V.x - hx, V.y - h.headY, V.z - hz); if (d > worst.d) worst = { d, at: `${id} ${w} ${name}` }; }
    assert.ok(Math.abs(b.root.rotation.x) + Math.abs(b.root.rotation.z) < 1e-6, `${id} ${name} is tilted`);
    // Aim at drawn trunk and head surfaces from the front, the side and behind: most of what can be seen must count
    let seen = 0, hit = 0; const solid: T.Object3D[] = []; torso.traverse((o) => { if ((o as T.Mesh).isMesh && (o.parent === torso || o.parent === head)) solid.push(o); }); const ray = new T.Raycaster();
    for (const a of [0, 1.57, 3.14, 4.71]) for (let x = -28; x <= 28; x += 2) for (let y = 2; y < 76; y += 3) {
      const o = new T.Vector3(Math.sin(a) * 300 + Math.cos(a) * x, y, Math.cos(a) * 300 - Math.sin(a) * x), dir = new T.Vector3(-Math.sin(a), 0, -Math.cos(a)); ray.set(o, dir);
      if (ray.intersectObjects(solid, false).length) { seen++; if (hitBody(o, dir, { ...up, duck: s.duck, lean: s.lean, yaw: s.yaw }).t < Infinity) hit++; }
    }
    if (hit / seen < low.share) low = { share: hit / seen, at: `${id} ${w} ${name}` };
  }
  b.dispose();
}
console.log(`     head at most ${worst.d.toFixed(1)} units off (${worst.at}), at least ${Math.round(low.share * 100)}% of the drawn trunk and head can be hit (${low.at})`);
assert.ok(worst.d < 5, 'the drawn head left its hit shape'); assert.ok(low.share > 0.8, 'the drawn body left its hit shape');
console.log('ok   the drawn body matches the hit shapes in every pose, also after a death');
