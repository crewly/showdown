// The part of a player that both sides simulate. The client predicts it, the server decides it.
import { DT, HULL, MOVE, RULES } from './config.ts';
import { clamp, DEG, dirFrom } from './math.ts';
import { newTrace, type World } from './world.ts';
import { spreadOf, type WeaponId } from './weapons.ts';
import { fitted, SCOPE, STOCK, STOCK_FITS, type Fit, type Fits } from './attachments.ts';
import { GADGETS, GRAV_H, GRAV_R, type GadgetId } from './gadgets.ts';
import { CHARACTERS, type CharId } from './characters.ts';

export const B = {
  FWD: 1, BACK: 2, LEFT: 4, RIGHT: 8, JUMP: 16, CROUCH: 32, SPRINT: 64, FIRE: 128, ALT: 256, RELOAD: 512, G1: 1024, G2: 2048, ABILITY: 4096, WALK: 8192, ULT: 16384, LEANL: 32768, LEANR: 65536,
} as const;

export interface Cmd {
  s: number; // sequence number
  b: number; // buttons
  y: number; p: number; // where the player looks
  v: number; // server tick the player was seeing when this was made, for lag compensation
  w: number; // weapon slot asked for, -1 for none
}

export interface PState {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  yaw: number; pitch: number;
  ground: boolean; ducked: boolean; duck: number;
  slideT: number; slideCd: number; dashT: number; dashX: number; dashZ: number;
  sprint: boolean; prev: number; // buttons held last tick
  jumpBuf: number; step: number; padT: number;
  char: CharId; weapons: WeaponId[]; fits: Fit[]; slot: number; ammo: number[]; reserve: number[];
  next: number; reloadT: number; drawT: number; shot: number; settle: number;
  punchP: number; punchY: number; bloom: number; scope: number;
  gad: GadgetId[]; gadN: number[]; gadCd: number[]; abN: number; abCd: number;
  ult: number; ultT: number; // rounds charged, seconds left including the warning
  keep: number; // after a slide, the most speed a jump may carry on. 0 when it does not matter
  lean: number; // -1 fully left to 1 fully right
  sprintT: number; // 0: weapon ready, 1: fully lowered by sprinting
  landT: number; // seconds of heavy feet left after a jump
  vaultT: number; vaultY: number; vaultX: number; vaultZ: number; vaultD: number; // climbing: time left at most, height to reach, direction, distance left on top
  hp: number; alive: boolean;
}

export function newPlayer(char: CharId, primary: WeaponId, side: WeaponId, gad: GadgetId[], fit: Fits = STOCK_FITS): PState {
  const weapons: WeaponId[] = [primary, side, 'blade'], fits = [fit.primary, fit.side, STOCK], defs = weapons.map((w, i) => fitted(w, fits[i]));
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, ground: true, ducked: false, duck: 0,
    slideT: 0, slideCd: 0, dashT: 0, dashX: 0, dashZ: 0, sprint: false, prev: 0, jumpBuf: 0, step: 0, padT: 0,
    char, weapons, fits, slot: 0, ammo: defs.map((w) => w.mag), reserve: defs.map((w) => w.reserve),
    next: 0, reloadT: 0, drawT: 0, shot: 0, settle: 0, punchP: 0, punchY: 0, bloom: 0, scope: 0,
    gad: [...gad], gadN: gad.map((g) => GADGETS[g].charges), gadCd: [0, 0], abN: CHARACTERS[char].ability.charges, abCd: 0, ult: 0, ultT: 0, keep: 0, lean: 0, sprintT: 0, landT: 0, vaultT: 0, vaultY: 0, vaultX: 0, vaultZ: 0, vaultD: 0, hp: 100, alive: true,
  };
}
export const clonePlayer = (p: PState): PState => ({ ...p, weapons: [...p.weapons], fits: [...p.fits], ammo: [...p.ammo], reserve: [...p.reserve], gad: [...p.gad], gadN: [...p.gadN], gadCd: [...p.gadCd] });
/** Is the ultimate running, after its warning? */
export const ultOn = (p: PState) => p.ultT > 0 && p.ultT <= CHARACTERS[p.char].ultimate.time;
export const eyeOf = (p: PState) => p.y + HULL.eyeStand - (HULL.eyeStand - HULL.eyeDuck) * p.duck;
/** Where the player looks from, leaning included. The head's hit shape is centred on the same spot. */
export const eyePos = (p: PState) => ({ x: p.x + Math.cos(p.yaw) * p.lean * HULL.lean, y: eyeOf(p) - Math.abs(p.lean) * HULL.leanDrop, z: p.z - Math.sin(p.yaw) * p.lean * HULL.lean });
export const hullH = (p: PState) => (p.ducked ? HULL.duck : HULL.stand);
export const weaponOf = (p: PState) => fitted(p.weapons[p.slot], p.fits[p.slot]);
export const currentSpread = (p: PState) => spreadOf(weaponOf(p), Math.hypot(p.vx, p.vz), p.ground, p.duck, p.bloom, p.scope);

