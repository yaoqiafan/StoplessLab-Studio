/**
 * 专用 OCR Web Worker（PP-OCRv4 Mobile + onnxruntime-web/wasm 单线程）
 *
 * - 同源打包 .wasm（通过 ?url 交由 Vite 输出到 /assets/，由 sw.js 自动离线缓存）
 * - 显式 ort.env.wasm.numThreads = 1（无 COOP/COEP 警告）
 * - 多源下载 + 流式进度 + SHA-256 严格校验后写入 CacheStorage (stopless-ocr-v1)
 * - 纯 TS 双线性缩放 + DBNet 水平框检测（含超长图重叠切片）+ Rec 识别与 CTC 单字 X 映射
 */
import * as ort from 'onnxruntime-web/wasm';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import {
  OCR_CACHE_NAME,
  OCR_MODEL_ASSETS,
  OCR_MODELS_TOTAL_BYTES,
  ocrCacheRequestUrl,
  type OcrModelAsset,
} from './ocrManifest';
import {
  decodeCtcLine,
  extractDetBoxes,
  mergeSlicedBoxes,
  parseOcrDictionary,
  planDetSlices,
  sortLinesReadingOrder,
  verifyAssetIntegrity,
  type DetBoxWithScore,
} from './ocrPostprocess';
import type { OcrLine, OcrRect, OcrWorkerRequest, OcrWorkerResponse } from './ocrTypes';

// 仅使用 WASM 单线程后端，避免无跨源隔离时的 SharedArrayBuffer 回退警告
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: ortWasmUrl };

interface WorkerScopeLike {
  location?: { origin?: string };
  onmessage: ((ev: MessageEvent<OcrWorkerRequest>) => void) | null;
  postMessage: (msg: OcrWorkerResponse) => void;
}
const workerSelf = globalThis as unknown as WorkerScopeLike;

let detSession: ort.InferenceSession | null = null;
let recSession: ort.InferenceSession | null = null;
let dictionary: string[] | null = null;
/** 下载时连续多久收不到数据视为卡住 */
const STALL_TIMEOUT_MS = 30_000;
/** 正在进行的模型加载（下载 + 建会话）：多个请求共用同一次，避免重复下载与会话泄漏 */
let sessionsPromise: Promise<void> | null = null;
/** 正在进行的那次加载是否允许下载 */
let sessionsPromiseAllowsDownload = false;
/** 等待模型加载的请求 id：下载进度发给每一个，主线程哪个任务都能看到进度 */
const loadWaiters = new Set<number>();
/** 识别请求串行执行：同一时刻只有一个 session.run；排队中被更新请求取代的直接丢弃 */
let recognizeChain: Promise<void> = Promise.resolve();
let latestRecognizeId = 0;

/** 实测 PP-OCRv4 Rec 宽度下采样步长（初始化后也可按输出维度自适应验证） */
let recStride = 8;

function post(msg: OcrWorkerResponse): void {
  workerSelf.postMessage(msg);
}

// ---------------------------------------------------------------------------
// CacheStorage 读取 / 多源流式下载 / SHA-256 校验
// ---------------------------------------------------------------------------

