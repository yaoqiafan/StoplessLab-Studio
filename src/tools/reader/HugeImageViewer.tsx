/**
 * 超大图片只读查看器（类似地图）：
 * - 后台 Worker 生成预览金字塔，缩小时按屏幕分辨率选一级绘制
 * - 放大到预览不够清楚时，按 512×512 瓦片读取原始像素（先读视窗中心），LRU 缓存，平移时复用
 * - 拖拽 / 缩放只在 requestAnimationFrame 里画现成的 ImageBitmap，不触发 React 重渲染
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Crop, Loader2, Maximize, Scan, ScanText, ZoomIn, ZoomOut } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import { sfx } from '../../utils/sfx';
import { formatBytes, getExtension, saveBlobInPlaceOrAs } from './fileEngine';
import { MAX_EXPORT_PIXELS, PREVIEW_MAX_SIDE, TILE_SIZE, type BmpInfo } from './hugeImage';
import type { PreviewLevel, WorkerRequest, WorkerResponse } from './hugeImage.worker';
import type { ImageGalleryThumb } from './ImageEditorPane';
import { STATUS_BAR_CLASS, STATUS_OVERLAY_CLASS, ToolbarHost } from './chromeSlots';

export type HugeImageSource = { kind: 'bmp'; bmp: BmpInfo } | { kind: 'img'; width: number; height: number };

interface Props {
  tabId: string;
  file: File;
  filename: string;
  source: HugeImageSource;
  gallery: ImageGalleryThumb[];
  onSelectTab: (id: string) => void;
  onNotify: (msg: string) => void;
  toolbarSlot?: HTMLElement | null;
  statusOverlay?: boolean;
}

/** 预览像素放大超过这个倍数就改用原始像素瓦片 */
const NATIVE_THRESHOLD = 1.25;
/** 最多缓存的瓦片数（512² × 4B ≈ 1MB / 块） */
const MAX_TILES = 160;
/** 同时在后台解码的瓦片行数 */
const MAX_INFLIGHT = 2;

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Pending = { resolve: (r: WorkerResponse) => void; reject: (e: Error) => void };

