/**
 * The deep-sea cast. Every animal is a body plus a behaviour engine.
 *
 *   body  — a side-view shape function f(s, w) → skin / fin / eye / glow, where s runs
 *           nose (0) → tail (1) and w is height above the body axis, both in body
 *           lengths; or, for the small seabed animals, a hand-drawn ASCII sprite.
 *   think — a small state machine built from how the real animal is known to behave.
 *           It sets a desired velocity (dvx, dvy) and pose channels; integrate()
 *           does the physics, turning (with foreshortening) and pitching.
 *
 * The state string doubles as the hover label, so it reads as plain English.
 */
import { angleDiff, clamp, hash3, inTriangle as tri, ouStep, rand, randInt, TAU } from "./math";
import type { Fish, World } from "./world";

export type Kind =
  | "sperm" | "humpback" | "orca" | "dolphin" | "white" | "hammer" | "sword" | "manta"
  | "turtle" | "squid" | "octopus" | "jelly" | "moray" | "angler" | "seahorse" | "crab"
  // Open ocean only (they never appear in the tank):
  | "puffer" | "starfish" | "lobster" | "nautilus" | "stingray";

export const F_BODY = 1, F_EDGE = 2, F_FIN = 3, F_EYE = 4, F_MARK = 5, F_PALE = 6, F_GLOW = 7, F_MOUTH = 8, F_SPRITE = 9;

const HALF_PI = Math.PI / 2;

export interface Creature {
  id: number;
  kind: Kind;
  alive: boolean;
  respawnAt: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Desired velocity, set by think(); integrate() eases toward it at `accel` per second. */
  dvx: number;
  dvy: number;
  accel: number;
  L: number;
  /** Intended horizontal travel direction. */
  dir: 1 | -1;
  /** −1 facing left … 1 facing right; passes through 0 while turning, which foreshortens the body. */
  face: number;
  /**
   * Yaw in the depth plane: 0 = facing right, π = facing left, π/2 = nose toward the viewer.
   * face = cos(yaw). A side-view U-turn is a yaw turn, so horizontal speed follows cos(yaw).
   */
  yaw: number;
  /** Forward swimming speed along the body's horizontal axis (px/s); slightly negative = sculling backwards. */
  u: number;
  /** Swimming effort (≈0.1 gliding … 1 cruising … 1.6 sprinting): scales tail-beat amplitude, rate and thrust. */
  effort: number;
  /** Rate of change of `wander` (smooth Ornstein–Uhlenbeck drift). */
  wanderV: number;
  /** Smoothed spine curvature × body length; bends the body along its climb/dive arc. */
  bendK: number;
  /**
   * Direction of travel in the screen plane (rad, 0 = right, π/2 = up). Free swimmers turn
   * round by sweeping this through vertical: nose up and over (or down and under) in a
   * visible arc, the way a fish seen from the side turns, instead of shrinking nose-on.
   */
  heading: number;
  /** Sideways (vertical) drift from fins and buoyancy, on top of swimming along the heading (px/s). */
  heave: number;
  /** Height squash while the body passes through vertical mid-turn (the roll that keeps it upright). */
  roll: number;
  /** Committed rotation direction of the current turn (+1 counter-clockwise, −1 clockwise, 0 none). */
  turnDir: number;
  /** How long a (weak) wish to reverse has persisted; animals commit to a turn, they don't dither. */
  turnHold: number;
  /** Filtered wish (px/s): the behaviour's dvx/dvy through a critically damped spring, so switches ease in. */
  wx: number;
  wy: number;
  /** Spring velocity of the filtered wish. */
  iwx: number;
  iwy: number;
  /** Set by flee() and fast attacks: the wish bypasses the filter and the muscles answer at once. */
  urgent: boolean;
  /** Thrust (px/s²) along the body: builds up with a muscle lag, fights quadratic drag. */
  T: number;
  /** Pectoral-fin braking 0…1: raises drag (and, later, spreads the fins). */
  brake: number;
  /** Coasting phase of stroke-and-glide (no tail beat). */
  gliding: boolean;
  /** Recent head positions (x, y pairs, newest at trailI) so followers can trace the same path. */
  trail: Float32Array;
  trailI: number;
  trailN: number;
  trailAcc: number;
  /** Virtual depth of the head (toward the viewer +), only meaningful relative to the spine. */
  z: number;
  /** Vertical swim angle (rad, nose up +) for spine swimmers. */
  theta: number;
  /** Yaw in the depth plane for spine swimmers: 0 = right, π = left, ±π/2 = toward / away from the viewer. */
  psi: number;
  /** Committed yaw direction of a turn round (+1 / −1), 0 when not turning round. */
  yawDir: number;
  /** Facing the current turn round is heading for (+1 right / −1 left). */
  yawGoal: number;
  /** Number of turns made: alternates passing in front of / behind the tail. */
  turns: number;
  /** Spine nodes x, y, z (head first) for spine swimmers; empty until first stepped. */
  chain: Float32Array;
  /** Soft-body state of species that keep one (jellyfish bell + tentacles); see jellyStep(). */
  soft: Float32Array;
  faceWant: number;
  faceLock: boolean;
  /** Nose-up angle, radians. */
  pitch: number;
  pitchLock: boolean;
  /** Swims tail-first (a squid creeping up on prey arms-first). */
  reverse: boolean;
  phase: number;
  /** 0.5 far / dim → 1 near / bright. */
  depth: number;
  wander: number;
  state: string;
  stateT: number;
  timer: number;
  hunger: number;
  target: Fish | Creature | null;
  tx: number;
  ty: number;
  slot: number;
  /** Pod mode (leaders only) and time in it. */
  mode: number;
  modeT: number;
  /** Pose channels, per species: jaw / tentacles / extension (open), pulse / air / bite (aux). */
  open: number;
  aux: number;
  camo: number;
  homeX: number;
  homeY: number;
  home: number;
  /** Out of the water (a leap): only gravity acts until it falls back in. */
  /** Put in by the user (ocean placement mode); kept out of the species counts. */
  placed: boolean;
  airborne: boolean;
  /** Ocean mode: the layer depth it settles back to (-1 until first set). */
  zHome: number;
  /** Time spent airborne (s). */
  airT: number;
  /** Seconds until this animal may leap again. */
  breachCd: number;
  /** > 0: about to follow the leader's leap after this many seconds; −1: swimming up to leap. */
  breachIn: number;
}

export interface Shape {
  flag: number;
  shade: number;
}

/**
 * Body wave of a swimmer, in body coordinates (s: 0 nose → 1 tail, w: up).
 * - `lateral`: sharks and bony fish beat side to side. From the side that sweep is mostly
 *   toward / away from the viewer, so it shows as a travelling light-and-shade wave on the
 *   flank, the tail fin foreshortening mid-stroke, and a slight vertical wave (seen from a
 *   little above). A high `hinge` gives the stiff, tail-only stroke of tunas and swordfish.
 * - `fluke`: whales and dolphins beat their horizontal flukes up and down: fully visible.
 */
export interface Gait {
  mode: "lateral" | "fluke";
  /** Tail-tip amplitude in body lengths at full effort. */
  amp: number;
  /** Where along the body the wave starts (0 nose … 1 tail). */
  hinge: number;
  /** Phase lag nose → tail (rad per body length): ~2π × waves on the body. */
  wave: number;
}

/**
 * Thrust–drag parameters, in screen px/s at the current scene pace and seconds of real time
 * (divided by TEMPO). Drag k·u|u| is set so that, after the tail stops at cruising speed, speed
 * halves in `tHalf`; maximum thrust equals drag at `burst`. Size → weight comes from tHalf/tauM
 * (whales coast for many seconds, a dolphin stops in one), not from a separate mass fudge.
 */
export interface SwimParams {
  cruise: number;
  burst: number;
  tHalf: number;
  /** Muscle lag: how long thrust takes to build (the wind-up before a start). */
  tauM: number;
  /** Stroke-and-glide direction: negatively buoyant sharks coast on descents, positively buoyant sperm whales on ascents. */
  glide?: "down" | "up";
  /** Thrust ripple per stroke (two pushes per tail-beat cycle). */
  ripple: number;
}

/**
 * A spine of n nodes following the head along its own path (rope constraint), with joint
 * limits and straightening stiffness that run from a stiff head to a supple tail. Nodes live
 * in x, y, z (z = depth, only used for turning round): a U-turn is a yaw toward or away from
 * the viewer, so the head foreshortens and flips first and the body follows segment by segment.
 */
export interface SpineParams {
  n: number;
  /** Joint limits (rad) at head, middle, tail. */
  maxBend: [number, number, number];
  /** Straightening rate (1/s) at head and tail. */
  stiff: [number, number];
  /** Turning circle radius in body lengths. */
  radius: number;
}

export interface Def {
  name: string;
  count: number;
  /** Body length in px from the shorter screen side; sprites return their width in cells. */
  size: (m: number) => number;
  depth: [number, number];
  maxPitch: number;
  /** How fast the facing flips (1/s); the body foreshortens mid-turn. */
  turn: number;
  /** Swim-cycle rate: base + per px/s of speed. */
  beat: [number, number];
  /** How the body swims (drawn by the renderer); none = the shape animates itself. */
  gait?: Gait;
  /** Nose-up trim when slow (rad): negatively buoyant sharks tilt up to make lift. */
  trim?: number;
  /** Thrust–drag swimming (tail / fluke / flipper strokers); see stepThrust(). */
  swim?: SwimParams;
  /** 2.5D follow-the-leader spine: the body traces the head's path and turns round by yawing. */
  spine?: SpineParams;
  /** Fish keep fear·L + 40 px away; 0 = harmless. */
  fear: number;
  /** Bounding box in body coordinates: s from, s to, |w| max. */
  ext: [number, number, number];
  /** Skin colour at full light. */
  tint: [number, number, number];
  pale?: [number, number, number];
  glow?: [number, number, number][];
  /** Lives on the seabed; no automatic floor clamp. */
  seabed?: boolean;
  /** Only in the open ocean: the tank keeps its original cast. */
  oceanOnly?: boolean;
  spawn: (c: Creature, w: World, i: number) => void;
  think: (c: Creature, w: World, dt: number) => void;
  shape?: (s: number, w: number, c: Creature, t: number, out: Shape) => boolean;
  sprite?: (c: Creature, t: number) => string[];
  /**
   * HD-mode model for a sprite creature (the sprite stays for glyph mode). Local frame in
   * body lengths: u forward (toward the face), v up, origin at the sprite centre.
   */
  hd?: (u: number, v: number, c: Creature, t: number, out: Shape) => boolean;
  /** HD: where the creature's light (e.g. the anglerfish's lure) blooms, in the same frame. */
  hdGlow?: [number, number];
  colors?: Record<string, [number, number, number]>;
}

export function makeCreature(kind: Kind, id: number, slot: number): Creature {
  return {
    id, kind, alive: true, respawnAt: 0, x: 0, y: 0, vx: 0, vy: 0, dvx: 0, dvy: 0, accel: 1,
    L: 100, dir: 1, face: 1, yaw: 0, u: 0, effort: 0.6, wanderV: 0, bendK: 0, heading: 0, heave: 0, roll: 1, turnDir: 0, turnHold: 0, wx: 0, wy: 0, iwx: 0, iwy: 0, urgent: false, T: 0, brake: 0, gliding: false, trail: new Float32Array(TRAIL_N * 2), trailI: 0, trailN: 0, trailAcc: 0, z: 0, theta: 0, psi: 0, yawDir: 0, yawGoal: 1, turns: 0, chain: new Float32Array(0), soft: new Float32Array(0), faceWant: 1, faceLock: false, pitch: 0, pitchLock: false, reverse: false,
    phase: rand(0, TAU), depth: 1, wander: 0, state: "", stateT: 0, timer: 0, hunger: rand(0.2, 0.6),
    target: null, tx: 0, ty: 0, slot, mode: 0, modeT: 0, open: 0, aux: 0, camo: 0, homeX: 0, homeY: 0, home: 0,
    // Spread by id rather than drawn at random, so seeded runs keep their random sequence.
    placed: false, airborne: false, zHome: -1, airT: 0, breachCd: 3 + ((id * 37) % 50) / 10, breachIn: 0,
  };
}

// ── physics ────────────────────────────────────────────────────────────

/** Head-path samples kept for followers (every 0.08 s ≈ 3.8 s of path). */
const TRAIL_N = 48;
/** Scene pace: physics times are real-world seconds divided by this, so whales don't take a minute to cross. */
const TEMPO = 1.4;

/** Animals whose speed visibly pulses with each tail beat (jets, bells and walkers have their own rhythm). */
const PULSE_FREE = new Set<Kind>(["jelly", "squid", "octopus", "moray", "angler", "seahorse", "crab"]);

/**
 * Heavier animals answer their own intentions more slowly: response time scales with
 * √(body length / screen), so a sperm whale leans into a turn while a dolphin darts.
 */
function massScale(c: Creature, w: World) {
  const ref = w.sizeRef || 600;
  return clamp(Math.sqrt(c.L / ref / 0.3), 0.8, 1.45);
}

// ── the surface: leaps and breaths ───────────────────────────────────

/** Gravity in the air (px/s²): a dolphin's leap lasts about ¾ s, close to a real one. */
const G_AIR = 400;
/** A leap that somehow hangs on is brought down after this long (s). */
const AIR_MAX = 2;

/** Leaps and blows need the surface to be on screen (the sky band); the focus page has none. */
export const surfaceShown = (w: World) => w.surface.hMax >= 10;

/** Throw `n` drops of spray from (x, y): up and out, falling back under gravity. */
export function spray(w: World, x: number, y: number, n: number, up: number, vxBase: number, z = 1) {
  for (let i = 0; i < n && w.particles.length < 700; i++) {
    w.particles.push({ kind: 3, x: x + rand(-6, 6), y, v: -up * rand(0.45, 1), vx: vxBase + rand(-1, 1) * up * 0.45, life: 1, z });
  }
}

/** A whale's blow: a plume of mist from the blowhole at (x, y) that rises, spreads and fades. */
function blow(w: World, x: number, y: number, vx: number, up: number, spread: number, z = 1) {
  for (let i = 0; i < 18 && w.particles.length < 700; i++) {
    w.particles.push({ kind: 4, x: x + rand(-2, 2), y, v: -up * rand(0.55, 1), vx: vx * rand(0.7, 1) + rand(-1, 1) * spread, life: 1, z });
  }
}

/** Puffs on the surface at the head and tail of an animal lying at it. */
function stirSurface(c: Creature, w: World, amount: number) {
  const fx = c.face >= 0 ? 1 : -1;
  w.surface.impulse(c.x + fx * c.L * 0.35, amount, c.L * 0.06);
  w.surface.impulse(c.x - fx * c.L * 0.4, amount * 0.8, c.L * 0.06);
}

/**
 * Leap out of the water: the body's centre rises to `apex` px above the calm surface. Breaking
 * the surface lifts it (an exit impulse) and throws spray; the entry comes in airStep().
 */
export function leap(c: Creature, w: World, apex: number) {
  const rise = Math.max(0, c.y) + apex;
  c.vy = -Math.sqrt(2 * G_AIR * rise);
  c.vx = (c.face >= 0 ? 1 : -1) * clamp(Math.abs(c.u), 110, 200);
  c.airborne = true;
  c.airT = 0;
  c.breachCd = rand(5, 9);
  c.breachIn = 0;
  const size = Math.sqrt(c.L / 100);
  w.surface.impulse(c.x, -40 * size, c.L * 0.15);
  spray(w, c.x, 0, randInt(6, 10), 140, c.vx * 0.3, c.depth);
}

/** Ballistic flight: gravity only, the body following its arc nose first, until it falls back in. */
function airStep(c: Creature, def: Def, w: World, dt: number) {
  c.airT += dt;
  c.vy += G_AIR * dt;
  c.x += c.vx * dt;
  c.y += c.vy * dt;
  c.pitch = clamp(Math.atan2(-c.vy, Math.abs(c.vx)), -1.3, 1.3);
  c.yaw = c.psi = c.face >= 0 ? 0 : Math.PI;
  c.theta = c.pitch;
  c.yawDir = 0;
  c.u = Math.hypot(c.vx, c.vy);
  c.heave = 0;
  c.bendK += (0 - c.bendK) * Math.min(1, dt * 4);
  c.heading = Math.atan2(-c.vy, c.vx);
  // The flukes all but stop in the air.
  c.phase += dt * def.beat[0] * 0.25;
  c.effort = 0.2;
  recordTrail(c, dt);
  if (def.spine && c.chain.length) stepSpine(c, def.spine, dt);
  if ((c.y > w.surface.heightAt(c.x) && c.vy > 0) || c.airT > AIR_MAX) {
    c.airborne = false;
    // Back in: a bigger push than the exit, a burst of spray and a cone of bubbles.
    const size = Math.sqrt(c.L / 100);
    w.surface.impulse(c.x, 90 * size, c.L * 0.2);
    spray(w, c.x, 0, randInt(8, 14), 170, c.vx * 0.15, c.depth);
    for (let i = randInt(8, 18); i > 0; i--) w.bubble(c.x + rand(-1, 1) * c.L * 0.15, rand(6, 6 + c.L * 0.35), c.depth);
    w.emit("splash", c.x, 4);
    // Swimming again: carry the speed into the dive, eased so the wish filter doesn't jolt it.
    c.u *= 0.75;
    c.wx = c.vx;
    c.wy = c.vy * 0.3;
    c.iwx = 0;
    c.iwy = 0;
    c.y = Math.max(c.y, 2);
  }
}

/**
 * Ocean terrain: the stretch of the ocean (fractions of its width, shore on the left) that each
 * kind keeps to. Morays and octopuses follow the rocks and seahorses the kelp instead.
 */
export const HABITAT: Partial<Record<Kind, [number, number]>> = {
  crab: [0.01, 0.2],
  turtle: [0.02, 0.2],
  dolphin: [0.1, 0.45],
  manta: [0.15, 0.6],
  white: [0.15, 0.7],
  hammer: [0.2, 0.9], // hammerheads gather over the seamount too
  orca: [0.15, 0.7],
  humpback: [0.3, 0.8],
  sword: [0.4, 0.95],
  sperm: [0.5, 1],
  squid: [0.55, 1],
  angler: [0.6, 1],
  jelly: [0.08, 1],
  puffer: [0.02, 0.2],
  starfish: [0.01, 0.4],
  lobster: [0.1, 0.36],
  nautilus: [0.5, 0.95],
  stingray: [0.03, 0.5],
};

/** Big hunters that make small reef animals hide or puff up. */
const PREDATORS: Kind[] = ["white", "hammer", "orca", "moray", "octopus", "sword", "dolphin"];

/** The x range (px) this animal keeps to: its habitat with terrain, otherwise the whole width. */
function rangeOf(c: Creature, w: World): [number, number] {
  const h = w.terrain ? HABITAT[c.kind] : undefined;
  return h ? [h[0] * w.width, h[1] * w.width] : [0, w.width];
}

/** With terrain, a free swimmer that wanders out of its habitat is drawn gently back. */
function stepHabitat(c: Creature, w: World) {
  const h = HABITAT[c.kind];
  if (!h) return;
  const lo = h[0] * w.width - c.L;
  const hi = h[1] * w.width + c.L;
  if (c.x < lo) c.dvx += Math.min(30, (lo - c.x) * 0.1);
  else if (c.x > hi) c.dvx -= Math.min(30, (c.x - hi) * 0.1);
}

/**
 * Ocean mode: an animal's layer depth drifts toward what it is doing, so a hunt ends on the
 * prey's layer and anything at the surface is at the near surface line. Otherwise it settles back.
 */
function stepLayer(c: Creature, def: Def, dt: number) {
  if (c.zHome < 0) c.zHome = c.depth;
  if (def.seabed) return;
  let goal = c.zHome;
  const t = c.target;
  if (t && t.alive) goal = t.depth;
  if (c.airborne || c.y < c.L * 0.8) goal = Math.max(goal, 0.97);
  c.depth += (goal - c.depth) * (1 - Math.exp(-dt / 2.5));
}