async function areAllModelsCached(): Promise<boolean> {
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

async function clearModelsCache(): Promise<void> {
  if (detSession) {
    await detSession.release().catch(() => {});
    detSession = null;
  }
  if (recSession) {
    await recSession.release().catch(() => {});
    recSession = null;
  }
  dictionary = null;
  if (typeof caches !== 'undefined') {
    await caches.delete(OCR_CACHE_NAME).catch(() => {});
  }
}

async function fetchWithProgress(
  url: string,
  expectedBytes: number,
  onBytes: (delta: number) => void,
): Promise<Uint8Array> {
  // 「卡住」超时而不是总时长超时：连接或下载过程中连续 STALL_TIMEOUT_MS 收不到任何数据才放弃，
  // 慢网（例如 1 Mbps 下载 10.8 MB）只要一直有数据就能下完
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const armStallTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => ctrl.abort(), STALL_TIMEOUT_MS);
  };
  armStallTimer();
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', signal: ctrl.signal });
    armStallTimer();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // 防止同源 SPA fallback 返回 index.html（200 text/html）
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    if (ct.includes('text/html')) throw new Error('unexpected HTML response');

    if (!res.body) {
      const buf = new Uint8Array(await res.arrayBuffer());
      onBytes(buf.byteLength);
      return buf;
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      armStallTimer();
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        onBytes(value.byteLength);
        // 防止异常无限流超出预期大小过多
        if (received > expectedBytes * 1.5 + 1024 * 1024) {
          await reader.cancel().catch(() => {});
          throw new Error('response exceeds expected asset size');
        }
      }
    }
    const out = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function loadAssetBytes(
  asset: OcrModelAsset,
  allowDownload: boolean,
  onProgressBytes: (downloadedForAsset: number) => void,
): Promise<Uint8Array> {
  const cacheKey = ocrCacheRequestUrl(asset.filename);
  const cache = typeof caches !== 'undefined' ? await caches.open(OCR_CACHE_NAME).catch(() => null) : null;

  // 1. 先查 CacheStorage（写入时已校验 SHA-256；读出时核对精确字节数，异常则删掉重下）
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const buf = new Uint8Array(await hit.arrayBuffer());
      if (buf.byteLength === asset.bytes) {
        onProgressBytes(asset.bytes);
        return buf;
      }
      await cache.delete(cacheKey).catch(() => {});
    }
  }

  if (!allowDownload) {
    throw new Error('NEEDS_DOWNLOAD');
  }

  // 2. 候选下载源：同源 /ocr/<filename>（私有内网部署优先）→ 清单中的固定版本公开源
  const candidates: string[] = [];
  const origin = workerSelf.location?.origin;
  if (origin && origin !== 'null') {
    candidates.push(`${origin}/ocr/${asset.filename}`);
  }
  candidates.push(...asset.urls);

  const errors: string[] = [];
  for (const url of candidates) {
    let curAssetBytes = 0;
    try {
      const bytes = await fetchWithProgress(url, asset.bytes, (delta) => {
        curAssetBytes = Math.min(asset.bytes, curAssetBytes + delta);
        onProgressBytes(curAssetBytes);
      });
      const check = await verifyAssetIntegrity(bytes, asset.bytes, asset.sha256);
      if (!check.ok) {
        errors.push(`${url}: ${check.reason}`);
        onProgressBytes(0);
        continue;
      }
      // SHA-256 与字节数完全一致才写入 CacheStorage
      if (cache) {
        const mime = asset.filename.endsWith('.txt') ? 'text/plain; charset=utf-8' : 'application/octet-stream';
        const resp = new Response(bytes.slice().buffer, {
          headers: { 'Content-Type': mime, 'Content-Length': String(bytes.byteLength) },
        });
        await cache.put(cacheKey, resp).catch(() => {});
      }
      onProgressBytes(asset.bytes);
      return bytes;
    } catch (err) {
      errors.push(`${url}: ${err instanceof Error ? err.message : String(err)}`);
      onProgressBytes(0);
    }
  }

  throw new Error(`DOWNLOAD_FAILED:${asset.filename}: ${errors.join(' | ')}`);
}

async function ensureSessions(reqId: number, allowDownload: boolean): Promise<void> {
  if (detSession && recSession && dictionary) return;
  loadWaiters.add(reqId);
  try {
    // 已有一次「只读缓存」的加载在进行，而这次允许下载：等它结束（成功就直接用，失败不算我们的失败），再按需自己下载
    if (sessionsPromise && allowDownload && !sessionsPromiseAllowsDownload) {
      await sessionsPromise.catch(() => {});
      if (detSession && recSession && dictionary) return;
    }
    if (!sessionsPromise) {
      sessionsPromiseAllowsDownload = allowDownload;
      sessionsPromise = loadSessions(allowDownload).finally(() => {
        sessionsPromise = null;
      });
    }
    await sessionsPromise;
  } finally {
    loadWaiters.delete(reqId);
  }
}

function postToLoadWaiters(msg: { stage: 'downloading' | 'initializing'; pct: number; file?: string }): void {
  for (const id of loadWaiters) post({ type: 'progress', id, ...msg });
}

