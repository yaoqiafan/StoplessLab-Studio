/**
 * Moves the ocean camera: wheel and pinch zoom anchored under the pointer, drag with inertia and
 * a rubber band at the edges, keys, and a home view. Only used in ocean mode; the tank's camera
 * never moves.
 */
import { Camera } from "./camera";
import { clamp } from "./math";

/** Closest-in zoom-out without the panorama; with it, the view goes out until the whole ocean fits. */
export const ZOOM_MIN = 0.5;
/** Never further out than this, however wide the ocean. */
const ZOOM_FLOOR = 0.05;
export const ZOOM_MAX = 2;
/** Time constants (s): zoom easing, glide after a drag, spring back from an edge. */
const TAU_ZOOM = 0.12;
const TAU_GLIDE = 0.325;
const TAU_SPRING = 0.2;
/** Dragging past an edge moves the view this much of the pointer's travel. */
const OVERDRAG = 0.35;

export interface Extent {
  /** World width (spx). */
  width: number;
  /** Highest world y the view may show (above the water, negative). */
  top: number;
  /** Lowest world y the view may show. */
  bottom: number;
  /** Seabed height at world x; with it the view goes no lower than `below` px under the seabed in view. */
  floorAt?: (x: number) => number;
  /** How much seabed may show under the deepest floor in view (world px). */
  below?: number;
}

/** Default for Extent.below: a thin strip of seabed at the bottom of the view. */
export const SEABED_SHOW = 80;
/** Zoom the home view may use to fit water and a thin seabed into the window. */
const HOME_ZOOM_MAX = 1.6;

export class CameraRig {
  zoomGoal = 1;
  /** Glide velocity in world px per second. */
  vx = 0;
  vy = 0;
  /** No easing or gliding (prefers-reduced-motion). */
  reduced = false;
  dragging = false;
  /** Arrow / WASD keys held: -1, 0 or 1 per axis; zoom keys: -1, 0 or 1. */
  keyX = 0;
  keyY = 0;
  keyZoom = 0;
  /** Panorama: zooming out goes on until the whole ocean is in view. */
  panorama = true;
  private anchor: { wx: number; wy: number; sx: number; sy: number } | null = null;
  private ext: Extent = { width: 1, top: 0, bottom: 1 };

  constructor(readonly cam: Camera) {}

  setExtent(ext: Extent) {
    this.ext = ext;
  }

  /** How far out the view may zoom: to fit the whole width with the panorama, else ZOOM_MIN. */
  get zoomMin() {
    if (!this.panorama) return ZOOM_MIN;
    return clamp(this.cam.viewW / Math.max(1, this.ext.width), ZOOM_FLOOR, ZOOM_MIN);
  }

  setPanorama(on: boolean) {
    this.panorama = on;
    if (this.zoomGoal < this.zoomMin) {
      this.zoomGoal = this.zoomMin;
      this.anchor = null;
    }
  }

  /** Zoom out to the whole ocean, or back to zoom 1 if already out there; centred on the view. */
  overview() {
    const c = this.cam;
    const out = this.zoomGoal > this.zoomMin * 1.05;
    this.zoomAt(c.viewW / 2, c.viewH / 2, (out ? this.zoomMin : 1) / this.zoomGoal);
  }

  /** Glide so the view centre ends at world x (the glide's decay carries it exactly there). */
  /** Follow a moving point: the view centre eases toward it (call before step()). */
  track(x: number, y: number, dt: number) {
    const c = this.cam;
    this.anchor = null;
    this.vx = this.vy = 0;
    const k = this.reduced || dt <= 0 ? 1 : 1 - Math.exp(-dt / 0.45);
    c.x += (x - c.x) * k;
    c.y += (y - c.y) * k;
  }

  glideTo(x: number) {
    this.anchor = null;
    // (+ half a frame: the glide is stepped, not integrated exactly)
    this.vx = (x - this.cam.x) / (TAU_GLIDE + 0.008);
    if (this.reduced) {
      this.cam.x = x;
      this.vx = 0;
      this.clampHard();
      this.cam.version++;
    }
  }

