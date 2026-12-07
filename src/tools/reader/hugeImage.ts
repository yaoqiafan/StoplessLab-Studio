/**
 * 超大图片（如 16384×16384 晶圆 / 线扫原图）：
 * - 浏览器直接解码要占用 宽×高×4 字节内存，且画布有面积上限，常常显示不出来、很慢
 * - BMP（未压缩）自己按块流式读取：生成缩小的预览图（区域平均，避免晶圆周期纹理出现摩尔纹），
 *   放大时只读取可见区域的原始像素
 * - 其它格式（PNG / JPG / WebP）退回浏览器解码，再从解码结果裁剪区域
 */

/** 超过这个像素数就用超大图片查看器（只读） */
export const HUGE_IMAGE_PIXELS = 40_000_000;
/** 预览图最长边 */
export const PREVIEW_MAX_SIDE = 4096;
/** 单次读取原始像素区域的上限（像素数） */
export const MAX_REGION_PIXELS = 24_000_000;
/** 导出原始区域的上限 */
export const MAX_EXPORT_PIXELS = 64_000_000;
/** 原始像素瓦片边长 */
export const TILE_SIZE = 512;

export interface BmpInfo {
  width: number;
  height: number;
  bpp: 8 | 24 | 32;
  topDown: boolean;
  dataOffset: number;
  rowStride: number;
  /** 8 位调色板（RGBA 展开）；null 表示 24 / 32 位 */
  palette: Uint8Array | null;
  /** 调色板就是 0..255 灰度 */
  grayscale: boolean;
}

/** 解析未压缩 BMP 头；不支持的变体（RLE、1/4/16 位、位域非标准）返回 null，交给浏览器解码 */
export async function parseBmpHeader(file: Blob): Promise<BmpInfo | null> {
  if (file.size < 54) return null;
  const head = new DataView(await file.slice(0, Math.min(file.size, 1078 + 64)).arrayBuffer());
  if (head.getUint8(0) !== 0x42 || head.getUint8(1) !== 0x4d) return null;
  const dataOffset = head.getUint32(10, true);
  const dibSize = head.getUint32(14, true);
  if (dibSize < 40) return null;
  const width = head.getInt32(18, true);
  const rawH = head.getInt32(22, true);
  const bpp = head.getUint16(28, true);
  const compression = head.getUint32(30, true);
  if (width <= 0 || rawH === 0) return null;
  if (bpp !== 8 && bpp !== 24 && bpp !== 32) return null;
  // 0 = BI_RGB；3 / 6 = 位域，只接受 32 位标准 BGRA 掩码
  if (compression !== 0) {
    if (!(bpp === 32 && (compression === 3 || compression === 6) && dibSize >= 52)) return null;
    const r = head.getUint32(54, true);
    const g = head.getUint32(58, true);
    const b = head.getUint32(62, true);
    if (r !== 0x00ff0000 || g !== 0x0000ff00 || b !== 0x000000ff) return null;
  }
  const height = Math.abs(rawH);
  const rowStride = Math.floor((bpp * width + 31) / 32) * 4;
  if (dataOffset + rowStride * height > file.size) return null;

  let palette: Uint8Array | null = null;
  let grayscale = false;
  if (bpp === 8) {
    const used = head.getUint32(46, true) || 256;
    const palStart = 14 + dibSize;
    const palBytes = new Uint8Array(await file.slice(palStart, palStart + used * 4).arrayBuffer());
    palette = new Uint8Array(256 * 4);
    grayscale = true;
    for (let i = 0; i < 256; i++) {
      const has = i < used && i * 4 + 2 < palBytes.length;
      const b = has ? palBytes[i * 4] : i;
      const g = has ? palBytes[i * 4 + 1] : i;
      const r = has ? palBytes[i * 4 + 2] : i;
      palette[i * 4] = r;
      palette[i * 4 + 1] = g;
      palette[i * 4 + 2] = b;
      palette[i * 4 + 3] = 255;
      if (r !== i || g !== i || b !== i) grayscale = false;
    }
  }
  return { width, height, bpp: bpp as 8 | 24 | 32, topDown: rawH < 0, dataOffset, rowStride, palette, grayscale };
}

const CHUNK_BYTES = 16 * 1024 * 1024;

/**
 * 流式生成缩小预览：每 factor×factor 个原始像素取平均。
 * 按 16MB 分块读取，内存占用与原图大小无关。
 */
