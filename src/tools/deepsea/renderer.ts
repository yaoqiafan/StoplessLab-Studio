/**
 * Draws the deep-ocean World as a grid of ASCII cells, back to front:
 *   water gradient + sun shafts (they fade at night) → faint cell grid → marine snow,
 *   bubbles, food scraps → cyan wake and sonar/song ripples → kelp → seabed → fish
 *   glyphs → animals → ink clouds → feeding flashes → HUD and hover label.
 *
 * Animals are rasterised cell by cell from their side-view shape functions with
 * supersampled edges (the technique the original sharks used), or stamped from
 * small ASCII sprites, mirrored when they face left.
 */
import { clamp, hash3 } from "./math";
import { DEFS, F_BODY, F_EDGE, F_EYE, F_FIN, F_GLOW, F_MARK, F_MOUTH, F_PALE, F_SPRITE, type Creature, type Def, type Shape } from "./creatures";
import { SPECIES } from "./species";
import type { World } from "./world";
import { translateAnimalName, translateBehaviorState, translatePhase, type OceanLocale } from "./i18n";

const ACCENTS = ["#e0892c", "#e03a32", "#b44ae0", "#33c8cc", "#3cb54a", "#3150e8", "#d9c14a"];
// Sparse glyphs on bright skin, dense glyphs in shadow, so the texture reinforces the shading.
const SKIN_RAMP = ":;t%SX8#@";
const FIN_GLYPHS = "%;tS:";
const MARK_GLYPHS = "#%@";
const PALE_GLYPHS = ".:'`";
const EDGE_HEAVY = ":;";
const EDGE_LIGHT = ".',`";
const GLOW_RAMP = ".:-=+*#";
const WAKE_LEVELS = 6;
// Sub-cell sample offsets for anti-aliased silhouettes.
const SUBSAMPLES = [0.25, 0.3, 0.75, 0.3, 0.25, 0.72, 0.75, 0.72];
const MIRROR: Record<string, string> = { "(": ")", ")": "(", "/": "\\", "\\": "/", "<": ">", ">": "<", "{": "}", "}": "{", "[": "]", "]": "[", "`": "'", "'": "`" };
const DEFAULT_PALE: [number, number, number] = [225, 230, 238];

/**
 * 方向感知边缘字形：按 4 个子采样点命中掩码（TL=1, TR=2, BL=4, BR=8，屏幕 Y 向下）
 * 给出轮廓走向。null = 无明确走向（无命中 / 全命中 / 对角鞍点），回退原随机边缘字形。
 */
const EDGE_DIR: Array<string | null> = [
  null, // 0  仅中心命中
  "/", // 1  TL
  "\\", // 2  TR
  "-", // 3  TL+TR
  "\\", // 4  BL
  "|", // 5  TL+BL
  null, // 6  TR+BL 鞍点
  "/", // 7  TL+TR+BL
  "/", // 8  BR
  null, // 9  TL+BR 鞍点
  "|", // 10 TR+BR
  "\\", // 11 TL+TR+BR
  "-", // 12 BL+BR
  "\\", // 13 TL+BL+BR
  "/", // 14 TR+BL+BR
  null, // 15 四角全中、中心未中（凹形内缘）
];

export type SpotlightMode = "off" | "cyan" | "amber";
const SPOT_RGB: Record<Exclude<SpotlightMode, "off">, [number, number, number]> = {
  cyan: [110, 215, 255],
  amber: [255, 196, 120],
};

/** 洋流泳道：深度比例、流速（px/s，正 = 向右）、波长系数、振幅（行高倍数）、相位 */
const CURRENT_LANES = [
  { y: 0.2, speed: 22, freq: 0.011, amp: 0.9, phase: 0.3 },
  { y: 0.33, speed: -15, freq: 0.008, amp: 1.3, phase: 2.1 },
  { y: 0.47, speed: 27, freq: 0.0135, amp: 0.8, phase: 4.0 },
  { y: 0.61, speed: -19, freq: 0.0095, amp: 1.1, phase: 1.2 },
  { y: 0.75, speed: 13, freq: 0.012, amp: 0.7, phase: 5.3 },
];
const CURRENT_GLYPHS = "~-,._~-";

const rgb = (r: number, g: number, b: number) => `rgb(${Math.min(255, r) | 0},${Math.min(255, g) | 0},${Math.min(255, b) | 0})`;

function mirrorLine(s: string) {
  let o = "";
  for (let i = s.length - 1; i >= 0; i--) o += MIRROR[s[i]] ?? s[i];
  return o;
}

/** Faint cell grid, snapped to device pixels. */
export function paintGrid(g: CanvasRenderingContext2D, W: number, H: number, cw: number, ch: number, dpr: number, alpha = 0.055) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.strokeStyle = `rgba(255,255,255,${alpha})`;
  g.lineWidth = 1;
  g.beginPath();
  for (let c = 0; c <= Math.ceil(W / cw); c++) {
    const x = Math.round(c * cw * dpr) + 0.5;
    g.moveTo(x, 0);
    g.lineTo(x, H * dpr);
  }
  for (let r = 0; r <= Math.ceil(H / ch); r++) {
    const y = Math.round(r * ch * dpr) + 0.5;
    g.moveTo(0, y);
    g.lineTo(W * dpr, y);
  }
  g.stroke();
}

interface Ring {
  x: number;
  y: number;
  r: number;
  v: number;
  max: number;
  a: number;
}

export class AsciiRenderer {
  private ctx: CanvasRenderingContext2D;
  private grid: HTMLCanvasElement;
  private floor: HTMLCanvasElement;
  private dpr = 1;
  private width = 0;
  private height = 0;
  private cw = 12;
  private ch = 18;
  private cols = 0;
  private rows = 0;
  private fontFamily = "ui-monospace, Menlo, monospace";
  private floorVersion = -1;
  private locale: OceanLocale = "zh";
  private showHud = true;
  private showHoverLabel = true;
  private customCellSize: number | null = null;

  private energy = new Float32Array(0);
  private energyTmp = new Float32Array(0);
  private ink = new Float32Array(0);
  private inkTmp = new Float32Array(0);
  private heat = new Float32Array(0);
  private rings: Ring[] = [];
  private wakeBuckets: number[][] = Array.from({ length: WAKE_LEVELS }, () => []);
  private wakeStyles = Array.from({ length: WAKE_LEVELS }, (_, l) => `rgba(110,230,255,${((l + 1) / WAKE_LEVELS).toFixed(3)})`);

