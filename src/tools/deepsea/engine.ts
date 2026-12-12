/**
 * Canvas 驱动引擎（基于 ascii-deepsea MIT License © 2026 Alex Lou / drewdi）：
 * - 固定步长 60Hz 物理与状态机模拟
 * - 支持中英双语 HUD、昼夜时段手动/自动倍速、暂停、离屏自动停帧、prefers-reduced-motion
 */
import type { Kind } from './creatures';
import type { OceanLocale, OceanPhase, OceanTimeMode } from './i18n';
import { AsciiRenderer, type SpotlightMode } from './renderer';
import { Camera, type WorldMode } from './camera';
import { clamp } from './math';
import { World } from './world';

const STEP = 1 / 60;
const MAX_STEPS = 4;

export interface OceanEngineOptions {
  only?: string[];
  speciesCounts?: Partial<Record<Kind, number>>;
  fishCount?: number | null;
  cellSize?: number | null;
  locale?: OceanLocale;
  timeMode?: OceanTimeMode;
  daySpeed?: number;
  paused?: boolean;
  showHud?: boolean;
  showHoverLabel?: boolean;
  interactive?: boolean;
  /** 鼠标随动深海探照灯（默认关闭） */
  spotlight?: SpotlightMode;
  /** 流线平流洋流层（默认关闭） */
  currents?: boolean;
  /** 顶部海面（空气带 + 波纹水面线），默认关闭 */
  surface?: boolean;
  /** tank：一屏水缸（默认）；ocean：可漫游的大世界（开发中，?world=ocean） */
  mode?: WorldMode;
  onPhaseChange?: (phase: OceanPhase) => void;
}

export class OceanEngine {
  private world: World;
  private renderer: AsciiRenderer;
  /** World ↔ screen. Identity in the tank. */
  private camera = new Camera();
  private pt = { x: 0, y: 0 };
  private raf = 0;
  private last = 0;
  private acc = 0;
  private visible = true;
  private paused = false;
  private interactive = true;
  private lastPhase: OceanPhase | null = null;
  private onPhaseChange?: (phase: OceanPhase) => void;
  private reducedMotion: MediaQueryList;
  /** Height of the sky band above the water (CSS px); 0 with ?fx=nosurface. */
  private band = 0;
  private surfaceOn = false;
  private resizeObserver: ResizeObserver;
  private intersectionObserver: IntersectionObserver;
  private disposed = false;