/** Things that bend movement: gravity wells and launch pads. */
export interface Field { k: 'gravity' | 'pad'; x: number; y: number; z: number; yaw: number }
export interface StepEnv {
  world: World; fields: Field[]; others: { x: number; y: number; z: number }[]; // everyone else who is alive
 
  armed: boolean; // weapons and gadgets allowed
  frozen: boolean; // may look but not move
}
export interface StepOut {
  shots: number; jumped: boolean; landed: number; stepped: boolean; slid: boolean; reloadStart: boolean; reloadShell: boolean; reloadDone: boolean;
  dry: boolean; drew: boolean; use: number; dashed: boolean; padded: boolean; vaulted: boolean;
}
export const newOut = (): StepOut => ({ shots: 0, jumped: false, landed: 0, stepped: false, slid: false, reloadStart: false, reloadShell: false, reloadDone: false, dry: false, drew: false, use: -1, dashed: false, padded: false, vaulted: false });

const tr = newTrace(), tr2 = newTrace();

/** Advances one player by one tick. Deterministic, so the client can replay it. */
export function stepPlayer(p: PState, c: Cmd, env: StepEnv, out: StepOut) {
  if (!p.alive) return;
  p.yaw = c.y; p.pitch = clamp(c.p, -1.55, 1.55);
  movePlayer(p, c.b, env, out);
  weaponStep(p, c, env, out);
  p.prev = c.b;
}

