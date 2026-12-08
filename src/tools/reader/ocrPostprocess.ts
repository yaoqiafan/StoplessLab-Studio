/**
 * PP-OCRv4 纯 TypeScript 后处理、单字坐标映射、长图切片合并、几何坐标换算与选区算法。
 * 不依赖 DOM / Worker / 浏览器 API，可直接用 Node 单元测试验证。
 */
import type {
  CanvasOcrChar,
  CanvasOcrLine,
  ImageGeoTransform,
  OcrCharSpan,
  OcrLine,
  OcrPos,
  OcrRect,
  OcrSelection,
} from './ocrTypes';

// ---------------------------------------------------------------------------
// 1. SHA-256 校验（Web Crypto API，浏览器 Worker 与 Node 20+ 均原生支持）
// ---------------------------------------------------------------------------

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const view = data instanceof Uint8Array ? data : new Uint8Array(data);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function verifyAssetIntegrity(
  data: Uint8Array,
  expectedBytes: number,
  expectedSha256: string,
): Promise<{ ok: boolean; actualSha256?: string; reason?: string }> {
  if (data.byteLength !== expectedBytes) {
    return { ok: false, reason: `size mismatch: got ${data.byteLength}, expected ${expectedBytes}` };
  }
  const actualSha256 = await sha256Hex(data);
  if (actualSha256 !== expectedSha256.toLowerCase()) {
    return { ok: false, actualSha256, reason: `sha256 mismatch: got ${actualSha256}` };
  }
  return { ok: true, actualSha256 };
}

// ---------------------------------------------------------------------------
// 2. DBNet 后处理：二值化 → 4-连通域 → 轴对齐外接矩形 → Unclip 外扩（Phase 1 水平框）
// ---------------------------------------------------------------------------

export interface DetBoxWithScore {
  box: OcrRect;
  score: number;
}

export interface DetPostprocessOptions {
  /** 像素二值化阈值（默认 0.3） */
  thresh?: number;
  /** 框内平均得分阈值（默认 0.55） */
  boxThresh?: number;
  /** Unclip 膨胀系数：d = area * unclipRatio / perimeter（默认 1.5） */
  unclipRatio?: number;
  /** 最小宽高（原图像素，默认 4） */
  minSize?: number;
  /** 最多保留框数（默认 1000） */
  maxCandidates?: number;
}

