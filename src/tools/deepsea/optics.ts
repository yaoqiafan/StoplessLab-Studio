/**
 * Light through the rippling surface (side view), the 1D version of the webgl-water caustics idea:
 * every surface node sends one sunbeam down, refracted by the local slope (Snell, n = 1.33); where
 * the beams crowd together the water is bright. Two depth slices are traced: mid-water (it places
 * the sun shafts) and the seabed (it draws the caustic streaks).
 *
 * Real caustics only show in a few metres of water, so the deviation is exaggerated (GAIN) and the
 * seabed streaks fade with depth. Everything is in world x, so the light stays put when a camera pans.
 */
import { clamp } from "./math";
import type { SurfaceSim } from "./surface";

/** Bin width (world px). */
const BIN = 4;
/** Sun angle from vertical, in air (rad); refracted it slants like the old shafts did (≈ 0.32). */
const SUN = 0.42;
const ETA = 1 / 1.33;
/** Exaggeration of the slope-driven deviation (the mean slant stays physical). */
export const GAIN = 8;
/**
 * Half-width (px) of the slope stencil: it filters out the shortest swell, which would otherwise
 * lay a streak every 90 px; what is left gives a handful of streaks per screen width.
 */
const SPAN = 36;
/** Beam density (× mean) where light starts to show, and where it is full. */
const LO = 1.3;
const HI = 2.6;
/** Deviation grows with depth only down to this fraction of the water height. */
const D_VIS = 0.45;
/** Depth of the mid-water slice (fraction of the water height). */
const MID = 0.3;
/** Time smoothing of the densities (s): longer smears, shorter flickers. */
const TAU_I = 0.1;
/** Shaft anchors ease toward their peak over this time (s), so they never jump. */
const TAU_ANCHOR = 1;
const MAX_SHAFTS = 6;

/** Refracted slant (dx per unit depth) of a sunbeam through a surface of slope h' (down positive). */
function refractSlant(slope: number) {
  // Upward normal of z = −h(x) is (h', 1)/|·|; the beam comes down at SUN toward +x.
  const nl = 1 / Math.sqrt(1 + slope * slope);
  const nx = slope * nl;
  const nz = nl;
  const dx = Math.sin(SUN);
  const dz = -Math.cos(SUN);
  const cosi = -(nx * dx + nz * dz);
  const k = 1 - ETA * ETA * (1 - cosi * cosi);
  if (k <= 0) return Math.tan(SUN);
  const m = ETA * cosi - Math.sqrt(k);
  const tx = ETA * dx + m * nx;
  const tz = ETA * dz + m * nz;
  return tx / -tz;
}

/** Slant of a beam under a flat surface. */
export const SLANT0 = refractSlant(0);

export interface Shaft {
  x: number;
  /** 0 … 1: grows in when a peak appears, fades out when it is gone. */
  a: number;
  /** Peak strength it follows (0 … 1). */
  s: number;
  /** Still matched to a peak this frame. */
  live: boolean;
}

export class Optics {
  /** Smoothed caustic intensity (0 … 1) per bin at mid-water and on the seabed. */
  mid = new Float32Array(0);
  floor = new Float32Array(0);
  shafts: Shaft[] = [];
  /** Most shafts at once (the ocean, being several screens wide, raises it). */
  maxShafts = MAX_SHAFTS;
  private rawMid = new Float32Array(0);
  private rawFloor = new Float32Array(0);
  private tmp = new Float32Array(0);
  private width = 0;
  private fresh = true;

  get bin() {
    return BIN;
  }

  private ensure(width: number) {
    const n = Math.max(3, Math.ceil(width / BIN) + 1);
    if (n === this.mid.length && width === this.width) return;
    this.width = width;
    this.mid = new Float32Array(n);
    this.floor = new Float32Array(n);
    this.rawMid = new Float32Array(n);
    this.rawFloor = new Float32Array(n);
    this.tmp = new Float32Array(n);
    this.shafts = [];
    this.fresh = true;
  }

  /** Light intensity (0 … 1) at world x, mid-water or seabed. */
  at(row: Float32Array, x: number) {
    const f = clamp(x / BIN, 0, row.length - 1.001);
    const i = f | 0;
    return row[i] + (row[i + 1] - row[i]) * (f - i);
  }

