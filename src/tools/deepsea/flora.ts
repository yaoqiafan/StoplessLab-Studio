/**
 * Ocean reef flora: coral and seagrass along the shore-to-deep terrain (ocean mode with terrain).
 *
 * Everything is generated from fixed hashes, so the same ocean always grows the same reef, and the
 * tank's random sequence is untouched. Corals are static shapes kept in world units relative to
 * their base on the seabed; the renderer draws only what is on screen.
 *
 *   lagoon 0.01–0.065: seagrass meadows (patches from low-frequency noise) and the odd brain coral
 *   reef crest 0.065–0.095: dense branching (staghorn) coral
 *   fore-reef 0.09–0.16: brain, table and fan corals
 *   slope 0.4–0.55 and the seamount 0.8–0.9: cold-water sea fans
 */
import { clamp, hash3, noise1 } from "./math";

export type CoralKind = "branch" | "table" | "brain" | "fan";

export interface Coral {
  kind: CoralKind;
  /** Base on the seabed, world px. */
  x: number;
  y: number;
  /** Branch/fan: segments relative to the base, 5 numbers each (x0, y0, x1, y1, radius). */
  segs: Float32Array;
  /** Branch tips relative to the base, pairs. */
  tips: Float32Array;
  /** Table: top diameter; brain: dome radius; branch/fan: overall height. */
  size: number;
  rgb: [number, number, number];
  /** World-x extent for culling. */
  x0: number;
  x1: number;
  /** Sway phase (fans move with the current). */
  phase: number;
}

export interface Grass {
  x: number;
  y: number;
  h: number;
  phase: number;
  /** Lean of the blade at rest, −1…1. */
  lean: number;
}

/** Warm reef colours for shallow corals; cold-water fans are paler. */
const REEF_RGB: [number, number, number][] = [
  [255, 122, 150], // pink
  [255, 152, 84], // orange
  [184, 116, 224], // violet
  [238, 206, 92], // yellow
  [110, 214, 178], // green-teal
  [240, 96, 96], // red
];
const DEEP_RGB: [number, number, number][] = [
  [226, 150, 120],
  [210, 190, 170],
  [240, 120, 90],
];

/** Deterministic random stream from a seed. */
function stream(seed: number) {
  let n = 0;
  return () => hash3(seed, n++, 977);
}

function branchCoral(rnd: () => number, fan: boolean) {
  const segs: number[] = [];
  const tips: number[] = [];
  const maxGen = fan ? 6 + Math.floor(rnd() * 2) : 3 + Math.floor(rnd() * 3);
  const spreadLo = fan ? 0.17 : 0.31;
  const spreadHi = fan ? 0.35 : 0.56;
  const first = fan ? 12 + rnd() * 10 : 9 + rnd() * 9;
  const cap = fan ? 220 : 90;
  const grow = (x: number, y: number, ang: number, len: number, gen: number) => {
    const x1 = x + Math.sin(ang) * len;
    const y1 = y - Math.cos(ang) * len;
    segs.push(x, y, x1, y1, Math.max(fan ? 0.6 : 1, 0.12 * len));
    if (gen >= maxGen || segs.length / 5 >= cap) {
      tips.push(x1, y1);
      return;
    }
    const n = rnd() < 0.6 ? 2 : 3;
    for (let k = 0; k < n; k++) {
      const s = spreadLo + rnd() * (spreadHi - spreadLo);
      const a = n === 2 ? (k === 0 ? -s : s) : (k - 1) * s * 1.1;
      // Fans stay in their plane and fill out sideways; staghorn reaches up and out.
      const pull = fan ? -ang * 0.25 : -ang * 0.15;
      grow(x1, y1, ang + a + pull, len * (0.62 + rnd() * 0.16) * (fan ? 1.08 : 1), gen + 1);
    }
  };
  grow(0, 0, (rnd() - 0.5) * 0.3, first, 1);
  let top = 0;
  for (let i = 0; i < segs.length; i += 5) top = Math.min(top, segs[i + 3]);
  return { segs: new Float32Array(segs), tips: new Float32Array(tips), height: -top };
}

