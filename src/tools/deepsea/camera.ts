/**
 * The camera between the world (scene pixels, spx) and the screen (CSS px).
 *
 * The character grid stays fixed on the screen; the camera only decides where each world point
 * lands on it, so every frame is rasterised afresh from world coordinates. For a layer at depth z
 * (1 = the focal plane, the main seabed) the mapping is a uniform scale plus an offset:
 *
 *   screen = world · k(z) + (ox(z), oy(z)),   k(z) = zoom · s(z)
 *
 * In the one-screen "tank" the camera is the identity (k = 1, offsets exactly 0), so the tank
 * draws exactly what it drew before the camera existed.
 */

export type WorldMode = "tank" | "ocean";

/** Reference length for body sizes in ocean mode (sizes no longer follow the window). */
export const M_REF = 1080;

/**
 * The explorable ocean (?world=ocean), first version: a flat-bottomed strip four screens wide,
 * one screen deep, seeded once and simulated in full. Depth zones come in a later stage.
 */
export const OCEAN_SCREENS = 4;
export const OCEAN_W = 1920 * OCEAN_SCREENS;
export const OCEAN_H = 1000;

/** Pinhole distances in units of the slice range: s(1) = 1, s(0) ≈ 0.55. */
export const D_EYE = 1.2;
export const D_RANGE = 1;

/** Perspective scale of a layer at depth z (1 = focal plane; > 1 is in front of it). */
export const layerScale = (z: number) => D_EYE / (D_EYE + (1 - z) * D_RANGE);

/** screen = world · k + (ox, oy) */
export interface Affine {
  k: number;
  ox: number;
  oy: number;
}

export class Camera {
  /** World point at the centre of the view. */
  x = 0;
  y = 0;
  zoom = 1;
  /** View size in CSS px (the water area below the sky band). */
  viewW = 0;
  viewH = 0;
  /** Off in the tank: every layer shares one scale. */
  perspective = false;
  /** Bumps whenever the mapping changes, so cached layers know to repaint. */
  version = 0;

  /** Identity: world = screen over a view of this size. */
  reset(viewW: number, viewH: number) {
    this.viewW = viewW;
    this.viewH = viewH;
    this.x = viewW / 2;
    this.y = viewH / 2;
    this.zoom = 1;
    this.version++;
  }

  scaleAt(z: number) {
    return this.perspective ? this.zoom * layerScale(z) : this.zoom;
  }

  /** The mapping for depth z, written into `out`. */
  affine(z: number, out: Affine) {
    const k = this.scaleAt(z);
    out.k = k;
    out.ox = this.viewW / 2 - this.x * k;
    out.oy = this.viewH / 2 - this.y * k;
    return out;
  }

  project(x: number, y: number, z: number, out: { x: number; y: number }) {
    const k = this.scaleAt(z);
    out.x = x * k + (this.viewW / 2 - this.x * k);
    out.y = y * k + (this.viewH / 2 - this.y * k);
    return out;
  }

  unproject(sx: number, sy: number, z: number, out: { x: number; y: number }) {
    const k = this.scaleAt(z);
    out.x = (sx - (this.viewW / 2 - this.x * k)) / k;
    out.y = (sy - (this.viewH / 2 - this.y * k)) / k;
    return out;
  }
}