export function integrate(c: Creature, def: Def, w: World, dt: number) {
  if (w.mode === "ocean") {
    stepLayer(c, def, dt);
    if (w.terrain && !def.seabed) stepHabitat(c, w);
  }
  if (c.airborne) {
    airStep(c, def, w, dt);
    return;
  }
  // Whatever a behaviour wants, nobody strays far beyond the edges (chases and escapes included).
  const m = c.L * 1.2 + 60;
  // `dir` is turned inward too, so cruising behaviours don't immediately steer back out (edge ping-pong).
  if (c.x < -m) {
    c.dvx = Math.abs(c.dvx) + 30;
    c.dir = 1;
  } else if (c.x > w.width + m) {
    c.dvx = -Math.abs(c.dvx) - 30;
    c.dir = -1;
  }
  const k = Math.min(1, (dt * c.accel) / massScale(c, w));
  const pitchBefore = c.pitch;
  filterIntent(c, w, dt);
  recordTrail(c, dt);

  if (c.faceLock || def.sprite) {
    // Behaviours that pose the body themselves (and the hand-drawn sprites) keep the
    // original direct model: velocity eases toward the wish, facing follows separately.
    c.vx += (c.dvx - c.vx) * k;
    c.vy += (c.dvy - c.vy) * k;
    if (!c.faceLock && Math.abs(c.vx) > 4) c.faceWant = (c.vx > 0 ? 1 : -1) * (c.reverse ? -1 : 1);
    const turn = def.turn * dt;
    c.face += clamp(c.faceWant - c.face, -turn, turn);
    c.yaw = Math.acos(clamp(c.face, -1, 1));
    c.u = Math.abs(c.vx);
    c.heading = bodyToHeading(c);
  } else if (c.pitchLock) {
    // The behaviour poses the body (head sweeps, vertical sleep, bill slashes): plain easing,
    // and any change of facing is the old depth-plane yaw.
    // A behaviour (or respawn) may have set `face` directly: adopt it.
    if (Math.abs(Math.cos(c.yaw) - c.face) > 0.05) c.yaw = Math.acos(clamp(c.face, -1, 1));
    const travel = c.reverse ? -1 : 1; // body axis vs. direction of travel
    // Small corrections behind the animal are sculled backwards (pectoral fins) instead of
    // turning round; only a wish beyond that triggers a turn. Damps station-keeping loops.
    const backMax = Math.min(25, c.L * 0.12);
    const want = (c.dvx > 0 ? 1 : -1) * travel;
    if (Math.abs(c.dvx) > Math.max(4, backMax) && want !== Math.sign(c.faceWant)) {
      // A strong reversal (or a behaviour flipping `reverse`) turns at once; a weak one has to
      // persist first, so an animal hovering over a target doesn't keep starting and aborting turns.
      c.turnHold += dt;
      if (c.turnHold > 0.3 || Math.abs(c.dvx) > Math.max(45, c.u * 0.5 + 25)) {
        c.faceWant = want;
        c.turnHold = 0;
      }
    } else {
      c.turnHold = 0;
    }
    // Turning is a yaw through nose-on (the existing foreshortening); same top rate as before.
    const targetYaw = c.faceWant >= 0 ? 0 : Math.PI;
    const maxYaw = def.turn * HALF_PI * dt;
    c.yaw += clamp(targetYaw - c.yaw, -maxYaw, maxYaw);
    c.face = Math.cos(c.yaw);
    // Thrust only along the body. The speed it aims for is the part of the wish that lies ahead:
    // an animal that wants to go back first brakes; once committed it keeps ~⅓ speed through the
    // yaw (the turning arc), so its screen-x speed eases through zero instead of sliding backwards.
    const along = c.dvx * (c.face >= 0 ? 1 : -1) * travel;
    const turning = Math.abs(targetYaw - c.yaw) > 0.05;
    const uTarget = turning ? Math.max(along, Math.abs(c.dvx) * 0.35) : Math.max(-backMax, along);
    c.u += (uTarget - c.u) * k;
    c.vx = c.u * c.face * travel;
    c.vy += (c.dvy - c.vy) * k;
    c.heading = bodyToHeading(c);
  } else if (def.spine && def.swim) {
    swimYaw(c, def, def.swim, def.spine, dt);
  } else {
    swimHeading(c, def, w, dt, k, pitchBefore);
  }

  const strokes = !PULSE_FREE.has(c.kind) && !def.sprite;
  const thrustDriven = !!def.swim && !c.faceLock && !c.pitchLock;
  if (!thrustDriven) {
    // Effort: holding speed against drag (∝ speed in body lengths/s) plus whatever extra the
    // wish asks for. Gliders stop beating on gentle descents and coast on momentum.
    const sp = Math.hypot(c.vx, c.vy);
    const short = Math.max(0, Math.hypot(c.dvx, c.dvy) - sp) / (c.L * 0.3);
    let e = 0.3 + 0.7 * clamp(sp / (c.L * 0.3), 0, 1.4) + clamp(short, 0, 0.8);
    e = clamp(e, 0.1, 1.6);
    c.effort += (e - c.effort) * Math.min(1, dt * 2.5);
  }
  // Swimmers beat faster when they work harder and nearly stop while gliding.
  // (Thrust-driven swimmers advance their tail-beat phase inside stepThrust.)
  if (!thrustDriven) {
    const cadence = strokes ? 0.45 + 0.55 * Math.min(c.effort, 1.4) : 1;
    c.phase += dt * (def.beat[0] + Math.hypot(c.vx, c.vy) * def.beat[1]) * cadence;
  }
  // Each tail stroke is a push: speed swells and ebbs at twice the beat frequency (thrust-driven
  // swimmers get this from the thrust ripple instead).
  const pulse = strokes && !thrustDriven ? 1 + (0.07 / massScale(c, w)) * Math.min(c.effort, 1.2) * Math.sin(c.phase * 2) : 1;
  c.x += c.vx * dt * pulse;
  c.y += c.vy * dt * pulse;

  const speed = Math.hypot(c.vx, c.vy);
  const free = !c.faceLock && !def.sprite && !c.pitchLock;
  if (!free) c.roll = 1;
  if (!free && !c.pitchLock && speed > 3) {
    let p = Math.atan2(-c.vy, Math.abs(c.vx));
    if (c.reverse) p = -p;
    // Sharks sink unless they swim: slow, they angle the nose up to make lift.
    if (def.trim) p += def.trim * clamp(1 - speed / (c.L * 0.3), 0, 1);
    p = clamp(p, -def.maxPitch, def.maxPitch);
    c.pitch += angleDiff(c.pitch, p) * Math.min(1, dt * 2.2);
  }
  // Spine curvature from how fast the nose is rising or falling along the path.
  let bendTarget = 0;
  if (free) bendTarget = c.bendK; // set by swimHeading
  else if (!c.pitchLock && !c.reverse && !def.sprite && speed > 6) {
    // κ = dθ/ds; the speed floor (half a body length per second) keeps hovering animals from
    // reading a tiny path radius out of a slow pitch change.
    bendTarget = clamp((((c.pitch - pitchBefore) / dt) / Math.max(speed, c.L * 0.5)) * c.L, -0.6, 0.6);
  }
  if (!free) c.bendK += (bendTarget - c.bendK) * Math.min(1, dt * 4);

  if (def.spine) {
    if (def.sprite) c.chain = new Float32Array(0);
    else {
      // Behaviours that pose the body (bow-riding, vertical sleep, head sweeps, bill slashes)
      // drive the head's yaw and pitch; the spine still follows.
      if (c.faceLock || c.pitchLock) {
        c.psi = c.yaw;
        c.theta = clamp(c.pitch, -1.5, 1.5);
        c.yawDir = 0;
      }
      stepSpine(c, def.spine, dt);
    }
  }
  c.urgent = false;
  if (!def.seabed) {
    const floor = w.floorAt(c.x) - c.L * 0.16 - 8;
    if (c.y > floor) {
      c.y = floor;
      if (c.vy > 0) c.vy = 0;
    }
    if (c.y < 8) {
      c.y = 8;
      if (c.vy < 0) c.vy = 0;
    }
  }
}


const wrapPi = (a: number) => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
};

/** Travel direction implied by the body's facing and pitch. */
function bodyToHeading(c: Creature) {
  const travel = c.reverse ? Math.PI : 0;
  const body = c.face >= 0 ? c.pitch : Math.PI - c.pitch;
  return wrapPi(body + travel);
}

/**
 * Free swimming: thrust along the body, steering by rotating the heading at the species'
 * turn rate. A reversal is a tight arc through vertical (nose up and over, or down and
 * under, wherever there is room or the animal wants to go), with the body bent into the
 * turn and briefly seen from the back as it rolls upright. Fins and buoyancy add a small
 * vertical drift, so hovering adjustments don't need the whole body to tilt.
 */
function swimHeading(c: Creature, def: Def, w: World, dt: number, k: number, pitchBefore: number) {
  // A behaviour (or respawn) may have set `face` directly: adopt it.
  const flipped = c.reverse ? -1 : 1;
  if (Math.sign(Math.cos(c.heading)) * flipped !== Math.sign(c.face || 1) && Math.abs(Math.cos(c.heading)) > 0.3 && c.turnDir === 0) {
    c.heading = bodyToHeading(c);
  }
  const backMax = Math.min(25, c.L * 0.12);
  const wx = c.wx;
  const wy = c.wy;
  const dm = Math.hypot(wx, wy);
  const before = c.heading;
  let d = 0;
  if (dm > 3) {
    // Wanted direction, flattened to the species' cruising pitch.
    let want = Math.atan2(-wy, wx);
    const right = Math.cos(want) >= 0;
    const p = clamp(right ? want : wrapPi(Math.PI - want), -def.maxPitch, def.maxPitch);
    want = right ? p : Math.PI - p;
    d = wrapPi(want - c.heading);
    if (Math.abs(d) > 2) {
      // A reversal. Weak wishes must persist first (no dithering over a target); then commit to a side.
      c.turnHold += dt;
      const strong = dm > Math.max(45, c.u * 0.5 + 25);
      if (c.turnDir === 0 && (strong || c.turnHold > 0.3)) {
        const goingRight = Math.cos(c.heading) >= 0;
        const floor = w.floorAt(c.x);
        // Turn upward unless the animal wants to go down, or there is no room above.
        let up = wy < -8 ? true : wy > 8 ? false : c.y > floor * 0.45;
        if (c.y < c.L * 0.6 + 20) up = false;
        if (c.y > floor - c.L * 0.6) up = true;
        // Counter-clockwise is nose-up when heading right, nose-down when heading left.
        c.turnDir = up === goingRight ? 1 : -1;
      }
      if (c.turnDir !== 0) d = c.turnDir > 0 ? (d < 0 ? d + TAU : d) : d > 0 ? d - TAU : d;
      else d = 0;
    } else {
      c.turnHold = 0;
      // Past the steep part the short way round is the committed way anyway: release the turn.
      if (Math.abs(d) < 1.5) c.turnDir = 0;
    }
  } else {
    c.turnHold = 0;
  }
  // Big bodies turn more slowly; everyone turns a bit faster when slow (fins do the work).
  const rate = def.turn * HALF_PI * 1.15 * (1.25 - 0.25 * clamp(c.u / (c.L * 0.5), 0, 1));
  c.heading = wrapPi(c.heading + clamp(d, -rate * dt, rate * dt));
  const left = wrapPi(d - (c.heading - before));
  // Speed: what lies ahead of the wish; keep ~40% through a turn so it is an arc, not a pivot.
  const align = Math.cos(left);
  const uTarget = c.turnDir !== 0 ? Math.max(dm * 0.4, dm * align) : dm < backMax * 1.5 ? clamp(dm * align, -backMax, dm) : dm * Math.max(0.4, align);
  if (def.swim) stepThrust(c, def, def.swim, uTarget, dt);
  else c.u += (uTarget - c.u) * k;
  const hx = Math.cos(c.heading);
  const hy = -Math.sin(c.heading);
  // Vertical drift: whatever vertical wish the heading doesn't deliver, within the fins' reach.
  const heaveMax = Math.min(22, c.L * 0.1);
  const heaveWant = c.turnDir !== 0 ? 0 : clamp(wy - c.u * hy, -heaveMax, heaveMax);
  c.heave += (heaveWant - c.heave) * k;
  c.vx = c.u * hx;
  c.vy = c.u * hy + c.heave;
  // Body pose from the heading.
  const body = wrapPi(c.heading + (c.reverse ? Math.PI : 0));
  const bx = Math.cos(body);
  // Facing only flips a little past vertical, so an animal hanging near vertical doesn't flicker mirror-wise.
  const faceBefore = c.face;
  if (bx > 0.12) c.face = 1;
  else if (bx < -0.12) c.face = -1;
  // The bend is stored relative to the body's up side, which mirrors when the facing flips:
  // flip it too, or the body would bend the wrong way for a moment at the top of an arc.
  if (c.face !== faceBefore && faceBefore !== 0) c.bendK = -c.bendK;
  c.faceWant = c.face;
  c.yaw = c.face > 0 ? 0 : Math.PI;
  c.pitch = c.face > 0 ? body : wrapPi(Math.PI - body);
  // Sharks sink unless they swim: slow, they hold the nose up to make lift (pose only).
  if (def.trim) c.pitch += def.trim * clamp(1 - Math.abs(c.u) / (c.L * 0.3), 0, 1);
  // Passing through vertical the body rolls to stay upright: briefly seen from the back, narrower.
  c.roll = clamp(Math.abs(bx) / 0.32, 0.35, 1);
  // Spine bends into the turn: curvature = turn rate / speed (floored at half a body length/s).
  const turnRate = wrapPi(c.heading - before) / dt;
  const bendTarget = clamp(((c.face * turnRate) / Math.max(Math.abs(c.u), c.L * 0.5)) * c.L, -0.6, 0.6) * (c.reverse ? -1 : 1);
  c.bendK += (bendTarget - c.bendK) * Math.min(1, dt * 5);
  void pitchBefore;
}

/**
 * Intent filter: the behaviour's wish (dvx, dvy) through a critically damped spring, plus
 * cross-species personal space. State switches ease in over a fraction of a second instead
 * of yanking the animal; escapes and strikes (urgent) bypass it.
 */
function filterIntent(c: Creature, w: World, dt: number) {
  let rx = c.dvx;
  let ry = c.dvy;
  const urgent = c.urgent || c.accel >= 2;
  c.urgent = urgent; // kept for stepThrust this frame; cleared at the end of integrate
  // Personal space between species at about the same depth: the smaller one gives way.
  if (!DEFS[c.kind].seabed && !BUSY.test(c.state)) {
    for (const o of w.creatures) {
      if (o === c || !o.alive || o.kind === c.kind || DEFS[o.kind].seabed) continue;
      if (Math.abs(o.depth - c.depth) > 0.25 || c.target === o || o.target === c || BUSY.test(o.state)) continue;
      const dx = c.x - o.x;
      const dy = c.y - o.y;
      const r = 0.3 * (c.L + o.L);
      const d2 = dx * dx + dy * dy;
      if (d2 >= r * r || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const push = (1 - d / r) * 45 * (o.L / (c.L + o.L));
      rx += (dx / d) * push;
      ry += (dy / d) * push;
    }
  }
  if (urgent) {
    c.wx = rx;
    c.wy = ry;
    c.iwx = c.iwy = 0;
    return;
  }
  const ref = w.sizeRef || 600;
  const om = clamp(4.2 - (c.L / ref) * 5, 1.2, 4);
  const h = Math.min(dt, 0.05);
  c.iwx += (om * om * (rx - c.wx) - 2 * om * c.iwx) * h;
  c.iwy += (om * om * (ry - c.wy) - 2 * om * c.iwy) * h;
  c.wx += c.iwx * h;
  c.wy += c.iwy * h;
}

/** States in which animals are chasing or being chased: no polite personal space. */
const BUSY = /hunt|stalk|strike|chas|herd|carousel|lung|slash|bait|flee|jet|attack|ram|slap|wash|feed/i;

function recordTrail(c: Creature, dt: number) {
  c.trailAcc += dt;
  if (c.trailAcc < 0.08) return;
  c.trailAcc = 0;
  c.trailI = (c.trailI + 1) % TRAIL_N;
  c.trail[c.trailI * 2] = c.x;
  c.trail[c.trailI * 2 + 1] = c.y;
  c.trailN = Math.min(TRAIL_N, c.trailN + 1);
}

/**
 * Thrust–drag along the body. Thrust builds with a muscle lag (the wind-up), quadratic drag
 * makes animals coast and slow ever more gently, fins add braking, turning costs speed.
 * The tail beats at a Strouhal-like rate set by speed (with a floor so it never freezes
 * while pushing) and stops entirely while gliding; `effort` for the renderer is thrust / cruise thrust.
 */
function stepThrust(c: Creature, def: Def, sw: SwimParams, uWant: number, dt: number) {
  const tHalf = sw.tHalf / TEMPO;
  const kD = 1 / (sw.cruise * tHalf);
  const kLin = 0.25 / tHalf; // keeps very slow animals from creeping forever
  const burst = Math.max(sw.burst, Math.abs(uWant) * 1.05);
  const Tmax = kD * burst * burst;
  const Tcruise = kD * sw.cruise * sw.cruise + kLin * sw.cruise;
  const tauResp = 0.9 / Math.max(0.5, c.accel);
  const urgent = c.urgent;
  // Stroke-and-glide: in the buoyancy-favoured direction, stop beating once up to speed and
  // coast until speed has dropped, then a few strokes again.
  const sinH = Math.sin(c.heading);
  const favoured = !urgent && sw.glide !== undefined && (sw.glide === "down" ? sinH < -0.08 : sinH > 0.08) && uWant <= sw.cruise * 1.2;
  if (!favoured) c.gliding = false;
  else if (c.gliding ? c.u < uWant * 0.86 : c.u >= uWant * 0.98) c.gliding = !c.gliding;
  let Tcmd: number;
  if (c.gliding) Tcmd = 0;
  else if (uWant >= 0) Tcmd = clamp(kD * uWant * uWant + kLin * uWant + ((uWant - c.u) * 2) / tauResp, 0, Tmax);
  else Tcmd = clamp(((uWant - c.u) * 2) / tauResp, -0.4 * Tcruise, 0); // pectoral sculling backwards
  const tm = urgent ? sw.tauM * 0.25 : sw.tauM;
  c.T += (Tcmd - c.T) * (1 - Math.exp(-dt / tm));
  // Fins spread to brake when the wish is well below the current speed.
  const brakeWant = !urgent && c.u > 4 && uWant < c.u * 0.7 ? clamp((c.u - uWant) / (c.u + 1), 0, 1) : 0;
  c.brake += (brakeWant - c.brake) * Math.min(1, dt * 4);
  // Buoyancy: sharks gain a little going down, sperm whales going up (what makes gliding pay).
  const buoy = sw.glide === "down" ? -0.25 * Tcruise * sinH : sw.glide === "up" ? 0.25 * Tcruise * sinH : 0;
  const kEff = kD * (1 + 0.8 * Math.abs(c.bendK) + 2 * c.brake);
  const ripple = c.T > 0 ? 1 + sw.ripple * (Math.abs(Math.sin(c.phase)) * 2 - 1) : 1;
  c.u += (c.T * ripple + buoy - kEff * c.u * Math.abs(c.u) - kLin * c.u) * dt;
  // Tail beat: Strouhal number rises when accelerating; floor from the species' base rate.
  const eff = c.T / Tcruise;
  const St = 0.25 + 0.1 * clamp(eff - 1, 0, 1);
  const fMin = (def.beat[0] / TAU) * 0.8;
  const f = c.T > 0.05 * Tcruise ? Math.max(fMin, (St * Math.abs(c.u)) / (0.2 * c.L)) : 0;
  c.phase += TAU * f * dt;
  c.effort += (clamp(eff, 0, 1.6) - c.effort) * Math.min(1, dt * 3);
}

/**
 * Swimming for spine animals (sharks): the head has a vertical angle θ and a yaw ψ. Climbs and
 * dives are θ (within maxPitch); turning round is ψ sweeping through ±π/2, i.e. toward or away
 * from the viewer along a turning circle of `radius` body lengths, with the spine following.
 */
function swimYaw(c: Creature, def: Def, sw: SwimParams, sp: SpineParams, dt: number) {
  // Coming from another model (or a respawn): take the current facing and pitch.
  if (c.chain.length === 0) {
    c.psi = c.face >= 0 ? 0 : Math.PI;
    c.theta = clamp(c.pitch, -def.maxPitch, def.maxPitch);
    c.yawDir = 0;
  }
  // Released from a posed behaviour part-way round (or steep): finish onto the nearer side.
  if (c.yawDir === 0 && Math.abs(Math.sin(c.psi)) > 0.02) {
    c.yawGoal = Math.cos(c.psi) >= 0 ? 1 : -1;
    c.yawDir = wrapPi((c.yawGoal > 0 ? 0 : Math.PI) - c.psi) >= 0 ? 1 : -1;
  }
  if (Math.abs(c.theta) > def.maxPitch) c.theta += clamp(Math.sign(c.theta) * def.maxPitch - c.theta, -dt, dt);
  const wx = c.wx;
  const wy = c.wy;
  const dm = Math.hypot(wx, wy);
  const backMax = Math.min(25, c.L * 0.12);
  const right = Math.cos(c.psi) >= 0;
  if (c.yawDir !== 0) {
    // Mid-turn: carry on round (a reversal of the reversal turns back the same way it came).
    if (Math.abs(wx) > Math.max(45, c.u * 0.5 + 25) && (wx > 0) !== goalRight(c)) {
      c.yawGoal = -c.yawGoal;
      c.yawDir = -c.yawDir;
    }
  } else if (dm > 3 && Math.abs(wx) > Math.max(4, backMax) && (wx > 0) !== right) {
    // A reversal: weak wishes must persist; then commit, alternating in front of / behind.
    c.turnHold += dt;
    if (c.turnHold > 0.3 || Math.abs(wx) > Math.max(45, c.u * 0.5 + 25)) {
      c.turnHold = 0;
      c.turns++;
      c.yawDir = (c.id + c.turns) % 2 ? 1 : -1;
      c.yawGoal = wx > 0 ? 1 : -1;
    }
  } else c.turnHold = 0;
  // Yaw: sweep toward the goal along the turning circle (rate = speed / radius), faster when urgent.
  if (c.yawDir !== 0) {
    const goal = c.yawGoal > 0 ? 0 : Math.PI;
    let rem = wrapPi(goal - c.psi);
    if (Math.abs(rem) > 2.9) rem = c.yawDir > 0 ? (rem < 0 ? rem + TAU : rem) : rem > 0 ? rem - TAU : rem;
    const rate = clamp((Math.abs(c.u) * TEMPO) / (sp.radius * c.L), 1.1, def.turn * HALF_PI * 1.3) * (c.urgent ? 1.6 : 1);
    const step = clamp(rem, -rate * dt, rate * dt);
    c.psi = wrapPi(c.psi + step);
    if (Math.abs(wrapPi(goal - c.psi)) < 0.02) {
      c.psi = goal;
      c.yawDir = 0;
    }
  }
  // Vertical angle toward the wish (flattened to maxPitch).
  if (dm > 3) {
    const horiz = Math.max(Math.abs(wx), 1);
    // Turning round is done nearly level: a steep climb seen end-on reads as a vertical slab.
    const pMax = c.yawDir !== 0 ? Math.min(def.maxPitch, 0.3) : def.maxPitch;
    const thWant = clamp(Math.atan2(-wy, horiz), -pMax, pMax);
    const r = def.turn * HALF_PI * dt;
    c.theta += clamp(thWant - c.theta, -r, r);
  }
  const turning = c.yawDir !== 0;
  // Speed: keep swimming round the turning circle; otherwise the wish (with sculling when tiny).
  const uTarget = turning ? Math.max(dm, sw.cruise) * 0.75 : dm < backMax * 1.5 ? clamp(dm * (((wx > 0) === right) ? 1 : -1), -backMax, dm) : dm;
  c.heading = Math.atan2(Math.sin(c.theta), Math.cos(c.theta) * (Math.cos(c.psi) >= 0 ? 1 : -1));
  stepThrust(c, def, sw, uTarget, dt);
  const ct = Math.cos(c.theta);
  const hx = ct * Math.cos(c.psi);
  const hy = -Math.sin(c.theta);
  const heaveMax = Math.min(22, c.L * 0.1);
  const heaveWant = turning ? 0 : clamp(wy - c.u * hy, -heaveMax, heaveMax);
  const k = Math.min(1, dt * 3);
  c.heave += (heaveWant - c.heave) * k;
  c.vx = c.u * hx;
  c.vy = c.u * hy + c.heave;
  c.z += c.u * ct * Math.sin(c.psi) * dt;
  const cx = Math.cos(c.psi);
  if (cx > 0.12) c.face = 1;
  else if (cx < -0.12) c.face = -1;
  c.faceWant = c.face;
  c.yaw = c.psi;
  c.pitch = c.theta + (def.trim ? def.trim * clamp(1 - Math.abs(c.u) / (c.L * 0.3), 0, 1) : 0);
  c.roll = 1;
  c.bendK = 0; // the spine bends for real
  c.turnDir = turning ? c.yawDir : 0;
}

function goalRight(c: Creature) {
  return c.yawGoal > 0;
}

/** Follow-the-leader spine step: rope constraint, joint limits, straightening; z re-centred on the head. */
function stepSpine(c: Creature, sp: SpineParams, dt: number) {
  const n = sp.n;
  const seg = c.L / (n - 1);
  const ct = Math.cos(c.theta);
  const dx = ct * Math.cos(c.psi);
  const dy = -Math.sin(c.theta);
  const dz = ct * Math.sin(c.psi);
  const hx = c.x + dx * c.L * 0.5;
  const hy = c.y + dy * c.L * 0.5;
  const hz = c.z + dz * c.L * 0.5;
  let N = c.chain;
  if (N.length !== n * 3) {
    N = c.chain = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      N[i * 3] = hx - dx * seg * i;
      N[i * 3 + 1] = hy - dy * seg * i;
      N[i * 3 + 2] = hz - dz * seg * i;
    }
  }
  // The head is carried along by the swim velocity and only eased toward its place ahead of
  // the centre; snapping it there would swing it on a lever of L/2 whenever the heading turns.
  {
    const vz = c.u * ct * Math.sin(c.psi);
    const px = N[0] + c.vx * dt;
    const py = N[1] + c.vy * dt;
    const pz = N[2] + vz * dt;
    const kc = Math.min(1, dt * 3);
    N[0] = px + (hx - px) * kc;
    N[1] = py + (hy - py) * kc;
    N[2] = pz + (hz - pz) * kc;
  }
  // Previous segment direction (pointing back toward the tail).
  let pdx = -dx;
  let pdy = -dy;
  let pdz = -dz;
  for (let i = 1; i < n; i++) {
    const o = i * 3;
    let bx = N[o] - N[o - 3];
    let by = N[o + 1] - N[o - 2];
    let bz = N[o + 2] - N[o - 1];
    let d = Math.hypot(bx, by, bz) || 1e-6;
    bx /= d;
    by /= d;
    bz /= d;
    const sPos = i / (n - 1);
    const lim = sPos < 0.3 ? sp.maxBend[0] : sPos < 0.7 ? sp.maxBend[1] : sp.maxBend[2];
    const cosA = bx * pdx + by * pdy + bz * pdz;
    if (cosA < Math.cos(lim)) {
      // Clamp to the joint limit: rotate the previous direction toward this one by `lim`.
      let qx = bx - pdx * cosA;
      let qy = by - pdy * cosA;
      let qz = bz - pdz * cosA;
      const q = Math.hypot(qx, qy, qz) || 1e-6;
      qx /= q;
      qy /= q;
      qz /= q;
      bx = pdx * Math.cos(lim) + qx * Math.sin(lim);
      by = pdy * Math.cos(lim) + qy * Math.sin(lim);
      bz = pdz * Math.cos(lim) + qz * Math.sin(lim);
    }
    // Straighten toward the previous segment, stiffer near the head.
    const st = 1 - Math.exp(-(sp.stiff[0] + (sp.stiff[1] - sp.stiff[0]) * sPos) * dt);
    bx += (pdx - bx) * st;
    by += (pdy - by) * st;
    bz += (pdz - bz) * st;
    d = Math.hypot(bx, by, bz) || 1e-6;
    bx /= d;
    by /= d;
    bz /= d;
    N[o] = N[o - 3] + bx * seg;
    N[o + 1] = N[o - 2] + by * seg;
    N[o + 2] = N[o - 1] + bz * seg;
    pdx = bx;
    pdy = by;
    pdz = bz;
  }
  // Only relative depth matters: keep the head's z at 0.
  const z0 = c.z;
  if (z0) {
    c.z = 0;
    for (let i = 0; i < n; i++) N[i * 3 + 2] -= z0;
  }
}