function movePlayer(p: PState, b: number, env: StepEnv, out: StepOut) {
  const w = env.world, M = MOVE;
  if (env.frozen) { p.vx = p.vy = p.vz = 0; return; }
  unstick(p, w);
  categorize(p, w);
  const def = weaponOf(p), mods = CHARACTERS[p.char].mods;
  p.slideCd = Math.max(0, p.slideCd - DT);
  p.padT = Math.max(0, p.padT - DT);
  p.landT = Math.max(0, p.landT - DT);
  if (p.vaultT > 0) { vaultStep(p, w); leanStep(p, w, 0); return; }

  // Fields
  let grav = M.gravity;
  for (const f of env.fields) {
    if (f.k === 'gravity') {
      if (Math.hypot(p.x - f.x, p.z - f.z) < GRAV_R && p.y > f.y - 40 && p.y < f.y + GRAV_H) grav = M.gravity * 0.28;
    } else if (p.padT <= 0 && p.ground && Math.abs(p.x - f.x) < 30 && Math.abs(p.z - f.z) < 30 && Math.abs(p.y - f.y) < 12) {
      p.vx = p.vx * 0.4 - Math.sin(f.yaw) * 330; p.vz = p.vz * 0.4 - Math.cos(f.yaw) * 330; p.vy = 430;
      p.ground = false; p.padT = 0.5; p.slideT = 0; out.padded = true;
    }
  }

  const speed = Math.hypot(p.vx, p.vz);
  const crouch = (b & B.CROUCH) !== 0, press = b & ~p.prev;

  // Slide: crouch while running
  if (press & B.CROUCH && p.ground && speed > M.slideMinSpeed && p.slideCd <= 0) {
    const s = Math.max(speed, M.slideBoost * (M.aiming ? def.speed : 1)) / speed;
    p.vx *= s; p.vz *= s;
    p.keep = Math.max(speed, M.maxSpeed * def.speed * M.sprintMul); // the slide's own push ends with the slide
    p.slideT = M.slideTime; p.slideCd = M.slideCooldown * (mods.slideCd ?? 1);
    out.slid = true;
  }
  if (p.slideT > 0) { p.slideT -= DT; if (!crouch || speed < 120) p.slideT = 0; }
  const leaning = M.lean ? (b & B.LEANR ? 1 : 0) - (b & B.LEANL ? 1 : 0) : 0;
  duckStep(p, w, crouch);

  // Wish direction
  let f = (b & B.FWD ? 1 : 0) - (b & B.BACK ? 1 : 0), r = (b & B.RIGHT ? 1 : 0) - (b & B.LEFT ? 1 : 0);
  const n = Math.hypot(f, r) || 1; f /= n; r /= n;
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  const wx = -sy * f + cy * r, wz = -cy * f - sy * r;
  let wish = f || r ? M.maxSpeed * def.speed : 0;
  const walk = (b & B.WALK) !== 0;
  p.sprint = (b & B.SPRINT) !== 0 && !walk && f > 0 && !(b & B.FIRE) && p.scope === 0 && !p.ducked;
  // Aiming, leaning and the moment after a shot keep the weapon up
  if (M.aiming && (b & B.ALT || leaning || p.settle < 0.22 || p.landT > 0)) p.sprint = false;
  if (M.sprintIn) p.sprintT = clamp(p.sprintT + (p.sprint && speed > 120 ? DT / M.sprintIn : -DT / Math.max(DT, (def.sprintOut ?? 0) * (mods.drawMul ?? 1))), 0, 1); else p.sprintT = 0;
  if (f < 0) wish *= M.backMul; else if (!f) wish *= M.sideMul;
  if (p.char === 'vex' && ultOn(p)) wish *= 1.12;
  if (p.sprint) wish *= M.sprintMul;
  if (p.duck > 0.3 && p.slideT <= 0) wish *= M.duckMul; else if (walk) wish *= M.walkMul;
  if (p.scope > 0) wish *= M.aiming ? 1 - (1 - (def.scopeSpeed ?? SCOPE.speed)) * p.scope : def.scopeSpeed ?? SCOPE.speed;
  if (leaning) wish *= M.leanMul;
  if (p.landT > 0) wish *= 0.7;

  // Dash
  if (p.dashT > 0) {
    p.dashT -= DT;
    p.vx = p.dashX * M.dashSpeed; p.vz = p.dashZ * M.dashSpeed; p.vy = Math.max(p.vy, 0);
    if (p.dashT <= 0) { p.vx *= 0.5; p.vz *= 0.5; }
  }

  // Jump. A press shortly before landing still counts.
  if (press & B.JUMP) p.jumpBuf = 0.06; else p.jumpBuf = Math.max(0, p.jumpBuf - DT);
  if (p.ground && p.jumpBuf > 0 && M.vaultHeight && startVault(p, w, f || r ? wx : -sy, f || r ? wz : -cy)) { p.jumpBuf = 0; out.vaulted = true; leanStep(p, w, 0); return; }
  if (p.ground && p.landT <= 0 && (p.jumpBuf > 0 || (M.autoBhop && b & B.JUMP))) {
    const s = Math.hypot(p.vx, p.vz), top = Math.min(M.bhopMaxSpeed, p.keep || Infinity);
    if (s > top && p.dashT <= 0) { p.vx *= top / s; p.vz *= top / s; }
    p.keep = 0;
    p.vy = M.jumpSpeed; p.ground = false; p.slideT = 0; p.jumpBuf = 0; out.jumped = true;
  }

  if (p.keep && p.slideT <= 0 && Math.hypot(p.vx, p.vz) <= p.keep) p.keep = 0;
  if (p.dashT <= 0) {
    if (p.ground) {
      friction(p, p.slideT > 0 ? M.slideFriction : M.friction, p.slideT > 0 ? 0 : M.stopSpeed);
      accelerate(p, wx, wz, wish, p.slideT > 0 ? 1.2 : M.accelerate, wish);
    } else if (M.airControl && p.padT <= 0) {
      const top = Math.max(Math.hypot(p.vx, p.vz), wish); accelerate(p, wx, wz, wish, M.airControl, wish);
      const s = Math.hypot(p.vx, p.vz); if (s > top) { p.vx *= top / s; p.vz *= top / s; }
    } else accelerate(p, wx, wz, wish, M.airAccelerate, Math.min(wish, M.airWishCap));
  }

  // Players push apart softly instead of blocking each other
  for (const o of env.others) if (Math.abs(o.y - p.y) < 60) {
    const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz);
    if (d < 30) { const k = (30 - d) * 12 / (d || 1); p.vx += (d ? dx : 1) * k * 0.2; p.vz += dz * k * 0.2; }
  }

  const wasGround = p.ground, fall = p.vy;
  if (p.ground) { p.vy = 0; walkMove(p, w); }
  else {
    p.vy -= grav * DT * 0.5;
    slideMove(p, w, DT);
    p.vy -= grav * DT * 0.5;
  }
  categorize(p, w);
  if (!wasGround && p.ground) { out.landed = -fall; p.step = 40; if (-fall > 180) p.landT = M.landTime; }
  leanStep(p, w, p.ground && p.slideT <= 0 && p.dashT <= 0 ? leaning : 0);
  if (p.ground && p.slideT <= 0) {
    p.step += Math.hypot(p.vx, p.vz) * DT;
    if (p.step > 78) { p.step = 0; out.stepped = !walk || Math.hypot(p.vx, p.vz) > 150; }
  }
}