async function loadSessions(allowDownload: boolean): Promise<void> {

  const perAssetDone = new Map<string, number>();
  let lastPct = -1;
  const emitDownloadPct = (file: string) => {
    let totalDone = 0;
    for (const v of perAssetDone.values()) totalDone += v;
    const pct = Math.min(99, Math.round((totalDone / OCR_MODELS_TOTAL_BYTES) * 100));
    if (pct !== lastPct) {
      lastPct = pct;
      postToLoadWaiters({ stage: 'downloading', pct, file });
    }
  };

  const loaded = new Map<OcrModelAsset['id'], Uint8Array>();
  for (const asset of OCR_MODEL_ASSETS) {
    perAssetDone.set(asset.id, 0);
    const bytes = await loadAssetBytes(asset, allowDownload, (n) => {
      perAssetDone.set(asset.id, n);
      emitDownloadPct(asset.filename);
    });
    loaded.set(asset.id, bytes);
  }

  postToLoadWaiters({ stage: 'initializing', pct: 100 });

  const dictText = new TextDecoder('utf-8').decode(loaded.get('dict')!);
  dictionary = parseOcrDictionary(dictText);

  const sessionOpts: ort.InferenceSession.SessionOptions = {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  };
  const det = await ort.InferenceSession.create(loaded.get('det')!, sessionOpts);
  const rec = await ort.InferenceSession.create(loaded.get('rec')!, sessionOpts);
  detSession = det;
  recSession = rec;
}

// ---------------------------------------------------------------------------
// 图像双线性缩放与预处理（纯内存计算，零 DOM / Canvas 依赖）
// ---------------------------------------------------------------------------

/** Det 预处理：从原图 [srcW, srcH] 截取 [0, sliceY, srcW, sliceH] 缩放到 [dstW, dstH]，输出 BGR CHW 归一化张量 */
function buildDetTensor(
  rgba: Uint8ClampedArray,
  srcW: number,
  sliceY: number,
  sliceH: number,
  dstW: number,
  dstH: number,
): Float32Array {
  const plane = dstW * dstH;
  const out = new Float32Array(3 * plane);
  // PaddleOCR 标准 Det 归一化参数（按 BGR 通道序：B->0.485, G->0.456, R->0.406）
  const mean0 = 0.485;
  const mean1 = 0.456;
  const mean2 = 0.406;
  const invStd0 = 1 / (255 * 0.229);
  const invStd1 = 1 / (255 * 0.224);
  const invStd2 = 1 / (255 * 0.225);
  const off0 = -mean0 / 0.229;
  const off1 = -mean1 / 0.224;
  const off2 = -mean2 / 0.225;

  const scaleX = srcW / dstW;
  const scaleY = sliceH / dstH;
  const maxSrcX = srcW - 1;
  const maxSrcY = sliceY + sliceH - 1;

  for (let dy = 0; dy < dstH; dy++) {
    const syF = sliceY + (dy + 0.5) * scaleY - 0.5;
    const sy0 = Math.max(sliceY, Math.min(maxSrcY, Math.floor(syF)));
    const sy1 = Math.min(maxSrcY, sy0 + 1);
    const wy1 = Math.max(0, Math.min(1, syF - sy0));
    const wy0 = 1 - wy1;
    const row0 = sy0 * srcW * 4;
    const row1 = sy1 * srcW * 4;
    const dstRow = dy * dstW;

    for (let dx = 0; dx < dstW; dx++) {
      const sxF = (dx + 0.5) * scaleX - 0.5;
      const sx0 = Math.max(0, Math.min(maxSrcX, Math.floor(sxF)));
      const sx1 = Math.min(maxSrcX, sx0 + 1);
      const wx1 = Math.max(0, Math.min(1, sxF - sx0));
      const wx0 = 1 - wx1;

      const i00 = row0 + sx0 * 4;
      const i01 = row0 + sx1 * 4;
      const i10 = row1 + sx0 * 4;
      const i11 = row1 + sx1 * 4;

      const w00 = wy0 * wx0;
      const w01 = wy0 * wx1;
      const w10 = wy1 * wx0;
      const w11 = wy1 * wx1;

      // 透明底合成白色背景（避免透明 PNG 黑字变全黑导致漏检）
      const a00 = rgba[i00 + 3] / 255;
      const a01 = rgba[i01 + 3] / 255;
      const a10 = rgba[i10 + 3] / 255;
      const a11 = rgba[i11 + 3] / 255;

      const r =
        (rgba[i00] * a00 + 255 * (1 - a00)) * w00 +
        (rgba[i01] * a01 + 255 * (1 - a01)) * w01 +
        (rgba[i10] * a10 + 255 * (1 - a10)) * w10 +
        (rgba[i11] * a11 + 255 * (1 - a11)) * w11;
      const g =
        (rgba[i00 + 1] * a00 + 255 * (1 - a00)) * w00 +
        (rgba[i01 + 1] * a01 + 255 * (1 - a01)) * w01 +
        (rgba[i10 + 1] * a10 + 255 * (1 - a10)) * w10 +
        (rgba[i11 + 1] * a11 + 255 * (1 - a11)) * w11;
      const b =
        (rgba[i00 + 2] * a00 + 255 * (1 - a00)) * w00 +
        (rgba[i01 + 2] * a01 + 255 * (1 - a01)) * w01 +
        (rgba[i10 + 2] * a10 + 255 * (1 - a10)) * w10 +
        (rgba[i11 + 2] * a11 + 255 * (1 - a11)) * w11;

      const p = dstRow + dx;
      out[p] = b * invStd0 + off0;
      out[plane + p] = g * invStd1 + off1;
      out[plane * 2 + p] = r * invStd2 + off2;
    }
  }
  return out;
}

