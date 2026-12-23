// Every number that shapes how the game feels lives here, except the weapons. MOVE can be edited live from the tuning panel.
export const TICK = 64;
export const DT = 1 / TICK;

// Distances are in Source units (1 unit is about 1 inch; a player is 72 tall). lean: how far a full lean moves the head.
export const HULL = { half: 16, stand: 72, duck: 54, eyeStand: 64, eyeDuck: 46, step: 18, lean: 15, leanDrop: 3 };

/** Heavy boots: you go where you push, jumping gains nothing, and the weapon has to come up before it fires. */
const GROUNDED = {
  aiming: 1, // 1: every gun aims down its sights and hip fire is loose. 0: the weapons of the arena feel
  maxSpeed: 225, // ground speed with the blade out; weapons scale it
  accelerate: 9, // ground acceleration
  friction: 7.5,
  stopSpeed: 90, // friction treats slower movement as at least this fast, which gives crisp stops
  sideMul: 0.9, // sideways and backwards are slower than forwards
  backMul: 0.8,
  airControl: 1.6, // steering in the air. It never adds speed. 0 switches to the air-strafing rules below
  airAccelerate: 40,
  airWishCap: 30, // the Source rule that makes air-strafing work: only 30 u/s may be added along the wish direction
  gravity: 800,
  jumpSpeed: 262, // about 43 units high
  landTime: 0.32, // after a jump: slow feet, and no second jump
  sprintMul: 1.42,
  sprintIn: 0.18, // seconds until the weapon is fully lowered. Raising it again is set per weapon
  walkMul: 0.5, // the quiet walk: no footsteps
  duckMul: 0.48,
  duckTime: 0.17,
  slideMinSpeed: 235,
  slideBoost: 395, // with the blade out; weapons scale it
  slideTime: 0.62,
  slideFriction: 1.15,
  slideCooldown: 1.6,
  lean: 1, // 1: Q and E lean around corners
  leanTime: 0.2, // seconds to lean fully, or to come back
  leanMul: 0.72, // speed kept while leaning
  vaultHeight: 56, // highest cover to climb over. 0 switches climbing off
  vaultSpeed: 185,
  bhopMaxSpeed: 330, // speed kept through a landing jump is limited to this
  autoBhop: 0, // 1: holding jump hops again on landing. 0: needs a fresh press
  dashSpeed: 640,
  dashTime: 0.17,
};
export type MoveConfig = typeof GROUNDED;
/** The first version of the game: momentum, bunny hops and air-strafing. Kept to compare, in matches against bots. */
const ARENA_MOVE: MoveConfig = {
  ...GROUNDED, aiming: 0, vaultHeight: 0, lean: 0, airControl: 0, sideMul: 1, backMul: 1, landTime: 0, duckTime: 0.11, sprintIn: 0,
  maxSpeed: 250, // ground speed with the blade out; weapons scale it
  accelerate: 7, // ground acceleration
  friction: 5.6,
  stopSpeed: 90, // friction treats slower movement as at least this fast, which gives crisp stops
  airAccelerate: 40,
  airWishCap: 30, // the Source rule that makes air-strafing work: only 30 u/s may be added along the wish direction
  gravity: 800,
  jumpSpeed: 302, // about 57 units high
  sprintMul: 1.2,
  walkMul: 0.52, // the quiet walk: no footsteps
  duckMul: 0.4,
  slideMinSpeed: 235,
  slideBoost: 365,
  slideTime: 0.62,
  slideFriction: 0.7,
  slideCooldown: 1.3,
  bhopMaxSpeed: 400, // speed kept through a landing jump is limited to this
  autoBhop: 1, // 1: holding jump hops again on landing. 0: needs a fresh press
  dashSpeed: 640,
  dashTime: 0.17,
};
export const FEELS = { grounded: GROUNDED as MoveConfig, arena: ARENA_MOVE }; export type Feel = keyof typeof FEELS;
/** What the match runs on right now. Change it through applyMove in attachments.ts, so the weapons follow. */
export const MOVE: MoveConfig = { ...GROUNDED };

export const RULES = {
  buildTime: 30,
  liveCountdown: 3,
  roundTime: 100,
  zoneOpensAt: 50, // seconds left when the capture zone switches on
  zoneHold: 5,
  zoneRadius: 96,
  roundEndTime: 4.5,
  overtimeDrain: 6, // hp per second outside the zone after time runs out
  budget: 600, // what a player's standing pieces may cost together. Not new money every time: a piece taken back is refunded in full
  behindBonus: 150, // for whoever has won fewer rounds
  maxObjects: 5, // per player. Whoever has won fewer rounds may keep one more
  revealTime: 2.5, // after building, both players see the finished arena from above for this long before the countdown
  ultRounds: 3, // rounds played before an ultimate is ready, win or lose
  ultWarn: 0.8, // seconds between the loud warning and the effect
  reach: 300, // how far away a gadget may put something. Building has no such limit
  playerClearance: 14, // free space kept around a player's hull when something is placed
  maxRewind: 0.25, // seconds of lag compensation
};

/** Matches are two teams of 1 to 5. A bigger team shares about the same cover: fewer pieces and less budget for each player. */
export const MAX_TEAM = 5;
export function shareOf(size: number) {
  return size <= 1 ? { budget: RULES.budget, pieces: RULES.maxObjects } : size === 2 ? { budget: 450, pieces: 3 } : { budget: 300, pieces: 2 };
}
/** How many players of a team that is behind get the extra budget and the extra piece. */
export const helped = (size: number) => Math.min(size, 2);
export type Sizes = [number, number];
export function validSizes(v: unknown): Sizes {
  const ok = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_TEAM;
  return Array.isArray(v) && v.length === 2 && v.every(ok) ? [v[0], v[1]] : [1, 1];
}

/** Most rounds a match can last. First to 8 means at most 15. */
export const MATCH_LENGTHS = [5, 9, 15, 25, 31], DEFAULT_LENGTH = 15;
/** Building comes before round 1 and then every so many rounds: with 2, before rounds 1, 3, 5 and so on. */
export const BUILD_EVERY = [1, 2, 3, 4], DEFAULT_BUILD = 2;
