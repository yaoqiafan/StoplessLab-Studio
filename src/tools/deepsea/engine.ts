/**
 * Canvas 驱动引擎（基于 ascii-deepsea MIT License © 2026 Alex Lou / drewdi）：
 * - 固定步长 60Hz 物理与状态机模拟
 * - 支持中英双语 HUD、昼夜时段手动/自动倍速、暂停、离屏自动停帧、prefers-reduced-motion
 */
import { DEFS, type Creature, type Kind } from './creatures';
import type { OceanLocale, OceanPhase, OceanTimeMode } from './i18n';
import { AsciiRenderer, type SpotlightMode } from './renderer';
import { Camera, type WorldMode } from './camera';
import { CameraRig, SEABED_SHOW } from './camrig';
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
  /** 水体雾（默认开；不传时看网址 ?fx=nofog） */
  fog?: boolean;
  /** 水面折射的光柱与焦散（默认开；不传时看网址 ?fx=nooptics） */
  optics?: boolean;
  /** 运动调参叠加层（默认关；不传时看网址 ?debug=motion） */
  debugMotion?: boolean;
  /** 大海模式的景深层次：透视视差与远景海床剪影（默认开；不传时看网址 ?fx=noparallax） */
  parallax?: boolean;
  /** 大海模式镜头前的虚化海草（默认开；不传时看网址 ?fx=noforeground） */
  foreground?: boolean;
  /** 大海模式从浅滩到深海的地形和生物栖息带（默认开；不传时看网址 ?fx=noterrain） */
  terrain?: boolean;
  /** 大海模式珊瑚礁和海草（默认开；不传时看网址 ?fx=noflora） */
  flora?: boolean;
  /** 大海模式全景缩放：缩小到能看到整片海（默认开；不传时看网址 ?fx=nopanorama） */
  panorama?: boolean;
  /** 大海模式右上角小地图（默认开；不传时看网址 ?fx=nominimap） */
  minimap?: boolean;
  /** 大海模式视野最多露出海床下多少像素（默认 80；不传时看网址 ?seabed=） */
  seabed?: number;
  onPhaseChange?: (phase: OceanPhase) => void;
  /** 大海模式：跟随的生物变了（英文名，null 为停止跟随） */
  onFollowChange?: (name: string | null) => void;
  /** 大海模式：用户放进海里的生物数变了 */
  onPlacedChange?: (count: number) => void;
}

/** What a click does in the open ocean: startle (look), drop food, or put in an animal. */
export type OceanTool = 'look' | 'feed' | 'place';

