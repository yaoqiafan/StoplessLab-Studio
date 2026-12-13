/**
 * Deep-ocean artificial life.
 *
 * Fish: Reynolds boids (separation / alignment / cohesion) in Couzin-style
 * zones with a blind spot behind each fish. Alarm spreads through a school
 * like a wave, fleeing fish break sideways around a predator's path (the
 * fountain effect), and each species holds a preferred depth that shifts
 * between day and night (diel vertical migration).
 *
 * Larger animals live in creatures.ts. The world gives them a seabed, kelp,
 * a day/night cycle, and the shared signals they react to: threats fish flee
 * from, herding points that pack fish into bait balls, anglerfish lures, ink,
 * bubbles and food scraps that sink to the scavengers below.
 */
import { angleDiff, clamp, current, hash3, lerp, noise1, ouStep, rand, randInt, TAU } from "./math";
import { KRILL, pickSpecies, SPECIES } from "./species";
import { DEFS, HABITAT, integrate, KINDS, makeCreature, respawn, type Creature, type Kind } from "./creatures";
import type { OceanPhase, OceanTimeMode } from "./i18n";
import { SurfaceSim } from "./surface";
import { growFlora, type Coral, type Grass } from "./flora";
import { M_REF, OCEAN_H, OCEAN_SCREENS, OCEAN_W, type WorldMode } from "./camera";

export interface Fish {
  x: number;
  y: number;
  vx: number;
  vy: number;
  species: number;
  /** 0 calm → 1 panicking. Spreads to neighbours. */
  alarm: number;
  alive: boolean;
  respawnAt: number;
  phase: number;
  /** Smoothed angular velocity (rad/s); hard turns flash silver. */
  turn: number;
  /** 0.55 far → 1 near. */
  depth: number;
  millDir: 1 | -1;
  /** This school's offset from the species' preferred depth. */
  band: number;
  /** Smooth (Ornstein–Uhlenbeck) wander force, replacing per-frame white-noise jitter. */
  jx: number;
  jy: number;
}

export interface WorldEvent {
  kind: "eat" | "splash" | "click" | "song" | "ink" | "slap";
  x: number;
  y: number;
}

/** 0 marine snow, 1 bubble, 2 food scrap sinking to the seabed, 3 spray drop, 4 whale's blow. */
export interface Particle {
  kind: 0 | 1 | 2 | 3 | 4;
  x: number;
  y: number;
  /** Vertical speed (px/s): down for snow and scraps, up for bubbles; signed (down +) for spray and blows. */
  v: number;
  /** Horizontal speed of spray and blows (px/s). */
  vx?: number;
  life: number;
  /** Marine snow layer depth (0.4 far, 0.7 mid, 1 near); other kinds leave it at 1. */
  z?: number;
  /** A food pellet the user dropped (ocean feed mode): fish gather to it while it sinks. */
  fed?: boolean;
}

/** Most animals the user may put into the ocean at once. */
export const PLACED_MAX = 60;
/** Most food pellets in the water at once. */
const FOOD_MAX = 80;

export interface Kelp {
  x: number;
  h: number;
  phase: number;
}

export interface Rock {
  x: number;
  w: number;
  h: number;
}

export interface Spot {
  x: number;
  y: number;
  r: number;
}

const THREAT_BIN = 512;
/** Fish per screen width in the ocean (the tank allows up to 360). */
const OCEAN_FISH_PER_SCREEN = 220;

interface Threat {
  /** Box around the line grown by r: a fish outside it is out of reach (a cheap first test). */
  bx0: number;
  bx1: number;
  by0: number;
  by1: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  r: number;
  fx: number;
  fy: number;
}

/** Seconds for a full day → night → day cycle. */
const DAY_LENGTH = 150;

const FISH_SEPARATION_K = 420;
const FISH_ALIGN_K = 1.4;
const FISH_COHESION_K = 1;
const FISH_FLEE_K = 1100;
const BLIND_COS = -0.6;

/** Layer depths of the far seabed silhouettes (1 = the main seabed). */
export const FAR_LAYERS = [0.12, 0.38, 0.64];

/**
 * Ocean terrain: seabed depth as a fraction of the ocean's height along the world, from a sandy
 * shore and a coral reef on the left, over the kelp shelf and down the slope, past a canyon and a
 * seamount, to the deep on the right.
 */
const SHORE_PROFILE: [number, number][] = [
  [0, 0.3], [0.03, 0.34], [0.055, 0.4], [0.08, 0.37], [0.105, 0.43], [0.15, 0.48],
  [0.22, 0.51], [0.3, 0.54], [0.36, 0.56], // the shelf, out to its edge
  [0.42, 0.7], [0.48, 0.8], [0.53, 0.84], // the continental slope
  [0.56, 0.95], [0.59, 0.85], // a submarine canyon
  [0.66, 0.88], [0.75, 0.9], // the abyssal plain
  [0.8, 0.78], [0.84, 0.58], [0.87, 0.6], [0.9, 0.8], // a seamount
  [0.94, 0.96], [1, 0.97], // the deep beyond
];

/** Seabed depth (fraction of height) at t = x / width, eased between the control points. */
export function shoreProfile(t: number) {
  const P = SHORE_PROFILE;
  if (t <= 0) return P[0][1];
  for (let k = 1; k < P.length; k++) {
    if (t <= P[k][0]) {
      const [x0, y0] = P[k - 1];
      const [x1, y1] = P[k];
      const u = (t - x0) / (x1 - x0);
      return lerp(y0, y1, 0.5 - 0.5 * Math.cos(u * Math.PI));
    }
  }
  return P[P.length - 1][1];
}

/** Where each fish species lives along the ocean (fractions of width): shelf schools, deep krill. */
const FISH_ZONE: Record<string, [number, number]> = {
  Sardine: [0, 0.4],
  Anchovy: [0, 0.45],
  Lanternfish: [0.4, 1],
  Krill: [0.25, 1],
};