const REC_HEIGHT = 48;
const REC_MAX_WIDTH = 1920;

/** Rec 预处理：按框高缩放到 48px，实际有效宽度为 scaledW，右侧补白 0 到 paddedW，BGR [-1, 1] */
function fillRecBatchItem(
  target: Float32Array,
  batchOffset: number,
  rgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  box: OcrRect,
  scaledW: number,
  paddedW: number,
): void {
  const plane = REC_HEIGHT * paddedW;
  const maxSrcX = srcW - 1;
  const maxSrcY = srcH - 1;
  const scaleX = box.w / scaledW;
  const scaleY = box.h / REC_HEIGHT;

  for (let dy = 0; dy < REC_HEIGHT; dy++) {
    const syF = box.y + (dy + 0.5) * scaleY - 0.5;
    const sy0 = Math.max(0, Math.min(maxSrcY, Math.floor(syF)));
    const sy1 = Math.min(maxSrcY, sy0 + 1);
    const wy1 = Math.max(0, Math.min(1, syF - sy0));
    const wy0 = 1 - wy1;
    const row0 = sy0 * srcW * 4;
    const row1 = sy1 * srcW * 4;
    const dstRow = batchOffset + dy * paddedW;

    for (let dx = 0; dx < scaledW; dx++) {
      const sxF = box.x + (dx + 0.5) * scaleX - 0.5;
      const sx0 = Math.max(0, Math.min(maxSrcX, Math.floor(sxF)));
      const sx1 = Math.min(maxSrcX, sx0 + 1);
      const wx1 = Math.max(0, Math.min(1, sxF - sx0));
      const wx0 = 1 - wx1;

      const i00 = row0 + sx0 * 4;
      const i01 = row0 + sx1 * 4;
      const i10 = row1 + sx0 * 4;
      const i11 = row1 + sx1 * 4;

      const w00 = wy0 * wx0;
      const w01 = wy0 * wx1;
      const w10 = wy1 * wx0;
      const w11 = wy1 * wx1;

      const a00 = rgba[i00 + 3] / 255;
      const a01 = rgba[i01 + 3] / 255;
      const a10 = rgba[i10 + 3] / 255;
      const a11 = rgba[i11 + 3] / 255;

      const r =
        (rgba[i00] * a00 + 255 * (1 - a00)) * w00 +
        (rgba[i01] * a01 + 255 * (1 - a01)) * w01 +
        (rgba[i10] * a10 + 255 * (1 - a10)) * w10 +
        (rgba[i11] * a11 + 255 * (1 - a11)) * w11;
      const g =
        (rgba[i00 + 1] * a00 + 255 * (1 - a00)) * w00 +
        (rgba[i01 + 1] * a01 + 255 * (1 - a01)) * w01 +
        (rgba[i10 + 1] * a10 + 255 * (1 - a10)) * w10 +
        (rgba[i11 + 1] * a11 + 255 * (1 - a11)) * w11;
      const b =
        (rgba[i00 + 2] * a00 + 255 * (1 - a00)) * w00 +
        (rgba[i01 + 2] * a01 + 255 * (1 - a01)) * w01 +
        (rgba[i10 + 2] * a10 + 255 * (1 - a10)) * w10 +
        (rgba[i11 + 2] * a11 + 255 * (1 - a11)) * w11;

      const p = dstRow + dx;
      target[p] = b / 127.5 - 1;
      target[plane + p] = g / 127.5 - 1;
      target[plane * 2 + p] = r / 127.5 - 1;
    }
  }
}