  /**
   * Trace the beams for this frame. `floorAt` gives the seabed depth at world x (px below the
   * surface), `height` the water height, `dt` the time since the last frame (0 when paused).
   */
  update(sf: SurfaceSim, floorAt: (x: number) => number, width: number, height: number, dt: number) {
    this.ensure(width);
    const n = this.mid.length;
    const rm = this.rawMid;
    const rf = this.rawFloor;
    rm.fill(0);
    rf.fill(0);
    const dVis = D_VIS * height;
    const dMid = Math.min(MID * height, dVis);
    // Beams start beyond both ends (the surface is level there), so the edges get their share.
    const spacing = sf.spacing;
    const margin = dVis * (Math.abs(SLANT0) + 0.6);
    let count = 0;
    for (let x = -margin; x <= width + margin; x += spacing) {
      const slope = (sf.heightAt(x + SPAN) - sf.heightAt(x - SPAN)) / (2 * SPAN);
      const dev = refractSlant(slope) - SLANT0;
      this.splat(rm, (x + dMid * (SLANT0 + GAIN * dev)) / BIN, n);
      const d = Math.min(Math.max(0, floorAt(x)), dVis);
      this.splat(rf, (x + d * (SLANT0 + GAIN * dev)) / BIN, n);
      count++;
    }
    // Normalise to the mean beams per bin, blur, then ease toward it.
    const mean = (count * spacing) / (width + 2 * margin) / (spacing / BIN);
    const inv = 1 / Math.max(1e-6, mean);
    const first = this.fresh;
    this.fresh = false;
    const k = first ? 1 : dt > 0 ? 1 - Math.exp(-dt / TAU_I) : 0;
    this.ease(rm, this.mid, inv, k);
    this.ease(rf, this.floor, inv, k);
    // The first frame places the shafts at once; afterwards they ease along.
    if (k > 0) this.trackShafts(first ? 10 : dt);
  }

  private splat(row: Float32Array, f: number, n: number) {
    if (f < 0 || f >= n - 1) return;
    const i = f | 0;
    const w = f - i;
    row[i] += 1 - w;
    row[i + 1] += w;
  }

  private ease(raw: Float32Array, out: Float32Array, inv: number, k: number) {
    const n = raw.length;
    const t = this.tmp;
    for (let i = 0; i < n; i++) {
      const a = raw[i > 0 ? i - 1 : 0];
      const b = raw[i];
      const c = raw[i < n - 1 ? i + 1 : n - 1];
      const d = (a + 2 * b + c) * 0.25 * inv;
      // Only where beams crowd together does it read as light.
      const v = clamp((d - LO) / (HI - LO), 0, 1);
      t[i] = v * Math.sqrt(v);
    }
    for (let i = 0; i < n; i++) out[i] += (t[i] - out[i]) * k;
  }

  /** Up to six shafts follow the broad maxima of the mid-water light. */
  private trackShafts(dt: number) {
    const row = this.mid;
    const n = row.length;
    // Broad maxima: average over ±60 px, then local peaks at least 140 px apart.
    const R = Math.max(1, Math.round(60 / BIN));
    const t = this.tmp;
    let run = 0;
    for (let i = -R; i < n; i++) {
      if (i + R < n) run += row[i + R];
      if (i - R - 1 >= 0) run -= row[i - R - 1];
      if (i >= 0) t[i] = run / (2 * R + 1);
    }
    const peaks: { x: number; s: number }[] = [];
    const gap = Math.round(140 / BIN);
    for (let i = 1; i < n - 1; i++) {
      const v = t[i];
      if (v < 0.02 || v < t[i - 1] || v < t[i + 1]) continue;
      let best = true;
      for (let j = Math.max(0, i - gap); j <= Math.min(n - 1, i + gap); j++) {
        if (t[j] > v || (t[j] === v && j < i)) {
          best = false;
          break;
        }
      }
      if (best) peaks.push({ x: i * BIN, s: Math.min(1, v * 4) });
    }
    peaks.sort((a, b) => b.s - a.s);
    peaks.length = Math.min(peaks.length, this.maxShafts);

    const ka = 1 - Math.exp(-dt / TAU_ANCHOR);
    const fade = 1 - Math.exp(-dt / 0.6);
    for (const s of this.shafts) s.live = false;
    for (const p of peaks) {
      let best: Shaft | null = null;
      let bestD = 90;
      for (const s of this.shafts) {
        const d = Math.abs(s.x - p.x);
        if (!s.live && d < bestD) {
          bestD = d;
          best = s;
        }
      }
      if (best) {
        best.live = true;
        // Eased, and never faster than 30 px/s, so a shaft drifts instead of jumping.
        const step = (p.x - best.x) * ka;
        const cap = 30 * dt;
        best.x += step > cap ? cap : step < -cap ? -cap : step;
        best.s += (p.s - best.s) * ka;
      } else if (this.shafts.length < this.maxShafts + 3) {
        this.shafts.push({ x: p.x, a: 0, s: p.s, live: true });
      }
    }
    for (const s of this.shafts) s.a += ((s.live ? 1 : 0) - s.a) * fade;
    this.shafts = this.shafts.filter((s) => s.live || s.a > 0.02);
  }
}
