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
import { clamp, hash3, noise1 } from "./math";
import type { Coral } from "./flora";
import { DEFS, F_BODY, F_EDGE, F_EYE, F_FIN, F_GLOW, F_MARK, F_MOUTH, F_PALE, F_SPRITE, type Creature, type Def, type Shape } from "./creatures";
import { SPECIES } from "./species";
import { FAR_LAYERS, type World } from "./world";
import { translateAnimalName, translateBehaviorState, translatePhase, type OceanLocale } from "./i18n";
import { Camera, type Affine } from "./camera";
import { Optics, SLANT0 } from "./optics";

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

/** At or below this cell size the scene is drawn as real pixels (no glyphs), smoothed when scaled up. */
export const HD_MAX = 4;
/** In HD mode the fields (wakes, ink), fish spacing and sprite scale keep a classic 6×9 grid. */
const HD_FIELD_W = 6;
const HD_FIELD_H = 9;
const byte = (v: number) => (v <= 0 ? 0 : v >= 255 ? 255 : v | 0);
/** RGBA → little-endian ImageData word. */
const pack = (r: number, g: number, b: number, a = 255) => ((byte(a) << 24) | (byte(b) << 16) | (byte(g) << 8) | byte(r)) >>> 0;

/** Source-over blend of a translucent ImageData word onto another. */
function blend(dst: number, src: number, a: number) {
  const k = a / 255;
  const m = 1 - k;
  const r = (src & 255) * k + (dst & 255) * m;
  const g = ((src >>> 8) & 255) * k + ((dst >>> 8) & 255) * m;
  const b = ((src >>> 16) & 255) * k + ((dst >>> 16) & 255) * m;
  return pack(r, g, b, Math.max(a, dst >>> 24));
}

const rgb = (r: number, g: number, b: number) => `rgb(${Math.min(255, r) | 0},${Math.min(255, g) | 0},${Math.min(255, b) | 0})`;

/** Fog depth for a fish: its narrow 0.55–1 range stretched so the far ones sit with the far whales. */
const fishFogZ = (zn: number, glow: boolean) => (glow ? 0.75 + 0.25 * zn : 0.45 + 0.55 * zn);

/** Marine snow layers: depth, flake size, base alpha. */
const SNOW_LAYERS = [
  { z: 0.4, size: 1, a: 0.15 },
  { z: 0.7, size: 1.6, a: 0.3 },
  { z: 1, size: 2.4, a: 0.45 },
];

/** Fog: viewing extinction per channel (r, g, b), scaled by FOG_K × (1 − depth). */
const SIGMA_H = [2.0, 1.2, 0.8];
const FOG_K = 0.75;
/** Sunlight's vertical extinction per channel down the water column, scaled by LIGHT_K. */
const KAPPA_V = [2.4, 1.1, 0.7];
const LIGHT_K = 0.3;

/** The water's colour at height fraction f (0 surface … 1 bottom): the same ramp as paintWater(). */
/** Seagrass green. */
const GRASS_RGB = [74, 168, 92] as const;