export class World {
  width = 0;
  height = 0;
  time = 0;
  dayTime = 0;
  daySpeed = 1;
  timeMode: OceanTimeMode = "auto";
  cw = 10;
  ch = 15;
  fish: Fish[] = [];
  creatures: Creature[] = [];
  events: WorldEvent[] = [];
  particles: Particle[] = [];
  kelp: Kelp[] = [];
  rocks: Rock[] = [];
  /** Rebuilt every step by the animals that set them. */
  herds: Spot[] = [];
  lures: Spot[] = [];
  /**
   * Ocean mode: seabed silhouettes of the far layers, one profile per FAR_LAYERS entry, sampled
   * every 4 px from x = -width/2 to 1.5 width (the far layers show past the world's ends).
   */
  farFloors: Float32Array[] = [];
  /** Ocean terrain: the reef's corals and seagrass (see flora.ts). */
  corals: Coral[] = [];
  grass: Grass[] = [];
  /** Ocean only: shore-to-deep seabed and habitats. Off gives the flat tank-style seabed. */
  terrainOn = true;
  /** Per species, the x range it keeps to (px), or null for anywhere. */
  private fishZones: ([number, number] | null)[] = [];
  /** Ocean mode: clumps of out-of-focus seagrass in front of the camera (world x, height, seed). */
  foreground: { x: number; h: number; seed: number }[] = [];
  /** Bumps whenever the seabed is rebuilt, so the renderer repaints it. */
  version = 0;
  pointer = { x: 0, y: 0, active: false };

  private threats: Threat[] = [];
  /** Ocean only: threats by 512 px strip of x, in push order, so a fish checks just its strip. */
  private threatBins: Threat[][] = [];
  private perception = 60;
  private sepX: number[] = [];
  private sepY: number[] = [];
  private foreignSep = 40;
  private bucketCols = 0;
  private bucketRows = 0;
  private bucketHead = new Int32Array(0);
  private bucketCount = new Uint16Array(0);
  private bucketNext = new Int32Array(0);
  private floorPx = new Float32Array(2);
  private basePx = new Float32Array(2);
  private lastSpawn = 0;
  private cur = { x: 0, y: 0 };
  private cur2 = { x: 0, y: 0 };
  private schoolOut = { x: 0, y: 0, n: 0 };
  private counts: Partial<Record<Kind, number>> | null = null;
  private customFishCount: number | null = null;
  private nextCreatureId = 0;

  /** `only` limits the animals to these kinds; `counts` overrides per-species counts directly. */
  constructor(
    private only?: string[],
    counts?: Partial<Record<Kind, number>>,
    fishCount?: number | null,
    /** "tank": one screen, world = screen. "ocean": the explorable world behind the camera. */
    readonly mode: WorldMode = "tank",
  ) {
    if (counts) this.counts = { ...counts };
    if (fishCount !== undefined) this.customFishCount = fishCount;
  }

  /**
   * Length that body sizes and their inertia are scaled to: the tank follows its window,
   * the ocean uses a fixed reference so sizes are world constants.
   */
  get sizeRef() {
    return this.mode === "ocean" ? M_REF : Math.min(this.width, this.height);
  }

  /** How many screens wide the world is: 1 in the tank. Counts scale with it to keep the density. */
  get screens() {
    return this.mode === "ocean" ? OCEAN_SCREENS : 1;
  }

  /** Shore-to-deep terrain and habitats are in effect. */
  get terrain() {
    return this.mode === "ocean" && this.terrainOn;
  }

  /** Turn the terrain on or off; the ocean is seeded again. */
  setTerrain(on: boolean) {
    if (this.terrainOn === on) return;
    this.terrainOn = on;
    if (this.mode === "ocean" && this.width > 0) this.seed();
  }

  /** A spawn x for this kind: inside its habitat with terrain, otherwise in [a, b] of the width. */
  spawnX(kind: Kind, a: number, b: number) {
    const h = this.terrain ? HABITAT[kind] : undefined;
    return h ? rand(h[0], h[1]) * this.width : rand(a, b) * this.width;
  }

  /** One screen's width of world: how far animals look for prey and schools. */
  get span() {
    return this.width / this.screens;
  }

  private targetCountFor(kind: Kind): number {
    if (DEFS[kind].oceanOnly && this.mode !== "ocean") return 0;
    if (this.counts) {
      const v = this.counts[kind];
      return v === undefined ? 0 : clamp(Math.round(v), 0, 30) * this.screens;
    }
    if (this.only && !this.only.includes(kind)) return 0;
    return DEFS[kind].count * this.screens;
  }

  private targetFishTotal(): number {
    const n = this.screens;
    if (this.customFishCount !== null) return clamp(Math.round(this.customFishCount), 0, 400) * n;
    // The ocean keeps fewer fish per screen than the tank: eight screens of full schools cost too much.
    return clamp(Math.round((this.width * this.height) / 4200 / n), 90, this.mode === "ocean" ? OCEAN_FISH_PER_SCREEN : 360) * n;
  }

  /** 0 midday → 1 midnight. */
  get night() {
    if (this.timeMode === "day") return 0;
    if (this.timeMode === "night") return 1;
    if (this.timeMode === "dusk" || this.timeMode === "dawn") return 0.5;
    return 0.5 - 0.5 * Math.cos((this.dayTime / DAY_LENGTH) * TAU);
  }

  get phase(): OceanPhase {
    if (this.timeMode !== "auto") return this.timeMode;
    const n = this.night;
    if (n < 0.25) return "day";
    if (n > 0.75) return "night";
    const cycle = ((this.dayTime % DAY_LENGTH) + DAY_LENGTH) % DAY_LENGTH;
    return cycle < DAY_LENGTH * 0.5 ? "dusk" : "dawn";
  }

  setTimeMode(mode: OceanTimeMode) {
    this.timeMode = mode;
    if (mode === "day") this.dayTime = 0;
    else if (mode === "dusk") this.dayTime = DAY_LENGTH * 0.25;
    else if (mode === "night") this.dayTime = DAY_LENGTH * 0.5;
    else if (mode === "dawn") this.dayTime = DAY_LENGTH * 0.75;
  }

  /** The sea surface (y = 0) as a rippling line; see surface.ts. */
  readonly surface = new SurfaceSim();

  resize(width: number, height: number, cellW: number, cellH: number) {
    if (this.mode === "ocean") {
      // The ocean has a fixed size and is seeded once; a new window only moves the camera.
      const fresh = this.width === 0;
      if (fresh) {
        this.width = OCEAN_W;
        this.height = OCEAN_H;
        this.surface.resize(OCEAN_W);
      }
      const cellChanged = cellW !== this.cw || cellH !== this.ch;
      if (fresh) {
        this.applyCellMetrics(cellW, cellH);
        this.seed();
      } else if (cellChanged) this.updateCellSize(cellW, cellH);
      return;
    }
    this.width = width;
    this.height = height;
    this.surface.resize(width);
    this.applyCellMetrics(cellW, cellH);
    // ponytail: a resize re-seeds everything; keep state across resizes if that ever bothers anyone.
    this.seed();
  }

