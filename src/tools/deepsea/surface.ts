/**
 * The sea surface seen side-on: a 1D height field (wave equation) for ripples from
 * splashes, the pointer and animals near the top, plus a few slow dispersive swells.
 * Heights are in CSS px, down positive (screen coordinates); y = 0 is the calm surface.
 */
const DX = 4; // node spacing (px)
const C = 150; // ripple speed (px/s)
const TAU = 1.6; // ripple energy time constant (s)
const SMOOTH = 0.05; // high-frequency damping
const G = 35; // swell dispersion (px/s²): ω = √(g·k)
/** Weak pull back to level (1/s²): a plain 1D wave equation keeps a pushed-down plateau forever. */
const RESTORE = 6;

export class SurfaceSim {
  /** Ripple displacement and vertical velocity per node. */
  h = new Float32Array(0);
  v = new Float32Array(0);
  /** Rendered surface: ripple + swell per node (refreshed every step). */
  y = new Float32Array(0);
  /** Largest allowed displacement (px); set from the air band's height. */
  hMax = 30;
  /** Swell amplitude scale (night calmer); set by the world each step. */
  gain = 1;
  private n = 0;
  private width = 0;
  private swells: { k: number; a: number; ph: number }[] = [];

  resize(width: number) {
    this.width = width;
    const n = Math.max(3, Math.ceil(width / DX) + 2);
    if (n === this.n) return;
    this.n = n;
    this.h = new Float32Array(n);
    this.v = new Float32Array(n);
    this.y = new Float32Array(n);
    const W = Math.max(400, width);
    // Long, medium and short swells; the short one mostly feeds detail.
    this.swells = [
      { k: (Math.PI * 2) / (W * 0.5), a: 2.5, ph: 0.3 },
      { k: (Math.PI * 2) / 260, a: 1.5, ph: 1.9 },
      { k: (Math.PI * 2) / 90, a: 0.6, ph: 4.1 },
    ];
  }

  step(dt: number, time: number) {
    const { h, v, n } = this;
    if (n < 3) return;
    // Keep C·dt/dx well under 1 for stability.
    const sub = Math.max(1, Math.ceil((C * dt) / DX / 0.6));
    const d = dt / sub;
    const c2 = (C * C) / (DX * DX);
    const damp = Math.exp(-d / TAU);
    for (let s = 0; s < sub; s++) {
      for (let i = 1; i < n - 1; i++) {
        v[i] += (c2 * (h[i - 1] + h[i + 1] - 2 * h[i]) - RESTORE * h[i]) * d;
      }
      for (let i = 1; i < n - 1; i++) {
        v[i] = (v[i] + SMOOTH * (v[i - 1] + v[i + 1] - 2 * v[i])) * damp;
      }
      const lim = this.hMax;
      for (let i = 0; i < n; i++) {
        const x = h[i] + v[i] * d;
        h[i] = x > lim ? lim : x < -lim ? -lim : x;
      }
      // Open ends: waves run out of the picture rather than bouncing hard.
      h[0] = h[1];
      h[n - 1] = h[n - 2];
      v[0] = v[1];
      v[n - 1] = v[n - 2];
    }
    if (!Number.isFinite(h[n >> 1])) {
      h.fill(0);
      v.fill(0);
    }
    const sw = this.swells;
    const g = this.gain * Math.min(1, this.hMax / 30);
    for (let i = 0; i < n; i++) {
      const x = i * DX;
      let s = 0;
      for (const w of sw) s += w.a * Math.sin(w.k * x - Math.sqrt(G * w.k) * time + w.ph);
      this.y[i] = h[i] + s * g;
    }
  }

  /** Push the surface at x: amount > 0 presses it down (an entry), < 0 lifts it (an exit). */
  impulse(x: number, amount: number, width: number) {
    const { v, n } = this;
    if (n < 3 || !Number.isFinite(x)) return;
    const w = Math.max(DX, width);
    const i0 = Math.max(1, Math.floor((x - 3 * w) / DX));
    const i1 = Math.min(n - 2, Math.ceil((x + 3 * w) / DX));
    // Ricker ("Mexican hat") profile: the centre goes one way, the shoulders the other, with
    // no net push, so the disturbance runs off as ripples instead of leaving a dent.
    for (let i = i0; i <= i1; i++) {
      const q = (i * DX - x) / w;
      v[i] += amount * (1 - 2 * q * q) * Math.exp(-q * q);
    }
  }

  /** Rendered surface height at x (px, down positive). */
  heightAt(x: number) {
    const { y, n } = this;
    if (n < 3) return 0;
    const f = Math.max(0, Math.min(n - 1.001, x / DX));
    const i = Math.floor(f);
    return y[i] + (y[i + 1] - y[i]) * (f - i);
  }

  slopeAt(x: number) {
    return (this.heightAt(x + DX) - this.heightAt(x - DX)) / (2 * DX);
  }

  /** Ripple vertical speed at x (for foam). */
  speedAt(x: number) {
    const { v, n } = this;
    if (n < 3) return 0;
    const i = Math.max(0, Math.min(n - 1, Math.round(x / DX)));
    return v[i];
  }

  get spacing() {
    return DX;
  }

  get span() {
    return this.width;
  }
}