  /** Per cell: what's drawn there this frame. Owner is creature index + 1. */
  private cFlag = new Uint8Array(0);
  private cShade = new Float32Array(0);
  private cKey = new Uint32Array(0);
  private cOwner = new Int16Array(0);
  private cChar = new Uint16Array(0);
  /** 边缘格的 4-bit 子采样命中掩码（仅 F_EDGE 格有意义） */
  private cEdgeMask = new Uint8Array(0);
  private spotlight: SpotlightMode = "off";
  private spotAuto = false;
  private currents = false;
  /** 本帧探照灯状态（CSS 像素坐标）；radius = 0 表示无探照灯 */
  private spot = { x: 0, y: 0, radius: 0, gain: 0, rgb: [0, 0, 0] as [number, number, number] };
  private spotCanvas: HTMLCanvasElement | null = null;
  private debugMotion = false;
  private fishStamp = new Uint32Array(0);
  private fishOwner = new Int32Array(0);
  private frameId = 0;
  private orderIdx: number[] = [];
  private out: Shape = { flag: 0, shade: 0 };
  private hs = 0;
  private hw = 0;
  private pt = { x: 0, y: 0 };
  private pt2 = { x: 0, y: 0 };

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("2D canvas unavailable");
    this.ctx = ctx;
    this.grid = document.createElement("canvas");
    this.floor = document.createElement("canvas");
  }

  get cellWidth() {
    return this.cw;
  }

  get cellHeight() {
    return this.ch;
  }

  setFontFamily(family: string) {
    if (family) this.fontFamily = family;
  }

  /** null = 按画布宽度自动适配（7–11px）；否则使用用户指定的像素格宽（3–18px） */
  setCellSize(size: number | null) {
    const next = size === null ? null : clamp(Math.round(size), 3, 18);
    if (this.customCellSize === next) return false;
    this.customCellSize = next;
    if (this.width >= 1 && this.height >= 1) {
      this.resize(this.width, this.height, this.dpr);
      return true;
    }
    return false;
  }

  resize(width: number, height: number, dpr: number) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.cw =
      this.customCellSize !== null
        ? clamp(Math.round(this.customCellSize), 3, 18)
        : clamp(Math.round(width / 160), 7, 11);
    this.ch = Math.max(4, Math.round(this.cw * 1.45));
    this.cols = Math.ceil(width / this.cw);
    this.rows = Math.ceil(height / this.ch);
    for (const c of [this.canvas, this.grid, this.floor]) {
      c.width = Math.round(width * dpr);
      c.height = Math.round(height * dpr);
    }
    const n = this.cols * this.rows;
    this.energy = new Float32Array(n);
    this.energyTmp = new Float32Array(n);
    this.ink = new Float32Array(n);
    this.inkTmp = new Float32Array(n);
    this.heat = new Float32Array(n);
    this.cFlag = new Uint8Array(n);
    this.cShade = new Float32Array(n);
    this.cKey = new Uint32Array(n);
    this.cOwner = new Int16Array(n);
    this.cChar = new Uint16Array(n);
    this.cEdgeMask = new Uint8Array(n);
    this.fishStamp = new Uint32Array(n);
    this.fishOwner = new Int32Array(n);
    const g = this.grid.getContext("2d");
    if (g) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, this.grid.width, this.grid.height);
      const gridAlpha = this.cw <= 4 ? 0 : this.cw === 5 ? 0.015 : 0.03;
      if (gridAlpha > 0) paintGrid(g, width, height, this.cw, this.ch, dpr, gridAlpha);
    }
    this.floorVersion = -1;
  }

  private get font() {
    return `600 ${Math.max(5, Math.round(this.ch * 0.74))}px ${this.fontFamily}`;
  }

  private get spriteFont() {
    return `600 ${Math.max(7, Math.round(this.ch * 0.82))}px ${this.fontFamily}`;
  }

  render(world: World, dt: number) {
    const { ctx, dpr, cols } = this;
    if (cols === 0) return;
    const t = world.time;
    if (this.floorVersion !== world.version) {
      this.paintFloor(world);
      this.floorVersion = world.version;
    }

    this.consumeEvents(world);
    this.stepRings(dt);
    this.rasterize(world, t);
    this.depositWake(world);
    this.diffuse(dt);

    this.updateSpot(world, t);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.paintWater(world, t);
    this.paintSpotVolume();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.grid, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawParticles(world);

    ctx.font = this.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (this.currents) this.drawCurrents(world, t);
    this.drawWake();
    this.drawKelp(world);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.floor, 0, 0);
    this.paintSpotFloor();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawFish(world);
    this.drawCreatures(world, t);
    this.drawInk();
    this.drawHeat();
    if (this.debugMotion) this.drawMotionDebug(world);
    this.drawHud(world);
  }

  // ── fields ──────────────────────────────────────────────────────────

  private cellIndex(x: number, y: number) {
    const c = Math.floor(x / this.cw);
    const r = Math.floor(y / this.ch);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }

  private stamp(field: Float32Array, x: number, y: number, radius: number, amount: number) {
    const c0 = Math.floor(x / this.cw);
    const r0 = Math.floor(y / this.ch);
    for (let r = r0 - radius; r <= r0 + radius; r++) {
      for (let c = c0 - radius; c <= c0 + radius; c++) {
        if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
        const d = Math.hypot(c - c0, (r - r0) * 1.4);
        if (d > radius + 0.5) continue;
        const i = r * this.cols + c;
        field[i] = Math.min(1.6, field[i] + amount * (1 - d / (radius + 1)));
      }
    }
  }

  private consumeEvents(world: World) {
    for (const e of world.events) {
      switch (e.kind) {
        case "eat":
          this.stamp(this.heat, e.x, e.y, 2, 1);
          this.stamp(this.energy, e.x, e.y, 3, 0.9);
          break;
        case "splash":
          this.stamp(this.energy, e.x, e.y, 6, 1.4);
          break;
        case "click": // echolocation: a quick, tight sonar ping
          this.rings.push({ x: e.x, y: e.y, r: 4, v: 420, max: 260, a: 0.7 });
          break;
        case "song": // whale song: a slow, wide pulse
          this.rings.push({ x: e.x, y: e.y, r: 10, v: 90, max: 520, a: 0.5 });
          break;
        case "slap":
          this.stamp(this.energy, e.x, e.y, 4, 1.2);
          this.rings.push({ x: e.x, y: e.y, r: 4, v: 260, max: 140, a: 0.8 });
          break;
        case "ink":
          this.stamp(this.ink, e.x, e.y, 5, 1.8);
          break;
      }
    }
    world.events.length = 0;
  }

  private stepRings(dt: number) {
    const { rings, energy, cw } = this;
    for (let k = rings.length - 1; k >= 0; k--) {
      const ring = rings[k];
      ring.r += ring.v * dt;
      if (ring.r > ring.max) {
        rings.splice(k, 1);
        continue;
      }
      const level = 0.46 + ring.a * (1 - ring.r / ring.max);
      const steps = Math.max(8, Math.ceil((ring.r * Math.PI * 2) / cw));
      for (let s = 0; s < steps; s++) {
        const a = (s / steps) * Math.PI * 2;
        const i = this.cellIndex(ring.x + Math.cos(a) * ring.r, ring.y + Math.sin(a) * ring.r * 0.8);
        if (i >= 0 && energy[i] < level) energy[i] = level;
      }
    }
  }

  private depositWake(world: World) {
    const { energy } = this;
    for (const f of world.fish) {
      if (!f.alive) continue;
      const i = this.cellIndex(f.x, f.y);
      if (i >= 0) energy[i] = Math.min(1.6, energy[i] + 0.012 + f.alarm * 0.03);
    }
    for (const c of world.creatures) {
      if (!c.alive || DEFS[c.kind].sprite) continue;
      const speed = Math.hypot(c.vx, c.vy);
      if (speed < 8) continue;
      // The tail sweeps the most water.
      const fx = (c.face >= 0 ? 1 : -1) * Math.cos(c.pitch);
      const fy = -Math.sin(c.pitch);
      const i = this.cellIndex(c.x - fx * c.L * 0.45, c.y - fy * c.L * 0.45);
      if (i >= 0) energy[i] = Math.min(1.6, energy[i] + 0.05 + speed * 0.0015);
    }
    if (world.pointer.active) this.stamp(energy, world.pointer.x, world.pointer.y, 1, 0.08);
  }

  /** Blur + decay, so wakes spread like ripples and ink billows out and slowly clears. */
  private diffuse(dt: number) {
    [this.energy, this.energyTmp] = [this.blur(this.energy, this.energyTmp, Math.exp(-dt * 1.5)), this.energy];
    [this.ink, this.inkTmp] = [this.blur(this.ink, this.inkTmp, Math.exp(-dt * 0.35)), this.ink];
    const heatDecay = Math.exp(-dt * 2.2);
    for (let i = 0; i < this.heat.length; i++) this.heat[i] *= heatDecay;
  }

  /** Writes the blurred field into dst and returns it. */
  private blur(src: Float32Array, dst: Float32Array<ArrayBuffer>, decay: number) {
    const { cols, rows } = this;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const l = c > 0 ? src[i - 1] : src[i];
        const rt = c < cols - 1 ? src[i + 1] : src[i];
        const u = r > 0 ? src[i - cols] : src[i];
        const d = r < rows - 1 ? src[i + cols] : src[i];
        dst[i] = (src[i] * 4 + l + rt + u + d) * 0.125 * decay;
      }
    }
    return dst;
  }

  // ── animals → cells ─────────────────────────────────────────────────

  private rasterize(world: World, t: number) {
    const { cFlag, cOwner, orderIdx } = this;
    cFlag.fill(0);
    cOwner.fill(0);
    orderIdx.length = 0;
    const creatures = world.creatures;
    for (let idx = 0; idx < creatures.length; idx++) {
      if (creatures[idx].alive) orderIdx.push(idx);
    }
    // Far (dim) animals first so near ones swim over them.
    orderIdx.sort((a, b) => creatures[a].depth - creatures[b].depth);
    for (let k = 0; k < orderIdx.length; k++) {
      const idx = orderIdx[k];
      const c = creatures[idx];
      const def = DEFS[c.kind];
      const owner = idx + 1;
      if (def.sprite) this.stampSprite(c, def, t, owner);
      else this.rasterizeBody(c, def, t, owner);
    }
  }

  private rasterizeBody(c: Creature, def: Def, t: number, owner: number) {
    const { cFlag, cShade, cKey, cOwner, cw, ch, cols, rows, out } = this;
    const shape = def.shape!;
    const L = c.L;
    const sgn = c.face >= 0 ? 1 : -1;
    // Mid-turn the body is seen nose-on, so it foreshortens.
    const fs = Math.max(0.15, Math.abs(c.face));
    const cp = Math.cos(c.pitch);
    const sp = Math.sin(c.pitch);
    const fx = sgn * cp;
    const fy = -sp;
    const ux = -sgn * sp;
    const uy = -cp;
    const [s0, s1, wm] = def.ext;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of [s0, s1]) {
      for (const wv of [-wm, wm]) {
        const a = (0.5 - s) * L * fs;
        const b = wv * L;
        const px = c.x + fx * a + ux * b;
        const py = c.y + fy * a + uy * b;
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        minY = Math.min(minY, py);
        maxY = Math.max(maxY, py);
      }
    }
    const c0 = Math.max(0, Math.floor(minX / cw));
    const c1 = Math.min(cols - 1, Math.floor(maxX / cw));
    const r0 = Math.max(0, Math.floor(minY / ch));
    const r1 = Math.min(rows - 1, Math.floor(maxY / ch));
    if (c0 > c1 || r0 > r1) return;

    // Spine follows the climb/dive arc: both ends sit toward the centre of curvature.
    const spine = c.bendK * 0.5;
    const g = def.gait;
    const effort = Math.min(c.effort, 1.3);
    const gAmp = g ? g.amp * (0.25 + 0.75 * effort) : 0;
    const lateral = g?.mode === "lateral";
    // Mid-stroke the tail fin is angled away from the viewer and looks shorter.
    const tailK = lateral ? 1 - 0.32 * effort * Math.abs(Math.cos(c.phase - g!.wave * 0.92)) : 1;
    const sample = (px: number, py: number) => {
      const dx = px - c.x;
      const dy = py - c.y;
      let s = 0.5 - (dx * fx + dy * fy) / (fs * L);
      let wv = (dx * ux + dy * uy) / L;
      if (spine) wv -= spine * (s - 0.5) * (s - 0.5);
      let env = 0;
      let ph = 0;
      if (g && s > g.hinge) {
        const e = (s - g.hinge) / (1 - g.hinge);
        env = e * e;
        ph = c.phase - g.wave * s;
        // Flukes are seen in full; a side-to-side sweep only shows its small vertical share.
        wv -= gAmp * env * Math.sin(ph) * (lateral ? 0.3 : 1);
        if (lateral && s > 0.8) s = 0.8 + (s - 0.8) / tailK;
      }
      this.hs = s;
      this.hw = wv;
      if (!shape(s, wv, c, t, out)) return false;
      // The flank turns toward and away from the light as the wave runs down the body.
      if (env > 0 && (out.flag === F_BODY || out.flag === F_FIN || out.flag === F_PALE)) {
        out.shade = clamp(out.shade * (1 + (lateral ? 0.45 : 0.25) * effort * env * Math.cos(ph)), 0.05, 1);
      }
      return true;
    };

    for (let r = r0; r <= r1; r++) {
      for (let col = c0; col <= c1; col++) {
        const x = col * cw;
        const y = r * ch;
        const centerHit = sample(x + cw / 2, y + ch / 2);
        const flag = out.flag;
        const shade = out.shade;
        const s = this.hs;
        const wv = this.hw;
        let hits = centerHit ? 1 : 0;
        let mask = 0;
        for (let k = 0; k < SUBSAMPLES.length; k += 2) {
          if (sample(x + SUBSAMPLES[k] * cw, y + SUBSAMPLES[k + 1] * ch)) {
            hits++;
            mask |= 1 << (k >> 1);
          }
        }
        if (hits === 0) continue;
        const i = r * cols + col;
        this.cEdgeMask[i] = mask;
        // Body-anchored key so each glyph rides along with the skin.
        cKey[i] = (hash3(Math.round(s * 60), Math.round(wv * 45), c.id) * 4294967295) >>> 0;
        cOwner[i] = owner;
        if (centerHit && hits >= 3) {
          cFlag[i] = flag;
          cShade[i] = clamp(shade + (hash3(col, r, Math.floor(t * 6)) - 0.5) * 0.06, 0, 1);
        } else {
          cFlag[i] = F_EDGE;
          cShade[i] = hits / 5;
        }
      }
    }
  }

  private stampSprite(c: Creature, def: Def, t: number, owner: number) {
    const { cFlag, cChar, cOwner, cKey, cw, ch, cols, rows } = this;
    const lines = def.sprite!(c, t);
    const width = Math.max(...lines.map((l) => l.length));
    const col0 = Math.round(c.x / cw - width / 2);
    const row0 = Math.round(c.y / ch - lines.length / 2);
    for (let r = 0; r < lines.length; r++) {
      const line = c.face < 0 ? mirrorLine(lines[r].padEnd(width)) : lines[r];
      const row = row0 + r;
      if (row < 0 || row >= rows) continue;
      for (let k = 0; k < line.length; k++) {
        const chr = line[k];
        const col = col0 + k;
        if (chr === " " || col < 0 || col >= cols) continue;
        const i = row * cols + col;
        cFlag[i] = F_SPRITE;
        cChar[i] = chr.charCodeAt(0);
        cOwner[i] = owner;
        cKey[i] = (hash3(k, r, c.id) * 4294967295) >>> 0;
      }
    }
  }

  // ── painting ────────────────────────────────────────────────────────

  private paintWater(world: World, t: number) {
    const { ctx, width: W, height: H } = this;
    const n = world.night;
    const mix = (a: number, b: number) => Math.round(a + (b - a) * n);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, `rgb(${mix(16, 3)},${mix(64, 12)},${mix(104, 28)})`);
    g.addColorStop(0.45, `rgb(${mix(4, 1)},${mix(22, 6)},${mix(44, 16)})`);
    g.addColorStop(1, "rgb(0,2,6)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Sun shafts slanting down from the surface; gone by night.
    const a = 0.07 * (1 - n);
    if (a < 0.004) return;
    const depth = H * 0.75;
    const shaft = ctx.createLinearGradient(0, 0, 0, depth);
    shaft.addColorStop(0, `rgba(150,210,255,${a.toFixed(3)})`);
    shaft.addColorStop(1, "rgba(150,210,255,0)");
    ctx.fillStyle = shaft;
    for (let i = 0; i < 5; i++) {
      const x0 = W * (0.1 + i * 0.21) + Math.sin(t * 0.07 + i * 1.7) * W * 0.03;
      const half = 18 + 12 * Math.sin(i * 3.1);
      const slant = W * 0.12;
      ctx.beginPath();
      ctx.moveTo(x0 - half, 0);
      ctx.lineTo(x0 + half, 0);
      ctx.lineTo(x0 + half * 3 + slant, depth);
      ctx.lineTo(x0 - half * 1.5 + slant, depth);
      ctx.fill();
    }
  }

  private paintFloor(world: World) {
    const g = this.floor.getContext("2d");
    if (!g) return;
    const { width: W, height: H, dpr, cw, ch, cols, rows } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.floor.width, this.floor.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W + 4; x += 4) g.lineTo(x, world.floorAt(x));
    g.lineTo(W, H);
    g.closePath();
    const grad = g.createLinearGradient(0, H * 0.75, 0, H);
    grad.addColorStop(0, "rgb(14,16,20)");
    grad.addColorStop(1, "rgb(4,5,7)");
    g.fillStyle = grad;
    g.fill();

    g.font = this.cw <= 4 ? this.spriteFont : this.font;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const floorStep = this.cw <= 4 ? 2 : 1;
    for (let c = 0; c < cols; c += floorStep) {
      const x = (c + 0.5) * cw;
      const fy = world.floorAt(x);
      const sand = world.baseAt(x);
      const r0 = Math.floor(fy / ch);
      const slope = world.floorAt(x + cw) - world.floorAt(x - cw);
      for (let r = r0; r < rows; r += floorStep) {
        const y = (r + 0.5) * ch;
        const rock = y < sand - 4;
        const h = hash3(c, r, 77);
        let glyph: string;
        let color: string;
        if (r === r0) {
          const steep = Math.abs(slope) > ch * 0.45;
          glyph = steep ? (slope < 0 ? "/" : "\\") : rock ? "^" : h < 0.5 ? "_" : h < 0.8 ? "." : ",";
          color = rock ? "rgb(120,124,132)" : "rgb(150,138,112)";
        } else if (rock) {
          glyph = "#%&8@"[Math.floor(h * 5)];
          const v = 46 + h * 30;
          color = rgb(v, v + 2, v + 8);
        } else {
          if (h > 0.45) continue;
          glyph = ".,:;'"[Math.floor(h * 11) % 5];
          color = `rgba(130,118,96,${Math.max(0.12, 0.5 * (1 - (r - r0) / 8)).toFixed(2)})`;
        }
        g.fillStyle = color;
        g.fillText(glyph, x, y + 1);
      }
    }
    // The moray's den: a dark hole in the rock.
    for (const c of world.creatures) {
      if (c.kind !== "moray") continue;
      g.fillStyle = "rgb(2,2,4)";
      g.beginPath();
      g.ellipse(c.homeX, c.homeY - 4, cw * 1.6, ch * 0.9, 0, 0, Math.PI * 2);
      g.fill();
    }
  }

  private drawParticles(world: World) {
    const { ctx } = this;
    const dim = 1 - 0.4 * world.night;
    for (const p of world.particles) {
      if (p.kind === 0) {
        ctx.fillStyle = `rgba(200,225,255,${(0.35 * p.life * dim).toFixed(3)})`;
        ctx.fillRect(p.x, p.y, 1.6, 1.6);
      } else if (p.kind === 1) {
        ctx.strokeStyle = "rgba(190,235,255,0.6)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.5 + p.life * 2.5, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = "rgba(255,170,90,0.85)";
        ctx.fillRect(p.x - 1, p.y - 1, 2.5, 2.5);
      }
    }
  }

  private drawWake() {
    const { ctx, energy, cFlag, cols, cw, ch, wakeBuckets } = this;
    for (const b of wakeBuckets) b.length = 0;
    for (let i = 0; i < energy.length; i++) {
      const e = energy[i];
      if (e < 0.45 || cFlag[i]) continue;
      wakeBuckets[clamp(Math.floor((e - 0.45) * 5), 0, WAKE_LEVELS - 1)].push(i);
    }
    const size = Math.max(2, Math.round(cw * 0.19)) + 1;
    for (let l = 0; l < WAKE_LEVELS; l++) {
      ctx.fillStyle = this.wakeStyles[l];
      for (const i of wakeBuckets[l]) {
        ctx.fillRect(Math.round((i % cols) * cw + cw * 0.66 - size / 2), Math.round(((i / cols) | 0) * ch + ch * 0.64 - size / 2), size, size);
      }
    }
  }

  private drawKelp(world: World) {
    const { ctx, cw, ch, pt: p, pt2: q } = this;
    const alpha = (0.85 - 0.3 * world.night).toFixed(2);
    for (const k of world.kelp) {
      const steps = Math.max(2, Math.ceil(k.h / (ch * 0.9)));
      for (let j = 0; j <= steps; j++) {
        world.kelpPoint(k, j / steps, p);
        world.kelpPoint(k, Math.min(1, (j + 1) / steps), q);
        const dx = q.x - p.x;
        const glyph = dx > cw * 0.35 ? "/" : dx < -cw * 0.35 ? "\\" : j % 2 ? "(" : ")";
        const col = Math.floor(p.x / cw);
        const row = Math.floor(p.y / ch);
        const lit = 1 + this.spotBoost(col * cw + cw / 2, row * ch + ch / 2) * 0.8;
        ctx.fillStyle =
          lit > 1
            ? `rgba(${(40 * lit) | 0},${Math.min(255, (90 + 70 * (j / steps)) * lit) | 0},${(70 * lit) | 0},${Math.min(1, Number(alpha) * lit).toFixed(2)})`
            : `rgba(40,${(90 + 70 * (j / steps)) | 0},70,${alpha})`;
        ctx.fillText(glyph, col * cw + cw / 2, row * ch + ch / 2 + 1);
        if (j % 3 === 1 && j < steps) {
          const side = ((j / 3) | 0) % 2 ? 1 : -1;
          ctx.fillText("~", (col + side) * cw + cw / 2, row * ch + ch / 2 + 1);
        }
      }
    }
  }

  /** Fish: one glyph per cell. Nearer fish are brighter, panicking or turning fish glint, lanternfish glow. */
  private drawFish(world: World) {
    const { ctx, cw, ch, cols, fishStamp, fishOwner, cFlag } = this;
    if (cw <= 4) ctx.font = this.spriteFont;
    const frame = ++this.frameId;
    const night = world.night;
    const t = world.time;
    for (let n = 0; n < world.fish.length; n++) {
      const f = world.fish[n];
      if (!f.alive) continue;
      const i = this.cellIndex(f.x, f.y);
      if (i < 0 || fishStamp[i] === frame || cFlag[i]) continue;
      fishStamp[i] = frame;
      fishOwner[i] = n;
      const sp = SPECIES[f.species];
      const glint = clamp(Math.abs(f.turn) / 3.5, 0, 1);
      let v = 0.35 + (0.4 * (f.depth - 0.55)) / 0.45 + 0.3 * Math.max(glint, f.alarm);
      if (sp.glow) v = (0.55 + 0.45 * Math.sin(t * 3 + f.phase)) * (0.6 + 0.6 * night);
      else v *= 1 - 0.35 * night;
      v *= 1 + this.spotBoost((i % cols) * cw + cw / 2, ((i / cols) | 0) * ch + ch / 2);
      const [r, g, b] = sp.rgb;
      ctx.fillStyle = `rgba(${r},${g},${b},${clamp(v, 0.1, 1).toFixed(2)})`;
      ctx.fillText(sp.glyph, (i % cols) * cw + cw / 2, ((i / cols) | 0) * ch + ch / 2 + 1);
    }
  }

  private drawCreatures(world: World, t: number) {
    const { ctx, cols, cw, ch, cFlag, cShade, cKey, cOwner, cChar } = this;
    const night = world.night;
    const gap = cw <= 4 ? 0 : cw === 5 ? 0.5 : 1;
    const drawGlyphs = cw >= 5;
    let usingSpriteFont = cw <= 4;
    if (!usingSpriteFont) ctx.font = this.font;
    for (let i = 0; i < cFlag.length; i++) {
      const flag = cFlag[i];
      if (!flag) continue;
      const c = world.creatures[cOwner[i] - 1];
      if (!c) continue;
      const def = DEFS[c.kind];
      const x = (i % cols) * cw;
      const y = ((i / cols) | 0) * ch;
      const cx = x + cw / 2;
      const cy = y + ch / 2 + 1;
      const key = cKey[i];
      const shade = cShade[i];
      // Depth haze, the dark of night, and an octopus's camouflage all dim the skin.
      // 探照灯：按到光源中心的距离二次衰减提亮（夜间增益更高）
      const lit = 1 + this.spotBoost(cx, cy);
      const dim = (0.55 + 0.45 * c.depth) * (1 - 0.3 * night) * (1 - 0.82 * c.camo) * lit;
      const [tr, tg, tb] = def.tint;
      const glowRgb = def.glow?.[c.slot % def.glow.length];

      if (flag === F_SPRITE) {
        if (!usingSpriteFont && cw <= 5) {
          ctx.font = this.spriteFont;
          usingSpriteFont = true;
        }
        const chr = String.fromCharCode(cChar[i]);
        if (chr === "*" && glowRgb) {
          const pulse = c.state === "digesting" ? 0.25 : 0.7 + 0.3 * Math.sin(t * 5);
          ctx.fillStyle = `rgba(${glowRgb[0]},${glowRgb[1]},${glowRgb[2]},0.18)`;
          ctx.beginPath();
          ctx.arc(cx, cy - 1, cw * 1.6 * pulse, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = rgb(glowRgb[0] * pulse + 40, glowRgb[1] * pulse + 40, glowRgb[2] * pulse + 40);
        } else {
          const col = def.colors?.[chr];
          const k = col ? Math.min(1.6, lit) : dim;
          const [r, g, b] = col ?? def.tint;
          ctx.fillStyle = rgb(r * k, g * k, b * k);
        }
        ctx.fillText(chr, cx, cy);
        continue;
      }

      if (usingSpriteFont && drawGlyphs) {
        ctx.font = this.font;
        usingSpriteFont = false;
      }

      if (flag === F_GLOW || (flag === F_EDGE && glowRgb && !def.sprite)) {
        // Bioluminescence: no skin block, just light — brighter at night and on each pulse.
        const [gr, gg, gb] = glowRgb ?? def.tint;
        const pulse = 0.75 + 0.25 * Math.sin(t * 2 + c.id) + c.aux * 0.4;
        const v = (flag === F_EDGE ? shade * 0.45 : 0.35 + shade * 0.75) * pulse * (0.95 + 0.4 * night) * (0.6 + 0.4 * c.depth) * (1 + (lit - 1) * 0.5);
        if (drawGlyphs) {
          ctx.fillStyle = `rgba(${gr},${gg},${gb},${Math.min(0.4, v * 0.22).toFixed(3)})`;
          ctx.fillRect(x, y, cw, ch);
          ctx.fillStyle = rgb(gr * v, gg * v, gb * v);
          ctx.fillText(flag === F_EDGE ? (EDGE_DIR[this.cEdgeMask[i]] ?? ".") : GLOW_RAMP[clamp(Math.floor(shade * 6.99), 0, 6)], cx, cy);
        } else {
          const alpha = flag === F_EDGE ? Math.min(0.45, v * 0.45) : Math.min(0.92, 0.25 + v * 0.62);
          ctx.fillStyle = `rgba(${Math.min(255, gr * (0.7 + v * 0.5)) | 0},${Math.min(255, gg * (0.7 + v * 0.5)) | 0},${Math.min(255, gb * (0.7 + v * 0.5)) | 0},${alpha.toFixed(3)})`;
          ctx.fillRect(x, y, cw, ch);
        }
        continue;
      }

      const tick = Math.floor(t * 2.4 + (key % 997) / 97);
      const roll = hash3(key, tick, 7);

      if (flag === F_EDGE) {
        // Soft, anti-aliased silhouette: no block, just a light glyph.
        const mask = this.cEdgeMask[i];
        const set = mask === 15 ? EDGE_HEAVY : mask === 0 ? EDGE_LIGHT : shade >= 0.5 ? EDGE_HEAVY : EDGE_LIGHT;
        const dirGlyph = EDGE_DIR[mask];
        const k = (0.25 + shade * 0.35) * dim;
        const kb = shade * (drawGlyphs ? 0.32 : 0.48) * dim;
        ctx.fillStyle = rgb(tr * kb, tg * kb, tb * kb);
        ctx.fillRect(x + gap, y + gap, cw - gap, ch - gap);
        if (drawGlyphs) {
          ctx.fillStyle = roll < 0.05 ? ACCENTS[key % ACCENTS.length] : rgb(tr * k, tg * k, tb * k);
          // 方向字形比随机点状字形更醒目：墨色略提亮
          if (dirGlyph && roll >= 0.05) ctx.fillStyle = rgb(tr * k * 1.25, tg * k * 1.25, tb * k * 1.25);
          ctx.fillText(dirGlyph ?? set[(key >>> 8) % set.length], cx, cy);
        }
        continue;
      }

      let block: string;
      let ink: string;
      let glyph: string;
      if (flag === F_EYE) {
        block = "rgb(10,10,12)";
        ink = "#c8ccd6";
        glyph = "o";
      } else if (flag === F_MOUTH) {
        block = "rgb(16,5,7)";
        ink = "rgb(90,30,34)";
        glyph = "-";
      } else if (flag === F_PALE) {
        const [pr, pg, pb] = def.pale ?? DEFAULT_PALE;
        const k = (0.5 + 0.5 * shade) * dim;
        block = rgb(pr * k, pg * k, pb * k);
        ink = rgb(pr * k * 0.55, pg * k * 0.55, pb * k * 0.55);
        glyph = PALE_GLYPHS[(key >>> 8) % PALE_GLYPHS.length];
      } else if (flag === F_MARK) {
        const k = (0.14 + shade * 0.12) * dim;
        block = rgb(tr * k, tg * k, tb * k);
        ink = rgb(tr * k * 2.2, tg * k * 2.2, tb * k * 2.2);
        glyph = MARK_GLYPHS[(key >>> 8) % MARK_GLYPHS.length];
      } else {
        const fin = flag === F_FIN;
        const grain = drawGlyphs ? 1 : 0.92 + ((key & 15) / 15) * 0.14;
        const k = (fin ? 0.18 + 0.6 * shade : 0.22 + 0.78 * shade) * dim * grain;
        block = roll < 0.025 && !drawGlyphs ? ACCENTS[key % ACCENTS.length] : rgb(tr * k, tg * k, tb * k);
        ink = roll < 0.05 ? ACCENTS[key % ACCENTS.length] : rgb(tr * k * 0.32, tg * k * 0.32, tb * k * 0.32);
        if (fin) glyph = FIN_GLYPHS[(key >>> 8) % FIN_GLYPHS.length];
        else {
          const jitter = ((key >>> 4) % 3) - 1;
          glyph = SKIN_RAMP[clamp(Math.floor((1 - shade) * 8.99) + jitter, 0, SKIN_RAMP.length - 1)];
        }
      }
      ctx.fillStyle = block;
      ctx.fillRect(x + gap, y + gap, cw - gap, ch - gap);
      if (drawGlyphs) {
        ctx.fillStyle = ink;
        ctx.fillText(glyph, cx, cy);
      } else if (flag === F_EYE) {
        ctx.fillStyle = "#c8ccd6";
        ctx.fillRect(x + Math.floor(cw * 0.25), y + Math.floor(ch * 0.25), Math.max(1, cw - 2), Math.max(1, ch - 2));
      }
    }
  }

  private drawInk() {
    const { ctx, ink, cols, cw, ch } = this;
    const drawGlyphs = cw >= 5;
    for (let i = 0; i < ink.length; i++) {
      const v = ink[i];
      if (v < 0.06) continue;
      const a = Math.min(0.94, v * 1.4);
      const x = (i % cols) * cw;
      const y = ((i / cols) | 0) * ch;
      ctx.fillStyle = `rgba(6,3,12,${a.toFixed(2)})`;
      ctx.fillRect(x, y, cw, ch);
      if (drawGlyphs) {
        ctx.fillStyle = `rgba(80,50,100,${(a * 0.7).toFixed(2)})`;
        ctx.fillText("%&@"[i % 3], x + cw / 2, y + ch / 2 + 1);
      }
    }
  }

  private drawHeat() {
    const { ctx, heat, cols, cw, ch } = this;
    for (let i = 0; i < heat.length; i++) {
      const h = heat[i];
      if (h < 0.08) continue;
      ctx.fillStyle = h > 0.5 ? `rgba(255,120,60,${h.toFixed(2)})` : `rgba(220,40,40,${(h * 1.6).toFixed(2)})`;
      ctx.fillText(h > 0.6 ? "*" : "·", (i % cols) * cw + cw / 2, ((i / cols) | 0) * ch + ch / 2 + 1);
    }
  }

  setLocale(locale: OceanLocale) {
    this.locale = locale;
  }

  setSpotlight(mode: SpotlightMode) {
    this.spotlight = mode;
  }

  /** 无悬停指针的触屏设备：探照灯沿缓慢轨迹自动巡游 */
  setSpotlightAuto(auto: boolean) {
    this.spotAuto = auto;
  }

  setCurrents(on: boolean) {
    this.currents = on;
  }

  /** 运动调参叠加层（?debug=motion）：速度、朝向、前向速度、脊线弯曲 */
  setDebugMotion(on: boolean) {
    this.debugMotion = on;
  }

  private drawMotionDebug(world: World) {
    const { ctx } = this;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.font = `10px ${this.fontFamily}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    for (const c of world.creatures) {
      if (!c.alive) continue;
      // velocity (cyan), 1 s look-ahead
      ctx.strokeStyle = "rgba(80,230,255,0.9)";
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(c.x + c.vx, c.y + c.vy);
      ctx.stroke();
      // desired velocity (yellow, dashed)
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(255,220,90,0.8)";
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(c.x + c.dvx, c.y + c.dvy);
      ctx.stroke();
      ctx.setLineDash([]);
      // body axis (magenta), length ∝ |face| to show the yaw foreshortening
      const fx = (c.face >= 0 ? 1 : -1) * Math.cos(c.pitch) * Math.max(0.15, Math.abs(c.face));
      const fy = -Math.sin(c.pitch);
      ctx.strokeStyle = "rgba(255,110,220,0.9)";
      ctx.beginPath();
      ctx.moveTo(c.x - fx * c.L * 0.5, c.y - fy * c.L * 0.5);
      ctx.lineTo(c.x + fx * c.L * 0.5, c.y + fy * c.L * 0.5);
      ctx.stroke();
      ctx.fillStyle = "rgba(230,240,255,0.9)";
      ctx.fillText(
        `${c.kind} ${c.state.slice(0, 18)} u=${c.u.toFixed(0)} e=${c.effort.toFixed(2)} yaw=${((c.yaw * 180) / Math.PI).toFixed(0)}° κL=${c.bendK.toFixed(2)}`,
        c.x + 6,
        c.y + 6,
      );
    }
    ctx.strokeStyle = "rgba(160,255,160,0.5)";
    ctx.beginPath();
    for (const f of world.fish) {
      if (!f.alive) continue;
      ctx.moveTo(f.x, f.y);
      ctx.lineTo(f.x + f.vx * 0.25, f.y + f.vy * 0.25);
    }
    ctx.stroke();
    ctx.restore();
  }

  // ── spotlight ───────────────────────────────────────────────────────

  private updateSpot(world: World, t: number) {
    const s = this.spot;
    s.radius = 0;
    if (this.spotlight === "off") return;
    const p = world.pointer;
    if (p.active) {
      s.x = p.x;
      s.y = p.y;
    } else if (this.spotAuto) {
      s.x = this.width * (0.5 + 0.3 * Math.sin(t * 0.13));
      s.y = this.height * (0.45 + 0.2 * Math.sin(t * 0.21 + 1));
    } else {
      return;
    }
    s.radius = Math.max(60, Math.min(this.width, this.height) * 0.26);
    s.gain = 0.6 + 1.3 * world.night;
    s.rgb = SPOT_RGB[this.spotlight];
  }

  /** 当前帧某点的探照灯提亮量（0 = 无光） */
  private spotBoost(x: number, y: number) {
    const s = this.spot;
    if (s.radius === 0) return 0;
    const dx = x - s.x;
    const dy = y - s.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= s.radius * s.radius) return 0;
    const f = 1 - Math.sqrt(d2) / s.radius;
    return f * f * s.gain;
  }

  /** 水体体积光晕：叠加在水体渐变之上，极低透明度避免过曝 */
  private paintSpotVolume() {
    const s = this.spot;
    if (s.radius === 0) return;
    const { ctx } = this;
    const [r, g, b] = s.rgb;
    const a = 0.1 + 0.1 * (s.gain - 0.6);
    const grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.radius);
    grad.addColorStop(0, `rgba(${r},${g},${b},${a.toFixed(3)})`);
    grad.addColorStop(0.55, `rgba(${r},${g},${b},${(a * 0.35).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = grad;
    ctx.fillRect(s.x - s.radius, s.y - s.radius, s.radius * 2, s.radius * 2);
    ctx.restore();
  }

  /**
   * 海底打光：把缓存的海底图层在光圈范围内按径向衰减再叠加一次（lighter），并染上光色，
   * 只处理光圈所在的小块区域，不重绘整张海底。调用时 transform 为单位矩阵（设备像素）。
   */
  private paintSpotFloor() {
    const s = this.spot;
    if (s.radius === 0) return;
    const { ctx, dpr } = this;
    const size = Math.ceil(s.radius * 2 * dpr);
    if (!this.spotCanvas) this.spotCanvas = document.createElement("canvas");
    const sc = this.spotCanvas;
    if (sc.width !== size || sc.height !== size) {
      sc.width = size;
      sc.height = size;
    }
    const g = sc.getContext("2d");
    if (!g) return;
    const ox = Math.round((s.x - s.radius) * dpr);
    const oy = Math.round((s.y - s.radius) * dpr);
    g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, size, size);
    g.drawImage(this.floor, -ox, -oy);
    const [r, gg, b] = s.rgb;
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = `rgba(${r},${gg},${b},0.35)`;
    g.fillRect(0, 0, size, size);
    g.globalCompositeOperation = "destination-in";
    const half = size / 2;
    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, "rgba(0,0,0,1)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.min(1, 0.7 * s.gain);
    ctx.drawImage(sc, ox, oy);
    ctx.restore();
  }

  // ── currents ────────────────────────────────────────────────────────

  /**
   * 流线平流洋流：几条水平泳道上按等距相位排布的标点粒子，各自保持固定字形平稳漂移、
   * 出界回绕；指针附近产生垂直绕流偏转，探照灯光圈内提亮。每帧约 100–160 个字符。
   */
  private drawCurrents(world: World, t: number) {
    const { ctx, width: W, height: H, cw, ch } = this;
    const drawGlyphs = cw >= 5;
    const spacing = Math.max(cw * 3, W / 30);
    const span = W + spacing;
    const night = world.night;
    const p = world.pointer;
    const R = ch * 5;
    for (let L = 0; L < CURRENT_LANES.length; L++) {
      const lane = CURRENT_LANES[L];
      const baseY = H * lane.y;
      const n = Math.ceil(span / spacing);
      for (let k = 0; k < n; k++) {
        const jitter = (hash3(L, k, 31) - 0.5) * spacing * 0.6;
        let x = (((k * spacing + jitter + lane.speed * t) % span) + span) % span - spacing / 2;
        let y = baseY + Math.sin(x * lane.freq + lane.phase + t * 0.35) * lane.amp * ch + (hash3(L, k, 47) - 0.5) * ch * 1.4;
        if (y > world.floorAt(x) - ch * 0.5) continue;
        if (p.active) {
          const dx = x - p.x;
          const dy = y - p.y;
          if (Math.abs(dx) < R * 1.6 && Math.abs(dy) < R) {
            const f = Math.exp(-(dx * dx) / (2 * R * R * 0.6)) * Math.exp(-(dy * dy) / (2 * R * R * 0.25));
            y += (dy >= 0 ? 1 : -1) * f * ch * 2.2;
            x += lane.speed > 0 ? f * cw * 0.6 : -f * cw * 0.6;
          }
        }
        const ci = this.cellIndex(x, y);
        if (ci < 0 || this.cFlag[ci]) continue;
        const depthFade = 1 - Math.abs(lane.y - 0.47) * 0.8;
        const lit = this.spotBoost(x, y);
        const a = (0.1 + 0.14 * hash3(L, k, 59)) * depthFade * (1 - 0.35 * night) * (1 + lit * 2.2);
        ctx.fillStyle = `rgba(${(120 + lit * 80) | 0},${(200 + lit * 40) | 0},235,${Math.min(0.7, a).toFixed(3)})`;
        if (drawGlyphs) {
          ctx.fillText(CURRENT_GLYPHS[(k + L * 3) % CURRENT_GLYPHS.length], x, y);
        } else {
          ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
        }
      }
    }
  }

  setShowHud(show: boolean) {
    this.showHud = show;
  }

  setShowHoverLabel(show: boolean) {
    this.showHoverLabel = show;
  }

  /** Corner caption, plus a label naming whatever the pointer is over and what it's doing. */
  private drawHud(world: World) {
    const { ctx, cw, ch, cols, rows, cOwner, fishStamp, fishOwner, frameId, locale } = this;
    const size = clamp(Math.round(ch * 0.66), 11, 15);
    ctx.font = `600 ${size}px ${this.fontFamily}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    if (this.showHud) {
      const phaseLabel = translatePhase(world.phase, locale);
      ctx.fillStyle = "rgba(170,205,235,0.68)";
      ctx.fillText(locale === "zh" ? `深海生态 · ${phaseLabel}` : `DEEP OCEAN · ${phaseLabel}`, 16, 14);
      ctx.fillStyle = "rgba(170,205,235,0.40)";
      ctx.fillText(
        locale === "zh"
          ? "悬停查看生物实时行为 · 点击水面惊散鱼群"
          : "hover an animal to see what it's doing · click to startle",
        16,
        14 + size * 1.5,
      );
    }

    const p = world.pointer;
    if (!this.showHoverLabel || !p.active) return;
    const pc = Math.floor(p.x / cw);
    const pr = Math.floor(p.y / ch);
    let label = "";
    for (let d = 0; d <= 1 && !label; d++) {
      for (let r = pr - d; r <= pr + d && !label; r++) {
        for (let c = pc - d; c <= pc + d && !label; c++) {
          if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
          const i = r * cols + c;
          if (cOwner[i]) {
            const cr = world.creatures[cOwner[i] - 1];
            if (!cr) continue;
            const name = translateAnimalName(DEFS[cr.kind].name, locale);
            const state = translateBehaviorState(cr.state, locale);
            label = `${name} · ${state}`;
          } else if (fishStamp[i] === frameId) {
            const f = world.fish[fishOwner[i]];
            if (!f) continue;
            const sp = SPECIES[f.species];
            const name = translateAnimalName(sp.name, locale);
            const rawState = f.alarm > 0.5 ? "fleeing" : sp.glow || sp.name === "Krill" ? "migrating with the light" : "schooling";
            label = `${name} · ${translateBehaviorState(rawState, locale)}`;
          }
        }
      }
    }
    if (!label) return;
    const w = ctx.measureText(label).width + 18;
    const lx = Math.max(8, Math.min(p.x + 14, this.width - w - 8));
    const ly = Math.max(8, p.y - size * 2.2);
    ctx.fillStyle = "rgba(2,10,20,0.86)";
    ctx.fillRect(lx, ly, w, size * 1.75);
    ctx.strokeStyle = "rgba(110,230,255,0.42)";
    ctx.strokeRect(lx + 0.5, ly + 0.5, w - 1, size * 1.75 - 1);
    ctx.fillStyle = "rgba(225,242,255,0.96)";
    ctx.fillText(label, lx + 9, ly + size * 0.36);
  }
}