export function extractDetBoxes(
  probMap: Float32Array,
  mapW: number,
  mapH: number,
  origW: number,
  origH: number,
  opts: DetPostprocessOptions = {},
): DetBoxWithScore[] {
  const thresh = opts.thresh ?? 0.3;
  const boxThresh = opts.boxThresh ?? 0.55;
  const unclipRatio = opts.unclipRatio ?? 1.5;
  const minSize = opts.minSize ?? 4;
  const maxCandidates = opts.maxCandidates ?? 1000;

  const total = mapW * mapH;
  if (total === 0 || probMap.length < total) return [];

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const candidates: DetBoxWithScore[] = [];

  const scaleX = origW / mapW;
  const scaleY = origH / mapH;

  for (let startIdx = 0; startIdx < total; startIdx++) {
    if (visited[startIdx] || probMap[startIdx] < thresh) continue;

    // 迭代 BFS 提取连通域
    let head = 0;
    let tail = 0;
    queue[tail++] = startIdx;
    visited[startIdx] = 1;

    let minX = startIdx % mapW;
    let maxX = minX;
    let minY = (startIdx / mapW) | 0;
    let maxY = minY;
    let pixelCount = 0;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % mapW;
      const y = (idx / mapW) | 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      pixelCount++;

      // 4 邻域扩展
      if (x > 0) {
        const n = idx - 1;
        if (!visited[n] && probMap[n] >= thresh) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (x + 1 < mapW) {
        const n = idx + 1;
        if (!visited[n] && probMap[n] >= thresh) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (y > 0) {
        const n = idx - mapW;
        if (!visited[n] && probMap[n] >= thresh) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (y + 1 < mapH) {
        const n = idx + mapW;
        if (!visited[n] && probMap[n] >= thresh) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (bw < 2 || bh < 2 || pixelCount < 4) continue;

    // 计算轴对齐外接矩形内的平均得分
    let scoreSum = 0;
    for (let y = minY; y <= maxY; y++) {
      const rowOff = y * mapW;
      for (let x = minX; x <= maxX; x++) {
        scoreSum += probMap[rowOff + x];
      }
    }
    const score = scoreSum / (bw * bh);
    if (score < boxThresh) continue;

    // DBNet Unclip 外扩：distance = area * unclipRatio / perimeter
    const area = bw * bh;
    const perimeter = 2 * (bw + bh);
    const expand = (area * unclipRatio) / perimeter;
    // 水平文字框在左右略多留一点余量防止首尾字符被切，上下按标准 Unclip 膨胀
    const exX = expand * 1.1;
    const exY = expand * 0.95;

    const x0 = Math.max(0, (minX - exX) * scaleX);
    const y0 = Math.max(0, (minY - exY) * scaleY);
    const x1 = Math.min(origW, (maxX + 1 + exX) * scaleX);
    const y1 = Math.min(origH, (maxY + 1 + exY) * scaleY);
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < minSize || h < minSize) continue;

    candidates.push({
      box: { x: x0, y: y0, w, h },
      score,
    });
  }

  if (candidates.length > maxCandidates) {
    candidates.sort((a, b) => b.score - a.score);
    candidates.length = maxCandidates;
  }

  return candidates;
}

// ---------------------------------------------------------------------------
// 3. 超长截图分片计划与框 IoU 去重合并
// ---------------------------------------------------------------------------

export interface SliceRegion {
  y: number;
  h: number;
}

/** 超过阈值（高宽比 > 2.5 且高度 > 1400px）时按重叠条带分片检测，防止长图缩放糊掉 */
export function planDetSlices(width: number, height: number, sliceHeight = 1024, overlap = 120): SliceRegion[] {
  if (width <= 0 || height <= 0) return [];
  if (height <= 1400 || height / width <= 2.5) {
    return [{ y: 0, h: height }];
  }
  const slices: SliceRegion[] = [];
  const step = Math.max(256, sliceHeight - overlap);
  for (let y = 0; y < height; y += step) {
    const h = Math.min(sliceHeight, height - y);
    slices.push({ y, h });
    if (y + h >= height) break;
  }
  return slices;
}

export function rectIoU(a: OcrRect, b: OcrRect): number {
  const ix0 = Math.max(a.x, b.x);
  const iy0 = Math.max(a.y, b.y);
  const ix1 = Math.min(a.x + a.w, b.x + b.w);
  const iy1 = Math.min(a.y + a.h, b.y + b.h);
  const iw = Math.max(0, ix1 - ix0);
  const ih = Math.max(0, iy1 - iy0);
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/** 计算较小框被包含在交集中的比例（处理切片边缘半截重复框） */
function rectContainment(a: OcrRect, b: OcrRect): number {
  const ix0 = Math.max(a.x, b.x);
  const iy0 = Math.max(a.y, b.y);
  const ix1 = Math.min(a.x + a.w, b.x + b.w);
  const iy1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, ix1 - ix0) * Math.max(0, iy1 - iy0);
  const minArea = Math.min(a.w * a.h, b.w * b.h);
  return minArea > 0 ? inter / minArea : 0;
}

export function mergeSlicedBoxes(items: DetBoxWithScore[], iouThresh = 0.4): DetBoxWithScore[] {
  if (items.length <= 1) return items;
  // 按面积×置信度排序，优先保留完整且高分的框
  const sorted = [...items].sort((a, b) => b.score * b.box.w * b.box.h - a.score * a.box.w * a.box.h);
  const kept: DetBoxWithScore[] = [];
  for (const item of sorted) {
    const dup = kept.some((k) => rectIoU(k.box, item.box) >= iouThresh || rectContainment(k.box, item.box) >= 0.72);
    if (!dup) kept.push(item);
  }
  return kept;
}

// ---------------------------------------------------------------------------
// 4. Rec CTC 解码与单字 X 坐标映射（R5：按实际缩放宽度 Wr 映射，丢弃补白时间步）
// ---------------------------------------------------------------------------

/** 解析 ppocr_keys_v1.txt：返回 1-based 词表数组（index 0 为 blank，末位为空格 ' '） */
export function parseOcrDictionary(text: string): string[] {
  const lines = text.split(/\r?\n/);
  // 去掉末尾空行，但保留文件内有意义字符
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return ['', ...lines, ' '];
}

export interface DecodedRecLine {
  text: string;
  chars: OcrCharSpan[];
  score: number;
}

/**
 * 将单行 Rec 模型输出（[numSteps, numClasses] 扁平 Float32Array）解码为文本和精确单字区间。
 *
 * 坐标映射严格遵循修订规范 R5：
 * - Rec 输入按框高缩放到 48px，实际有效缩放宽度为 scaledWidth（右侧可能补白到 paddedWidth）；
 * - 第 t 个时间步对应缩放图中的 x = t * stride（PP-OCRv4 实测 stride = 8）；
 * - 丢弃 x >= scaledWidth 的补白区域时间步，避免右侧越划越偏；
 * - 单字在原图中的 X = box.x + (x / scaledWidth) * box.w。
 */
export function decodeCtcLine(
  logits: Float32Array,
  offset: number,
  numSteps: number,
  numClasses: number,
  dict: readonly string[],
  box: OcrRect,
  scaledWidth: number,
  stride = 8,
): DecodedRecLine {
  const validWr = Math.max(stride, scaledWidth);
  const rawTokens: Array<{ ch: string; tStart: number; tEnd: number; prob: number }> = [];

  let prevIdx = 0;
  for (let t = 0; t < numSteps; t++) {
    const xScaled = t * stride;
    if (xScaled >= validWr) break; // 丢弃右侧补白区域时间步

    const base = offset + t * numClasses;
    let bestIdx = 0;
    let bestVal = logits[base];
    for (let c = 1; c < numClasses; c++) {
      const v = logits[base + c];
      if (v > bestVal) {
        bestVal = v;
        bestIdx = c;
      }
    }

    if (bestIdx !== 0 && bestIdx !== prevIdx) {
      const ch = bestIdx < dict.length ? dict[bestIdx] : '';
      if (ch) {
        rawTokens.push({ ch, tStart: t, tEnd: t + 1, prob: bestVal });
      }
    } else if (bestIdx !== 0 && bestIdx === prevIdx && rawTokens.length > 0) {
      // 同一字符跨越多个连续时间步，扩展结束步并取更高置信度
      const last = rawTokens[rawTokens.length - 1];
      last.tEnd = t + 1;
      if (bestVal > last.prob) last.prob = bestVal;
    }
    prevIdx = bestIdx;
  }

  // 去掉首尾纯空白字符（保留中间正常空格）
  while (rawTokens.length > 0 && rawTokens[0].ch === ' ') rawTokens.shift();
  while (rawTokens.length > 0 && rawTokens[rawTokens.length - 1].ch === ' ') rawTokens.pop();

  if (rawTokens.length === 0) {
    return { text: '', chars: [], score: 0 };
  }

  // 将时间步映射为原图 X 区间，并让相邻字符在空白间隔处自然衔接、不重叠也不漏缝
  const toImgX = (tStep: number): number => {
    const ratio = Math.max(0, Math.min(1, (tStep * stride) / validWr));
    return box.x + ratio * box.w;
  };

  const centers = rawTokens.map((tk) => (toImgX(tk.tStart) + toImgX(tk.tEnd)) * 0.5);
  const chars: OcrCharSpan[] = [];
  let probSum = 0;

  for (let i = 0; i < rawTokens.length; i++) {
    const tk = rawTokens[i];
    probSum += tk.prob;
    const ownX0 = toImgX(tk.tStart);
    const ownX1 = toImgX(tk.tEnd);

    // 边界：首字符左贴 box.x（不超过半个字宽），末字符右贴 box.x + box.w，中间字符按相邻中心中点平分间隙
    const avgCharW = box.w / Math.max(1, rawTokens.length);
    const x0 =
      i === 0
        ? Math.max(box.x, Math.min(ownX0, centers[0] - avgCharW * 0.5))
        : (centers[i - 1] + centers[i]) * 0.5;
    const x1 =
      i === rawTokens.length - 1
        ? Math.min(box.x + box.w, Math.max(ownX1, centers[i] + avgCharW * 0.5))
        : (centers[i] + centers[i + 1]) * 0.5;

    const safeX0 = Math.max(box.x, Math.min(box.x + box.w, x0));
    const safeX1 = Math.max(safeX0 + 0.5, Math.min(box.x + box.w, x1));
    chars.push({ ch: tk.ch, x0: safeX0, x1: safeX1 });
  }

  return {
    text: rawTokens.map((t) => t.ch).join(''),
    chars,
    score: probSum / rawTokens.length,
  };
}

// ---------------------------------------------------------------------------
// 5. 多行阅读顺序排序（先上后下，同行先左后右）
// ---------------------------------------------------------------------------

export function sortLinesReadingOrder<T extends { box: OcrRect }>(lines: readonly T[]): T[] {
  if (lines.length <= 1) return [...lines];
  // 先按垂直中心排序，再聚成视觉行
  const byY = [...lines].sort((a, b) => a.box.y + a.box.h * 0.5 - (b.box.y + b.box.h * 0.5));
  const rows: T[][] = [];

  for (const line of byY) {
    const cy = line.box.y + line.box.h * 0.5;
    let placed = false;
    for (const row of rows) {
      const ref = row[0];
      const refCy = ref.box.y + ref.box.h * 0.5;
      const tol = Math.min(ref.box.h, line.box.h) * 0.55;
      if (Math.abs(cy - refCy) <= tol) {
        row.push(line);
        placed = true;
        break;
      }
    }
    if (!placed) rows.push([line]);
  }

  rows.sort((ra, rb) => {
    const ya = ra.reduce((s, l) => s + l.box.y + l.box.h * 0.5, 0) / ra.length;
    const yb = rb.reduce((s, l) => s + l.box.y + l.box.h * 0.5, 0) / rb.length;
    return ya - yb;
  });

  const out: T[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.box.x - b.box.x);
    out.push(...row);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 6. 原图坐标 ↔ 画布坐标换算（旋转 0/90/180/270、水平/垂直翻转、裁剪）
// ---------------------------------------------------------------------------

function normalizeRotation(deg: number): 0 | 90 | 180 | 270 {
  const n = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  return (n === 90 || n === 180 || n === 270 ? n : 0) as 0 | 90 | 180 | 270;
}

/** 与 ImageEditorPane.renderComposite 完全一致的点变换 */
export function transformPointToCanvas(px: number, py: number, t: ImageGeoTransform): { x: number; y: number } {
  const sx = t.crop ? t.crop.x : 0;
  const sy = t.crop ? t.crop.y : 0;
  const sw = t.crop ? t.crop.w : t.srcW;
  const sh = t.crop ? t.crop.h : t.srcH;
  const rot = normalizeRotation(t.rotation);
  const outW = rot === 90 || rot === 270 ? sh : sw;
  const outH = rot === 90 || rot === 270 ? sw : sh;

  const lx = px - sx - sw / 2;
  const ly = py - sy - sh / 2;
  const fx = t.flipX ? -lx : lx;
  const fy = t.flipY ? -ly : ly;

  let rx = fx;
  let ry = fy;
  if (rot === 90) {
    rx = -fy;
    ry = fx;
  } else if (rot === 180) {
    rx = -fx;
    ry = -fy;
  } else if (rot === 270) {
    rx = fy;
    ry = -fx;
  }

  return { x: rx + outW / 2, y: ry + outH / 2 };
}

/** transformPointToCanvas 的逆变换：画布坐标 → source 坐标 */
export function transformPointFromCanvas(cx: number, cy: number, t: ImageGeoTransform): { x: number; y: number } {
  const sx = t.crop ? t.crop.x : 0;
  const sy = t.crop ? t.crop.y : 0;
  const sw = t.crop ? t.crop.w : t.srcW;
  const sh = t.crop ? t.crop.h : t.srcH;
  const rot = normalizeRotation(t.rotation);
  const outW = rot === 90 || rot === 270 ? sh : sw;
  const outH = rot === 90 || rot === 270 ? sw : sh;

  const rx = cx - outW / 2;
  const ry = cy - outH / 2;
  // 逆旋转
  let fx = rx;
  let fy = ry;
  if (rot === 90) {
    fx = ry;
    fy = -rx;
  } else if (rot === 180) {
    fx = -rx;
    fy = -ry;
  } else if (rot === 270) {
    fx = -ry;
    fy = rx;
  }
  // 逆翻转
  const lx = t.flipX ? -fx : fx;
  const ly = t.flipY ? -fy : fy;
  return { x: lx + sx + sw / 2, y: ly + sy + sh / 2 };
}

/**
 * 画布上框选的矩形 → source 中的矩形（旋转 / 翻转 / 裁剪都是轴对齐变换，矩形仍是矩形）。
 * 结果夹紧在 source（或裁剪区）范围内并取整；太小返回 null。
 */
export function canvasRectToSource(rect: OcrRect, t: ImageGeoTransform, pad = 0): OcrRect | null {
  const a = transformPointFromCanvas(rect.x, rect.y, t);
  const b = transformPointFromCanvas(rect.x + rect.w, rect.y + rect.h, t);
  const bx0 = t.crop ? t.crop.x : 0;
  const by0 = t.crop ? t.crop.y : 0;
  const bx1 = t.crop ? t.crop.x + t.crop.w : t.srcW;
  const by1 = t.crop ? t.crop.y + t.crop.h : t.srcH;
  const x0 = Math.max(bx0, Math.floor(Math.min(a.x, b.x) - pad));
  const y0 = Math.max(by0, Math.floor(Math.min(a.y, b.y) - pad));
  const x1 = Math.min(bx1, Math.ceil(Math.max(a.x, b.x) + pad));
  const y1 = Math.min(by1, Math.ceil(Math.max(a.y, b.y) + pad));
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 区域识别的结果（以区域左上角为原点）平移回整张 source 坐标 */
export function offsetOcrLines(lines: readonly OcrLine[], dx: number, dy: number): OcrLine[] {
  return lines.map((l) => ({
    ...l,
    box: { ...l.box, x: l.box.x + dx, y: l.box.y + dy },
    chars: l.chars.map((c) => ({
      ...c,
      x0: c.x0 + dx,
      x1: c.x1 + dx,
      y0: c.y0 === undefined ? undefined : c.y0 + dy,
      y1: c.y1 === undefined ? undefined : c.y1 + dy,
    })),
  }));
}

/**
 * 把一次区域识别的结果并入已有结果：中心落在该区域里的旧行被替换（重新框选同一块不会重复），其余保留。
 */
export function mergeRegionOcrLines(existing: readonly OcrLine[] | null, region: OcrRect, added: readonly OcrLine[]): OcrLine[] {
  const kept = (existing ?? []).filter((l) => {
    const cx = l.box.x + l.box.w / 2;
    const cy = l.box.y + l.box.h / 2;
    return !(cx >= region.x && cx <= region.x + region.w && cy >= region.y && cy <= region.y + region.h);
  });
  return sortLinesReadingOrder([...kept, ...added]);
}

/** 将原图中的矩形先按 crop 裁剪，再映射到画布矩形；完全落在裁剪区外返回 null */
export function transformRectToCanvas(rect: OcrRect, t: ImageGeoTransform): OcrRect | null {
  const sx = t.crop ? t.crop.x : 0;
  const sy = t.crop ? t.crop.y : 0;
  const sw = t.crop ? t.crop.w : t.srcW;
  const sh = t.crop ? t.crop.h : t.srcH;

  const cx0 = Math.max(sx, rect.x);
  const cy0 = Math.max(sy, rect.y);
  const cx1 = Math.min(sx + sw, rect.x + rect.w);
  const cy1 = Math.min(sy + sh, rect.y + rect.h);
  if (cx1 - cx0 < 0.5 || cy1 - cy0 < 0.5) return null;

  // 若原始面积 > 0 但被裁掉了 > 70% 且剩余极小，视作不可见
  const origArea = rect.w * rect.h;
  const visArea = (cx1 - cx0) * (cy1 - cy0);
  if (origArea > 0 && visArea / origArea < 0.25) return null;

  const p0 = transformPointToCanvas(cx0, cy0, t);
  const p1 = transformPointToCanvas(cx1, cy1, t);
  const x = Math.min(p0.x, p1.x);
  const y = Math.min(p0.y, p1.y);
  const w = Math.abs(p1.x - p0.x);
  const h = Math.abs(p1.y - p0.y);
  return { x, y, w, h };
}

/** 字符在 source 坐标中的矩形：没有记录纵向范围时取所在行的上下边 */
function charSourceRect(line: OcrLine, c: OcrCharSpan): OcrRect {
  const y0 = c.y0 ?? line.box.y;
  const y1 = c.y1 ?? line.box.y + line.box.h;
  return { x: c.x0, y: y0, w: Math.max(0.5, c.x1 - c.x0), h: Math.max(0.5, y1 - y0) };
}

/** 将整份原图 OCR 行换算到当前画布坐标，裁剪区外的文字直接剔除、不可选 */
export function mapOcrLinesToCanvas(lines: readonly OcrLine[], t: ImageGeoTransform): CanvasOcrLine[] {
  const mapped: CanvasOcrLine[] = [];

  for (const line of lines) {
    const lineBox = transformRectToCanvas(line.box, t);
    if (!lineBox) continue;

    const chars: CanvasOcrChar[] = [];
    for (const c of line.chars) {
      const charRect = transformRectToCanvas(charSourceRect(line, c), t);
      if (!charRect) continue;
      chars.push({ ch: c.ch, rect: charRect });
    }
    if (chars.length === 0) continue;

    mapped.push({
      lineIdx: 0,
      text: chars.map((c) => c.ch).join(''),
      box: lineBox,
      chars,
    });
  }

  const ordered = sortLinesReadingOrder(mapped);
  return ordered.map((l, idx) => ({ ...l, lineIdx: idx }));
}

/** 在烘焙（bakeComposite）时把原图 OCR 行就地换算成新 source 像素坐标（供后续变换叠加） */
export function bakeOcrLinesForTransform(lines: readonly OcrLine[], t: ImageGeoTransform): OcrLine[] {
  const out: OcrLine[] = [];
  for (const line of lines) {
    const lineBox = transformRectToCanvas(line.box, t);
    if (!lineBox) continue;
    const chars: OcrCharSpan[] = [];
    for (const c of line.chars) {
      const r = transformRectToCanvas(charSourceRect(line, c), t);
      if (!r) continue;
      // 保留完整矩形：旋转 90°/270° 后一行字变成竖排，每个字的纵向范围不同
      chars.push({ ch: c.ch, x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.h });
    }
    if (chars.length === 0) continue;
    out.push({
      text: chars.map((c) => c.ch).join(''),
      box: lineBox,
      chars,
      score: line.score,
    });
  }
  return sortLinesReadingOrder(out);
}

// ---------------------------------------------------------------------------
// 7. 热区命中测试（Y 排序二分查找 + 外扩 8px 屏幕热区）与跨行选区文本拼接
// ---------------------------------------------------------------------------

/**
 * 构建按 box.y 排序的行索引，支持大段截图上快速二分查找。
 */
export interface OcrSpatialIndex {
  lines: readonly CanvasOcrLine[];
  /** 按 box.y 升序排列的行索引 */
  orderByY: number[];
  /** 前缀最大底边 maxBottom[i] = max_{k <= i} (lines[orderByY[k]].box.y + h) */
  prefixMaxBottom: Float64Array;
}

export function buildOcrSpatialIndex(lines: readonly CanvasOcrLine[]): OcrSpatialIndex {
  const orderByY = lines.map((_, i) => i).sort((a, b) => lines[a].box.y - lines[b].box.y);
  const prefixMaxBottom = new Float64Array(orderByY.length);
  let maxB = -Infinity;
  for (let i = 0; i < orderByY.length; i++) {
    const b = lines[orderByY[i]].box;
    const bottom = b.y + b.h;
    if (bottom > maxB) maxB = bottom;
    prefixMaxBottom[i] = maxB;
  }
  return { lines, orderByY, prefixMaxBottom };
}

function nearestCharInLine(line: CanvasOcrLine, px: number, py: number): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < line.chars.length; i++) {
    const r = line.chars[i].rect;
    const dx = px < r.x ? r.x - px : px > r.x + r.w ? px - (r.x + r.w) : 0;
    const dy = py < r.y ? r.y - py : py > r.y + r.h ? py - (r.y + r.h) : 0;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDist) {
      bestDist = d2;
      best = i;
      if (d2 === 0) break;
    }
  }
  return best;
}

/**
 * 判断画布坐标 (px, py) 是否命中任意文字框（外扩 margin 画布像素 = 8 / zoom）。
 * 使用二分查找定位可能覆盖 py 的行区间，避免逐框遍历。
 */
export function hitTestOcrPoint(index: OcrSpatialIndex, px: number, py: number, margin: number): OcrPos | null {
  const { lines, orderByY, prefixMaxBottom } = index;
  const n = orderByY.length;
  if (n === 0) return null;

  // 二分找最后一个满足 box.y - margin <= py 的位置 hi
  let lo = 0;
  let hi = n - 1;
  let upper = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[orderByY[mid]].box.y - margin <= py) {
      upper = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (upper < 0) return null;

  let bestLine = -1;
  let bestDist2 = Infinity;

  // 从 upper 往前扫，一旦 prefixMaxBottom[i] + margin < py 即可提前终止
  for (let i = upper; i >= 0; i--) {
    if (prefixMaxBottom[i] + margin < py) break;
    const lineIdx = orderByY[i];
    const b = lines[lineIdx].box;
    if (py >= b.y - margin && py <= b.y + b.h + margin && px >= b.x - margin && px <= b.x + b.w + margin) {
      const dx = px < b.x ? b.x - px : px > b.x + b.w ? px - (b.x + b.w) : 0;
      const dy = py < b.y ? b.y - py : py > b.y + b.h ? py - (b.y + b.h) : 0;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDist2) {
        bestDist2 = d2;
        bestLine = lineIdx;
      }
    }
  }

  if (bestLine < 0) return null;
  return { lineIdx: bestLine, charIdx: nearestCharInLine(lines[bestLine], px, py) };
}

/** 拖动划选期间，将任意鼠标坐标夹紧到最近的字符（即使拖出文本框空白处也能连续跨行选） */
export function nearestOcrPos(lines: readonly CanvasOcrLine[], px: number, py: number): OcrPos | null {
  if (lines.length === 0) return null;
  let bestLine = 0;
  let bestDist2 = Infinity;
  for (let i = 0; i < lines.length; i++) {
    const b = lines[i].box;
    const dx = px < b.x ? b.x - px : px > b.x + b.w ? px - (b.x + b.w) : 0;
    const dy = py < b.y ? b.y - py : py > b.y + b.h ? py - (b.y + b.h) : 0;
    // 纵向权重更高，避免拖到同行右边空白时误跳到上下行
    const d2 = dx * dx + dy * dy * 4;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      bestLine = i;
    }
  }
  return { lineIdx: bestLine, charIdx: nearestCharInLine(lines[bestLine], px, py) };
}