function friction(p: PState, fr: number, stop: number) {
  const s = Math.hypot(p.vx, p.vz);
  if (s < 0.1) { p.vx = p.vz = 0; return; }
  const k = Math.max(0, s - Math.max(s, stop) * fr * DT) / s;
  p.vx *= k; p.vz *= k;
}
/** Source acceleration: add speed along the wish direction only until the projection reaches `cap`. */
function accelerate(p: PState, wx: number, wz: number, wish: number, accel: number, cap: number) {
  const add = cap - (p.vx * wx + p.vz * wz);
  if (add <= 0) return;
  const a = Math.min(add, accel * wish * DT);
  p.vx += wx * a; p.vz += wz * a;
}

function duckStep(p: PState, w: World, crouch: boolean) {
  const d = HULL.stand - HULL.duck;
  if (crouch && !p.ducked) {
    p.ducked = true;
    if (!p.ground) { p.y += d; p.duck = 1; } // legs pull up in the air, so a crouch-jump clears higher ledges
  } else if (!crouch && p.ducked) {
    if (p.ground) { if (w.free(p.x, p.y + 0.05, p.z)) p.ducked = false; }
    else {
      const t = w.trace(p.x, p.y, p.z, p.x, p.y - d, p.z, HULL.half, HULL.duck, tr);
      if (!t.solid && w.free(p.x, t.y + 0.05, p.z)) { p.y = t.y + 0.05; p.ducked = false; p.duck = 0; }
    }
  }
  p.duck = clamp(p.duck + (p.ducked ? 1 : -1) * DT / MOVE.duckTime, 0, 1);
}