  /** 仅调节像素格大小时调用：保留当前所有生物位置与状态，仅更新间距/尺寸并重绘海床 */
  updateCellSize(cellW: number, cellH: number) {
    this.applyCellMetrics(cellW, cellH);
    for (const c of this.creatures) {
      const def = DEFS[c.kind];
      if (def.sprite) {
        c.L = def.size(0) * this.cw;
      }
      if (c.kind === "crab") {
        c.y = this.floorAt(c.x) - this.ch * 1.6;
      }
    }
    this.version++;
  }

  private applyCellMetrics(cellW: number, cellH: number) {
    this.cw = cellW;
    this.ch = cellH;
    // Spacing is set in grid cells so every fish lands in its own cell.
    this.sepX = SPECIES.map((sp) => sp.spacing[0] * cellW);
    this.sepY = SPECIES.map((sp) => sp.spacing[1] * cellH);
    this.perception = Math.max(cellH * 3, cellW * 5.5);
    this.foreignSep = cellW * 3;
  }

  /** 实时增量调整单个/多个物种数量（不重置整片海域） */
  setSpeciesCounts(counts: Partial<Record<Kind, number>>) {
    this.counts = { ...counts };
    if (this.width < 1 || this.height < 1) return;
    const minSide = this.sizeRef;
    const removed = new Set<Creature>();
    let morayChanged = false;

    for (const kind of KINDS) {
      const want = this.targetCountFor(kind);
      const existing = this.creatures.filter((c) => c.kind === kind && !c.placed);
      if (existing.length < want) {
        if (kind === "moray") morayChanged = true;
        const def = DEFS[kind];
        for (let i = existing.length; i < want; i++) {
          const c = makeCreature(kind, this.nextCreatureId++, i);
          c.L = def.sprite ? def.size(0) * this.cw : def.size(minSide);
          c.depth = rand(def.depth[0], def.depth[1]);
          def.spawn(c, this, i);
          this.creatures.push(c);
        }
      } else if (existing.length > want) {
        if (kind === "moray") morayChanged = true;
        existing.sort((a, b) => a.slot - b.slot);
        for (let i = want; i < existing.length; i++) {
          removed.add(existing[i]);
        }
      }
    }

    if (removed.size > 0) {
      this.creatures = this.creatures.filter((c) => !removed.has(c));
      // 清理指向已移除生物的 target 引用，并压缩剩余同种槽位编号
      const slotCounters = new Map<Kind, number>();
      for (const c of this.creatures) {
        if (c.target && removed.has(c.target as Creature)) {
          c.target = null;
          c.mode = 0;
        }
        const nextSlot = slotCounters.get(c.kind) ?? 0;
        c.slot = nextSlot;
        slotCounters.set(c.kind, nextSlot + 1);
      }
    }
    if (morayChanged) this.version++;
  }

  /** 实时增量调整鱼群总数量（null = 按画布面积自动适配） */
  setFishCount(count: number | null) {
    this.customFishCount = count === null ? null : clamp(Math.round(count), 0, 400);
    if (this.width < 1 || this.height < 1) return;
    const want = this.targetFishTotal();
    if (this.fish.length > want) {
      const dropped = new Set<Fish>(this.fish.slice(want));
      this.fish.length = want;
      for (const c of this.creatures) {
        if (c.target && dropped.has(c.target as Fish)) c.target = null;
      }
      this.bucketNext = new Int32Array(this.fish.length);
    } else if (this.fish.length < want) {
      this.appendFishTo(want);
      this.bucketNext = new Int32Array(this.fish.length);
    }
  }

  private appendFishTo(total: number) {
    const { width: W } = this;
    while (this.fish.length < total) {
      const species = pickSpecies();
      const sp = SPECIES[species];
      const size = Math.min(randInt(sp.schoolSize[0], sp.schoolSize[1]), total - this.fish.length);
      const millDir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      const band = rand(-0.1, 0.1);
      const zone = this.terrain ? FISH_ZONE[sp.name] : undefined;
      const cx = zone ? rand(W * Math.max(0.03, zone[0]), W * Math.min(0.97, zone[1])) : rand(W * 0.06, W * 0.94);
      const cy = clamp(sp.day + band, 0.05, 0.9) * this.floorAt(cx);
      const dir = (Math.random() < 0.5 ? 0 : Math.PI) + rand(-0.5, 0.5);
      for (let k = 0; k < size; k++) {
        this.fish.push({
          x: cx + rand(-1, 1) * this.sepX[species] * Math.sqrt(size),
          y: cy + rand(-1, 1) * this.sepY[species] * Math.sqrt(size) * 0.6,
          vx: Math.cos(dir) * sp.cruise,
          vy: Math.sin(dir) * sp.cruise,
          species, alarm: 0, alive: true, respawnAt: 0, phase: rand(0, TAU), turn: 0,
          depth: rand(0.55, 1), millDir, band, jx: 0, jy: 0,
        });
      }
    }
  }

  seed() {
    const { width: W, height: H } = this;
    this.version++;
    this.buildSeabed();
    this.fishZones = SPECIES.map((sp) => {
      const z = this.terrain ? FISH_ZONE[sp.name] : undefined;
      return z ? [z[0] * W, z[1] * W] : null;
    });

    this.fish = [];
    this.appendFishTo(this.targetFishTotal());
    this.bucketNext = new Int32Array(this.fish.length);

    this.creatures = [];
    this.nextCreatureId = 0;
    for (const kind of KINDS) {
      const count = this.targetCountFor(kind);
      if (count <= 0) continue;
      const def = DEFS[kind];
      for (let i = 0; i < count; i++) {
        const c = makeCreature(kind, this.nextCreatureId++, i);
        c.L = def.sprite ? def.size(0) * this.cw : def.size(this.sizeRef);
        c.depth = rand(def.depth[0], def.depth[1]);
        def.spawn(c, this, i);
        this.creatures.push(c);
      }
    }

    this.particles = [];
    const snow = clamp(Math.round((W * H) / 6000 / this.screens), 60, 300) * this.screens;
    for (let i = 0; i < snow; i++) {
      // Three layers of marine snow: far ones small and slow, near ones larger and faster.
      const r = Math.random();
      const z = r < 0.5 ? 0.4 : r < 0.85 ? 0.7 : 1;
      const v = z === 0.4 ? rand(3, 6) : z === 0.7 ? rand(5, 10) : rand(9, 16);
      this.particles.push({ kind: 0, x: rand(0, W), y: rand(0, H), v, life: rand(0.3, 1), z });
    }
  }

