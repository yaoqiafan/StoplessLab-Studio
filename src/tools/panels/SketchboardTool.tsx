import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookPlus,
  Circle,
  Diamond,
  Download,
  Eraser,
  Grid,
  Minus,
  PenTool,
  Redo2,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import { sfx } from '../../utils/sfx';
import type { ToolPanelProps } from '../types';
import {
  createStarterVaultState,
  dataUrlToAssetBytes,
  loadVaultFromIdb,
  saveAssetToIdb,
  saveVaultToIdb,
} from '../vault/localStore';
import type { VaultNote } from '../vault/types';

type DrawTool = 'pen' | 'rect' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'text' | 'eraser';

interface Point {
  x: number;
  y: number;
}

interface SketchElement {
  id: string;
  type: Exclude<DrawTool, 'eraser'>;
  color: string;
  strokeWidth: number;
  points?: Point[];
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  text?: string;
}

const STORAGE_KEY = 'stopless_sketchboard_v1';

const COLORS = [
  { hex: '#38BDF8', label: 'Sky' },
  { hex: '#818CF8', label: 'Indigo' },
  { hex: '#34D399', label: 'Emerald' },
  { hex: '#FBBF24', label: 'Amber' },
  { hex: '#FB7185', label: 'Rose' },
  { hex: '#C084FC', label: 'Violet' },
  { hex: '#F8FAFC', label: 'White' },
];

const WIDTHS = [1.8, 2.8, 4.4];

function loadSavedElements(): SketchElement[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SketchElement[]) : [];
  } catch {
    return [];
  }
}

function makeSampleDiagram(): SketchElement[] {
  return [
    { id: 's1', type: 'rect', color: '#38BDF8', strokeWidth: 2.4, x1: 90, y1: 110, x2: 260, y2: 185 },
    { id: 's2', type: 'text', color: '#E0F2FE', strokeWidth: 2.4, x1: 122, y1: 152, text: 'BaseDevice / PLC' },
    { id: 's3', type: 'arrow', color: '#818CF8', strokeWidth: 2.4, x1: 266, y1: 148, x2: 372, y2: 148 },
    { id: 's4', type: 'diamond', color: '#C084FC', strokeWidth: 2.4, x1: 380, y1: 98, x2: 530, y2: 198 },
    { id: 's5', type: 'text', color: '#F5D0FE', strokeWidth: 2.4, x1: 422, y1: 152, text: '8-State FSM' },
    { id: 's6', type: 'arrow', color: '#34D399', strokeWidth: 2.4, x1: 538, y1: 148, x2: 644, y2: 148 },
    { id: 's7', type: 'rect', color: '#34D399', strokeWidth: 2.4, x1: 650, y1: 110, x2: 830, y2: 185 },
    { id: 's8', type: 'text', color: '#D1FAE5', strokeWidth: 2.4, x1: 684, y1: 152, text: 'Halcon / SECS-GEM' },
    { id: 's9', type: 'arrow', color: '#FBBF24', strokeWidth: 2.2, x1: 455, y1: 204, x2: 455, y2: 278 },
    { id: 's10', type: 'ellipse', color: '#FBBF24', strokeWidth: 2.4, x1: 370, y1: 286, x2: 540, y2: 348 },
    { id: 's11', type: 'text', color: '#FEF3C7', strokeWidth: 2.4, x1: 410, y1: 322, text: 'PF.UI Telemetry' },
  ];
}