/** Leans toward `want`, and never further than the head has room for. */
function leanStep(p: PState, w: World, want: number) {
  const k = DT / MOVE.leanTime; p.lean += clamp(want - p.lean, -k, k);
  if (!p.lean) return;
  const side = Math.sign(p.lean) * HULL.lean, y = eyeOf(p) - 9;
  p.lean = clamp(p.lean, -1, 1);
  const t = w.trace(p.x, y, p.z, p.x + Math.cos(p.yaw) * side, y, p.z - Math.sin(p.yaw) * side, 8, 16, tr);
  if (t.t < Math.abs(p.lean)) p.lean = Math.sign(p.lean) * t.t;
}

const CLIMB = 26; // how far onto the cover a climb carries
/** Climbs onto or over cover right ahead, if it is low enough and there is room on top. */
function startVault(p: PState, w: World, dx: number, dz: number): boolean {
  const h = HULL.duck, H = HULL.half, y0 = p.y + HULL.step + 1;
  const look = 14 + Math.max(0, p.vx * dx + p.vz * dz) * 0.11, hit = w.trace(p.x, y0, p.z, p.x + dx * look, y0, p.z + dz * look, H, h, tr).t; // running players press early
  if (hit >= 1) return false;
  const on = hit * look + CLIMB;
  const top = w.trace(p.x, p.y + 0.1, p.z, p.x, p.y + MOVE.vaultHeight + 1, p.z, H, h, tr).y;
  const x = p.x + dx * on, z = p.z + dz * on, over = w.trace(p.x, top, p.z, x, top, z, H, h, tr);
  if (over.t < 1 || over.solid) return false;
  const down = w.trace(x, top, z, x, y0, z, H, h, tr);
  if (down.t >= 1 || down.solid || down.ny < 0.7 || down.y - p.y <= HULL.step) return false;
  p.vaultY = down.y; p.vaultX = dx; p.vaultZ = dz; p.vaultD = on; p.vaultT = 0.9;
  p.ducked = true; p.ground = false; p.slideT = 0; p.sprint = false; p.sprintT = 1;
  return true;
}
/** Up, then forward. It uses the same collision as walking, so a climb can never end inside something. */
function vaultStep(p: PState, w: World) {
  p.vaultT -= DT; p.duck = Math.min(1, p.duck + DT / MOVE.duckTime); p.sprintT = 1;
  const rise = p.vaultY + 0.5 - p.y, s = rise > 0.1 ? 130 : 190;
  p.vx = p.vaultX * s; p.vz = p.vaultZ * s; p.vy = clamp(rise / DT, 0, MOVE.vaultSpeed);
  const x = p.x, z = p.z; slideMove(p, w, DT);
  p.vaultD -= (p.x - x) * p.vaultX + (p.z - z) * p.vaultZ;
  if (p.vaultD <= 0 || p.vaultT <= 0) { p.vaultT = 0; p.vy = 0; p.jumpBuf = 0; }
}

function categorize(p: PState, w: World) {
  if (p.vy > 140) { p.ground = false; return; }
  const t = w.trace(p.x, p.y, p.z, p.x, p.y - 2, p.z, HULL.half, hullH(p), tr);
  if (t.t < 1 && !t.solid && t.ny >= 0.7) { p.ground = true; p.y = t.y; if (p.vy < 0) p.vy = 0; }
  else if (!t.solid) p.ground = false;
}