export class OceanEngine {
  private world: World;
  private renderer: AsciiRenderer;
  /** World ↔ screen. Identity in the tank. */
  private camera = new Camera();
  private pt = { x: 0, y: 0 };
  /** Ocean mode only: moves the camera (zoom, drag, keys). */
  private rig: CameraRig | null = null;
  /** Pointers down on the canvas (ocean mode): screen position and time of the last move. */
  private touches = new Map<number, { x: number; y: number; t: number }>();
  /** The current press: where and when it started, how far it travelled. */
  private press: { x: number; y: number; t0: number; moved: number; multi: boolean } | null = null;
  private pinch: { dist: number; zoom: number } | null = null;
  private homed = false;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private visible = true;
  private paused = false;
  private interactive = true;
  private lastPhase: OceanPhase | null = null;
  private onPhaseChange?: (phase: OceanPhase) => void;
  private onFollowChange?: (name: string | null) => void;
  private onPlacedChange?: (count: number) => void;
  private tool: OceanTool = 'look';
  private placeKind: Kind = 'puffer';
  /** The animal the camera follows (ocean mode), or null. */
  private follow: Creature | null = null;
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
    const debugMotion = opts.debugMotion ?? [window.location.search, hashQuery].some((q) => new URLSearchParams(q).get('debug') === 'motion');
    this.renderer.setDebugMotion(debugMotion);
    // A/B switch for the depth fog: ?fx=nofog (dev only).
    const fx = [window.location.search, hashQuery].map((q) => new URLSearchParams(q).get('fx') ?? '').join(',');
    if (!(opts.fog ?? !fx.includes('nofog'))) this.renderer.setFog(false);
    // Surface-driven sun shafts and seabed caustics: ?fx=nooptics turns them off.
    if (!(opts.optics ?? !fx.includes('nooptics'))) this.renderer.setOptics(false);
    // Ocean depth layers: ?fx=noparallax, ?fx=noforeground.
    this.setParallax(opts.parallax ?? !fx.includes('noparallax'));
    this.renderer.setForeground(opts.foreground ?? !fx.includes('noforeground'));
    // Ocean shore-to-deep terrain: ?fx=noterrain gives the flat seabed.
    this.world.terrainOn = opts.terrain ?? !fx.includes('noterrain');
    this.renderer.setFlora(opts.flora ?? !fx.includes('noflora'));
    this.renderer.setMinimap(opts.minimap ?? !fx.includes('nominimap'));
    this.panoramaOn = opts.panorama ?? !fx.includes('nopanorama');
    this.lodOn = !fx.includes('nolod');
    const seabedQ = Number([window.location.search, hashQuery].map((q) => new URLSearchParams(q).get('seabed')).find((v) => v) ?? NaN);
    this.seabedShow = opts.seabed ?? (Number.isFinite(seabedQ) ? clamp(seabedQ, 0, 600) : SEABED_SHOW);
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
    this.onFollowChange = opts.onFollowChange;
    this.onPlacedChange = opts.onPlacedChange;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (this.world.mode === 'ocean') {
      this.rig = new CameraRig(this.camera);
      this.rig.reduced = this.reducedMotion.matches;
      this.rig.panorama = this.panoramaOn;
      canvas.style.touchAction = 'none';
      if (canvas.tabIndex < 0) canvas.tabIndex = 0;
      canvas.addEventListener('wheel', this.onWheel, { passive: false });
      canvas.addEventListener('pointerup', this.onPointerUp);
      canvas.addEventListener('pointercancel', this.onPointerUp);
      canvas.addEventListener('dblclick', this.onDoubleClick);
      canvas.addEventListener('keydown', this.onKey);
      canvas.addEventListener('keyup', this.onKey);
      canvas.addEventListener('blur', this.onKeysOff);
    }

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

  setFog(on: boolean) {
    this.renderer.setFog(on);
    this.repaintIfIdle();
  }

  setOptics(on: boolean) {
    this.renderer.setOptics(on);
    this.repaintIfIdle();
  }

  /** Ocean mode: perspective parallax between layers and the far seabeds. */
  setParallax(on: boolean) {
    const ocean = this.world.mode === 'ocean';
    this.camera.perspective = ocean && on;
    this.camera.version++;
    this.renderer.setFarLayers(on);
    if (ocean) this.repaintIfIdle();
  }

  /** Where the ocean view starts (fraction of its width): over the kelp shelf with terrain. */
  private homeX() {
    return this.world.terrain ? 0.15 : 0.5;
  }

  /** Ocean mode: shore-to-deep terrain and habitats. The ocean is seeded again. */
  setTerrain(on: boolean) {
    if (this.world.terrainOn === on) return;
    this.world.setTerrain(on);
    if (this.world.mode === 'ocean') this.repaintIfIdle();
  }

  private panoramaOn = true;
  /** Auto-coarsen HD pixels far out in the panorama (?fx=nolod turns it off). */
  private lodOn = true;
  private lodPx = 0;

  /** 2–3 px HD gives way to 4 px below zoom 0.4, and comes back above 0.5. */
  private updateLod() {
    if (!this.lodOn) return;
    const z = this.camera.zoom;
    const want = z < 0.4 ? 4 : z > 0.5 ? 0 : this.lodPx;
    if (want === this.lodPx) return;
    this.lodPx = want;
    this.renderer.setLodPx(want);
  }
  private seabedShow = SEABED_SHOW;

  private oceanExtent() {
    return {
      width: this.world.width,
      top: -Math.max(this.band, 40),
      bottom: this.world.height + 60,
      floorAt: (x: number) => this.world.floorAt(x),
      below: this.seabedShow,
    };
  }