export function normalizeOcrSelection(sel: OcrSelection): { start: OcrPos; end: OcrPos } {
  const { anchor, focus } = sel;
  if (anchor.lineIdx < focus.lineIdx || (anchor.lineIdx === focus.lineIdx && anchor.charIdx <= focus.charIdx)) {
    return { start: anchor, end: focus };
  }
  return { start: focus, end: anchor };
}

/** 提取选区对应的高亮矩形（每行合并成 1 个连续矩形，视觉干净利落） */
export function getSelectionHighlightRects(lines: readonly CanvasOcrLine[], sel: OcrSelection): OcrRect[] {
  if (lines.length === 0) return [];
  const { start, end } = normalizeOcrSelection(sel);
  const rects: OcrRect[] = [];

  for (let li = Math.max(0, start.lineIdx); li <= Math.min(lines.length - 1, end.lineIdx); li++) {
    const line = lines[li];
    if (line.chars.length === 0) continue;
    const c0 = li === start.lineIdx ? Math.max(0, Math.min(line.chars.length - 1, start.charIdx)) : 0;
    const c1 = li === end.lineIdx ? Math.max(0, Math.min(line.chars.length - 1, end.charIdx)) : line.chars.length - 1;
    if (c0 > c1) continue;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let ci = c0; ci <= c1; ci++) {
      const r = line.chars[ci].rect;
      if (r.x < minX) minX = r.x;
      if (r.y < minY) minY = r.y;
      if (r.x + r.w > maxX) maxX = r.x + r.w;
      if (r.y + r.h > maxY) maxY = r.y + r.h;
    }
    if (maxX > minX && maxY > minY) {
      rects.push({ x: minX, y: minY, w: maxX - minX, h: maxY - minY });
    }
  }
  return rects;
}

/** 按阅读顺序提取选区文字，多行以 \n 拼接 */
export function extractSelectedText(lines: readonly CanvasOcrLine[], sel: OcrSelection): string {
  if (lines.length === 0) return '';
  const { start, end } = normalizeOcrSelection(sel);
  const parts: string[] = [];

  for (let li = Math.max(0, start.lineIdx); li <= Math.min(lines.length - 1, end.lineIdx); li++) {
    const line = lines[li];
    if (line.chars.length === 0) continue;
    const c0 = li === start.lineIdx ? Math.max(0, Math.min(line.chars.length - 1, start.charIdx)) : 0;
    const c1 = li === end.lineIdx ? Math.max(0, Math.min(line.chars.length - 1, end.charIdx)) : line.chars.length - 1;
    if (c0 > c1) continue;
    let s = '';
    for (let ci = c0; ci <= c1; ci++) s += line.chars[ci].ch;
    parts.push(s);
  }
  return parts.join('\n');
}
