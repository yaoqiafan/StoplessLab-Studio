/**
 * 超大图片后台线程：生成预览金字塔、按 512×512 瓦片读取原始像素、取单个像素值、导出区域 PNG。
 * 全部在 Worker 里做，主线程只负责把现成的 ImageBitmap 画到屏幕上，拖拽缩放不会卡。
 */
import { convertBmpRows, decodeBmpPreview, decodeBmpRegion, readBmpPixel, readBmpRows, TILE_SIZE, type BmpInfo } from './hugeImage';

export type WorkerRequest =
  | { type: 'open'; id: number; file: Blob; bmp: BmpInfo | null; maxSide: number }
  | { type: 'tiles'; id: number; ty: number; txs: number[] }
  | { type: 'pixel'; id: number; x: number; y: number }
  | { type: 'export'; id: number; x: number; y: number; w: number; h: number };

/** 预览的一级：切成 ≤1024² 的块，绘制时只画可见块（避免每帧上传整张大位图到 GPU） */
export interface PreviewLevel {
  factor: number;
  width: number;
  height: number;
  chunks: Array<{ x: number; y: number; bitmap: ImageBitmap }>;
}
export const CHUNK = 1024;

export type WorkerResponse =
  | { type: 'progress'; pct: number }
  | { type: 'opened'; id: number; width: number; height: number; levels: PreviewLevel[] }
  | { type: 'tiles'; id: number; ty: number; tiles: Array<{ tx: number; bitmap: ImageBitmap }> }
  | { type: 'pixel'; id: number; x: number; y: number; rgb: [number, number, number] }
  | { type: 'export'; id: number; blob: Blob }
  | { type: 'error'; id: number; message: string };

type Source =
  | { kind: 'bmp'; file: Blob; info: BmpInfo; width: number; height: number }
  | { kind: 'img'; bitmap: ImageBitmap; width: number; height: number };

const ctx = self as unknown as {
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
};

let src: Source | null = null;

async function buildLevels(base: ImageBitmap, baseFactor: number): Promise<Array<{ bitmap: ImageBitmap; factor: number }>> {
  // 预览金字塔：每级减半直到最长边 ≤ 512；缩小显示时取接近屏幕分辨率的一级，GPU 绘制几乎零开销
  const levels = [{ bitmap: base, factor: baseFactor }];
  let cur = base;
  let factor = baseFactor;
  while (Math.max(cur.width, cur.height) > 512) {
    const w = Math.max(1, Math.round(cur.width / 2));
    const h = Math.max(1, Math.round(cur.height / 2));
    cur = await createImageBitmap(cur, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
    factor *= 2;
    levels.push({ bitmap: cur, factor });
  }
  return levels;
}

async function handle(m: WorkerRequest): Promise<void> {
  switch (m.type) {
    case 'open': {
      let base: ImageBitmap;
      let factor: number;
      if (m.bmp) {
        const { image, factor: f } = await decodeBmpPreview(m.file, m.bmp, m.maxSide, (pct) => ctx.postMessage({ type: 'progress', pct }));
        base = await createImageBitmap(image);
        factor = f;
        src = { kind: 'bmp', file: m.file, info: m.bmp, width: m.bmp.width, height: m.bmp.height };
      } else {
        const full = await createImageBitmap(m.file);
        src = { kind: 'img', bitmap: full, width: full.width, height: full.height };
        factor = Math.max(1, Math.ceil(Math.max(full.width, full.height) / m.maxSide));
        base = await createImageBitmap(full, {
          resizeWidth: Math.ceil(full.width / factor),
          resizeHeight: Math.ceil(full.height / factor),
          resizeQuality: 'high',
        });
        ctx.postMessage({ type: 'progress', pct: 100 });
      }
      const raw = await buildLevels(base, factor);
      const levels: PreviewLevel[] = [];
      for (const l of raw) {
        const { width, height } = l.bitmap;
        const chunks: PreviewLevel['chunks'] = [];
        if (l.bitmap.width <= CHUNK && l.bitmap.height <= CHUNK) chunks.push({ x: 0, y: 0, bitmap: l.bitmap });
        else {
          for (let y = 0; y < l.bitmap.height; y += CHUNK)
            for (let x = 0; x < l.bitmap.width; x += CHUNK)
              chunks.push({ x, y, bitmap: await createImageBitmap(l.bitmap, x, y, Math.min(CHUNK, l.bitmap.width - x), Math.min(CHUNK, l.bitmap.height - y)) });
          l.bitmap.close();
        }
        levels.push({ factor: l.factor, width, height, chunks });
      }
      ctx.postMessage(
        { type: 'opened', id: m.id, width: src.width, height: src.height, levels },
        levels.flatMap((l) => l.chunks.map((c) => c.bitmap)),
      );
      return;
    }
    case 'tiles': {
      if (!src) throw new Error('not opened');
      const y = m.ty * TILE_SIZE;
      const h = Math.min(TILE_SIZE, src.height - y);
      const tiles: Array<{ tx: number; bitmap: ImageBitmap }> = [];
      if (src.kind === 'bmp') {
        // 同一行瓦片共用一次读取
        const { buf, frA } = await readBmpRows(src.file, src.info, y, h);
        for (const tx of m.txs) {
          const x = tx * TILE_SIZE;
          const w = Math.min(TILE_SIZE, src.width - x);
          tiles.push({ tx, bitmap: await createImageBitmap(convertBmpRows(buf, frA, src.info, x, y, w, h)) });
        }
      } else {
        for (const tx of m.txs) {
          const x = tx * TILE_SIZE;
          const w = Math.min(TILE_SIZE, src.width - x);
          tiles.push({ tx, bitmap: await createImageBitmap(src.bitmap, x, y, w, h) });
        }
      }
      ctx.postMessage({ type: 'tiles', id: m.id, ty: m.ty, tiles }, tiles.map((t) => t.bitmap));
      return;
    }
    case 'pixel': {
      if (!src) throw new Error('not opened');
      let rgb: [number, number, number];
      if (src.kind === 'bmp') {
        rgb = await readBmpPixel(src.file, src.info, m.x, m.y);
      } else {
        const c = new OffscreenCanvas(1, 1);
        const c2 = c.getContext('2d', { willReadFrequently: true })!;
        c2.drawImage(src.bitmap, m.x, m.y, 1, 1, 0, 0, 1, 1);
        const d = c2.getImageData(0, 0, 1, 1).data;
        rgb = [d[0], d[1], d[2]];
      }
      ctx.postMessage({ type: 'pixel', id: m.id, x: m.x, y: m.y, rgb });
      return;
    }
    case 'export': {
      if (!src) throw new Error('not opened');
      const c = new OffscreenCanvas(m.w, m.h);
      const c2 = c.getContext('2d')!;
      if (src.kind === 'bmp') c2.putImageData(await decodeBmpRegion(src.file, src.info, m.x, m.y, m.w, m.h), 0, 0);
      else c2.drawImage(src.bitmap, m.x, m.y, m.w, m.h, 0, 0, m.w, m.h);
      const blob = await c.convertToBlob({ type: 'image/png' });
      ctx.postMessage({ type: 'export', id: m.id, blob });
      return;
    }
  }
}

ctx.onmessage = (e) => {
  const m = e.data;
  handle(m).catch((err: unknown) => {
    ctx.postMessage({ type: 'error', id: m.id, message: err instanceof Error ? err.message : String(err) });
  });
};