const planes = new Float64Array(15);
function slideMove(p: PState, w: World, time: number): boolean {
  let left = time, np = 0, blocked = false;
  const px = p.vx, py = p.vy, pz = p.vz, h = hullH(p);
  for (let bump = 0; bump < 4 && left > 0; bump++) {
    if (!p.vx && !p.vy && !p.vz) break;
    const t = w.trace(p.x, p.y, p.z, p.x + p.vx * left, p.y + p.vy * left, p.z + p.vz * left, HULL.half, h, tr);
    if (t.solid) { p.vy = Math.min(p.vy, 0); return true; }
    p.x = t.x; p.y = t.y; p.z = t.z;
    if (t.t >= 1) break;
    blocked = true;
    left -= left * t.t;
    if (np >= 5) { p.vx = p.vy = p.vz = 0; break; }
    planes[np * 3] = t.nx; planes[np * 3 + 1] = t.ny; planes[np * 3 + 2] = t.nz; np++;
    // Find a velocity that does not run into any plane touched so far
    let i = 0;
    const vx = p.vx, vy = p.vy, vz = p.vz;
    for (; i < np; i++) {
      const a = planes[i * 3], b = planes[i * 3 + 1], c = planes[i * 3 + 2];
      const k = (vx * a + vy * b + vz * c) * 1.001;
      p.vx = vx - a * k; p.vy = vy - b * k; p.vz = vz - c * k;
      let j = 0;
      for (; j < np; j++) if (j !== i && p.vx * planes[j * 3] + p.vy * planes[j * 3 + 1] + p.vz * planes[j * 3 + 2] < -0.01) break;
      if (j === np) break;
    }
    if (i === np) {
      if (np !== 2) { p.vx = p.vy = p.vz = 0; break; }
      let cx = planes[1] * planes[5] - planes[2] * planes[4], cy = planes[2] * planes[3] - planes[0] * planes[5], cz = planes[0] * planes[4] - planes[1] * planes[3];
      const l = Math.hypot(cx, cy, cz) || 1; cx /= l; cy /= l; cz /= l;
      const d = cx * vx + cy * vy + cz * vz;
      p.vx = cx * d; p.vy = cy * d; p.vz = cz * d;
    }
    if (p.vx * px + p.vy * py + p.vz * pz <= 0) { p.vx = p.vz = 0; p.vy = Math.min(0, p.vy); break; }
  }
  return blocked;
}

/** Walking: try along the ground, then try again from a step up, and keep whichever got further. */
function walkMove(p: PState, w: World) {
  const h = hullH(p), x0 = p.x, y0 = p.y, z0 = p.z, vx0 = p.vx, vz0 = p.vz;
  if (slideMove(p, w, DT)) {
    const x1 = p.x, y1 = p.y, z1 = p.z, vx1 = p.vx, vy1 = p.vy, vz1 = p.vz;
    const up = w.trace(x0, y0, z0, x0, y0 + HULL.step, z0, HULL.half, h, tr2);
    p.x = x0; p.y = up.y; p.z = z0; p.vx = vx0; p.vy = 0; p.vz = vz0;
    slideMove(p, w, DT);
    const dn = w.trace(p.x, p.y, p.z, p.x, p.y - HULL.step - 0.1, p.z, HULL.half, h, tr2);
    const far = (p.x - x0) ** 2 + (p.z - z0) ** 2;
    if (dn.t < 1 && dn.ny >= 0.7 && !dn.solid && far > (x1 - x0) ** 2 + (z1 - z0) ** 2 + 1e-4) p.y = dn.y;
    else { p.x = x1; p.y = y1; p.z = z1; p.vx = vx1; p.vy = vy1; p.vz = vz1; }
  }
  // Stay glued to ramps and stairs going down
  const t = w.trace(p.x, p.y, p.z, p.x, p.y - HULL.step, p.z, HULL.half, h, tr2);
  if (t.t < 1 && !t.solid && t.ny >= 0.7) p.y = t.y;
  p.vy = 0;
}