function drawElement(ctx: CanvasRenderingContext2D, el: SketchElement) {
  ctx.save();
  ctx.strokeStyle = el.color;
  ctx.fillStyle = el.color;
  ctx.lineWidth = el.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (el.type === 'pen' && el.points && el.points.length > 0) {
    ctx.beginPath();
    ctx.moveTo(el.points[0].x, el.points[0].y);
    for (let i = 1; i < el.points.length; i++) {
      const prev = el.points[i - 1];
      const curr = el.points[i];
      const midX = (prev.x + curr.x) / 2;
      const midY = (prev.y + curr.y) / 2;
      ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    }
    const last = el.points[el.points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const x1 = el.x1 ?? 0;
  const y1 = el.y1 ?? 0;
  const x2 = el.x2 ?? x1;
  const y2 = el.y2 ?? y1;

  if (el.type === 'rect') {
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1);
    const rh = Math.abs(y2 - y1);
    ctx.fillStyle = `${el.color}18`;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 14);
    ctx.fill();
    ctx.stroke();
  } else if (el.type === 'diamond') {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    ctx.fillStyle = `${el.color}18`;
    ctx.beginPath();
    ctx.moveTo(cx, Math.min(y1, y2));
    ctx.lineTo(Math.max(x1, x2), cy);
    ctx.lineTo(cx, Math.max(y1, y2));
    ctx.lineTo(Math.min(x1, x2), cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (el.type === 'ellipse') {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.max(1, Math.abs(x2 - x1) / 2);
    const ry = Math.max(1, Math.abs(y2 - y1) / 2);
    ctx.fillStyle = `${el.color}18`;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (el.type === 'line') {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  } else if (el.type === 'arrow') {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.max(11, el.strokeWidth * 4.2);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle - 0.42), y2 - head * Math.sin(angle - 0.42));
    ctx.lineTo(x2 - head * Math.cos(angle + 0.42), y2 - head * Math.sin(angle + 0.42));
    ctx.closePath();
    ctx.fill();
  } else if (el.type === 'text' && el.text) {
    ctx.font = '600 15px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(el.text, x1, y1);
  }

  ctx.restore();
}

function isNearElement(el: SketchElement, px: number, py: number, tol = 14): boolean {
  if (el.type === 'pen' && el.points) {
    return el.points.some((pt) => Math.hypot(pt.x - px, pt.y - py) <= tol);
  }
  const x1 = el.x1 ?? 0;
  const y1 = el.y1 ?? 0;
  const x2 = el.x2 ?? x1;
  const y2 = el.y2 ?? y1;
  if (el.type === 'text') {
    const approxW = Math.max(40, (el.text?.length ?? 2) * 11);
    return px >= x1 - 8 && px <= x1 + approxW && py >= y1 - 16 && py <= y1 + 16;
  }
  if (el.type === 'line' || el.type === 'arrow') {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1) return Math.hypot(px - x1, py - y1) <= tol;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)) <= tol;
  }
  const minX = Math.min(x1, x2) - tol;
  const maxX = Math.max(x1, x2) + tol;
  const minY = Math.min(y1, y2) - tol;
  const maxY = Math.max(y1, y2) + tol;
  return px >= minX && px <= maxX && py >= minY && py <= maxY;
}