  constructor(private canvas: HTMLCanvasElement, opts: OceanEngineOptions = {}) {
    this.world = new World(opts.only, opts.speciesCounts, opts.fishCount, opts.mode ?? 'tank');
    this.renderer = new AsciiRenderer(canvas);
    this.renderer.setCamera(this.camera);
    this.renderer.setFontFamily(getComputedStyle(canvas).fontFamily);
    if (opts.cellSize !== undefined) this.renderer.setCellSize(opts.cellSize);
    this.renderer.setLocale(opts.locale ?? 'zh');
    this.renderer.setShowHud(opts.showHud ?? true);
    this.renderer.setShowHoverLabel(opts.showHoverLabel ?? true);
    this.renderer.setSpotlight(opts.spotlight ?? 'off');
    this.renderer.setCurrents(Boolean(opts.currents));
    // 触屏等无悬停设备拿不到持续的指针位置：探照灯改为自动巡游
    this.renderer.setSpotlightAuto(window.matchMedia('(hover: none)').matches);
    // 运动调参叠加层：地址栏加 ?debug=motion（不入 UI，仅开发调参用）
    // Accepted before the hash (?debug=motion#tool/deepsea) or after it (#tool/deepsea?debug=motion).
    const hashQuery = window.location.hash.split('?')[1] ?? '';
    const debugMotion = [window.location.search, hashQuery].some((q) => new URLSearchParams(q).get('debug') === 'motion');
    this.renderer.setDebugMotion(debugMotion);
    // A/B switch for the depth fog: ?fx=nofog (dev only).
    const fx = [window.location.search, hashQuery].map((q) => new URLSearchParams(q).get('fx') ?? '').join(',');
    if (fx.includes('nofog')) this.renderer.setFog(false);
    // Surface-driven sun shafts and seabed caustics: ?fx=nooptics turns them off.
    if (fx.includes('nooptics')) this.renderer.setOptics(false);
    // 调参模式下暴露世界对象，便于控制台/自动化采样运动数据
    if (debugMotion) {
      const dbg = window as unknown as { __deepseaWorld?: World; __deepseaOverlay?: (on: boolean) => void };
      dbg.__deepseaWorld = this.world;
      dbg.__deepseaOverlay = (on) => this.renderer.setDebugMotion(on);
      (dbg as unknown as { __deepseaRenderer?: unknown }).__deepseaRenderer = this.renderer;
      (dbg as unknown as { __deepseaCamera?: Camera }).__deepseaCamera = this.camera;
    }
    if (opts.timeMode) this.world.setTimeMode(opts.timeMode);
    if (typeof opts.daySpeed === 'number') this.world.daySpeed = opts.daySpeed;
    this.paused = Boolean(opts.paused);
    this.interactive = opts.interactive ?? true;
    this.surfaceOn = (opts.surface ?? false) && !/nosurface/.test(window.location.search + window.location.hash);
    this.onPhaseChange = opts.onPhaseChange;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.intersectionObserver = new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      this.schedule();
    });
    this.intersectionObserver.observe(canvas);

    this.reducedMotion.addEventListener('change', this.onMotionPreference);
    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    document.documentElement.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('blur', this.onPointerLeave);

    this.resize();
    document.fonts?.load(`600 16px ${getComputedStyle(canvas).fontFamily}`).then(() => {
      if (!this.disposed && (this.reducedMotion.matches || this.paused)) {
        this.drawStill();
      }
    });
    this.emitPhaseIfChanged();
    this.schedule();
  }

  setLocale(locale: OceanLocale) {
    this.renderer.setLocale(locale);
    this.repaintIfIdle();
  }

  /** 实时调节字符像素格宽（6–18px 或 null 自适应），原地重绘不重置当前生物 */
  setCellSize(size: number | null) {
    const changed = this.renderer.setCellSize(size);
    if (!changed) return;
    this.world.updateCellSize(this.renderer.cellWidth, this.renderer.cellHeight);
    this.repaintIfIdle();
  }

  /** 实时增量更新各物种数量（不重置整片海域） */
  setSpeciesCounts(counts: Partial<Record<Kind, number>>) {
    this.world.setSpeciesCounts(counts);
    this.repaintIfIdle();
  }

  /** 实时增量更新鱼群数量（null = 自适应） */
  setFishCount(count: number | null) {
    this.world.setFishCount(count);
    this.repaintIfIdle();
  }

  get cellWidth() {
    return this.renderer.cellWidth;
  }

  setTimeMode(mode: OceanTimeMode) {
    this.world.setTimeMode(mode);
    this.emitPhaseIfChanged();
    this.repaintIfIdle();
  }

  setDaySpeed(speed: number) {
    this.world.daySpeed = Math.max(0.25, Math.min(20, speed));
  }

  setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.renderer.render(this.world, 0);
    } else {
      this.schedule();
    }
  }

  setShowHud(show: boolean) {
    this.renderer.setShowHud(show);
    this.repaintIfIdle();
  }

  setShowHoverLabel(show: boolean) {
    this.renderer.setShowHoverLabel(show);
    this.repaintIfIdle();
  }

  setSpotlight(mode: SpotlightMode) {
    this.renderer.setSpotlight(mode);
    this.repaintIfIdle();
  }

  setCurrents(on: boolean) {
    this.renderer.setCurrents(on);
    this.repaintIfIdle();
  }

  setInteractive(interactive: boolean) {
    this.interactive = interactive;
    if (!interactive) this.world.pointer.active = false;
  }

  setOnPhaseChange(cb?: (phase: OceanPhase) => void) {
    this.onPhaseChange = cb;
  }

  destroy() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.intersectionObserver.disconnect();
    this.reducedMotion.removeEventListener('change', this.onMotionPreference);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    document.documentElement.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('blur', this.onPointerLeave);
  }

  private emitPhaseIfChanged() {
    const p = this.world.phase;
    if (p !== this.lastPhase) {
      this.lastPhase = p;
      this.onPhaseChange?.(p);
    }
  }

  private repaintIfIdle() {
    if (this.disposed || this.world.width < 1 || this.world.height < 1) return;
    if (this.paused || this.reducedMotion.matches) {
      this.renderer.render(this.world, 0);
    }
  }

  private resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // A thin band of sky above the water so the surface line can be seen; the world below
    // keeps y = 0 at the surface.
    this.band = this.surfaceOn ? Math.round(clamp(rect.height * 0.06, 28, 70)) : 0;
    // The renderer's grid covers the whole canvas; the camera puts the calm surface (world y = 0)
    // at the bottom of the sky band.
    this.camera.reset(rect.width, rect.height);
    this.camera.y = rect.height / 2 - this.band;
    this.renderer.resize(rect.width, rect.height, dpr, this.band);
    this.world.resize(rect.width, rect.height - this.band, this.renderer.cellWidth, this.renderer.cellHeight);
    this.world.surface.hMax = Math.max(4, this.band * 0.6);
    if (this.reducedMotion.matches || this.paused) this.drawStill();
  }

  private schedule() {
    cancelAnimationFrame(this.raf);
    if (this.disposed || !this.visible || this.paused || this.reducedMotion.matches) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS) {
      this.world.step(STEP);
      this.acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    this.emitPhaseIfChanged();
    this.renderer.render(this.world, dt);
    this.raf = requestAnimationFrame(this.frame);
  };

  /** 降级动画或初始暂停时先推进 4 秒生态，避免初始空屏 */
  private drawStill() {
    if (this.world.time < 4) {
      for (let i = 0; i < 240; i++) this.world.step(STEP);
    }
    this.emitPhaseIfChanged();
    this.renderer.render(this.world, STEP);
  }

  private onMotionPreference = () => {
    if (this.reducedMotion.matches) {
      cancelAnimationFrame(this.raf);
      this.drawStill();
    } else {
      this.schedule();
    }
  };

  private toLocal(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height;
    // The camera maps the canvas (sky band included) to world coordinates on the focal plane.
    const p = this.camera.unproject(x, y, 1, this.pt);
    return { x: p.x, y: p.y, inside };
  }

  private onPointerMove = (e: PointerEvent) => {
    if (!this.interactive) return;
    const { x, y, inside } = this.toLocal(e);
    const p = this.world.pointer;
    // Sweeping the pointer along the surface drags ripples (mouse only; taps splash instead).
    if (inside && p.active && this.band > 0 && Math.abs(y) < 40 && !this.paused) {
      const dx = Math.abs(x - p.x);
      if (dx > 0.5) this.world.surface.impulse(x, Math.min(60, dx * 1.2), 10);
    }
    p.x = x;
    p.y = y;
    p.active = inside && e.pointerType !== 'touch';
    if (this.paused && inside) this.renderer.render(this.world, 0);
  };

  private onPointerDown = (e: PointerEvent) => {
    if (!this.interactive || this.paused) return;
    // 点击盖在画布上的工具条按钮时不惊散鱼群
    if (e.target !== this.canvas) return;
    const { x, y, inside } = this.toLocal(e);
    if (inside && !this.reducedMotion.matches) this.world.splash(x, y);
  };

  private onPointerLeave = () => {
    this.world.pointer.active = false;
    if (this.paused) this.repaintIfIdle();
  };
}