// ---------------------------------------------------------------------------
// 完整推理流水线：Det（含长图切片） → 批量 Rec → CTC 单字坐标 → 阅读顺序排序
// ---------------------------------------------------------------------------

async function runOcr(reqId: number, rgbaBuf: ArrayBuffer, width: number, height: number): Promise<OcrLine[]> {
  if (!detSession || !recSession || !dictionary) {
    throw new Error('OCR sessions not initialized');
  }
  const rgba = new Uint8ClampedArray(rgbaBuf);
  const detInputName = detSession.inputNames[0];
  const detOutputName = detSession.outputNames[0];
  const recInputName = recSession.inputNames[0];
  const recOutputName = recSession.outputNames[0];

  // 1. Det 文本检测（超长图自动按 1024px 重叠分片）
  const slices = planDetSlices(width, height, 1024, 120);
  const allBoxes: DetBoxWithScore[] = [];
  const maxDetSide = 960;

  for (let si = 0; si < slices.length; si++) {
    const sl = slices[si];
    const ratio = Math.min(1, maxDetSide / Math.max(width, sl.h));
    const dstW = Math.max(32, Math.round((width * ratio) / 32) * 32);
    const dstH = Math.max(32, Math.round((sl.h * ratio) / 32) * 32);

    const detData = buildDetTensor(rgba, width, sl.y, sl.h, dstW, dstH);
    const detTensor = new ort.Tensor('float32', detData, [1, 3, dstH, dstW]);
    const detOutMap = await detSession.run({ [detInputName]: detTensor });
    const detOut = detOutMap[detOutputName];
    const probMap = detOut.data as Float32Array;
    const outH = detOut.dims[2];
    const outW = detOut.dims[3];

    const sliceBoxes = extractDetBoxes(probMap, outW, outH, width, sl.h);
    for (const item of sliceBoxes) {
      allBoxes.push({
        score: item.score,
        box: {
          x: item.box.x,
          y: item.box.y + sl.y,
          w: item.box.w,
          h: item.box.h,
        },
      });
    }
    post({
      type: 'progress',
      id: reqId,
      stage: 'recognizing',
      pct: Math.round(((si + 1) / slices.length) * 30),
    });
  }

  const mergedBoxes = slices.length > 1 ? mergeSlicedBoxes(allBoxes) : allBoxes;
  if (mergedBoxes.length === 0) return [];

  // 2. Rec 文本识别：按宽高比排序后分批（每批最多 6 个），减少批内右侧补白浪费
  const jobs = mergedBoxes.map((item) => {
    const scaledW = Math.max(16, Math.min(REC_MAX_WIDTH, Math.round((item.box.w / Math.max(1, item.box.h)) * REC_HEIGHT)));
    return { ...item, scaledW };
  });
  jobs.sort((a, b) => a.scaledW - b.scaledW);

  const BATCH_SIZE = 6;
  const recognized: OcrLine[] = [];

  for (let i = 0; i < jobs.length; i += BATCH_SIZE) {
    const batch = jobs.slice(i, i + BATCH_SIZE);
    const maxW = batch[batch.length - 1].scaledW;
    // 对齐到 8 的倍数（PP-OCRv4 Rec 下采样步长实测为 8），最少 48px
    const paddedW = Math.max(48, Math.ceil(maxW / 8) * 8);
    const itemLen = 3 * REC_HEIGHT * paddedW;
    const batchData = new Float32Array(batch.length * itemLen);

    for (let bi = 0; bi < batch.length; bi++) {
      fillRecBatchItem(batchData, bi * itemLen, rgba, width, height, batch[bi].box, batch[bi].scaledW, paddedW);
    }

    const recTensor = new ort.Tensor('float32', batchData, [batch.length, 3, REC_HEIGHT, paddedW]);
    const recOutMap = await recSession.run({ [recInputName]: recTensor });
    const recOut = recOutMap[recOutputName];
    const logits = recOut.data as Float32Array;
    const numSteps = recOut.dims[1];
    const numClasses = recOut.dims[2];
    // 按实测输入宽度与输出时间步数自动校准步长 S
    if (numSteps > 0) recStride = paddedW / numSteps;

    for (let bi = 0; bi < batch.length; bi++) {
      const decoded = decodeCtcLine(
        logits,
        bi * numSteps * numClasses,
        numSteps,
        numClasses,
        dictionary,
        batch[bi].box,
        batch[bi].scaledW,
        recStride,
      );
      if (decoded.text && decoded.score >= 0.45) {
        recognized.push({
          text: decoded.text,
          box: batch[bi].box,
          chars: decoded.chars,
          score: decoded.score,
        });
      }
    }

    const doneCount = Math.min(jobs.length, i + batch.length);
    post({
      type: 'progress',
      id: reqId,
      stage: 'recognizing',
      pct: 30 + Math.round((doneCount / jobs.length) * 70),
    });
  }

  return sortLinesReadingOrder(recognized);
}