  // ── seabed ──────────────────────────────────────────────────────────

  private buildSeabed() {
    const { width: W, height: H } = this;
    const n = Math.ceil(W / 4) + 2;
    this.floorPx = new Float32Array(n);
    this.basePx = new Float32Array(n);
    const base = H - clamp(H * 0.08, 40, 90);
    const terrain = this.terrain;
    this.rocks = [];
    const rockCount = terrain ? 14 : this.mode === "ocean" ? 3 * this.screens : W > 1000 ? 3 : 2;
    for (let i = 0; i < rockCount; i++) {
      // With terrain the rocks gather on the shelf, where the morays and octopuses live.
      const x = terrain
        ? W * (0.1 + (0.26 * (i + 0.5)) / rockCount) + rand(-W * 0.005, W * 0.005)
        : (W * (i + 0.5)) / rockCount + rand(-W * 0.07, W * 0.07);
      this.rocks.push({ x, w: rand(130, 220), h: rand(50, 100) });
    }
    for (let i = 0; i < n; i++) {
      const x = i * 4;
      const b = terrain ? H * shoreProfile(x / W) : base;
      const y0 = b - noise1(x / 110, 3) * H * 0.04 - noise1(x / 27, 9) * 7;
      let y = y0;
      for (const r of this.rocks) {
        const d = (x - r.x) / (r.w / 2);
        if (Math.abs(d) < 1) y = Math.min(y, y0 - r.h * Math.pow(1 - d * d, 0.6) * (0.8 + 0.2 * noise1(x / 11, 5)));
      }
      this.basePx[i] = y0;
      this.floorPx[i] = y;
    }
    this.kelp = [];
    // With terrain, a kelp forest among the shelf rocks, past the coral reef, reaching most of
    // the way to the surface.
    const kelpCount = terrain ? Math.round((W * 0.18) / 110) : Math.max(4, Math.round(W / 170));
    for (let tries = 0; this.kelp.length < kelpCount && tries < 800; tries++) {
      const x = terrain ? rand(W * 0.16, W * 0.36) : rand(20, W - 20);
      if (this.rocks.some((r) => Math.abs(x - r.x) < r.w * (terrain ? 0.4 : 0.55))) continue;
      if (this.kelp.some((k) => Math.abs(k.x - x) < 40)) continue;
      const h = terrain ? rand(0.45, 0.8) * (this.floorAt(x) - 30) : rand(0.2, 0.42) * H;
      this.kelp.push({ x, h, phase: rand(0, TAU) });
    }
    this.kelp.sort((a, b) => a.x - b.x);
    if (terrain) {
      const f = growFlora(W, (x) => this.floorAt(x), this.rocks);
      this.corals = f.corals;
      this.grass = f.grass;
    } else {
      this.corals = [];
      this.grass = [];
    }
    if (this.mode === "ocean") this.buildFarLayers();
  }

  /** Far seabed profiles: rolling hills and reef mounds, bigger the farther they are. */
  private buildFarLayers() {
    const { width: W, height: H } = this;
    const n = Math.ceil((W * 2) / 4) + 2;
    this.farFloors = FAR_LAYERS.map((z, li) => {
      const row = new Float32Array(n);
      const far = 1 - z;
      const shift = 1700 * (li + 1);
      for (let i = 0; i < n; i++) {
        const x = i * 4 - W / 2 + shift;
        const hills = noise1(x / (420 + 380 * far), 21 + li) * H * (0.12 + 0.22 * far);
        const mounds = Math.pow(noise1(x / 150, 31 + li), 3) * H * (0.1 + 0.12 * far);
        if (this.terrain) {
          // Follow the coast: shallow behind the shore, deep behind the abyss.
          const p = shoreProfile(x / W);
          const y = H * (Math.min(0.97, p + 0.05) - 0.02 * li) - (hills + mounds) * (p / 0.94) - noise1(x / 40, 41 + li) * 10;
          row[i] = Math.max(H * 0.12, y);
        } else row[i] = H * (0.97 - 0.02 * li) - hills - mounds - noise1(x / 40, 41 + li) * 10;
      }
      return row;
    });
    // Two to four clumps per screen width, spaced irregularly but reproducibly.
    this.foreground = [];
    for (let x = 300, k = 0; x < W - 100; k++) {
      this.foreground.push({ x, h: 0.6 + 0.4 * hash3(k, 7, 3), seed: k });
      x += 520 + 480 * hash3(k, 9, 5);
    }
  }

  /** Seabed height of far layer `li` at world x. */
  farFloorAt(li: number, x: number) {
    const row = this.farFloors[li];
    if (!row) return this.height;
    const f = clamp((x + this.width / 2) / 4, 0, row.length - 1.001);
    const i = f | 0;
    return lerp(row[i], row[i + 1], f - i);
  }

  floorAt(x: number) {
    return this.sampleRow(this.floorPx, x);
  }

  /** The sand line under the rocks. */
  baseAt(x: number) {
    return this.sampleRow(this.basePx, x);
  }

  private sampleRow(row: Float32Array, x: number) {
    const f = clamp(x / 4, 0, row.length - 1.001);
    const i = f | 0;
    return lerp(row[i], row[i + 1], f - i);
  }

  /** A point `frac` of the way up a swaying kelp stalk. */
  kelpPoint(k: Kelp, frac: number, out: { x: number; y: number }) {
    const t = this.time;
    out.x = k.x + Math.sin(t * 0.6 + k.phase + frac * 2.2) * k.h * 0.06 * frac + Math.sin(t * 0.23 + k.phase) * 10 * frac;
    out.y = this.floorAt(k.x) - k.h * frac;
    return out;
  }

  currentAt(x: number, y: number) {
    return current(x, y, this.time, this.cur2);
  }

  // ── signals animals use ─────────────────────────────────────────────

  emit(kind: WorldEvent["kind"], x: number, y: number) {
    this.events.push({ kind, x, y });
  }

  ink(x: number, y: number) {
    this.emit("ink", x, y);
    // Ink blinds: everything nearby loses track for a moment.
    for (const f of this.fish) {
      if (f.alive && Math.hypot(f.x - x, f.y - y) < 120) f.alarm = 1;
    }
  }

