/**
 * 看图划字视觉层（只负责绘制，不接管指针事件，满足 R8）：
 * - OcrHighlightSvg：挂在画布 transform 容器内，pointer-events-none，绘制悬停轻框与选中蓝底高亮
 * - OcrSelectionBar：挂在舞台屏幕坐标系内（不随缩放变形），紧贴选区上方（贴顶时自动翻到下方）
 */
import React, { useMemo } from 'react';
import { Check, Copy, ListChecks, X } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import { getSelectionHighlightRects } from './ocrPostprocess';
import type { CanvasOcrLine, OcrSelection } from './ocrTypes';

interface OcrHighlightSvgProps {
  width: number;
  height: number;
  lines: readonly CanvasOcrLine[];
  hoveredLineIdx: number | null;
  selection: OcrSelection | null;
}

export const OcrHighlightSvg: React.FC<OcrHighlightSvgProps> = ({
  width,
  height,
  lines,
  hoveredLineIdx,
  selection,
}) => {
  const rects = useMemo(
    () => (selection ? getSelectionHighlightRects(lines, selection) : []),
    [lines, selection],
  );
  const hovered = hoveredLineIdx !== null && hoveredLineIdx >= 0 && hoveredLineIdx < lines.length ? lines[hoveredLineIdx] : null;

  if (width <= 0 || height <= 0 || (!hovered && rects.length === 0)) return null;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      data-ocr-overlay=""
      className="pointer-events-none absolute inset-0 overflow-visible"
    >
      {hovered && (
        <rect
          x={hovered.box.x}
          y={hovered.box.y}
          width={hovered.box.w}
          height={hovered.box.h}
          rx={2}
          fill="rgba(56, 189, 248, 0.08)"
          stroke="rgba(125, 211, 252, 0.35)"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {rects.map((r, i) => (
        <rect
          key={i}
          data-ocr-highlight=""
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          rx={2}
          fill="rgba(56, 189, 248, 0.34)"
          stroke="rgba(125, 211, 252, 0.65)"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
};

interface OcrSelectionBarProps {
  stageWidth: number;
  stageHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  zoom: number;
  pan: { x: number; y: number };
  lines: readonly CanvasOcrLine[];
  selection: OcrSelection;
  copied: boolean;
  onCopy: () => void;
  onSelectAll: () => void;
  onClear: () => void;
}

export const OcrSelectionBar: React.FC<OcrSelectionBarProps> = ({
  stageWidth,
  stageHeight,
  canvasWidth,
  canvasHeight,
  zoom,
  pan,
  lines,
  selection,
  copied,
  onCopy,
  onSelectAll,
  onClear,
}) => {
  const { pick } = useLocale();

  const pos = useMemo(() => {
    const rects = getSelectionHighlightRects(lines, selection);
    if (rects.length === 0 || stageWidth <= 0 || stageHeight <= 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const r of rects) {
      if (r.x < minX) minX = r.x;
      if (r.y < minY) minY = r.y;
      if (r.x + r.w > maxX) maxX = r.x + r.w;
      if (r.y + r.h > maxY) maxY = r.y + r.h;
    }

    // 与 ImageEditorPane 舞台中心布局完全一致的屏幕坐标换算
    const originX = stageWidth / 2 + pan.x - (canvasWidth * zoom) / 2;
    const originY = stageHeight / 2 + pan.y - (canvasHeight * zoom) / 2;
    const sx0 = originX + minX * zoom;
    const sy0 = originY + minY * zoom;
    const sx1 = originX + maxX * zoom;
    const sy1 = originY + maxY * zoom;

    const barH = 34;
    const gap = 8;
    const centerX = Math.max(120, Math.min(stageWidth - 120, (sx0 + sx1) / 2));
    // 优先贴在选区上方，若靠近视窗顶部则自动翻转到选区下方
    const flipBelow = sy0 - barH - gap < 10;
    const rawTop = flipBelow ? sy1 + gap : sy0 - barH - gap;
    const top = Math.max(8, Math.min(stageHeight - barH - 8, rawTop));
    return { left: centerX, top };
  }, [canvasHeight, canvasWidth, lines, pan.x, pan.y, selection, stageHeight, stageWidth, zoom]);

  if (!pos) return null;

  return (
    <div
      data-ocr-selection-bar=""
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{ left: pos.left, top: pos.top }}
      className="absolute z-20 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-sky-400/35 bg-[#090e1d]/95 px-2 py-1 text-[11px] text-slate-100 shadow-[0_12px_36px_rgba(0,0,0,0.75)] backdrop-blur-xl"
    >
      <button
        type="button"
        onClick={onCopy}
        className="inline-flex items-center gap-1 rounded-lg bg-sky-400/20 px-2 py-0.5 font-medium text-sky-100 hover:bg-sky-400/30 cursor-pointer"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
        <span>{copied ? pick('已复制', 'Copied') : pick('复制 (Ctrl+C)', 'Copy (Ctrl+C)')}</span>
      </button>
      <button
        type="button"
        onClick={onSelectAll}
        className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-slate-200 hover:bg-white/10 cursor-pointer"
      >
        <ListChecks className="h-3 w-3 text-sky-300" />
        <span>{pick('全选', 'All')}</span>
      </button>
      <button
        type="button"
        onClick={onClear}
        title={pick('取消选区 (Esc)', 'Clear selection (Esc)')}
        className="inline-flex items-center rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
};