/** If something ended up overlapping the player, slide them out along the shortest free way. */
function unstick(p: PState, w: World) {
  const h = hullH(p);
  if (w.free(p.x, p.y, p.z, HULL.half, h)) return;
  for (let r = 0.1; r < 80; r = r < 1 ? r * 3 : r + 3) {
    if (w.free(p.x, p.y + r, p.z, HULL.half, h) && r < 20) { p.y += r; return; }
    for (let a = 0; a < 16; a++) {
      const x = p.x + Math.cos(a * Math.PI / 8) * r, z = p.z + Math.sin(a * Math.PI / 8) * r;
      if (w.free(x, p.y + 0.1, z, HULL.half, h)) { p.x = x; p.y += 0.1; p.z = z; return; }
    }
  }
}

function weaponStep(p: PState, c: Cmd, env: StepEnv, out: StepOut) {
  const w = weaponOf(p), press = c.b & ~p.prev, release = p.prev & ~c.b;
  const char = CHARACTERS[p.char];
  p.drawT = Math.max(0, p.drawT - DT);
  p.next -= DT;
  p.settle += DT;
  // Kick settles once the trigger rests
  if (p.settle > w.interval * 1.15 || !w.auto) {
    const k = Math.exp(-w.recoilReturn * DT);
    p.punchP *= k; p.punchY *= k;
  }
  if (p.settle > w.interval + 0.18) p.shot = Math.max(0, p.shot - 28 * DT);
  p.bloom = Math.max(0, p.bloom - w.bloomDecay * DT * (p.settle > w.interval ? 1 : 0.15));
  for (let i = 0; i < 2; i++) p.gadCd[i] = Math.max(0, p.gadCd[i] - DT);
  if (p.abN < char.ability.charges) { p.abCd -= DT; if (p.abCd <= 0) { p.abN++; p.abCd = char.ability.cooldown; } } else p.abCd = char.ability.cooldown;
  p.ultT = Math.max(0, p.ultT - DT);
  if (p.char === 'vex' && ultOn(p)) p.abCd = Math.min(p.abCd, 1.3);
  if (!env.armed) { p.scope = 0; return; }

  if (c.w >= 0 && c.w < 3 && c.w !== p.slot) {
    p.slot = c.w; p.drawT = fitted(p.weapons[c.w], p.fits[c.w]).draw * (char.mods.drawMul ?? 1);
    p.reloadT = 0; p.scope = 0; p.shot = 0; p.bloom = 0; p.next = 0; p.punchP = p.punchY = 0; out.drew = true;
    return;
  }
  const s = p.slot;

  // Abilities and gadgets fire on release, so holding the key shows a preview
  if (release & B.G1 && p.gadN[0] > 0 && p.gadCd[0] <= 0) out.use = 0;
  else if (release & B.G2 && p.gadN[1] > 0 && p.gadCd[1] <= 0) out.use = 1;
  if (press & B.ULT && p.ult >= RULES.ultRounds) { p.ult = 0; p.ultT = RULES.ultWarn + char.ultimate.time; out.use = 3; }
  if (char.ability.id === 'dash') {
    if (press & B.ABILITY && p.abN > 0) {
      let f = (c.b & B.FWD ? 1 : 0) - (c.b & B.BACK ? 1 : 0); const r = (c.b & B.RIGHT ? 1 : 0) - (c.b & B.LEFT ? 1 : 0);
      if (!f && !r) f = 1;
      const n = Math.hypot(f, r), sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
      p.dashX = (-sy * f + cy * r) / n; p.dashZ = (-cy * f - sy * r) / n; p.dashT = MOVE.dashTime; p.abN--; out.dashed = true;
    }
  } else if (release & B.ABILITY) out.use = 2;

  // Scope
  if (w.zoom) {
    const want = (c.b & B.ALT) !== 0 && p.drawT <= 0 && p.reloadT <= 0 && (w.holdScope || p.next < w.interval - 0.2) && p.ground && (!MOVE.aiming || (p.sprintT <= 0 && p.vaultT <= 0 && p.slideT <= 0));
    p.scope = clamp(p.scope + (want ? DT / (w.scopeIn ?? SCOPE.time) : -DT / 0.08), 0, 1);
  } else p.scope = 0;

  // Reload
  const canLoad = w.mag > 0 && p.ammo[s] < w.mag && p.reserve[s] > 0;
  if (p.reloadT > 0) {
    if (w.shellReload && press & B.FIRE && p.ammo[s] > 0) p.reloadT = 0;
    else {
      p.reloadT -= DT;
      if (p.reloadT <= 0) {
        const n = w.shellReload ? 1 : Math.min(w.mag - p.ammo[s], p.reserve[s]);
        p.ammo[s] += n; p.reserve[s] -= n;
        if (w.shellReload) { out.reloadShell = true; p.reloadT = p.ammo[s] < w.mag && p.reserve[s] > 0 ? w.reload : 0; if (!p.reloadT) out.reloadDone = true; }
        else { p.reloadT = 0; out.reloadDone = true; }
      }
    }
  } else if (canLoad && p.drawT <= 0 && p.next <= 0.05 && (press & B.RELOAD || p.ammo[s] === 0)) { p.reloadT = w.reload; out.reloadStart = true; p.shot = 0; }

  // Trigger
  const trig = w.auto ? c.b & B.FIRE : press & B.FIRE;
  // A click that comes slightly early on a semi-auto is kept until the weapon is ready
  const low = s < 2 && (p.sprintT > 0 || p.vaultT > 0); // the weapon is still coming up
  if (press & B.FIRE && ((!w.auto && p.next > 0 && p.next < 0.12) || (low && p.vaultT <= 0))) p.settle = -1;
  const queued = p.settle < 0 && p.next <= 0;
  if ((trig || queued) && !low && p.next <= 0 && p.drawT <= 0 && p.reloadT <= 0) {
    if (w.mag > 0 && p.ammo[s] <= 0) { out.dry = !!(press & B.FIRE); p.settle = Math.max(p.settle, 1); return; }
    if (w.mag > 0) p.ammo[s]--;
    p.next = Math.max(p.next, -DT) + w.interval;
    out.shots = 1;
  }
}