export const HugeImageViewer: React.FC<Props> = ({
  tabId,
  file,
  filename,
  source,
  gallery,
  onSelectTab,
  onNotify,
  toolbarSlot = null,
  statusOverlay = false,
}) => {
  const { pick } = useLocale();
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const W0 = source.kind === 'bmp' ? source.bmp.width : source.width;
  const H0 = source.kind === 'bmp' ? source.bmp.height : source.height;
  const sizeRef = useRef({ W: W0, H: H0 });

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const zoomLabelRef = useRef<HTMLSpanElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);
  const nativeRef = useRef<HTMLDivElement>(null);

  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);
  const pendingRef = useRef(new Map<number, Pending>());
  const levelsRef = useRef<PreviewLevel[]>([]);
  const tilesRef = useRef(new Map<string, ImageBitmap>());
  const requestedRef = useRef(new Set<string>());
  const inflightRef = useRef(0);
  const viewRef = useRef<{ scale: number; cx: number; cy: number }>({ scale: 0.05, cx: W0 / 2, cy: H0 / 2 });
  const rafRef = useRef<number | null>(null);
  /** 处于「适应窗口」状态：窗口尺寸变化时自动重新适应；任何手动缩放 / 平移都会退出 */
  const fitModeRef = useRef(true);

  const [progress, setProgress] = useState<number>(0);
  const [ready, setReady] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);
  const [factor, setFactor] = useState<number>(1);

  const call = useCallback((msg: DistributiveOmit<WorkerRequest, 'id'>): Promise<WorkerResponse> => {
    const w = workerRef.current;
    if (!w) return Promise.reject(new Error('worker gone'));
    const id = ++reqIdRef.current;
    return new Promise((resolve, reject) => {
      pendingRef.current.set(id, { resolve, reject });
      w.postMessage({ ...msg, id } as WorkerRequest);
    });
  }, []);

  const visibleRect = () => {
    const cv = canvasRef.current;
    const { scale, cx, cy } = viewRef.current;
    const vw = (cv?.clientWidth ?? 800) / scale;
    const vh = (cv?.clientHeight ?? 600) / scale;
    return { left: cx - vw / 2, top: cy - vh / 2, vw, vh };
  };

  const needNative = () => {
    const finest = levelsRef.current[0];
    return !!finest && viewRef.current.scale * finest.factor > NATIVE_THRESHOLD;
  };

  // ---- 瓦片调度：视窗中心优先，同一行瓦片一次读取 ----
  const pumpRef = useRef<() => void>(() => {});
  const pump = useCallback(() => {
    if (!needNative()) return;
    const { W, H } = sizeRef.current;
    const { left, top, vw, vh } = visibleRect();
    const tx0 = Math.max(0, Math.floor(left / TILE_SIZE));
    const ty0 = Math.max(0, Math.floor(top / TILE_SIZE));
    const tx1 = Math.min(Math.ceil(W / TILE_SIZE) - 1, Math.floor((left + vw) / TILE_SIZE));
    const ty1 = Math.min(Math.ceil(H / TILE_SIZE) - 1, Math.floor((top + vh) / TILE_SIZE));
    const ccx = (left + vw / 2) / TILE_SIZE;
    const ccy = (top + vh / 2) / TILE_SIZE;
    const rows: Array<{ ty: number; txs: number[]; dist: number }> = [];
    for (let ty = ty0; ty <= ty1; ty++) {
      const txs: number[] = [];
      for (let tx = tx0; tx <= tx1; tx++) {
        const key = `${tx},${ty}`;
        if (!tilesRef.current.has(key) && !requestedRef.current.has(key)) txs.push(tx);
      }
      if (txs.length) rows.push({ ty, txs, dist: Math.abs(ty + 0.5 - ccy) });
    }
    rows.sort((a, b) => a.dist - b.dist);
    for (const row of rows) {
      if (inflightRef.current >= MAX_INFLIGHT) break;
      row.txs.sort((a, b) => Math.abs(a + 0.5 - ccx) - Math.abs(b + 0.5 - ccx));
      row.txs.forEach((tx) => requestedRef.current.add(`${tx},${row.ty}`));
      inflightRef.current++;
      call({ type: 'tiles', ty: row.ty, txs: row.txs })
        .then((res) => {
          if (res.type !== 'tiles') return;
          const cache = tilesRef.current;
          for (const t of res.tiles) {
            const key = `${t.tx},${res.ty}`;
            requestedRef.current.delete(key);
            cache.set(key, t.bitmap);
          }
          // LRU：Map 按插入顺序，超出上限删最早的
          while (cache.size > MAX_TILES) {
            const oldest = cache.keys().next().value as string;
            cache.get(oldest)?.close();
            cache.delete(oldest);
          }
          requestDrawRef.current();
        })
        .catch(() => {
          row.txs.forEach((tx) => requestedRef.current.delete(`${tx},${row.ty}`));
        })
        .finally(() => {
          inflightRef.current--;
          pumpRef.current();
        });
    }
  }, [call]);
  pumpRef.current = pump;

  // ---- 绘制 ----
  const draw = useCallback(() => {
    rafRef.current = null;
    const cv = canvasRef.current;
    const levels = levelsRef.current;
    if (!cv || levels.length === 0) return;
    const { W, H } = sizeRef.current;
    const dpr = window.devicePixelRatio || 1;
    const cw = cv.clientWidth;
    const ch = cv.clientHeight;
    if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) {
      cv.width = Math.round(cw * dpr);
      cv.height = Math.round(ch * dpr);
    }
    const g = cv.getContext('2d', { alpha: false });
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#05070d';
    g.fillRect(0, 0, cw, ch);
    const { scale } = viewRef.current;
    const { left, top } = visibleRect();
    const blit = (bmp: CanvasImageSource, ox: number, oy: number, ow: number, oh: number, k: number) => {
      const x0 = Math.max(ox, left);
      const y0 = Math.max(oy, top);
      const x1 = Math.min(ox + ow, left + cw / scale);
      const y1 = Math.min(oy + oh, top + ch / scale);
      if (x1 <= x0 || y1 <= y0) return false;
      g.drawImage(bmp, (x0 - ox) / k, (y0 - oy) / k, (x1 - x0) / k, (y1 - y0) / k, (x0 - left) * scale, (y0 - top) * scale, (x1 - x0) * scale, (y1 - y0) * scale);
      return true;
    };
    const drawLevel = (level: PreviewLevel) => {
      g.imageSmoothingEnabled = scale * level.factor < 2;
      g.imageSmoothingQuality = 'low';
      const k = level.factor;
      for (const c of level.chunks) blit(c.bitmap, c.x * k, c.y * k, c.bitmap.width * k, c.bitmap.height * k, k);
    };

    const native = needNative();
    let missing = 0;
    const present: Array<{ key: string; bmp: ImageBitmap; tx: number; ty: number }> = [];
    if (native) {
      const { vw, vh } = visibleRect();
      const tx0 = Math.max(0, Math.floor(left / TILE_SIZE));
      const ty0 = Math.max(0, Math.floor(top / TILE_SIZE));
      const tx1 = Math.min(Math.ceil(W / TILE_SIZE) - 1, Math.floor((left + vw) / TILE_SIZE));
      const ty1 = Math.min(Math.ceil(H / TILE_SIZE) - 1, Math.floor((top + vh) / TILE_SIZE));
      for (let ty = ty0; ty <= ty1; ty++)
        for (let tx = tx0; tx <= tx1; tx++) {
          const key = `${tx},${ty}`;
          const bmp = tilesRef.current.get(key);
          if (bmp) present.push({ key, bmp, tx, ty });
          else missing++;
        }
    }
    if (!native) {
      // 选最粗但仍不低于屏幕分辨率的一级（levels[0] 最细）
      let level = levels[0];
      for (const l of levels) if (scale * l.factor <= 1) level = l;
      drawLevel(level);
    } else if (missing > 0) {
      // 原始像素还没到的地方先用较粗的预览垫底（只是占位，用小位图更快）
      drawLevel(levels.find((l) => Math.max(l.width, l.height) <= 1024) ?? levels[levels.length - 1]);
    }
    if (native) {
      g.imageSmoothingEnabled = scale < 2;
      for (const t of present) {
        // 最近使用：移到 Map 末尾
        tilesRef.current.delete(t.key);
        tilesRef.current.set(t.key, t.bmp);
        blit(t.bmp, t.tx * TILE_SIZE, t.ty * TILE_SIZE, t.bmp.width, t.bmp.height, 1);
      }
    }
    g.strokeStyle = 'rgba(148,163,184,0.35)';
    g.lineWidth = 1;
    g.strokeRect((0 - left) * scale - 0.5, (0 - top) * scale - 0.5, W * scale + 1, H * scale + 1);

    const badge = nativeRef.current;
    if (badge) {
      badge.hidden = !native;
      badge.textContent = !native ? '' : missing > 0 ? pickRef.current('读取原始像素…', 'Loading native pixels…') : pickRef.current('原始像素', 'Native pixels');
      badge.dataset.state = missing > 0 ? 'loading' : 'ready';
    }
  }, []);

  const requestDrawRef = useRef<() => void>(() => {});
  const requestDraw = useCallback(() => {
    if (rafRef.current === null) rafRef.current = window.requestAnimationFrame(draw);
  }, [draw]);
  requestDrawRef.current = requestDraw;

  const setView = useCallback(
    (next: { scale: number; cx: number; cy: number }) => {
      const cv = canvasRef.current;
      const { W, H } = sizeRef.current;
      const minScale = cv ? Math.min(cv.clientWidth / W, cv.clientHeight / H) * 0.5 : 0.01;
      const scale = Math.min(32, Math.max(minScale, next.scale));
      viewRef.current = { scale, cx: Math.min(W, Math.max(0, next.cx)), cy: Math.min(H, Math.max(0, next.cy)) };
      fitModeRef.current = false;
      const pct = scale * 100;
      if (zoomLabelRef.current) zoomLabelRef.current.textContent = `${pct >= 10 ? Math.round(pct) : pct.toFixed(1)}%`;
      requestDraw();
      pumpRef.current();
    },
    [requestDraw],
  );

  const fit = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const { W, H } = sizeRef.current;
    setView({ scale: Math.min((cv.clientWidth - 24) / W, (cv.clientHeight - 24) / H), cx: W / 2, cy: H / 2 });
    fitModeRef.current = true;
  }, [setView]);

  const fitRef = useRef(fit);
  fitRef.current = fit;

  // ---- 启动 Worker 生成预览 ----
  useEffect(() => {
    const worker = new Worker(new URL('./hugeImage.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;
    const pending = pendingRef.current;
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const m = e.data;
      if (m.type === 'progress') {
        setProgress(m.pct);
        return;
      }
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.type === 'error') p.reject(new Error(m.message));
      else p.resolve(m);
    };
    worker.onerror = () => setError(pickRef.current('后台解码线程出错', 'Decoder worker failed'));
    setReady(false);
    setError(null);
    setProgress(0);
    let alive = true;
    call({ type: 'open', file, bmp: source.kind === 'bmp' ? source.bmp : null, maxSide: PREVIEW_MAX_SIDE })
      .then((res) => {
        if (!alive || res.type !== 'opened') return;
        sizeRef.current = { W: res.width, H: res.height };
        levelsRef.current = res.levels;
        setFactor(res.levels[0]?.factor ?? 1);
        setReady(true);
        window.requestAnimationFrame(fit);
      })
      .catch(() => {
        if (alive)
          setError(
            pickRef.current(
              '无法解码这张超大图片：浏览器内存不足或格式不支持（建议使用未压缩 BMP）',
              'Cannot decode this huge image (memory / format)',
            ),
          );
      });
    const tiles = tilesRef.current;
    const requested = requestedRef.current;
    return () => {
      alive = false;
      worker.terminate();
      workerRef.current = null;
      pending.forEach((p) => p.reject(new Error('closed')));
      pending.clear();
      levelsRef.current.forEach((l) => l.chunks.forEach((c) => c.bitmap.close()));
      levelsRef.current = [];
      tiles.forEach((b) => b.close());
      tiles.clear();
      requested.clear();
      inflightRef.current = 0;
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, tabId]);

  // 视窗尺寸变化时重画
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (fitModeRef.current && levelsRef.current.length > 0) fitRef.current();
      requestDraw();
      pumpRef.current();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [requestDraw]);

  // 滚轮缩放（原生非被动监听），以光标为锚点
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = cv.getBoundingClientRect();
      const mx = e.clientX - rect.left - rect.width / 2;
      const my = e.clientY - rect.top - rect.height / 2;
      const { scale, cx, cy } = viewRef.current;
      const ox = cx + mx / scale;
      const oy = cy + my / scale;
      const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
      const nextScale = scale * Math.exp(-dy * 0.0015);
      setView({ scale: nextScale, cx: ox - mx / nextScale, cy: oy - my / nextScale });
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return () => cv.removeEventListener('wheel', onWheel);
  }, [setView]);

  // ---- 拖拽平移 + 光标取值（直接写 DOM，不触发重渲染） ----
  const dragRef = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const probeSeqRef = useRef(0);
  const probeLastRef = useRef('');
  const showProbe = (text: string) => {
    if (probeRef.current) probeRef.current.textContent = text;
  };
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, cx: viewRef.current.cx, cy: viewRef.current.cy };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    const { scale } = viewRef.current;
    if (d) {
      setView({ scale, cx: d.cx - (e.clientX - d.x) / scale, cy: d.cy - (e.clientY - d.y) / scale });
      return;
    }
    if (!ready) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const { left, top } = visibleRect();
    const { W, H } = sizeRef.current;
    const x = Math.floor(left + (e.clientX - rect.left) / scale);
    const y = Math.floor(top + (e.clientY - rect.top) / scale);
    if (x < 0 || y < 0 || x >= W || y >= H) {
      probeLastRef.current = '';
      showProbe('');
      return;
    }
    const key = `${x},${y}`;
    if (key === probeLastRef.current) return;
    probeLastRef.current = key;
    const seq = ++probeSeqRef.current;
    void call({ type: 'pixel', x, y })
      .then((res) => {
        if (res.type !== 'pixel' || seq !== probeSeqRef.current) return;
        const [r, g, b] = res.rgb;
        const v = r === g && g === b ? pickRef.current(`灰度 ${r}`, `Gray ${r}`) : `RGB(${r}, ${g}, ${b})`;
        showProbe(`X ${res.x} · Y ${res.y} · ${v}`);
      })
      .catch(() => {});
  };
  const onPointerUp = () => {
    dragRef.current = null;
  };

  // 键盘：+ - 缩放、0 适应、1 原始像素（← → 切图由外层处理）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const v = viewRef.current;
      if (e.key === '+' || e.key === '=') setView({ ...v, scale: v.scale * 1.5 });
      else if (e.key === '-') setView({ ...v, scale: v.scale / 1.5 });
      else if (e.key === '0') fit();
      else if (e.key === '1') setView({ ...v, scale: 1 });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fit, setView]);

  const exportVisible = useCallback(async () => {
    const { W, H } = sizeRef.current;
    const { left, top, vw, vh } = visibleRect();
    const x = Math.max(0, Math.floor(left));
    const y = Math.max(0, Math.floor(top));
    const w = Math.min(W - x, Math.ceil(vw));
    const h = Math.min(H - y, Math.ceil(vh));
    if (w <= 0 || h <= 0) return;
    if (w * h > MAX_EXPORT_PIXELS) {
      onNotify(pick(`当前视窗区域 ${w}×${h} 太大，请放大到 ${Math.round(MAX_EXPORT_PIXELS / 1e6)}M 像素以内再导出`, `Region ${w}×${h} too large; zoom in first`));
      return;
    }
    setExporting(true);
    try {
      const res = await call({ type: 'export', x, y, w, h });
      if (res.type !== 'export') return;
      const base = filename.replace(/\.[^.]+$/, '');
      await saveBlobInPlaceOrAs({ blob: res.blob, filename: `${base}_x${x}_y${y}_${w}x${h}.png`, forceSaveAs: true });
      sfx.success();
      onNotify(pick(`已导出原始分辨率区域 ${w}×${h}（起点 ${x}, ${y}）`, `Exported ${w}×${h} region at native resolution`));
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') onNotify(pick('导出失败', 'Export failed'));
    } finally {
      setExporting(false);
    }
  }, [call, filename, onNotify, pick]);

  const kindLabel =
    source.kind === 'bmp'
      ? `${source.bmp.bpp === 8 ? (source.bmp.grayscale ? pick('8 位灰度', '8-bit gray') : pick('8 位调色板', '8-bit palette')) : `${source.bmp.bpp} ${pick('位', 'bit')}`} BMP`
      : getExtension(filename).toUpperCase();
  const btn = 'inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer disabled:opacity-50';
  const activeGalleryIdx = gallery.findIndex((g) => g.id === tabId);

  return (
    <div className="relative flex min-h-[420px] flex-1 flex-col gap-2.5" data-huge-viewer="">
      <ToolbarHost slot={toolbarSlot}>
      <div data-huge-toolbar="" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={fit} className={btn} title={pick('适应窗口（0 / 双击）', 'Fit (0 / double-click)')}>
            <Maximize className="h-3 w-3" />
            {pick('适应窗口', 'Fit')}
          </button>
          <button type="button" onClick={() => setView({ ...viewRef.current, scale: 1 })} className={btn} title={pick('原始像素 1:1（快捷键 1）', 'Actual pixels (1)')}>
            <Scan className="h-3 w-3" />
            1:1
          </button>
          <button type="button" onClick={() => setView({ ...viewRef.current, scale: viewRef.current.scale / 1.5 })} className={btn}>
            <ZoomOut className="h-3 w-3" />
          </button>
          <span ref={zoomLabelRef} className="w-16 text-center font-mono-tabular text-[11px] text-slate-300" data-huge-zoom="">
            —
          </span>
          <button type="button" onClick={() => setView({ ...viewRef.current, scale: viewRef.current.scale * 1.5 })} className={btn}>
            <ZoomIn className="h-3 w-3" />
          </button>
          <button type="button" disabled={!ready || exporting} onClick={() => void exportVisible()} className={btn} title={pick('把当前看到的区域按原始分辨率另存为 PNG', 'Save visible region at native resolution')}>
            <Crop className="h-3 w-3" />
            {exporting ? pick('导出中…', 'Exporting…') : pick('导出当前区域（原始分辨率）', 'Export region')}
          </button>
          <button
            type="button"
            disabled
            data-ocr-disabled-huge=""
            title={pick('超大图识字将在后续版本支持', 'OCR for huge images is planned for Phase 2')}
            className={`${btn} cursor-not-allowed opacity-45`}
          >
            <ScanText className="h-3 w-3" />
            <span>{pick('识字', 'OCR')}</span>
          </button>
        </div>
        <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] text-amber-100">
          {pick('超大图片 · 只读查看', 'Huge image · read-only')}
        </span>
      </div>
      </ToolbarHost>

      <div ref={stageRef} className="relative min-h-[300px] w-full flex-1 overflow-hidden rounded-2xl border border-white/10 bg-[#05070d]">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
          style={{ touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => {
            probeLastRef.current = '';
            showProbe('');
          }}
          onDoubleClick={fit}
        />
        {!ready && !error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-xs text-slate-300">
            <Loader2 className="h-5 w-5 animate-spin text-sky-300" />
            <span data-huge-progress="">
              {source.kind === 'bmp' ? pick(`后台流式读取并生成预览… ${progress}%`, `Streaming preview… ${progress}%`) : pick('后台解码大图…', 'Decoding in background…')}
            </span>
            {source.kind === 'bmp' && (
              <div className="h-1.5 w-64 overflow-hidden rounded-full bg-white/10">
                <div className="h-full bg-sky-400 transition-[width]" style={{ width: `${progress}%` }} />
              </div>
            )}
          </div>
        )}
        {error && <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-rose-200">{error}</div>}
        <div
          ref={nativeRef}
          hidden
          data-huge-native=""
          className="pointer-events-none absolute right-3 top-3 rounded-lg border border-white/10 bg-black/60 px-2 py-1 text-[10px] text-slate-200"
        />
        {gallery.length > 1 && activeGalleryIdx >= 0 && (
          <>
            <button
              type="button"
              onClick={() => onSelectTab(gallery[(activeGalleryIdx - 1 + gallery.length) % gallery.length].id)}
              className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-black/55 p-2 text-white hover:bg-black/75 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onSelectTab(gallery[(activeGalleryIdx + 1) % gallery.length].id)}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-black/55 p-2 text-white hover:bg-black/75 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </>
        )}
      </div>

      <div data-status-bar={statusOverlay ? 'overlay' : 'bar'} className={statusOverlay ? STATUS_OVERLAY_CLASS : STATUS_BAR_CLASS}>
        <div className="flex flex-wrap items-center gap-3">
          <span>
            {W0.toLocaleString()} × {H0.toLocaleString()} px
          </span>
          <span>{pick(`${((W0 * H0) / 1e8).toFixed(2)} 亿像素`, `${((W0 * H0) / 1e6).toFixed(0)} MP`)}</span>
          <span>{kindLabel}</span>
          <span>{formatBytes(file.size)}</span>
          {ready && <span>{pick(`预览 1/${factor}（区域平均）`, `Preview 1/${factor}`)}</span>}
        </div>
        <div data-huge-probe="">
          <span ref={probeRef} className="text-slate-300" />
          <span className="ml-2">{pick('滚轮缩放 · 拖拽平移 · 双击适应', 'Wheel zoom · drag · double-click fit')}</span>
        </div>
      </div>
    </div>
  );
};