export async function decodeBmpPreview(
  file: Blob,
  info: BmpInfo,
  maxSide = PREVIEW_MAX_SIDE,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
): Promise<{ image: ImageData; factor: number }> {
  const { width: W, height: H, rowStride, bpp, palette } = info;
  const factor = Math.max(1, Math.ceil(Math.max(W, H) / maxSide));
  const pw = Math.ceil(W / factor);
  const ph = Math.ceil(H / factor);
  const out = new ImageData(pw, ph);
  const dst = out.data;
  const accR = new Uint32Array(pw);
  const accG = new Uint32Array(pw);
  const accB = new Uint32Array(pw);
  // 每个预览列覆盖的原始列数（最后一列可能不足 factor）
  const colCount = new Uint32Array(pw);
  for (let px = 0; px < pw; px++) colCount[px] = Math.min(factor, W - px * factor);
  const colOf = new Uint32Array(W);
  for (let x = 0; x < W; x++) colOf[x] = (x / factor) | 0;

  let curPy = -1;
  let rowsInGroup = 0;
  const flush = () => {
    if (curPy < 0 || rowsInGroup === 0) return;
    let o = curPy * pw * 4;
    for (let px = 0; px < pw; px++, o += 4) {
      const n = colCount[px] * rowsInGroup;
      dst[o] = (accR[px] + (n >> 1)) / n;
      dst[o + 1] = (accG[px] + (n >> 1)) / n;
      dst[o + 2] = (accB[px] + (n >> 1)) / n;
      dst[o + 3] = 255;
    }
    accR.fill(0);
    accG.fill(0);
    accB.fill(0);
    rowsInGroup = 0;
  };

  const rowsPerChunk = Math.max(1, Math.floor(CHUNK_BYTES / rowStride));
  for (let fileRow = 0; fileRow < H; fileRow += rowsPerChunk) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const rows = Math.min(rowsPerChunk, H - fileRow);
    const start = info.dataOffset + fileRow * rowStride;
    const buf = new Uint8Array(await file.slice(start, start + rows * rowStride).arrayBuffer());
    for (let r = 0; r < rows; r++) {
      const fr = fileRow + r;
      const y = info.topDown ? fr : H - 1 - fr;
      const py = (y / factor) | 0;
      if (py !== curPy) {
        flush();
        curPy = py;
      }
      rowsInGroup++;
      const base = r * rowStride;
      if (bpp === 8 && palette) {
        if (info.grayscale) {
          for (let x = 0; x < W; x++) accR[colOf[x]] += buf[base + x];
        } else {
          for (let x = 0; x < W; x++) {
            const p = buf[base + x] * 4;
            const c = colOf[x];
            accR[c] += palette[p];
            accG[c] += palette[p + 1];
            accB[c] += palette[p + 2];
          }
        }
      } else {
        const step = bpp === 24 ? 3 : 4;
        for (let x = 0, i = base; x < W; x++, i += step) {
          const c = colOf[x];
          accB[c] += buf[i];
          accG[c] += buf[i + 1];
          accR[c] += buf[i + 2];
        }
      }
    }
    onProgress?.(Math.round(((fileRow + rows) / H) * 100));
    // 让出主线程，进度条能刷新
    await new Promise((res) => setTimeout(res, 0));
  }
  flush();
  if (bpp === 8 && info.grayscale) {
    for (let i = 0; i < dst.length; i += 4) {
      dst[i + 1] = dst[i];
      dst[i + 2] = dst[i];
    }
  }
  return { image: out, factor };
}

/** 读取原始分辨率的一块区域（坐标为原图像素，左上为原点） */
/** 读出覆盖图像行 y..y+h-1 的连续文件字节（BMP 的行在文件里是连续的） */
export async function readBmpRows(file: Blob, info: BmpInfo, y: number, h: number): Promise<{ buf: Uint8Array; frA: number }> {
  const frA = info.topDown ? y : info.height - 1 - (y + h - 1);
  const start = info.dataOffset + frA * info.rowStride;
  const buf = new Uint8Array(await file.slice(start, start + h * info.rowStride).arrayBuffer());
  return { buf, frA };
}

/** 把 readBmpRows 读出的字节转换成 RGBA（取 x..x+w-1 列） */
export function convertBmpRows(buf: Uint8Array, frA: number, info: BmpInfo, x: number, y: number, w: number, h: number): ImageData {
  const { height: H, rowStride, bpp, palette } = info;
  const out = new ImageData(w, h);
  const dst = out.data;
  const step = bpp / 8;
  for (let ry = 0; ry < h; ry++) {
    const imgY = y + ry;
    const fr = info.topDown ? imgY : H - 1 - imgY;
    const base = (fr - frA) * rowStride + x * step;
    let o = ry * w * 4;
    if (bpp === 8 && palette) {
      for (let i = 0; i < w; i++, o += 4) {
        const p = buf[base + i] * 4;
        dst[o] = palette[p];
        dst[o + 1] = palette[p + 1];
        dst[o + 2] = palette[p + 2];
        dst[o + 3] = 255;
      }
    } else {
      for (let i = 0, s = base; i < w; i++, s += step, o += 4) {
        dst[o] = buf[s + 2];
        dst[o + 1] = buf[s + 1];
        dst[o + 2] = buf[s];
        dst[o + 3] = 255;
      }
    }
  }
  return out;
}

/** 读取原始分辨率的一块区域（坐标为原图像素，左上为原点） */
export async function decodeBmpRegion(file: Blob, info: BmpInfo, x: number, y: number, w: number, h: number): Promise<ImageData> {
  const { width: W, height: H } = info;
  x = Math.max(0, Math.min(W - 1, Math.floor(x)));
  y = Math.max(0, Math.min(H - 1, Math.floor(y)));
  w = Math.max(1, Math.min(W - x, Math.ceil(w)));
  h = Math.max(1, Math.min(H - y, Math.ceil(h)));
  const { buf, frA } = await readBmpRows(file, info, y, h);
  return convertBmpRows(buf, frA, info, x, y, w, h);
}

/** 读取单个像素（光标取值用，只读 4 个字节） */
export async function readBmpPixel(file: Blob, info: BmpInfo, x: number, y: number): Promise<[number, number, number]> {
  const fr = info.topDown ? y : info.height - 1 - y;
  const step = info.bpp / 8;
  const off = info.dataOffset + fr * info.rowStride + x * step;
  const b = new Uint8Array(await file.slice(off, off + step).arrayBuffer());
  if (info.bpp === 8 && info.palette) {
    const p = b[0] * 4;
    return [info.palette[p], info.palette[p + 1], info.palette[p + 2]];
  }
  return [b[2], b[1], b[0]];
}