  bubble(x: number, y: number, z = 1) {
    if (this.particles.length < 700) this.particles.push({ kind: 1, x, y, v: rand(15, 30), life: Math.random(), z });
  }

  kill(c: Creature, respawnIn: number) {
    c.alive = false;
    c.respawnAt = this.time + respawnIn;
  }

  /** Eat up to `max` fish within r; krill: true only krill, false no krill, null either. */
  eatFish(x: number, y: number, r: number, max: number, krill: boolean | null) {
    let n = 0;
    for (const f of this.fish) {
      if (n >= max) break;
      if (!f.alive || (krill !== null && (f.species === KRILL) !== krill)) continue;
      if ((f.x - x) ** 2 + (f.y - y) ** 2 > r * r) continue;
      f.alive = false;
      f.respawnAt = this.time + rand(3, 8);
      this.emit("eat", f.x, f.y);
      if (Math.random() < 0.35) this.particles.push({ kind: 2, x: f.x, y: f.y, v: rand(10, 18), life: 25, z: f.depth });
      n++;
    }
    return n;
  }

  /** Nearest catchable fish, preferring stragglers: dense schools confuse predators. */
  prey(x: number, y: number, range: number, krill: boolean | null): Fish | null {
    let best: Fish | null = null;
    let bestScore = Infinity;
    for (const f of this.fish) {
      if (!f.alive || (krill !== null && (f.species === KRILL) !== krill)) continue;
      const d = Math.hypot(f.x - x, f.y - y);
      if (d > range) continue;
      const score = d * (1 + this.bucketCount[this.bucketOf(f.x, f.y)] * 0.07);
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best;
  }

  /** Centre and size of the fish within range (shared object; copy what you need). */
  school(x: number, y: number, range: number, krill: boolean | null) {
    const out = this.schoolOut;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const f of this.fish) {
      if (!f.alive || (krill !== null && (f.species === KRILL) !== krill)) continue;
      if ((f.x - x) ** 2 + (f.y - y) ** 2 > range * range) continue;
      sx += f.x;
      sy += f.y;
      n++;
    }
    out.n = n;
    out.x = n ? sx / n : x;
    out.y = n ? sy / n : y;
    return out;
  }

  /** x of the nearest food scrap resting on the seabed, or null. */
  restingCrumb(x: number, range: number) {
    let best: number | null = null;
    let bestD = range;
    for (const p of this.particles) {
      if (p.kind !== 2 || p.y < this.floorAt(p.x) - 3) continue;
      const d = Math.abs(p.x - x);
      if (d < bestD) {
        bestD = d;
        best = p.x;
      }
    }
    return best;
  }

  eatCrumb(x: number) {
    for (const p of this.particles) {
      if (p.kind === 2 && Math.abs(p.x - x) < 10) {
        p.y = this.floorAt(p.x);
        p.life = 0;
        return;
      }
    }
  }

  /** Pellets of user food in the water (sinking, not yet on the seabed). */
  private foodN = 0;

  /** Feed mode: scatter a pinch of food pellets at (x, y); they sink, fish gather and eat them. */
  feed(x: number, y: number) {
    let n = 0;
    for (const p of this.particles) if (p.fed) n++;
    const add = Math.min(12, FOOD_MAX - n);
    const top = Math.max(2, y);
    for (let i = 0; i < add; i++) {
      this.particles.push({ kind: 2, x: x + rand(-14, 14), y: top + rand(-6, 6), v: rand(7, 13), life: 30, z: 1, fed: true });
    }
    if (y < 40) this.surface.impulse(x, 60, 8);
    this.foodN = n + add;
  }

