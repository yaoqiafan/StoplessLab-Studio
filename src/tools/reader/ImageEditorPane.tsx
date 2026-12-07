import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Crop,
  FileDown,
  FlipHorizontal,
  FlipVertical,
  Grid2x2,
  Hand,
  Maximize2,
  Pencil,
  RotateCcw,
  RotateCw,
  Save,
  SlidersHorizontal,
  Square,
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
  onNotify: (msg: string) => void;
  /** 紧凑模式：工具条挂到顶部细栏；状态条变成右下角角标 */
  toolbarSlot?: HTMLElement | null;
  statusOverlay?: boolean;
}

type ToolMode = 'pan' | 'crop' | 'brush' | 'rect' | 'arrow' | 'mosaic' | 'text';
type ExportFormat = 'image/png' | 'image/webp' | 'image/jpeg';

interface AnnotationItem {
  kind: 'brush' | 'rect' | 'arrow' | 'mosaic' | 'text';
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
  onNotify,
  toolbarSlot = null,
  statusOverlay = false,
}) => {
  const { pick } = useLocale();
  const stageRef = useRef<HTMLDivElement>(null);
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
  const [draftAnn, setDraftAnn] = useState<AnnotationItem | null>(null);

  const [exportFmt, setExportFmt] = useState<ExportFormat>(() => guessFormat(filename, file.type));
  const [exportQuality, setExportQuality] = useState<number>(92);
  const [saving, setSaving] = useState<boolean>(false);
  const [textStampInput, setTextStampInput] = useState<{ x: number; y: number; value: string } | null>(
    null,
  );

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
        const { zoom: z, pan: p } = viewStateRef.current;
        const { w, h } = outSizeRef.current;
        if (fitZoomRef.current !== null && Math.abs(z - fitZoomRef.current) < 1e-6 && p.x === 0 && p.y === 0) fitToStage(w, h);
      });
    });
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
      setExportFmt(restored.exportFmt);
      setExportQuality(restored.exportQuality);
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
      setDraftAnn(null);
      setExportFmt(guessFormat(filename, file.type));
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
        } else if (ann.kind === 'text' && ann.text && ann.x1 !== undefined && ann.y1 !== undefined) {
          const sz = Math.max(18, ann.width * 6);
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

  // 键盘快捷键：左右键切图、Ctrl+Z 撤销标注
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (annotations.length > 0) {
          e.preventDefault();
          setAnnotations((prev) => prev.slice(0, -1));
        }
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
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [annotations.length, gallery, onSelectTab, tabId]);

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

  // 指针交互（平移 / 裁剪 / 画笔 / 矩形 / 箭头 / 马赛克 / 文字）
  const dragStateRef = useRef<{
    mode: ToolMode;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    startPt: { x: number; y: number } | null;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (tool === 'text') {
      const pt = clientToCanvasPt(e.clientX, e.clientY);
      if (pt) setTextStampInput({ x: pt.x, y: pt.y, value: '' });
      return;
    }

    const pt = clientToCanvasPt(e.clientX, e.clientY);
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
    if (!ds) return;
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
      return { ...prev, x2: pt.x, y2: pt.y };
    });
  };

  const handlePointerUp = () => {
    const ds = dragStateRef.current;
    dragStateRef.current = null;
    if (!ds) return;
    if (draftAnn) {
      // 单击产生的零尺寸方框 / 箭头 / 马赛克不入栈，避免看不见却占用撤销步骤、误标「已修改」
      const meaningful =
        draftAnn.kind === 'brush'
          ? (draftAnn.points?.length ?? 0) > 1
          : Math.hypot((draftAnn.x2 ?? 0) - (draftAnn.x1 ?? 0), (draftAnn.y2 ?? 0) - (draftAnn.y1 ?? 0)) >= 3;
      if (meaningful) setAnnotations((prev) => [...prev, draftAnn]);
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
    const cv = document.createElement('canvas');
    renderComposite(cv, false);
    if (cv.width <= 0 || cv.height <= 0) return false;
    sourceRef.current = { el: cv, w: cv.width, h: cv.height };
    setNaturalSize({ w: cv.width, h: cv.height });
    setRotation(0);
    setFlipX(false);
    setFlipY(false);
    setBrightness(100);
    setContrast(100);
    setSaturate(100);
    setAppliedCrop(null);
    setAnnotations([]);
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
    setDraftAnn(null);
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
              { id: 'arrow', icon: ArrowUpRight, label: pick('箭头', 'Arrow') },
              { id: 'mosaic', icon: Grid2x2, label: pick('马赛克', 'Mosaic') },
              { id: 'text', icon: Type, label: pick('文字', 'Text') },
            ] as const
          ).map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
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

          {annotations.length > 0 && (
            <button
              type="button"
              onClick={() => setAnnotations((prev) => prev.slice(0, -1))}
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
      {(tool === 'brush' || tool === 'rect' || tool === 'arrow' || tool === 'text') && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/8 bg-black/40 px-3 py-1.5 text-xs">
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
        style={
          checkerBg
            ? {
                backgroundImage:
                  'linear-gradient(45deg, rgba(255,255,255,0.045) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.045) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.045) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.045) 75%)',
                backgroundSize: '20px 20px',
                backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
                backgroundColor: '#04060d',
                touchAction: 'none',
              }
            : { backgroundColor: '#04060d', touchAction: 'none' }
        }
        className={`relative flex min-h-[300px] w-full flex-1 items-center justify-center overflow-hidden rounded-2xl border border-white/10 select-none ${
          tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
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

        {/* 文字标注浮窗 */}
        {textStampInput && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (textStampInput.value.trim()) {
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
      <div data-status-bar={statusOverlay ? 'overlay' : 'bar'} className={statusOverlay ? STATUS_OVERLAY_CLASS : STATUS_BAR_CLASS}>
        <div className="flex flex-wrap items-center gap-3">
          <span>{outW} × {outH} px</span>
          <span>·</span>
          <span>{formatBytes(file.size)}</span>
          <span>·</span>
          <span>{Math.round(zoom * 100)}%</span>
          {isEdited && <span className="text-amber-300">· {pick('已修改（未保存）', 'Edited')}</span>}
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