  /** Ocean mode: how much seabed (world px) the view may show under the floor. */
  setSeabed(px: number) {
    this.seabedShow = clamp(px, 0, 600);
    if (!this.rig) return;
    this.rig.setExtent(this.oceanExtent());
    this.redrawIfIdle();
  }

  /** Ocean mode: zoom out as far as the whole ocean. */
  setPanorama(on: boolean) {
    this.panoramaOn = on;
    this.rig?.setPanorama(on);
    this.redrawIfIdle();
  }

  setMinimap(on: boolean) {
    this.renderer.setMinimap(on);
    this.repaintIfIdle();
  }

  setFlora(on: boolean) {
    this.renderer.setFlora(on);
    this.repaintIfIdle();
  }

  setForeground(on: boolean) {
    this.renderer.setForeground(on);
    this.repaintIfIdle();
  }

  setDebugMotion(on: boolean) {
    this.renderer.setDebugMotion(on);
    this.repaintIfIdle();
  }

  /** Show or hide the sea surface and its sky band (the tank re-seeds, as on any resize). */
  setSurface(on: boolean) {
    if (on === this.surfaceOn) return;
    this.surfaceOn = on;
    if (this.rig) this.homed = false;
    this.resize();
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

  setOnFollowChange(cb?: (name: string | null) => void) {
    this.onFollowChange = cb;
  }

  setOnPlacedChange(cb?: (count: number) => void) {
    this.onPlacedChange = cb;
  }

  /** Ocean mode: what a click does, and which animal placement mode puts in. */
  setTool(tool: OceanTool, kind?: Kind) {
    this.tool = tool;
    if (kind) this.placeKind = kind;
  }

  /** Ocean mode: take out every animal the user put in. */
  clearPlaced() {
    this.world.clearPlaced();
    if (this.follow?.placed) this.setFollow(null);
    this.onPlacedChange?.(this.world.placedCount);
    this.repaintIfIdle();
  }

  /** Ocean mode: stop following an animal. */
  stopFollow() {
    this.setFollow(null);
  }

  private setFollow(c: Creature | null) {
    if (this.follow === c) return;
    this.follow = c;
    this.onFollowChange?.(c ? DEFS[c.kind].name : null);
  }

  /** A click in the ocean: stop following, startle, drop food or put in an animal. */
  private oceanClick(x: number, y: number) {
    if (this.follow) {
      this.setFollow(null);
      return;
    }
    if (this.tool === 'feed') this.world.feed(x, y);
    else if (this.tool === 'place') {
      if (this.world.addCreature(this.placeKind, x, y)) this.onPlacedChange?.(this.world.placedCount);
    } else this.world.splash(x, y);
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
    if (this.rig) {
      const c = this.canvas;
      c.removeEventListener('wheel', this.onWheel);
      c.removeEventListener('pointerup', this.onPointerUp);
      c.removeEventListener('pointercancel', this.onPointerUp);
      c.removeEventListener('dblclick', this.onDoubleClick);
      c.removeEventListener('keydown', this.onKey);
      c.removeEventListener('keyup', this.onKey);
      c.removeEventListener('blur', this.onKeysOff);
      c.style.touchAction = '';
    }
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
    if (this.rig) {
      // The ocean keeps its size and the camera its place; only the view changes.
      this.renderer.resize(rect.width, rect.height, dpr, this.band);
      this.world.resize(rect.width, rect.height - this.band, this.renderer.cellWidth, this.renderer.cellHeight);
      this.rig.setExtent(this.oceanExtent());
      this.rig.resizeView(rect.width, rect.height);
      if (!this.homed) {
        this.rig.home(this.band, this.homeX());
        this.homed = true;
      }
    } else {
      // The renderer's grid covers the whole canvas; the camera puts the calm surface (world y = 0)
      // at the bottom of the sky band.
      this.camera.reset(rect.width, rect.height);
      this.camera.y = rect.height / 2 - this.band;
      this.renderer.resize(rect.width, rect.height, dpr, this.band);
      this.world.resize(rect.width, rect.height - this.band, this.renderer.cellWidth, this.renderer.cellHeight);
    }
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
    if (this.rig) {
      const f = this.follow;
      if (f && (!f.alive || !this.world.creatures.includes(f))) this.setFollow(null);
      else if (f && !this.rig.dragging) this.rig.track(f.x, f.y, dt);
      this.rig.step(dt);
      this.updateLod();
    }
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
    if (this.rig) this.rig.reduced = this.reducedMotion.matches;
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
    if (this.rig && this.touches.has(e.pointerId)) this.dragMove(e);
    const { x, y, inside } = this.toLocal(e);
    const p = this.world.pointer;
    // Sweeping the pointer along the surface drags ripples (mouse only; taps splash instead).
    if (inside && p.active && !this.press && this.band > 0 && Math.abs(y) < 40 && !this.paused) {
      const dx = Math.abs(x - p.x);
      if (dx > 0.5) this.world.surface.impulse(x, Math.min(60, dx * 1.2), 10);
    }
    p.x = x;
    p.y = y;
    p.active = inside && e.pointerType !== 'touch';
    if (this.paused && inside) this.renderer.render(this.world, 0);
  };

  private onPointerDown = (e: PointerEvent) => {
    if (!this.interactive) return;
    // 点击盖在画布上的工具条按钮时不惊散鱼群
    if (e.target !== this.canvas) return;
    if (this.rig) {
      this.dragStart(e);
      return;
    }
    if (this.paused) return;
    const { x, y, inside } = this.toLocal(e);
    if (inside && !this.reducedMotion.matches) this.world.splash(x, y);
  };

  // ── ocean camera input ─────────────────────────────────────────────

  private screenPoint(e: { clientX: number; clientY: number }) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  /** Draw at once when no frame loop is running (paused or reduced motion). */
  private redrawIfIdle() {
    if (this.paused || this.reducedMotion.matches || !this.raf) {
      this.rig?.step(0);
      if (this.rig) this.updateLod();
      this.renderer.render(this.world, 0);
    }
  }

  private dragStart(e: PointerEvent) {
    const rig = this.rig!;
    const s = this.screenPoint(e);
    // A press on the minimap glides the view there instead of dragging.
    const mini = this.touches.size === 0 ? this.renderer.minimapHit(s.x, s.y) : null;
    if (mini !== null) {
      this.setFollow(null);
      rig.glideTo(mini * this.world.width);
      this.redrawIfIdle();
      return;
    }
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer may already be gone */
    }
    this.touches.set(e.pointerId, { x: s.x, y: s.y, t: e.timeStamp });
    if (this.touches.size === 1) {
      this.press = { x: s.x, y: s.y, t0: e.timeStamp, moved: 0, multi: false };
      rig.beginDrag();
    } else if (this.touches.size === 2) {
      // Two fingers: pinch to zoom around their midpoint.
      const [a, b] = [...this.touches.values()];
      this.pinch = { dist: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), zoom: this.camera.zoom };
      if (this.press) this.press.multi = true;
    }
  }

  private dragMove(e: PointerEvent) {
    const rig = this.rig!;
    const t = this.touches.get(e.pointerId)!;
    const s = this.screenPoint(e);
    const dx = s.x - t.x;
    const dy = s.y - t.y;
    const dtMs = e.timeStamp - t.t;
    if (this.pinch && this.touches.size >= 2) {
      const [a0, b0] = [...this.touches.values()];
      const mx0 = (a0.x + b0.x) / 2;
      const my0 = (a0.y + b0.y) / 2;
      t.x = s.x;
      t.y = s.y;
      t.t = e.timeStamp;
      const [a, b] = [...this.touches.values()];
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      // The midpoint's travel pans; the spread zooms around it.
      rig.dragBy(mx - mx0, my - my0, dtMs);
      rig.pinchTo(mx, my, (this.pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / this.pinch.dist);
    } else {
      t.x = s.x;
      t.y = s.y;
      t.t = e.timeStamp;
      rig.dragBy(dx, dy, dtMs);
    }
    if (this.press) {
      this.press.moved += Math.hypot(dx, dy);
      // Dragging the view away lets go of the animal being followed.
      if (this.press.moved > 12 && this.follow) this.setFollow(null);
    }
    this.redrawIfIdle();
  }

  private onPointerUp = (e: PointerEvent) => {
    const rig = this.rig;
    const t = this.touches.get(e.pointerId);
    if (!rig || !t) return;
    this.touches.delete(e.pointerId);
    if (this.touches.size >= 2) return;
    if (this.touches.size === 1) {
      // One finger left of a pinch: carry on dragging with it, no glide from the pinch.
      this.pinch = null;
      const [rest] = [...this.touches.values()];
      rest.t = e.timeStamp;
      rig.beginDrag();
      return;
    }
    this.pinch = null;
    const press = this.press;
    this.press = null;
    // Resting before letting go means no glide.
    rig.endDrag(e.timeStamp - t.t > 80 || e.type === 'pointercancel');
    // A short press that barely moved is a click: the old splash.
    if (press && !press.multi && press.moved < 5 && e.timeStamp - press.t0 < 250 && e.type === 'pointerup' && !this.paused && !this.reducedMotion.matches) {
      const { x, y, inside } = this.toLocal(e);
      if (inside) this.oceanClick(x, y);
    }
    this.redrawIfIdle();
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.interactive || !this.rig) return;
    e.preventDefault();
    const s = this.screenPoint(e);
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * this.camera.viewH : e.deltaY;
    this.rig.wheel(s.x, s.y, dy, e.ctrlKey);
    this.redrawIfIdle();
  };

  private onDoubleClick = (e: MouseEvent) => {
    if (!this.interactive || !this.rig) return;
    const s = this.screenPoint(e);
    // Double-click an animal to follow it; anywhere else zooms in.
    if (this.tool === 'look') {
      const i = this.renderer.creatureAt(s.x, s.y);
      const c = i >= 0 ? this.world.creatures[i] : null;
      if (c && c.alive) {
        this.setFollow(c);
        if (this.rig.zoomGoal < 0.8) this.rig.zoomAt(s.x, s.y, 1 / this.rig.zoomGoal);
        this.redrawIfIdle();
        return;
      }
    }
    this.rig.zoomAt(s.x, s.y, 2);
    this.redrawIfIdle();
  };

  private keys = new Set<string>();

  private onKey = (e: KeyboardEvent) => {
    const rig = this.rig;
    if (!rig || !this.interactive || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const known = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a', 'd', 'w', 's', 'q', 'e', '+', '=', '-', '_', 'Home', '0'];
    if (!known.includes(k)) return;
    e.preventDefault();
    if (e.type === 'keydown' && k !== '+' && k !== '=' && k !== '-' && k !== '_' && k !== 'q' && k !== 'e') this.setFollow(null);
    if (k === '0') {
      // 0: the whole ocean, or back to zoom 1.
      if (e.type === 'keydown') rig.overview();
      this.redrawIfIdle();
      return;
    }
    if (k === 'Home') {
      if (e.type === 'keydown') rig.home(this.band, this.homeX());
      this.redrawIfIdle();
      return;
    }
    if (e.type === 'keydown') this.keys.add(k);
    else this.keys.delete(k);
    const has = (...ks: string[]) => ks.some((x) => this.keys.has(x));
    rig.keyX = (has('ArrowRight', 'd') ? 1 : 0) - (has('ArrowLeft', 'a') ? 1 : 0);
    rig.keyY = (has('ArrowDown', 's') ? 1 : 0) - (has('ArrowUp', 'w') ? 1 : 0);
    rig.keyZoom = (has('+', '=', 'e') ? 1 : 0) - (has('-', '_', 'q') ? 1 : 0);
    if (this.paused || this.reducedMotion.matches) {
      // No frame loop: one step per key press.
      rig.step(e.type === 'keydown' ? 0.12 : 0);
      if (e.type === 'keydown') rig.vx = rig.vy = 0;
      this.renderer.render(this.world, 0);
    }
  };

  private onKeysOff = () => {
    if (!this.rig) return;
    this.keys.clear();
    this.rig.keyX = this.rig.keyY = this.rig.keyZoom = 0;
  };

  private onPointerLeave = () => {
    this.world.pointer.active = false;
    if (this.paused) this.repaintIfIdle();
  };
}