function extentOf(segs: Float32Array): [number, number] {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < segs.length; i += 5) {
    lo = Math.min(lo, segs[i], segs[i + 2]);
    hi = Math.max(hi, segs[i], segs[i + 2]);
  }
  return [lo, hi];
}

const NONE = new Float32Array(0);

function makeCoral(kind: CoralKind, x: number, floorAt: (x: number) => number, seed: number, deep: boolean): Coral {
  const rnd = stream(seed);
  const pal = deep ? DEEP_RGB : REEF_RGB;
  const rgb = pal[Math.floor(rnd() * pal.length) % pal.length];
  const y = floorAt(x) + 2;
  if (kind === "branch" || kind === "fan") {
    const b = branchCoral(rnd, kind === "fan");
    const [lo, hi] = extentOf(b.segs);
    return { kind, x, y, segs: b.segs, tips: b.tips, size: b.height, rgb, x0: x + lo - 4, x1: x + hi + 4, phase: rnd() * 6.28 };
  }
  if (kind === "table") {
    const d = 40 + rnd() * 80;
    return { kind, x, y, segs: NONE, tips: NONE, size: d, rgb, x0: x - d / 2 - 4, x1: x + d / 2 + 4, phase: rnd() * 6.28 };
  }
  const r = 14 + rnd() * 26;
  return { kind, x, y, segs: NONE, tips: NONE, size: r, rgb, x0: x - r - 2, x1: x + r + 2, phase: rnd() * 6.28 };
}

/** Grow the reef along an ocean of width W. Rock flanks are left clear for the morays' holes. */
export function growFlora(W: number, floorAt: (x: number) => number, rocks: { x: number; w: number }[]) {
  const corals: Coral[] = [];
  const grass: Grass[] = [];
  // Corals may crown a rock, but keep off its flanks, where the morays have their holes.
  const onRock = (x: number) =>
    rocks.some((r) => {
      const d = Math.abs(x - r.x);
      return d > r.w * 0.16 && d < r.w * 0.55;
    });

  // Seagrass meadows in the lagoon and a thinning fringe past the crest.
  for (let x = W * 0.01, k = 0; x < W * 0.1; k++) {
    const t = x / W;
    const meadow = noise1(x / 260, 51) * (t < 0.07 ? 1 : (0.1 - t) / 0.03);
    if (meadow > 0.42 && !onRock(x)) {
      grass.push({ x, y: floorAt(x) + 1, h: 15 + 25 * hash3(k, 3, 11) * clamp(meadow + 0.2, 0, 1), phase: hash3(k, 5, 11) * 6.28, lean: hash3(k, 7, 11) * 2 - 1 });
    }
    x += 6 + 4 * hash3(k, 9, 11);
  }

  const place = (from: number, to: number, gapLo: number, gapHi: number, pick: (r: number) => CoralKind | null, seed: number, deep = false) => {
    for (let x = W * from, k = 0; x < W * to; k++) {
      const r = hash3(k, seed, 13);
      const kind = pick(r);
      if (kind && !onRock(x)) corals.push(makeCoral(kind, x, floorAt, seed * 1000 + k, deep));
      x += gapLo + (gapHi - gapLo) * hash3(k, seed, 17);
    }
  };
  // Lagoon: a coral head now and then among the grass.
  place(0.02, 0.065, 140, 260, (r) => (r < 0.6 ? "brain" : null), 1);
  // Reef crest: staghorn thickets.
  place(0.065, 0.095, 22, 46, (r) => (r < 0.85 ? "branch" : "brain"), 2);
  // Fore-reef: the mix.
  place(0.09, 0.16, 40, 90, (r) => (r < 0.3 ? "brain" : r < 0.55 ? "table" : r < 0.8 ? "fan" : "branch"), 3);
  // Deep slope: sparse cold-water fans.
  place(0.4, 0.55, 260, 520, (r) => (r < 0.7 ? "fan" : null), 4, true);
  // The seamount's coral garden: fans thick on its flanks and crown.
  place(0.8, 0.9, 70, 160, (r) => (r < 0.8 ? "fan" : "brain"), 5, true);

  // Back to front within a slice: larger shapes first so small ones stay visible.
  corals.sort((a, b) => b.size - a.size);
  return { corals, grass };
}
