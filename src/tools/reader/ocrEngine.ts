/**
 * 主线程 OCR 调度器（单例）：
 * - 阅读器自有 localStorage 偏好（不依赖 userPrefs.ts，不带入首页模块）
 * - 懒启动 ocr.worker.ts；连续 3 分钟空闲或阅读器关闭时自动终止 Worker 回收内存
 * - 20 图 LRU 结果缓存；快速翻图时用递增 jobId 丢弃过期任务
 */
import { OCR_CACHE_NAME, OCR_MODEL_ASSETS, ocrCacheRequestUrl } from './ocrManifest';
import { offsetOcrLines } from './ocrPostprocess';
import type { OcrRect, OcrResult, OcrWorkerRequest, OcrWorkerResponse } from './ocrTypes';

const OCR_AUTO_KEY = 'stopless_reader_ocr_auto_v1';
const OCR_CONSENT_KEY = 'stopless_reader_ocr_consent_v1';
const OCR_MODE_KEY = 'stopless_reader_ocr_mode_v1';

/**
 * 识字方式：
 * - region（默认）：点「识字」后在图上框选一块区域，只识别这一块，文字多的图也很快；
 * - full：打开图片自动识别整张（受「自动识字」开关控制）。
 */
export type OcrMode = 'region' | 'full';

export function getOcrMode(): OcrMode {
  try {
    return window.localStorage.getItem(OCR_MODE_KEY) === 'full' ? 'full' : 'region';
  } catch {
    return 'region';
  }
}

export function setOcrMode(mode: OcrMode): void {
  try {
    window.localStorage.setItem(OCR_MODE_KEY, mode);
  } catch {
    /* ignore */
  }
}
const MAX_CACHE_ENTRIES = 20;
/** 连续无任务 3 分钟后终止 Worker，下次使用时从 CacheStorage 秒级重建 */
const IDLE_TERMINATE_MS = 3 * 60 * 1000;

/** 本次会话点过「暂不」后不再重复弹出首次下载提示 */
let sessionDismissedDownload = false;

export function getOcrAutoEnabled(): boolean {
  try {
    const v = window.localStorage.getItem(OCR_AUTO_KEY);
    return v === null ? true : v === '1';
  } catch {
    return true;
  }
}