  /** The nearest sinking food pellet within range, or null. */
  nearFood(x: number, y: number, range: number): { x: number; y: number } | null {
    if (this.foodN === 0) return null;
    let best: Particle | null = null;
    let bestD = range * range;
    for (const p of this.particles) {
      if (!p.fed || p.y >= this.floorAt(p.x) - 3) continue;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /** Sinking pellets draw calm fish in; a fish that reaches one eats it. */
  private stepFood() {
    let n = 0;
    const ps = this.particles;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      if (!p.fed || p.y >= this.floorAt(p.x) - 3) continue;
      n++;
      this.lures.push({ x: p.x, y: p.y, r: 300 });
      for (const f of this.fish) {
        if (!f.alive) continue;
        const dx = f.x - p.x;
        if (dx > 7 || dx < -7) continue;
        const dy = f.y - p.y;
        if (dy > 7 || dy < -7) continue;
        // A nibble at a time: a pinch lasts a moment while the school mobs it.
        if (Math.random() > 0.08) continue;
        ps.splice(i, 1);
        n--;
        if (Math.random() < 0.3) this.emit("eat", p.x, p.y);
        break;
      }
    }
    this.foodN = n;
  }

  /** Placement mode: put an animal of this kind at (x, y). Returns it, or null at the cap. */
  addCreature(kind: Kind, x: number, y: number): Creature | null {
    if (this.width < 1 || this.placedCount >= PLACED_MAX) return null;
    const def = DEFS[kind];
    x = clamp(x, 10, this.width - 10);
    const slot = this.creatures.filter((c) => c.kind === kind).length;
    const c = makeCreature(kind, this.nextCreatureId++, slot);
    c.placed = true;
    c.L = def.sprite ? def.size(0) * this.cw : def.size(this.sizeRef);
    c.depth = rand(def.depth[0], def.depth[1]);
    def.spawn(c, this, slot);
    const fl = this.floorAt(x);
    if (kind === "seahorse" && this.kelp.length) {
      // Seahorses hold on to the nearest kelp stalk.
      let best = 0;
      for (let i = 1; i < this.kelp.length; i++) if (Math.abs(this.kelp[i].x - x) < Math.abs(this.kelp[best].x - x)) best = i;
      c.home = best;
    } else if (kind === "moray" && this.rocks.length) {
      // A moray needs a den: the rock nearest to where it was put.
      let best = this.rocks[0];
      for (const r of this.rocks) if (Math.abs(r.x - x) < Math.abs(best.x - x)) best = r;
      const side = x < best.x ? -1 : 1;
      c.homeX = best.x + side * best.w * 0.3;
      c.homeY = this.floorAt(c.homeX) + 14;
      c.face = c.faceWant = side;
      c.x = c.homeX;
      c.y = c.homeY;
      this.version++;
    } else if (def.seabed) {
      // Seabed animals keep their own height above the floor.
      const lift = this.floorAt(c.x) - c.y;
      c.x = x;
      c.y = fl - lift;
    } else {
      c.x = x;
      c.y = clamp(y, 12, fl - c.L * 0.3);
      c.homeX = x;
      c.homeY = c.y;
      c.dir = c.face >= 0 ? 1 : -1;
    }
    c.respawnAt = 0;
    this.creatures.push(c);
    return c;
  }

  get placedCount() {
    let n = 0;
    for (const c of this.creatures) if (c.placed) n++;
    return n;
  }

  /** Take out every animal the user put in. */
  clearPlaced() {
    const gone = new Set(this.creatures.filter((c) => c.placed));
    if (!gone.size) return;
    this.creatures = this.creatures.filter((c) => !c.placed);
    for (const c of this.creatures) if (c.target && gone.has(c.target as Creature)) {
      c.target = null;
      c.mode = 0;
    }
    if ([...gone].some((c) => c.kind === "moray")) this.version++;
  }

  splash(x: number, y: number) {
    this.emit("splash", x, y);
    // At (or above) the surface: a drop into the water.
    if (y < 60) this.surface.impulse(x, 200, 14);
    const r = 240;
    for (const f of this.fish) {
      if (!f.alive) continue;
      const dx = f.x - x;
      const dy = f.y - y;
      const d = Math.hypot(dx, dy);
      if (d > r || d < 1e-3) continue;
      // Flash expansion: everybody nearby bolts straight out.
      const k = (1 - d / r) * 260;
      f.vx += (dx / d) * k;
      f.vy += (dy / d) * k;
      f.alarm = 1;
    }
    // A sudden disturbance makes an octopus ink and bolt, a pufferfish swell, a lobster
    // tail-flip and a stingray glide off.
    for (const c of this.creatures) {
      if (c.alive && (c.kind === "puffer" || c.kind === "lobster" || c.kind === "stingray") && Math.hypot(c.x - x, c.y - y) < 170) {
        c.aux = c.kind === "puffer" ? 4 : 1;
      }
      if (c.alive && c.kind === "octopus" && Math.hypot(c.x - x, c.y - y) < 160 && c.state !== "jetting away (ink!)") {
        c.state = "jetting away (ink!)";
        c.stateT = 0;
        this.ink(c.x, c.y);
      }
    }
  }

  // ── simulation ──────────────────────────────────────────────────────

  step(dt: number) {
    this.time += dt;
    if (this.timeMode === "auto") {
      this.dayTime += dt * this.daySpeed;
    }
    this.rebuildHash();
    this.stepCreatures(dt);
    if (this.foodN > 0) this.stepFood();
    this.stepFish(dt);
    this.stepParticles(dt);
    this.respawnFish();
    this.stepSurface(dt);
  }

  private stepCreatures(dt: number) {
    this.herds.length = 0;
    this.lures.length = 0;
    this.threats.length = 0;
    for (const c of this.creatures) {
      if (!c.alive) {
        if (this.time >= c.respawnAt) respawn(c, this);
        continue;
      }
      const def = DEFS[c.kind];
      c.stateT += dt;
      def.think(c, this, dt);
      integrate(c, def, this, dt);
      if (def.fear > 0) {
        const fx = (c.face >= 0 ? 1 : -1) * Math.cos(c.pitch);
        const fy = -Math.sin(c.pitch);
        const half = c.L * 0.45;
        const x0 = c.x + fx * half;
        const y0 = c.y + fy * half;
        const x1 = c.x - fx * half;
        const y1 = c.y - fy * half;
        const r = def.fear * c.L + 40;
        this.threats.push({
          bx0: Math.min(x0, x1) - r, bx1: Math.max(x0, x1) + r, by0: Math.min(y0, y1) - r, by1: Math.max(y0, y1) + r,
          x0, y0, x1, y1, r, fx, fy,
        });
      }
    }
  }

  private rebuildHash() {
    const size = this.perception;
    const pad = 2;
    this.bucketCols = Math.ceil(this.width / size) + pad * 2;
    this.bucketRows = Math.ceil(this.height / size) + pad * 2;
    const n = this.bucketCols * this.bucketRows;
    if (this.bucketHead.length !== n) {
      this.bucketHead = new Int32Array(n);
      this.bucketCount = new Uint16Array(n);
    }
    this.bucketHead.fill(-1);
    this.bucketCount.fill(0);
    if (this.bucketNext.length !== this.fish.length) this.bucketNext = new Int32Array(this.fish.length);
    for (let i = 0; i < this.fish.length; i++) {
      const f = this.fish[i];
      if (!f.alive) continue;
      const b = this.bucketOf(f.x, f.y);
      this.bucketNext[i] = this.bucketHead[b];
      this.bucketHead[b] = i;
      this.bucketCount[b]++;
    }
  }

  private bucketOf(x: number, y: number) {
    const size = this.perception;
    const c = clamp(Math.floor(x / size) + 2, 0, this.bucketCols - 1);
    const r = clamp(Math.floor(y / size) + 2, 0, this.bucketRows - 1);
    return r * this.bucketCols + c;
  }

  private stepFish(dt: number) {
    const { fish, threats, herds, lures, pointer, width: W, height: H, time } = this;
    const binned = this.mode === "ocean";
    if (binned) {
      const nb = Math.ceil(W / THREAT_BIN) + 1;
      const bins = this.threatBins;
      while (bins.length < nb) bins.push([]);
      for (const b of bins) b.length = 0;
      for (const th of threats) {
        const b0 = clamp(Math.floor(th.bx0 / THREAT_BIN), 0, nb - 1);
        const b1 = clamp(Math.floor(th.bx1 / THREAT_BIN), 0, nb - 1);
        for (let b = b0; b <= b1; b++) bins[b].push(th);
      }
    }
    const R = this.perception;
    const R2 = R * R;
    const foreignSep = this.foreignSep;
    const size = this.perception;
    const cols = this.bucketCols;
    const rows = this.bucketRows;
    const head = this.bucketHead;
    const next = this.bucketNext;
    const cur = this.cur;
    const calmDecay = Math.exp(-dt * 0.7);
    const contagion = Math.min(1, dt * 6);
    const night = this.night;

    for (let i = 0; i < fish.length; i++) {
      const f = fish[i];
      if (!f.alive) continue;
      const sp = SPECIES[f.species];
      const spread = 1 + 1.8 * f.alarm;
      const sepX = this.sepX[f.species] * spread;
      const sepY = this.sepY[f.species] * spread;

      const speed = Math.hypot(f.vx, f.vy) || 1;
      const hx = f.vx / speed;
      const hy = f.vy / speed;

      let ax = 0;
      let ay = 0;
      let sx = 0;
      let sy = 0;
      let avx = 0;
      let avy = 0;
      let cx = 0;
      let cy = 0;
      let n = 0;
      let neighbourAlarm = 0;

      const bc = clamp(Math.floor(f.x / size) + 2, 0, cols - 1);
      const br = clamp(Math.floor(f.y / size) + 2, 0, rows - 1);
      for (let r = Math.max(0, br - 1); r <= Math.min(rows - 1, br + 1); r++) {
        for (let c = Math.max(0, bc - 1); c <= Math.min(cols - 1, bc + 1); c++) {
          let j = head[r * cols + c];
          while (j !== -1) {
            if (j !== i) {
              const o = fish[j];
              const dx = o.x - f.x;
              const dy = o.y - f.y;
              const d2 = dx * dx + dy * dy;
              if (d2 < R2 && d2 > 1e-6) {
                const d = Math.sqrt(d2);
                if ((dx * hx + dy * hy) / d > BLIND_COS) {
                  const qx = dx / sepX;
                  const qy = dy / sepY;
                  const q2 = qx * qx + qy * qy;
                  if (q2 < 1) {
                    const q = Math.sqrt(q2) || 1e-3;
                    const k = (1 - q) / q;
                    sx -= qx * k;
                    sy -= qy * k;
                  }
                  if (o.species === f.species) {
                    avx += o.vx;
                    avy += o.vy;
                    cx += dx;
                    cy += dy;
                    n++;
                  } else if (d < foreignSep) {
                    const k = ((1 - d / foreignSep) / d) * 0.6;
                    sx -= dx * k;
                    sy -= dy * k;
                  }
                  if (o.alarm > neighbourAlarm) neighbourAlarm = o.alarm;
                }
              }
            }
            j = next[j];
          }
        }
      }

      ax += sx * FISH_SEPARATION_K;
      ay += sy * FISH_SEPARATION_K;
      if (n > 0) {
        const alignK = FISH_ALIGN_K * sp.align;
        const cohesionK = FISH_COHESION_K * sp.cohesion * (1 - 0.8 * f.alarm);
        ax += (avx / n - f.vx) * alignK + (cx / n) * cohesionK;
        ay += (avy / n - f.vy) * alignK + (cy / n) * cohesionK;
        if (sp.mill > 0) {
          const cl = Math.hypot(cx, cy) || 1;
          ax += (-cy / cl) * f.millDir * sp.mill * (1 - f.alarm);
          ay += (cx / cl) * f.millDir * sp.mill * (1 - f.alarm);
        }
      }

      // Predators: distance to the nearest point on each animal's head-to-tail line.
      let fear = 0;
      const near = binned ? this.threatBins[clamp(Math.floor(f.x / THREAT_BIN), 0, this.threatBins.length - 1)] : threats;
      for (const th of near) {
        if (f.x < th.bx0 || f.x > th.bx1 || f.y < th.by0 || f.y > th.by1) continue;
        const segX = th.x1 - th.x0;
        const segY = th.y1 - th.y0;
        const u = clamp(((f.x - th.x0) * segX + (f.y - th.y0) * segY) / (segX * segX + segY * segY || 1), 0, 1);
        const dx = f.x - (th.x0 + segX * u);
        const dy = f.y - (th.y0 + segY * u);
        const d = Math.hypot(dx, dy);
        if (d >= th.r || d < 1e-3) continue;
        let w = 1 - d / th.r;
        w *= w;
        // Fountain effect: break to whichever side of the predator's path you're on.
        const side = th.fx * (f.y - th.y0) - th.fy * (f.x - th.x0) >= 0 ? 1 : -1;
        ax += ((dx / d) * 0.7 - th.fy * side * 0.9) * FISH_FLEE_K * w;
        ay += ((dy / d) * 0.7 + th.fx * side * 0.9) * FISH_FLEE_K * w;
        fear = Math.max(fear, Math.sqrt(w));
      }

      // Herding (orca carousel, bubble net): fish are driven into a tight ball.
      for (const h of herds) {
        const dx = h.x - f.x;
        const dy = h.y - f.y;
        const d = Math.hypot(dx, dy);
        if (d < h.r && d > 1) {
          ax += (dx / d) * 260 * (d / h.r);
          ay += (dy / d) * 260 * (d / h.r);
        }
      }

      // Calm fish drift toward an anglerfish's glowing lure.
      if (f.alarm < 0.3) {
        for (const l of lures) {
          const dx = l.x - f.x;
          const dy = l.y - f.y;
          const d = Math.hypot(dx, dy);
          if (d < l.r && d > 1) {
            ax += (dx / d) * 110 * (1 - d / l.r);
            ay += (dy / d) * 110 * (1 - d / l.r);
          }
        }
      }

      if (pointer.active) {
        const pr = 130;
        const dx = f.x - pointer.x;
        const dy = f.y - pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < pr && d > 1e-3) {
          const w = (1 - d / pr) ** 2;
          ax += (dx / d) * FISH_FLEE_K * w;
          ay += (dy / d) * FISH_FLEE_K * w;
          fear = Math.max(fear, Math.sqrt(w) * 0.8);
        }
      }

      let alarm = Math.max(f.alarm * calmDecay, fear);
      const relayed = neighbourAlarm * 0.86;
      if (relayed > alarm) alarm += (relayed - alarm) * contagion;
      f.alarm = alarm;

      // Preferred depth for this time of day.
      const floor = this.floorAt(f.x);
      const pref = (lerp(sp.day, sp.night, night) + f.band) * floor;
      const slack = H * 0.07;
      const off = pref - f.y;
      if (off > slack) ay += (off - slack) * 0.9;
      else if (off < -slack) ay += (off + slack) * 0.9;

      // Soft walls: surface, sides, seabed.
      const m = 36;
      if (f.x < m) ax += (m - f.x) * 7;
      else if (f.x > W - m) ax -= (f.x - (W - m)) * 7;
      const zone = this.fishZones[f.species];
      if (zone) {
        // A gentle pull back into the species' stretch of the ocean.
        if (f.x < zone[0]) ax += Math.min(40, (zone[0] - f.x) * 0.2);
        else if (f.x > zone[1]) ax -= Math.min(40, (f.x - zone[1]) * 0.2);
      }
      if (f.y < m) ay += (m - f.y) * 7;
      else if (f.y > floor - 24) ay -= (f.y - (floor - 24)) * 12;

      current(f.x, f.y, time, cur);
      // Correlated wander (~0.8 s memory): fish meander gently instead of twitching.
      f.jx = ouStep(f.jx, dt, 1.25, sp.jitter * 0.55);
      f.jy = ouStep(f.jy, dt, 1.25, sp.jitter * 0.4);
      ax += cur.x * 0.5 + f.jx;
      ay += cur.y * 0.5 + f.jy;
      ay -= f.vy * sp.verticalDrag * (1 - 0.7 * f.alarm);

      const preferred = sp.cruise * (1 + 1.3 * f.alarm);
      ax += (preferred - speed) * hx * 1.6;
      ay += (preferred - speed) * hy * 1.6;

      const before = Math.atan2(f.vy, f.vx);
      f.vx += ax * dt;
      f.vy += ay * dt;
      const maxSpeed = sp.maxSpeed * (1 + 1.8 * f.alarm);
      const s = Math.hypot(f.vx, f.vy);
      if (s > maxSpeed) {
        f.vx *= maxSpeed / s;
        f.vy *= maxSpeed / s;
      } else if (s < sp.minSpeed && s > 1e-3) {
        f.vx *= sp.minSpeed / s;
        f.vy *= sp.minSpeed / s;
      }
      // Bodies can't pivot instantly: cap the turn rate (calm cruising vs. a startle C-start).
      let turned = angleDiff(before, Math.atan2(f.vy, f.vx));
      const maxTurn = (3.2 + 9 * f.alarm) * dt;
      if (Math.abs(turned) > maxTurn) {
        turned = turned > 0 ? maxTurn : -maxTurn;
        const sNow = Math.hypot(f.vx, f.vy);
        f.vx = Math.cos(before + turned) * sNow;
        f.vy = Math.sin(before + turned) * sNow;
      }
      f.turn += (turned / dt - f.turn) * Math.min(1, dt * 8);
      f.phase += dt * (7 + Math.hypot(f.vx, f.vy) * 0.12);
      f.x = clamp(f.x + f.vx * dt, -60, W + 60);
      f.y = clamp(f.y + f.vy * dt, -60, H + 60);
    }
  }