  /** The view that opens the ocean: zoom 1, mid-world, the surface just under the top edge. */
  home(band: number, xFrac = 0.5) {
    const c = this.cam;
    c.x = this.ext.width * xFrac;
    // Zoom in just enough that the surface is at the top and only a thin strip of seabed at the
    // bottom: (viewH − band) / z = deepest floor + below.
    let z = 1;
    if (this.ext.floorAt) {
      c.zoom = 1;
      const f = this.deepestFloor(c.x, c.viewW / 2);
      z = clamp((c.viewH - band) / Math.max(1, f + (this.ext.below ?? SEABED_SHOW)), 1, HOME_ZOOM_MAX);
    }
    c.zoom = this.zoomGoal = z;
    c.y = (c.viewH / 2 - band) / z;
    this.vx = this.vy = 0;
    this.anchor = null;
    this.clampHard();
    c.version++;
  }

  /** The window changed size: keep the centre and zoom, and stay in bounds. */
  resizeView(viewW: number, viewH: number) {
    const c = this.cam;
    c.viewW = viewW;
    c.viewH = viewH;
    if (this.zoomGoal < this.zoomMin) c.zoom = this.zoomGoal = this.zoomMin;
    this.clampHard();
    c.version++;
  }

  /** A wheel step at screen point (sx, sy). `dy` in px; ctrl = a trackpad pinch. */
  wheel(sx: number, sy: number, dy: number, ctrl: boolean) {
    const k = ctrl ? 0.01 : 0.0015;
    this.zoomAt(sx, sy, Math.exp(-dy * k));
  }

  /** Multiply the zoom goal by `factor`, keeping the world point under (sx, sy) in place. */
  zoomAt(sx: number, sy: number, factor: number) {
    const c = this.cam;
    this.zoomGoal = clamp(this.zoomGoal * factor, this.zoomMin, ZOOM_MAX);
    const p = c.unproject(sx, sy, 1, { x: 0, y: 0 });
    this.anchor = { wx: p.x, wy: p.y, sx, sy };
    if (this.reduced) this.step(0);
  }

  /** Pinch: set the zoom directly (no easing) around (sx, sy). */
  pinchTo(sx: number, sy: number, zoom: number) {
    const c = this.cam;
    const p = c.unproject(sx, sy, 1, { x: 0, y: 0 });
    c.zoom = this.zoomGoal = clamp(zoom, this.zoomMin, ZOOM_MAX);
    c.x = p.x - (sx - c.viewW / 2) / c.zoom;
    c.y = p.y - (sy - c.viewH / 2) / c.zoom;
    this.anchor = null;
    c.version++;
  }

  beginDrag() {
    this.dragging = true;
    this.vx = this.vy = 0;
    this.anchor = null;
  }

  /** The pointer moved by (dx, dy) screen px over `dtMs`. */
  dragBy(dx: number, dy: number, dtMs: number) {
    const c = this.cam;
    let mx = -dx / c.zoom;
    let my = -dy / c.zoom;
    // Past an edge the view follows only part of the pointer's travel.
    const [x0, x1, y0, y1] = this.limits();
    if ((c.x < x0 && mx < 0) || (c.x > x1 && mx > 0)) mx *= OVERDRAG;
    if ((c.y < y0 && my < 0) || (c.y > y1 && my > 0)) my *= OVERDRAG;
    c.x += mx;
    c.y += my;
    const dts = Math.max(1, dtMs) / 1000;
    this.vx += (mx / dts - this.vx) * 0.35;
    this.vy += (my / dts - this.vy) * 0.35;
    c.version++;
  }

  /** Let go. `held` = the pointer rested before release, so the view should not glide. */
  endDrag(held: boolean) {
    this.dragging = false;
    if (held || this.reduced) this.vx = this.vy = 0;
  }