// ---------------------------------------------------------------------------
// Worker 消息分发
// ---------------------------------------------------------------------------

workerSelf.onmessage = async (ev: MessageEvent<OcrWorkerRequest>) => {
  const req = ev.data;
  try {
    if (req.type === 'checkCache') {
      const cached = await areAllModelsCached();
      post({ type: 'cacheStatus', id: req.id, cached });
      return;
    }

    if (req.type === 'clearCache') {
      await clearModelsCache();
      post({ type: 'cacheCleared', id: req.id });
      return;
    }

    if (req.type === 'warmup') {
      await ensureSessions(req.id, req.allowDownload);
      post({ type: 'warmedUp', id: req.id });
      return;
    }

    if (req.type === 'recognize') {
      latestRecognizeId = req.id;
      const run = recognizeChain.then(async () => {
        // 排队期间来了更新的识别请求（快速翻图）：这个已经过期，不再推理
        if (req.id !== latestRecognizeId) {
          post({ type: 'error', id: req.id, code: 'SUPERSEDED', message: 'superseded by a newer request' });
          return;
        }
        await handleRecognize(req);
      });
      recognizeChain = run.catch(() => {});
      await run;
    }
  } catch (err) {
    postError(req.id, err);
  }
};

async function handleRecognize(req: Extract<OcrWorkerRequest, { type: 'recognize' }>): Promise<void> {
  try {
    const t0 = performance.now();
    await ensureSessions(req.id, req.allowDownload);
    post({ type: 'progress', id: req.id, stage: 'recognizing', pct: 0 });
    const lines = await runOcr(req.id, req.rgba, req.width, req.height);
    post({
      type: 'result',
      id: req.id,
      result: {
        width: req.width,
        height: req.height,
        lines,
        durationMs: Math.round(performance.now() - t0),
      },
    });
  } catch (err) {
    postError(req.id, err);
  }
}

function postError(id: number, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  const code =
    msg === 'NEEDS_DOWNLOAD' ? 'NEEDS_DOWNLOAD' : msg.startsWith('DOWNLOAD_FAILED') ? 'DOWNLOAD_FAILED' : 'INFERENCE_FAILED';
  post({ type: 'error', id, code, message: msg });
}