// ── jellyfish ───────────────────────────────────────────────────────────
// soft[] layout: axial speed, tilt rate, last contraction, tentacle length, then
// J_TENT marginal tentacles and J_ARMS oral arms × J_NODES lateral offsets (in body widths).
const J_TENT = 7;
const J_ARMS = 3;
const J_NODES = 7;
const J_U = 0;
const J_OM = 1;
const J_CT = 2;
const J_LEN = 3;
const J_HEAD = 4;
const J_SIZE = J_HEAD + (J_TENT + J_ARMS) * J_NODES;

/** Bell contraction over one pulse: a quick power stroke, then a slower refill that over-relaxes. */
function bellCurve(ph: number) {
  if (ph < 0.32) {
    const x = Math.sin(((ph / 0.32) * Math.PI) / 2);
    return x * x;
  }
  const r = (ph - 0.32) / 0.68;
  const x = Math.cos((r * Math.PI) / 2);
  return x * x - 0.15 * Math.sin(r * Math.PI);
}

/**
 * Moon jelly: rowing by bell pulses. Thrust comes from the contraction itself (plus a weaker
 * kick as the bell refills), the jelly coasts on drag between pulses, tilts slowly with angular
 * inertia and swims along its axis; tentacles and oral arms trail on their own delayed state,
 * swept by the water flowing past (forward motion, sideways current, turning).
 */
function jellyStep(c: Creature, w: World, dt: number) {
  let S = c.soft;
  if (S.length !== J_SIZE) {
    S = c.soft = new Float32Array(J_SIZE);
    S[J_LEN] = 0.9;
    for (let i = 0; i < J_TENT + J_ARMS; i++) {
      const root = jellyRoot(i, 0);
      for (let j = 0; j < J_NODES; j++) S[J_HEAD + i * J_NODES + j] = root;
    }
  }
  const h = Math.min(dt, 0.05);
  c.home += h;
  // Bursts of pulsing and calmer drifting, each jelly on its own rhythm.
  smoothWander(c, h, 0.6);
  const active = 0.55 + 0.45 * Math.sin(c.home * 0.13 + c.id * 1.9);
  const period = (1.5 + (c.id % 3) * 0.35) * (1.25 - 0.35 * active);
  const ct = bellCurve((c.home % period) / period);
  const phase = ((c.home % period) / period) * TAU;
  const dct = (ct - S[J_CT]) / h;
  S[J_CT] = ct;
  c.aux = ct;
  const fl = w.floorAt(c.x);
  const nearTop = c.y < fl * 0.12;
  // Power stroke, and a weaker passive kick while refilling (the stopping vortex).
  const amp = (nearTop ? 0.15 : 1) * (0.35 + 0.65 * active) * (c.L / 120);
  let thrust = Math.max(0, dct) * 40 * amp + Math.max(0, -dct) * 8 * amp;
  let u = S[J_U];
  u += (thrust - 1.3 * u - 0.012 * u * Math.abs(u)) * h;
  S[J_U] = u;
  // Tilt: a slow wander, upright near the floor; the bell turns mostly while it pulses.
  const tilt = c.y > fl * 0.75 ? 0 : c.wander * 0.8;
  const target = HALF_PI - tilt;
  let om = S[J_OM];
  om += ((target - c.pitch) * (0.6 + 2.4 * Math.max(0, ct)) - 1.8 * om) * h;
  S[J_OM] = om;
  c.pitch += om * h;
  // Swim along the bell's axis, carried by the current, sinking slowly.
  const ax = Math.cos(c.pitch);
  const ay = -Math.sin(c.pitch);
  const cur = w.currentAt(c.x, c.y);
  c.dvx = ax * u + cur.x * 0.35;
  c.dvy = ay * u + cur.y * 0.35 + 7;
  // Water flowing past, in the body frame: axial (bell top is +) and lateral (+w side).
  const wrx = cur.x - c.dvx;
  const wry = cur.y - c.dvy;
  const bx = ay; // lateral axis: +w
  const by = -ax;
  const flowA = wrx * ax + wry * ay; // < 0 when swimming forward: streams down the tentacles
  const flowL = (wrx * bx + wry * by) / c.L;
  // Tentacles stretch out behind a pulse and relax shorter between pulses.
  const stretch = clamp(-flowA / (c.L * 0.25), 0, 1);
  S[J_LEN] += (0.86 + 0.14 * stretch - S[J_LEN]) * Math.min(1, h * 2.5);
  const rimR = 0.27 * (1 - 0.24 * ct);
  for (let i = 0; i < J_TENT + J_ARMS; i++) {
    const o = J_HEAD + i * J_NODES;
    const arm = i >= J_TENT;
    // Roots: tentacles on the rim (drawn in on contraction), arms near the centre.
    S[o] = arm ? jellyRoot(i, 0) * (1 - 0.3 * ct) : jellyRoot(i, rimR);
    for (let j = 1; j < J_NODES; j++) {
      const f = j / (J_NODES - 1);
      // Hanging straight-ish from the root, splaying a little when slack, swept downstream by
      // the sideways flow and swung opposite to the bell's turning; tips lag most.
      const slack = 1 - stretch;
      // Swept together behind the power stroke, spreading again as the bell refills.
      const splay = S[o] * (arm ? 0.2 : 0.55) * (slack * 0.6 + 0.4) * ((1 - ct) * 1.2 - ct * 0.8) * f;
      // Slack tentacles droop toward the sea floor when the bell is tilted.
      const sweep = flowL * (arm ? 2 : 3) * f * f - om * 0.25 * f - ax * 0.35 * slack * f * f;
      // Each pulse sends a slow wave down every tentacle.
      const wave = (arm ? 0.05 : 0.035) * (0.3 + 0.7 * active) * f * Math.sin(phase - f * 3.2 + i * 0.9);
      const sway = 0.012 * f * Math.sin(c.home * 0.9 + i * 1.3 + f * 4);
      const target = S[o + j - 1] + (splay + sweep + sway) / (J_NODES - 1) + wave / (J_NODES - 1);
      const rate = (arm ? 3 : 4) * (1 - 0.65 * f);
      S[o + j] += (target - S[o + j]) * (1 - Math.exp(-rate * h));
      S[o + j] = clamp(S[o + j], -0.42, 0.42);
    }
  }
}

/**
 * Jet propulsion by mantle pulses (squid): a quick squeeze that expels water, a slower refill.
 * Returns the jet speed, which jumps with each squeeze and coasts on drag between them; c.aux
 * is the squeeze (0 … 1) for the body shape. State lives in c.soft[0..1].
 */
function mantleJet(c: Creature, dt: number, period: number, power: number) {
  if (c.soft.length !== 2) c.soft = new Float32Array(2);
  const S = c.soft;
  const h = Math.min(dt, 0.05);
  c.home += h;
  const ct = Math.max(0, bellCurve((c.home % period) / period));
  const dct = (ct - S[1]) / h;
  S[1] = ct;
  c.aux = ct;
  const kd = 1.5;
  S[0] += (Math.max(0, dct) * 95 * power - kd * S[0]) * h;
  return S[0];
}

// ── octopus ─────────────────────────────────────────────────────────────
// soft[] layout: blend (0 jetting … 1 sprawled on the floor), time, facing, per-arm reach / curl /
// lift, then each arm's polyline (s, w pairs) and thickness at each point.
const O_ARMS = 6;
const O_PTS = 10;
const O_BLEND = 0;
const O_T = 1;
const O_DIR = 2;
const O_REACH = 3;
const O_CURL = O_REACH + O_ARMS;
const O_LIFT = O_CURL + O_ARMS;
const O_POLY = O_LIFT + O_ARMS;
const O_SIZE = O_POLY + O_ARMS * O_PTS * 2;
/** Side of each visible arm: −1 forward (toward the eyes), +1 back; and which lie in front. */
const O_SIDE = [-1, -1, -1, 1, 1, 1];
const O_FRONT = [true, false, false, true, false, false];
const O_LEN = [0.42, 0.36, 0.3, 0.44, 0.38, 0.32];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Octopus posture. On the floor it sprawls: the arms run out along the seabed from a low crown
 * under the mantle, their tips curling; crawling arms reach ahead and pull, foraging arms lift
 * and probe, camouflage draws everything in, and a meal is wrapped up. Jetting morphs the same
 * arms into a streamlined bundle trailing behind the mantle.
 */
function octoPose(c: Creature, w: World, dt: number) {
  let S = c.soft;
  if (S.length !== O_SIZE) {
    S = c.soft = new Float32Array(O_SIZE);
    S[O_BLEND] = 1;
    S[O_DIR] = c.dir || 1;
    for (let a = 0; a < O_ARMS; a++) {
      S[O_REACH + a] = 1;
      S[O_CURL + a] = 0.5;
    }
  }
  const h = Math.min(dt, 0.05);
  S[O_T] += h;
  const t = S[O_T];
  const st = c.state;
  const jet = st === "jetting away (ink!)" || st === "settling back down";
  const onFloor = !jet || (st === "settling back down" && c.stateT > 0.8);
  S[O_BLEND] += ((onFloor ? 1 : 0) - S[O_BLEND]) * Math.min(1, h * (onFloor ? 1.5 : 5));
  // Facing follows the way it crawls (slowly, it turns round on the spot).
  const want = Math.abs(c.dvx) > 3 && !jet ? Math.sign(c.dvx) : c.dir >= 0 ? 1 : -1;
  S[O_DIR] += clamp(want - S[O_DIR], -h * 4, h * 4);
  const dir = S[O_DIR];
  for (let a = 0; a < O_ARMS; a++) {
    const side = O_SIDE[a];
    const lead = side < 0; // arms on the eyes' side
    let reach = 1;
    let curl = 0.55 + 0.25 * Math.sin(t * 0.4 + a * 2.1);
    let lift = 0;
    if (st === "crawling" && Math.abs(c.vx) > 1) {
      // Arms toward the direction of travel reach out and grip, then pull and curl.
      const ph = t * 2.4 + a * 1.9;
      reach = 0.95 + 0.2 * Math.sin(ph);
      curl = 0.35 + 0.35 * (0.5 - 0.5 * Math.sin(ph));
    } else if (st === "foraging with its arms") {
      // Tips lift and probe into crevices, one or two at a time.
      const pr = 0.5 + 0.5 * Math.sin(t * 1.3 + a * 2.6);
      lift = pr * pr;
      reach = 1 + 0.15 * pr;
      curl = 0.25;
    } else if (st === "camouflaged") {
      reach = 0.7;
      curl = 0.95;
    } else if (st === "stalking a crab") {
      reach = lead ? 1.15 : 0.85;
      curl = lead ? 0.2 : 0.6;
    } else if (st === "eating a crab") {
      reach = 0.65;
      curl = 1.1;
      lift = lead ? 0.3 : 0;
    }
    const k = Math.min(1, h * 2);
    S[O_REACH + a] += (reach - S[O_REACH + a]) * k;
    S[O_CURL + a] += (curl - S[O_CURL + a]) * k;
    S[O_LIFT + a] += (lift - S[O_LIFT + a]) * k;
  }
  const b = S[O_BLEND];
  const open = c.open;
  for (let a = 0; a < O_ARMS; a++) {
    // Body +w is screen-left: arms on the eyes' side run toward the facing.
    const side = O_SIDE[a] * dir;
    const rank = a % 3;
    const len = O_LEN[a] * lerp(1, 1.3, 1 - b) * S[O_REACH + a];
    const step = len / (O_PTS - 1);
    // Root: under the head on the floor; at the mantle's end when jetting.
    let ps = lerp(0.44, 0.9 - rank * 0.012, b);
    let pw = lerp((a - 2.5) * 0.035 * (1 - open * 0.6), side * (0.02 + rank * 0.03), b);
    // Jetting: the bundle fans out a little to either side of the body axis.
    const fan = b < 0.5 ? (a < 3 ? -1 : 1) : side;
    const curl = S[O_CURL + a];
    const lift = S[O_LIFT + a];
    const o = O_POLY + a * O_PTS * 2;
    for (let i = 0; i < O_PTS; i++) {
      S[o + i * 2] = ps;
      S[o + i * 2 + 1] = pw;
      const f = i / (O_PTS - 1);
      // Floor heading: down off the crown, flat along the seabed, then the tip curls up and back
      // (or lifts to probe). Angle 0 = outward along the floor, + = up.
      const curlW = f > 0.55 ? ((f - 0.55) / 0.45) ** 1.5 : 0;
      const wave = 0.15 * Math.sin(S[O_T] * 1.1 + a * 1.7 + f * 5) * f;
      const phiF = -0.9 * Math.max(0, 1 - f * 4) + curl * 4.2 * curlW + lift * 1.2 * f + wave;
      // Jetting heading: straight back along the body, fanning slightly, rippling.
      const phiJ = -HALF_PI + (a - 2.5) * 0.05 * (1 - open) + 0.1 * Math.sin(S[O_T] * 4 + a + f * 6) * f;
      const phi = lerp(phiJ, phiF, b);
      ps -= Math.sin(phi) * step;
      pw += lerp(fan, side, b) * Math.cos(phi) * step;
      // Keep sprawled arms on (not in) the seabed.
      if (b > 0.5) ps = Math.min(ps, 0.985 - 0.02 * (1 - f));
    }
  }
  void w;
}

/** Hit test against arm a's polyline: a tapering tube with pale suckers underneath. */
function octoArm(S: Float32Array, a: number, s: number, w: number, out: Shape) {
  const o = O_POLY + a * O_PTS * 2;
  for (let i = 0; i < O_PTS - 1; i++) {
    const s0 = S[o + i * 2];
    const w0 = S[o + i * 2 + 1];
    const s1 = S[o + i * 2 + 2];
    const w1 = S[o + i * 2 + 3];
    const ds = s1 - s0;
    const dw = w1 - w0;
    const l2 = ds * ds + dw * dw || 1e-6;
    const u = clamp(((s - s0) * ds + (w - w0) * dw) / l2, 0, 1);
    const es = s - (s0 + ds * u);
    const ew = w - (w0 + dw * u);
    const f = (i + u) / (O_PTS - 1);
    const r = 0.034 * (1 - f * 0.8) + 0.006;
    if (es * es + ew * ew < r * r) {
      // Underside (toward the floor / away from the curl): sucker dots.
      const under = es > r * 0.25;
      if (under && Math.floor(f * 22) % 2 === 0) return hit(out, F_PALE, 0.55);
      return hit(out, F_BODY, 0.42 + 0.25 * (1 - f));
    }
  }
  return false;
}

/** Lateral root of tentacle / arm i, in body widths. */
function jellyRoot(i: number, rimR: number) {
  if (i >= J_TENT) return (i - J_TENT - (J_ARMS - 1) / 2) * 0.05;
  return (i / (J_TENT - 1) - 0.5) * 2 * rimR * 0.92;
}

/**
 * Smooth wander in [−1, 1]: an Ornstein–Uhlenbeck drift on its rate of change, so climbs,
 * dives and drifts ease in and out instead of flickering. `rate` keeps the old call sites' scale.
 */
function smoothWander(c: Creature, dt: number, rate: number) {
  c.wanderV = ouStep(c.wanderV, dt, 0.6, rate * 0.09);
  c.wander += c.wanderV * dt;
  if (c.wander > 1 || c.wander < -1) {
    c.wander = clamp(c.wander, -1, 1);
    c.wanderV = -c.wanderV * 0.5;
  }
}