  /** Advance easing, glide, keys and the edge spring. Returns whether the view moved. */
  step(dt: number): boolean {
    const c = this.cam;
    const x = c.x;
    const y = c.y;
    const z = c.zoom;

    // Zoom eases in log space; the anchor stays under the pointer.
    if (this.keyZoom !== 0) {
      this.zoomGoal = clamp(this.zoomGoal * Math.pow(1.6, this.keyZoom * dt), this.zoomMin, ZOOM_MAX);
      this.anchor = null;
      if (this.reduced) c.zoom = this.zoomGoal;
    }
    if (c.zoom !== this.zoomGoal) {
      const lz = Math.log(c.zoom);
      const lg = Math.log(this.zoomGoal);
      const nz = this.reduced || dt <= 0 ? lg : lz + (lg - lz) * (1 - Math.exp(-dt / TAU_ZOOM));
      c.zoom = Math.abs(nz - lg) < 1e-4 ? this.zoomGoal : Math.exp(nz);
      if (this.anchor) {
        c.x = this.anchor.wx - (this.anchor.sx - c.viewW / 2) / c.zoom;
        c.y = this.anchor.wy - (this.anchor.sy - c.viewH / 2) / c.zoom;
      }
    } else this.anchor = null;

    if (!this.dragging) {
      // Keys set a target speed of 0.9 screen widths per second.
      if (this.keyX !== 0 || this.keyY !== 0) {
        const sp = (0.9 * c.viewW) / c.zoom;
        const k = this.reduced ? 1 : 1 - Math.exp(-dt / 0.15);
        this.vx += (this.keyX * sp - this.vx) * k;
        this.vy += (this.keyY * sp - this.vy) * k;
      }
      c.x += this.vx * dt;
      c.y += this.vy * dt;
      if (this.keyX === 0 && this.keyY === 0) {
        const f = this.reduced ? 0 : Math.exp(-dt / TAU_GLIDE);
        this.vx *= f;
        this.vy *= f;
        if (Math.hypot(this.vx, this.vy) * c.zoom < 8) this.vx = this.vy = 0;
      }
      // Gliding into an edge stops; already past one springs back.
      const [x0, x1, y0, y1] = this.limits();
      const spring = this.reduced || dt <= 0 ? 1 : 1 - Math.exp(-dt / TAU_SPRING);
      if (c.x < x0 || c.x > x1) {
        this.vx = 0;
        c.x += (clamp(c.x, x0, x1) - c.x) * spring;
        if (Math.abs(clamp(c.x, x0, x1) - c.x) < 0.05) c.x = clamp(c.x, x0, x1);
      }
      if (c.y < y0 || c.y > y1) {
        this.vy = 0;
        c.y += (clamp(c.y, y0, y1) - c.y) * spring;
        if (Math.abs(clamp(c.y, y0, y1) - c.y) < 0.05) c.y = clamp(c.y, y0, y1);
      }
    }

    const moved = c.x !== x || c.y !== y || c.zoom !== z;
    if (moved) c.version++;
    return moved;
  }

  /** Still easing, gliding or springing back. */
  get busy() {
    const c = this.cam;
    if (c.zoom !== this.zoomGoal || this.vx !== 0 || this.vy !== 0 || this.keyX || this.keyY || this.keyZoom) return true;
    const [x0, x1, y0, y1] = this.limits();
    return c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1;
  }

  /** Range of the view centre at the current zoom: [xMin, xMax, yMin, yMax]. */
  /** Lowest seabed across the world-x span [x − hw, x + hw]. */
  private deepestFloor(x: number, hw: number) {
    const f = this.ext.floorAt!;
    let d = -Infinity;
    for (let i = 0; i <= 16; i++) d = Math.max(d, f(clamp(x - hw + (2 * hw * i) / 16, 0, this.ext.width)));
    return d;
  }

  private limits(): [number, number, number, number] {
    const c = this.cam;
    const { width, top, bottom } = this.ext;
    const hw = c.viewW / (2 * c.zoom);
    const hh = c.viewH / (2 * c.zoom);
    let x0 = hw;
    let x1 = width - hw;
    if (x0 > x1) x0 = x1 = width / 2;
    let y0 = top + hh;
    if (top + 2 * hh >= bottom) {
      // The whole depth fits: centre it.
      const m = (top + bottom) / 2;
      return [x0, x1, m, m];
    }
    // The view rides the terrain: no lower than a thin strip under the seabed it shows.
    const low = this.ext.floorAt ? Math.min(bottom, this.deepestFloor(clamp(c.x, x0, x1), hw) + (this.ext.below ?? SEABED_SHOW)) : bottom;
    let y1 = low - hh;
    if (y1 < y0) y1 = y0; // shallower than the view is tall: keep the surface at the top
    return [x0, x1, y0, y1];
  }

  private clampHard() {
    const c = this.cam;
    const [x0, x1, y0, y1] = this.limits();
    c.x = clamp(c.x, x0, x1);
    c.y = clamp(c.y, y0, y1);
  }
}
