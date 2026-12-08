import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Download,
  FileDown,
  FileText,
  FlipHorizontal,
  FlipVertical,
  Grid2x2,
  Hand,
  Loader2,
  Maximize2,
  Pencil,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  ScanText,
  Circle,
  SlidersHorizontal,
  Square,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import { sfx } from '../../utils/sfx';
import { formatBytes, getExtension, saveBlobInPlaceOrAs } from './fileEngine';
import type { ReaderFileHandle } from './launchBridge';
import { HUGE_IMAGE_PIXELS, parseBmpHeader } from './hugeImage';
import { HugeImageViewer, type HugeImageSource } from './HugeImageViewer';
import { STATUS_BAR_CLASS, STATUS_OVERLAY_CLASS, ToolbarHost } from './chromeSlots';
import { useEscapeLayer } from '../../utils/useEscapeLayer';
import { OCR_FIRST_LOAD_MB } from './ocrManifest';
import {
  annotationBox,
  annotationHandles,
  constrainSquare,
  handleCursor,
  hitAnnotationHandle,
  hitTopAnnotation,
  measureAnnotationText,
  resizeAnnotation,
  textFontPx,
  translateAnnotation,
  type HandleId,
} from './annotationGeometry';
import {
  checkOcrModelsCachedFast,
  clearOcrModelCache,
  dismissOcrPromptThisSession,
  getCachedOcrResult,
  getOcrAutoEnabled,
  getOcrMode,
  hasOcrDownloadConsent,
  isOcrPromptDismissedThisSession,
  recognizeOriginalImage,
  setOcrAutoEnabled,
  setOcrDownloadConsent,
  setOcrMode as persistOcrMode,
  type OcrMode,
} from './ocrEngine';
import {
  bakeOcrLinesForTransform,
  buildOcrSpatialIndex,
  canvasRectToSource,
  mergeRegionOcrLines,
  extractSelectedText,
  hitTestOcrPoint,
  mapOcrLinesToCanvas,
  nearestOcrPos,
} from './ocrPostprocess';
import type { OcrLine, OcrPos, OcrRect, OcrSelection, OcrStage } from './ocrTypes';
import { OcrHighlightSvg, OcrSelectionBar } from './OcrTextOverlay';

export interface ImageGalleryThumb {
  id: string;
  name: string;
  url: string;
}

export interface ImageEditorPaneProps {
  tabId: string;
  file: File;
  handle: ReaderFileHandle | null;
  filename: string;
  gallery: ImageGalleryThumb[];
  onSelectTab: (id: string) => void;
  saveActionRef: React.MutableRefObject<((forceSaveAs?: boolean) => Promise<void>) | null>;
  /** 切换标签 / 关闭工作台前暂存的未保存编辑状态 */
  draft?: unknown;
  onStashDraft: (draft: ImageDraft | null) => void;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: (nextHandle: ReaderFileHandle | null, nextName: string, nextFile: File) => void;
  /** 将识别出的整图文字在新文本标签页中打开（复用 OmniReaderTool.openEntries） */
  onOpenTextTab?: (filename: string, text: string) => void;
  onNotify: (msg: string) => void;
  /** 紧凑模式：工具条挂到顶部细栏；状态条变成右下角角标 */
  toolbarSlot?: HTMLElement | null;
  statusOverlay?: boolean;
}

/** ocr：框选一块区域识字 */
type ToolMode = 'pan' | 'crop' | 'brush' | 'rect' | 'ellipse' | 'arrow' | 'mosaic' | 'text' | 'ocr';

/** 烘焙代次（模块级，跨标签 / 重新挂载也不重复），用于区分烘焙后识别结果的缓存键 */
let globalBakeGen = 0;
type ExportFormat = 'image/png' | 'image/webp' | 'image/jpeg';

interface AnnotationItem {
  kind: 'brush' | 'rect' | 'ellipse' | 'arrow' | 'mosaic' | 'text';
  color: string;
  width: number;
  points?: Array<{ x: number; y: number }>;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  text?: string;
}

interface SourceImage {
  el: CanvasImageSource;
  w: number;
  h: number;
}

type CropBox = { x: number; y: number; w: number; h: number };

export interface ImageDraft {
  kind: 'image-draft';
  source: SourceImage;
  original: SourceImage;
  baked: boolean;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  brightness: number;
  contrast: number;
  saturate: number;
  appliedCrop: CropBox | null;
  annotations: AnnotationItem[];
  exportFmt: ExportFormat;
  exportQuality: number;
  ocrSourceLines?: OcrLine[] | null;
  ocrOriginalLines?: OcrLine[] | null;
}

function isImageDraft(d: unknown): d is ImageDraft {
  return !!d && (d as ImageDraft).kind === 'image-draft';
}