export function respawn(c: Creature, w: World) {
  const def = DEFS[c.kind];
  Object.assign(c, { alive: true, state: "", stateT: 0, open: 0, aux: 0, camo: 0, target: null, hunger: 0.3, reverse: false });
  def.spawn(c, w, c.slot);
  const h = w.terrain ? HABITAT[c.kind] : undefined;
  // With terrain, only an animal whose habitat reaches an edge swims in from that edge.
  const fromSide = !h || h[0] <= 0.05 || h[1] >= 0.95;
  if (!def.seabed && fromSide) {
    // Swim back in from the side.
    c.dir = Math.random() < 0.5 ? 1 : -1;
    if (h && !(h[0] <= 0.05 && h[1] >= 0.95)) c.dir = h[0] <= 0.05 ? 1 : -1;
    c.x = c.dir > 0 ? -c.L * 0.5 : w.width + c.L * 0.5;
    c.face = c.faceWant = c.dir;
    c.yaw = c.dir > 0 ? 0 : Math.PI;
    c.heading = c.dir > 0 ? 0 : Math.PI;
    c.pitch = 0;
    c.turnDir = 0;
    c.u = 20;
    c.T = 0;
    c.gliding = false;
    c.trailN = 0;
    c.chain = new Float32Array(0);
    c.psi = c.dir > 0 ? 0 : Math.PI;
    c.theta = 0;
    c.yawDir = 0;
    c.z = 0;
    c.wx = c.dir * 20;
    c.wy = c.iwx = c.iwy = 0;
    c.vx = c.dir * 20;
  }
}

// ── steering helpers ───────────────────────────────────────────────────

function go(c: Creature, state: string) {
  if (c.state !== state) {
    c.state = state;
    c.stateT = 0;
    c.timer = 0;
  }
}

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay);
const fwdX = (c: Creature) => (c.face >= 0 ? 1 : -1) * Math.cos(c.pitch);
const fwdY = (c: Creature) => -Math.sin(c.pitch);
export const headX = (c: Creature) => c.x + fwdX(c) * c.L * 0.45;
export const headY = (c: Creature) => c.y + fwdY(c) * c.L * 0.45;

/**
 * Arrive: head for (x, y) and slow down only as late as this animal's own braking allows
 * (v = √(2·a·d)), so a whale eases in from far off while a dolphin runs right up before stopping.
 */
function seek(c: Creature, x: number, y: number, speed: number) {
  const dx = x - c.x;
  const dy = y - c.y;
  const d = Math.hypot(dx, dy) || 1;
  const sw = DEFS[c.kind].swim;
  // Braking with fins spread ≈ twice the drag deceleration at this speed.
  const aBrake = sw ? (2 * speed * TEMPO) / sw.tHalf : speed / 0.4;
  const v = d < 2 ? 0 : Math.min(speed, Math.sqrt(2 * aBrake * d));
  c.dvx = (dx / d) * v;
  c.dvy = (dy / d) * v;
  return d;
}

function flee(c: Creature, x: number, y: number, speed: number) {
  c.urgent = true;
  const dx = c.x - x;
  const dy = c.y - y;
  const d = Math.hypot(dx, dy) || 1;
  c.dvx = (dx / d) * speed;
  c.dvy = (dy / d) * speed * 0.6;
  c.dir = dx > 0 ? 1 : -1;
}

/** Level cruising with a slowly drifting climb/descent. */
function cruise(c: Creature, dt: number, speed: number, climb = 0.3) {
  smoothWander(c, dt, 1.4);
  c.dvx = c.dir * speed * Math.cos(c.wander * climb);
  c.dvy = speed * Math.sin(c.wander * climb);
}

/** Turn back once well off-screen (so animals come and go), plus the odd spontaneous turn. */
function roam(c: Creature, w: World, margin: number, dt: number, flipPerSec = 0) {
  const [lo, hi] = rangeOf(c, w);
  if (c.x < lo - margin) c.dir = 1;
  else if (c.x > hi + margin) c.dir = -1;
  else if (Math.random() < flipPerSec * dt) c.dir = c.dir === 1 ? -1 : 1;
}

/** Soft depth band, as fractions of the water column. */
function band(c: Creature, w: World, top: number, bottom: number, k = 0.6) {
  const fl = w.floorAt(c.x);
  const y0 = top * fl;
  const y1 = bottom * fl;
  if (c.y < y0) c.dvy += (y0 - c.y) * k;
  else if (c.y > y1) c.dvy -= (c.y - y1) * k;
}

function near(w: World, c: Creature, kinds: Kind | Kind[], r: number): Creature | null {
  let best: Creature | null = null;
  let bestD = r;
  for (const o of w.creatures) {
    if (!o.alive || o === c || (typeof kinds === "string" ? o.kind !== kinds : !kinds.includes(o.kind))) continue;
    const d = dist(c.x, c.y, o.x, o.y);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

const offscreen = (c: Creature | null | undefined, w: World) => !c || !c.alive || c.x < 0 || c.x > w.width;

function leader(w: World, c: Creature) {
  let best = c;
  for (const o of w.creatures) if (o.alive && o.kind === c.kind && o.slot < best.slot) best = o;
  return best;
}

const trailPt = { x: 0, y: 0 };
/** The point `back` px behind the leader along the path its head actually swam. */
function trailPoint(lead: Creature, back: number) {
  let px = lead.x;
  let py = lead.y;
  let left = back;
  for (let k = 0; k < lead.trailN; k++) {
    const i = (lead.trailI - k + TRAIL_N) % TRAIL_N;
    const qx = lead.trail[i * 2];
    const qy = lead.trail[i * 2 + 1];
    const seg = Math.hypot(qx - px, qy - py);
    if (seg >= left && seg > 1e-6) {
      trailPt.x = px + ((qx - px) * left) / seg;
      trailPt.y = py + ((qy - py) * left) / seg;
      return trailPt;
    }
    left -= seg;
    px = qx;
    py = qy;
  }
  // Path too short (just spawned): continue straight back from the oldest point.
  const h = lead.heading;
  trailPt.x = px - Math.cos(h) * left;
  trailPt.y = py + Math.sin(h) * left;
  return trailPt;
}

/**
 * Hold a formation slot on the leader's own path, `back` px behind it, offset `up` px.
 * Because the slot moves along the path (not a fixed offset that jumps sides when the
 * leader turns), followers swing round the same arc the leader swam.
 */
function follow(c: Creature, lead: Creature, back: number, up: number, max: number) {
  const ld = lead.vx >= 0 ? 1 : -1;
  const p = trailPoint(lead, back);
  // A leader's leap is not a path to follow: the formation slot stays under water.
  const ty = lead.airborne ? Math.max(p.y + up, c.L * 0.3) : p.y + up;
  c.dvx = lead.vx + (p.x - c.x) * 0.9;
  c.dvy = (lead.airborne ? 0 : lead.vy) + (ty - c.y) * 0.9;
  const s = Math.hypot(c.dvx, c.dvy);
  if (s > max) {
    c.dvx *= max / s;
    c.dvy *= max / s;
  }
  c.dir = ld;
}

function separate(c: Creature, w: World, r: number, k: number) {
  for (const o of w.creatures) {
    if (o === c || !o.alive || o.kind !== c.kind) continue;
    const dx = c.x - o.x;
    const dy = c.y - o.y;
    const d = Math.hypot(dx, dy);
    if (d < r && d > 1e-3) {
      c.dvx += (dx / d) * k * (1 - d / r);
      c.dvy += (dy / d) * k * (1 - d / r);
    }
  }
}

function swimSpawn(top: number, bottom: number) {
  return (c: Creature, w: World) => {
    c.x = w.spawnX(c.kind, 0.08, 0.92);
    c.y = rand(top, bottom) * w.floorAt(c.x);
    c.dir = Math.random() < 0.5 ? 1 : -1;
    c.face = c.faceWant = c.dir;
    c.vx = c.dir * 10;
  };
}

/** Pod members start beside their leader. */
function podSpawn(top: number, bottom: number) {
  const solo = swimSpawn(top, bottom);
  return (c: Creature, w: World, i: number) => {
    const lead = w.creatures.find((o) => o.kind === c.kind && o.slot === 0);
    if (i === 0 || !lead) return solo(c, w);
    c.x = lead.x - lead.dir * c.L * 0.9 * i;
    c.y = lead.y + (i % 2 ? -1 : 1) * c.L * 0.3;
    c.dir = lead.dir;
    c.face = c.faceWant = c.dir;
  };
}

/** Screen position of a character in a creature's sprite (e.g. the anglerfish's lure). */
export function spriteSpot(c: Creature, w: World, rows: string[], ch: string) {
  const width = Math.max(...rows.map((r) => r.length));
  for (let r = 0; r < rows.length; r++) {
    const k = rows[r].indexOf(ch);
    if (k < 0) continue;
    const col = c.face < 0 ? width - 1 - k : k;
    return { x: c.x + (col + 0.5 - width / 2) * w.cw, y: c.y + (r + 0.5 - rows.length / 2) * w.ch };
  }
  return { x: c.x, y: c.y };
}

// ── shape helpers ──────────────────────────────────────────────────────

function hit(out: Shape, flag: number, shade: number) {
  out.flag = flag;
  out.shade = shade;
  return true;
}

/**
 * Lit from the surface: the body's cross-section is treated as a cylinder, so the light
 * from above-front wraps round the back and falls off toward the belly (and the very top
 * edge darkens slightly as it turns away), instead of a flat linear ramp.
 */
const lit = (w: number, top: number, bot: number) => {
  const ny = clamp(((w + bot) / (top + bot || 1)) * 2 - 1, -1, 1);
  const d = 0.72 * ny + 0.69 * Math.sqrt(1 - ny * ny);
  return 0.22 + 0.68 * clamp(d, 0, 1);
};

/** Half-thickness profile: rounds up to `h` at `peak`, eases down to `hEnd` at `end`; −1 past it. */
function prof(s: number, peak: number, h: number, end: number, hEnd: number, nose: number) {
  if (s < 0 || s > end) return -1;
  if (s < peak) return h * Math.pow(Math.sin(((s / peak) * Math.PI) / 2), nose);
  const k = (s - peak) / (end - peak);
  return hEnd + (h - hEnd) * (0.5 + 0.5 * Math.cos(k * Math.PI));
}

/** Horizontal tail flukes seen edge-on: a wedge widening to the tips. */
function flukes(s: number, w: number, start: number, span: number) {
  if (s < start || s > 1) return false;
  return Math.abs(w) < 0.012 + span * ((s - start) / (1 - start));
}

interface FishBody {
  thick: number;
  nose: number;
  peak: number;
  bill?: number;
  dorsal: [number, number, number, number];
  pect: [number, number, number, number];
  up: [number, number];
  low: [number, number];
  eye: [number, number, number];
  belly: number;
  /** Shark gill slits: from / to along the body (five slits). */
  gills?: [number, number];
}

/**
 * A fin: triangle base a–b and tip t, with the trailing edge (b→t) curved inward by
 * `sweep` (body lengths at mid-edge), which gives the falcate, swept-back look of real fins.
 */
function fin(s: number, w: number, ax: number, ay: number, bx: number, by: number, tx: number, ty: number, sweep: number) {
  if (!tri(s, w, ax, ay, bx, by, tx, ty)) return false;
  const d = segDist(s, w, bx, by, tx, ty);
  return d >= sweep * 4 * segT * (1 - segT);
}

/** Sharks and swordfish: torpedo body, dorsal, pectoral, crescent tail, white belly. */
function fishShape(p: FishBody) {
  const b0 = p.bill ?? 0;
  return (s: number, w: number, c: Creature, _t: number, out: Shape) => {
    if (s < 0 || s > 1.02) return false;
    if (s < b0) {
      // Swordfish bill: long, flat, a little below the body axis.
      return Math.abs(w + 0.004) < 0.006 + 0.008 * (s / b0) ? hit(out, F_BODY, 0.8) : false;
    }
    const h = prof((s - b0) / (1 - b0), p.peak, p.thick, 0.86, 0.016, p.nose);
    const top = h;
    const bot = h * 0.92;
    if (h > 0 && w <= top && w >= -bot) {
      if (Math.abs(s - p.eye[0]) < p.eye[2] && Math.abs(w - p.eye[1]) < p.eye[2] * 1.2) return hit(out, F_EYE, 0);
      if (p.gills && s > p.gills[0] && s < p.gills[1] && w < top * 0.5 && w > -bot * 0.45) {
        // Five slits, each a thin curved line.
        const g = ((s - p.gills[0]) / (p.gills[1] - p.gills[0])) * 4.6 + 0.2 - (w / top) * 0.25;
        if (Math.abs(g - Math.round(g)) < 0.11) return hit(out, F_MARK, 0.35);
      }
      if (c.open > 0.05 && s < p.eye[0] + 0.07 && w < -bot * 0.15 && w > -bot * 0.15 - c.open * 0.06) return hit(out, F_MOUTH, 0);
      if (w < -bot * p.belly) return hit(out, F_PALE, 0.7);
      return hit(out, F_BODY, lit(w, top, bot));
    }
    const flex = 1 + 0.12 * Math.sin(c.phase);
    const [d0, d1, dt, dw] = p.dorsal;
    if (fin(s, w, d0, 0.02, d1, 0.02, dt, dw, 0.018)) return hit(out, F_FIN, 0.62);
    const [q0, q1, qt, qw] = p.pect;
    if (fin(s, w, q0, -0.02, q1, -0.02, qt, qw, 0.014)) return hit(out, F_FIN, 0.38);
    // Crescent tail: both lobes swept back from the tail stalk.
    if (fin(s, w, 0.83, 0.012, 0.9, -0.004, p.up[0], p.up[1] * flex, 0.022)) return hit(out, F_FIN, 0.5);
    if (fin(s, w, 0.83, -0.012, 0.9, 0.004, p.low[0], p.low[1] * flex, 0.018)) return hit(out, F_FIN, 0.4);
    if (s > 0.83 && s < 0.92 && Math.abs(w) < 0.016) return hit(out, F_BODY, 0.5);
    return false;
  };
}


// ── HD model helpers ───────────────────────────────────────────────────

let segT = 0;
/** Distance from (px, py) to segment a→b; the position along it is left in `segT` (0…1). */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const L2 = dx * dx + dy * dy || 1e-9;
  segT = clamp(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1);
  return Math.hypot(px - ax - dx * segT, py - ay - dy * segT);
}

/** A tapered tube along a polyline [x, y, radius, …]; on a hit `tubeK` is the arc position (0…1) and `tubeN` the offset across it (−1…1). */
let tubeK = 0;
let tubeN = 0;
function tube(px: number, py: number, pts: number[]) {
  const n = pts.length / 3 - 1;
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const d = segDist(px, py, pts[o], pts[o + 1], pts[o + 3], pts[o + 4]);
    const r = pts[o + 2] + (pts[o + 5] - pts[o + 2]) * segT;
    if (d <= r) {
      tubeK = (i + segT) / n;
      // Which side of the axis: light from above makes the upper/front side brighter.
      const ax = pts[o + 3] - pts[o];
      const ay = pts[o + 4] - pts[o + 1];
      const side = Math.sign((px - pts[o]) * ay - (py - pts[o + 1]) * ax) || 1;
      tubeN = (side * d) / r;
      return true;
    }
  }
  return false;
}

/** Shade for a round cross-section seen from the side: `n` −1…1 across, 1 = facing the light. */
const roundLit = (n: number) => 0.22 + 0.68 * clamp(0.7 * n + 0.7 * Math.sqrt(Math.max(0, 1 - n * n)), 0, 1);

const ANGLER_LURE: [number, number] = [0.3, 0.27];

/** Anglerfish: a huge head and gaping underslung jaw full of needle teeth, a stubby body, and the glowing esca on its rod. */
function anglerHd(u: number, v: number, c: Creature, t: number, out: Shape) {
  const gape = 0.035 + c.aux * 0.16 + 0.012 * Math.sin(t * 0.8 + c.id);
  // Esca (the lure) and the rod (illicium) arching forward from the forehead.
  const [lx, ly] = ANGLER_LURE;
  const er = Math.hypot(u - lx, v - ly);
  if (er < 0.04) return hit(out, F_GLOW, 1 - er / 0.05);
  const rx = 0.02 + (lx - 0.02) * clamp((v - 0.13) / (ly - 0.13), 0, 1);
  const bow = 0.06 * Math.sin(Math.PI * clamp((v - 0.13) / (ly - 0.13), 0, 1));
  if (v > 0.13 && v < ly && Math.abs(u - rx + bow) < 0.009) return hit(out, F_FIN, 0.5);
  // Tail fin fanning behind the body.
  if (u < -0.3 && u > -0.5) {
    const k = (-0.3 - u) / 0.2;
    if (Math.abs(v + 0.03 + 0.02 * Math.sin(c.phase * 2)) < 0.04 + 0.1 * k) return hit(out, F_FIN, 0.45 + 0.1 * Math.sin(v * 40));
  }
  // Body: a rounded, heavy head tapering to the tail stalk.
  const bx = u - 0.0;
  const by = v + 0.03;
  const top = 0.17 * Math.sqrt(Math.max(0, 1 - ((bx - 0.02) / 0.34) ** 2));
  const bot = 0.15 * Math.sqrt(Math.max(0, 1 - ((bx - 0.02) / 0.34) ** 2));
  const inBody = by <= top && by >= -bot;
  // Mouth: the jaw line runs back from the front, opening downward; teeth line both jaws.
  const jawY = -0.035;
  if (u > 0.06 && u < 0.37) {
    const m = (u - 0.06) / 0.31;
    const open = gape * m;
    if (by < jawY && by > jawY - open && inBody) {
      const tooth = Math.abs(((u * 70) % 1) - 0.5) < 0.18;
      if (tooth && (by > jawY - 0.03 || by < jawY - open + 0.03)) return hit(out, F_PALE, 0.9);
      return hit(out, F_MOUTH, 0);
    }
    // Underbite: the lower jaw juts past the upper.
    if (by <= jawY - open && by > jawY - open - 0.05 && u < 0.39 && inBody === false && by > -bot - 0.04) return hit(out, F_BODY, 0.35);
  }
  if (!inBody) {
    // Small pectoral fin behind the head.
    if (tri(u, v, -0.08, -0.06, -0.02, -0.08, -0.15, -0.16)) return hit(out, F_FIN, 0.4);
    return false;
  }
  if (Math.hypot(u - 0.13, v - 0.06) < 0.028) return hit(out, F_EYE, 0);
  const n = clamp((by + bot) / (top + bot), 0, 1) * 2 - 1;
  // Mottled, warty skin.
  if (hash3(Math.floor(u * 26), Math.floor(v * 26), c.id) < 0.16) return hit(out, F_MARK, roundLit(n));
  return hit(out, F_BODY, roundLit(n) * 0.85);
}

/** Seahorse: upright, horse-like head with a tube snout, ringed bony trunk, curled prehensile tail and a fluttering dorsal fin. */
function seahorseHd(u: number, v: number, c: Creature, t: number, out: Shape) {
  const anchored = c.state === "tail anchored to kelp";
  // Eye and head.
  if (Math.hypot(u - 0.06, v - 0.5) < 0.03) return hit(out, F_EYE, 0);
  if (((u - 0.03) / 0.12) ** 2 + ((v - 0.5) / 0.09) ** 2 < 1) return hit(out, F_BODY, roundLit(clamp((v - 0.5) / 0.09, -1, 1)));
  // Tube snout and the little coronet on top of the head.
  if (segDist(u, v, 0.1, 0.49, 0.36, 0.44) < 0.035) return hit(out, F_BODY, 0.62);
  if (tri(u, v, -0.04, 0.56, 0.04, 0.57, -0.02, 0.66)) return hit(out, F_BODY, 0.7);
  // Dorsal fin on the back, rippling fast when swimming.
  const fan = anchored ? 0.3 : 1;
  if (u < -0.08 && u > -0.25 && v > -0.05 && v < 0.18) {
    const ripple = 0.03 * fan * Math.sin(v * 60 - t * 40);
    if (u > -0.2 + ripple - 0.06 * Math.sin(((v + 0.05) / 0.23) * Math.PI)) return hit(out, F_FIN, 0.55 + 0.25 * Math.sin(v * 90));
  }
  // Trunk and tail, ending in a curl.
  const curl = 0.08;
  const pts = [-0.01, 0.43, 0.075, -0.05, 0.3, 0.1, 0.0, 0.12, 0.15, 0.04, -0.06, 0.13, 0.0, -0.22, 0.085, -0.06, -0.36, 0.055, -0.05, -0.48, 0.035];
  if (tube(u, v, pts)) {
    // Bony rings across the trunk.
    if (Math.abs(((tubeK * 15) % 1) - 0.5) > 0.4) return hit(out, F_MARK, roundLit(-tubeN) * 0.9);
    return hit(out, F_BODY, roundLit(-tubeN));
  }
  const cx = 0.03;
  const cy = -0.52;
  const rr = Math.hypot(u - cx, v - cy);
  const ang = Math.atan2(v - cy, u - cx);
  // The curl sweeps from the back round under and up the front.
  if (Math.abs(rr - curl * (0.55 + 0.45 * ((ang + Math.PI) / (2 * Math.PI)))) < 0.028 && !(ang > 0.2 && ang < 2.2)) return hit(out, F_BODY, 0.5);
  return false;
}

