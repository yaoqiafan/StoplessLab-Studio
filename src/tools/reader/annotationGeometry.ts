/**
 * 图片标注的几何工具：命中判断、外框、平移、缩放控制点（纯函数，可在 Node 中单测）
 *
 * 可移动 / 缩放：方框、圆形、箭头、文字、画笔。
 * 马赛克不可移动：挪开后原来被打码的内容会重新露出来。
 */

export type AnnotationKind = 'brush' | 'rect' | 'ellipse' | 'arrow' | 'mosaic' | 'text';

export interface AnnotationShape {
  kind: AnnotationKind;
  color: string;
  width: number;
  points?: Array<{ x: number; y: number }>;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  text?: string;
}

export interface AnnBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 文字宽度测量（主线程用 canvas measureText，测试里可传近似函数） */
export type MeasureText = (text: string, fontPx: number) => number;

/** 文字字号下限（缩小文字时用；新建文字的字号仍由线宽决定，最小 18） */
export const MIN_TEXT_FONT_PX = 10;
/** 缩放后图形的最小边长（画布像素） */
const MIN_SHAPE = 4;

/** 与渲染保持一致：文字字号 */
export function textFontPx(ann: AnnotationShape): number {
  return Math.max(MIN_TEXT_FONT_PX, ann.width * 6);
}

/** 与渲染保持一致：箭头头部长度 */
export function arrowHeadLen(ann: AnnotationShape): number {
  return Math.max(14, ann.width * 4.5);
}