/** 能被原位写回的原始格式（按扩展名判断）；GIF / BMP / ICO / AVIF 等浏览器无法编码，只能另存 */
function nativeFormat(name: string, mime: string): ExportFormat | null {
  const ext = getExtension(name);
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (!ext && (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp')) {
    return mime as ExportFormat;
  }
  return null;
}

const PALETTE = ['#38BDF8', '#F43F5E', '#FBBF24', '#34D399', '#FFFFFF', '#0F172A'];

function guessFormat(name: string, mime: string): ExportFormat {
  const ext = getExtension(name);
  if (ext === 'webp' || mime === 'image/webp') return 'image/webp';
  if (ext === 'jpg' || ext === 'jpeg' || mime === 'image/jpeg') return 'image/jpeg';
  return 'image/png';
}

function extForFormat(fmt: ExportFormat): string {
  if (fmt === 'image/webp') return 'webp';
  if (fmt === 'image/jpeg') return 'jpg';
  return 'png';
}

export const ImageEditorPane: React.FC<ImageEditorPaneProps> = ({
  tabId,
  file,
  handle,
  filename,
  gallery,
  onSelectTab,
  saveActionRef,
  draft,
  onStashDraft,
  onDirtyChange,
  onSaved,
  onOpenTextTab,
  onNotify,
  toolbarSlot = null,
  statusOverlay = false,
}) => {
  const { pick } = useLocale();
  const stageRef = useRef<HTMLDivElement>(null);
  /** 鼠标是否在看图舞台上（Space 只在这里才当作「按住平移」，否则保留按钮的空格点击） */
  const pointerOverStageRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // 当前像素来源（可能是原图，也可能是「烘焙」后的画布）与原图（用于「还原原图」）
  const sourceRef = useRef<SourceImage | null>(null);
  const originalRef = useRef<SourceImage | null>(null);
  const initialDraftRef = useRef<ImageDraft | null>(isImageDraft(draft) ? draft : null);
  const [baked, setBaked] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<boolean>(false);
  /** 超大图片（> 4000 万像素）改用只读的分块查看器 */
  const [huge, setHuge] = useState<HugeImageSource | null>(null);

  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [checkerBg, setCheckerBg] = useState<boolean>(true);
  const [tool, setTool] = useState<ToolMode>('pan');
  const [color, setColor] = useState<string>('#F43F5E');
  const [strokeW, setStrokeW] = useState<number>(4);
  const [adjustOpen, setAdjustOpen] = useState<boolean>(false);
  useEscapeLayer(adjustOpen, () => setAdjustOpen(false));

  // 图像变换与调色状态
  const [rotation, setRotation] = useState<number>(0); // 0 | 90 | 180 | 270
  const [flipX, setFlipX] = useState<boolean>(false);
  const [flipY, setFlipY] = useState<boolean>(false);
  const [brightness, setBrightness] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(100);
  const [saturate, setSaturate] = useState<number>(100);
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null,
  );
  const [appliedCrop, setAppliedCrop] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [annotations, setAnnotations] = useState<AnnotationItem[]>([]);
  const annotationsRef = useRef<AnnotationItem[]>([]);
  annotationsRef.current = annotations;
  // 标注撤销：每次添加 / 移动 / 删除前记一份快照，Ctrl+Z 按操作撤回（移动也能撤回）
  const annUndoRef = useRef<AnnotationItem[][]>([]);
  // 选中 / 悬停的标注（方框、箭头、文字、画笔可拖动移动；马赛克不可移动，避免露出被打码的内容）
  const [selectedAnn, setSelectedAnn] = useState<number | null>(null);
  const [hoverAnn, setHoverAnn] = useState<number | null>(null);
  useEscapeLayer(selectedAnn !== null, () => setSelectedAnn(null));
  const pushAnnUndo = (snapshot: AnnotationItem[]) => {
    annUndoRef.current.push(snapshot);
    if (annUndoRef.current.length > 100) annUndoRef.current.shift();
  };
  /** 整组标注被替换（换图 / 烘焙 / 还原 / 恢复草稿）：撤销记录与选中状态作废 */
  const resetAnnHistory = () => {
    annUndoRef.current = [];
    setSelectedAnn(null);
    setHoverAnn(null);
  };
  const undoAnnotation = () => {
    const prev = annUndoRef.current.pop();
    if (prev) setAnnotations(prev);
    else if (annotationsRef.current.length > 0) setAnnotations((cur) => cur.slice(0, -1));
    else return false;
    setSelectedAnn(null);
    setHoverAnn(null);
    return true;
  };
  const deleteSelectedAnnotation = () => {
    const idx = selectedAnnRef.current;
    if (idx === null || idx >= annotationsRef.current.length) return false;
    pushAnnUndo(annotationsRef.current);
    setAnnotations((cur) => cur.filter((_, i) => i !== idx));
    setSelectedAnn(null);
    setHoverAnn(null);
    return true;
  };
  const selectedAnnRef = useRef<number | null>(null);
  selectedAnnRef.current = selectedAnn;
  // 选中标注的缩放控制点：悬停在哪个控制点上（决定光标）
  const [hoverHandle, setHoverHandle] = useState<HandleId | null>(null);
  useEffect(() => {
    if (selectedAnn === null) setHoverHandle(null);
  }, [selectedAnn]);
  // 切换工具时清掉悬停状态（否则切到框选识字 / 裁剪后，光标还停在上一个工具的「移动」样式）
  useEffect(() => {
    setHoverAnn(null);
    setHoverHandle(null);
  }, [tool]);
  const annKeyActionsRef = useRef({ undoAnnotation, deleteSelectedAnnotation });
  annKeyActionsRef.current = { undoAnnotation, deleteSelectedAnnotation };
  const [draftAnn, setDraftAnnState] = useState<AnnotationItem | null>(null);
  // 草稿同步存一份在 ref 里：松开鼠标时 state 可能还没反映最后一次 pointermove（快速拖动会少掉最后一段）
  const draftAnnRef = useRef<AnnotationItem | null>(null);
  const setDraftAnn = useCallback(
    (v: AnnotationItem | null | ((prev: AnnotationItem | null) => AnnotationItem | null)) => {
      const next = typeof v === 'function' ? v(draftAnnRef.current) : v;
      draftAnnRef.current = next;
      setDraftAnnState(next);
    },
    [],
  );

  const [exportFmt, setExportFmt] = useState<ExportFormat>(() => guessFormat(filename, file.type));
  const [exportQuality, setExportQuality] = useState<number>(92);
  const [saving, setSaving] = useState<boolean>(false);
  const [textStampInput, setTextStampInput] = useState<{ x: number; y: number; value: string } | null>(
    null,
  );

  // ---- 看图划字（本地 PP-OCRv4 Phase 1）----
  const [ocrAuto, setOcrAuto] = useState<boolean>(() => getOcrAutoEnabled());
  const [ocrStage, setOcrStage] = useState<OcrStage>('idle');
  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const [ocrModelsCached, setOcrModelsCached] = useState<boolean>(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  /** 当前 sourceRef 坐标系下的识别结果（未经 rotation/flip/crop，几何变换时仅做坐标换算） */
  const [ocrSourceLines, setOcrSourceLines] = useState<OcrLine[] | null>(null);
  /** 原始解码图像坐标下的识别结果（用于「还原原图」） */
  const ocrOriginalRef = useRef<OcrLine[] | null>(null);
  const ocrSourceLinesRef = useRef<OcrLine[] | null>(null);
  // 识字方式：框选（默认）/ 整图；框选时正在拖的框（画布坐标）与等待下载确认的框
  const [ocrMode, setOcrModeState] = useState<OcrMode>(() => getOcrMode());
  const [ocrRegionRect, setOcrRegionRectState] = useState<OcrRect | null>(null);
  const ocrRegionRectRef = useRef<OcrRect | null>(null);
  const setOcrRegionRect = useCallback((r: OcrRect | null) => {
    ocrRegionRectRef.current = r;
    setOcrRegionRectState(r);
  }, []);
  const pendingRegionRef = useRef<OcrRect | null>(null);
  /** 区域识别完成后，自动选中这块区域里的文字（画布坐标） */
  const autoSelectRegionRef = useRef<OcrRect | null>(null);
  ocrSourceLinesRef.current = ocrSourceLines;
  const [imageReadySeq, setImageReadySeq] = useState<number>(0);
  const ocrJobIdRef = useRef<number>(0);
  const [ocrMenuOpen, setOcrMenuOpen] = useState<boolean>(false);
  const ocrMenuRef = useRef<HTMLDivElement>(null);
  useEscapeLayer(ocrMenuOpen, () => setOcrMenuOpen(false));
  const [ocrSelection, setOcrSelection] = useState<OcrSelection | null>(null);
  useEscapeLayer(ocrSelection !== null, () => setOcrSelection(null));
  useEscapeLayer(tool === 'ocr', () => {
    setTool('pan');
    setOcrRegionRect(null);
  });
  const [ocrHoveredLine, setOcrHoveredLine] = useState<number | null>(null);
  const [ocrCopied, setOcrCopied] = useState<boolean>(false);
  const [spaceHeld, setSpaceHeld] = useState<boolean>(false);
  const spaceHeldRef = useRef<boolean>(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const isEdited =
    rotation !== 0 ||
    flipX ||
    flipY ||
    brightness !== 100 ||
    contrast !== 100 ||
    saturate !== 100 ||
    Boolean(appliedCrop) ||
    annotations.length > 0 ||
    baked;

  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;

  useEffect(() => {
    onDirtyChangeRef.current(isEdited);
  }, [isEdited]);

  // 卸载（切标签 / 翻图 / 关闭工作台）时暂存未保存的编辑
  const snapshotRef = useRef<ImageDraft | null>(null);
  snapshotRef.current =
    isEdited && sourceRef.current && originalRef.current
      ? {
          kind: 'image-draft',
          source: sourceRef.current,
          original: originalRef.current,
          baked,
          rotation,
          flipX,
          flipY,
          brightness,
          contrast,
          saturate,
          appliedCrop,
          annotations,
          exportFmt,
          exportQuality,
          ocrSourceLines,
          ocrOriginalLines: ocrOriginalRef.current,
        }
      : null;
  const onStashDraftRef = useRef(onStashDraft);
  onStashDraftRef.current = onStashDraft;
  useEffect(() => () => onStashDraftRef.current(snapshotRef.current), []);

  // 有效输出画布像素尺寸（考虑旋转与已应用裁剪）
  const baseW = appliedCrop ? appliedCrop.w : naturalSize.w;
  const baseH = appliedCrop ? appliedCrop.h : naturalSize.h;
  const outW = rotation % 180 === 0 ? baseW : baseH;
  const outH = rotation % 180 === 0 ? baseH : baseW;

  const fitToStage = useCallback((w: number, h: number) => {
    const el = stageRef.current;
    if (!el || w <= 0 || h <= 0) return;
    const pad = 36;
    const scale = Math.min(1, (el.clientWidth - pad) / w, (el.clientHeight - pad) / h);
    const z = Math.max(0.1, Number(scale.toFixed(3)));
    fitZoomRef.current = z;
    setZoom(z);
    setPan({ x: 0, y: 0 });
  }, []);

  // 窗口 / 面板尺寸变化：如果当前仍是「适应窗口」状态（没有手动缩放或平移），自动重新适应
  const fitZoomRef = useRef<number | null>(null);
  const outSizeRef = useRef({ w: outW, h: outH });
  outSizeRef.current = { w: outW, h: outH };
  const viewStateRef = useRef({ zoom, pan });
  viewStateRef.current = { zoom, pan };
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setStageSize({ w: el.clientWidth, h: el.clientHeight });
        const { zoom: z, pan: p } = viewStateRef.current;
        const { w, h } = outSizeRef.current;
        if (fitZoomRef.current !== null && Math.abs(z - fitZoomRef.current) < 1e-6 && p.x === 0 && p.y === 0) fitToStage(w, h);
      });
    });
    setStageSize({ w: el.clientWidth, h: el.clientHeight });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [fitToStage]);

  // 解码当前文件图片（或从草稿恢复未保存的编辑）
  useEffect(() => {
    let alive = true;
    const restored = initialDraftRef.current;
    if (restored) {
      initialDraftRef.current = null;
      sourceRef.current = restored.source;
      originalRef.current = restored.original;
      setNaturalSize({ w: restored.source.w, h: restored.source.h });
      setBaked(restored.baked);
      setRotation(restored.rotation);
      setFlipX(restored.flipX);
      setFlipY(restored.flipY);
      setBrightness(restored.brightness);
      setContrast(restored.contrast);
      setSaturate(restored.saturate);
      setAppliedCrop(restored.appliedCrop);
      setAnnotations(restored.annotations);
      resetAnnHistory();
      setExportFmt(restored.exportFmt);
      setExportQuality(restored.exportQuality);
      if (restored.ocrSourceLines) {
        ocrOriginalRef.current = restored.ocrOriginalLines ?? restored.ocrSourceLines;
        setOcrSourceLines(restored.ocrSourceLines);
        setOcrStage('ready');
      }
      setImageReadySeq((s) => s + 1);
      const bw = restored.appliedCrop ? restored.appliedCrop.w : restored.source.w;
      const bh = restored.appliedCrop ? restored.appliedCrop.h : restored.source.h;
      const rotated = restored.rotation % 180 !== 0;
      window.requestAnimationFrame(() => fitToStage(rotated ? bh : bw, rotated ? bw : bh));
      return;
    }
    setHuge(null);
    let url: string | null = null;
    const startDecode = () => {
    url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      if (alive) setLoadError(true);
    };
    img.onload = () => {
      if (!alive) return;
      if (img.naturalWidth * img.naturalHeight > HUGE_IMAGE_PIXELS) {
        setHuge({ kind: 'img', width: img.naturalWidth, height: img.naturalHeight });
        return;
      }
      const src: SourceImage = { el: img, w: img.naturalWidth, h: img.naturalHeight };
      sourceRef.current = src;
      originalRef.current = src;
      setLoadError(false);
      setBaked(false);
      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
      setRotation(0);
      setFlipX(false);
      setFlipY(false);
      setBrightness(100);
      setContrast(100);
      setSaturate(100);
      setAppliedCrop(null);
      setCropRect(null);
      setAnnotations([]);
      resetAnnHistory();
      setDraftAnn(null);
      setExportFmt(guessFormat(filename, file.type));
      ocrOriginalRef.current = null;
      setOcrSourceLines(null);
      setOcrSelection(null);
      setOcrHoveredLine(null);
      setOcrStage('idle');
      setOcrError(null);
      setImageReadySeq((s) => s + 1);
      window.requestAnimationFrame(() => fitToStage(img.naturalWidth, img.naturalHeight));
    };
    img.src = url;
    };
    // 未压缩 BMP 先看文件头：超大图直接走分块查看器，不让浏览器整张解码（几百 MB 时又慢又会失败）
    const isBmp = getExtension(filename) === 'bmp' || file.type === 'image/bmp';
    if (isBmp) {
      void parseBmpHeader(file)
        .catch(() => null)
        .then((info) => {
          if (!alive) return;
          if (info && info.width * info.height > HUGE_IMAGE_PIXELS) setHuge({ kind: 'bmp', bmp: info });
          else startDecode();
        });
    } else {
      startDecode();
    }
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, filename, fitToStage, tabId]);

  // 高分辨率合成渲染函数（既用于屏幕预览也用于 Ctrl+S 原位无损导出）
  const renderComposite = useCallback(
    (targetCanvas: HTMLCanvasElement, includeDraft: boolean) => {
      const src = sourceRef.current;
      if (!src || outW <= 0 || outH <= 0) return;
      targetCanvas.width = outW;
      targetCanvas.height = outH;
      const ctx = targetCanvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, outW, outH);
      ctx.save();
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)`;
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);

      const sx = appliedCrop ? appliedCrop.x : 0;
      const sy = appliedCrop ? appliedCrop.y : 0;
      const sw = appliedCrop ? appliedCrop.w : src.w;
      const sh = appliedCrop ? appliedCrop.h : src.h;
      ctx.drawImage(src.el, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
      ctx.restore();

      const allAnns = includeDraft && draftAnn ? [...annotations, draftAnn] : annotations;
      for (const ann of allAnns) {
        if (ann.kind === 'mosaic' && ann.x1 !== undefined && ann.y1 !== undefined && ann.x2 !== undefined && ann.y2 !== undefined) {
          const rx = Math.max(0, Math.floor(Math.min(ann.x1, ann.x2)));
          const ry = Math.max(0, Math.floor(Math.min(ann.y1, ann.y2)));
          const rw = Math.min(outW - rx, Math.ceil(Math.abs(ann.x2 - ann.x1)));
          const rh = Math.min(outH - ry, Math.ceil(Math.abs(ann.y2 - ann.y1)));
          if (rw > 4 && rh > 4) {
            const block = Math.max(8, Math.round(Math.min(outW, outH) / 60));
            const tmp = document.createElement('canvas');
            const tw = Math.max(1, Math.round(rw / block));
            const th = Math.max(1, Math.round(rh / block));
            tmp.width = tw;
            tmp.height = th;
            const tctx = tmp.getContext('2d');
            if (tctx) {
              tctx.imageSmoothingEnabled = false;
              tctx.drawImage(targetCanvas, rx, ry, rw, rh, 0, 0, tw, th);
              ctx.save();
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(tmp, 0, 0, tw, th, rx, ry, rw, rh);
              ctx.restore();
            }
          }
        } else if (ann.kind === 'brush' && ann.points && ann.points.length > 1) {
          ctx.save();
          ctx.strokeStyle = ann.color;
          ctx.lineWidth = ann.width;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(ann.points[0].x, ann.points[0].y);
          for (let i = 1; i < ann.points.length; i++) {
            ctx.lineTo(ann.points[i].x, ann.points[i].y);
          }
          ctx.stroke();
          ctx.restore();
        } else if (ann.kind === 'rect' && ann.x1 !== undefined && ann.y1 !== undefined && ann.x2 !== undefined && ann.y2 !== undefined) {
          ctx.save();
          ctx.strokeStyle = ann.color;
          ctx.lineWidth = ann.width;
          ctx.strokeRect(
            Math.min(ann.x1, ann.x2),
            Math.min(ann.y1, ann.y2),
            Math.abs(ann.x2 - ann.x1),
            Math.abs(ann.y2 - ann.y1),
          );
          ctx.restore();
        } else if (ann.kind === 'arrow' && ann.x1 !== undefined && ann.y1 !== undefined && ann.x2 !== undefined && ann.y2 !== undefined) {
          const headLen = Math.max(14, ann.width * 4.5);
          const angle = Math.atan2(ann.y2 - ann.y1, ann.x2 - ann.x1);
          ctx.save();
          ctx.strokeStyle = ann.color;
          ctx.fillStyle = ann.color;
          ctx.lineWidth = ann.width;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(ann.x1, ann.y1);
          ctx.lineTo(ann.x2, ann.y2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(ann.x2, ann.y2);
          ctx.lineTo(
            ann.x2 - headLen * Math.cos(angle - Math.PI / 6),
            ann.y2 - headLen * Math.sin(angle - Math.PI / 6),
          );
          ctx.lineTo(
            ann.x2 - headLen * Math.cos(angle + Math.PI / 6),
            ann.y2 - headLen * Math.sin(angle + Math.PI / 6),
          );
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else if (ann.kind === 'ellipse' && ann.x1 !== undefined && ann.y1 !== undefined && ann.x2 !== undefined && ann.y2 !== undefined) {
          const rx = Math.abs(ann.x2 - ann.x1) / 2;
          const ry = Math.abs(ann.y2 - ann.y1) / 2;
          if (rx > 0.5 && ry > 0.5) {
            ctx.save();
            ctx.strokeStyle = ann.color;
            ctx.lineWidth = ann.width;
            ctx.beginPath();
            ctx.ellipse(Math.min(ann.x1, ann.x2) + rx, Math.min(ann.y1, ann.y2) + ry, rx, ry, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        } else if (ann.kind === 'text' && ann.text && ann.x1 !== undefined && ann.y1 !== undefined) {
          // 与 annotationGeometry 的命中 / 缩放保持同一字号公式
          const sz = textFontPx(ann);
          ctx.save();
          ctx.font = `700 ${sz}px "Inter", system-ui, sans-serif`;
          ctx.lineWidth = Math.max(3, sz * 0.14);
          ctx.strokeStyle = 'rgba(5, 6, 11, 0.85)';
          ctx.fillStyle = ann.color;
          ctx.strokeText(ann.text, ann.x1, ann.y1);
          ctx.fillText(ann.text, ann.x1, ann.y1);
          ctx.restore();
        }
      }
    },
    [annotations, appliedCrop, brightness, contrast, draftAnn, flipX, flipY, outH, outW, rotation, saturate],
  );

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || outW <= 0 || outH <= 0) return;
    renderComposite(cv, true);
  }, [outH, outW, renderComposite]);

  // Ctrl+S 原位保存或另存转格式
  const handleSaveImage = useCallback(
    async (forceSaveAs = false) => {
      if (outW <= 0 || outH <= 0) return;
      const nativeFmt = nativeFormat(filename, file.type);
      let saveAs = forceSaveAs;
      if (!forceSaveAs) {
        // 没有修改时不重新编码（JPG/WebP 每存一次都会再损失一次画质）
        if (!isEdited) {
          onNotify(pick('图片没有修改，无需保存', 'No changes to save'));
          return;
        }
        // GIF / BMP / ICO / AVIF 不能原位写回（会把 PNG 数据写进 .gif 文件），改为另存
        if (!nativeFmt) {
          saveAs = true;
          onNotify(
            pick(
              `${getExtension(filename).toUpperCase() || '该'} 格式无法原位写回，改为另存为 ${extForFormat(exportFmt).toUpperCase()}`,
              `Cannot overwrite this format; saving as ${extForFormat(exportFmt).toUpperCase()}`,
            ),
          );
        }
      }
      setSaving(true);
      try {
        let off = document.createElement('canvas');
        renderComposite(off, false);
        const targetFmt = saveAs ? exportFmt : (nativeFmt ?? exportFmt);
        if (targetFmt === 'image/jpeg') {
          // JPG 没有透明通道：透明区域铺白底，而不是变成黑色
          const flat = document.createElement('canvas');
          flat.width = off.width;
          flat.height = off.height;
          const fctx = flat.getContext('2d');
          if (fctx) {
            fctx.fillStyle = '#FFFFFF';
            fctx.fillRect(0, 0, flat.width, flat.height);
            fctx.drawImage(off, 0, 0);
            off = flat;
          }
        }
        const blob = await new Promise<Blob>((resolve, reject) => {
          off.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Canvas encode failed'))),
            targetFmt,
            targetFmt === 'image/png' ? undefined : exportQuality / 100,
          );
        });

        const base = filename.replace(/\.[^.]+$/, '');
        const suggested = saveAs ? `${base}.${extForFormat(targetFmt)}` : filename;
        const result = await saveBlobInPlaceOrAs({
          blob,
          filename: suggested,
          handle,
          forceSaveAs: saveAs,
        });
        const nextFile = new File([blob], result.filename, {
          type: targetFmt,
          lastModified: Date.now(),
        });
        onSaved(result.handle, result.filename, nextFile);
        sfx.success();
        onNotify(
          result.savedInPlace
            ? pick(`图片已原位保存：${result.filename}`, `Saved in place: ${result.filename}`)
            : pick(`图片已导出：${result.filename} (${formatBytes(blob.size)})`, `Exported: ${result.filename}`),
        );
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          sfx.guard();
          onNotify(err instanceof Error ? err.message : pick('图片保存失败', 'Image save failed'));
        }
      } finally {
        setSaving(false);
      }
    },
    [exportFmt, exportQuality, file.type, filename, handle, isEdited, onNotify, onSaved, outH, outW, pick, renderComposite],
  );

  useEffect(() => {
    const fn = huge
      ? async () => {
          onNotify(pick('超大图片为只读查看，可用「导出当前区域」按原始分辨率另存', 'Huge images are read-only; use Export region'));
        }
      : handleSaveImage;
    saveActionRef.current = fn;
    return () => {
      if (saveActionRef.current === fn) saveActionRef.current = null;
    };
  }, [handleSaveImage, huge, onNotify, pick, saveActionRef]);

  // 当前画布坐标系下的 OCR 行（随旋转 / 翻转 / 裁剪实时换算，绝不重新推理）
  const canvasOcrLines = useMemo(() => {
    if (!ocrSourceLines || naturalSize.w <= 0 || naturalSize.h <= 0) return [];
    return mapOcrLinesToCanvas(ocrSourceLines, {
      srcW: naturalSize.w,
      srcH: naturalSize.h,
      crop: appliedCrop,
      flipX,
      flipY,
      rotation,
    });
  }, [appliedCrop, flipX, flipY, naturalSize.h, naturalSize.w, ocrSourceLines, rotation]);

  const ocrSpatialIndex = useMemo(() => buildOcrSpatialIndex(canvasOcrLines), [canvasOcrLines]);

  // 几何变换或切换非浏览工具时清空选区与悬停态
  useEffect(() => {
    setOcrSelection(null);
    setOcrHoveredLine(null);
  }, [appliedCrop, flipX, flipY, rotation, tool]);

  // 框选识字完成：选中这块区域里的文字，直接 Ctrl+C 即可复制
  useEffect(() => {
    const r = autoSelectRegionRef.current;
    if (!r) return;
    autoSelectRegionRef.current = null;
    let first = -1;
    let last = -1;
    canvasOcrLines.forEach((l, i) => {
      const cx = l.box.x + l.box.w / 2;
      const cy = l.box.y + l.box.h / 2;
      if (cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) {
        if (first < 0) first = i;
        last = i;
      }
    });
    if (first < 0) return;
    setOcrSelection({
      anchor: { lineIdx: first, charIdx: 0 },
      focus: { lineIdx: last, charIdx: Math.max(0, canvasOcrLines[last].chars.length - 1) },
    });
  }, [canvasOcrLines]);

  // 点击外部关闭「识字」下拉菜单
  useEffect(() => {
    if (!ocrMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (ocrMenuRef.current && !ocrMenuRef.current.contains(e.target as Node)) {
        setOcrMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [ocrMenuOpen]);

  /** 进行中的识别任务针对哪张图：原图（还原后仍有用）还是烘焙画面 */
  const ocrInFlightRef = useRef<'orig' | 'baked' | null>(null);
  /** 当前烘焙画面的代次（全局唯一）：不同次裁剪 / 标注烘焙即使尺寸相同，识别结果也不能共用缓存 */
  const bakeGenRef = useRef(0);
  const ocrCacheKeyFor = useCallback(
    (src: SourceImage) => `${filename}|${file.size}|${file.lastModified}|${src.w}x${src.h}`,
    [file.lastModified, file.size, filename],
  );

  /** 作废进行中的识别任务；正在显示进度的话退回空闲（已有文字层的保留） */
  const cancelInFlightOcr = () => {
    ocrJobIdRef.current++;
    ocrInFlightRef.current = null;
    setOcrStage((st) =>
      st === 'recognizing' || st === 'downloading' || st === 'initializing' ? (ocrSourceLinesRef.current ? 'ready' : 'idle') : st,
    );
  };

  const runOcrJob = useCallback(
    async (allowDownload: boolean, forceRefresh = false) => {
      const targetSrc = baked ? sourceRef.current : originalRef.current;
      if (!targetSrc || huge || loadError) return;
      const jobId = ++ocrJobIdRef.current;
      const key = `${ocrCacheKeyFor(targetSrc)}|${baked ? `baked#${bakeGenRef.current}` : 'orig'}`;

      if (!forceRefresh) {
        const hit = getCachedOcrResult(key);
        if (hit) {
          if (!baked) ocrOriginalRef.current = hit.lines;
          setOcrSourceLines(hit.lines);
          setOcrModelsCached(true);
          setOcrStage('ready');
          setOcrError(null);
          return;
        }
      }

      setOcrError(null);
      setOcrProgress(0);
      ocrInFlightRef.current = baked ? 'baked' : 'orig';
      setOcrStage(ocrModelsCached ? 'recognizing' : allowDownload ? 'downloading' : 'recognizing');

      try {
        const res = await recognizeOriginalImage(targetSrc, key, {
          allowDownload,
          forceRefresh,
          onProgress: (stage, pct) => {
            if (jobId !== ocrJobIdRef.current) return;
            setOcrStage(stage);
            setOcrProgress(pct);
          },
        });
        // 原图任务的结果始终属于原图：即使期间画面被烘焙，也留给「还原全部编辑」使用
        if (!baked && originalRef.current === targetSrc) ocrOriginalRef.current = res.lines;
        if (jobId !== ocrJobIdRef.current) return;
        ocrInFlightRef.current = null;
        setOcrSourceLines(res.lines);
        setOcrModelsCached(true);
        setOcrStage('ready');
        setOcrError(null);
      } catch (err) {
        if (jobId !== ocrJobIdRef.current) return;
        ocrInFlightRef.current = null;
        const code = (err as Error & { code?: string })?.code;
        // 被更新的识别请求取代（快速翻图）：不是错误
        if (code === 'SUPERSEDED') return;
        if (code === 'NEEDS_DOWNLOAD') {
          setOcrStage('needs-consent');
          return;
        }
        setOcrStage('error');
        setOcrError(
          code === 'DOWNLOAD_FAILED'
            ? pick('识字模型下载失败', 'OCR model download failed')
            : pick('图片识字失败', 'OCR recognition failed'),
        );
      }
    },
    [baked, huge, loadError, ocrCacheKeyFor, ocrModelsCached, pick],
  );

  // 打开图片后自动检测缓存并按需触发一次后台识字（仅依赖 imageReadySeq / ocrAuto，几何变换不触发）
  useEffect(() => {
    if (imageReadySeq === 0 || huge || loadError || !originalRef.current) return;
    let alive = true;
    let timer: number | null = null;
    const orig = originalRef.current;
    const key = `${ocrCacheKeyFor(orig)}|orig`;

    void checkOcrModelsCachedFast().then((cached) => {
      if (!alive) return;
      setOcrModelsCached(cached);
      if (ocrSourceLinesRef.current !== null) return;

      const hit = getCachedOcrResult(key);
      if (hit) {
        ocrOriginalRef.current = hit.lines;
        setOcrSourceLines(hit.lines);
        setOcrStage('ready');
        return;
      }
      // 框选模式（默认）不自动识别整张图：等用户框选
      if (!ocrAuto || ocrMode === 'region') {
        setOcrStage('idle');
        return;
      }
      if (cached || hasOcrDownloadConsent()) {
        timer = window.setTimeout(() => {
          if (alive) void runOcrJob(true, false);
        }, 220);
      } else if (!isOcrPromptDismissedThisSession()) {
        setOcrStage('needs-consent');
      } else {
        setOcrStage('idle');
      }
    });

    return () => {
      alive = false;
      if (timer !== null) window.clearTimeout(timer);
      ocrJobIdRef.current++;
      ocrInFlightRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [huge, imageReadySeq, loadError, ocrAuto, ocrMode]);

  /** 框选识字：只识别画布上框出的这一块，结果并入已有文字层 */
  const runOcrRegion = async (canvasRect: OcrRect) => {
    const src = sourceRef.current;
    if (!src || huge || loadError) return;
    const region = canvasRectToSource(
      canvasRect,
      { srcW: naturalSize.w, srcH: naturalSize.h, crop: appliedCrop, flipX, flipY, rotation },
      6,
    );
    if (!region) {
      setOcrRegionRect(null);
      return;
    }
    if (!ocrModelsCached && !hasOcrDownloadConsent()) {
      // 首次使用：先请用户确认下载，确认后继续识别这一块
      pendingRegionRef.current = canvasRect;
      setOcrStage('needs-consent');
      return;
    }
    const isBaked = baked;
    const jobId = ++ocrJobIdRef.current;
    const key = `${ocrCacheKeyFor(src)}|${isBaked ? `baked#${bakeGenRef.current}` : 'orig'}|r${region.x},${region.y},${region.w},${region.h}`;
    setOcrError(null);
    setOcrProgress(0);
    ocrInFlightRef.current = isBaked ? 'baked' : 'orig';
    setOcrStage(ocrModelsCached ? 'recognizing' : 'downloading');
    try {
      const res = await recognizeOriginalImage(src, key, {
        allowDownload: true,
        region,
        onProgress: (stage, pct) => {
          if (jobId !== ocrJobIdRef.current) return;
          setOcrStage(stage);
          setOcrProgress(pct);
        },
      });
      if (jobId !== ocrJobIdRef.current) return;
      ocrInFlightRef.current = null;
      const merged = mergeRegionOcrLines(ocrSourceLinesRef.current, region, res.lines);
      if (!isBaked && originalRef.current === src) ocrOriginalRef.current = merged;
      autoSelectRegionRef.current = res.lines.length > 0 ? canvasRect : null;
      setOcrSourceLines(merged);
      setOcrModelsCached(true);
      setOcrDownloadConsent(true);
      setOcrStage('ready');
      if (res.lines.length === 0) onNotify(pick('框选区域里没有识别到文字', 'No text found in the selected area'));
    } catch (err) {
      if (jobId !== ocrJobIdRef.current) return;
      ocrInFlightRef.current = null;
      const code = (err as Error & { code?: string })?.code;
      if (code === 'SUPERSEDED') return;
      if (code === 'NEEDS_DOWNLOAD') {
        pendingRegionRef.current = canvasRect;
        setOcrStage('needs-consent');
        return;
      }
      setOcrStage('error');
      setOcrError(
        code === 'DOWNLOAD_FAILED'
          ? pick('识字模型下载失败', 'OCR model download failed')
          : pick('图片识字失败', 'OCR recognition failed'),
      );
    } finally {
      if (jobId === ocrJobIdRef.current) setOcrRegionRect(null);
    }
  };

  const handleSetOcrMode = (mode: OcrMode) => {
    setOcrMenuOpen(false);
    if (mode === ocrMode) return;
    setOcrModeState(mode);
    persistOcrMode(mode);
    if (tool === 'ocr') setTool('pan');
    onNotify(
      mode === 'region'
        ? pick('识字方式：框选识字（点「识字」后在图上框出要识别的区域）', 'OCR mode: select an area')
        : pick('识字方式：整图识字（打开图片自动识别全部文字）', 'OCR mode: whole image'),
    );
  };

  /** 「识字」主按钮：框选模式下进入 / 退出框选；整图模式下开关自动识字 */
  const handleOcrMainButton = () => {
    if (ocrMode === 'region') {
      sfx.tap();
      setOcrMenuOpen(false);
      if (tool === 'ocr') {
        setTool('pan');
        setOcrRegionRect(null);
      } else {
        setTool('ocr');
        setCropRect(null);
      }
      return;
    }
    handleToggleOcrAuto();
  };

  const handleToggleOcrAuto = () => {
    const next = !ocrAuto;
    setOcrAuto(next);
    setOcrAutoEnabled(next);
    sfx.tap();
    if (!next) {
      ocrJobIdRef.current++;
      ocrInFlightRef.current = null;
      if (ocrStage === 'needs-consent' || ocrStage === 'downloading' || ocrStage === 'recognizing') {
        setOcrStage(ocrSourceLines ? 'ready' : 'idle');
      }
      onNotify(pick('已关闭打开图片自动识字', 'Auto OCR disabled'));
    } else {
      onNotify(pick('已开启打开图片自动识字', 'Auto OCR enabled'));
    }
  };

  const handleConfirmOcrDownload = () => {
    setOcrMenuOpen(false);
    setOcrDownloadConsent(true);
    const pending = pendingRegionRef.current;
    pendingRegionRef.current = null;
    if (pending) void runOcrRegion(pending);
    else void runOcrJob(true, false);
  };

  const handleDismissOcrDownload = () => {
    dismissOcrPromptThisSession();
    pendingRegionRef.current = null;
    setOcrRegionRect(null);
    setOcrStage('idle');
  };

  const handleClearOcrCache = async () => {
    setOcrMenuOpen(false);
    ocrJobIdRef.current++;
    ocrInFlightRef.current = null;
    await clearOcrModelCache();
    ocrOriginalRef.current = null;
    setOcrSourceLines(null);
    setOcrSelection(null);
    setOcrHoveredLine(null);
    setOcrModelsCached(false);
    setOcrStage('idle');
    setOcrError(null);
    sfx.tap();
    onNotify(pick('已清除本地 OCR 模型缓存', 'Cleared local OCR model cache'));
  };

  const copyTextToClipboard = useCallback(
    (text: string, msgZh: string, msgEn: string) => {
      if (!text) return;
      if (!navigator.clipboard?.writeText) {
        onNotify(pick('当前环境不支持剪贴板（需 HTTPS）', 'Clipboard unavailable'));
        return;
      }
      void navigator.clipboard.writeText(text).then(
        () => {
          sfx.success();
          setOcrCopied(true);
          window.setTimeout(() => setOcrCopied(false), 1400);
          onNotify(pick(msgZh, msgEn));
        },
        () => onNotify(pick('复制失败，请检查剪贴板权限', 'Copy failed')),
      );
    },
    [onNotify, pick],
  );

  const handleCopyOcrSelection = useCallback(() => {
    if (!ocrSelection || canvasOcrLines.length === 0) return;
    const text = extractSelectedText(canvasOcrLines, ocrSelection);
    copyTextToClipboard(text, '已复制选中文字', 'Copied selected text');
  }, [canvasOcrLines, copyTextToClipboard, ocrSelection]);

  const handleSelectAllOcr = useCallback(() => {
    if (canvasOcrLines.length === 0) return;
    const lastIdx = canvasOcrLines.length - 1;
    const lastChar = Math.max(0, canvasOcrLines[lastIdx].chars.length - 1);
    setOcrSelection({
      anchor: { lineIdx: 0, charIdx: 0 },
      focus: { lineIdx: lastIdx, charIdx: lastChar },
    });
  }, [canvasOcrLines]);

  const handleCopyAllOcr = () => {
    setOcrMenuOpen(false);
    if (canvasOcrLines.length === 0) return;
    const all = canvasOcrLines.map((l) => l.text).join('\n');
    copyTextToClipboard(all, `已复制全部 ${canvasOcrLines.length} 行文字`, `Copied ${canvasOcrLines.length} lines`);
  };

  const handleOpenOcrInNewTab = () => {
    setOcrMenuOpen(false);
    if (canvasOcrLines.length === 0 || !onOpenTextTab) return;
    const base = filename.replace(/\.[^.]+$/, '');
    const all = canvasOcrLines.map((l) => l.text).join('\n');
    onOpenTextTab(`${base}_ocr.txt`, all);
  };

  // 键盘快捷键：左右键切图、Ctrl+Z 撤销标注、Space 强制平移、Ctrl+C 复制选中文字、Ctrl+A 全选文字
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;

      const spaceForStage =
        pointerOverStageRef.current ||
        !target ||
        target === document.body ||
        (!!stageRef.current && stageRef.current.contains(target));
      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && spaceForStage) {
        // 鼠标在看图区（或焦点在看图区 / 页面本身）时才当作「按住平移」：阻止页面滚动与按钮误触；
        // 鼠标不在看图区、焦点在其它按钮上时，空格照常点击按钮
        e.preventDefault();
        if (!spaceHeldRef.current) {
          spaceHeldRef.current = true;
          setSpaceHeld(true);
          setOcrHoveredLine(null);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c') {
        if (ocrSelection && canvasOcrLines.length > 0) {
          e.preventDefault();
          handleCopyOcrSelection();
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
        if (tool === 'pan' && canvasOcrLines.length > 0) {
          e.preventDefault();
          handleSelectAllOcr();
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (annKeyActionsRef.current.undoAnnotation()) e.preventDefault();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (annKeyActionsRef.current.deleteSelectedAnnotation()) e.preventDefault();
        return;
      }
      if (gallery.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const idx = gallery.findIndex((g) => g.id === tabId);
        if (idx >= 0) {
          e.preventDefault();
          const next = gallery[(idx + (e.key === 'ArrowRight' ? 1 : -1) + gallery.length) % gallery.length];
          onSelectTab(next.id);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && spaceHeldRef.current) {
        e.preventDefault();
        spaceHeldRef.current = false;
        setSpaceHeld(false);
      }
    };
    const onBlur = () => {
      if (spaceHeldRef.current) {
        spaceHeldRef.current = false;
        setSpaceHeld(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    annotations.length,
    canvasOcrLines,
    gallery,
    handleCopyOcrSelection,
    handleSelectAllOcr,
    ocrSelection,
    onSelectTab,
    tabId,
    tool,
  ]);

  // 屏幕坐标转画布原图像素坐标
  const clientToCanvasPt = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const cv = canvasRef.current;
    if (!cv) return null;
    const rect = cv.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * outW,
      y: ((clientY - rect.top) / rect.height) * outH,
    };
  };

  // 指针交互（平移 / 划字选择 / 裁剪 / 画笔 / 矩形 / 箭头 / 马赛克 / 文字）
  const dragStateRef = useRef<{
    mode: ToolMode | 'ocr-select' | 'move-ann' | 'resize-ann';
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    startPt: { x: number; y: number } | null;
    ocrAnchor?: OcrPos;
    /** 移动标注：被拖动的标注下标、按下时的整组快照、是否真的动过 */
    annIdx?: number;
    annSnapshot?: AnnotationItem[];
    annMoved?: boolean;
    /** 缩放标注：拖的是哪个控制点 */
    handle?: HandleId;
  } | null>(null);

  /** 能拖动已有标注的工具：浏览、画笔、方框、箭头、文字（裁剪 / 马赛克不行） */
  const canMoveAnnWithTool =
    tool === 'pan' || tool === 'brush' || tool === 'rect' || tool === 'ellipse' || tool === 'arrow' || tool === 'text';
  /** 选中标注的控制点命中（屏幕约 7px） */
  const hitHandleAt = (pt: { x: number; y: number } | null): HandleId | null => {
    if (!pt || !canMoveAnnWithTool || spaceHeldRef.current || selectedAnn === null) return null;
    const ann = annotations[selectedAnn];
    if (!ann) return null;
    return hitAnnotationHandle(ann, pt.x, pt.y, 7 / Math.max(0.05, zoomRef.current), measureAnnotationText);
  };
  const hitAnnAt = (pt: { x: number; y: number } | null): number => {
    if (!pt || !canMoveAnnWithTool || spaceHeldRef.current || annotations.length === 0) return -1;
    const tol = 6 / Math.max(0.05, zoomRef.current);
    return hitTopAnnotation(annotations, pt.x, pt.y, tol, measureAnnotationText);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    {
      const pt0 = clientToCanvasPt(e.clientX, e.clientY);
      const handle = hitHandleAt(pt0);
      if (handle && pt0 && selectedAnn !== null) {
        // 拖选中标注的控制点：缩放（箭头为拖端点）
        dragStateRef.current = {
          mode: 'resize-ann',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPanX: pan.x,
          startPanY: pan.y,
          startPt: pt0,
          annIdx: selectedAnn,
          annSnapshot: annotations,
          annMoved: false,
          handle,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      const annIdx = hitAnnAt(pt0);
      if (annIdx >= 0 && pt0) {
        // 点中已有的方框 / 箭头 / 文字 / 画笔：选中并拖动，不新画、不拖图
        setSelectedAnn(annIdx);
        if (ocrSelection) setOcrSelection(null);
        dragStateRef.current = {
          mode: 'move-ann',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPanX: pan.x,
          startPanY: pan.y,
          startPt: pt0,
          annIdx,
          annSnapshot: annotations,
          annMoved: false,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      if (selectedAnn !== null) setSelectedAnn(null);
    }
    if (tool === 'ocr') {
      // 框选识字：拖出要识别的区域
      const pt = clientToCanvasPt(e.clientX, e.clientY);
      if (!pt || ocrStage === 'downloading' || ocrStage === 'initializing' || ocrStage === 'recognizing') return;
      if (ocrSelection) setOcrSelection(null);
      dragStateRef.current = {
        mode: 'ocr',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
        startPt: pt,
      };
      setOcrRegionRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (tool === 'text') {
      const pt = clientToCanvasPt(e.clientX, e.clientY);
      if (pt) setTextStampInput({ x: pt.x, y: pt.y, value: '' });
      return;
    }

    const pt = clientToCanvasPt(e.clientX, e.clientY);

    // R8：仅在 pan 模式且未按 Space 时，在 handlePointerDown 做文字热区命中判断（8px 屏幕热区）
    if (tool === 'pan' && !spaceHeldRef.current && pt && canvasOcrLines.length > 0) {
      const margin = 8 / Math.max(0.05, zoomRef.current);
      const hit = hitTestOcrPoint(ocrSpatialIndex, pt.x, pt.y, margin);
      if (hit) {
        dragStateRef.current = {
          mode: 'ocr-select',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPanX: pan.x,
          startPanY: pan.y,
          startPt: pt,
          ocrAnchor: hit,
        };
        setOcrSelection({ anchor: hit, focus: hit });
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (ocrSelection) setOcrSelection(null);

    dragStateRef.current = {
      mode: tool,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      startPt: pt,
    };
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool !== 'pan' && tool !== 'crop' && pt) {
      const scaledW = Math.max(2, Math.round(strokeW / Math.max(0.25, zoom)));
      if (tool === 'brush') {
        setDraftAnn({ kind: 'brush', color, width: scaledW, points: [pt] });
      } else {
        setDraftAnn({
          kind: tool,
          color,
          width: scaledW,
          x1: pt.x,
          y1: pt.y,
          x2: pt.x,
          y2: pt.y,
        });
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragStateRef.current;
    if (!ds) {
      const hoverPt = clientToCanvasPt(e.clientX, e.clientY);
      const h = hitHandleAt(hoverPt);
      if (h !== hoverHandle) setHoverHandle(h);
      if (h) return;
      const annIdx = hitAnnAt(hoverPt);
      if (annIdx !== (hoverAnn ?? -1)) setHoverAnn(annIdx >= 0 ? annIdx : null);
      if (annIdx >= 0) {
        if (ocrHoveredLine !== null) setOcrHoveredLine(null);
        return;
      }
      if (tool === 'pan' && !spaceHeldRef.current && canvasOcrLines.length > 0) {
        const pt = clientToCanvasPt(e.clientX, e.clientY);
        if (pt) {
          const margin = 8 / Math.max(0.05, zoomRef.current);
          const hit = hitTestOcrPoint(ocrSpatialIndex, pt.x, pt.y, margin);
          setOcrHoveredLine(hit ? hit.lineIdx : null);
        } else {
          setOcrHoveredLine(null);
        }
      } else if (ocrHoveredLine !== null) {
        setOcrHoveredLine(null);
      }
      return;
    }
    if (ds.mode === 'resize-ann') {
      const pt = clientToCanvasPt(e.clientX, e.clientY);
      if (!pt || !ds.startPt || ds.annIdx === undefined || !ds.annSnapshot || !ds.handle) return;
      if (!ds.annMoved && Math.hypot(e.clientX - ds.startClientX, e.clientY - ds.startClientY) < 2) return;
      ds.annMoved = true;
      const idx = ds.annIdx;
      const base = ds.annSnapshot;
      const handle = ds.handle;
      const dx = pt.x - ds.startPt.x;
      const dy = pt.y - ds.startPt.y;
      setAnnotations(
        base.map((a, i) => (i === idx ? resizeAnnotation(a, handle, dx, dy, measureAnnotationText, e.shiftKey) : a)),
      );
      return;
    }
    if (ds.mode === 'ocr') {
      const pt = clientToCanvasPt(e.clientX, e.clientY);
      if (!pt || !ds.startPt) return;
      const x = Math.max(0, Math.min(ds.startPt.x, pt.x));
      const y = Math.max(0, Math.min(ds.startPt.y, pt.y));
      const x2 = Math.min(outW, Math.max(ds.startPt.x, pt.x));
      const y2 = Math.min(outH, Math.max(ds.startPt.y, pt.y));
      setOcrRegionRect({ x, y, w: x2 - x, h: y2 - y });
      return;
    }
    if (ds.mode === 'move-ann') {
      const pt = clientToCanvasPt(e.clientX, e.clientY);
      if (!pt || !ds.startPt || ds.annIdx === undefined || !ds.annSnapshot) return;
      const dx = pt.x - ds.startPt.x;
      const dy = pt.y - ds.startPt.y;
      if (!ds.annMoved && Math.hypot(e.clientX - ds.startClientX, e.clientY - ds.startClientY) < 2) return;
      ds.annMoved = true;
      const idx = ds.annIdx;
      const base = ds.annSnapshot;
      setAnnotations(base.map((a, i) => (i === idx ? translateAnnotation(a, dx, dy) : a)));
      return;
    }
    if (ds.mode === 'ocr-select') {
      const pt = clientToCanvasPt(e.clientX, e.clientY);
      if (pt && ds.ocrAnchor) {
        const focus = nearestOcrPos(canvasOcrLines, pt.x, pt.y);
        if (focus) setOcrSelection({ anchor: ds.ocrAnchor, focus });
      }
      return;
    }
    if (ds.mode === 'pan') {
      setPan({
        x: ds.startPanX + (e.clientX - ds.startClientX),
        y: ds.startPanY + (e.clientY - ds.startClientY),
      });
      return;
    }
    const pt = clientToCanvasPt(e.clientX, e.clientY);
    if (!pt || !ds.startPt) return;

    if (ds.mode === 'crop') {
      const x = Math.max(0, Math.min(ds.startPt.x, pt.x));
      const y = Math.max(0, Math.min(ds.startPt.y, pt.y));
      const x2 = Math.min(outW, Math.max(ds.startPt.x, pt.x));
      const y2 = Math.min(outH, Math.max(ds.startPt.y, pt.y));
      setCropRect({ x, y, w: x2 - x, h: y2 - y });
      return;
    }

    setDraftAnn((prev) => {
      if (!prev) return null;
      if (prev.kind === 'brush') {
        return { ...prev, points: [...(prev.points ?? []), pt] };
      }
      if ((prev.kind === 'rect' || prev.kind === 'ellipse') && e.shiftKey && prev.x1 !== undefined && prev.y1 !== undefined) {
        return { ...prev, ...constrainSquare(prev.x1, prev.y1, pt.x, pt.y) };
      }
      return { ...prev, x2: pt.x, y2: pt.y };
    });
  };

  const handlePointerUp = () => {
    const ds = dragStateRef.current;
    dragStateRef.current = null;
    if (!ds) return;
    if (ds.mode === 'move-ann' || ds.mode === 'resize-ann') {
      if (ds.annMoved && ds.annSnapshot) pushAnnUndo(ds.annSnapshot);
      return;
    }
    if (ds.mode === 'ocr') {
      const r = ocrRegionRectRef.current;
      const minSide = 8 / Math.max(0.05, zoomRef.current);
      if (r && r.w >= minSide && r.h >= minSide) {
        // 框完回到浏览模式，结果出来后可直接划选 / 复制
        setTool('pan');
        void runOcrRegion(r);
      } else {
        setOcrRegionRect(null);
      }
      return;
    }
    const draft = draftAnnRef.current;
    if (draft) {
      // 单击产生的零尺寸方框 / 箭头 / 马赛克不入栈，避免看不见却占用撤销步骤、误标「已修改」
      const meaningful =
        draft.kind === 'brush'
          ? (draft.points?.length ?? 0) > 1
          : Math.hypot((draft.x2 ?? 0) - (draft.x1 ?? 0), (draft.y2 ?? 0) - (draft.y1 ?? 0)) >= 3;
      if (meaningful) {
        pushAnnUndo(annotations);
        setAnnotations((prev) => [...prev, draft]);
      }
      setDraftAnn(null);
    }
  };

  // 光标锚点滚轮无级缩放：React 的 onWheel 是被动监听，preventDefault 无效会导致整个工作台跟着滚动，
  // 所以用原生非被动监听；并保持光标下的像素不动
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left - rect.width / 2;
      const my = e.clientY - rect.top - rect.height / 2;
      const z0 = zoomRef.current;
      const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
      const z1 = Math.max(0.08, Math.min(8, Number((z0 * factor).toFixed(3))));
      if (z1 === z0) return;
      const k = z1 / z0;
      const p = panRef.current;
      const next = { x: mx - k * (mx - p.x), y: my - k * (my - p.y) };
      zoomRef.current = z1;
      panRef.current = next;
      setZoom(z1);
      setPan(next);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  /**
   * 把当前画面（含调色、裁剪、旋转翻转与全部标注）烘焙成新的像素来源。
   * 标注坐标是「输出画面」坐标：若不先烘焙就旋转 / 翻转 / 裁剪，马赛克会停在原位置而底图移走，
   * 被打码的敏感信息会重新露出来。
   */
  const bakeComposite = (): boolean => {
    if (!sourceRef.current) return false;
    const prevSrc = sourceRef.current;
    const cv = document.createElement('canvas');
    renderComposite(cv, false);
    if (cv.width <= 0 || cv.height <= 0) return false;
    // 同步换算 OCR 坐标到烘焙后的新画布空间，无需重新推理
    if (ocrSourceLinesRef.current) {
      const nextLines = bakeOcrLinesForTransform(ocrSourceLinesRef.current, {
        srcW: prevSrc.w,
        srcH: prevSrc.h,
        crop: appliedCrop,
        flipX,
        flipY,
        rotation,
      });
      setOcrSourceLines(nextLines);
    }
    sourceRef.current = { el: cv, w: cv.width, h: cv.height };
    bakeGenRef.current = ++globalBakeGen;
    // 进行中的识别针对的是旧画面：作废它，结果回来时不再画到新画面上
    cancelInFlightOcr();
    setNaturalSize({ w: cv.width, h: cv.height });
    setRotation(0);
    setFlipX(false);
    setFlipY(false);
    setBrightness(100);
    setContrast(100);
    setSaturate(100);
    setAppliedCrop(null);
    setAnnotations([]);
    resetAnnHistory();
    setDraftAnn(null);
    setBaked(true);
    return true;
  };

  const rotateBy = (deg: 90 | 270) => {
    if (annotations.length > 0) bakeComposite();
    setRotation((r) => (r + deg) % 360);
  };

  const toggleFlip = (axis: 'x' | 'y') => {
    if (annotations.length > 0) bakeComposite();
    if (axis === 'x') setFlipX((v) => !v);
    else setFlipY((v) => !v);
  };

  const applyCropSelection = () => {
    if (!cropRect || cropRect.w < 10 || cropRect.h < 10) return;
    const box: CropBox = {
      x: Math.max(0, Math.round(cropRect.x)),
      y: Math.max(0, Math.round(cropRect.y)),
      w: Math.round(cropRect.w),
      h: Math.round(cropRect.h),
    };
    box.w = Math.min(box.w, outW - box.x);
    box.h = Math.min(box.h, outH - box.y);
    if (rotation !== 0 || flipX || flipY || annotations.length > 0) {
      // 已旋转翻转或有标注：先烘焙成像素再裁剪，标注与马赛克随画面一起被裁
      bakeComposite();
      setAppliedCrop(box);
    } else {
      const ox = appliedCrop?.x ?? 0;
      const oy = appliedCrop?.y ?? 0;
      setAppliedCrop({ x: ox + box.x, y: oy + box.y, w: box.w, h: box.h });
    }
    setCropRect(null);
    setTool('pan');
    sfx.success();
  };

  const resetAllEdits = () => {
    const orig = originalRef.current;
    if (orig) {
      sourceRef.current = orig;
      setNaturalSize({ w: orig.w, h: orig.h });
    }
    setBaked(false);
    setRotation(0);
    setFlipX(false);
    setFlipY(false);
    setBrightness(100);
    setContrast(100);
    setSaturate(100);
    setAppliedCrop(null);
    setCropRect(null);
    setAnnotations([]);
    resetAnnHistory();
    setDraftAnn(null);
    setOcrSelection(null);
    // 针对烘焙画面的任务作废；针对原图的任务保留，结果回来正好显示在还原后的原图上
    const origJobRunning = ocrInFlightRef.current === 'orig';
    if (!origJobRunning) cancelInFlightOcr();
    bakeGenRef.current = 0;
    if (ocrOriginalRef.current) {
      setOcrSourceLines(ocrOriginalRef.current);
      if (!origJobRunning) setOcrStage('ready');
    } else {
      // 只在烘焙画面上识别过：那份坐标不属于原图，不能留在原图上
      setOcrSourceLines(null);
      if (!origJobRunning) setOcrStage((st) => (st === 'needs-consent' || st === 'error' ? st : 'idle'));
    }
    if (orig) fitToStage(orig.w, orig.h);
    sfx.tap();
  };

  const activeGalleryIdx = gallery.findIndex((g) => g.id === tabId);

  if (huge) {
    return (
      <HugeImageViewer
        tabId={tabId}
        file={file}
        filename={filename}
        source={huge}
        gallery={gallery}
        onSelectTab={onSelectTab}
        onNotify={onNotify}
        toolbarSlot={toolbarSlot}
        statusOverlay={statusOverlay}
      />
    );
  }

  return (
    <div className="relative flex min-h-[420px] flex-1 flex-col gap-2.5">
      {/* 顶部看图 & 轻量修图工具栏（紧凑模式下搬到顶部细栏） */}
      <ToolbarHost slot={toolbarSlot}>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'pan', icon: Hand, label: pick('浏览', 'Pan') },
              { id: 'crop', icon: Crop, label: pick('裁剪', 'Crop') },
              { id: 'brush', icon: Pencil, label: pick('画笔', 'Brush') },
              { id: 'rect', icon: Square, label: pick('方框', 'Box') },
              { id: 'ellipse', icon: Circle, label: pick('圆形', 'Circle') },
              { id: 'arrow', icon: ArrowUpRight, label: pick('箭头', 'Arrow') },
              { id: 'mosaic', icon: Grid2x2, label: pick('马赛克', 'Mosaic') },
              { id: 'text', icon: Type, label: pick('文字', 'Text') },
            ] as const
          ).map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
              data-tool={id}
              onClick={() => {
                setTool(id);
                setCropRect(null);
              }}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                tool === id
                  ? 'border-sky-400/45 bg-sky-500/20 text-sky-100 font-medium'
                  : 'border-white/8 bg-white/[0.03] text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="h-3 w-3" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}

          <div className="mx-1 h-4 w-px bg-white/10" />

          {/* 旋转 / 翻转 */}
          <button
            type="button"
            onClick={() => rotateBy(270)}
            title={pick('逆时针旋转 90°', 'Rotate left 90°')}
            className="rounded-lg border border-white/8 bg-white/5 p-1.5 text-slate-300 hover:text-white cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => rotateBy(90)}
            title={pick('顺时针旋转 90°', 'Rotate right 90°')}
            className="rounded-lg border border-white/8 bg-white/5 p-1.5 text-slate-300 hover:text-white cursor-pointer"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => toggleFlip('x')}
            title={pick('水平翻转', 'Flip horizontal')}
            className={`rounded-lg border p-1.5 cursor-pointer ${
              flipX ? 'border-sky-400/40 bg-sky-500/15 text-sky-200' : 'border-white/8 bg-white/5 text-slate-300 hover:text-white'
            }`}
          >
            <FlipHorizontal className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => toggleFlip('y')}
            title={pick('垂直翻转', 'Flip vertical')}
            className={`rounded-lg border p-1.5 cursor-pointer ${
              flipY ? 'border-sky-400/40 bg-sky-500/15 text-sky-200' : 'border-white/8 bg-white/5 text-slate-300 hover:text-white'
            }`}
          >
            <FlipVertical className="h-3.5 w-3.5" />
          </button>

          {/* 调色开关 */}
          <button
            type="button"
            onClick={() => setAdjustOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
              adjustOpen || brightness !== 100 || contrast !== 100 || saturate !== 100
                ? 'border-violet-400/40 bg-violet-500/18 text-violet-200'
                : 'border-white/8 bg-white/5 text-slate-300 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span className="hidden md:inline">{pick('调色', 'Tune')}</span>
          </button>

          {/* 看图划字（本地 PP-OCRv4）开关 + 菜单 */}
          <div ref={ocrMenuRef} className="relative inline-flex items-center">
            <button
              type="button"
              data-ocr-toggle=""
              data-ocr-mode={ocrMode}
              onClick={handleOcrMainButton}
              title={
                ocrMode === 'region'
                  ? tool === 'ocr'
                    ? pick('框选识字中：在图上拖出要识别的区域（Esc 取消）', 'Drag over the area to recognize (Esc to cancel)')
                    : pick('框选识字：点击后在图上框出要识别的区域，只识别这一块，更快', 'Select an area to recognize')
                  : ocrAuto
                    ? pick('自动识字：开（点击关闭；浏览模式下靠近文字即可划选复制）', 'Auto OCR: ON (click to disable)')
                    : pick('自动识字：关（点击开启；也可从右侧下拉手动识别当前图片）', 'Auto OCR: OFF (click to enable)')
              }
              className={`inline-flex items-center gap-1 rounded-l-lg border px-2 py-1 text-[11px] cursor-pointer ${
                (ocrMode === 'region' ? tool === 'ocr' : ocrAuto)
                  ? 'border-emerald-400/45 bg-emerald-500/18 text-emerald-100'
                  : 'border-white/8 bg-white/5 text-slate-300 hover:text-white'
              }`}
            >
              {ocrStage === 'downloading' || ocrStage === 'initializing' || ocrStage === 'recognizing' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <ScanText className="h-3 w-3" />
              )}
              {!toolbarSlot && <span className="hidden md:inline">{pick('识字', 'OCR')}</span>}
            </button>
            <button
              type="button"
              data-ocr-menu-btn=""
              onClick={() => setOcrMenuOpen((v) => !v)}
              title={pick('识字选项与整图文本操作', 'OCR actions')}
              className={`inline-flex items-center rounded-r-lg border border-l-0 px-1 py-1 text-[11px] cursor-pointer ${
                (ocrMode === 'region' ? tool === 'ocr' : ocrAuto)
                  ? 'border-emerald-400/45 bg-emerald-500/14 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-white/8 bg-white/5 text-slate-300 hover:text-white'
              }`}
            >
              <ChevronDown className="h-3 w-3" />
            </button>
            {ocrMenuOpen && (
              <div
                data-ocr-menu=""
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute left-0 top-full z-40 mt-1.5 w-60 rounded-xl border border-white/12 bg-[#0a0f1f]/98 p-1.5 text-[11px] text-slate-200 shadow-2xl backdrop-blur-xl"
              >
                <div className="px-2.5 pb-1 pt-0.5 text-[10px] text-slate-500">{pick('识字方式', 'OCR mode')}</div>
                {(
                  [
                    {
                      mode: 'region' as const,
                      label: pick('框选识字（默认，更快）', 'Select an area (default, faster)'),
                      hint: pick('点「识字」后框出要识别的区域', 'Click OCR, then drag over text'),
                    },
                    {
                      mode: 'full' as const,
                      label: pick('整图识字', 'Whole image'),
                      hint: pick('打开图片自动识别全部文字（文字多时较慢）', 'Recognize everything on open (slower)'),
                    },
                  ]
                ).map((o) => (
                  <button
                    key={o.mode}
                    type="button"
                    data-ocr-mode-option={o.mode}
                    onClick={() => handleSetOcrMode(o.mode)}
                    className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left cursor-pointer ${
                      ocrMode === o.mode ? 'bg-emerald-500/12 text-emerald-100' : 'hover:bg-white/10'
                    }`}
                  >
                    <span
                      className={`mt-0.5 h-3 w-3 shrink-0 rounded-full border ${
                        ocrMode === o.mode ? 'border-emerald-300 bg-emerald-400/70' : 'border-white/30'
                      }`}
                    />
                    <span className="flex flex-col">
                      <span>{o.label}</span>
                      <span className="text-[10px] text-slate-500">{o.hint}</span>
                    </span>
                  </button>
                ))}
                <div className="my-1 border-t border-white/8" />
                {!ocrModelsCached && (
                  <button
                    type="button"
                    onClick={handleConfirmOcrDownload}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sky-200 hover:bg-sky-500/15 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" />
                    <span>{pick(`下载识字模型（约 ${OCR_FIRST_LOAD_MB} MB）`, `Download OCR (~${OCR_FIRST_LOAD_MB} MB)`)}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={ocrStage === 'downloading' || ocrStage === 'initializing' || ocrStage === 'recognizing'}
                  onClick={() => {
                    setOcrMenuOpen(false);
                    setOcrDownloadConsent(true);
                    void runOcrJob(true, true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/10 disabled:opacity-45 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                  <span>{pick('识别整张图片', 'Recognize whole image')}</span>
                </button>
                <button
                  type="button"
                  disabled={canvasOcrLines.length === 0}
                  onClick={handleCopyAllOcr}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                  <span>
                    {pick(`复制全部文字（${canvasOcrLines.length} 行）`, `Copy all (${canvasOcrLines.length} lines)`)}
                  </span>
                </button>
                {onOpenTextTab && (
                  <button
                    type="button"
                    disabled={canvasOcrLines.length === 0}
                    onClick={handleOpenOcrInNewTab}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
                    <span>{pick('在新标签页打开识别文字', 'Open text in new tab')}</span>
                  </button>
                )}
                <div className="my-1 border-t border-white/8" />
                <button
                  type="button"
                  disabled={!ocrModelsCached}
                  onClick={() => void handleClearOcrCache()}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-200 hover:bg-rose-500/15 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{pick('清除本地 OCR 模型缓存', 'Clear OCR model cache')}</span>
                </button>
              </div>
            )}
          </div>

          {annotations.length > 0 && (
            <button
              type="button"
              onClick={() => undoAnnotation()}
              title={pick('撤销上一步标注 (Ctrl+Z)', 'Undo annotation (Ctrl+Z)')}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
            >
              <Undo2 className="h-3 w-3" />
              <span>{pick('撤销', 'Undo')}</span>
            </button>
          )}
        </div>

        {/* 右侧：缩放 & 原位保存 / 另存转格式 */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-lg border border-white/10 bg-black/40 text-[11px]">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.1, Number((z / 1.25).toFixed(3))))}
              className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => fitToStage(outW, outH)}
              title={pick('适应屏幕', 'Fit to screen')}
              data-image-zoom=""
              className="font-mono-tabular px-1.5 text-[10px] text-slate-200 hover:text-sky-200 cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(8, Number((z * 1.25).toFixed(3))))}
              className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              title="1:1"
              className="border-l border-white/10 px-1.5 py-1 font-mono-tabular text-[10px] text-slate-400 hover:text-white cursor-pointer"
            >
              1:1
            </button>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveImage(false)}
            className={`press-tactile inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
              isEdited
                ? 'bg-gradient-to-r from-emerald-200 via-white to-sky-200 text-[#05060B]'
                : 'border border-white/12 bg-white/8 text-slate-200 hover:bg-white/15'
            }`}
          >
            <Save className="h-3 w-3" />
            <span>{saving ? pick('保存中…', 'Saving…') : handle ? pick('原位保存', 'Save') : pick('保存', 'Save')}</span>
          </button>

          <select
            value={exportFmt}
            onChange={(e) => setExportFmt(e.target.value as ExportFormat)}
            className="rounded-lg border border-white/10 bg-black/55 px-1.5 py-1 font-mono-tabular text-[11px] text-slate-200 outline-none cursor-pointer"
          >
            <option value="image/png">PNG</option>
            <option value="image/webp">WebP</option>
            <option value="image/jpeg">JPG</option>
          </select>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveImage(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-white/12 cursor-pointer"
          >
            <FileDown className="h-3 w-3" />
            <span>{pick('另存/转格式', 'Export')}</span>
          </button>
        </div>
      </div>
      </ToolbarHost>

      {/* 标注配色条 / 裁剪确认条 / 调色面板 */}
      {(tool === 'brush' || tool === 'rect' || tool === 'ellipse' || tool === 'arrow' || tool === 'text') && (
        <div data-ann-style-bar="" className="flex flex-wrap items-center gap-3 rounded-xl border border-white/8 bg-black/40 px-3 py-1.5 text-xs">
          <div className="flex items-center gap-1.5">
            {PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                style={{ backgroundColor: c }}
                className={`h-4 w-4 rounded-full cursor-pointer transition-transform ${
                  color === c ? 'scale-125 ring-2 ring-white' : 'opacity-75 hover:opacity-100'
                }`}
              />
            ))}
          </div>
          <label className="flex items-center gap-2 text-[11px] text-slate-400">
            <span>{pick('粗细', 'Size')}</span>
            <input
              type="range"
              min={2}
              max={14}
              value={strokeW}
              onChange={(e) => setStrokeW(Number(e.target.value))}
              className="w-24 accent-sky-400"
            />
          </label>
        </div>
      )}

      {tool === 'crop' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-100">
          <span>
            {cropRect
              ? pick(
                  `裁剪选区：${Math.round(cropRect.w)} × ${Math.round(cropRect.h)} px`,
                  `Crop: ${Math.round(cropRect.w)} × ${Math.round(cropRect.h)} px`,
                )
              : pick('在图片上按住左键拖出裁剪区域', 'Drag on the image to select crop region')}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!cropRect || cropRect.w < 10}
              onClick={applyCropSelection}
              className="rounded-lg bg-amber-300 px-3 py-1 text-[11px] font-semibold text-[#05060B] disabled:opacity-40 cursor-pointer"
            >
              {pick('确认裁剪', 'Apply Crop')}
            </button>
            <button
              type="button"
              onClick={() => {
                setCropRect(null);
                setTool('pan');
              }}
              className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-slate-200 cursor-pointer"
            >
              {pick('取消', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {adjustOpen && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-violet-400/25 bg-[#0a0d1c]/95 px-4 py-2 text-[11px] text-slate-300">
          <label className="flex items-center gap-2">
            <span>{pick('亮度', 'Bright')} {brightness}%</span>
            <input
              type="range"
              min={50}
              max={150}
              value={brightness}
              onChange={(e) => setBrightness(Number(e.target.value))}
              className="w-24 accent-sky-400"
            />
          </label>
          <label className="flex items-center gap-2">
            <span>{pick('对比度', 'Contrast')} {contrast}%</span>
            <input
              type="range"
              min={50}
              max={150}
              value={contrast}
              onChange={(e) => setContrast(Number(e.target.value))}
              className="w-24 accent-indigo-400"
            />
          </label>
          <label className="flex items-center gap-2">
            <span>{pick('饱和度', 'Saturate')} {saturate}%</span>
            <input
              type="range"
              min={0}
              max={200}
              value={saturate}
              onChange={(e) => setSaturate(Number(e.target.value))}
              className="w-24 accent-violet-400"
            />
          </label>
          {exportFmt !== 'image/png' && (
            <label className="flex items-center gap-2">
              <span>{pick('导出质量', 'Quality')} {exportQuality}%</span>
              <input
                type="range"
                min={50}
                max={100}
                value={exportQuality}
                onChange={(e) => setExportQuality(Number(e.target.value))}
                className="w-20 accent-emerald-400"
              />
            </label>
          )}
          <button
            type="button"
            onClick={resetAllEdits}
            className="ml-auto rounded-lg border border-white/12 bg-white/5 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            {pick('还原原图', 'Reset All')}
          </button>
        </div>
      )}

      {/* 主看图 & 交互画布舞台 */}
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerEnter={() => {
          pointerOverStageRef.current = true;
        }}
        onPointerLeave={() => {
          pointerOverStageRef.current = false;
          setOcrHoveredLine(null);
        }}
        data-ocr-cursor={
          (canMoveAnnWithTool && hoverHandle !== null) || dragStateRef.current?.mode === 'resize-ann'
            ? 'resize'
            : (canMoveAnnWithTool && hoverAnn !== null) || dragStateRef.current?.mode === 'move-ann'
            ? 'move'
            : tool !== 'pan'
            ? 'crosshair'
            : spaceHeld
              ? 'grab'
              : ocrHoveredLine !== null
                ? 'text'
                : 'grab'
        }
        style={{
          ...(checkerBg
            ? {
                backgroundImage:
                  'linear-gradient(45deg, rgba(255,255,255,0.045) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.045) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.045) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.045) 75%)',
                backgroundSize: '20px 20px',
                backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
                backgroundColor: '#04060d',
                touchAction: 'none',
              }
            : { backgroundColor: '#04060d', touchAction: 'none' }),
          // 控制点上显示对应方向的缩放光标（拖动期间保持）
          ...(canMoveAnnWithTool && hoverHandle ? { cursor: handleCursor(hoverHandle) } : {}),
        }}
        className={`relative flex min-h-[300px] w-full flex-1 items-center justify-center overflow-hidden rounded-2xl border border-white/10 select-none ${
          canMoveAnnWithTool && hoverAnn !== null
            ? 'cursor-move'
            : tool !== 'pan'
            ? 'cursor-crosshair'
            : spaceHeld
              ? 'cursor-grab active:cursor-grabbing'
              : ocrHoveredLine !== null
                ? 'cursor-text'
                : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
          }}
          className="relative"
        >
          <canvas
            ref={canvasRef}
            className="block max-w-none shadow-[0_20px_70px_rgba(0,0,0,0.85)]"
          />
          {tool === 'pan' && canvasOcrLines.length > 0 && (
            <OcrHighlightSvg
              width={outW}
              height={outH}
              lines={canvasOcrLines}
              hoveredLineIdx={spaceHeld ? null : ocrHoveredLine}
              selection={ocrSelection}
            />
          )}
          {(() => {
            const idx = selectedAnn ?? hoverAnn;
            const ann = idx !== null ? annotations[idx] : undefined;
            const box = ann ? annotationBox(ann, measureAnnotationText) : null;
            if (!box) return null;
            const pad = 4 / Math.max(0.05, zoom);
            return (
              <div
                data-ann-box={selectedAnn !== null ? 'selected' : 'hover'}
                style={{
                  left: box.x - pad,
                  top: box.y - pad,
                  width: box.w + pad * 2,
                  height: box.h + pad * 2,
                  borderWidth: `${1.5 / Math.max(0.05, zoom)}px`,
                }}
                className={`pointer-events-none absolute rounded-sm border-dashed ${
                  selectedAnn !== null ? 'border-sky-300' : 'border-white/70'
                }`}
              />
            );
          })()}
          {/* 选中标注的缩放控制点（屏幕上固定约 9px，不随缩放变化） */}
          {selectedAnn !== null &&
            annotations[selectedAnn] &&
            annotationHandles(annotations[selectedAnn], measureAnnotationText).map((h) => {
              const size = 9 / Math.max(0.05, zoom);
              return (
                <div
                  key={h.id}
                  data-ann-handle={h.id}
                  style={{
                    left: h.x - size / 2,
                    top: h.y - size / 2,
                    width: size,
                    height: size,
                    borderWidth: `${1.5 / Math.max(0.05, zoom)}px`,
                  }}
                  className={`pointer-events-none absolute border-sky-400 bg-white shadow ${
                    h.id === 'start' || h.id === 'end' ? 'rounded-full' : 'rounded-[2px]'
                  }`}
                />
              );
            })}
          {/* 框选识字：正在框的区域 / 正在识别的区域 */}
          {ocrRegionRect && ocrRegionRect.w > 0 && ocrRegionRect.h > 0 && (
            <div
              data-ocr-region=""
              style={{
                left: ocrRegionRect.x,
                top: ocrRegionRect.y,
                width: ocrRegionRect.w,
                height: ocrRegionRect.h,
                borderWidth: `${1.5 / Math.max(0.05, zoom)}px`,
              }}
              className={`pointer-events-none absolute border-dashed border-sky-300 bg-sky-400/10 ${
                dragStateRef.current?.mode === 'ocr' ? '' : 'animate-pulse'
              }`}
            />
          )}
          {cropRect && (
            <div
              style={{
                left: cropRect.x,
                top: cropRect.y,
                width: cropRect.w,
                height: cropRect.h,
              }}
              className="pointer-events-none absolute border-2 border-amber-300 bg-amber-300/10 shadow-[0_0_0_9999px_rgba(0,0,0,0.52)]"
            />
          )}
        </div>

        {/* 选中文字迷你浮条（屏幕坐标系，字号不随缩放变形） */}
        {tool === 'pan' && ocrSelection && canvasOcrLines.length > 0 && (
          <OcrSelectionBar
            stageWidth={stageSize.w}
            stageHeight={stageSize.h}
            canvasWidth={outW}
            canvasHeight={outH}
            zoom={zoom}
            pan={pan}
            lines={canvasOcrLines}
            selection={ocrSelection}
            copied={ocrCopied}
            onCopy={handleCopyOcrSelection}
            onSelectAll={handleSelectAllOcr}
            onClear={() => setOcrSelection(null)}
          />
        )}

        {/* 文字标注浮窗 */}
        {textStampInput && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (textStampInput.value.trim()) {
                pushAnnUndo(annotations);
                setAnnotations((prev) => [
                  ...prev,
                  {
                    kind: 'text',
                    color,
                    width: Math.max(3, Math.round(strokeW / Math.max(0.3, zoom))),
                    x1: textStampInput.x,
                    y1: textStampInput.y,
                    text: textStampInput.value.trim(),
                  },
                ]);
              }
              setTextStampInput(null);
            }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-sky-400/40 bg-[#080d1c]/95 px-3 py-2 shadow-2xl backdrop-blur-xl"
          >
            <input
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setTextStampInput(null);
                }
              }}
              value={textStampInput.value}
              onChange={(e) =>
                setTextStampInput((prev) => (prev ? { ...prev, value: e.target.value } : null))
              }
              placeholder={pick('输入标注文字，回车贴图…', 'Type label, Enter to stamp…')}
              className="w-52 bg-transparent text-xs text-white outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-sky-300 px-2.5 py-1 text-[11px] font-semibold text-[#05060B] cursor-pointer"
            >
              {pick('贴上', 'Add')}
            </button>
            <button
              type="button"
              onClick={() => setTextStampInput(null)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              ×
            </button>
          </form>
        )}

        {loadError && (
          <div className="absolute inset-0 z-10 flex items-center justify-center p-6 text-center text-xs text-rose-200">
            {pick(
              '无法解码这张图片：文件可能已损坏，或浏览器不支持该格式（如 HEIC / TIFF / PSD）',
              'Cannot decode this image (corrupted or unsupported format such as HEIC / TIFF / PSD)',
            )}
          </div>
        )}

        {/* 多图画廊左右切换浮钮 */}
        {gallery.length > 1 && activeGalleryIdx >= 0 && (
          <>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() =>
                onSelectTab(gallery[(activeGalleryIdx - 1 + gallery.length) % gallery.length].id)
              }
              className="absolute left-3 top-1/2 z-10 -translate-y-1/2 rounded-full border border-white/15 bg-black/65 p-2 text-slate-200 hover:bg-white/15 hover:text-white backdrop-blur-md cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onSelectTab(gallery[(activeGalleryIdx + 1) % gallery.length].id)}
              className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-full border border-white/15 bg-black/65 p-2 text-slate-200 hover:bg-white/15 hover:text-white backdrop-blur-md cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </>
        )}

        {/* 左下角透明底开关 */}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setCheckerBg((v) => !v)}
          className="absolute bottom-3 left-3 z-10 inline-flex items-center gap-1 rounded-full border border-white/12 bg-black/60 px-2.5 py-1 text-[10px] text-slate-300 hover:text-white backdrop-blur-md cursor-pointer"
        >
          <Maximize2 className="h-2.5 w-2.5" />
          <span>{checkerBg ? pick('棋盘透明底', 'Checkerboard') : pick('纯黑底', 'Solid Dark')}</span>
        </button>
      </div>

      {/* 多图画廊缩略图条 */}
      {gallery.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto rounded-xl border border-white/8 bg-black/35 p-2">
          {gallery.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              title={item.name}
              className={`relative h-12 w-16 shrink-0 overflow-hidden rounded-lg border transition-all cursor-pointer ${
                item.id === tabId
                  ? 'border-sky-300 ring-2 ring-sky-400/40'
                  : 'border-white/10 opacity-65 hover:opacity-100'
              }`}
            >
              {item.url ? (
                <img src={item.url} alt={item.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center bg-white/5 px-1 text-[9px] leading-tight text-slate-400 break-all">
                  {item.name}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* 底部元信息状态条（紧凑模式下是右下角角标） */}
      <div
        data-status-bar={statusOverlay ? 'overlay' : 'bar'}
        onPointerDown={(e) => e.stopPropagation()}
        className={
          statusOverlay
            ? `${STATUS_OVERLAY_CLASS} ${ocrStage === 'needs-consent' || ocrStage === 'downloading' || ocrStage === 'error' ? 'opacity-95' : ''}`
            : STATUS_BAR_CLASS
        }
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <span>{outW} × {outH} px</span>
          <span>·</span>
          <span>{formatBytes(file.size)}</span>
          <span>·</span>
          <span>{Math.round(zoom * 100)}%</span>
          {isEdited && <span className="text-amber-300">· {pick('已修改（未保存）', 'Edited')}</span>}

          {/* OCR 状态与首次下载轻提示（不弹窗、不挡图） */}
          {ocrStage === 'needs-consent' && (
            <span data-ocr-status="needs-consent" className="inline-flex flex-wrap items-center gap-1.5 text-sky-200">
              <span>· {pick(`看图划字需下载识字模型（约 ${OCR_FIRST_LOAD_MB} MB，仅一次）`, `Download OCR models (~${OCR_FIRST_LOAD_MB} MB, once)`)}</span>
              <button
                type="button"
                data-ocr-consent-ok=""
                onClick={handleConfirmOcrDownload}
                className="rounded-md bg-sky-400/25 px-1.5 py-0.5 text-[10px] font-semibold text-sky-100 hover:bg-sky-400/35 cursor-pointer"
              >
                {pick('下载', 'Download')}
              </button>
              <button
                type="button"
                data-ocr-consent-skip=""
                onClick={handleDismissOcrDownload}
                className="rounded-md border border-white/15 px-1.5 py-0.5 text-[10px] text-slate-300 hover:text-white cursor-pointer"
              >
                {pick('暂不', 'Later')}
              </button>
            </span>
          )}
          {ocrStage === 'downloading' && (
            <span data-ocr-status="downloading" className="text-sky-300">
              · {pick(`下载识字模型 ${ocrProgress}%（仅此一次）`, `Downloading OCR ${ocrProgress}%`)}
            </span>
          )}
          {ocrStage === 'initializing' && (
            <span data-ocr-status="initializing" className="text-sky-300">
              · {pick('初始化识字引擎…', 'Initializing OCR…')}
            </span>
          )}
          {ocrStage === 'recognizing' && (
            <span data-ocr-status="recognizing" className="text-sky-300">
              · {pick('识字中…', 'Recognizing text…')}
            </span>
          )}
          {ocrStage === 'ready' && (
            <span data-ocr-status="ready" className="text-emerald-300/90">
              ·{' '}
              {canvasOcrLines.length > 0
                ? pick(`已识别 ${canvasOcrLines.length} 行文字`, `${canvasOcrLines.length} text lines`)
                : pick('未发现文字', 'No text found')}
            </span>
          )}
          {ocrStage === 'error' && (
            <span data-ocr-status="error" className="inline-flex flex-wrap items-center gap-1.5 text-amber-200">
              <span>· {ocrError ?? pick('识字模型下载失败', 'OCR failed')}</span>
              <button
                type="button"
                data-ocr-retry=""
                onClick={() => void runOcrJob(true, false)}
                className="rounded-md bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-100 hover:bg-amber-400/30 cursor-pointer"
              >
                {pick('重试', 'Retry')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOcrAuto(false);
                  setOcrAutoEnabled(false);
                  setOcrStage('idle');
                }}
                className="rounded-md border border-white/15 px-1.5 py-0.5 text-[10px] text-slate-300 hover:text-white cursor-pointer"
              >
                {pick('关闭自动识字', 'Disable auto OCR')}
              </button>
            </span>
          )}
        </div>
        <div>
          {handle ? (
            <span className="text-emerald-300/90">
              {pick('已绑定磁盘句柄（Ctrl+S 原位保存）', 'Disk handle linked (Ctrl+S saves in place)')}
            </span>
          ) : (
            <span>{pick('滚轮缩放 · 拖拽平移 · 马赛克/裁剪/调色支持导出', 'Wheel zoom · Pan · Mosaic/Crop/Tune')}</span>
          )}
        </div>
      </div>
    </div>
  );
};