/** Crab seen from the front: domed carapace, stalked eyes, two raised claws and four jointed legs a side. */
function crabHd(u: number, v: number, c: Creature, t: number, out: Shape) {
  const picking = c.state === "picking at the sand";
  const walk = picking ? 0 : 1;
  const au = Math.abs(u);
  const side = u >= 0 ? 1 : -1;
  // Eyes on stalks.
  if (Math.hypot(au - 0.07, v - 0.19) < 0.026) return hit(out, F_EYE, 0);
  if (au > 0.06 && au < 0.08 && v > 0.08 && v < 0.19) return hit(out, F_BODY, 0.6);
  // Carapace: domed on top, flatter below, with a dark rim.
  if (v > -0.09 && (u / 0.29) ** 2 + (v / (v > 0 ? 0.13 : 0.09)) ** 2 < 1) {
    const n = clamp(v / 0.13, -1, 1);
    if ((u / 0.29) ** 2 + (v / (v > 0 ? 0.13 : 0.09)) ** 2 > 0.82) return hit(out, F_MARK, 0.4);
    if (hash3(Math.floor(u * 40), Math.floor(v * 40), c.id) < 0.08) return hit(out, F_PALE, 0.5);
    return hit(out, F_BODY, roundLit(n));
  }
  // Claws: arm up and out, then a heavy pincer; picking claws dip to the sand in turn.
  const dip = picking ? 0.14 * Math.max(0, Math.sin(t * 6 + (side > 0 ? 0 : Math.PI))) : 0;
  const ex = 0.36;
  const ey = 0.13 - dip;
  if (segDist(au, v, 0.24, 0.0, 0.33, ey - 0.02) < 0.03) return hit(out, F_BODY, 0.55);
  const pr = Math.hypot((au - ex) / 0.075, (v - ey - 0.05) / 0.085);
  if (pr < 1) {
    // The gap between the fingers opens and closes.
    const snap = picking ? 0.5 + 0.5 * Math.sin(t * 12) : 0.3;
    if (v > ey + 0.06 && Math.abs(au - ex) < 0.012 + 0.02 * snap) return false;
    return hit(out, F_BODY, roundLit(clamp((v - ey - 0.05) / 0.085, -1, 1)) * 1.05);
  }
  // Legs: four a side, knee up, tip on the sand; walking legs step in alternation.
  for (let k = 0; k < 4; k++) {
    const ph = t * 16 + k * 1.6 + (side > 0 ? 0 : Math.PI) + c.id;
    const lift = walk * Math.max(0, Math.sin(ph)) * 0.05;
    const hx = 0.16 + k * 0.035;
    const kx = 0.3 + k * 0.045;
    const ky = 0.02 - k * 0.012 + lift;
    const tx = 0.36 + k * 0.05 + walk * 0.02 * Math.cos(ph);
    const ty = -0.27 + lift;
    if (segDist(au, v, hx, -0.05, kx, ky) < 0.017 || segDist(au, v, kx, ky, tx, ty) < 0.013) return hit(out, F_BODY, 0.42 + 0.08 * k);
  }
  return false;
}

// ── the cast ───────────────────────────────────────────────────────────