function waterColorAt(f: number, night: number): [number, number, number] {
  const m = (a: number, b: number) => a + (b - a) * night;
  const top = [m(16, 3), m(64, 12), m(104, 28)];
  const mid = [m(4, 1), m(22, 6), m(44, 16)];
  const bot = [0, 2, 6];
  if (f < 0.45) {
    const k = f / 0.45;
    return [top[0] + (mid[0] - top[0]) * k, top[1] + (mid[1] - top[1]) * k, top[2] + (mid[2] - top[2]) * k];
  }
  const k = (f - 0.45) / 0.55;
  return [mid[0] + (bot[0] - mid[0]) * k, mid[1] + (bot[1] - mid[1]) * k, mid[2] + (bot[2] - mid[2]) * k];
}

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

  // ── camera ────────────────────────────────────────────────────────────
  // Everything in the World is in world coordinates; the grid and all drawing are on the screen.
  // `view` is the current layer's mapping, set per layer like the fog (screen = world · k + o).
  private cam = new Camera();
  private ownCam = true;
  private view: Affine = { k: 1, ox: 0, oy: 0 };
  private floorCamVersion = -1;
  /** Ocean mode: the screen offset the cell fields (wake, ink, heat) were laid down at. */
  private fieldO = { x: 0, y: 0, k: 0 };
  /** Reused bitmap for the HD seabed. */
  private floorImg: ImageData | null = null;
  private floorTmp: HTMLCanvasElement | null = null;

  /** Use the engine's camera (otherwise the renderer keeps an identity camera of its own). */
  setCamera(cam: Camera) {
    this.cam = cam;
    this.ownCam = false;
  }

  /** Sets the mapping for things at depth z. */
  private viewSet(z: number) {
    this.cam.affine(z, this.view);
  }

  /** World → screen with the current layer's mapping. */
  private toScreen(x: number, y: number, out: { x: number; y: number }) {
    const v = this.view;
    out.x = x * v.k + v.ox;
    out.y = y * v.k + v.oy;
    return out;
  }

  /** HD pixel size in CSS px (0 = glyph mode). Creatures and fish are written straight into a bitmap. */
  private hdPx = 0;
  private hdCols = 0;
  private hdRows = 0;
  private hdCanvas: HTMLCanvasElement | null = null;
  private hdImg: ImageData | null = null;
  private hdBuf = new Uint32Array(0);
  /** HD: ink and bite heat drawn as a smooth, upscaled field instead of glyph blocks. */
  private fieldCanvas: HTMLCanvasElement | null = null;
  private fieldImg: ImageData | null = null;
  private fieldBuf = new Uint32Array(0);
  private spriteBlob = new Float32Array(0);

  // ── water fog (depth cue) ─────────────────────────────────────────────
  // Far things fade into the water colour of their own row (warm light first), and sunlight
  // loses red, then green, on its way down. Replaces the old "multiply toward black" dimming.
  private fogOn = true;
  private fogLut = new Float32Array(0); // per 4px band: fog r, g, b, light r, g, b
  private fogT0 = 1;
  private fogT1 = 1;
  private fogT2 = 1;

  setFog(on: boolean) {
    this.fogOn = on;
  }

  // ── light through the surface ─────────────────────────────────────────
  // With the surface on, the sun shafts and the seabed caustics come from beams refracted by the
  // rippling surface (optics.ts). Without it (the focus page) the old fixed shafts stay as they were.
  private optics = new Optics();
  private opticsOn = true;
  /** Optics traced this frame. */
  private lit = false;

  setOptics(on: boolean) {
    this.opticsOn = on;
  }

  // ── ocean depth layers ────────────────────────────────────────────────
  private farOn = true;
  private foregroundOn = true;

  /** Far seabed silhouettes behind the main seabed (ocean mode). */
  setFarLayers(on: boolean) {
    this.farOn = on;
  }

  // ── reef flora (ocean terrain) ─────────────────────────────────────────
  private floraOn = true;
  private floraStamp = new Uint32Array(0);
  private floraFrame = 0;

  /** Coral and seagrass on the reef (ocean mode with terrain). */
  setFlora(on: boolean) {
    this.floraOn = on;
  }

  // ── minimap (ocean mode) ───────────────────────────────────────────────
  private minimapOn = true;
  /** Where the minimap was last drawn, CSS px; null when hidden. */
  private miniRect: { x: number; y: number; w: number; h: number } | null = null;

  setMinimap(on: boolean) {
    this.minimapOn = on;
    if (!on) this.miniRect = null;
  }

  /** A point on the minimap → that fraction of the ocean's width, or null if outside it. */
  /** Index (in world.creatures) of the animal drawn at screen point (sx, sy) last frame, or -1. */
  creatureAt(sx: number, sy: number): number {
    const pc = Math.floor(sx / this.cw);
    const pr = Math.floor(sy / this.ch);
    for (let d = 0; d <= 2; d++) {
      for (let r = pr - d; r <= pr + d; r++) {
        for (let c = pc - d; c <= pc + d; c++) {
          if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
          const o = this.cOwner[r * this.cols + c];
          if (o) return o - 1;
        }
      }
    }
    return -1;
  }

  minimapHit(sx: number, sy: number): number | null {
    const r = this.miniRect;
    if (!r || sx < r.x - 4 || sx > r.x + r.w + 4 || sy < r.y - 4 || sy > r.y + r.h + 4) return null;
    return clamp((sx - r.x) / r.w, 0, 1);
  }

  /** Out-of-focus seagrass in front of the camera (ocean mode). */
  setForeground(on: boolean) {
    this.foregroundOn = on;
  }

  /**
   * The far seabeds: smooth silhouettes, each projected at its own layer depth so they slide
   * slower than the main seabed, and tinted toward the water colour the farther they are.
   * No glyphs or edges in either mode: distance reads as softness.
   */
  private paintFarLayers(world: World) {
    if (!this.farOn || world.mode !== "ocean" || world.farFloors.length === 0) return;
    const { ctx, width: W, height: H } = this;
    const n = world.night;
    const WH = world.height || H;
    for (let li = 0; li < FAR_LAYERS.length; li++) {
      const z = FAR_LAYERS[li];
      this.viewSet(z);
      const { k, ox, oy } = this.view;
      const ik = 1 / k;
      let top = H;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W + 6; x += 6) {
        const y = world.farFloorAt(li, (x - ox) * ik) * k + oy;
        if (y < top) top = y;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      if (top >= H) continue;
      const far = 1 - z;
      const f = clamp((top - oy) * ik / WH, 0, 1);
      const [r, g, b] = waterColorAt(f, n);
      const m = 0.5 + 0.42 * far;
      const grad = ctx.createLinearGradient(0, Math.max(0, top), 0, H);
      grad.addColorStop(0, `rgb(${Math.round(r * m)},${Math.round(g * m)},${Math.round(b * m)})`);
      grad.addColorStop(1, `rgb(${Math.round(r * m * 0.55)},${Math.round(g * m * 0.55)},${Math.round(b * m * 0.6)})`);
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }

  /**
   * A few clumps of seagrass just in front of the lens (layer 1.15): dark, soft, swaying, rising
   * from the bottom edge, and faded out near the middle of the view so they never cover the scene.
   */
  private drawForeground(world: World) {
    if (!this.foregroundOn || world.mode !== "ocean") return;
    const { ctx, width: W, height: H } = this;
    this.viewSet(1.15);
    const { k, ox } = this.view;
    const t = world.time;
    ctx.lineCap = "round";
    for (const c of world.foreground) {
      const sx = c.x * k + ox;
      if (sx < -200 * k || sx > W + 200 * k) continue;
      const off = Math.abs(sx - W / 2) / W;
      const fade = clamp((off - 0.18) / 0.18, 0, 1);
      if (fade < 0.02) continue;
      const tall = c.h * Math.min(H * 0.35, 300 * k);
      for (let b = 0; b < 7; b++) {
        const h1 = hash3(c.seed, b, 61);
        const bx = sx + (h1 - 0.5) * 70 * k;
        const bh = tall * (0.55 + 0.45 * hash3(c.seed, b, 67));
        const sway = Math.sin(t * 0.7 + c.seed + b * 0.9) * bh * 0.12 + (h1 - 0.5) * bh * 0.3;
        for (const [wide, a] of [[2.2, 0.18], [1, 0.32]] as const) {
          ctx.strokeStyle = `rgba(2,7,12,${(a * fade).toFixed(3)})`;
          ctx.lineWidth = (6 + 6 * h1) * k * wide;
          ctx.beginPath();
          ctx.moveTo(bx, H + 10);
          ctx.quadraticCurveTo(bx + sway * 0.3, H - bh * 0.5, bx + sway, H - bh);
          ctx.stroke();
        }
      }
    }
    ctx.lineCap = "butt";
  }

  private buildFog(world: World) {
    const H = this.height;
    const bins = Math.ceil(H / 4) + 1;
    if (this.fogLut.length !== bins * 6) this.fogLut = new Float32Array(bins * 6);
    const L = this.fogLut;
    const n = world.night;
    // Indexed by screen y; the colour follows the world depth there (above the water: the top).
    this.viewSet(1);
    const { k: vk, oy } = this.view;
    const WH = world.height || H;
    for (let b = 0; b < bins; b++) {
      const f = clamp((b * 4 - oy) / vk / WH, 0, 1);
      const [r, g, bl] = waterColorAt(f, n);
      const o = b * 6;
      L[o] = r;
      L[o + 1] = g;
      L[o + 2] = bl;
      L[o + 3] = Math.exp(-KAPPA_V[0] * LIGHT_K * f);
      L[o + 4] = Math.exp(-KAPPA_V[1] * LIGHT_K * f);
      L[o + 5] = Math.exp(-KAPPA_V[2] * LIGHT_K * f);
    }
  }

  /** Viewing transmittance for something at layer depth z (1 = nearest). */
  private fogSet(z: number) {
    const d = (1 - clamp(z, 0, 1)) * FOG_K;
    this.fogT0 = Math.exp(-SIGMA_H[0] * d);
    this.fogT1 = Math.exp(-SIGMA_H[1] * d);
    this.fogT2 = Math.exp(-SIGMA_H[2] * d);
  }

  private fogPack(r: number, g: number, b: number, a: number, y: number) {
    if (!this.fogOn) return pack(r, g, b, a);
    const L = this.fogLut;
    const o = clamp(Math.floor(y / 4), 0, L.length / 6 - 1) * 6;
    const t0 = this.fogT0;
    const t1 = this.fogT1;
    const t2 = this.fogT2;
    return pack(r * t0 * L[o + 3] + L[o] * (1 - t0), g * t1 * L[o + 4] + L[o + 1] * (1 - t1), b * t2 * L[o + 5] + L[o + 2] * (1 - t2), a);
  }

  private fogRgb(r: number, g: number, b: number, y: number) {
    if (!this.fogOn) return rgb(r, g, b);
    const L = this.fogLut;
    const o = clamp(Math.floor(y / 4), 0, L.length / 6 - 1) * 6;
    const t0 = this.fogT0;
    const t1 = this.fogT1;
    const t2 = this.fogT2;
    return rgb(r * t0 * L[o + 3] + L[o] * (1 - t0), g * t1 * L[o + 4] + L[o + 1] * (1 - t1), b * t2 * L[o + 5] + L[o + 2] * (1 - t2));
  }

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

  /** null = 按画布宽度自动适配（7–9px）；否则使用用户指定的像素格宽（2–9px，≤4px 为高清像素模式） */
  /** Coarsest HD pixel forced for now (ocean panorama), or 0 for none. */
  private lodPx = 0;

  /** Force HD pixels to at least `px` (0 = off). Glyph mode and the world's cell metrics are untouched. */
  setLodPx(px: number) {
    if (this.lodPx === px) return;
    this.lodPx = px;
    if (this.width >= 1 && this.height >= 1) this.resize(this.width, this.height, this.dpr);
  }

  setCellSize(size: number | null) {
    const next = size === null ? null : clamp(Math.round(size), 2, 9);
    if (this.customCellSize === next) return false;
    this.customCellSize = next;
    if (this.width >= 1 && this.height >= 1) {
      this.resize(this.width, this.height, this.dpr);
      return true;
    }
    return false;
  }

  /**
   * Sky band above the water (CSS px). The cell grid covers the whole canvas, sky included, so an
   * animal leaping out of the water is drawn in the sky too; the camera puts the world's y = 0
   * (the calm surface) at the bottom of the band.
   */
  private band = 0;

  /** `fullHeight` is the whole canvas, sky band included. */
  resize(fullWidth: number, fullHeight: number, dpr: number, band = this.band) {
    this.band = band;
    const width = fullWidth;
    const height = Math.max(1, fullHeight);
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    const asked =
      this.customCellSize !== null
        ? clamp(Math.round(this.customCellSize), 2, 9)
        : clamp(Math.round(width / 160), 7, 9);
    // Far out in the ocean's panorama, fine HD pixels give way to coarser ones (still HD).
    const size = this.lodPx && asked <= HD_MAX && asked < this.lodPx ? this.lodPx : asked;
    this.hdPx = size <= HD_MAX ? size : 0;
    this.cw = this.hdPx ? HD_FIELD_W : size;
    this.ch = this.hdPx ? HD_FIELD_H : Math.max(4, Math.round(this.cw * 1.45));
    this.cols = Math.ceil(width / this.cw);
    this.rows = Math.ceil(height / this.ch);
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    for (const c of [this.grid, this.floor]) {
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
      const gridAlpha = this.hdPx || this.cw <= 4 ? 0 : this.cw === 5 ? 0.015 : 0.03;
      if (gridAlpha > 0) paintGrid(g, width, height, this.cw, this.ch, dpr, gridAlpha);
      // No grid in the sky.
      if (band > 0) g.clearRect(0, 0, this.grid.width, Math.round(band * dpr));
    }
    this.setupHd(width, height);
    if (this.ownCam) {
      this.cam.reset(width, height);
      this.cam.y = height / 2 - band;
    }
    this.floorVersion = -1;
  }

  private setupHd(width: number, height: number) {
    if (!this.hdPx) {
      this.hdImg = this.fieldImg = null;
      this.hdBuf = this.fieldBuf = new Uint32Array(0);
      return;
    }
    this.hdCols = Math.ceil(width / this.hdPx);
    this.hdRows = Math.ceil(height / this.hdPx);
    this.hdCanvas ??= document.createElement("canvas");
    this.hdCanvas.width = this.hdCols;
    this.hdCanvas.height = this.hdRows;
    this.hdImg = new ImageData(this.hdCols, this.hdRows);
    this.hdBuf = new Uint32Array(this.hdImg.data.buffer);
    this.fieldCanvas ??= document.createElement("canvas");
    this.fieldCanvas.width = this.cols;
    this.fieldCanvas.height = this.rows;
    this.fieldImg = new ImageData(this.cols, this.rows);
    this.fieldBuf = new Uint32Array(this.fieldImg.data.buffer);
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
    if (this.floorVersion !== world.version || this.floorCamVersion !== this.cam.version) {
      this.paintFloor(world);
      this.floorVersion = world.version;
      this.floorCamVersion = this.cam.version;
    }

    if (world.mode === "ocean") {
      this.followFields();
      this.optics.maxShafts = Math.round(6 * world.screens);
    }
    this.consumeEvents(world);
    this.stepRings(dt);
    this.buildFog(world);
    this.lit = this.opticsOn && this.band > 0 && world.night < 0.98;
    if (this.lit) this.optics.update(world.surface, (x) => world.floorAt(x), world.width, world.height, dt);
    // The spotlight is needed while rasterizing: HD mode shades each pixel as it is written.
    this.updateSpot(world, t);
    this.rasterize(world, t);
    this.depositWake(world);
    this.diffuse(dt);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.paintWater(world, t);
    this.paintSky(world);
    this.paintFarLayers(world);
    this.paintSpotVolume();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.grid, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawParticles(world, false);

    ctx.font = this.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (this.currents) this.drawCurrents(world, t);
    if (!this.hdPx) this.drawWake();
    this.drawKelp(world);
    this.drawFlora(world);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.floor, 0, 0);
    this.paintSpotFloor();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.lit) this.drawCaustics(world);
    if (this.hdPx) this.drawHd(world, t);
    else {
      this.drawFish(world);
      this.drawCreatures(world, t);
      this.drawInk();
      this.drawHeat();
    }
    this.drawSurface(world);
    // Near marine snow drifts in front of the animals.
    this.drawParticles(world, true);
    this.drawForeground(world);
    if (this.debugMotion) this.drawMotionDebug(world);
    this.drawHud(world);
  }

  // ── fields ──────────────────────────────────────────────────────────

  /**
   * The wake, ink and heat fields are screen cells. When the ocean camera pans by whole cells the
   * fields move with it; a zoom of more than 3 % clears them.
   */
  private followFields() {
    this.viewSet(1);
    const { k, ox, oy } = this.view;
    const f = this.fieldO;
    const { cw, ch } = this;
    if (f.k === 0 || Math.abs(k / f.k - 1) > 0.03) {
      if (f.k !== 0) {
        this.energy.fill(0);
        this.ink.fill(0);
        this.heat.fill(0);
      }
      f.x = ox;
      f.y = oy;
      f.k = k;
      return;
    }
    const dc = Math.round((ox - f.x) / cw);
    const dr = Math.round((oy - f.y) / ch);
    if (dc === 0 && dr === 0) return;
    f.x += dc * cw;
    f.y += dr * ch;
    for (const field of [this.energy, this.ink, this.heat]) this.shiftField(field, dc, dr);
  }

  private shiftField(a: Float32Array, dc: number, dr: number) {
    const { cols, rows } = this;
    if (Math.abs(dc) >= cols || Math.abs(dr) >= rows) {
      a.fill(0);
      return;
    }
    const t = this.energyTmp.length === a.length ? this.energyTmp : new Float32Array(a.length);
    t.fill(0);
    for (let r = 0; r < rows; r++) {
      const nr = r + dr;
      if (nr < 0 || nr >= rows) continue;
      const c0 = Math.max(0, -dc);
      const c1 = Math.min(cols, cols - dc);
      if (c1 > c0) t.set(a.subarray(r * cols + c0, r * cols + c1), nr * cols + c0 + dc);
    }
    a.set(t);
  }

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

  /** Events are in world coordinates; the fields they mark are screen cells. Rings stay in world units. */
  private consumeEvents(world: World) {
    this.viewSet(1);
    const p = this.pt;
    for (const e of world.events) {
      this.toScreen(e.x, e.y, p);
      switch (e.kind) {
        case "eat":
          this.stamp(this.heat, p.x, p.y, 2, 1);
          this.stamp(this.energy, p.x, p.y, 3, 0.9);
          break;
        case "splash":
          this.stamp(this.energy, p.x, p.y, 6, 1.4);
          break;
        case "click": // echolocation: a quick, tight sonar ping
          this.rings.push({ x: e.x, y: e.y, r: 4, v: 420, max: 260, a: 0.7 });
          break;
        case "song": // whale song: a slow, wide pulse
          this.rings.push({ x: e.x, y: e.y, r: 10, v: 90, max: 520, a: 0.5 });
          break;
        case "slap":
          this.stamp(this.energy, p.x, p.y, 4, 1.2);
          this.rings.push({ x: e.x, y: e.y, r: 4, v: 260, max: 140, a: 0.8 });
          break;
        case "ink":
          this.stamp(this.ink, p.x, p.y, 5, 1.8);
          break;
      }
    }
    world.events.length = 0;
  }

  private stepRings(dt: number) {
    const { rings, energy, cw } = this;
    this.viewSet(1);
    const { k: vk, ox, oy } = this.view;
    for (let k = rings.length - 1; k >= 0; k--) {
      const ring = rings[k];
      ring.r += ring.v * dt;
      if (ring.r > ring.max) {
        rings.splice(k, 1);
        continue;
      }
      const level = 0.46 + ring.a * (1 - ring.r / ring.max);
      const rx = ring.x * vk + ox;
      const ry = ring.y * vk + oy;
      const rr = ring.r * vk;
      const steps = Math.max(8, Math.ceil((rr * Math.PI * 2) / cw));
      for (let s = 0; s < steps; s++) {
        const a = (s / steps) * Math.PI * 2;
        const i = this.cellIndex(rx + Math.cos(a) * rr, ry + Math.sin(a) * rr * 0.8);
        if (i >= 0 && energy[i] < level) energy[i] = level;
      }
    }
  }

  private depositWake(world: World) {
    const { energy, pt: p } = this;
    for (const f of world.fish) {
      if (!f.alive) continue;
      this.viewSet(f.depth);
      this.toScreen(f.x, f.y, p);
      const i = this.cellIndex(p.x, p.y);
      if (i >= 0) energy[i] = Math.min(1.6, energy[i] + 0.012 + f.alarm * 0.03);
    }
    for (const c of world.creatures) {
      if (!c.alive || DEFS[c.kind].sprite) continue;
      const speed = Math.hypot(c.vx, c.vy);
      if (speed < 8) continue;
      // The tail sweeps the most water.
      const fx = (c.face >= 0 ? 1 : -1) * Math.cos(c.pitch);
      const fy = -Math.sin(c.pitch);
      this.viewSet(c.depth);
      this.toScreen(c.x - fx * c.L * 0.45, c.y - fy * c.L * 0.45, p);
      const i = this.cellIndex(p.x, p.y);
      if (i >= 0) energy[i] = Math.min(1.6, energy[i] + 0.05 + speed * 0.0015);
    }
    if (world.pointer.active) {
      this.viewSet(1);
      this.toScreen(world.pointer.x, world.pointer.y, p);
      this.stamp(energy, p.x, p.y, 1, 0.08);
    }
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
    if (this.hdPx) {
      this.hdBuf.fill(0);
      // Fish first: the big animals are painted over them.
      this.drawFishHd(world);
    }
    orderIdx.length = 0;
    const creatures = world.creatures;
    // The ocean is wider than the view: animals well off screen are skipped.
    const cull = world.mode === "ocean";
    const { width: SW, height: SH } = this;
    for (let idx = 0; idx < creatures.length; idx++) {
      const c = creatures[idx];
      if (!c.alive) continue;
      if (cull) {
        this.viewSet(c.depth);
        const p = this.toScreen(c.x, c.y, this.pt);
        const m = c.L * this.view.k * 1.3 + 40;
        if (p.x < -m || p.x > SW + m || p.y < -m || p.y > SH + m) continue;
      }
      orderIdx.push(idx);
    }
    // Far (dim) animals first so near ones swim over them.
    orderIdx.sort((a, b) => creatures[a].depth - creatures[b].depth);
    for (let k = 0; k < orderIdx.length; k++) {
      const idx = orderIdx[k];
      const c = creatures[idx];
      const def = DEFS[c.kind];
      const owner = idx + 1;
      this.fogSet(c.depth);
      this.viewSet(c.depth);
      if (this.hdPx) {
        if (def.hd) this.rasterizeModelHd(c, def, t, owner, world.night);
        else if (def.sprite) this.stampSpriteHd(c, def, t, owner, world.night);
        else this.rasterizeBodyHd(c, def, t, owner, world.night);
      } else if (def.sprite) this.stampSprite(c, def, t, owner);
      else this.rasterizeBody(c, def, t, owner);
    }
  }

  /**
   * Body-space sampler for a creature: maps a screen point to (s, w), applies the spine
   * bend and swim gait, and runs the species shape. Also returns the screen bounding box.
   */
  private bodySampler(c: Creature, def: Def, t: number) {
    if (def.spine && c.chain.length === def.spine.n * 3) return this.chainSampler(c, def, t);
    const { out } = this;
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
    // Spine follows the climb/dive arc: both ends sit toward the centre of curvature.
    const spine = c.bendK * 0.5;
    const roll = c.roll;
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
      let wv = (dx * ux + dy * uy) / (L * roll);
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
    return { minX, maxX, minY, maxY, sample };
  }

  // Per-frame segment buffers for spine animals (reused).
  private segBuf = new Float32Array(0);
  private segOrder: number[] = [];

  /**
   * Skinning a spine animal: the body shape(s, w) is laid along the projected spine. Each
   * segment owns the pixels between the bisector planes at its two joints; s runs along the
   * segment's projected length (floored, so an end-on segment still shows its cross-section),
   * w across it toward the body's dorsal side. Segments are tried nearest first (z), so when
   * the body folds round in a turn the near part covers the far part.
   */
  private chainSampler(c: Creature, def: Def, t: number) {
    const { out } = this;
    const shape = def.shape!;
    const sp = def.spine!;
    const n = sp.n;
    const N = c.chain;
    const L = c.L;
    const seg = L / (n - 1);
    const g = def.gait;
    const effort = Math.min(c.effort, 1.3);
    const gAmp = g ? g.amp * (0.25 + 0.75 * effort) : 0;
    const lateral = g?.mode === "lateral";
    // Render nodes: the spine plus the side-to-side tail beat, swung in the horizontal plane
    // across each segment (toward / away from the viewer when side-on, visible when end-on).
    const S = n * 12;
    if (this.segBuf.length < S) this.segBuf = new Float32Array(S);
    const B = this.segBuf; // per node: x, y, z | per segment: fx, fy, ux, uy, len, nx, ny (bisector at its front joint)
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      let x = N[o];
      let y = N[o + 1];
      let z = N[o + 2];
      const s = i / (n - 1);
      if (g && s > g.hinge) {
        const e = (s - g.hinge) / (1 - g.hinge);
        const j = Math.max(1, i);
        const sx = N[j * 3] - N[(j - 1) * 3];
        const sy = N[j * 3 + 1] - N[(j - 1) * 3 + 1];
        const sz = N[j * 3 + 2] - N[(j - 1) * 3 + 2];
        if (lateral) {
          // Side to side: in the horizontal plane across the segment. Half the peak-to-peak
          // sweep each side; a small vertical share keeps it readable side-on.
          let px = -sz;
          let pz = sx;
          const pl = Math.hypot(px, pz) || 1;
          px /= pl;
          pz /= pl;
          const off = gAmp * 0.5 * e * e * Math.sin(c.phase - g.wave * s) * L;
          x += px * off;
          z += pz * off;
          y -= off * 0.25;
        } else {
          // Flukes beat up and down: along the body's dorsal direction (screen-up minus the
          // segment's own share of it).
          const sl = Math.hypot(sx, sy, sz) || 1;
          const along = -sy / sl;
          let dx = (sx / sl) * along;
          let dy = -1 + (sy / sl) * along;
          let dz = (sz / sl) * along;
          const dl = Math.hypot(dx, dy, dz);
          if (dl > 0.2) {
            dx /= dl;
            dy /= dl;
            dz /= dl;
            const off = gAmp * e * e * Math.sin(c.phase - g.wave * s) * L;
            x += dx * off;
            y += dy * off;
            z += dz * off;
          }
        }
      }
      B[i * 3] = x;
      B[i * 3 + 1] = y;
      B[i * 3 + 2] = z;
    }
    const so = n * 3;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const pad = def.ext[2] * L;
    const endW = def.ext[2] * L * 0.7;
    let lastFx = c.face >= 0 ? 1 : -1;
    // Dorsal direction, parallel-transported from the head down the spine (3D), so the
    // body's back stays on the same side through a turn instead of flipping per segment.
    const cth = Math.cos(c.theta);
    const sth = Math.sin(c.theta);
    let dX = -sth * Math.cos(c.psi);
    let dY = -cth;
    let dZ = -sth * Math.sin(c.psi);
    let lastSide = 1;
    let lastFy = 0;
    for (let k = 0; k < n - 1; k++) {
      const a = k * 3;
      const b = a + 3;
      // Forward (toward the head) in screen space.
      let fx = B[a] - B[b];
      let fy = B[a + 1] - B[b + 1];
      const len = Math.hypot(fx, fy);
      if (len > 1e-3) {
        fx /= len;
        fy /= len;
        lastFx = fx;
        lastFy = fy;
      } else {
        fx = lastFx;
        fy = lastFy;
      }
      // Dorsal side: screen-up across the segment, by the segment's own facing.
      // Transport the dorsal vector onto this segment (remove its component along the segment).
      {
        let sx = B[a] - B[b];
        let sy = B[a + 1] - B[b + 1];
        let sz = B[a + 2] - B[b + 2];
        const sl = Math.hypot(sx, sy, sz) || 1;
        sx /= sl;
        sy /= sl;
        sz /= sl;
        const dd = dX * sx + dY * sy + dZ * sz;
        dX -= sx * dd;
        dY -= sy * dd;
        dZ -= sz * dd;
        const dl = Math.hypot(dX, dY, dZ) || 1;
        dX /= dl;
        dY /= dl;
        dZ /= dl;
      }
      // Screen cross-axis: the perpendicular on the dorsal side (kept when ambiguous).
      const side = fy * dX - fx * dY;
      if (Math.abs(side) > 0.15) lastSide = side > 0 ? 1 : -1;
      const ux = lastSide > 0 ? fy : -fy;
      const uy = lastSide > 0 ? -fx : fx;
      const o = so + k * 8;
      B[o] = fx;
      B[o + 1] = fy;
      B[o + 2] = ux;
      B[o + 3] = uy;
      // End-on, a segment shows its cross-section (about the body's width), not a sliver.
      const dzs = Math.abs(B[a + 2] - B[b + 2]) / seg;
      B[o + 4] = Math.max(len, seg * 0.2, endW * dzs);
      // How far the joint planes can be trusted: they turn noisy as the segment goes end-on.
      B[o + 7] = clamp((len / seg - 0.15) / 0.45, 0, 1);
      for (const q of [a, b]) {
        minX = Math.min(minX, B[q] - pad);
        maxX = Math.max(maxX, B[q] + pad);
        minY = Math.min(minY, B[q + 1] - pad);
        maxY = Math.max(maxY, B[q + 1] + pad);
      }
    }
    // Bisector normal at each inner joint (front joint of segment k ≥ 1).
    for (let k = 1; k < n - 1; k++) {
      const o = so + k * 8;
      const p = so + (k - 1) * 8;
      let nx = B[o] + B[p];
      let ny = B[o + 1] + B[p + 1];
      const l = Math.hypot(nx, ny) || 1;
      nx /= l;
      ny /= l;
      B[o + 5] = nx;
      B[o + 6] = ny;
    }
    // Nearest segments first.
    const order = this.segOrder;
    order.length = 0;
    for (let k = 0; k < n - 1; k++) order.push(k);
    order.sort((p, q) => B[q * 3 + 2] + B[q * 3 + 5] - (B[p * 3 + 2] + B[p * 3 + 5]));
    const tol = seg * 0.04;
    const wMax = def.ext[2];
    const sample = (px: number, py: number) => {
      for (let m = 0; m < order.length; m++) {
        const k = order[m];
        const a = k * 3;
        const o = so + k * 8;
        const fx = B[o];
        const fy = B[o + 1];
        const rx = px - B[a];
        const ry = py - B[a + 1];
        // Cheapest rejection first: too far across this segment.
        const wv = (rx * B[o + 2] + ry * B[o + 3]) / L;
        if (wv > wMax || wv < -wMax) continue;
        const along = -(rx * fx + ry * fy) / B[o + 4];
        // Each segment owns its span; its joint planes take over as they become reliable, and
        // loosen smoothly (never switch) as the segment turns end-on, so nothing pops.
        const q = B[o + 7];
        const mg = 0.08 + 0.24 * q;
        if ((k > 0 && along < -mg) || (k < n - 2 && along > 1 + mg)) continue;
        if (k > 0) {
          const qj = Math.min(q, B[o - 1]);
          if (rx * B[o + 5] + ry * B[o + 6] > tol + (1 - qj) * seg * 0.6) continue; // behind the front joint
        }
        if (k < n - 2) {
          const o2 = o + 8;
          const qj = Math.min(q, B[o2 + 7]);
          const bx = px - B[a + 3];
          const by = py - B[a + 4];
          if (bx * B[o2 + 5] + by * B[o2 + 6] < -(tol + (1 - qj) * seg * 0.6)) continue; // in front of the back joint
        }
        const s = (k + along) / (n - 1);
        this.hs = s;
        this.hw = wv;
        if (!shape(s, wv, c, t, out)) {
          // Squarely inside a well-seen segment's own span: no other segment owns this pixel.
          if (q > 0.9 && along >= 0 && along <= 1) return false;
          continue;
        }
        // Nearer segments a touch brighter; the travelling flank wave from the gait.
        const zk = (B[a + 2] + B[a + 5]) * 0.5;
        let shade = out.shade * (1 + 0.15 * clamp(zk / (0.3 * L), -1, 1));
        if (g && s > g.hinge && (out.flag === F_BODY || out.flag === F_FIN || out.flag === F_PALE)) {
          const e = (s - g.hinge) / (1 - g.hinge);
          shade *= 1 + (lateral ? 0.45 : 0.25) * effort * e * e * Math.cos(c.phase - g.wave * s);
        }
        out.shade = clamp(shade, 0.05, 1);
        return true;
      }
      return false;
    };
    return { minX, maxX, minY, maxY, sample };
  }

  private rasterizeBody(c: Creature, def: Def, t: number, owner: number) {
    const { cFlag, cShade, cKey, cOwner, cw, ch, cols, rows, out } = this;
    const { minX, maxX, minY, maxY, sample } = this.bodySampler(c, def, t);
    // The sampler works in world coordinates: screen cells map back through the layer's view.
    const { k: vk, ox, oy } = this.view;
    const ik = 1 / vk;
    const c0 = Math.max(0, Math.floor((minX * vk + ox) / cw));
    const c1 = Math.min(cols - 1, Math.floor((maxX * vk + ox) / cw));
    const r0 = Math.max(0, Math.floor((minY * vk + oy) / ch));
    const r1 = Math.min(rows - 1, Math.floor((maxY * vk + oy) / ch));
    if (c0 > c1 || r0 > r1) return;

    for (let r = r0; r <= r1; r++) {
      for (let col = c0; col <= c1; col++) {
        const x = col * cw;
        const y = r * ch;
        const centerHit = sample((x + cw / 2 - ox) * ik, (y + ch / 2 - oy) * ik);
        const flag = out.flag;
        const shade = out.shade;
        const s = this.hs;
        const wv = this.hw;
        let hits = centerHit ? 1 : 0;
        let mask = 0;
        for (let k = 0; k < SUBSAMPLES.length; k += 2) {
          if (sample((x + SUBSAMPLES[k] * cw - ox) * ik, (y + SUBSAMPLES[k + 1] * ch - oy) * ik)) {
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
    const { x: sx, y: sy } = this.toScreen(c.x, c.y, this.pt);
    const col0 = Math.round(sx / cw - width / 2);
    const row0 = Math.round(sy / ch - lines.length / 2);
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

  // ── HD pixel mode ───────────────────────────────────────────────────

  /** Marks the coarse field cell under an HD pixel, so hover labels, wakes and fish still see the animal. */
  private markField(x: number, y: number, owner: number) {
    const col = Math.floor(x / this.cw);
    const row = Math.floor(y / this.ch);
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return;
    const i = row * this.cols + col;
    this.cFlag[i] = F_BODY;
    this.cOwner[i] = owner;
  }

  /** Skin colour of one HD pixel: cylinder shading from the shape, countershading, grain, a soft sheen. */
  private skinPixel(c: Creature, def: Def, flag: number, shade: number, key: number, x: number, y: number, night: number, t: number) {
    const lit = 1 + this.spotBoost(x, y);
    const dim = (this.fogOn ? 1 : 0.55 + 0.45 * c.depth) * (1 - 0.3 * night) * (1 - 0.82 * c.camo) * lit;
    const [tr, tg, tb] = def.tint;
    const glowRgb = def.glow?.[c.slot % def.glow.length];
    if (flag === F_GLOW) {
      const [gr, gg, gb] = glowRgb ?? def.tint;
      const pulse = 0.75 + 0.25 * Math.sin(t * 2 + c.id) + c.aux * 0.4;
      const v = (0.35 + shade * 0.75) * pulse * (0.95 + 0.4 * night) * (0.6 + 0.4 * c.depth) * (1 + (lit - 1) * 0.5);
      const k = 0.7 + v * 0.5;
      return pack(gr * k, gg * k, gb * k, (0.25 + v * 0.6) * 255);
    }
    if (flag === F_EYE) return pack(8, 8, 10);
    if (flag === F_MOUTH) return this.fogPack(46 * dim, 12 * dim, 16 * dim, 255, y);
    // Skin grain rides with the body (key is body-anchored).
    const grain = 0.93 + ((key >>> 3) & 15) * 0.009;
    if (flag === F_PALE) {
      const [pr, pg, pb] = def.pale ?? DEFAULT_PALE;
      const k = (0.45 + 0.5 * shade) * dim * grain;
      return this.fogPack(pr * k, pg * k, pb * k, 255, y);
    }
    if (flag === F_MARK) {
      const k = (0.32 + 0.4 * shade) * dim * grain;
      return this.fogPack(tr * k * 0.75, tg * k * 0.75, tb * k * 0.75, 255, y);
    }
    const fin = flag === F_FIN;
    const k = (fin ? 0.16 + 0.62 * shade : 0.16 + 0.84 * shade) * dim * grain;
    // Wet skin: a faint sheen along the lit crest of the back.
    const sheen = fin ? 0 : Math.max(0, shade - 0.78) * 2.2 * 60 * dim;
    return this.fogPack(tr * k + sheen, tg * k + sheen, tb * k + sheen, fin ? 232 : 255, y);
  }

  private rasterizeBodyHd(c: Creature, def: Def, t: number, owner: number, night: number) {
    const { hdPx: P, hdCols, hdRows, hdBuf, out } = this;
    const { minX, maxX, minY, maxY, sample } = this.bodySampler(c, def, t);
    const { k: vk, ox, oy } = this.view;
    const ik = 1 / vk;
    const x0 = Math.max(0, Math.floor((minX * vk + ox) / P));
    const x1 = Math.min(hdCols - 1, Math.floor((maxX * vk + ox) / P));
    const y0 = Math.max(0, Math.floor((minY * vk + oy) / P));
    const y1 = Math.min(hdRows - 1, Math.floor((maxY * vk + oy) / P));
    for (let py = y0; py <= y1; py++) {
      const y = (py + 0.5) * P;
      const wy = (y - oy) * ik;
      for (let px = x0; px <= x1; px++) {
        const x = (px + 0.5) * P;
        if (!sample((x - ox) * ik, wy)) continue;
        const key = (hash3(Math.round(this.hs * 90), Math.round(this.hw * 70), c.id) * 4294967295) >>> 0;
        const v = this.skinPixel(c, def, out.flag, out.shade, key, x, y, night, t);
        const i = py * hdCols + px;
        const a = v >>> 24;
        hdBuf[i] = a === 255 || !hdBuf[i] ? v : blend(hdBuf[i], v, a);
        this.markField(x, y, owner);
      }
    }
  }

  /** HD model of a sprite creature: local frame u forward / v up in body lengths, no pitch. */
  private rasterizeModelHd(c: Creature, def: Def, t: number, owner: number, night: number) {
    const { hdPx: P, hdCols, hdRows, hdBuf, out } = this;
    const L = c.L;
    const face = c.face >= 0 ? 1 : -1;
    const { k: vk, ox, oy } = this.view;
    const ik = 1 / vk;
    const x0 = Math.max(0, Math.floor(((c.x - L * 0.62) * vk + ox) / P));
    const x1 = Math.min(hdCols - 1, Math.ceil(((c.x + L * 0.62) * vk + ox) / P));
    const y0 = Math.max(0, Math.floor(((c.y - L * 0.75) * vk + oy) / P));
    const y1 = Math.min(hdRows - 1, Math.ceil(((c.y + L * 0.75) * vk + oy) / P));
    const model = def.hd!;
    for (let py = y0; py <= y1; py++) {
      const y = (py + 0.5) * P;
      const v = (c.y - (y - oy) * ik) / L;
      for (let px = x0; px <= x1; px++) {
        const x = (px + 0.5) * P;
        const u = (((x - ox) * ik - c.x) / L) * face;
        if (!model(u, v, c, t, out)) continue;
        const key = (hash3(Math.round(u * 90), Math.round(v * 70), c.id) * 4294967295) >>> 0;
        const val = this.skinPixel(c, def, out.flag, out.shade, key, x, y, night, t);
        const i = py * hdCols + px;
        const a = val >>> 24;
        hdBuf[i] = a === 255 || !hdBuf[i] ? val : blend(hdBuf[i], val, a);
        this.markField(x, y, owner);
      }
    }
  }

  /**
   * Hand-drawn sprites (anglerfish, seahorse, crab) in HD: every character becomes a soft
   * blob and the blobs melt into one smooth, shaded body (a metaball field), keeping the
   * sprite's layout, colours and animation frames.
   */
  private stampSpriteHd(c: Creature, def: Def, t: number, owner: number, night: number) {
    const { cw, ch, hdPx: P, hdCols, hdRows, hdBuf } = this;
    const lines = def.sprite!(c, t);
    const width = Math.max(...lines.map((l) => l.length));
    const height = lines.length;
    const { x: sx, y: sy } = this.toScreen(c.x, c.y, this.pt);
    const col0 = Math.round(sx / cw - width / 2);
    const row0 = Math.round(sy / ch - height / 2);
    const n = width * height;
    if (this.spriteBlob.length < n * 5) this.spriteBlob = new Float32Array(n * 5);
    const B = this.spriteBlob; // per char cell: on, r, g, b, glow
    const glowRgb = def.glow?.[c.slot % def.glow.length];
    const dim = (0.55 + 0.45 * c.depth) * (1 - 0.3 * night) * (1 - 0.82 * c.camo);
    for (let r = 0; r < height; r++) {
      const line = c.face < 0 ? mirrorLine(lines[r].padEnd(width)) : lines[r];
      for (let k = 0; k < width; k++) {
        const o = (r * width + k) * 5;
        const chr = line[k] ?? " ";
        if (chr === " ") {
          B[o] = 0;
          continue;
        }
        const lit = 1 + this.spotBoost((col0 + k + 0.5) * cw, (row0 + r + 0.5) * ch);
        B[o] = 1;
        B[o + 4] = 0;
        if (chr === "*" && glowRgb) {
          const pulse = c.state === "digesting" ? 0.25 : 0.7 + 0.3 * Math.sin(t * 5);
          B[o + 1] = glowRgb[0] * pulse + 60;
          B[o + 2] = glowRgb[1] * pulse + 60;
          B[o + 3] = glowRgb[2] * pulse + 60;
          B[o + 4] = 1;
        } else {
          const col = def.colors?.[chr];
          const kk = col ? Math.min(1.6, lit) * (0.6 + 0.4 * dim) : dim * lit;
          const [cr, cg, cb] = col ?? def.tint;
          B[o + 1] = cr * kk;
          B[o + 2] = cg * kk;
          B[o + 3] = cb * kk;
        }
      }
    }
    const xa = Math.max(0, Math.floor(((col0 - 1) * cw) / P));
    const xb = Math.min(hdCols - 1, Math.ceil(((col0 + width + 1) * cw) / P));
    const ya = Math.max(0, Math.floor(((row0 - 1) * ch) / P));
    const yb = Math.min(hdRows - 1, Math.ceil(((row0 + height + 1) * ch) / P));
    for (let py = ya; py <= yb; py++) {
      const y = (py + 0.5) * P;
      const gy = y / ch - row0 - 0.5;
      const rc = Math.round(gy);
      for (let px = xa; px <= xb; px++) {
        const x = (px + 0.5) * P;
        const gx = x / cw - col0 - 0.5;
        const kc = Math.round(gx);
        let F = 0;
        let gradY = 0;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let glow = 0;
        for (let r = rc - 1; r <= rc + 1; r++) {
          if (r < 0 || r >= height) continue;
          for (let k = kc - 1; k <= kc + 1; k++) {
            if (k < 0 || k >= width) continue;
            const o = (r * width + k) * 5;
            if (!B[o]) continue;
            const dx = gx - k;
            const dy = gy - r;
            const wgt = Math.exp(-(dx * dx + dy * dy) * 2.4);
            F += wgt;
            gradY -= dy * wgt;
            sr += B[o + 1] * wgt;
            sg += B[o + 2] * wgt;
            sb += B[o + 3] * wgt;
            glow += B[o + 4] * wgt;
          }
        }
        if (F < 0.45) continue;
        // Up-facing surface (field grows downward) catches the light from above.
        const ny = clamp(gradY / F, -1, 1);
        const core = Math.min(1, (F - 0.45) * 1.6);
        const g = glow / F;
        const k = ((0.5 + 0.5 * core) * (0.78 + 0.32 * ny)) * (1 - g) + g * 1.1;
        hdBuf[py * hdCols + px] = pack((sr / F) * k, (sg / F) * k, (sb / F) * k);
        this.markField(x, y, owner);
      }
    }
  }

  /** Fish in HD: tiny shaded bodies with a tail, pointing where they swim. */
  private drawFishHd(world: World) {
    const { hdPx: P, hdCols, hdRows, hdBuf, fishStamp, fishOwner } = this;
    const frame = ++this.frameId;
    const night = world.night;
    const t = world.time;
    for (let n = 0; n < world.fish.length; n++) {
      const f = world.fish[n];
      if (!f.alive) continue;
      this.viewSet(f.depth);
      const vk = this.view.k;
      const { x: fx, y: fy } = this.toScreen(f.x, f.y, this.pt);
      const ci = this.cellIndex(fx, fy);
      if (ci >= 0 && fishStamp[ci] !== frame) {
        fishStamp[ci] = frame;
        fishOwner[ci] = n;
      }
      const sp = SPECIES[f.species];
      const glint = clamp(Math.abs(f.turn) / 3.5, 0, 1);
      let v = 0.35 + (0.4 * (f.depth - 0.55)) / 0.45 + 0.3 * Math.max(glint, f.alarm);
      if (sp.glow) v = (0.55 + 0.45 * Math.sin(t * 3 + f.phase)) * (0.6 + 0.6 * night);
      else v *= 1 - 0.35 * night;
      v = clamp(v * (1 + this.spotBoost(fx, fy)), 0.12, 1.3);
      // Fish depth spans 0.55–1: far ones half size and faded, near ones a little larger.
      const zn = clamp((f.depth - 0.55) / 0.45, 0, 1);
      const len = (sp.name === "Krill" ? 3.2 : 6.5) * (this.fogOn ? 0.5 + 0.7 * zn : 0.75 + 0.35 * f.depth) * vk;
      const half = len * 0.5;
      const hh = len * 0.19;
      const spd = Math.hypot(f.vx, f.vy);
      const ux = spd > 1 ? f.vx / spd : f.vx >= 0 ? 1 : -1;
      const uy = spd > 1 ? f.vy / spd : 0;
      // Tail beat: the tail tip swings across the body axis.
      const beat = Math.sin(f.phase * 3 + t * (6 + spd * 0.08)) * 0.35;
      const [r, g, b] = sp.rgb;
      this.fogSet(fishFogZ(zn, !!sp.glow));
      const x0 = Math.max(0, Math.floor((fx - len) / P));
      const x1 = Math.min(hdCols - 1, Math.floor((fx + len) / P));
      const y0 = Math.max(0, Math.floor((fy - len) / P));
      const y1 = Math.min(hdRows - 1, Math.floor((fy + len) / P));
      for (let py = y0; py <= y1; py++) {
        const dy = (py + 0.5) * P - fy;
        for (let px = x0; px <= x1; px++) {
          const dx = (px + 0.5) * P - fx;
          const a = dx * ux + dy * uy;
          let bb = -dx * uy + dy * ux;
          let k: number;
          if ((a / half) ** 2 + (bb / hh) ** 2 <= 1) {
            // Back darker, belly silvery.
            k = v * (0.85 + 0.35 * clamp(dy / hh, -1, 1));
          } else {
            const tail = -a - len * 0.38;
            if (tail < 0 || tail > len * 0.3) continue;
            bb -= beat * tail;
            if (Math.abs(bb) > hh * 0.25 + tail * 0.9) continue;
            k = v * 0.7;
          }
          const i = py * hdCols + px;
          hdBuf[i] = sp.glow ? pack(r * k + 30, g * k + 30, b * k + 30) : this.fogPack(r * k, g * k, b * k, 255, (py + 0.5) * P);
        }
      }
    }
  }

  private drawHd(world: World, t: number) {
    const { ctx, hdCanvas, hdImg, hdCols, hdRows, hdPx: P } = this;
    if (!hdCanvas || !hdImg) return;
    hdCanvas.getContext("2d")!.putImageData(hdImg, 0, 0);
    ctx.imageSmoothingEnabled = P > 1;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(hdCanvas, 0, 0, hdCols * P, hdRows * P);
    // Bioluminescent bodies bloom into the water around them.
    ctx.globalCompositeOperation = "lighter";
    const night = world.night;
    for (const c of world.creatures) {
      const def = DEFS[c.kind];
      if (!c.alive || !def.glow || (def.sprite && !def.hdGlow)) continue;
      const [r, g, b] = def.glow[c.slot % def.glow.length];
      this.viewSet(c.depth);
      const vk = this.view.k;
      let gx = c.x;
      let gy = c.y;
      let R = c.L * 0.6;
      let a = 0.09 * (0.6 + 0.7 * night) * (0.75 + 0.25 * Math.sin(t * 2 + c.id) + c.aux * 0.3);
      if (def.hdGlow) {
        // A point light: the lure.
        gx += def.hdGlow[0] * c.L * (c.face >= 0 ? 1 : -1);
        gy -= def.hdGlow[1] * c.L;
        R = c.L * 0.5;
        a = (c.state === "digesting" ? 0.08 : 0.26) * (0.85 + 0.15 * Math.sin(t * 5));
      }
      this.toScreen(gx, gy, this.pt);
      gx = this.pt.x;
      gy = this.pt.y;
      R *= vk;
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, R);
      grad.addColorStop(0, `rgba(${r},${g},${b},${a.toFixed(3)})`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(gx - R, gy - R, R * 2, R * 2);
    }
    ctx.globalCompositeOperation = "source-over";
    this.drawFieldsHd();
  }

  /** Ink clouds and bite heat as a smooth field, upscaled with filtering. */
  private drawFieldsHd() {
    const { ctx, ink, heat, energy, cFlag, fieldBuf, fieldCanvas, fieldImg, cols, rows, cw, ch } = this;
    if (!fieldCanvas || !fieldImg) return;
    let any = false;
    for (let i = 0; i < fieldBuf.length; i++) {
      const v = ink[i];
      const h = heat[i];
      if (v < 0.04 && h < 0.06) {
        // Wakes and sonar rings: a faint shimmer in open water (not painted over animals).
        const e = energy[i];
        if (e > 0.35 && !cFlag[i]) {
          fieldBuf[i] = pack(120, 220, 255, Math.min(0.32, (e - 0.35) * 0.4) * 255);
          any = true;
        } else fieldBuf[i] = 0;
        continue;
      }
      any = true;
      // Heat: a faint warm cloud where something was eaten (kept subtle: it is a hint, not a blob).
      fieldBuf[i] = h > v ? pack(200, 70, 50, Math.min(1, h) * 70) : pack(6, 3, 12, Math.min(0.94, v * 1.4) * 255);
    }
    if (!any) return;
    fieldCanvas.getContext("2d")!.putImageData(fieldImg, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(fieldCanvas, 0, 0, cols * cw, rows * ch);
  }

  /**
   * Reef corals and seagrass, culled to the view. Colour fades toward the water and loses red with
   * depth, so the shallow reef is bright and the deep fans are pale ghosts. Glyph mode picks a
   * glyph per cell from the shape (direction for branches, groove value for brain coral); HD mode
   * strokes and fills the same shapes.
   */
  private drawFlora(world: World) {
    if (!this.floraOn || (world.corals.length === 0 && world.grass.length === 0)) return;
    this.viewSet(1);
    const v = this.view;
    const ik = 1 / v.k;
    const xMin = -v.ox * ik - 20;
    const xMax = (this.width - v.ox) * ik + 20;
    if (this.hdPx) this.drawFloraHd(world, xMin, xMax);
    else this.drawFloraGlyphs(world, xMin, xMax);
  }

  /** A flora colour at world depth y: tinted toward the water, red lost with depth, dimmed at night. */
  private floraColor(rgb: readonly number[], y: number, world: World, sx: number, sy: number, a: number) {
    const f = clamp(y / (world.height || this.height), 0, 1);
    const n = world.night;
    const [wr, wg, wb] = waterColorAt(f, n);
    const mix = clamp(0.12 + f * 0.7 + n * 0.35, 0, 0.9);
    const lit = 1 + this.spotBoost(sx, sy) * 0.8;
    const r = (rgb[0] * (1 - 0.55 * f) * (1 - mix) + wr * mix) * lit;
    const g = (rgb[1] * (1 - 0.2 * f) * (1 - mix) + wg * mix) * lit;
    const b = (rgb[2] * (1 - mix) + wb * mix) * lit;
    return `rgba(${Math.min(255, r) | 0},${Math.min(255, g) | 0},${Math.min(255, b) | 0},${a.toFixed(2)})`;
  }

  /** Fan corals sway with the current by a few degrees around their base. */
  private static fanSway(c: Coral, t: number) {
    return c.kind === "fan" ? Math.sin(t * 0.7 + c.phase) * 0.05 : 0;
  }

  private drawFloraGlyphs(world: World, xMin: number, xMax: number) {
    const { ctx, cw, ch, cols, rows, pt: p, pt2: q } = this;
    const n = cols * rows;
    if (this.floraStamp.length !== n) this.floraStamp = new Uint32Array(n);
    const stamp = this.floraStamp;
    const frame = ++this.floraFrame || ++this.floraFrame;
    const t = world.time;
    const alpha = 0.9 - 0.25 * world.night;
    const put = (sx: number, sy: number, glyph: string, style: string) => {
      const col = Math.floor(sx / cw);
      const row = Math.floor(sy / ch);
      if (col < 0 || row < 0 || col >= cols || row >= rows) return;
      const i = row * cols + col;
      if (stamp[i] === frame) return;
      stamp[i] = frame;
      ctx.fillStyle = style;
      ctx.fillText(glyph, col * cw + cw / 2, row * ch + ch / 2 + 1);
    };
    const step = Math.min(cw, ch) * 0.8;

    // Small things first so they keep their cells in front of the large shapes behind them.
    for (let ci = world.corals.length - 1; ci >= 0; ci--) {
      const c = world.corals[ci];
      if (c.x1 < xMin || c.x0 > xMax) continue;
      this.toScreen(c.x, c.y - c.size * 0.5, p);
      const style = this.floraColor(c.rgb, c.y - c.size * 0.5, world, p.x, p.y, alpha);
      if (c.kind === "branch" || c.kind === "fan") {
        const th = AsciiRenderer.fanSway(c, t);
        const cs = Math.cos(th);
        const sn = Math.sin(th);
        const s = c.segs;
        for (let i = 0; i < s.length; i += 5) {
          const ax = c.x + s[i] * cs - s[i + 1] * sn;
          const ay = c.y + s[i] * sn + s[i + 1] * cs;
          const bx = c.x + s[i + 2] * cs - s[i + 3] * sn;
          const by = c.y + s[i + 2] * sn + s[i + 3] * cs;
          this.toScreen(ax, ay, p);
          this.toScreen(bx, by, q);
          const dx = q.x - p.x;
          const dy = q.y - p.y;
          const len = Math.hypot(dx, dy);
          const ang = Math.atan2(dx, -dy);
          const glyph =
            c.kind === "fan" && s[i + 4] < 1.2 ? (Math.abs(ang) < 0.6 ? ":" : "+")
            : Math.abs(ang) < 0.35 ? "|" : ang > 0.35 && ang < 1.2 ? "/" : ang < -0.35 && ang > -1.2 ? "\\" : "-";
          const k = Math.max(1, Math.ceil(len / step));
          for (let j = 1; j <= k; j++) put(p.x + (dx * j) / k, p.y + (dy * j) / k, glyph, style);
        }
        const tip = c.kind === "fan" ? "#" : "*";
        for (let i = 0; i < c.tips.length; i += 2) {
          this.toScreen(c.x + c.tips[i] * cs - c.tips[i + 1] * sn, c.y + c.tips[i] * sn + c.tips[i + 1] * cs, p);
          put(p.x, p.y, (i >> 1) % 3 === 0 && c.kind === "branch" ? "Y" : tip, style);
        }
      } else if (c.kind === "brain") {
        const r = c.size;
        this.toScreen(c.x - r, c.y - r * 0.8, p);
        this.toScreen(c.x + r, c.y, q);
        const c0 = Math.floor(p.x / cw);
        const c1 = Math.floor(q.x / cw);
        const r0 = Math.floor(p.y / ch);
        const r1 = Math.floor(q.y / ch);
        const groove = (Math.PI * (q.x - p.x)) / (2 * cw);
        for (let row = r0; row <= r1; row++) {
          for (let col = c0; col <= c1; col++) {
            const sx = col * cw + cw / 2;
            const sy = row * ch + ch / 2;
            const u = ((sx - p.x) / (q.x - p.x)) * 2 - 1;
            const w = (q.y - sy) / (q.y - p.y);
            if (w < 0 || u * u + w * w > 1) continue;
            const g = Math.sin(groove * (u + 0.35 * noise1(u * 3 + c.phase, 61) + w * 0.6));
            put(sx, sy, "@%8&"[clamp(Math.floor((g + 1) * 2), 0, 3)], style);
          }
        }
      } else {
        // Table coral: a short stalk and a flat top.
        const d = c.size;
        const h = d * 0.22;
        this.toScreen(c.x, c.y, p);
        this.toScreen(c.x, c.y - h, q);
        for (let y = p.y; y > q.y; y -= step) put(p.x, y, "|", style);
        this.toScreen(c.x - d / 2, c.y - h, p);
        this.toScreen(c.x + d / 2, c.y - h, q);
        const k = Math.max(1, Math.ceil((q.x - p.x) / (cw * 0.9)));
        for (let j = 0; j <= k; j++) put(p.x + ((q.x - p.x) * j) / k, p.y, j === 0 || j === k ? "~" : "=", style);
      }
    }

    for (const g of world.grass) {
      if (g.x < xMin || g.x > xMax) continue;
      const sway = (g.lean * 0.25 + Math.sin(t * 0.9 + g.phase + g.x / 90) * 0.3) * g.h;
      this.toScreen(g.x, g.y, p);
      this.toScreen(g.x + sway, g.y - g.h, q);
      const style = this.floraColor(GRASS_RGB, g.y, world, p.x, p.y, alpha);
      const k = Math.max(1, Math.ceil((p.y - q.y) / (ch * 0.9)));
      for (let j = 0; j <= k; j++) {
        const u = j / k;
        // Bends more toward the tip (quadratic).
        const x = p.x + (q.x - p.x) * u * u;
        const y = p.y + (q.y - p.y) * u;
        const slope = (q.x - p.x) * 2 * u / Math.max(1, (p.y - q.y));
        put(x, y, slope > 0.7 ? "/" : slope < -0.7 ? "\\" : slope > 0.25 ? ")" : slope < -0.25 ? "(" : "|", style);
      }
    }
  }

  private drawFloraHd(world: World, xMin: number, xMax: number) {
    const { ctx, pt: p, pt2: q } = this;
    const vk = this.view.k;
    const t = world.time;
    const alpha = 0.92 - 0.25 * world.night;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const c of world.corals) {
      if (c.x1 < xMin || c.x0 > xMax) continue;
      this.toScreen(c.x, c.y - c.size * 0.5, p);
      const style = this.floraColor(c.rgb, c.y - c.size * 0.5, world, p.x, p.y, alpha);
      ctx.strokeStyle = ctx.fillStyle = style;
      if (c.kind === "branch" || c.kind === "fan") {
        const th = AsciiRenderer.fanSway(c, t);
        const cs = Math.cos(th);
        const sn = Math.sin(th);
        const s = c.segs;
        for (let i = 0; i < s.length; i += 5) {
          this.toScreen(c.x + s[i] * cs - s[i + 1] * sn, c.y + s[i] * sn + s[i + 1] * cs, p);
          this.toScreen(c.x + s[i + 2] * cs - s[i + 3] * sn, c.y + s[i + 2] * sn + s[i + 3] * cs, q);
          ctx.lineWidth = Math.max(0.8, s[i + 4] * 2 * vk);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
          ctx.stroke();
        }
        if (c.kind === "branch") {
          ctx.fillStyle = this.floraColor(c.rgb.map((x) => Math.min(255, x + 50)), c.y - c.size, world, p.x, p.y, alpha);
          for (let i = 0; i < c.tips.length; i += 2) {
            this.toScreen(c.x + c.tips[i] * cs - c.tips[i + 1] * sn, c.y + c.tips[i] * sn + c.tips[i + 1] * cs, p);
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(1, 1.6 * vk), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (c.kind === "brain") {
        const r = c.size * vk;
        this.toScreen(c.x, c.y, p);
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, r, r * 0.8, 0, Math.PI, Math.PI * 2);
        ctx.fill();
        // Meandering grooves.
        ctx.strokeStyle = this.floraColor(c.rgb.map((x) => x * 0.55), c.y - c.size * 0.4, world, p.x, p.y, alpha);
        ctx.lineWidth = Math.max(0.7, 0.9 * vk);
        for (let k = 1; k <= 3; k++) {
          const rr = r * (k / 4);
          ctx.beginPath();
          for (let a = 0; a <= 16; a++) {
            const th = Math.PI + (a / 16) * Math.PI;
            const wob = 1 + 0.12 * Math.sin(a * 1.7 + c.phase + k);
            const x = p.x + Math.cos(th) * rr * wob;
            const y = p.y + Math.sin(th) * rr * 0.8 * wob;
            if (a === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      } else {
        const d = c.size;
        const h = d * 0.22;
        this.toScreen(c.x, c.y, p);
        this.toScreen(c.x, c.y - h, q);
        ctx.lineWidth = Math.max(1, d * 0.08 * vk);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(q.x, q.y, (d / 2) * vk, Math.max(1.5, 4 * vk), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.lineWidth = Math.max(0.8, 1.3 * vk);
    for (const g of world.grass) {
      if (g.x < xMin || g.x > xMax) continue;
      const sway = (g.lean * 0.25 + Math.sin(t * 0.9 + g.phase + g.x / 90) * 0.3) * g.h;
      this.toScreen(g.x, g.y, p);
      this.toScreen(g.x + sway, g.y - g.h, q);
      ctx.strokeStyle = this.floraColor(GRASS_RGB, g.y, world, p.x, p.y, alpha);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.quadraticCurveTo(p.x, (p.y + q.y) / 2, q.x, q.y);
      ctx.stroke();
    }
  }

  /**
   * The whole ocean in a strip at the top right: seabed profile, the big animals as dots and the
   * part on screen as a frame. A click there glides the view to that spot (see the engine).
   */
  private drawMinimap(world: World) {
    this.miniRect = null;
    if (!this.minimapOn || world.mode !== "ocean" || world.width < 1) return;
    const { ctx, width: SW } = this;
    const w = Math.round(clamp(SW * 0.26, 150, 280));
    const top = -40;
    const bottom = world.height + 20;
    const h = Math.round((w * (bottom - top)) / world.width) + 18;
    const x = SW - w - 14;
    const y = this.band + 12;
    const sx = w / world.width;
    const sy = (h - 4) / (bottom - top);
    const my = (wy: number) => y + 2 + (wy - top) * sy;
    this.miniRect = { x, y, w, h };
    ctx.save();
    // Panel and water.
    ctx.fillStyle = "rgba(2,12,24,0.62)";
    ctx.strokeStyle = "rgba(150,200,235,0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x - 0.5, y - 0.5, w + 1, h + 1, 5);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    const grad = ctx.createLinearGradient(0, my(0), 0, my(world.height));
    grad.addColorStop(0, "rgba(40,110,160,0.55)");
    grad.addColorStop(1, "rgba(4,16,36,0.55)");
    ctx.fillStyle = grad;
    ctx.fillRect(x, my(0), w, h);
    // Seabed.
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    for (let i = 0; i <= w; i += 2) ctx.lineTo(x + i, my(world.floorAt(i / sx)));
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fillStyle = "rgba(120,104,84,0.9)";
    ctx.fill();
    // Big animals.
    for (const c of world.creatures) {
      if (!c.alive || c.L < 90) continue;
      ctx.fillStyle = DEFS[c.kind].seabed ? "rgba(255,200,120,0.9)" : "rgba(220,240,255,0.85)";
      ctx.fillRect(x + c.x * sx - 1, my(c.y) - 1, 2, 2);
    }
    // The view.
    const cam = this.cam;
    const hw = cam.viewW / (2 * cam.zoom);
    const hh = cam.viewH / (2 * cam.zoom);
    ctx.strokeStyle = "rgba(255,230,140,0.95)";
    ctx.lineWidth = 1.2;
    const vx0 = x + (cam.x - hw) * sx;
    const vy0 = my(cam.y - hh);
    ctx.strokeRect(Math.max(x + 0.5, vx0), Math.max(y + 0.5, vy0), Math.min(w - 1, (2 * hw) * sx), Math.min(h - 1, 2 * hh * sy));
    ctx.restore();
  }

  /** HD kelp: swaying stems with alternating blades instead of glyph columns. */
  private drawKelpHd(world: World) {
    const { ctx, pt: p } = this;
    const alpha = 0.85 - 0.3 * world.night;
    this.viewSet(1);
    const vk = this.view.k;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const k of world.kelp) {
      const steps = Math.max(4, Math.ceil(k.h / 7));
      ctx.beginPath();
      for (let j = 0; j <= steps; j++) {
        this.toScreen(world.kelpPoint(k, j / steps, p).x, p.y, p);
        if (j === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.lineWidth = 2.2 * vk;
      ctx.strokeStyle = `rgba(34,104,62,${alpha.toFixed(2)})`;
      ctx.stroke();
      for (let j = 1; j < steps; j += 2) {
        this.toScreen(world.kelpPoint(k, j / steps, p).x, p.y, p);
        const side = ((j >> 1) & 1) * 2 - 1;
        const g = 100 + 70 * (j / steps);
        const lit = 1 + this.spotBoost(p.x, p.y) * 0.8;
        ctx.fillStyle = `rgba(${(44 * lit) | 0},${Math.min(255, g * lit) | 0},${(72 * lit) | 0},${Math.min(1, alpha * lit).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(p.x + side * 4.5 * vk, p.y - vk, 5.5 * vk, 1.8 * vk, side * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** HD seabed: layered value noise for rock and sand, lit along the top edge. */
  private paintFloorHd(world: World, g: CanvasRenderingContext2D) {
    const { hdPx: P, hdCols, hdRows } = this;
    if (!this.floorImg || this.floorImg.width !== hdCols || this.floorImg.height !== hdRows) {
      this.floorImg = new ImageData(hdCols, hdRows);
      this.floorTmp = document.createElement("canvas");
      this.floorTmp.width = hdCols;
      this.floorTmp.height = hdRows;
    }
    const img = this.floorImg;
    const buf = new Uint32Array(img.data.buffer);
    buf.fill(0);
    // Texture and depth into the rock are in world units, so the seabed rides with the world.
    const { k: vk, ox, oy } = this.view;
    const ik = 1 / vk;
    for (let x = 0; x < hdCols; x++) {
      const wx = ((x + 0.5) * P - ox) * ik;
      const fy = world.floorAt(wx);
      const sand = world.baseAt(wx);
      for (let y = Math.max(0, Math.floor((fy * vk + oy) / P)); y < hdRows; y++) {
        const wy = ((y + 0.5) * P - oy) * ik;
        const inside = wy - fy;
        if (inside < 0) continue;
        const nz = 0.5 * hash3(Math.floor(wx / 9), Math.floor(wy / 7), 11) + 0.3 * hash3(Math.floor(wx / 3.5), Math.floor(wy / 3), 12) + 0.2 * hash3(Math.floor(wx), Math.floor(wy), 13);
        const fade = 0.5 + 0.5 * clamp(1 - inside / 260, 0, 1);
        const rim = inside < 2.5 ? 1.45 : inside < 5 ? 1.15 : 1;
        if (wy < sand - 4) {
          const v = (30 + nz * 48) * fade * rim;
          buf[y * hdCols + x] = pack(v, v + 3, v + 9);
        } else {
          const k = (0.42 + 0.4 * nz) * fade * rim;
          buf[y * hdCols + x] = pack(150 * k, 136 * k, 108 * k);
        }
      }
    }
    const tmp = this.floorTmp!;
    tmp.getContext("2d")!.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = P > 1;
    g.drawImage(tmp, 0, 0, hdCols * P, hdRows * P);
  }

  // ── painting ────────────────────────────────────────────────────────

  private paintWater(world: World, t: number) {
    const { ctx, width: W, height: H } = this;
    const n = world.night;
    const mix = (a: number, b: number) => Math.round(a + (b - a) * n);
    // The water's colour ramp and the sun shafts belong to the world's water column.
    this.viewSet(1);
    const { k: vk, ox, oy } = this.view;
    const WW = world.width;
    const WH = world.height;
    const g = ctx.createLinearGradient(0, oy, 0, WH * vk + oy);
    g.addColorStop(0, `rgb(${mix(16, 3)},${mix(64, 12)},${mix(104, 28)})`);
    g.addColorStop(0.45, `rgb(${mix(4, 1)},${mix(22, 6)},${mix(44, 16)})`);
    g.addColorStop(1, "rgb(0,2,6)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Sun shafts slanting down from the surface; gone by night.
    const a = 0.07 * (1 - n);
    if (a < 0.004) return;
    const depth = WH * 0.75;
    if (this.lit) return this.paintShafts(world, a, depth);
    const shaft = ctx.createLinearGradient(0, oy, 0, depth * vk + oy);
    shaft.addColorStop(0, `rgba(150,210,255,${a.toFixed(3)})`);
    shaft.addColorStop(1, "rgba(150,210,255,0)");
    ctx.fillStyle = shaft;
    const sx = (x: number) => x * vk + ox;
    const top = oy;
    const bottom = depth * vk + oy;
    for (let i = 0; i < 5; i++) {
      const x0 = WW * (0.1 + i * 0.21) + Math.sin(t * 0.07 + i * 1.7) * WW * 0.03;
      const half = 18 + 12 * Math.sin(i * 3.1);
      const slant = WW * 0.12;
      ctx.beginPath();
      ctx.moveTo(sx(x0 - half), top);
      ctx.lineTo(sx(x0 + half), top);
      ctx.lineTo(sx(x0 + half * 3 + slant), bottom);
      ctx.lineTo(sx(x0 - half * 1.5 + slant), bottom);
      ctx.fill();
    }
  }

  /**
   * Sun shafts that follow the light focused by the surface: each one passes through a mid-water
   * peak of the traced beams, starts at the surface line and fades in or out as its peak comes
   * and goes.
   */
  private paintShafts(world: World, a: number, depth: number) {
    const { ctx } = this;
    const { k: vk, ox, oy } = this.view;
    const sf = world.surface;
    const bottom = depth * vk + oy;
    const g = ctx.createLinearGradient(0, oy, 0, bottom);
    g.addColorStop(0, "rgba(150,210,255,1)");
    g.addColorStop(1, "rgba(150,210,255,0)");
    ctx.fillStyle = g;
    const dMid = world.height * 0.3;
    for (const s of this.optics.shafts) {
      const alpha = a * s.a * (0.55 + 0.9 * s.s);
      if (alpha < 0.003) continue;
      // The shaft runs along the mean refracted slant through its anchor at mid-water.
      const x0 = s.x - dMid * SLANT0;
      const half = 12 + 18 * s.s;
      const top = sf.heightAt(x0) * vk + oy;
      const run = (depth - sf.heightAt(x0)) * SLANT0;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.beginPath();
      ctx.moveTo((x0 - half) * vk + ox, top);
      ctx.lineTo((x0 + half) * vk + ox, top);
      ctx.lineTo((x0 + run + half * 2.2) * vk + ox, bottom);
      ctx.lineTo((x0 + run - half * 1.6) * vk + ox, bottom);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Caustics on the seabed: bright streaks where the surface focuses the sun, drifting as the
   * swell moves. Real ones only show in shallow water, so they fade with the seabed's depth (the
   * rocks catch the most). Added light, batched in six levels.
   */
  private drawCaustics(world: World) {
    const { ctx, width: W, cw, ch } = this;
    const day = 1 - world.night;
    if (day < 0.02) return;
    this.viewSet(1);
    const { k: vk, ox, oy } = this.view;
    const ik = 1 / vk;
    const op = this.optics;
    const H = world.height;
    const LEVELS = 6;
    const level = (wx: number) => {
      const fy = world.floorAt(wx);
      const v = op.at(op.floor, wx) * Math.exp(-fy / (0.7 * H)) * 1.7 * day;
      return v < 0.06 ? -1 : Math.min(LEVELS - 1, Math.floor(v * LEVELS));
    };
    ctx.globalCompositeOperation = "lighter";
    if (this.hdPx) {
      // Runs of equal level as thin bright bands lying on the seabed.
      const P = this.hdPx;
      const thick = Math.max(2, P * 2);
      for (let q = 0; q < LEVELS; q++) {
        ctx.fillStyle = `rgba(150,220,255,${(0.06 + 0.07 * q).toFixed(3)})`;
        let start = -1;
        let sy = 0;
        for (let x = 0; x <= W + P; x += P) {
          const wx = (x + P / 2 - ox) * ik;
          const on = x <= W && level(wx) === q;
          if (on && start < 0) {
            start = x;
            sy = world.floorAt(wx) * vk + oy;
          }
          if (!on && start >= 0) {
            ctx.fillRect(start, sy - 1, x - start, thick);
            start = -1;
          }
        }
      }
    } else {
      // A light glyph on the seabed's top row.
      const cols = Math.ceil(W / cw);
      const lv = new Int8Array(cols);
      const ys = new Float32Array(cols);
      for (let c = 0; c < cols; c++) {
        const x = c * cw + cw / 2;
        const wx = (x - ox) * ik;
        lv[c] = level(wx);
        ys[c] = (Math.floor((world.floorAt(wx) * vk + oy) / ch) + 0.5) * ch;
      }
      for (let q = 0; q < LEVELS; q++) {
        ctx.fillStyle = `rgba(150,225,255,${(0.16 + 0.12 * q).toFixed(3)})`;
        const glyph = q < 2 ? "." : q < 4 ? "-" : "~";
        for (let c = 0; c < cols; c++) if (lv[c] === q) ctx.fillText(glyph, c * cw + cw / 2, ys[c] + 1);
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }

  /** The sky band down to the surface line (drawn over the water's top where troughs dip). */
  private paintSky(world: World) {
    const { ctx, width: W, band } = this;
    if (band <= 0) return;
    const sf = world.surface;
    const n = world.night;
    const m = (a: number, b: number) => Math.round(a + (b - a) * n);
    const hY = this.surfaceY(world);
    const g = ctx.createLinearGradient(0, 0, 0, this.view.oy);
    // Hazy daylight sky, brightest at the horizon; a deep blue-black by night.
    g.addColorStop(0, `rgb(${m(96, 5)},${m(136, 9)},${m(168, 20)})`);
    g.addColorStop(1, `rgb(${m(160, 12)},${m(196, 20)},${m(214, 40)})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    const step = sf.spacing;
    for (let x = Math.ceil(W / step) * step; x >= 0; x -= step) ctx.lineTo(x, hY(x));
    ctx.closePath();
    ctx.fill();
  }

  /** The surface line's screen y at screen x (sets the view to the focal plane). */
  private surfaceY(world: World) {
    this.viewSet(1);
    const { k: vk, ox, oy } = this.view;
    const ik = 1 / vk;
    const sf = world.surface;
    return (x: number) => sf.heightAt((x - ox) * ik) * vk + oy;
  }

  /**
   * The surface line, drawn after the animals. ASCII: one glyph per column picked by where the
   * line sits within its cell row and by slope, with a faint underside row; HD: a bright line and
   * a soft underside glow.
   */
  private drawSurface(world: World) {
    const { ctx, width: W, band, cw, ch } = this;
    if (band <= 0) return;
    const sf = world.surface;
    const n = world.night;
    const hY = this.surfaceY(world);
    const { ox, oy } = this.view;
    const ik = 1 / this.view.k;
    const lr = Math.round(205 - 150 * n);
    const lg = Math.round(238 - 170 * n);
    const lb = Math.round(255 - 150 * n);
    if (this.hdPx) {
      const step = sf.spacing;
      // Underside glow: light coming through the surface.
      const gl = ctx.createLinearGradient(0, oy - 8, 0, oy + 18);
      gl.addColorStop(0, `rgba(${lr},${lg},${lb},${(0.22 * (1 - 0.6 * n)).toFixed(3)})`);
      gl.addColorStop(1, `rgba(${lr},${lg},${lb},0)`);
      ctx.fillStyle = gl;
      ctx.beginPath();
      ctx.moveTo(0, hY(0));
      for (let x = step; x <= W + step; x += step) ctx.lineTo(x, hY(x));
      for (let x = Math.ceil(W / step) * step; x >= 0; x -= step) ctx.lineTo(x, hY(x) + 14);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = `rgba(${lr},${lg},${lb},${(0.8 - 0.35 * n).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, hY(0));
      for (let x = step; x <= W + step; x += step) ctx.lineTo(x, hY(x));
      ctx.stroke();
      return;
    }
    ctx.font = this.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cols = Math.ceil(W / cw);
    // Glyph and brightness per column, then drawn in a few alpha buckets.
    const glyphs: string[] = new Array(cols);
    const ys = new Float32Array(cols);
    const lvl = new Uint8Array(cols);
    for (let c = 0; c < cols; c++) {
      const x = c * cw + cw / 2;
      const wx = (x - ox) * ik;
      const y = hY(x);
      const r = Math.floor(y / ch);
      const frac = y / ch - r;
      const slope = (sf.slopeAt(wx) * cw) / ch;
      const foam = Math.abs(sf.speedAt(wx)) > 55;
      glyphs[c] = Math.abs(slope) > 0.6 ? (slope < 0 ? "/" : "\\") : foam ? "*" : frac < 0.33 ? "\"" : frac < 0.66 ? "~" : "_";
      ys[c] = r * ch + ch / 2;
      // Crests (curving down) catch more light.
      const curv = hY(x - cw) + hY(x + cw) - 2 * y;
      lvl[c] = curv < -0.3 ? 3 : curv < 0.3 ? 2 : 1;
      if (foam) lvl[c] = 3;
    }
    const dim = 1 - 0.45 * n;
    for (let q = 1; q <= 3; q++) {
      ctx.fillStyle = `rgba(${lr},${lg},${lb},${((0.45 + 0.17 * q) * dim).toFixed(3)})`;
      for (let c = 0; c < cols; c++) if (lvl[c] === q) ctx.fillText(glyphs[c], c * cw + cw / 2, ys[c] + 1);
    }
    // The underside of the surface: a faint row of light just below the line.
    ctx.fillStyle = `rgba(${lr},${lg},${lb},${(0.16 * dim).toFixed(3)})`;
    for (let c = 0; c < cols; c++) {
      const x = c * cw + cw / 2;
      ctx.fillText(Math.abs(sf.slopeAt((x - ox) * ik)) > 0.15 ? ":" : lvl[c] === 3 ? "-" : ".", x, ys[c] + ch + 1);
    }
  }

  private paintFloor(world: World) {
    const g = this.floor.getContext("2d");
    if (!g) return;
    const { width: W, height: H, dpr, cw, ch, cols, rows } = this;
    this.viewSet(1);
    const { k: vk, ox, oy } = this.view;
    const ik = 1 / vk;
    // Screen x → world x, and the seabed's height there → screen y.
    const floorY = (x: number) => world.floorAt((x - ox) * ik) * vk + oy;
    const baseY = (x: number) => world.baseAt((x - ox) * ik) * vk + oy;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.floor.width, this.floor.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W + 4; x += 4) g.lineTo(x, floorY(x));
    g.lineTo(W, H);
    g.closePath();
    const grad = g.createLinearGradient(0, H * 0.75, 0, H);
    grad.addColorStop(0, "rgb(14,16,20)");
    grad.addColorStop(1, "rgb(4,5,7)");
    g.fillStyle = grad;
    g.fill();
    if (this.hdPx) {
      this.paintFloorHd(world, g);
      this.paintDens(world, g);
      return;
    }

    g.font = this.cw <= 4 ? this.spriteFont : this.font;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const floorStep = this.cw <= 4 ? 2 : 1;
    // In the ocean the speckle is keyed to whole world cells, so it pans with the seabed.
    const ocean = world.mode === "ocean";
    const hc = ocean ? Math.round(-ox / cw) : 0;
    const hr = ocean ? Math.round(-oy / ch) : 0;
    for (let c = 0; c < cols; c += floorStep) {
      const x = (c + 0.5) * cw;
      const fy = floorY(x);
      const sand = baseY(x);
      const r0 = Math.floor(fy / ch);
      const slope = floorY(x + cw) - floorY(x - cw);
      for (let r = r0; r < rows; r += floorStep) {
        const y = (r + 0.5) * ch;
        const rock = y < sand - 4;
        const h = hash3(c + hc, r + hr, 77);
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
    this.paintDens(world, g);
  }

  /** The moray's den: a dark hole in the rock. */
  private paintDens(world: World, g: CanvasRenderingContext2D) {
    const { cw, ch } = this;
    this.viewSet(1);
    for (const c of world.creatures) {
      if (c.kind !== "moray") continue;
      const p = this.toScreen(c.homeX, c.homeY - 4, this.pt);
      g.fillStyle = "rgb(2,2,4)";
      g.beginPath();
      g.ellipse(p.x, p.y, cw * 1.6, ch * 0.9, 0, 0, Math.PI * 2);
      g.fill();
    }
  }

  /** Marine snow by layer (far → near; the near layer is drawn over the animals), and the rest. */
  private drawParticles(world: World, front: boolean) {
    const { ctx } = this;
    const dim = 1 - 0.4 * world.night;
    const ps = world.particles;
    // Snow: batched by layer and 4 alpha steps instead of a colour string per flake.
    // Without the depth effects everything stays behind the animals, as before.
    const layers = front ? (this.fogOn ? SNOW_LAYERS.slice(2) : []) : this.fogOn ? SNOW_LAYERS.slice(0, 2) : SNOW_LAYERS;
    // The ocean is wider than the view: flakes off screen are skipped.
    const cull = world.mode === "ocean";
    const { width: SW, height: SH } = this;
    for (const L of layers) {
      this.viewSet(L.z);
      const { k: vk, ox, oy } = this.view;
      for (let q = 0; q < 4; q++) {
        const lo = q / 4;
        const hi = lo + 0.25;
        ctx.fillStyle = `rgba(200,225,255,${(L.a * (lo + 0.125) * 1.6 * dim).toFixed(3)})`;
        for (let n = 0; n < ps.length; n++) {
          const p = ps[n];
          if (p.kind !== 0 || (p.z ?? 1) !== L.z || p.life < lo || p.life >= hi) continue;
          const sx = p.x * vk + ox;
          const sy = p.y * vk + oy;
          if (cull && (sx < -4 || sx > SW + 4 || sy < -4 || sy > SH + 4)) continue;
          ctx.fillRect(sx, sy, L.size, L.size);
        }
      }
    }
    if (front) return this.drawSpray(world);
    this.viewSet(1);
    let { k: vk, ox, oy } = this.view;
    const layered = this.cam.perspective;
    for (const p of ps) {
      if (layered && p.kind !== 0) ({ k: vk, ox, oy } = this.cam.affine(p.z ?? 1, this.view));
      if (p.kind === 1) {
        ctx.strokeStyle = "rgba(190,235,255,0.6)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x * vk + ox, p.y * vk + oy, (1.5 + p.life * 2.5) * vk, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 2) {
        ctx.fillStyle = "rgba(255,170,90,0.85)";
        ctx.fillRect((p.x - 1) * vk + ox, (p.y - 1) * vk + oy, 2.5 * vk, 2.5 * vk);
      }
    }
  }

  /**
   * Spray from leaps and whales' blows, over the animals and the surface line. ASCII: a glyph
   * per drop (rising ' , falling .) and soft : . for the mist; HD: small dots. Batched by alpha.
   */
  private drawSpray(world: World) {
    const { ctx } = this;
    const ps = world.particles;
    let any = false;
    for (const p of ps) if (p.kind === 3 || p.kind === 4) any = true;
    if (!any) return;
    this.viewSet(1);
    let { k: vk, ox, oy } = this.view;
    const layered = this.cam.perspective;
    const glyphs = !this.hdPx;
    const dim = 1 - 0.45 * world.night;
    if (glyphs) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
    }
    for (let q = 0; q < 4; q++) {
      const lo = q / 4;
      const hi = lo + 0.25;
      // Drops: bright and short-lived.
      ctx.fillStyle = `rgba(225,242,255,${((0.45 + 0.5 * (lo + 0.125)) * dim).toFixed(3)})`;
      for (const p of ps) {
        if (p.kind !== 3 || p.life < lo || p.life >= hi) continue;
        if (layered) ({ k: vk, ox, oy } = this.cam.affine(p.z ?? 1, this.view));
        const x = p.x * vk + ox;
        const y = p.y * vk + oy;
        if (glyphs) ctx.fillText(p.v < 0 ? "'" : ".", x, y);
        else ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
      }
      // Blow: soft mist that thins as it spreads.
      ctx.fillStyle = `rgba(215,232,245,${(0.5 * (lo + 0.125) * dim).toFixed(3)})`;
      for (const p of ps) {
        if (p.kind !== 4 || p.life < lo || p.life >= hi) continue;
        if (layered) ({ k: vk, ox, oy } = this.cam.affine(p.z ?? 1, this.view));
        const x = p.x * vk + ox;
        const y = p.y * vk + oy;
        if (glyphs) ctx.fillText(p.life > 0.6 ? ":" : ".", x, y);
        else {
          const r = 1 + (1 - p.life) * 2;
          ctx.fillRect(x - r, y - r, r * 2, r * 2);
        }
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
    if (this.hdPx) return this.drawKelpHd(world);
    const { ctx, cw, ch, pt: p, pt2: q } = this;
    const alpha = (0.85 - 0.3 * world.night).toFixed(2);
    this.viewSet(1);
    const vk = this.view.k;
    for (const k of world.kelp) {
      // One glyph per row it spans on screen.
      const steps = Math.max(2, Math.ceil((k.h * vk) / (ch * 0.9)));
      for (let j = 0; j <= steps; j++) {
        this.toScreen(world.kelpPoint(k, j / steps, p).x, p.y, p);
        this.toScreen(world.kelpPoint(k, Math.min(1, (j + 1) / steps), q).x, q.y, q);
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
      this.viewSet(f.depth);
      this.toScreen(f.x, f.y, this.pt);
      const i = this.cellIndex(this.pt.x, this.pt.y);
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
      const fy = ((i / cols) | 0) * ch + ch / 2;
      let col = `rgba(${r},${g},${b},`;
      if (this.fogOn && !sp.glow) {
        // Fade into the water with distance; far fish read only as specks.
        this.fogSet(fishFogZ(clamp((f.depth - 0.55) / 0.45, 0, 1), false));
        col = this.fogRgb(r, g, b, fy).replace("rgb(", "rgba(").replace(")", ",");
      }
      ctx.fillStyle = `${col}${clamp(v, 0.1, 1).toFixed(2)})`;
      // Far fish are specks, middle ones small dashes, only near ones show their species glyph.
      const zn = (f.depth - 0.55) / 0.45;
      const glyph = !this.fogOn || cw < 5 || sp.glow ? sp.glyph : zn < 0.35 ? "." : zn < 0.7 ? "-" : sp.glyph;
      ctx.fillText(glyph, (i % cols) * cw + cw / 2, fy + 1);
    }
  }

  private drawCreatures(world: World, t: number) {
    const { ctx, cols, cw, ch, cFlag, cShade, cKey, cOwner, cChar } = this;
    const night = world.night;
    const gap = cw <= 4 ? 0 : cw === 5 ? 0.5 : 1;
    const drawGlyphs = cw >= 5;
    let usingSpriteFont = cw <= 4;
    if (!usingSpriteFont) ctx.font = this.font;
    let fogC: Creature | null = null;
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
      const dim = (this.fogOn ? 1 : 0.55 + 0.45 * c.depth) * (1 - 0.3 * night) * (1 - 0.82 * c.camo) * lit;
      const [tr, tg, tb] = def.tint;
      const glowRgb = def.glow?.[c.slot % def.glow.length];
      if (c !== fogC) {
        fogC = c;
        this.fogSet(c.depth);
      }
      const fc = (r: number, g: number, b: number) => this.fogRgb(r, g, b, cy);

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
          ctx.fillStyle = fc(r * k, g * k, b * k);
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
        ctx.fillStyle = fc(tr * kb, tg * kb, tb * kb);
        ctx.fillRect(x + gap, y + gap, cw - gap, ch - gap);
        if (drawGlyphs) {
          ctx.fillStyle = roll < 0.05 ? ACCENTS[key % ACCENTS.length] : fc(tr * k, tg * k, tb * k);
          // 方向字形比随机点状字形更醒目：墨色略提亮
          if (dirGlyph && roll >= 0.05) ctx.fillStyle = fc(tr * k * 1.25, tg * k * 1.25, tb * k * 1.25);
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
        block = fc(pr * k, pg * k, pb * k);
        ink = fc(pr * k * 0.55, pg * k * 0.55, pb * k * 0.55);
        glyph = PALE_GLYPHS[(key >>> 8) % PALE_GLYPHS.length];
      } else if (flag === F_MARK) {
        const k = (0.14 + shade * 0.12) * dim;
        block = fc(tr * k, tg * k, tb * k);
        ink = fc(tr * k * 2.2, tg * k * 2.2, tb * k * 2.2);
        glyph = MARK_GLYPHS[(key >>> 8) % MARK_GLYPHS.length];
      } else {
        const fin = flag === F_FIN;
        const grain = drawGlyphs ? 1 : 0.92 + ((key & 15) / 15) * 0.14;
        const k = (fin ? 0.18 + 0.6 * shade : 0.22 + 0.78 * shade) * dim * grain;
        block = roll < 0.025 && !drawGlyphs ? ACCENTS[key % ACCENTS.length] : fc(tr * k, tg * k, tb * k);
        ink = roll < 0.05 ? ACCENTS[key % ACCENTS.length] : fc(tr * k * 0.32, tg * k * 0.32, tb * k * 0.32);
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
    this.viewSet(1);
    ctx.transform(this.view.k, 0, 0, this.view.k, this.view.ox, this.view.oy);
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
      this.viewSet(1);
      this.toScreen(p.x, p.y, s);
    } else if (this.spotAuto) {
      s.x = this.width * (0.5 + 0.3 * Math.sin(t * 0.13));
      s.y = this.band + (this.height - this.band) * (0.45 + 0.2 * Math.sin(t * 0.21 + 1));
    } else {
      return;
    }
    s.radius = Math.max(60, Math.min(this.width, this.height - this.band) * 0.26);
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
    // (drawn under the identity transform set by render())
    ctx.restore();
  }

  // ── currents ────────────────────────────────────────────────────────

  /**
   * 流线平流洋流：几条水平泳道上按等距相位排布的标点粒子，各自保持固定字形平稳漂移、
   * 出界回绕；指针附近产生垂直绕流偏转，探照灯光圈内提亮。每帧约 100–160 个字符。
   */
  private drawCurrents(world: World, t: number) {
    const { ctx, cw, ch } = this;
    const W = world.width;
    const H = world.height;
    this.viewSet(1);
    const { k: vk, ox, oy } = this.view;
    const drawGlyphs = cw >= 5 && !this.hdPx;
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
        x = x * vk + ox;
        y = y * vk + oy;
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
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, this.band * this.dpr);
      // Just under the surface, in the water (the sky band is too bright behind light text).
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

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawMinimap(world);
    if (!this.showHoverLabel || !world.pointer.active) return;
    this.viewSet(1);
    const p = this.toScreen(world.pointer.x, world.pointer.y, this.pt);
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