function getElementsBounds(elements: SketchElement[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const push = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  elements.forEach((el) => {
    if (el.points) {
      el.points.forEach((p) => push(p.x, p.y));
    } else {
      const x1 = el.x1 ?? 0;
      const y1 = el.y1 ?? 0;
      push(x1, y1);
      if (el.type === 'text') {
        push(x1 + Math.max(60, (el.text?.length ?? 4) * 13), y1 + 18);
        push(x1, y1 - 18);
      } else {
        push(el.x2 ?? x1, el.y2 ?? y1);
      }
    }
  });
  return { minX, minY, maxX, maxY };
}

const SketchboardTool: React.FC<ToolPanelProps> = ({ onNotify }) => {
  const { pick } = useLocale();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [tool, setTool] = useState<DrawTool>('rect');
  const [color, setColor] = useState<string>(COLORS[0].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(WIDTHS[1]);
  const [showGrid, setShowGrid] = useState(true);
  const [transparentExport, setTransparentExport] = useState(false);

  const [elements, setElements] = useState<SketchElement[]>(loadSavedElements);
  const [redoStack, setRedoStack] = useState<SketchElement[][]>([]);
  const [undoStack, setUndoStack] = useState<SketchElement[][]>([]);
  const [draftEl, setDraftEl] = useState<SketchElement | null>(null);
  const [textDraft, setTextDraft] = useState<{ x: number; y: number; value: string } | null>(null);

  const [vaultNotes, setVaultNotes] = useState<VaultNote[]>([]);
  const [targetNoteId, setTargetNoteId] = useState<string>('');
  const [inserting, setInserting] = useState(false);

  const drawingRef = useRef(false);
  const draftRef = useRef<SketchElement | null>(null);

  // 加载 Vault 笔记列表供一键插图使用
  useEffect(() => {
    let alive = true;
    loadVaultFromIdb()
      .then((vs) => {
        if (!alive) return;
        const notes = vs?.notes ?? [];
        setVaultNotes(notes);
        if (notes.length > 0) setTargetNoteId(notes[0].id);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // 自动保存到 localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(elements));
    } catch {
      // ignore
    }
  }, [elements]);

  const commitElements = useCallback((next: SketchElement[]) => {
    setElements((prev) => {
      setUndoStack((u) => [...u.slice(-24), prev]);
      setRedoStack([]);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      sfx.tap();
      const prev = u[u.length - 1];
      setElements((cur) => {
        setRedoStack((r) => [...r.slice(-24), cur]);
        return prev;
      });
      return u.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      sfx.tap();
      const next = r[r.length - 1];
      setElements((cur) => {
        setUndoStack((u) => [...u.slice(-24), cur]);
        return next;
      });
      return r.slice(0, -1);
    });
  }, []);

  // 键盘撤销/重做快捷键
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (textDraft) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleRedo, handleUndo, textDraft]);

  // Canvas 实时渲染
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = wrap.clientWidth || 900;
    const h = wrap.clientHeight || 520;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#050814';
    ctx.fillRect(0, 0, w, h);

    if (showGrid) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
      const step = 28;
      for (let gx = step; gx < w; gx += step) {
        for (let gy = step; gy < h; gy += step) {
          ctx.fillRect(gx, gy, 1.2, 1.2);
        }
      }
    }

    elements.forEach((el) => drawElement(ctx, el));
    if (draftEl) drawElement(ctx, draftEl);
    ctx.restore();
  }, [draftEl, elements, showGrid]);

  // 窗口缩放时重绘
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => {
      setDraftEl((d) => (d ? { ...d } : null));
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const commitTextDraft = () => {
    if (!textDraft) return;
    const text = textDraft.value.trim();
    if (text) {
      sfx.tap();
      commitElements([
        ...elements,
        {
          id: `el-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'text',
          color,
          strokeWidth,
          x1: textDraft.x,
          y1: textDraft.y,
          text,
        },
      ]);
    }
    setTextDraft(null);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getCanvasPoint(e);
    if (textDraft) {
      commitTextDraft();
      return;
    }
    if (tool === 'text') {
      setTextDraft({ x: pt.x, y: pt.y, value: '' });
      return;
    }
    if (tool === 'eraser') {
      drawingRef.current = true;
      const remaining = elements.filter((el) => !isNearElement(el, pt.x, pt.y));
      if (remaining.length !== elements.length) {
        sfx.tap();
        commitElements(remaining);
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    drawingRef.current = true;
    const nextDraft: SketchElement =
      tool === 'pen'
        ? {
            id: `el-${Date.now()}`,
            type: 'pen',
            color,
            strokeWidth,
            points: [pt],
          }
        : {
            id: `el-${Date.now()}`,
            type: tool,
            color,
            strokeWidth,
            x1: pt.x,
            y1: pt.y,
            x2: pt.x,
            y2: pt.y,
          };
    draftRef.current = nextDraft;
    setDraftEl(nextDraft);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const pt = getCanvasPoint(e);
    if (tool === 'eraser') {
      setElements((prev) => {
        const next = prev.filter((el) => !isNearElement(el, pt.x, pt.y));
        return next.length === prev.length ? prev : next;
      });
      return;
    }
    const cur = draftRef.current;
    if (!cur) return;
    const updated: SketchElement =
      cur.type === 'pen'
        ? { ...cur, points: [...(cur.points ?? []), pt] }
        : { ...cur, x2: pt.x, y2: pt.y };
    draftRef.current = updated;
    setDraftEl(updated);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const cur = draftRef.current;
    draftRef.current = null;
    setDraftEl(null);
    if (cur) {
      const meaningful =
        cur.type === 'pen'
          ? (cur.points?.length ?? 0) >= 2
          : Math.hypot((cur.x2 ?? 0) - (cur.x1 ?? 0), (cur.y2 ?? 0) - (cur.y1 ?? 0)) >= 6;
      if (meaningful) {
        commitElements([...elements, cur]);
      }
    }
  };

  /** 将当前矢量图渲染成裁剪留白后的 2x 高清 PNG DataURL */
  const renderExportDataUrl = (transparent: boolean): string | null => {
    if (elements.length === 0) return null;
    const b = getElementsBounds(elements);
    const pad = 42;
    const w = Math.max(320, Math.ceil(b.maxX - b.minX + pad * 2));
    const h = Math.max(200, Math.ceil(b.maxY - b.minY + pad * 2));
    const scale = 2;
    const off = document.createElement('canvas');
    off.width = w * scale;
    off.height = h * scale;
    const ctx = off.getContext('2d');
    if (!ctx) return null;

    ctx.scale(scale, scale);
    if (!transparent) {
      ctx.fillStyle = '#050814';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.translate(pad - b.minX, pad - b.minY);
    elements.forEach((el) => drawElement(ctx, el));
    return off.toDataURL('image/png');
  };

  const handleExportPng = () => {
    const dataUrl = renderExportDataUrl(transparentExport);
    if (!dataUrl) {
      onNotify(pick('画板还是空的，先画几笔或点「示例架构图」吧！', 'Canvas is empty—draw something first!'));
      return;
    }
    sfx.success();
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `stopless-sketch-${Date.now()}.png`;
    a.click();
    onNotify(pick('已导出 2× 高清架构草图 PNG', 'Exported 2× HD architecture PNG'));
  };

  const handleInsertIntoVault = async () => {
    const dataUrl = renderExportDataUrl(false);
    if (!dataUrl) {
      onNotify(pick('画板还是空的，先绘制图形后再插入笔记', 'Canvas is empty—draw before inserting'));
      return;
    }
    setInserting(true);
    try {
      const { bytes } = dataUrlToAssetBytes(dataUrl);
      const fileName = `sketch-${Date.now().toString(36)}.png`;
      const now = new Date().toISOString();
      await saveAssetToIdb({
        fileName,
        mimeType: 'image/png',
        sizeBytes: bytes.byteLength,
        bytes,
        createdAt: now,
      });

      const vault = (await loadVaultFromIdb()) ?? createStarterVaultState();
      const targetNote =
        vault.notes.find((n) => n.id === targetNoteId) ?? vault.notes[0];
      if (!targetNote) {
        onNotify(pick('未找到可写入的项目笔记，请先在项目笔记本中创建一篇笔记', 'No Vault note found'));
        return;
      }

      const mdSnippet = `\n\n![架构草图](../_assets/${fileName})\n`;
      const nextNotes = vault.notes.map((n) =>
        n.id === targetNote.id
          ? { ...n, content: `${n.content.trimEnd()}${mdSnippet}`, updatedAt: now }
          : n,
      );
      await saveVaultToIdb({ ...vault, notes: nextNotes });
      setVaultNotes(nextNotes);
      sfx.success();
      onNotify(
        pick(
          `已将高清草图插入笔记「${targetNote.title}」，切换到项目笔记本即可直接查看！`,
          `Inserted HD sketch into "${targetNote.title}"! Switch to Project Vault to view.`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setInserting(false);
    }
  };

  const toolButtons: Array<{ id: DrawTool; icon: React.FC<{ className?: string }>; label: string }> = [
    { id: 'pen', icon: PenTool, label: pick('手绘笔', 'Pen') },
    { id: 'rect', icon: Square, label: pick('模块框', 'Box') },
    { id: 'diamond', icon: Diamond, label: pick('判断菱形', 'Diamond') },
    { id: 'ellipse', icon: Circle, label: pick('节点圆', 'Ellipse') },
    { id: 'arrow', icon: ArrowRight, label: pick('箭头', 'Arrow') },
    { id: 'line', icon: Minus, label: pick('连线', 'Line') },
    { id: 'text', icon: Type, label: pick('文字', 'Text') },
    { id: 'eraser', icon: Eraser, label: pick('橡皮擦', 'Eraser') },
  ];

  return (
    <div className="space-y-3">
      {/* 顶部工具栏：图形工具 + 配色 + 线宽 + 撤销/导出/一键插图进 Vault */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/[0.025] p-2.5 sm:p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* 绘图工具按钮组 */}
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/8 bg-black/35 p-1">
            {toolButtons.map(({ id, icon: Icon, label }) => {
              const active = tool === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    sfx.tap();
                    setTool(id);
                  }}
                  title={label}
                  className={`press-tactile inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-indigo-200 via-white to-sky-200 text-[#05060B] font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">{label}</span>
                </button>
              );
            })}
          </div>

          {/* 颜色与线宽 */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-xl border border-white/8 bg-black/35 px-2.5 py-1.5">
              {COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => {
                    sfx.tap();
                    setColor(c.hex);
                  }}
                  title={c.label}
                  style={{ backgroundColor: c.hex }}
                  className={`h-4 w-4 rounded-full cursor-pointer transition-transform ${
                    color === c.hex ? 'scale-125 ring-2 ring-white ring-offset-1 ring-offset-[#050814]' : 'opacity-80 hover:opacity-100'
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-white/8 bg-black/35 p-1">
              {WIDTHS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    sfx.tap();
                    setStrokeWidth(w);
                  }}
                  className={`press-tactile flex h-6 w-7 items-center justify-center rounded-lg cursor-pointer ${
                    strokeWidth === w ? 'bg-white/20' : 'hover:bg-white/10'
                  }`}
                >
                  <span
                    style={{ height: `${w}px` }}
                    className="w-4 rounded-full bg-white"
                  />
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title={pick('撤销 (Ctrl+Z)', 'Undo (Ctrl+Z)')}
                className="press-tactile flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 disabled:opacity-35 cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title={pick('重做 (Ctrl+Y)', 'Redo (Ctrl+Y)')}
                className="press-tactile flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 disabled:opacity-35 cursor-pointer"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  sfx.tap();
                  setShowGrid((v) => !v);
                }}
                title={pick('切换蓝图点阵网格', 'Toggle blueprint dot grid')}
                className={`press-tactile flex h-7 w-7 items-center justify-center rounded-lg border cursor-pointer ${
                  showGrid
                    ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                    : 'border-white/10 bg-white/5 text-slate-400'
                }`}
              >
                <Grid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  sfx.pop();
                  commitElements(makeSampleDiagram());
                }}
                className="press-tactile inline-flex items-center gap-1 rounded-lg border border-indigo-400/30 bg-indigo-500/12 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/22 cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                <span>{pick('示例架构图', 'Sample')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (elements.length === 0) return;
                  sfx.guard();
                  commitElements([]);
                }}
                title={pick('清空画板', 'Clear board')}
                className="press-tactile flex h-7 w-7 items-center justify-center rounded-lg border border-rose-400/25 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* 第二行：导出 PNG + 一键插图写入 Vault 笔记 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={transparentExport}
                onChange={(e) => setTransparentExport(e.target.checked)}
                className="accent-sky-400 cursor-pointer"
              />
              <span>{pick('透明底 PNG 导出', 'Transparent PNG')}</span>
            </label>
            <button
              type="button"
              onClick={handleExportPng}
              className="press-tactile inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-white/12 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-sky-300" />
              <span>{pick('导出 2× 高清 PNG', 'Export 2× PNG')}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {vaultNotes.length > 0 && (
              <select
                value={targetNoteId}
                onChange={(e) => setTargetNoteId(e.target.value)}
                className="max-w-[180px] rounded-xl border border-white/10 bg-black/55 px-2.5 py-1.5 text-[11px] text-slate-200 outline-none cursor-pointer"
              >
                {vaultNotes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={inserting}
              onClick={() => void handleInsertIntoVault()}
              className="press-tactile inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-3 py-1.5 text-[11px] font-semibold text-[#05060B] shadow-[0_0_20px_rgba(129,140,248,0.3)] cursor-pointer disabled:opacity-60"
            >
              <BookPlus className="h-3.5 w-3.5" />
              <span>
                {inserting
                  ? pick('写入中...', 'Inserting...')
                  : pick('一键插图进 Vault 笔记', 'Insert into Vault Note')}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* 黑曜石矢量画布 */}
      <div
        ref={wrapRef}
        className="relative h-[54vh] min-h-[420px] sm:h-[calc(100dvh-250px)] sm:min-h-[520px] w-full overflow-hidden rounded-2xl border border-white/12 bg-[#050814]"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          style={{ touchAction: 'none' }}
          className={`block h-full w-full ${
            tool === 'eraser' ? 'cursor-not-allowed' : tool === 'text' ? 'cursor-text' : 'cursor-crosshair'
          }`}
        />

        {/* 文本工具悬浮输入框 */}
        {textDraft && (
          <input
            autoFocus
            value={textDraft.value}
            onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
            onBlur={commitTextDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitTextDraft();
              } else if (e.key === 'Escape') {
                setTextDraft(null);
              }
            }}
            style={{
              left: `${textDraft.x}px`,
              top: `${textDraft.y - 14}px`,
              color,
            }}
            placeholder={pick('输入标注文字，回车确认', 'Type label, press Enter')}
            className="absolute z-20 min-w-[140px] rounded-lg border border-sky-400/50 bg-[#050814]/92 px-2 py-1 text-sm font-semibold outline-none shadow-lg"
          />
        )}

        {elements.length === 0 && !draftEl && !textDraft && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-center text-slate-500">
            <PenTool className="h-7 w-7 text-indigo-400/40" />
            <p className="text-xs text-slate-400">
              {pick('拖拽绘制架构模块、箭头连线或手绘笔迹，也可点击上方「示例架构图」快速体验', 'Drag to draw boxes, arrows, or freehand sketches—or click "Sample" above')}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default SketchboardTool;