export const DEFS: Record<Kind, Def> = {
  // Sperm whale: deep-diving squid hunter. Clicks to echolocate (clicks speed up into a
  // "creak" as it closes in), and sleeps hanging vertically near the surface.
  sperm: {
    name: "Sperm whale", count: 1, size: (m) => Math.max(320, m * 0.6), depth: [0.62, 0.72],
    maxPitch: 1.2, turn: 0.7, beat: [0.6, 0.012], fear: 0.25,
    ext: [-0.02, 1.02, 0.18], tint: [150, 140, 136],
    gait: { mode: "fluke", amp: 0.075, hinge: 0.4, wave: 3.2 },
    swim: { cruise: 30, burst: 70, tHalf: 8, tauM: 1.3, glide: "up", ripple: 0.3 },
    spine: { n: 10, maxBend: [0.05, 0.1, 0.2], stiff: [26, 12], radius: 0.9 },
    spawn: (c, w) => {
      swimSpawn(0.25, 0.45)(c, w);
      go(c, "cruising");
    },
    think(c, w, dt) {
      c.hunger = Math.min(1, c.hunger + dt * 0.012);
      c.accel = 0.6;
      c.pitchLock = c.state === "drift-sleeping upright";
      c.open = Math.max(0, c.open - dt * 0.5);
      roam(c, w, c.L * 0.7, dt);
      switch (c.state) {
        case "diving to hunt squid": {
          const sq = near(w, c, "squid", w.span * 1.5);
          const hx = headX(c);
          const hy = headY(c);
          let d = Infinity;
          if (sq) {
            seek(c, sq.x, sq.y, 46);
            d = dist(hx, hy, sq.x, sq.y);
          } else {
            c.dvx = c.dir * 30;
            c.dvy = (w.floorAt(c.x) * 0.8 - c.y) * 0.3;
          }
          c.timer -= dt;
          if (c.timer <= 0) {
            c.timer = d < 350 ? 0.22 : 0.8;
            w.emit("click", hx, hy);
          }
          if (d < c.L * 0.6) c.open = Math.min(1, c.open + dt * 2);
          if (sq && d < c.L * 0.2) {
            if (Math.random() < 0.4) {
              w.kill(sq, 30);
              w.emit("eat", sq.x, sq.y);
              c.hunger = 0;
            } else {
              go(sq, "jetting away, inked");
              w.ink(sq.x, sq.y);
            }
            go(c, "surfacing to breathe");
          }
          if (c.stateT > 35) go(c, "surfacing to breathe");
          break;
        }
        case "surfacing to breathe":
          c.dvx = c.dir * 22;
          if (surfaceShown(w)) {
            // All the way up, till the back is just under the surface.
            c.dvy = Math.max(-34, (c.L * 0.12 - c.y) * 0.5);
            if (c.y < c.L * 0.2) go(c, "breathing at the surface");
            else if (c.stateT > 25) go(c, "cruising");
          } else {
            c.dvy = -28;
            if (c.y < w.floorAt(c.x) * 0.22 || c.stateT > 18) go(c, "cruising");
          }
          break;
        case "breathing at the surface": {
          // A few blows, angled forward to the left as a sperm whale's are, then down again.
          c.dvx = c.dir * 10;
          c.dvy = (c.L * 0.12 - c.y) * 1.2;
          c.timer -= dt;
          if (c.timer <= 0) {
            c.timer = rand(1.3, 1.8);
            const fx = c.face >= 0 ? 1 : -1;
            blow(w, headX(c) - fx * c.L * 0.03, c.y - c.L * 0.12, fx * 60, 150, 22, c.depth);
            stirSurface(c, w, 14);
          }
          if (c.stateT > 5) go(c, "cruising");
          break;
        }
        case "drift-sleeping upright":
          c.pitch += (1.45 - c.pitch) * Math.min(1, dt * 0.4);
          c.dvx = 0;
          c.dvy = Math.sin(c.stateT * 0.3) * 3;
          c.accel = 0.3;
          if (c.stateT > 20) go(c, "cruising");
          break;
        default:
          go(c, "cruising");
          cruise(c, dt, 26, 0.15);
          band(c, w, 0.18, 0.5);
          if (c.stateT > 22) go(c, c.hunger > 0.45 ? "diving to hunt squid" : "drift-sleeping upright");
      }
    },
    shape(s, w, c, _t, out) {
      if (s < 0 || s > 1) return false;
      let top: number;
      let bot: number;
      if (s < 0.36) {
        // The huge square head, with corners rounded off.
        const r = Math.min(1, Math.sqrt(s / 0.035));
        top = 0.12 * r;
        bot = 0.065 * r;
        // Narrow underslung lower jaw; it drops open on the strike.
        if (s > 0.05 && s < 0.34) {
          const jaw = -0.065 - c.open * 0.12 * ((0.34 - s) / 0.29);
          if (w < -0.065 && w > jaw) return hit(out, F_MOUTH, 0);
          if (w <= jaw && w > jaw - 0.024) return hit(out, F_PALE, 0.5);
        }
      } else {
        const h = prof(s, 0.36, 0.11, 0.87, 0.017, 1);
        top = h;
        bot = h * 0.85;
      }
      if (top > 0 && w <= top && w >= -bot) {
        if (Math.abs(s - 0.32) < 0.008 && Math.abs(w + 0.035) < 0.01) return hit(out, F_EYE, 0);
        if (s > 0.38 && hash3(Math.floor(s * 45), Math.floor(w * 35), c.id) < 0.14) return hit(out, F_MARK, 0.3);
        return hit(out, F_BODY, lit(w, top, bot));
      }
      if (tri(s, w, 0.58, 0.05, 0.7, 0.04, 0.64, 0.085)) return hit(out, F_FIN, 0.5);
      if (s > 0.7 && s < 0.84 && w > 0 && w < 0.03 + 0.012 * Math.sin(s * 140)) return hit(out, F_FIN, 0.45);
      if (tri(s, w, 0.33, -0.06, 0.38, -0.06, 0.41, -0.13)) return hit(out, F_FIN, 0.4);
      if (flukes(s, w, 0.85, 0.07)) return hit(out, F_FIN, 0.45);
      return false;
    },
  },

  // Humpback: slow glider and singer. Hunts cooperatively-famous style: dives under a
  // school, spirals up blowing a ring of bubbles that traps it, then lunges up through
  // the middle, throat pleats ballooning.
  humpback: {
    name: "Humpback whale", count: 1, size: (m) => Math.max(300, m * 0.55), depth: [0.64, 0.74],
    maxPitch: 1.3, turn: 0.8, beat: [0.6, 0.012], fear: 0.25,
    ext: [-0.02, 1.02, 0.4], tint: [120, 140, 170], pale: [215, 225, 235],
    gait: { mode: "fluke", amp: 0.08, hinge: 0.4, wave: 3.4 },
    swim: { cruise: 30, burst: 80, tHalf: 10, tauM: 1.3, ripple: 0.3 },
    spine: { n: 10, maxBend: [0.06, 0.12, 0.22], stiff: [26, 12], radius: 0.8 },
    spawn: (c, w) => {
      swimSpawn(0.2, 0.35)(c, w);
      go(c, "cruising");
    },
    think(c, w, dt) {
      c.hunger = Math.min(1, c.hunger + dt * 0.014);
      c.accel = 0.6;
      if (c.state !== "lunge feeding") c.open = Math.max(0, c.open - dt * 0.4);
      switch (c.state) {
        case "surfacing to breathe":
          c.dvx = c.dir * 20;
          c.dvy = Math.max(-34, (c.L * 0.1 - c.y) * 0.5);
          if (c.y < c.L * 0.18) go(c, "breathing at the surface");
          else if (c.stateT > 25) go(c, "cruising");
          break;
        case "breathing at the surface": {
          // Tall, bushy, straight-up blows from the blowhole behind the head.
          c.dvx = c.dir * 12;
          c.dvy = (c.L * 0.1 - c.y) * 1.2;
          c.timer -= dt;
          if (c.timer <= 0) {
            c.timer = rand(1.6, 2.2);
            const fx = c.face >= 0 ? 1 : -1;
            blow(w, c.x + fx * c.L * 0.27, c.y - c.L * 0.1, 0, 175, 38, c.depth);
            stirSurface(c, w, 14);
          }
          if (c.stateT > 6) go(c, "cruising");
          break;
        }
        case "singing":
          cruise(c, dt, 12, 0.1);
          band(c, w, 0.12, 0.42);
          roam(c, w, c.L * 0.8, dt);
          c.timer -= dt;
          if (c.timer <= 0) {
            c.timer = 2.4;
            w.emit("song", c.x, c.y);
          }
          if (c.stateT > 16) go(c, "cruising");
          break;
        case "diving under a school": {
          c.timer -= dt;
          if (c.timer <= 0) {
            c.timer = 1;
            const sc = w.school(c.tx, c.ty, 260, null);
            if (sc.n > 6) {
              c.tx = sc.x;
              c.ty = sc.y;
            }
          }
          const R = c.L * 0.3;
          if (seek(c, c.tx, c.ty + R, 45) < 70) {
            c.aux = HALF_PI;
            go(c, "blowing a bubble net");
          }
          if (c.stateT > 25) go(c, "cruising");
          break;
        }
        case "blowing a bubble net": {
          const R = c.L * 0.3;
          c.aux += dt * 0.6 * c.dir;
          seek(c, c.tx + Math.cos(c.aux) * R, c.ty + Math.sin(c.aux) * R * 0.7, 95);
          c.accel = 1.5;
          c.timer -= dt;
          if (c.timer <= 0) {
            c.timer = 0.07;
            w.bubble(headX(c), headY(c), c.depth);
          }
          w.herds.push({ x: c.tx, y: c.ty, r: R * 1.3 });
          if (c.stateT > TAU / 0.6) go(c, "lunge feeding");
          break;
        }
        case "lunge feeding":
          seek(c, c.tx, c.ty - c.L * 0.5, 120);
          c.accel = 2;
          c.open = Math.min(1, c.open + dt * 1.5);
          w.herds.push({ x: c.tx, y: c.ty, r: c.L * 0.3 });
          if (w.eatFish(headX(c), headY(c), c.L * 0.14, 6, null) > 0) c.hunger = Math.max(0, c.hunger - 0.08);
          if (c.stateT > 3.5) {
            c.hunger = 0;
            go(c, "cruising");
          }
          break;
        default:
          go(c, "cruising");
          cruise(c, dt, 24, 0.15);
          band(c, w, 0.12, 0.42);
          roam(c, w, c.L * 0.8, dt);
          if (c.stateT > 10 && Math.random() < dt * 0.04) go(c, "singing");
          // Up to breathe every minute or so (only where the surface is on screen).
          c.breachCd -= dt;
          if (surfaceShown(w) && c.breachCd <= 0 && c.stateT > 8) {
            c.breachCd = rand(45, 70);
            go(c, "surfacing to breathe");
            break;
          }
          c.timer -= dt;
          if (c.hunger > 0.5 && c.timer <= 0) {
            c.timer = 2;
            const sc = w.school(c.x, c.y, w.span * 0.6, null);
            if (sc.n > 14) {
              c.tx = sc.x;
              c.ty = sc.y;
              go(c, "diving under a school");
            }
          }
      }
    },
    shape(s, w, c, _t, out) {
      if (s < 0 || s > 1) return false;
      const h = prof(s, 0.3, 0.11, 0.87, 0.018, 0.35);
      if (h > 0) {
        const top = h * 0.9;
        const bot = h * 1.05 + (s < 0.48 ? c.open * 0.1 * Math.sin((Math.PI * s) / 0.48) : 0);
        if (w <= top && w >= -bot) {
          const mouth = 0.02 - s * 0.12;
          if (s < 0.28 && c.open > 0.05 && w < mouth && w > mouth - c.open * 0.07 * (1 - s / 0.28)) return hit(out, F_MOUTH, 0);
          if (Math.abs(s - 0.27) < 0.009 && Math.abs(w + 0.035) < 0.012) return hit(out, F_EYE, 0);
          if (s < 0.24 && w > top - 0.022 && Math.floor(s * 70) % 3 === 0) return hit(out, F_MARK, 0.3);
          if (s > 0.03 && s < 0.5 && w < mouth - 0.03 && w < -bot * 0.3) return hit(out, F_PALE, Math.floor(w * 90) % 2 ? 0.75 : 0.45);
          return hit(out, F_BODY, lit(w, top, bot));
        }
      }
      // Long white pectoral flippers, a third of the body.
      if (tri(s, w, 0.24, -0.05, 0.32, -0.06, 0.58, -0.34 + 0.03 * Math.sin(c.phase * 0.5))) return hit(out, F_PALE, 0.85);
      if (tri(s, w, 0.6, 0.05, 0.69, 0.04, 0.67, 0.085)) return hit(out, F_FIN, 0.5);
      if (flukes(s, w, 0.85, 0.08)) return hit(out, F_FIN, 0.45);
      return false;
    },
  },

  // Orca pod: travels in formation; hunts by "carousel feeding" — circling a school to
  // pack it into a tight ball, then taking turns tail-slapping into it.
  orca: {
    name: "Orca", count: 3, size: (m) => Math.max(170, m * 0.36), depth: [0.8, 0.9],
    maxPitch: 0.9, turn: 1.6, beat: [1.2, 0.02], fear: 0.7,
    ext: [-0.02, 1.02, 0.36], tint: [52, 56, 66], pale: [228, 232, 238],
    gait: { mode: "fluke", amp: 0.085, hinge: 0.42, wave: 3.6 },
    swim: { cruise: 45, burst: 140, tHalf: 3, tauM: 0.4, ripple: 0.3 },
    spine: { n: 10, maxBend: [0.06, 0.12, 0.22], stiff: [30, 14], radius: 0.6 },
    spawn: (c, w, i) => {
      podSpawn(0.25, 0.5)(c, w, i);
      go(c, "traveling as a pod");
    },
    think(c, w, dt) {
      const lead = leader(w, c);
      c.accel = 1.2;
      if (lead === c) {
        c.hunger = Math.min(1, c.hunger + dt * 0.02);
        c.modeT += dt;
        c.timer -= dt;
        if (c.mode === 0) {
          if (c.hunger > 0.5 && c.timer <= 0) {
            c.timer = 2;
            const sc = w.school(c.x, c.y, w.span * 0.7, false);
            if (sc.n > 15) {
              c.tx = sc.x;
              c.ty = sc.y;
              c.mode = 1;
              c.modeT = 0;
            }
          }
        } else {
          if (c.timer <= 0) {
            c.timer = 1.5;
            const sc = w.school(c.tx, c.ty, 300, false);
            if (sc.n > 4) {
              c.tx = sc.x;
              c.ty = sc.y;
            } else c.modeT = 99;
          }
          if (c.modeT > 22) {
            c.hunger = 0;
            c.mode = 0;
          }
        }
      }
      if (lead.mode === 0) {
        go(c, "traveling as a pod");
        if (lead === c) {
          cruise(c, dt, 55, 0.25);
          band(c, w, 0.15, 0.6);
          roam(c, w, c.L, dt);
        } else follow(c, lead, c.L * 0.9 * c.slot, (c.slot % 2 ? -1 : 1) * c.L * 0.3, 90);
      } else if (c.state === "tail-slapping the bait ball") {
        c.accel = 3;
        if (seek(c, lead.tx, lead.ty, 150) < 40 || c.stateT > 3) {
          w.emit("slap", lead.tx, lead.ty);
          w.eatFish(lead.tx, lead.ty, 70, 5, false);
          go(c, "carousel herding");
        }
      } else {
        go(c, "carousel herding");
        const R = 150;
        const podN = Math.max(1, w.creatures.filter((o) => o.alive && o.kind === "orca").length);
        const a = w.time * 0.9 + (c.slot * TAU) / podN;
        seek(c, lead.tx + Math.cos(a) * R, lead.ty + Math.sin(a) * R * 0.7, 110);
        w.herds.push({ x: lead.tx, y: lead.ty, r: R * 1.4 });
        if (c.stateT > 5 && Math.random() < dt * 0.12) go(c, "tail-slapping the bait ball");
      }
      separate(c, w, c.L * 0.5, 50);
    },
    shape(s, w, c, _t, out) {
      if (s < 0 || s > 1) return false;
      const h = prof(s, 0.3, 0.125, 0.87, 0.02, 0.45);
      if (h > 0 && w <= h && w >= -h) {
        if (Math.abs(s - 0.12) < 0.01 && Math.abs(w) < 0.012) return hit(out, F_EYE, 0);
        const patch = ((s - 0.17) / 0.06) ** 2 + ((w - 0.035) / 0.022) ** 2 < 1;
        const belly = w < -h * 0.35 && s < 0.6;
        const flank = s > 0.48 && s < 0.68 && w < -0.05 + (s - 0.48) * 0.5 && w > -h * 0.9;
        if (patch || belly || flank) return hit(out, F_PALE, 0.9);
        if (s > 0.47 && s < 0.6 && w > h * 0.55) return hit(out, F_BODY, 0.8); // grey saddle
        return hit(out, F_BODY, lit(w, h, h) * 0.6);
      }
      // Bull's tall straight dorsal; the cows' are shorter and curved.
      const tall = c.slot === 0;
      if (tri(s, w, 0.38, 0.07, 0.5, 0.06, tall ? 0.42 : 0.5, tall ? 0.34 : 0.2)) return hit(out, F_FIN, 0.4);
      if (tri(s, w, 0.2, -0.07, 0.3, -0.07, 0.3, -0.22)) return hit(out, F_FIN, 0.3);
      if (flukes(s, w, 0.85, 0.07)) return hit(out, F_FIN, 0.35);
      return false;
    },
  },

  // Dolphin pod: porpoises along, rides the bow wave of passing whales, gets curious about
  // the cursor, and herds fish to hunt.
  dolphin: {
    name: "Bottlenose dolphin", count: 4, size: (m) => Math.max(100, m * 0.2), depth: [0.86, 1],
    maxPitch: 0.8, turn: 2.6, beat: [1.6, 0.03], fear: 0.8,
    ext: [-0.02, 1.02, 0.24], tint: [150, 165, 185], pale: [215, 222, 232],
    gait: { mode: "fluke", amp: 0.09, hinge: 0.45, wave: 3.8 },
    swim: { cruise: 60, burst: 180, tHalf: 1.5, tauM: 0.2, ripple: 0.3 },
    spine: { n: 10, maxBend: [0.06, 0.12, 0.22], stiff: [30, 14], radius: 0.5 },
    spawn: (c, w, i) => {
      podSpawn(0.15, 0.4)(c, w, i);
      go(c, "porpoising along");
    },
    think(c, w, dt) {
      if (c.airborne) {
        go(c, "leaping out of the water");
        return;
      }
      const lead = leader(w, c);
      c.accel = 1.5;
      c.faceLock = false;
      if (lead === c) {
        c.hunger = Math.min(1, c.hunger + dt * 0.03);
        c.modeT += dt;
        c.timer -= dt;
        const p = w.pointer;
        if (c.mode !== 1 && c.timer <= 0 && p.active && dist(c.x, c.y, p.x, p.y) < 450) {
          c.mode = 1;
          c.modeT = 0;
        } else if (c.mode === 1 && (!p.active || c.modeT > 14)) {
          c.mode = 0;
          c.modeT = 0;
          c.timer = 8;
        } else if (c.mode === 0 && c.modeT > 6) {
          const whale = near(w, c, ["humpback", "sperm"], 700);
          if (whale && !offscreen(whale, w) && whale.state !== "drift-sleeping upright" && Math.random() < dt * 0.3) {
            c.mode = 2;
            c.modeT = 0;
            c.target = whale;
          } else if (c.hunger > 0.6) {
            const sc = w.school(c.x, c.y, 600, false);
            if (sc.n > 8) {
              c.tx = sc.x;
              c.ty = sc.y;
              c.mode = 3;
              c.modeT = 0;
            }
          }
        } else if ((c.mode === 2 && (c.modeT > 15 || offscreen(c.target as Creature, w))) || (c.mode === 3 && c.modeT > 10)) {
          if (c.mode === 3) c.hunger = 0.1;
          c.mode = 0;
          c.modeT = 0;
        }
      }
      const n = w.creatures.filter((o) => o.kind === "dolphin").length;
      if (lead.mode === 1) {
        go(c, "playing with you (curious)");
        const p = w.pointer;
        const a = w.time * 1.4 + (c.slot * TAU) / n;
        const R = 90 + c.slot * 22;
        seek(c, p.x + Math.cos(a) * R, p.y + Math.sin(a) * R * 0.6, 140);
      } else if (lead.mode === 2 && lead.target) {
        go(c, "bow-riding the whale");
        const wh = lead.target as Creature;
        const fx = fwdX(wh);
        const tx = headX(wh) + fx * (c.L * 0.4 + c.slot * c.L * 0.6);
        const ty = headY(wh) + 30 - c.slot * 18;
        c.dvx = wh.vx + (tx - c.x) * 1.2;
        c.dvy = wh.vy + (ty - c.y) * 1.2;
        // Bow-riders hold the whale's heading and trim position with speed, never by turning.
        c.faceLock = true;
        c.faceWant = wh.face >= 0 ? 1 : -1;
      } else if (lead.mode === 3) {
        go(c, "herding fish to hunt");
        if (lead === c && c.timer <= 0) {
          c.timer = 1;
          const sc = w.school(c.tx, c.ty, 250, false);
          if (sc.n > 3) {
            c.tx = sc.x;
            c.ty = sc.y;
          }
        }
        const a = (c.slot * TAU) / n + w.time * 0.7;
        seek(c, lead.tx + Math.cos(a) * 80, lead.ty + Math.sin(a) * 60, 120);
        if (w.eatFish(headX(c), headY(c), 14, 1, false)) c.hunger = Math.max(0, c.hunger - 0.2);
      } else {
        go(c, "porpoising along");
        c.breachCd -= dt;
        // Leaps need the surface on screen; the apex stays inside the sky band.
        const apex = clamp(w.surface.hMax, 18, 40);
        if (lead === c) {
          if (c.breachIn === -1 && surfaceShown(w)) {
            // Run up at the surface, then out.
            c.dvx = c.dir * 140;
            c.dvy = Math.max(-110, (c.L * 0.1 - c.y) * 1.5);
            if (c.y < c.L * 0.35 && c.vy < -20) {
              leap(c, w, apex);
              // The others may follow it out, each a beat later.
              for (const o of w.creatures) {
                if (o !== c && o.alive && o.kind === "dolphin" && !o.airborne && o.state === "porpoising along" && Math.random() < 0.6) o.breachIn = rand(0.25, 0.6);
              }
            } else if (c.breachCd < -10) {
              c.breachIn = 0;
              c.breachCd = rand(4, 8);
            }
          } else {
            cruise(c, dt, 85, 0.2);
            band(c, w, 0.1, 0.55);
            roam(c, w, c.L * 2, dt);
            if (surfaceShown(w) && c.breachCd <= 0 && Math.random() < dt * 0.3) c.breachIn = -1;
          }
        } else {
          follow(c, lead, c.L * 1.1 * c.slot, (c.slot % 2 ? -1 : 1) * c.L * 0.5, 140);
          if (c.breachIn > 0) {
            c.breachIn -= dt;
            if (c.breachIn <= 0) {
              c.breachIn = 0;
              if (c.y < c.L * 0.45 && surfaceShown(w)) leap(c, w, apex * rand(0.7, 1));
            }
          }
        }
        c.dvy += Math.sin(w.time * 2 + c.slot) * 55;
      }
      separate(c, w, c.L * 0.7, 60);
    },
    shape(s, w, _c, _t, out) {
      if (s < 0 || s > 1) return false;
      if (s < 0.07) return Math.abs(w + 0.018) < 0.016 + 0.012 * (s / 0.07) ? hit(out, w < -0.022 ? F_PALE : F_BODY, 0.6) : false;
      const h = prof((s - 0.05) / 0.95, 0.33, 0.1, 0.88, 0.016, 0.6);
      if (h > 0) {
        const top = h + (s < 0.2 ? 0.025 * Math.sin((Math.PI * (s - 0.05)) / 0.15) : 0); // melon
        const bot = h * 0.95;
        if (w <= top && w >= -bot) {
          if (Math.abs(s - 0.13) < 0.012 && Math.abs(w + 0.01) < 0.014) return hit(out, F_EYE, 0);
          if (w < -bot * 0.3) return hit(out, F_PALE, 0.8);
          return hit(out, F_BODY, lit(w, top, bot));
        }
      }
      if (tri(s, w, 0.4, 0.05, 0.55, 0.04, 0.56, 0.2)) return hit(out, F_FIN, 0.55);
      if (tri(s, w, 0.22, -0.05, 0.29, -0.05, 0.34, -0.16)) return hit(out, F_FIN, 0.4);
      if (flukes(s, w, 0.86, 0.06)) return hit(out, F_FIN, 0.45);
      return false;
    },
  },

  // Great white: patrols, stalks prey from below, then bursts up in an ambush strike.
  // Clears out when orcas show up (they do, in the wild).
  white: {
    name: "Great white shark", count: 1, size: (m) => Math.max(140, m * 0.29), depth: [0.86, 0.95],
    maxPitch: 0.9, turn: 1.4, beat: [2, 0.04], fear: 0.6,
    ext: [-0.02, 1.02, 0.24], tint: [150, 160, 176], pale: [222, 226, 232],
    gait: { mode: "lateral", amp: 0.2, hinge: 0.3, wave: 4.6 }, trim: 0.12,
    swim: { cruise: 38, burst: 180, tHalf: 2.5, tauM: 0.15, glide: "down", ripple: 0.4 },
    spine: { n: 10, maxBend: [0.08, 0.16, 0.26], stiff: [30, 14], radius: 0.6 },
    spawn: (c, w) => {
      swimSpawn(0.35, 0.7)(c, w);
      go(c, "patrolling");
    },
    think(c, w, dt) {
      c.hunger = Math.min(1, c.hunger + dt * 0.03);
      c.accel = 1;
      c.open = Math.max(0, c.open - dt * 1.5);
      const orca = near(w, c, "orca", 480);
      if (orca) {
        go(c, "fleeing orcas!");
        flee(c, orca.x, orca.y, 130);
        c.accel = 2;
        return;
      }
      switch (c.state) {
        case "stalking from below": {
          const f = c.target as Fish | null;
          if (!f || !f.alive || c.stateT > 14) {
            go(c, "patrolling");
            break;
          }
          const d = seek(c, f.x, f.y + 110, 46);
          if (d < 70 || (Math.abs(c.x - f.x) < 60 && c.y > f.y + 50)) go(c, "ambush strike from below");
          break;
        }
        case "ambush strike from below": {
          const f = c.target as Fish | null;
          if (f && f.alive) seek(c, f.x + f.vx * 0.3, f.y + f.vy * 0.3, 175);
          c.accel = 3;
          c.open = Math.min(1, c.open + dt * 4);
          if (w.eatFish(headX(c), headY(c), 20, 2, false)) c.hunger = Math.max(0, c.hunger - 0.35);
          if (c.stateT > 2.2) go(c, "patrolling");
          break;
        }
        default:
          go(c, "patrolling");
          cruise(c, dt, 38, 0.3);
          band(c, w, 0.25, 0.8);
          roam(c, w, c.L * 0.4, dt, 0.02);
          c.timer -= dt;
          if (c.hunger > 0.45 && c.timer <= 0) {
            c.timer = 1;
            const f = w.prey(c.x, c.y, 520, false);
            if (f) {
              c.target = f;
              go(c, "stalking from below");
            }
          }
      }
    },
    shape: fishShape({
      thick: 0.105, nose: 0.55, peak: 0.22,
      dorsal: [0.36, 0.5, 0.46, 0.22], pect: [0.22, 0.32, 0.37, -0.21],
      up: [1, 0.19], low: [0.97, -0.15], eye: [0.075, 0.03, 0.012], belly: 0.2, gills: [0.19, 0.26],
    }),
  },

  // Hammerheads: school in loose groups by day, then sweep the seabed with their wide
  // heads, scanning for prey buried in the sand by its electric field.
  hammer: {
    name: "Hammerhead shark", count: 2, size: (m) => Math.max(130, m * 0.27), depth: [0.76, 0.86],
    maxPitch: 0.8, turn: 1.6, beat: [2, 0.04], fear: 0.6,
    ext: [-0.02, 1.02, 0.28], tint: [150, 150, 136], pale: [215, 215, 205],
    gait: { mode: "lateral", amp: 0.22, hinge: 0.28, wave: 4.8 }, trim: 0.1,
    swim: { cruise: 40, burst: 140, tHalf: 2, tauM: 0.15, glide: "down", ripple: 0.4 },
    spine: { n: 10, maxBend: [0.08, 0.16, 0.26], stiff: [30, 14], radius: 0.5 },
    spawn: (c, w, i) => {
      podSpawn(0.35, 0.6)(c, w, i);
      go(c, "schooling");
    },
    think(c, w, dt) {
      c.accel = 1;
      c.pitchLock = false;
      const orca = near(w, c, "orca", 450);
      if (orca) {
        go(c, "fleeing orcas!");
        flee(c, orca.x, orca.y, 130);
        return;
      }
      const lead = leader(w, c);
      if (lead === c) {
        c.modeT += dt;
        if (c.modeT > (c.mode ? 16 : 22)) {
          c.mode = c.mode ? 0 : 1;
          c.modeT = 0;
        }
      }
      if (lead.mode === 0) {
        go(c, "schooling");
        if (lead === c) {
          cruise(c, dt, 40, 0.25);
          band(c, w, 0.25, 0.6);
          roam(c, w, c.L * 0.5, dt);
        } else follow(c, lead, c.L * 0.8, -c.L * 0.25, 70);
      } else {
        go(c, "scanning the seabed (electroreception)");
        if (lead === c) {
          c.dvx = c.dir * 34;
          roam(c, w, c.L * 0.5, dt);
        } else c.dvx = lead.vx + (lead.x - (lead.vx >= 0 ? 1 : -1) * c.L * 1.2 - c.x) * 0.5;
        c.dvy = (w.floorAt(c.x) - c.L * 0.22 - 10 - c.y) * 0.8;
        // Head sweeping side to side like a metal detector.
        c.pitchLock = true;
        c.pitch = 0.18 * Math.sin(w.time * 2.6 + c.slot);
        w.eatFish(headX(c), headY(c), 16, 1, false);
      }
    },
    shape: fishShape({
      thick: 0.085, nose: 0.25, peak: 0.2,
      dorsal: [0.3, 0.42, 0.4, 0.27], pect: [0.2, 0.29, 0.33, -0.17],
      up: [1, 0.22], low: [0.95, -0.1], eye: [0.012, 0, 0.014], belly: 0.3, gills: [0.17, 0.24],
    }),
  },

  // Swordfish: deep by day, rises to feed at night; slashes through schools with its bill
  // to stun fish, then circles back to pick them up.
  sword: {
    name: "Swordfish", count: 1, size: (m) => Math.max(120, m * 0.24), depth: [0.8, 0.9],
    maxPitch: 0.8, turn: 1.8, beat: [2.2, 0.04], fear: 0.6,
    ext: [-0.02, 1.02, 0.22], tint: [120, 110, 160], pale: [210, 215, 228],
    gait: { mode: "lateral", amp: 0.17, hinge: 0.68, wave: 2.4 },
    swim: { cruise: 50, burst: 220, tHalf: 2, tauM: 0.15, ripple: 0.4 },
    spine: { n: 10, maxBend: [0.04, 0.08, 0.22], stiff: [40, 18], radius: 0.7 },
    spawn: (c, w) => {
      swimSpawn(0.6, 0.8)(c, w);
      go(c, "resting in the deep by day");
    },
    think(c, w, dt) {
      c.hunger = Math.min(1, c.hunger + dt * 0.025);
      c.accel = 1.2;
      c.pitchLock = false;
      const night = w.night;
      const idle = night > 0.5 ? "feeding near the surface at night" : "resting in the deep by day";
      switch (c.state) {
        case "slashing through a school": {
          c.accel = 3;
          if (seek(c, c.tx, c.ty, 210) < 90) {
            c.pitchLock = true;
            c.pitch = 0.35 * Math.sin(w.time * 14);
            if (w.eatFish(headX(c), headY(c), 26, 3, false)) c.hunger = 0;
          }
          if (c.stateT > 3) go(c, "circling back for stunned fish");
          break;
        }
        case "circling back for stunned fish":
          seek(c, c.tx, c.ty, 60);
          w.eatFish(headX(c), headY(c), 18, 1, false);
          if (c.stateT > 4) go(c, idle);
          break;
        default: {
          go(c, idle);
          cruise(c, dt, 50, 0.25);
          roam(c, w, c.L * 0.5, dt);
          const top = 0.66 - 0.48 * night;
          band(c, w, top, top + 0.2);
          c.timer -= dt;
          if (c.hunger > 0.4 && c.timer <= 0) {
            c.timer = 1.5;
            const sc = w.school(c.x, c.y, 450, false);
            if (sc.n > 8) {
              c.tx = sc.x;
              c.ty = sc.y;
              go(c, "slashing through a school");
            }
          }
        }
      }
    },
    shape: fishShape({
      thick: 0.085, nose: 0.5, peak: 0.3, bill: 0.27,
      dorsal: [0.3, 0.4, 0.33, 0.21], pect: [0.36, 0.42, 0.46, -0.12],
      up: [1, 0.2], low: [1, -0.2], eye: [0.3, 0.015, 0.014], belly: 0.1,
    }),
  },

  // Manta ray: glides on slow wingbeats; over a krill swarm it somersaults, looping
  // backwards again and again through the food.
  manta: {
    name: "Manta ray", count: 1, size: (m) => Math.max(130, m * 0.27), depth: [0.76, 0.86],
    maxPitch: 0.7, turn: 1, beat: [1.4, 0.01], fear: 0.2,
    ext: [-0.02, 1.02, 0.36], tint: [70, 76, 92], pale: [220, 225, 232],
    swim: { cruise: 30, burst: 80, tHalf: 4, tauM: 0.5, ripple: 0.2 },
    spawn: (c, w) => {
      swimSpawn(0.2, 0.5)(c, w);
      go(c, "gliding");
    },
    think(c, w, dt) {
      c.accel = 0.8;
      if (c.state === "somersault feeding on krill") {
        c.pitchLock = c.faceLock = true;
        c.pitch += dt * 1.8;
        c.dvx = fwdX(c) * 40 + (c.tx - c.x) * 0.15;
        c.dvy = fwdY(c) * 40 + (c.ty - c.y) * 0.15;
        w.eatFish(headX(c), headY(c), 34, 2, true);
        c.timer -= dt;
        if (c.timer <= 0) {
          c.timer = 2;
          const sc = w.school(c.tx, c.ty, 200, true);
          if (sc.n > 3) {
            c.tx = sc.x;
            c.ty = sc.y;
          } else c.stateT = 99;
        }
        if (c.stateT > 14) {
          c.pitch = Math.atan2(Math.sin(c.pitch), Math.cos(c.pitch));
          c.pitchLock = c.faceLock = false;
          go(c, "gliding");
        }
        return;
      }
      go(c, "gliding");
      cruise(c, dt, 30, 0.25);
      band(c, w, 0.15, 0.6);
      roam(c, w, c.L * 0.6, dt);
      c.timer -= dt;
      if (c.timer <= 0) {
        c.timer = 2;
        const sc = w.school(c.x, c.y, 500, true);
        if (sc.n > 10) {
          c.tx = sc.x;
          c.ty = sc.y;
          go(c, "somersault feeding on krill");
        }
      }
    },
    shape(s, w, c, _t, out) {
      if (s < 0 || s > 1) return false;
      const flap = Math.sin(c.phase);
      if (Math.abs(s - 0.07) < 0.012 && Math.abs(w - 0.012) < 0.012) return hit(out, F_EYE, 0);
      if (s < 0.08 && tri(s, w, 0, -0.02, 0.07, -0.005, 0.07, -0.055)) return hit(out, F_FIN, 0.4); // cephalic fins
      if (s >= 0.04 && s <= 0.42) {
        const h = 0.04 * Math.sqrt(Math.sin((Math.PI * (s - 0.04)) / 0.38));
        if (Math.abs(w) <= h) return hit(out, w < -h * 0.2 ? F_PALE : F_BODY, lit(w, h, h));
      }
      // The near wing, swinging up and down; its white underside shows on the downstroke.
      if (tri(s, w, 0.06, 0, 0.4, 0, 0.22 - 0.04 * flap, 0.34 * flap)) return hit(out, flap < 0 ? F_PALE : F_BODY, 0.35 + 0.3 * Math.abs(flap));
      if (s > 0.42 && Math.abs(w) < 0.008) return hit(out, F_BODY, 0.4);
      return false;
    },
  },

  // Sea turtle: slow paddler, surfaces to breathe every minute or so, eats jellyfish.
  turtle: {
    name: "Sea turtle", count: 1, size: (m) => Math.max(80, m * 0.15), depth: [0.9, 1],
    maxPitch: 0.9, turn: 1.2, beat: [1.2, 0.02], fear: 0,
    ext: [-0.04, 0.96, 0.4], tint: [150, 140, 90], pale: [215, 200, 150],
    swim: { cruise: 25, burst: 70, tHalf: 1.5, tauM: 0.4, ripple: 0.3 },
    spawn: (c, w) => {
      swimSpawn(0.25, 0.6)(c, w);
      c.aux = rand(0.3, 1);
      go(c, "cruising");
    },
    think(c, w, dt) {
      c.accel = 0.7;
      c.aux = Math.max(0, c.aux - dt / 70);
      c.hunger = Math.min(1, c.hunger + dt * 0.02);
      switch (c.state) {
        case "surfacing to breathe":
          seek(c, c.x + c.dir * 50, 10, 28);
          if (c.y < 30) {
            c.aux = 1;
            for (let i = 0; i < 6; i++) w.bubble(headX(c), headY(c), c.depth);
            if (surfaceShown(w)) w.surface.impulse(headX(c), 25, 10);
            go(c, "diving back down");
          }
          break;
        case "diving back down":
          c.dvx = c.dir * 20;
          c.dvy = 18;
          if (c.stateT > 7) go(c, "cruising");
          break;
        case "hunting jellyfish": {
          const j = c.target as Creature | null;
          if (!j || !j.alive || c.stateT > 20) {
            go(c, "cruising");
            break;
          }
          if (seek(c, j.x, j.y, 26) < c.L * 0.35) {
            w.kill(j, 25);
            w.emit("eat", j.x, j.y);
            c.hunger = 0;
            go(c, "munching a jellyfish");
          }
          break;
        }
        case "munching a jellyfish":
          c.dvx = c.dir * 5;
          c.dvy = 0;
          if (c.stateT > 3) go(c, "cruising");
          break;
        default:
          go(c, "cruising");
          cruise(c, dt, 20, 0.3);
          band(c, w, 0.2, 0.7);
          roam(c, w, c.L * 0.6, dt);
          if (c.aux < 0.12) go(c, "surfacing to breathe");
          else if (c.hunger > 0.5) {
            const j = near(w, c, "jelly", 500);
            if (j) {
              c.target = j;
              go(c, "hunting jellyfish");
            }
          }
      }
    },
    shape(s, w, c, _t, out) {
      if (s > 0.2 && s < 0.78) {
        const x = (s - 0.49) / 0.29;
        const top = 0.2 * Math.sqrt(Math.max(0, 1 - x * x));
        if (w <= top && w >= -0.035) {
          if (w < -0.012) return hit(out, F_PALE, 0.55); // plastron
          const seam = Math.abs(w - top * 0.5) < 0.01 || (w > 0 && Math.abs((((s - 0.2) * 9) % 1) - 0.5) > 0.44);
          return seam ? hit(out, F_MARK, 0.3) : hit(out, F_BODY, lit(w, top, 0.035));
        }
      }
      if (((s - 0.11) / 0.1) ** 2 + ((w - 0.005) / 0.045) ** 2 < 1) {
        if (((s - 0.065) / 0.016) ** 2 + ((w - 0.015) / 0.012) ** 2 < 1) return hit(out, F_EYE, 0);
        return hit(out, F_BODY, 0.55);
      }
      // Front flippers row like wings; small rear flippers steer.
      const th = 0.55 + 0.6 * Math.sin(c.phase);
      if (tri(s, w, 0.27, -0.02, 0.4, -0.02, 0.33 + 0.3 * Math.cos(th), -0.02 - 0.3 * Math.sin(th))) return hit(out, F_FIN, 0.5);
      if (tri(s, w, 0.74, -0.02, 0.8, -0.02, 0.9, -0.07)) return hit(out, F_FIN, 0.45);
      return false;
    },
  },

  // Giant squid: lurks deep, moves by jet pulses (mantle squeezes, water shoots out),
  // creeps up on prey arms-first and snaps out its two long tentacles. Inks and jets
  // when a sperm whale comes for it.
  squid: {
    name: "Giant squid", count: 1, size: (m) => Math.max(190, m * 0.42), depth: [0.8, 0.9],
    maxPitch: 1.2, turn: 2, beat: [1.4, 0.01], fear: 0.5,
    ext: [-0.02, 1.36, 0.16], tint: [200, 90, 80], pale: [240, 180, 170],
    spawn: (c, w) => {
      swimSpawn(0.6, 0.85)(c, w);
      go(c, "lurking in the deep");
    },
    think(c, w, dt) {
      c.hunger = Math.min(1, c.hunger + dt * 0.02);
      const inked = c.state === "jetting away, inked";
      // Jet strokes: the speed comes from each mantle squeeze and coasts down between them.
      c.accel = 6;
      const jet = mantleJet(c, dt, inked ? 0.7 : 1.6, inked ? 1.25 : 1);
      const whale = near(w, c, "sperm", 420);
      if (whale && !inked) {
        go(c, "jetting away, inked");
        w.ink(c.x, c.y);
      }
      switch (c.state) {
        case "jetting away, inked": {
          c.reverse = false;
          c.open = Math.max(0, c.open - dt * 3);
          const fx = whale ? whale.x : c.x - c.dir * 100;
          const fy = whale ? whale.y : c.y;
          const dx = c.x - fx;
          const dy = c.y - fy;
          const d = Math.hypot(dx, dy) || 1;
          const v = 15 + jet;
          c.dvx = (dx / d) * v;
          c.dvy = (dy / d) * v;
          if (!whale && c.stateT > 4) go(c, "lurking in the deep");
          break;
        }
        case "hunting (arms first)": {
          const f = c.target as Fish | null;
          c.reverse = true;
          if (!f || !f.alive || c.stateT > 10) {
            go(c, "lurking in the deep");
            break;
          }
          if (seek(c, f.x, f.y, 32) < c.L * 0.7) c.open = Math.min(1, c.open + dt * 5);
          // The tentacle clubs reach out ahead of the arms.
          const s = 0.98 + 0.35 * c.open;
          const tipX = c.x + fwdX(c) * (0.5 - s) * c.L;
          const tipY = c.y + fwdY(c) * (0.5 - s) * c.L;
          if (c.open > 0.6 && w.eatFish(tipX, tipY, 26, 1, false)) {
            c.hunger = 0;
            go(c, "lurking in the deep");
          }
          break;
        }
        default:
          go(c, "lurking in the deep");
          c.reverse = false;
          c.open = Math.max(0, c.open - dt * 2);
          roam(c, w, c.L * 0.5, dt, 0.03);
          smoothWander(c, dt, 1);
          c.dvx = c.dir * (6 + jet * 0.55);
          c.dvy = c.wander * 10;
          band(c, w, 0.5, 0.88);
          if (c.hunger > 0.4 && Math.random() < dt) {
            const f = w.prey(c.x, c.y, 260, false);
            if (f) {
              c.target = f;
              go(c, "hunting (arms first)");
            }
          }
      }
    },
    shape(s, w, c, t, out) {
      if (s < 0 || s > 1 + c.open * 0.36) return false;
      if (s < 0.38) {
        const h = 0.085 * Math.pow(s / 0.38, 0.6) * (1 - 0.25 * c.aux);
        if (Math.abs(w) <= h) {
          const spot = hash3(Math.floor(s * 50), Math.floor(w * 40), Math.floor(t * 3)) < 0.1;
          return hit(out, spot ? F_MARK : F_BODY, lit(w, h, h));
        }
        if (s < 0.14 && Math.abs(w) < 0.1 * Math.sin((Math.PI * s) / 0.14) * (1 + 0.15 * Math.sin(c.phase * 2))) return hit(out, F_FIN, 0.45);
        return false;
      }
      if (s < 0.45) {
        if (((s - 0.41) / 0.022) ** 2 + ((w - 0.012) / 0.022) ** 2 < 1) return hit(out, F_EYE, 0);
        if (Math.abs(w) < 0.05) return hit(out, F_BODY, lit(w, 0.05, 0.05));
      }
      const k = (s - 0.44) / 0.32;
      if (k <= 1) {
        for (let a = 0; a < 4; a++) {
          const wa = (a - 1.5) * 0.02 * (1 + k * 1.5) + 0.014 * Math.sin(c.phase * 1.3 + s * 14 + a);
          if (Math.abs(w - wa) < 0.016 * (1 - k * 0.6)) return hit(out, F_BODY, 0.45);
        }
      }
      const end = 0.98 + c.open * 0.35;
      for (let a = 0; a < 2; a++) {
        const wa = (a ? 0.012 : -0.012) + 0.016 * Math.sin(c.phase + s * 9 + a * 2);
        if (s <= end && Math.abs(w - wa) < (s > end - 0.08 ? 0.02 : 0.009)) return hit(out, F_BODY, 0.5);
      }
      return false;
    },
  },

  // Octopus: crawls the seabed on its arms, forages, hunts crabs, camouflages when a
  // predator is near, and if one gets too close, blasts out ink and jets away.
  octopus: {
    name: "Octopus", count: 1, size: (m) => Math.max(80, m * 0.15), depth: [1, 1],
    maxPitch: 1.7, turn: 2, beat: [1, 0.02], fear: 0.2,
    ext: [-0.02, 1.02, 0.5], tint: [220, 100, 70], pale: [240, 190, 170], seabed: true,
    spawn: (c, w, i) => {
      const rock = w.rocks.length ? w.rocks[(w.rocks.length - 1 - (i % w.rocks.length) + w.rocks.length) % w.rocks.length] : undefined;
      const spread = i === 0 ? 0.6 : 0.4 + ((i * 0.37) % 0.6);
      c.x = rock ? clamp(rock.x + (i % 2 === 0 ? 1 : -1) * rock.w * spread, 60, w.width - 60) : rand(0.15, 0.85) * w.width;
      c.y = w.floorAt(c.x) - c.L * 0.47;
      c.pitch = HALF_PI;
      c.dir = i % 2 === 0 ? 1 : -1;
      go(c, "crawling");
    },
    think(c, w, dt) {
      c.accel = 2;
      const floorY = w.floorAt(c.x) - c.L * 0.47;
      const threat = near(w, c, ["white", "hammer", "dolphin"], 300);
      const d = threat ? dist(c.x, c.y, threat.x, threat.y) : Infinity;
      const escaping = c.state === "jetting away (ink!)" || c.state === "settling back down";
      if (!escaping && d < 130) {
        go(c, "jetting away (ink!)");
        w.ink(c.x, c.y);
      }
      if (c.state !== "camouflaged") c.camo = Math.max(0, c.camo - dt * 0.6);
      switch (c.state) {
        case "jetting away (ink!)": {
          c.pitchLock = c.faceLock = false;
          c.open = Math.min(1, c.open + dt * 4);
          const away = threat ? Math.sign(c.x - threat.x) || 1 : c.dir;
          c.dvx = away * 110;
          c.dvy = -70;
          if (c.stateT > 1.4) go(c, "settling back down");
          break;
        }
        case "settling back down":
          c.open = Math.max(0, c.open - dt * 0.8);
          c.dvx = 0;
          c.dvy = 25;
          c.accel = 0.8;
          c.pitchLock = true;
          c.pitch += (HALF_PI - c.pitch) * Math.min(1, dt * 1.5);
          if (c.y >= floorY - 2) go(c, "crawling");
          break;
        case "camouflaged":
          c.dvx = 0;
          c.dvy = (floorY - c.y) * 3;
          c.camo = Math.min(1, c.camo + dt * 0.7);
          if (d > 300 && c.stateT > 4) go(c, "crawling");
          break;
        case "stalking a crab": {
          const crab = c.target as Creature | null;
          if (!crab || !crab.alive || c.stateT > 12) {
            go(c, "crawling");
            break;
          }
          c.dvx = Math.sign(crab.x - c.x) * 30;
          c.dvy = (floorY - c.y) * 3;
          if (Math.abs(crab.x - c.x) < c.L * 0.3) {
            w.kill(crab, 30);
            w.emit("eat", crab.x, crab.y);
            go(c, "eating a crab");
          }
          break;
        }
        default:
          c.pitchLock = c.faceLock = true;
          c.pitch = HALF_PI;
          c.face = c.faceWant = 1;
          c.open = Math.max(0, c.open - dt);
          c.dvy = (floorY - c.y) * 3;
          if (c.state === "crawling" || c.state === "") {
            go(c, "crawling");
            c.dvx = c.dir * 16 * (0.5 + 0.5 * Math.sin(w.time * 2.4));
            if (c.x < 60) c.dir = 1;
            else if (c.x > w.width - 60) c.dir = -1;
            if (d < 300) go(c, "camouflaged");
            else if (Math.random() < dt * 0.08) go(c, "foraging with its arms");
            else {
              const crab = near(w, c, "crab", 220);
              if (crab && crab.state !== "fleeing the octopus!") {
                c.target = crab;
                go(c, "stalking a crab");
              }
            }
          } else {
            c.dvx = 0;
            if (c.stateT > 5) go(c, "crawling");
          }
      }
      octoPose(c, w, dt);
    },
    shape(s, w, c, _t, out) {
      if (s < -0.02 || s > 1.02) return false;
      const S = c.soft;
      if (S.length < O_SIZE) return false;
      const b = S[O_BLEND];
      const dir = S[O_DIR];
      // Arms in front of the body are tested first; the rest are hidden behind the mantle.
      for (let a = 0; a < O_ARMS; a++) if (O_FRONT[a] && octoArm(S, a, s, w, out)) return true;
      // Mantle: a soft bag resting back over the arm crown on the floor, streamlined ahead
      // of the arms when jetting; it breathes.
      const breath = 1 + 0.05 * Math.sin(S[O_T] * 1.7);
      // Lying back over the arms at about 50°: rotate into the bag's own axes.
      const ms = lerp(0.2, 0.76, b);
      const mw0 = lerp(0, dir * 0.15, b);
      const rs = lerp(0.2, 0.16, b) * breath;
      const rw = lerp(0.11, 0.1, b) * breath * (1 - 0.25 * c.open);
      const ang = -0.9 * b * dir;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const ds = s - ms;
      const dw = w - mw0;
      const as = ds * ca + dw * sa;
      const wl = -ds * sa + dw * ca;
      if ((as / rs) ** 2 + (wl / rw) ** 2 < 1) {
        if (hash3(Math.floor(s * 40), Math.floor(w * 40), c.id) < 0.18) return hit(out, F_MARK, 0.3);
        return hit(out, F_BODY, lit(wl, rw, rw));
      }
      // Head between the mantle and the arms, eyes on top, looking forward.
      const hs = lerp(0.4, 0.86, b);
      const hw = lerp(0, -dir * 0.05, b);
      if (((s - hs) / 0.07) ** 2 + ((w - hw) / 0.09) ** 2 < 1) {
        const es = hs - 0.035;
        const ew = hw - dir * 0.045 * b + 0.05 * (1 - b);
        if (((s - es) / 0.022) ** 2 + ((w - ew) / 0.022) ** 2 < 1) return hit(out, F_EYE, 0);
        return hit(out, F_BODY, 0.55);
      }
      for (let a = 0; a < O_ARMS; a++) if (!O_FRONT[a] && octoArm(S, a, s, w, out)) return true;
      return false;
    },
  },

  // Moon jellyfish: rhythmic bell pulses, otherwise drifting with the current. Glows.
  jelly: {
    name: "Moon jellyfish", count: 6, size: (m) => Math.max(55, m * 0.11), depth: [0.7, 1],
    maxPitch: 2, turn: 1, beat: [1.2, 0.02], fear: 0,
    ext: [-0.02, 1.02, 0.42], tint: [180, 170, 255],
    glow: [[180, 160, 255], [120, 220, 255], [255, 160, 220]],
    spawn: (c, w) => {
      c.x = w.spawnX(c.kind, 0.05, 0.95);
      c.y = rand(0.2, 0.7) * w.floorAt(c.x);
      c.pitch = HALF_PI;
      c.home = rand(0, 3);
      c.soft = new Float32Array(0);
    },
    think(c, w, dt) {
      c.faceLock = c.pitchLock = true;
      c.face = c.faceWant = 1;
      // The velocity below is the jelly's own; the integrator just applies it.
      c.accel = 40;
      jellyStep(c, w, dt);
      go(c, c.aux > 0.15 ? "pulsing its bell" : "drifting with the current");
      if (c.x < -60) c.x = w.width + 50;
      else if (c.x > w.width + 60) c.x = -50;
    },
    shape(s, w, c, _t, out) {
      if (s < -0.02 || s > 1.02) return false;
      const S = c.soft;
      if (S.length < J_SIZE) return false;
      const ct = c.aux; // bell contraction, −0.15 (over-relaxed) … 1 (fully contracted)
      // Contracted: a taller, narrower dome with the margin pulled in; relaxed: flatter and wider.
      const bh = 0.27 * (1 + 0.18 * ct);
      const R = 0.27 * (1 - 0.24 * ct);
      const aw = Math.abs(w);
      if (s < bh) {
        const x = clamp(s / bh, 0, 1);
        // Dome profile; the margin flares out when relaxed and curls in when contracted.
        const flare = 1 + (0.1 - 0.16 * ct) * x ** 6;
        const half = R * Math.sqrt(Math.max(0, 1 - (1 - x) * (1 - x))) * flare;
        if (aw > half) return false;
        // Hollow underneath (subumbrella): the jelly is a bell, not a disc.
        const cav = R * 0.78 * Math.sqrt(Math.max(0, 1 - ((1 - x) / 0.55) ** 2));
        const inCav = x > 0.45 && aw < cav;
        // The four horseshoe gonads glow brightest.
        const gonad = ((s - bh * 0.55) / 0.04) ** 2 + ((aw - R * 0.42) / 0.05) ** 2 < 1;
        if (gonad) return hit(out, F_GLOW, 1);
        if (inCav) return hit(out, F_GLOW, 0.3 + 0.15 * ct);
        return hit(out, F_GLOW, half - aw < 0.03 ? 0.85 : 0.42 + 0.3 * ct);
      }
      // Tentacles and oral arms hang from the bell, each bent by its own trailing state.
      const len = S[J_LEN];
      const tailLen = (1.02 - bh) * len;
      const k = (s - bh) / tailLen;
      if (k < 0 || k > 1) return false;
      // Four oral arms (frilly, from the centre, about half as long).
      if (k < 0.62) {
        const ka = k / 0.62;
        const fa = ka * (J_NODES - 1);
        const a0 = Math.min(J_NODES - 2, Math.floor(fa));
        const ar = fa - a0;
        for (let a = 0; a < J_ARMS; a++) {
          const o = J_HEAD + (J_TENT + a) * J_NODES;
          const lat = S[o + a0] + (S[o + a0 + 1] - S[o + a0]) * ar;
          const thick = 0.032 * (1 - ka * 0.7) * (1 + 0.35 * Math.sin(ka * 22 + a * 1.7 + c.phase * 0.6));
          if (Math.abs(w - lat) < thick) return hit(out, F_GLOW, 0.62 * (1 - ka * 0.4));
        }
      }
      // Fine marginal tentacles from the bell's rim, of uneven length.
      for (let i = 0; i < J_TENT; i++) {
        const lf = 0.6 + 0.4 * (((i * 7 + c.id * 3) % 5) / 4);
        if (k > lf) continue;
        const ki = (k / lf) * (J_NODES - 1);
        const i0 = Math.min(J_NODES - 2, Math.floor(ki));
        const o = J_HEAD + i * J_NODES;
        const lat = S[o + i0] + (S[o + i0 + 1] - S[o + i0]) * (ki - i0);
        if (Math.abs(w - lat) < 0.011 + 0.006 * (1 - k)) return hit(out, F_GLOW, 0.4 * (1 - (k / lf) * 0.6));
      }
      return false;
    },
  },


  // Moray eel: lives in a rock den, head out, gaping rhythmically to pump water over its
  // gills; lunges at fish that stray within reach, then pulls back in.
  moray: {
    name: "Moray eel", count: 1, size: (m) => Math.max(95, m * 0.17), depth: [1, 1],
    maxPitch: 1, turn: 1, beat: [1.6, 0], fear: 0.3,
    ext: [-0.02, 1.02, 0.12], tint: [140, 150, 70], seabed: true,
    spawn: (c, w, i) => {
      const sortedRocks = [...w.rocks].sort((a, b) => b.h - a.h);
      const rock = sortedRocks[i % Math.max(1, sortedRocks.length)];
      const side = i % 2 === 0 ? (Math.random() < 0.5 ? -1 : 1) : 1;
      c.homeX = rock ? rock.x + side * rock.w * (0.24 + ((i * 0.08) % 0.2)) : rand(0.2, 0.8) * w.width;
      c.homeY = w.floorAt(c.homeX) + 14;
      c.face = c.faceWant = side;
      c.open = 0.35;
      c.pitch = 0.15;
      go(c, "peeking out (gaping to breathe)");
    },
    think(c, w, dt) {
      c.faceLock = c.pitchLock = true;
      c.vx = c.vy = c.dvx = c.dvy = 0;
      const hx = c.homeX;
      const hy = c.homeY;
      switch (c.state) {
        case "lunging at a fish!": {
          c.open = Math.min(0.95, c.open + dt * 4);
          c.aux = 1;
          const f = c.target as Fish | null;
          if (f && f.alive) c.pitch = clamp(Math.atan2(-(f.y - hy), Math.abs(f.x - hx)), -0.6, 0.9);
          if (w.eatFish(headX(c), headY(c), 20, 1, false) || c.stateT > 0.7) go(c, "pulling back into its den");
          break;
        }
        case "pulling back into its den":
          c.aux = Math.max(0, c.aux - dt * 2);
          c.open = Math.max(0.35, c.open - dt * 1.2);
          c.pitch += (0.15 - c.pitch) * dt * 2;
          if (c.open <= 0.36) go(c, "peeking out (gaping to breathe)");
          break;
        default:
          go(c, "peeking out (gaping to breathe)");
          c.open += (0.38 + 0.08 * Math.sin(w.time * 0.4) - c.open) * dt;
          c.pitch += (0.15 + 0.1 * Math.sin(w.time * 0.3) - c.pitch) * dt;
          c.timer -= dt;
          if (c.timer <= 0) {
            c.timer = 0.3;
            const reach = c.L * 0.85;
            const f = w.prey(hx + c.face * reach * 0.5, hy - reach * 0.2, reach * 0.6, false);
            if (f && (f.x - hx) * c.face > 0) {
              c.target = f;
              go(c, "lunging at a fish!");
            }
          }
      }
      // The body slides out of the den along its heading; the part still inside is hidden.
      const fx = c.face * Math.cos(c.pitch);
      const fy = -Math.sin(c.pitch);
      c.x = hx + fx * c.open * c.L - fx * c.L * 0.5;
      c.y = hy + fy * c.open * c.L - fy * c.L * 0.5;
    },
    shape(s, w, c, _t, out) {
      if (s < 0 || s > c.open) return false;
      const ww = w - 0.02 * Math.sin(s * 12 - c.phase) * Math.min(1, s / 0.1);
      const h = s < 0.12 ? 0.055 + 0.014 * Math.sin((s / 0.12) * Math.PI) : 0.055;
      const gape = (0.5 + 0.5 * Math.sin(c.phase * 0.6)) * 0.02 + c.aux * 0.035;
      if (s < 0.1 && ww < 0 && ww > -gape * (1 - s / 0.1) - 0.004) return hit(out, F_MOUTH, 0);
      if (s > 0.03 && s < 0.05 && ww > 0.012 && ww < 0.028) return hit(out, F_EYE, 0);
      if (s > 0.12 && ww > h && ww < h + 0.014) return hit(out, F_FIN, 0.45);
      if (Math.abs(ww) <= h) {
        if (hash3(Math.floor(s * 60), Math.floor(ww * 50), c.id) < 0.22) return hit(out, F_MARK, 0.3);
        return hit(out, F_BODY, lit(ww, h, h));
      }
      return false;
    },
  },

  // Anglerfish: hangs almost motionless in the dark, dangling a glowing lure from its
  // forehead; small fish drift in toward the light and get gulped.
  angler: {
    name: "Anglerfish", count: 1, size: () => 10, depth: [0.95, 1],
    maxPitch: 0.3, turn: 1, beat: [1, 0], fear: 0,
    ext: [0, 1, 0.3], tint: [120, 96, 86],
    glow: [[120, 255, 220]],
    colors: { o: [235, 235, 210], v: [235, 230, 215], "^": [235, 230, 215] },
    pale: [232, 226, 205],
    hd: anglerHd,
    hdGlow: ANGLER_LURE,
    spawn: (c, w) => {
      c.x = w.spawnX(c.kind, 0.15, 0.85);
      c.homeY = c.y = w.floorAt(c.x) * 0.86;
      c.face = c.faceWant = Math.random() < 0.5 ? 1 : -1;
      go(c, "luring with its glowing esca");
    },
    think(c, w, dt) {
      c.accel = 0.5;
      c.faceLock = true;
      smoothWander(c, dt, 0.5);
      if (c.x < 60) c.wander = Math.abs(c.wander);
      else if (c.x > w.width - 60) c.wander = -Math.abs(c.wander);
      c.dvx = c.wander * 6;
      if (w.terrain) c.homeY = w.floorAt(c.x) * 0.86; // The slope changes depth as it drifts.
      c.dvy = (c.homeY - c.y) * 0.3 + Math.sin(w.time * 0.6 + c.id) * 3;
      c.aux = Math.max(0, c.aux - dt);
      if (c.state === "digesting") {
        if (c.stateT > 8) go(c, "luring with its glowing esca");
        return;
      }
      const rows = DEFS.angler.sprite!(c, w.time);
      const lure = spriteSpot(c, w, rows, "*");
      w.lures.push({ x: lure.x, y: lure.y + w.ch, r: 170 });
      const mouth = spriteSpot(c, w, rows, "v");
      if (w.eatFish(mouth.x, mouth.y, 26, 1, null)) {
        c.aux = 0.5;
        go(c, "digesting");
      }
    },
    sprite: (c) =>
      c.aux > 0
        ? [String.raw`       .-*`, String.raw`      /`, String.raw`  .-''''-. /vv`, String.raw`<(  o   (`, String.raw`  '-.___(  \^^`]
        : [String.raw`       .-*`, String.raw`      /`, String.raw`  .-''''-.`, String.raw`<(  o   (vvv`, String.raw`  '-.___(^^^`],
  },

  // Seahorse: grips kelp with its tail and sways; now and then swims slowly upright to
  // another stalk, fluttering its dorsal fin. Pairs perform a synchronised courtship dance.
  seahorse: {
    name: "Seahorse", count: 2, size: () => 6, depth: [1, 1],
    maxPitch: 0, turn: 1, beat: [2, 0], fear: 0,
    ext: [0, 1, 0.5], tint: [235, 170, 70], seabed: true,
    colors: { o: [30, 20, 10] },
    pale: [250, 215, 140],
    hd: seahorseHd,
    spawn: (c, w, i) => {
      // Neighbouring stalks (kelp is sorted by x), so a pair can find each other.
      c.home = w.kelp.length ? (Math.floor(w.kelp.length / 2) + i) % w.kelp.length : 0;
      c.aux = rand(0.25, 0.5);
      c.face = c.faceWant = i % 2 ? -1 : 1;
      const k = w.kelp[c.home];
      if (k) {
        const p = w.kelpPoint(k, c.aux, { x: 0, y: 0 });
        c.x = p.x;
        c.y = p.y;
      }
      go(c, "tail anchored to kelp");
    },
    think(c, w, dt) {
      c.faceLock = true;
      c.accel = 1.5;
      const k = w.kelp[c.home];
      if (!k) return;
      switch (c.state) {
        case "swimming to another kelp": {
          const p = w.kelpPoint(k, c.aux, { x: 0, y: 0 });
          const tx = p.x + c.face * w.cw * 2;
          if (seek(c, tx, p.y, 9) < 4) go(c, "tail anchored to kelp");
          c.dvy += Math.sin(w.time * 3) * 4;
          if (Math.abs(tx - c.x) > 6) c.face = c.faceWant = tx > c.x ? 1 : -1;
          break;
        }
        case "courtship dance": {
          const mate = c.target as Creature | null;
          if (!mate || mate.state !== "courtship dance" || c.stateT > 16) {
            go(c, "swimming to another kelp");
            break;
          }
          seek(c, c.tx, c.ty + Math.sin(w.time * 1.7) * 14, 14);
          c.face = c.faceWant = mate.x > c.x ? 1 : -1;
          break;
        }
        default: {
          const p = w.kelpPoint(k, c.aux, { x: 0, y: 0 });
          c.x = p.x + c.face * w.cw * 2;
          c.y = p.y;
          c.vx = c.vy = c.dvx = c.dvy = 0;
          if (c.stateT > 8 && Math.random() < dt * 0.05) {
            const mate = near(w, c, "seahorse", 480);
            if (mate && mate.state === "tail anchored to kelp") {
              const mx = (c.x + mate.x) / 2;
              const my = (c.y + mate.y) / 2;
              for (const [a, b] of [[c, mate], [mate, c]]) {
                go(a, "courtship dance");
                a.target = b;
                a.tx = mx + (a.x < b.x ? -1 : 1) * w.cw * 3.5;
                a.ty = my;
              }
              break;
            }
          }
          if (c.stateT > 25 && Math.random() < dt * 0.05 && w.kelp.length > 1) {
            c.home = clamp(c.home + (Math.random() < 0.5 ? -1 : 1), 0, w.kelp.length - 1);
            c.aux = rand(0.25, 0.5);
            go(c, "swimming to another kelp");
          }
        }
      }
    },
    sprite: (c, t) => {
      const fin = Math.floor(t * (c.state === "tail anchored to kelp" ? 2 : 8)) % 2 ? "{" : "(";
      return [String.raw`  _,`, String.raw` (o \__=`, String.raw`  )  /`, fin + String.raw`(  (`, String.raw`  )  )`, String.raw` (  /`, String.raw`  \_@`];
    },
  },

  // Crab: scuttles sideways along the seabed, picks at the sand, scavenges scraps that
  // sink from feeding frenzies above, and runs from the octopus.
  crab: {
    name: "Crab", count: 3, size: () => 7, depth: [1, 1],
    maxPitch: 0, turn: 10, beat: [1, 0], fear: 0,
    ext: [0, 1, 0.3], tint: [225, 95, 60], seabed: true,
    colors: { o: [250, 245, 220] },
    pale: [250, 190, 150],
    hd: crabHd,
    spawn: (c, w) => {
      c.dir = Math.random() < 0.5 ? 1 : -1;
      if (w.terrain && w.time > 1) c.dir = 1; // New crabs walk in from the shore.
      c.x = w.time > 1 ? (c.dir > 0 ? -20 : w.width + 20) : w.spawnX(c.kind, 0.1, 0.9);
      c.y = w.floorAt(c.x) - w.ch * 1.6;
      go(c, "scuttling sideways");
    },
    think(c, w, dt) {
      c.faceLock = true;
      c.accel = 4;
      c.y = w.floorAt(c.x) - w.ch * 1.6;
      c.vy = c.dvy = 0;
      const octo = near(w, c, "octopus", 170);
      if (octo && octo.state === "stalking a crab") {
        go(c, "fleeing the octopus!");
        c.dvx = Math.sign(c.x - octo.x || 1) * 70;
        return;
      }
      switch (c.state) {
        case "scavenging food scraps":
          c.dvx = Math.sign(c.tx - c.x) * 26;
          if (Math.abs(c.tx - c.x) < 6) {
            w.eatCrumb(c.tx);
            go(c, "picking at the sand");
          }
          if (c.stateT > 15) go(c, "scuttling sideways");
          break;
        case "picking at the sand":
          c.dvx = 0;
          if (c.stateT > 3) go(c, "scuttling sideways");
          break;
        default:
          go(c, "scuttling sideways");
          c.dvx = c.dir * 24 * (0.6 + 0.4 * Math.sin(w.time * 5 + c.id));
          const [lo, hi] = rangeOf(c, w);
          if (c.x < lo + 30) c.dir = 1;
          else if (c.x > hi - 30) c.dir = -1;
          else if (Math.random() < dt * 0.1) c.dir = c.dir === 1 ? -1 : 1;
          if (Math.random() < dt * 0.08) go(c, "picking at the sand");
          c.timer -= dt;
          if (c.timer <= 0) {
            c.timer = 1;
            const cx = w.restingCrumb(c.x, 400);
            if (cx !== null) {
              c.tx = cx;
              go(c, "scavenging food scraps");
            }
          }
      }
    },
    sprite: (c, t) => {
      const picking = c.state === "picking at the sand";
      const claws = picking && Math.floor(t * 3) % 2 ? String.raw`(||)   (||)` : String.raw`(\/)   (\/)`;
      const legs = !picking && Math.floor(t * 8 + c.id) % 2 ? String.raw`  |\| |/| ` : String.raw`  /|/ \|\ `;
      return [claws, String.raw`  \ o o /`, String.raw`  (_____)`, legs];
    },
  },

  // ── open ocean only ───────────────────────────────────────────────

  // Pufferfish: drifts slowly over the reef with fluttering fins; when a predator comes close
  // or something startles it, it gulps water and swells into a spiny ball until the scare passes.
  puffer: {
    name: "Pufferfish", count: 1, size: () => 6, depth: [0.9, 1],
    maxPitch: 0, turn: 2, beat: [2, 0], fear: 0, oceanOnly: true,
    ext: [0, 1, 0.3], tint: [214, 188, 104],
    colors: { o: [20, 20, 24], ":": [240, 226, 170] },
    pale: [245, 232, 190],
    spawn: (c, w) => {
      c.x = w.spawnX(c.kind, 0.1, 0.9);
      c.homeY = c.y = w.floorAt(c.x) * rand(0.7, 0.85);
      c.face = c.faceWant = Math.random() < 0.5 ? 1 : -1;
      go(c, "drifting over the reef");
    },
    think(c, w, dt) {
      c.faceLock = true;
      c.accel = 1.2;
      smoothWander(c, dt, 0.8);
      const [lo, hi] = rangeOf(c, w);
      if (c.x < lo + 20) c.wander = Math.abs(c.wander);
      else if (c.x > hi - 20) c.wander = -Math.abs(c.wander);
      if (Math.abs(c.wander) > 0.15) c.faceWant = c.face = c.wander > 0 ? 1 : -1;
      const fl = w.floorAt(c.x);
      c.homeY = clamp(c.homeY, fl * 0.55, fl - w.ch * 3);
      const threat = near(w, c, PREDATORS, 170);
      if (threat) c.aux = Math.max(c.aux, 3);
      if (c.aux > 0) {
        c.aux -= dt;
        go(c, "puffed up!");
        c.dvx = c.wander * 3;
        c.dvy = (c.homeY - c.y) * 0.2 - 4; // a swollen puffer floats up a little
        if (c.aux <= 0) go(c, "drifting over the reef");
        return;
      }
      c.dvx = c.wander * 14;
      c.dvy = (c.homeY - c.y) * 0.3 + Math.sin(w.time * 1.3 + c.id) * 4;
      c.timer -= dt;
      if (c.timer <= 0) {
        c.timer = 2;
        const food = w.nearFood(c.x, c.y, 220);
        if (food) {
          c.homeY = food.y;
          c.wander = clamp((food.x - c.x) / 120, -1, 1);
        }
      }
    },
    sprite: (c, t) => {
      if (c.aux > 0) return [String.raw`  \:|:/`, String.raw` -(   o)`, String.raw`><(    :)`, String.raw` -(   )-`, String.raw`  /:|:\ `];
      const fin = Math.floor(t * 6 + c.id) % 2 ? "-" : "=";
      return [String.raw`   ,--.`, `><(${fin}  o>`, String.raw`   '--'`];
    },
  },

  // Starfish: creeps over sand and rock on hundreds of tube feet, so slowly you only notice
  // it has moved when you look back; it settles on food scraps and digests them for a while.
  starfish: {
    name: "Starfish", count: 2, size: () => 5, depth: [1, 1],
    maxPitch: 0, turn: 1, beat: [1, 0], fear: 0, oceanOnly: true,
    ext: [0, 1, 0.3], tint: [236, 118, 78], seabed: true,
    colors: { O: [250, 170, 120] },
    pale: [250, 190, 150],
    spawn: (c, w) => {
      c.x = w.spawnX(c.kind, 0.05, 0.95);
      c.y = w.floorAt(c.x) - w.ch * 1.2;
      c.dir = Math.random() < 0.5 ? 1 : -1;
      go(c, "creeping over the seabed");
    },
    think(c, w, dt) {
      c.faceLock = true;
      c.accel = 2;
      c.y = w.floorAt(c.x) - w.ch * 1.2;
      c.vy = c.dvy = 0;
      switch (c.state) {
        case "feeding on scraps":
          c.dvx = 0;
          if (c.stateT > 10) {
            w.eatCrumb(c.x);
            go(c, "creeping over the seabed");
          }
          break;
        case "resting":
          c.dvx = 0;
          if (c.stateT > 12) go(c, "creeping over the seabed");
          break;
        default: {
          const [lo, hi] = rangeOf(c, w);
          if (c.x < lo + 10) c.dir = 1;
          else if (c.x > hi - 10) c.dir = -1;
          c.dvx = c.dir * 2.5;
          if (Math.random() < dt * 0.03) go(c, "resting");
          c.timer -= dt;
          if (c.timer <= 0) {
            c.timer = 2;
            const cx = w.restingCrumb(c.x, 90);
            if (cx !== null) {
              c.dir = cx > c.x ? 1 : -1;
              if (Math.abs(cx - c.x) < 8) go(c, "feeding on scraps");
            }
          }
        }
      }
    },
    sprite: (c, t) =>
      c.state === "feeding on scraps" && Math.floor(t * 1.5) % 2
        ? [String.raw` \ | /`, String.raw`--(O)--`, String.raw`  / \ `]
        : [String.raw`  \|/`, String.raw` --O--`, String.raw`  / \ `],
  },

  // Lobster: walks the rocky shelf feeling ahead with its long antennae and scavenges scraps;
  // threatened, it snaps its tail and shoots backwards, the way real lobsters escape.
  lobster: {
    name: "Spiny lobster", count: 1, size: () => 14, depth: [1, 1],
    maxPitch: 0, turn: 3, beat: [1, 0], fear: 0, oceanOnly: true,
    ext: [0, 1, 0.3], tint: [196, 72, 50], seabed: true,
    colors: { o: [20, 16, 14], "~": [232, 180, 140] },
    pale: [240, 170, 140],
    spawn: (c, w) => {
      c.x = w.spawnX(c.kind, 0.1, 0.9);
      c.y = w.floorAt(c.x) - w.ch * 1.5;
      c.dir = Math.random() < 0.5 ? 1 : -1;
      c.face = c.faceWant = c.dir;
      go(c, "walking the rocky shelf");
    },
    think(c, w, dt) {
      c.faceLock = true;
      c.accel = 3;
      c.y = w.floorAt(c.x) - w.ch * 1.5;
      c.vy = c.dvy = 0;
      const threat = near(w, c, ["octopus", "moray", "white", "hammer", "orca"], 150);
      if ((threat || c.aux > 0) && c.state !== "tail-flipping backwards!") {
        go(c, "tail-flipping backwards!");
        c.aux = 0;
        if (threat) c.face = c.faceWant = threat.x > c.x ? 1 : -1; // faces the threat, shoots away from it
      }
      switch (c.state) {
        case "tail-flipping backwards!":
          c.dvx = -c.face * (c.stateT < 0.5 ? 140 : 30);
          if (c.stateT > 1.6) go(c, "probing with its antennae");
          break;
        case "probing with its antennae":
          c.dvx = 0;
          if (c.stateT > 3) go(c, "walking the rocky shelf");
          break;
        case "scavenging food scraps":
          c.face = c.faceWant = c.tx > c.x ? 1 : -1;
          c.dvx = Math.sign(c.tx - c.x) * 16;
          if (Math.abs(c.tx - c.x) < 6) {
            w.eatCrumb(c.tx);
            go(c, "probing with its antennae");
          }
          if (c.stateT > 20) go(c, "walking the rocky shelf");
          break;
        default: {
          const [lo, hi] = rangeOf(c, w);
          if (c.x < lo + 30) c.dir = 1;
          else if (c.x > hi - 30) c.dir = -1;
          else if (Math.random() < dt * 0.05) c.dir = c.dir === 1 ? -1 : 1;
          c.face = c.faceWant = c.dir;
          c.dvx = c.dir * 12;
          if (Math.random() < dt * 0.06) go(c, "probing with its antennae");
          c.timer -= dt;
          if (c.timer <= 0) {
            c.timer = 1.5;
            const cx = w.restingCrumb(c.x, 300);
            if (cx !== null) {
              c.tx = cx;
              go(c, "scavenging food scraps");
            }
          }
        }
      }
    },
    sprite: (c, t) => {
      const ant = Math.floor(t * (c.state === "probing with its antennae" ? 4 : 1.5)) % 2 ? String.raw`          ~~~~` : String.raw`         ~~~~ `;
      const legs = c.dvx !== 0 && Math.floor(t * 8 + c.id) % 2 ? String.raw`     / / / / ` : String.raw`     | | | | `;
      return [ant, String.raw` _ ______,-( o>`, String.raw`<_)=|_|_|_|_|=<`, legs];
    },
  },

  // Nautilus: a living fossil that hovers on deep slopes by day and rises a few hundred metres
  // at night to feed, adjusting the gas in its chambered shell; it jets slowly, shell first.
  nautilus: {
    name: "Chambered nautilus", count: 1, size: () => 9, depth: [0.85, 1],
    maxPitch: 0, turn: 1, beat: [1, 0], fear: 0, oceanOnly: true,
    ext: [0, 1, 0.4], tint: [226, 206, 178],
    colors: { "@": [170, 96, 60], o: [24, 20, 18], "}": [210, 170, 140] },
    pale: [240, 226, 205],
    spawn: (c, w) => {
      c.x = w.spawnX(c.kind, 0.3, 0.9);
      c.homeY = c.y = w.floorAt(c.x) * 0.85;
      c.face = c.faceWant = Math.random() < 0.5 ? 1 : -1;
      go(c, "hovering on the deep slope");
    },
    think(c, w, dt) {
      c.faceLock = true;
      c.accel = 0.6;
      smoothWander(c, dt, 0.4);
      const [lo, hi] = rangeOf(c, w);
      if (c.x < lo + 40) c.wander = Math.abs(c.wander);
      else if (c.x > hi - 40) c.wander = -Math.abs(c.wander);
      const fl = w.floorAt(c.x);
      const night = w.night > 0.5;
      go(c, night ? "rising to feed at night" : "hovering on the deep slope");
      c.homeY = fl * (night ? 0.5 : 0.85);
      // Jet pulses: it swims backwards, shell first, so it faces away from where it goes.
      const pulse = Math.max(0, Math.sin(w.time * 1.4 + c.id));
      c.dvx = c.wander * 10 * (0.4 + pulse);
      if (Math.abs(c.wander) > 0.2) c.face = c.faceWant = c.wander > 0 ? -1 : 1;
      c.dvy = clamp((c.homeY - c.y) * 0.15, -14, 14) + Math.sin(w.time * 0.7 + c.id) * 3;
    },
    sprite: (c, t) => {
      const arms = Math.floor(t * 2 + c.id) % 2 ? "=}" : "~}";
      return [String.raw`  .-""-.`, String.raw` / .--. \ `, ` | (@ o )${arms}`, String.raw` \ '--' /`, String.raw`  '-..-'`];
    },
  },

  // Stingray: lies buried in the sand with only its eyes showing, then flaps up and glides
  // low over the bottom to a new spot; a disturbance sends it gliding away in a cloud of sand.
  stingray: {
    name: "Stingray", count: 1, size: () => 14, depth: [1, 1],
    maxPitch: 0, turn: 2, beat: [1, 0], fear: 0, oceanOnly: true,
    ext: [0, 1, 0.3], tint: [150, 132, 104], seabed: true,
    colors: { o: [20, 18, 16], ".": [200, 180, 140] },
    pale: [214, 200, 170],
    spawn: (c, w) => {
      c.x = w.spawnX(c.kind, 0.05, 0.6);
      c.y = w.floorAt(c.x) - w.ch;
      c.dir = Math.random() < 0.5 ? 1 : -1;
      c.face = c.faceWant = c.dir;
      go(c, "buried in the sand");
    },
    think(c, w, dt) {
      c.faceLock = true;
      c.accel = 1.5;
      const fl = w.floorAt(c.x);
      if (c.aux > 0 && c.state !== "gliding away") {
        c.aux = 0;
        go(c, "gliding away");
      }
      switch (c.state) {
        case "gliding away":
        case "gliding over the sand": {
          const fast = c.state === "gliding away";
          const [lo, hi] = rangeOf(c, w);
          if (c.x < lo + 30) c.dir = 1;
          else if (c.x > hi - 30) c.dir = -1;
          c.face = c.faceWant = c.dir;
          c.dvx = c.dir * (fast ? 70 : 28);
          c.dvy = (fl - w.ch * 2.4 - c.y) * 1.2;
          if (c.stateT > (fast ? 4 : 9)) go(c, "settling into the sand");
          break;
        }
        case "settling into the sand":
          c.dvx *= 0.9;
          c.dvy = (fl - w.ch - c.y) * 1.5;
          if (c.stateT > 1.5) go(c, "buried in the sand");
          break;
        default:
          c.dvx = 0;
          c.vx = 0;
          c.y = fl - w.ch;
          c.vy = c.dvy = 0;
          if (c.stateT > 14 && Math.random() < dt * 0.08) {
            if (Math.random() < 0.5) c.dir = c.dir === 1 ? -1 : 1;
            go(c, "gliding over the sand");
          }
      }
    },
    sprite: (c, t) => {
      if (c.state === "buried in the sand") return [String.raw`  .,_o_o_,.  `];
      const up = Math.floor(t * 3 + c.id) % 2;
      return up
        ? [String.raw`    _.-o-._`, String.raw`--~(_______)>`]
        : [String.raw`     _.o._`, String.raw`--~(_______)>`, String.raw`    '-...-'`];
    },
  },
};

export const KINDS = Object.keys(DEFS) as Kind[];