  private stepSurface(dt: number) {
    const sf = this.surface;
    sf.gain = 1 - 0.4 * this.night;
    // Animals swimming just under the surface drag ripples along behind them.
    for (const c of this.creatures) {
      if (!c.alive) continue;
      const def = DEFS[c.kind];
      if (def.seabed || def.sprite || c.airborne) continue;
      const top = c.y - c.L * 0.12;
      if (top > 14) continue;
      const near = 1 - Math.max(0, top) / 14;
      // ~25 px/s of surface velocity per second at 100 px/s: a wake of a few pixels.
      const amt = (Math.abs(c.vy) + 0.2 * Math.abs(c.vx)) * 0.25 * near * dt;
      const back = c.face >= 0 ? -1 : 1;
      sf.impulse(c.x + back * c.L * 0.3, amt, c.L * 0.15);
    }
    sf.step(dt, this.time);
  }

  private stepParticles(dt: number) {
    const { particles: ps, width: W, time } = this;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      if (p.kind === 0) {
        p.y += p.v * dt;
        p.x += Math.sin(time * 0.3 + p.v) * 4 * dt;
        if (p.y > this.floorAt(p.x)) {
          p.y = -4;
          p.x = rand(0, W);
        }
      } else if (p.kind === 3) {
        // Spray: thrown up, falls back under gravity and is gone when it lands in the water.
        p.v += 400 * dt;
        p.x += (p.vx ?? 0) * dt;
        p.y += p.v * dt;
        p.life -= dt * 0.5;
        if ((p.v > 0 && p.y > this.surface.heightAt(p.x)) || p.life <= 0) ps.splice(i, 1);
      } else if (p.kind === 4) {
        // A blow: rises fast, slows in the air, spreads, drifts and fades in under two seconds.
        const drag = Math.exp(-dt * 1.8);
        p.v = p.v * drag + 30 * dt;
        p.vx = (p.vx ?? 0) * drag + 6 * dt;
        p.x += p.vx * dt;
        p.y += p.v * dt;
        p.life -= dt / 1.7;
        if (p.life <= 0) ps.splice(i, 1);
      } else if (p.kind === 1) {
        p.y -= p.v * dt;
        p.v = Math.min(80, p.v + 40 * dt);
        p.x += Math.sin(time * 4 + p.life * 20) * 12 * dt;
        if (p.y < -5) ps.splice(i, 1);
      } else {
        const fl = this.floorAt(p.x) - 2;
        if (p.y < fl) p.y = Math.min(fl, p.y + p.v * dt);
        else {
          p.life -= dt;
          if (p.life <= 0) ps.splice(i, 1);
        }
      }
    }
  }

  private respawnFish() {
    const { time, width: W } = this;
    const due: Fish[] = [];
    for (const f of this.fish) if (!f.alive && f.respawnAt <= time) due.push(f);
    if (due.length === 0) return;
    if (due.length < 6 && time - this.lastSpawn < 9) return;
    this.lastSpawn = time;

    // A new school swims in from one side, at its species' depth.
    let left = Math.random() < 0.5;
    const species = pickSpecies();
    const sp = SPECIES[species];
    const band = rand(-0.1, 0.1);
    // With terrain, a school comes in from the edge of the ocean it lives next to.
    const zone = this.fishZones[species];
    if (zone && !(zone[0] <= W * 0.05 && zone[1] >= W * 0.95)) left = zone[0] <= W * 0.05;
    const x = left ? -20 : W + 20;
    const y = clamp(lerp(sp.day, sp.night, this.night) + band, 0.05, 0.9) * this.floorAt(x);
    const inward = (left ? 0 : Math.PI) + rand(-0.3, 0.3);
    const millDir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    for (const f of due.slice(0, sp.schoolSize[1])) {
      Object.assign(f, {
        alive: true, species, alarm: 0, turn: 0, millDir, band,
        x: x + rand(-1, 1) * this.perception,
        y: y + rand(-1, 1) * this.perception,
        vx: Math.cos(inward) * sp.cruise * 1.4,
        vy: Math.sin(inward) * sp.cruise * 1.4,
      });
    }
  }
}