export function setOcrAutoEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(OCR_AUTO_KEY, enabled ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export function hasOcrDownloadConsent(): boolean {
  try {
    return window.localStorage.getItem(OCR_CONSENT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setOcrDownloadConsent(consented: boolean): void {
  try {
    if (consented) window.localStorage.setItem(OCR_CONSENT_KEY, '1');
    else window.localStorage.removeItem(OCR_CONSENT_KEY);
  } catch {
    /* ignore */
  }
}

export function isOcrPromptDismissedThisSession(): boolean {
  return sessionDismissedDownload;
}

export function dismissOcrPromptThisSession(): void {
  sessionDismissedDownload = true;
}

/**
 * 在主线程直接检测 CacheStorage 是否已有全部模型（零 Worker 启动、零 WASM 下载！）。
 * 只有模型已缓存或用户点「下载」时才真正拉起 Worker。
 */
export async function checkOcrModelsCachedFast(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(OCR_CACHE_NAME);
    for (const asset of OCR_MODEL_ASSETS) {
      const res = await cache.match(ocrCacheRequestUrl(asset.filename));
      if (!res) return false;
      const len = Number(res.headers.get('Content-Length') ?? '0');
      if (len > 0 && len !== asset.bytes) return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 20 图 LRU 缓存 + Worker 单例生命周期管理
// ---------------------------------------------------------------------------

const lruCache = new Map<string, OcrResult>();

export function getCachedOcrResult(cacheKey: string): OcrResult | null {
  const hit = lruCache.get(cacheKey);
  if (!hit) return null;
  // 刷新 LRU 顺序
  lruCache.delete(cacheKey);
  lruCache.set(cacheKey, hit);
  return hit;
}

function putCachedOcrResult(cacheKey: string, result: OcrResult): void {
  if (lruCache.has(cacheKey)) lruCache.delete(cacheKey);
  lruCache.set(cacheKey, result);
  while (lruCache.size > MAX_CACHE_ENTRIES) {
    const oldest = lruCache.keys().next().value;
    if (oldest !== undefined) lruCache.delete(oldest);
    else break;
  }
}

export function clearOcrResultCache(): void {
  lruCache.clear();
}

type PendingCall = {
  resolve: (res: OcrWorkerResponse) => void;
  reject: (err: Error) => void;
  onProgress?: (stage: 'downloading' | 'initializing' | 'recognizing', pct: number) => void;
};

let worker: Worker | null = null;
let nextReqId = 1;
let idleTimer: number | null = null;
let idleMs = IDLE_TERMINATE_MS;
const pending = new Map<number, PendingCall>();

function resetIdleTimer(): void {
  if (idleTimer !== null) {
    window.clearTimeout(idleTimer);
    idleTimer = null;
  }
  if (!worker || pending.size > 0) return;
  idleTimer = window.setTimeout(() => {
    idleTimer = null;
    if (pending.size === 0) terminateOcrWorker();
  }, idleMs);
}

/** 仅用于测试调整空闲回收时长 */
export function setOcrIdleTimeoutMs(ms: number): void {
  idleMs = Math.max(500, ms);
  resetIdleTimer();
}

export function isOcrWorkerAlive(): boolean {
  return worker !== null;
}

export function terminateOcrWorker(): void {
  if (idleTimer !== null) {
    window.clearTimeout(idleTimer);
    idleTimer = null;
  }
  if (worker) {
    worker.terminate();
    worker = null;
  }
  for (const [, p] of pending) {
    p.reject(new Error('OCR_WORKER_TERMINATED'));
  }
  pending.clear();
}

function ensureWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./ocr.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (ev: MessageEvent<OcrWorkerResponse>) => {
    const msg = ev.data;
    const entry = pending.get(msg.id);
    if (!entry) return;
    if (msg.type === 'progress') {
      entry.onProgress?.(msg.stage, msg.pct);
      return;
    }
    pending.delete(msg.id);
    resetIdleTimer();
    if (msg.type === 'error') {
      const err = new Error(msg.message) as Error & { code?: string };
      err.code = msg.code;
      entry.reject(err);
    } else {
      entry.resolve(msg);
    }
  };
  w.onerror = () => {
    terminateOcrWorker();
  };
  worker = w;
  return w;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

function callWorker(
  req: DistributiveOmit<OcrWorkerRequest, 'id'>,
  transfer: Transferable[] = [],
  onProgress?: (stage: 'downloading' | 'initializing' | 'recognizing', pct: number) => void,
): Promise<OcrWorkerResponse> {
  const w = ensureWorker();
  if (idleTimer !== null) {
    window.clearTimeout(idleTimer);
    idleTimer = null;
  }
  const id = nextReqId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    w.postMessage({ ...req, id } as OcrWorkerRequest, transfer);
  });
}

export async function clearOcrModelCache(): Promise<void> {
  clearOcrResultCache();
  if (worker) {
    await callWorker({ type: 'clearCache' }).catch(() => {});
    terminateOcrWorker();
  } else if (typeof caches !== 'undefined') {
    await caches.delete(OCR_CACHE_NAME).catch(() => {});
  }
  // 清除模型后同时重置同意标记与本次会话提示，下次再明确提示用户下载
  setOcrDownloadConsent(false);
  sessionDismissedDownload = false;
}

export async function warmupOcrModels(
  onProgress?: (stage: 'downloading' | 'initializing' | 'recognizing', pct: number) => void,
): Promise<void> {
  const res = await callWorker({ type: 'warmup', allowDownload: true }, [], onProgress);
  if (res.type !== 'warmedUp') throw new Error('Unexpected warmup response');
}

/** 从原图 CanvasImageSource 提取未变换 RGBA 像素（不旋转、不裁剪、不含标注）；给了 region 时只取这一块 */
export function extractOriginalRgba(
  src: { el: CanvasImageSource; w: number; h: number },
  region?: OcrRect,
): {
  width: number;
  height: number;
  rgba: ArrayBuffer;
} {
  const r = region ?? { x: 0, y: 0, w: src.w, h: src.h };
  const cv = document.createElement('canvas');
  cv.width = r.w;
  cv.height = r.h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.drawImage(src.el, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  const imgData = ctx.getImageData(0, 0, r.w, r.h);
  return { width: r.w, height: r.h, rgba: imgData.data.buffer };
}

export interface RecognizeOptions {
  allowDownload: boolean;
  forceRefresh?: boolean;
  /** 只识别 source 中的这一块（框选识字）；结果坐标仍是整张 source 坐标 */
  region?: OcrRect;
  onProgress?: (stage: 'downloading' | 'initializing' | 'recognizing', pct: number) => void;
}

/**
 * 对原图执行一次 OCR（命中 20 图 LRU 时直接返回，不启动 Worker）。
 */
export async function recognizeOriginalImage(
  src: { el: CanvasImageSource; w: number; h: number },
  cacheKey: string,
  opts: RecognizeOptions,
): Promise<OcrResult> {
  if (!opts.forceRefresh) {
    const cached = getCachedOcrResult(cacheKey);
    if (cached) return cached;
  }

  const { width, height, rgba } = extractOriginalRgba(src, opts.region);
  const res = await callWorker(
    {
      type: 'recognize',
      allowDownload: opts.allowDownload,
      width,
      height,
      rgba,
    },
    [rgba],
    opts.onProgress,
  );
  if (res.type !== 'result') throw new Error('Unexpected OCR worker response');
  const result = opts.region
    ? {
        ...res.result,
        width: src.w,
        height: src.h,
        lines: offsetOcrLines(res.result.lines, opts.region.x, opts.region.y),
      }
    : res.result;
  putCachedOcrResult(cacheKey, result);
  return result;
}