export function isMovableAnnotation(ann: AnnotationShape): boolean {
  return ann.kind !== 'mosaic';
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hasEnds(ann: AnnotationShape): ann is AnnotationShape & { x1: number; y1: number; x2: number; y2: number } {
  return ann.x1 !== undefined && ann.y1 !== undefined && ann.x2 !== undefined && ann.y2 !== undefined;
}

/** 文字的字身框（不含描边余量），基线在 y1 */
function textGlyphBox(ann: AnnotationShape, measure: MeasureText): AnnBox | null {
  if (!ann.text || ann.x1 === undefined || ann.y1 === undefined) return null;
  const sz = textFontPx(ann);
  return { x: ann.x1, y: ann.y1 - sz * 0.9, w: measure(ann.text, sz), h: sz * 1.15 };
}

/** 画笔点的外接框（不含线宽） */
function pointsBox(pts: ReadonlyArray<{ x: number; y: number }>): AnnBox | null {
  if (pts.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 标注的外框（画布坐标），用于虚线框显示 */
export function annotationBox(ann: AnnotationShape, measure: MeasureText): AnnBox | null {
  if (ann.kind === 'text') return textGlyphBox(ann, measure);
  if (ann.kind === 'brush') {
    const b = pointsBox(ann.points ?? []);
    if (!b) return null;
    const pad = ann.width / 2;
    return { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
  }
  if (!hasEnds(ann)) return null;
  const pad = ann.kind === 'arrow' ? Math.max(ann.width / 2, arrowHeadLen(ann) * 0.5) : ann.width / 2;
  const x = Math.min(ann.x1, ann.x2);
  const y = Math.min(ann.y1, ann.y2);
  return { x: x - pad, y: y - pad, w: Math.abs(ann.x2 - ann.x1) + pad * 2, h: Math.abs(ann.y2 - ann.y1) + pad * 2 };
}

/** 点 (px, py) 是否点中这个标注；tol 为额外容差（画布像素，一般 = 屏幕 6px / 缩放） */
export function hitAnnotation(ann: AnnotationShape, px: number, py: number, tol: number, measure: MeasureText): boolean {
  if (!isMovableAnnotation(ann)) return false;
  const half = ann.width / 2 + tol;
  if (ann.kind === 'text') {
    const b = textGlyphBox(ann, measure);
    return !!b && px >= b.x - tol && px <= b.x + b.w + tol && py >= b.y - tol && py <= b.y + b.h + tol;
  }
  if (ann.kind === 'brush') {
    const pts = ann.points ?? [];
    if (pts.length === 1) return Math.hypot(px - pts[0].x, py - pts[0].y) <= half;
    for (let i = 1; i < pts.length; i++) {
      if (distToSegment(px, py, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= half) return true;
    }
    return false;
  }
  if (!hasEnds(ann)) return false;
  if (ann.kind === 'arrow') {
    if (distToSegment(px, py, ann.x1, ann.y1, ann.x2, ann.y2) <= half) return true;
    return Math.hypot(px - ann.x2, py - ann.y2) <= arrowHeadLen(ann) + tol;
  }
  const x0 = Math.min(ann.x1, ann.x2);
  const x1 = Math.max(ann.x1, ann.x2);
  const y0 = Math.min(ann.y1, ann.y2);
  const y1 = Math.max(ann.y1, ann.y2);
  if (ann.kind === 'ellipse') {
    // 只认轮廓线（圆内空白留给画新标注 / 划字）：按椭圆归一化半径估算到轮廓的距离
    const rx = Math.max(0.5, (x1 - x0) / 2);
    const ry = Math.max(0.5, (y1 - y0) / 2);
    const dx = px - (x0 + rx);
    const dy = py - (y0 + ry);
    const r = Math.hypot(dx / rx, dy / ry);
    return Math.abs(r - 1) * Math.min(rx, ry) <= half;
  }
  // 方框：只认边框（框内空白留给在里面画新标注 / 划字）
  return (
    distToSegment(px, py, x0, y0, x1, y0) <= half ||
    distToSegment(px, py, x1, y0, x1, y1) <= half ||
    distToSegment(px, py, x1, y1, x0, y1) <= half ||
    distToSegment(px, py, x0, y1, x0, y0) <= half
  );
}

/** 最上层（最后画的）优先；没点中返回 -1 */
export function hitTopAnnotation(
  anns: readonly AnnotationShape[],
  px: number,
  py: number,
  tol: number,
  measure: MeasureText,
): number {
  for (let i = anns.length - 1; i >= 0; i--) {
    if (hitAnnotation(anns[i], px, py, tol, measure)) return i;
  }
  return -1;
}

export function translateAnnotation<T extends AnnotationShape>(ann: T, dx: number, dy: number): T {
  if (ann.kind === 'brush') {
    return { ...ann, points: (ann.points ?? []).map((p) => ({ x: p.x + dx, y: p.y + dy })) };
  }
  return {
    ...ann,
    x1: ann.x1 === undefined ? undefined : ann.x1 + dx,
    y1: ann.y1 === undefined ? undefined : ann.y1 + dy,
    x2: ann.x2 === undefined ? undefined : ann.x2 + dx,
    y2: ann.y2 === undefined ? undefined : ann.y2 + dy,
  };
}

// ---------------------------------------------------------------------------
// 缩放控制点
// ---------------------------------------------------------------------------

/** n / s / e / w 为边中点，nw / ne / se / sw 为四角；start / end 为箭头两端 */
export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'start' | 'end';

export interface AnnHandle {
  id: HandleId;
  x: number;
  y: number;
}

/** 对应的 CSS 光标 */
export function handleCursor(id: HandleId): string {
  switch (id) {
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
    default:
      return 'crosshair';
  }
}

function boxHandles(b: AnnBox, withEdges: boolean): AnnHandle[] {
  const x0 = b.x;
  const y0 = b.y;
  const x1 = b.x + b.w;
  const y1 = b.y + b.h;
  const xm = (x0 + x1) / 2;
  const ym = (y0 + y1) / 2;
  const corners: AnnHandle[] = [
    { id: 'nw', x: x0, y: y0 },
    { id: 'ne', x: x1, y: y0 },
    { id: 'se', x: x1, y: y1 },
    { id: 'sw', x: x0, y: y1 },
  ];
  if (!withEdges) return corners;
  return [
    ...corners,
    { id: 'n', x: xm, y: y0 },
    { id: 'e', x: x1, y: ym },
    { id: 's', x: xm, y: y1 },
    { id: 'w', x: x0, y: ym },
  ];
}

/** 选中标注的控制点：方框 / 圆形 8 个，箭头两端，文字与画笔四角（等比缩放） */
export function annotationHandles(ann: AnnotationShape, measure: MeasureText): AnnHandle[] {
  if (!isMovableAnnotation(ann)) return [];
  if (ann.kind === 'arrow') {
    if (!hasEnds(ann)) return [];
    return [
      { id: 'start', x: ann.x1, y: ann.y1 },
      { id: 'end', x: ann.x2, y: ann.y2 },
    ];
  }
  if (ann.kind === 'rect' || ann.kind === 'ellipse') {
    if (!hasEnds(ann)) return [];
    const x = Math.min(ann.x1, ann.x2);
    const y = Math.min(ann.y1, ann.y2);
    return boxHandles({ x, y, w: Math.abs(ann.x2 - ann.x1), h: Math.abs(ann.y2 - ann.y1) }, true);
  }
  if (ann.kind === 'text') {
    const b = textGlyphBox(ann, measure);
    return b ? boxHandles(b, false) : [];
  }
  const b = pointsBox(ann.points ?? []);
  return b ? boxHandles(b, false) : [];
}

/** 点中了哪个控制点（tol 为画布像素容差） */
export function hitAnnotationHandle(
  ann: AnnotationShape,
  px: number,
  py: number,
  tol: number,
  measure: MeasureText,
): HandleId | null {
  let best: HandleId | null = null;
  let bestD = Infinity;
  for (const h of annotationHandles(ann, measure)) {
    const d = Math.max(Math.abs(px - h.x), Math.abs(py - h.y));
    if (d <= tol && d < bestD) {
      bestD = d;
      best = h.id;
    }
  }
  return best;
}

/** 四角等比缩放：返回以对角为锚点的缩放比例（拖过对角时保持最小尺寸，不翻转） */
function cornerScale(b: AnnBox, handle: HandleId, dx: number, dy: number): { sx: number; ax: number; ay: number } {
  const west = handle === 'nw' || handle === 'sw';
  const north = handle === 'nw' || handle === 'ne';
  const ax = west ? b.x + b.w : b.x;
  const ay = north ? b.y + b.h : b.y;
  const newW = Math.max(MIN_SHAPE, b.w + (west ? -dx : dx));
  const newH = Math.max(MIN_SHAPE, b.h + (north ? -dy : dy));
  // 取变化更大的方向，保持等比
  const s1 = b.w > 0 ? newW / b.w : 1;
  const s2 = b.h > 0 ? newH / b.h : 1;
  const sx = Math.abs(s1 - 1) >= Math.abs(s2 - 1) ? s1 : s2;
  return { sx: Math.max(0.05, sx), ax, ay };
}

/**
 * 按拖动量缩放标注（基于按下时的原始标注计算，避免累积误差）。
 * keepRatio：方框 / 圆形按住 Shift 时保持宽高比。
 */
export function resizeAnnotation<T extends AnnotationShape>(
  orig: T,
  handle: HandleId,
  dx: number,
  dy: number,
  measure: MeasureText,
  keepRatio = false,
): T {
  if (orig.kind === 'arrow') {
    if (!hasEnds(orig)) return orig;
    if (handle === 'start') return { ...orig, x1: orig.x1 + dx, y1: orig.y1 + dy };
    if (handle === 'end') return { ...orig, x2: orig.x2 + dx, y2: orig.y2 + dy };
    return orig;
  }

  if (orig.kind === 'rect' || orig.kind === 'ellipse') {
    if (!hasEnds(orig)) return orig;
    let x0 = Math.min(orig.x1, orig.x2);
    let y0 = Math.min(orig.y1, orig.y2);
    let x1 = Math.max(orig.x1, orig.x2);
    let y1 = Math.max(orig.y1, orig.y2);
    const w0 = x1 - x0;
    const h0 = y1 - y0;
    if (handle.includes('w')) x0 = Math.min(x0 + dx, x1 - MIN_SHAPE);
    if (handle.includes('e')) x1 = Math.max(x1 + dx, x0 + MIN_SHAPE);
    if (handle.includes('n')) y0 = Math.min(y0 + dy, y1 - MIN_SHAPE);
    if (handle.includes('s')) y1 = Math.max(y1 + dy, y0 + MIN_SHAPE);
    if (keepRatio && w0 > 0 && h0 > 0 && handle.length === 2) {
      const ratio = w0 / h0;
      const w = x1 - x0;
      const h = y1 - y0;
      if (w / h > ratio) {
        const nh = w / ratio;
        if (handle.includes('n')) y0 = y1 - nh;
        else y1 = y0 + nh;
      } else {
        const nw = h * ratio;
        if (handle.includes('w')) x0 = x1 - nw;
        else x1 = x0 + nw;
      }
    }
    return { ...orig, x1: x0, y1: y0, x2: x1, y2: y1 };
  }

  if (orig.kind === 'text') {
    const b = textGlyphBox(orig, measure);
    if (!b || orig.x1 === undefined || orig.y1 === undefined || !['nw', 'ne', 'se', 'sw'].includes(handle)) return orig;
    const { sx, ax, ay } = cornerScale(b, handle, dx, dy);
    const oldSz = textFontPx(orig);
    const newSz = Math.max(MIN_TEXT_FONT_PX, oldSz * sx);
    const k = newSz / oldSz;
    // 以对角为锚点缩放字身框，再换回「左端 + 基线」坐标
    const newX = ax + (b.x - ax) * k;
    const newTop = ay + (b.y - ay) * k;
    return { ...orig, width: newSz / 6, x1: newX, y1: newTop + newSz * 0.9 };
  }

  if (orig.kind === 'brush') {
    const pts = orig.points ?? [];
    const b = pointsBox(pts);
    if (!b || !['nw', 'ne', 'se', 'sw'].includes(handle)) return orig;
    const { sx, ax, ay } = cornerScale(b, handle, dx, dy);
    return { ...orig, points: pts.map((p) => ({ x: ax + (p.x - ax) * sx, y: ay + (p.y - ay) * sx })) };
  }

  return orig;
}

/** 画图时按住 Shift：方框变正方形、圆形变正圆（以起点为锚） */
export function constrainSquare(x1: number, y1: number, x2: number, y2: number): { x2: number; y2: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return { x2: x1 + Math.sign(dx || 1) * side, y2: y1 + Math.sign(dy || 1) * side };
}

/** 浏览器里的文字测量（与 renderComposite 相同字体） */
let measureCtx: CanvasRenderingContext2D | null = null;
export const measureAnnotationText: MeasureText = (text, fontPx) => {
  if (!measureCtx && typeof document !== 'undefined') measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * fontPx * 0.6;
  measureCtx.font = `700 ${fontPx}px "Inter", system-ui, sans-serif`;
  return measureCtx.measureText(text).width;
};