/** Direction of the shot being fired now, before spread. Call before applyKick. */
export function shotDir(p: PState, ang: number, rad: number, o = { x: 0, y: 0, z: 0 }) {
  dirFrom(p.yaw + p.punchY, clamp(p.pitch + p.punchP, -1.55, 1.55), o);
  if (rad > 0) {
    const cy = Math.cos(p.yaw + p.punchY), sy = Math.sin(p.yaw + p.punchY), sp = Math.sin(p.pitch + p.punchP), cp = Math.cos(p.pitch + p.punchP);
    const a = Math.cos(ang) * Math.tan(rad), b = Math.sin(ang) * Math.tan(rad);
    o.x += cy * a + sy * sp * b; o.y += cp * b; o.z += -sy * a + cy * sp * b;
    const l = Math.hypot(o.x, o.y, o.z); o.x /= l; o.y /= l; o.z /= l;
  }
  return o;
}
/** The kick a shot adds. jitter values are -1..1 and must match on both sides, so they come from the sequence number. */
export function applyKick(p: PState, seq: number) {
  const w = weaponOf(p), i = Math.floor(p.shot), n = w.recoil.length;
  const k = w.recoil[i < n ? i : n - 1 - ((i - n) % Math.min(8, n))];
  const h1 = Math.sin(seq * 127.1) * 43758.5, h2 = Math.sin(seq * 311.7) * 24634.6;
  const j1 = (h1 - Math.floor(h1)) * 2 - 1, j2 = (h2 - Math.floor(h2)) * 2 - 1;
  const calm = 1 - 0.2 * p.duck;
  p.punchP += (k[0] + j1 * w.recoilJitter * 0.5) * DEG * calm;
  p.punchY -= (k[1] + j2 * w.recoilJitter) * DEG * calm;
  p.bloom = Math.min(w.bloomMax, p.bloom + w.bloom);
  p.shot = i + 1; p.settle = 0;
}
