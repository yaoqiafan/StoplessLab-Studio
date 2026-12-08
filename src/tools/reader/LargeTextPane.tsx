import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  Code2,
  Columns2,
  Copy,
  Download,
  Eye,
  FileDown,
  ListFilter,
  ListOrdered,
  Loader2,
  Minimize2,
  Pilcrow,
  Plus,
  Save,
  Search,
  Sparkles,
  Table2,
  Trash2,
  WrapText,
  MoreHorizontal,
  X,
} from 'lucide-react';
import { MarkdownRenderer } from '../../components/MarkdownRenderer';
import { useLocale } from '../../i18n/LocaleContext';
import { sfx } from '../../utils/sfx';
import type { CodeEditorHandle, CursorInfo, EditorCommandId } from './CodeEditor';
import { CASE_OP_MENU, LINE_OP_MENU, type CaseOpId, type LineOpId } from './lineOps';
import {
  buildLargeTextIndex,
  buildLineMatcher,
  decodeBytes,
  detectCsvDelimiter,
  detectTextEncoding,
  encodeText,
  filterTextLines,
  formatBytes,
  hasBom,
  loadFileProgress,
  MAX_EDITABLE_BYTES,
  MAX_FILTER_LINES,
  parseCsv,
  readIndexedLines,
  readInitialPreviewLines,
  saveBlobInPlaceOrAs,
  saveFileProgress,
  serializeCsv,
  STREAM_THRESHOLD_BYTES,
  streamFilterLargeFile,
  streamSearchLargeFile,
  type FilteredLine,
  type LargeTextIndex,
  type NumberedLine,
  type ReaderFileKind,
  type StreamSearchHit,
  type TextEncodingId,
} from './fileEngine';
import { LANGUAGE_LABEL, languageKeyFor } from './languageMeta';
import type { ReaderFileHandle } from './launchBridge';
import { LineFilterView, logLevelClass } from './LineFilterView';
import { isTextDraft, readerSession, type TextDraft } from './readerSession';
import { STATUS_BAR_CLASS, STATUS_OVERLAY_CLASS, ToolbarHost } from './chromeSlots';
import { useEscapeLayer } from '../../utils/useEscapeLayer';

export type { TextDraft } from './readerSession';

export interface LargeTextPaneProps {
  tabId: string;
  file: File;
  handle: ReaderFileHandle | null;
  filename: string;
  kind: Exclude<ReaderFileKind, 'image'>;
  saveActionRef: React.MutableRefObject<((forceSaveAs?: boolean) => Promise<void>) | null>;
  /** 切换标签 / 关闭工作台 / 刷新前暂存的未保存草稿 */
  draft?: unknown;
  onStashDraft: (draft: TextDraft | null) => void;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: (nextHandle: ReaderFileHandle | null, nextName: string, nextFile: File) => void;
  onNotify: (msg: string) => void;
  /** 有磁盘句柄时，停止输入 1.5 秒后自动原位保存 */
  autoSave?: boolean;
  /** 跳到指定行（文件夹搜索结果点击）；nonce 变化即重新跳转 */
  gotoLine?: { line: number; nonce: number } | null;
  /** 紧凑模式：工具条挂到顶部细栏；状态条变成右下角角标 */
  toolbarSlot?: HTMLElement | null;
  statusOverlay?: boolean;
  /** 编辑器里没被用掉的 Esc（专注模式下用来退出专注） */
  onEditorEscape?: () => void;
}

// CodeMirror 按需加载：只看图片 / 流式大日志时不下载编辑器内核
const CodeEditor = React.lazy(() => import('./CodeEditor').then((m) => ({ default: m.CodeEditor })));

const ROW_HEIGHT = 24;
const MAX_VIRTUAL_SCROLL_PX = 10_000_000;
const CSV_MAX_ROWS = 600;
const TAIL_INTERVAL_MS = 1000;

type SubViewMode = 'edit' | 'split' | 'preview' | 'table';
type Eol = '\n' | '\r\n';

/** 超过这个大小的 Markdown / SVG 默认只开源码，不自动渲染预览（整份同步解析会卡死页面） */
const AUTO_PREVIEW_MAX_BYTES = 200 * 1024;
/** 预览面板单次最多渲染的字符数，超出需手动确认 */
const PREVIEW_MAX_CHARS = 150_000;

function defaultSubView(kind: Exclude<ReaderFileKind, 'image'>, size: number): SubViewMode {
  if ((kind === 'markdown' || kind === 'svg') && size > AUTO_PREVIEW_MAX_BYTES) return 'edit';
  if (kind === 'markdown') return 'split';
  if (kind === 'csv') return 'table';
  if (kind === 'svg') return 'split';
  return 'edit';
}

/** 编辑区高度跟随窗口：父级为 flex-1 / 网格行，这里只占满父级 */
const EDITOR_HEIGHT = 'h-full min-h-[240px]';

export const LargeTextPane: React.FC<LargeTextPaneProps> = ({
  tabId,
  file,
  handle,
  filename,
  kind,
  saveActionRef,
  draft,
  onStashDraft,
  onDirtyChange,
  onSaved,
  onNotify,
  autoSave = false,
  gotoLine = null,
  toolbarSlot = null,
  statusOverlay = false,
  onEditorEscape,
}) => {
  const { pick, locale } = useLocale();
  const initialDraftRef = useRef<TextDraft | null>(isTextDraft(draft) ? draft : null);

  // 当前读取的文件：通常等于 props.file；日志跟踪时会换成磁盘上更新后的文件
  const [srcFile, setSrcFile] = useState<File>(file);
  const srcFileRef = useRef(srcFile);
  srcFileRef.current = srcFile;
  useEffect(() => {
    if (file !== srcFileRef.current) setSrcFile(file);
  }, [file]);
  /**
   * 遇到这个 File 时不重新解码：
   * - 自己保存后父级换上的新 File（避免编辑器闪烁、滚动归零、覆盖保存期间的新输入）
   * - 「转换编码 / 换行」只改变保存格式，不重新读盘
   * - 日志跟踪追加的新 File（只增量处理新增部分）
   */
  const noReloadFileRef = useRef<File | null>(null);

  const isInitiallyStreaming = !initialDraftRef.current && file.size > STREAM_THRESHOLD_BYTES;
  const [streamingMode, setStreamingMode] = useState<boolean>(isInitiallyStreaming);
  const [encoding, setEncoding] = useState<TextEncodingId>(initialDraftRef.current?.encoding ?? 'utf-8');
  // 编码探测完成前不解码，避免 GBK 文件先按 UTF-8 闪一下乱码、大文件被解码两次
  const [encReady, setEncReady] = useState<boolean>(Boolean(initialDraftRef.current));
  const [fmt, setFmt] = useState<{ eol: Eol; bom: boolean }>({
    eol: initialDraftRef.current?.eol ?? '\n',
    bom: initialDraftRef.current?.bom ?? false,
  });
  const [fontSize, setFontSize] = useState<number>(13);
  const [wordWrap, setWordWrap] = useState<boolean>(kind === 'markdown' || kind === 'text');
  const [showWhitespace, setShowWhitespace] = useState<boolean>(false);
  const [subView, setSubView] = useState<SubViewMode>(() => defaultSubView(kind, file.size));
  const [previewFull, setPreviewFull] = useState<boolean>(false);
  const [cursor, setCursor] = useState<CursorInfo | null>(null);
  // 状态角标：光标正好在角标下面时几乎透明且不挡点击
  const paneRootRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const [badgeGhost, setBadgeGhost] = useState<boolean>(false);
  const badgeCheckRef = useRef<number | null>(null);
  const checkBadgeNow = useCallback(() => {
    const badge = statusRef.current;
    const root = paneRootRef.current;
    if (!badge || !root) return;
    const caret = root.querySelector('.cm-cursor-primary') ?? root.querySelector('.cm-cursor');
    const c = caret?.getBoundingClientRect();
    if (!c || (c.width === 0 && c.height === 0)) {
      setBadgeGhost(false);
      return;
    }
    const b = badge.getBoundingClientRect();
    const pad = 6;
    setBadgeGhost(c.right > b.left - pad && c.left < b.right + pad && c.bottom > b.top - pad && c.top < b.bottom + pad);
  }, []);
  // 滚动 / 光标变化：下一帧判断一次（合并同一帧内的多次请求）
  const scheduleBadgeCheck = useCallback(() => {
    if (badgeCheckRef.current !== null) return;
    badgeCheckRef.current = window.requestAnimationFrame(() => {
      badgeCheckRef.current = null;
      checkBadgeNow();
    });
  }, [checkBadgeNow]);
  // CodeMirror 在自己的测量阶段才把光标画到新位置（时机不固定）：光标图层一变就立刻再判断
  useEffect(() => {
    const root = paneRootRef.current;
    if (!statusOverlay || !root) {
      setBadgeGhost(false);
      return;
    }
    const isCursorNode = (n: Node) =>
      n instanceof HTMLElement && (n.classList.contains('cm-cursorLayer') || n.classList.contains('cm-cursor'));
    const mo = new MutationObserver((list) => {
      if (list.some((m) => isCursorNode(m.target))) checkBadgeNow();
    });
    mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
    return () => {
      mo.disconnect();
      if (badgeCheckRef.current !== null) window.cancelAnimationFrame(badgeCheckRef.current);
      badgeCheckRef.current = null;
    };
  }, [checkBadgeNow, statusOverlay]);
  const [convertOpen, setConvertOpen] = useState<boolean>(false);
  const [lineOpsOpen, setLineOpsOpen] = useState<boolean>(false);
  const [moreOpen, setMoreOpen] = useState<boolean>(false);
  useEscapeLayer(moreOpen, () => setMoreOpen(false));
  // 菜单打开时 Esc 只关菜单
  useEscapeLayer(convertOpen, () => setConvertOpen(false));
  useEscapeLayer(lineOpsOpen, () => setLineOpsOpen(false));
  const [autoSaveInfo, setAutoSaveInfo] = useState<{ at: number | null; blocked: string | null }>({ at: null, blocked: null });
  /** 编辑器还没挂载（懒加载 / 解码中）时先记下要跳的行，挂载时交给 CodeEditor */
  const pendingGotoRef = useRef<number | null>(gotoLine?.line ?? null);
  const editorRef = useRef<CodeEditorHandle>(null);
  const langKey = useMemo(() => languageKeyFor(filename), [filename]);

  // ---- 全量可编辑状态（<= 6MB 默认进入，或用户手动切入 <= 24MB） ----
  const [loadingFull, setLoadingFull] = useState<boolean>(!isInitiallyStreaming);
  const [text, setText] = useState<string>('');
  const [dirty, setDirty] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [csvFilter, setCsvFilter] = useState<string>('');

  // ---- 流式分片虚拟滚动状态（大文件 > 6MB，支持百 MB ~ GB 级秒开） ----
  const [lineIndex, setLineIndex] = useState<LargeTextIndex>({
    checkpoints: [0],
    stride: 512,
    totalLines: 1,
    indexedBytes: 0,
    totalBytes: file.size,
    complete: false,
  });
  const [visibleLines, setVisibleLines] = useState<NumberedLine[]>([]);
  const [topLine, setTopLine] = useState<number>(1);
  const [highlightLine, setHighlightLine] = useState<number | null>(null);
  const [jumpInput, setJumpInput] = useState<string>('');
  const [viewportRows, setViewportRows] = useState<number>(32);
  const [findOpen, setFindOpen] = useState<boolean>(false);
  const [streamQuery, setStreamQuery] = useState<string>('');
  const [streamSearching, setStreamSearching] = useState<boolean>(false);
  const [streamSearchPct, setStreamSearchPct] = useState<number>(0);
  const [streamHits, setStreamHits] = useState<StreamSearchHit[]>([]);
  const streamViewportRef = useRef<HTMLDivElement>(null);
  const streamSearchAbortRef = useRef<AbortController | null>(null);
  const streamFindInputRef = useRef<HTMLInputElement>(null);
  const pendingRestoreLineRef = useRef<number | null>(null);

  // ---- 行过滤（只显示匹配行） ----
  const [filterOpen, setFilterOpen] = useState<boolean>(false);
  const [filterQuery, setFilterQuery] = useState<string>('');
  const [filterRegex, setFilterRegex] = useState<boolean>(false);
  const [filterCase, setFilterCase] = useState<boolean>(false);
  const [filterInvert, setFilterInvert] = useState<boolean>(false);
  const [filterResult, setFilterResult] = useState<{ lines: FilteredLine[]; truncated: boolean } | null>(null);
  const [filterShowResults, setFilterShowResults] = useState<boolean>(true);
  const [filterRunning, setFilterRunning] = useState<boolean>(false);
  const [filterPct, setFilterPct] = useState<number>(0);
  const [filterError, setFilterError] = useState<string | null>(null);
  const filterAbortRef = useRef<AbortController | null>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  /** 流式过滤的续扫位置（日志跟踪时只扫描新增部分） */
  const filterResumeRef = useRef<{ offset: number; line: number; test: (l: string) => boolean } | null>(null);

  // ---- 日志跟踪（tail -f） ----
  const [following, setFollowing] = useState<boolean>(false);

  // 最新值的引用（给定时器 / 卸载回调使用）
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const textRef = useRef(text);
  textRef.current = text;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const encodingRef = useRef(encoding);
  encodingRef.current = encoding;
  const fmtRef = useRef(fmt);
  fmtRef.current = fmt;
  const streamingModeRef = useRef(streamingMode);
  streamingModeRef.current = streamingMode;
  const lineIndexRef = useRef(lineIndex);
  lineIndexRef.current = lineIndex;
  const onStashDraftRef = useRef(onStashDraft);
  onStashDraftRef.current = onStashDraft;

  const markDirty = useCallback(() => {
    readerSession.staleDrafts.add(tabId);
    if (!dirtyRef.current) {
      dirtyRef.current = true;
      setDirty(true);
      onDirtyChangeRef.current(true);
    }
  }, [tabId]);

  // 「干净」时的文本（刚读盘 / 刚保存）。编辑后内容又变回和它一样（比如 Ctrl+Z 撤销回去）时自动清除未保存标记。
  // null 表示不知道磁盘内容（从草稿恢复），此时不自动清除。
  const cleanTextRef = useRef<string | null>(null);
  // 编码 / 换行符 / BOM 转换只改保存格式，文本相同也算有修改
  const formatDirtyRef = useRef(false);
  const markClean = useCallback(() => {
    readerSession.staleDrafts.delete(tabId);
    if (dirtyRef.current) {
      dirtyRef.current = false;
      setDirty(false);
      onDirtyChangeRef.current(false);
      // 之前防抖存下的草稿已经过时：删掉，否则刷新后会恢复成改过的内容
      onStashDraftRef.current(null);
    }
  }, [tabId]);
  const syncDirtyWith = useCallback(
    (next: string) => {
      const clean = cleanTextRef.current;
      if (clean !== null && !formatDirtyRef.current && next.length === clean.length && next === clean) markClean();
      else markDirty();
    },
    [markClean, markDirty],
  );

  // 初始探测编码 + 恢复上次阅读进度
  useEffect(() => {
    if (initialDraftRef.current || srcFile === noReloadFileRef.current) return;
    let alive = true;
    const saved = loadFileProgress(filename, srcFile.size);
    if (saved?.line && saved.line > 1) {
      pendingRestoreLineRef.current = saved.line;
    }
    detectTextEncoding(srcFile)
      .catch(() => 'utf-8' as TextEncodingId)
      .then((detected) => {
        if (!alive) return;
        setEncoding(saved?.encoding ?? detected);
        setEncReady(true);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcFile, tabId]);

  // 外部跳行请求（在文件中查找的结果）
  useEffect(() => {
    if (!gotoLine) return;
    setFilterShowResults(false);
    const line = gotoLine.line;
    if (streamingModeRef.current) {
      if (lineIndexRef.current.complete) jumpToStreamLine(line);
      else pendingRestoreLineRef.current = line;
      return;
    }
    if (editorRef.current) {
      editorRef.current.gotoLine(line);
      pendingGotoRef.current = null;
    } else {
      pendingGotoRef.current = line;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gotoLine?.nonce]);

  // 加载全量文本（编辑模式）
  useEffect(() => {
    if (streamingMode || !encReady) return;
    if (srcFile === noReloadFileRef.current) return;
    const restored = initialDraftRef.current;
    if (restored) {
      // 从草稿恢复：不读磁盘，保留未保存的修改
      initialDraftRef.current = null;
      setText(restored.text);
      cleanTextRef.current = null;
      dirtyRef.current = true;
      setDirty(true);
      onDirtyChangeRef.current(true);
      setLoadingFull(false);
      return;
    }
    let alive = true;
    setLoadingFull(true);
    srcFile
      .arrayBuffer()
      .then((buf) => {
        if (!alive) return;
        const bytes = new Uint8Array(buf);
        const decoded = decodeBytes(bytes, encoding);
        // 统一用 \n 编辑，保存时还原为原换行符
        const eol: Eol = decoded.includes('\r\n') ? '\r\n' : '\n';
        setFmt({ eol, bom: hasBom(bytes, encoding) });
        const normalized = eol === '\r\n' ? decoded.replace(/\r\n/g, '\n') : decoded;
        setText(normalized);
        cleanTextRef.current = normalized;
        formatDirtyRef.current = false;
        dirtyRef.current = false;
        setDirty(false);
        readerSession.staleDrafts.delete(tabId);
        onDirtyChangeRef.current(false);
      })
      .catch(() => {
        if (alive) onNotifyRef.current(pickRef.current('读取文件失败（文件可能已被移动或删除）', 'Failed to read file'));
      })
      .finally(() => {
        if (alive) setLoadingFull(false);
      });
    return () => {
      alive = false;
    };
  }, [encReady, encoding, srcFile, streamingMode, tabId]);

  // 编辑时防抖写入草稿（刷新页面 / 重开浏览器后可恢复）
  useEffect(() => {
    if (!dirty || streamingMode) return;
    const t = window.setTimeout(() => {
      onStashDraftRef.current({ text, encoding, eol: fmt.eol, bom: fmt.bom });
    }, 800);
    return () => window.clearTimeout(t);
  }, [dirty, encoding, fmt, streamingMode, text]);

  // 卸载（切标签 / 关闭工作台）时立即暂存
  useEffect(
    () => () => {
      onStashDraftRef.current(
        dirtyRef.current
          ? { text: textRef.current, encoding: encodingRef.current, eol: fmtRef.current.eol, bom: fmtRef.current.bom }
          : null,
      );
    },
    [],
  );

  // 流式大文件模式：先 256KB 首屏秒开，再后台 4MB 分片建稀疏行号索引
  // UTF-16 的换行是两字节，编码在 UTF-16 与其它之间切换时必须重建行索引
  const isUtf16 = encoding === 'utf-16le';
  useEffect(() => {
    if (!streamingMode || !encReady) return;
    if (srcFile === noReloadFileRef.current) return;
    const ctrl = new AbortController();
    let alive = true;

    readInitialPreviewLines(srcFile, encodingRef.current).then((preview) => {
      if (!alive) return;
      setVisibleLines(preview.slice(0, 80));
      setLineIndex((prev) => ({ ...prev, totalLines: Math.max(prev.totalLines, preview.length) }));
    });

    buildLargeTextIndex(
      srcFile,
      (nextIdx) => {
        if (alive) setLineIndex(nextIdx);
      },
      ctrl.signal,
      encodingRef.current,
    ).then((finalIdx) => {
      if (!alive || ctrl.signal.aborted) return;
      setLineIndex(finalIdx);
      const restore = pendingRestoreLineRef.current;
      if (restore && restore > 1 && restore <= finalIdx.totalLines) {
        pendingRestoreLineRef.current = null;
        jumpToStreamLine(restore, finalIdx);
      }
    });

    return () => {
      alive = false;
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [encReady, srcFile, isUtf16, streamingMode]);

  // 监测流式视口高度，计算需要渲染的行数
  useEffect(() => {
    if (!streamingMode) return;
    const el = streamViewportRef.current;
    if (!el) return;
    const updateRows = () => {
      const h = el.clientHeight || 540;
      setViewportRows(Math.max(20, Math.ceil(h / ROW_HEIGHT) + 12));
    };
    updateRows();
    const ro = new ResizeObserver(updateRows);
    ro.observe(el);
    return () => ro.disconnect();
  }, [streamingMode]);

  // 根据当前 topLine / encoding / index 精准切片读取当前视窗行
  useEffect(() => {
    if (!streamingMode) return;
    if (lineIndex.indexedBytes === 0) return;
    let alive = true;
    const start = Math.max(1, topLine - 4);
    readIndexedLines(srcFile, lineIndex, start, viewportRows + 8, encoding).then((lines) => {
      if (alive) setVisibleLines(lines);
    });
    return () => {
      alive = false;
    };
  }, [encoding, srcFile, lineIndex, streamingMode, topLine, viewportRows]);

  // 节流记忆阅读位置
  useEffect(() => {
    if (!streamingMode || topLine <= 1) return;
    const t = window.setTimeout(() => {
      saveFileProgress(filename, file.size, { line: topLine, encoding });
    }, 600);
    return () => window.clearTimeout(t);
  }, [encoding, file.size, filename, streamingMode, topLine]);

  // 虚拟滚动高度映射（支持千万行不超浏览器 DOM 高度上限）
  const virtualHeight = Math.min(Math.max(lineIndex.totalLines * ROW_HEIGHT, ROW_HEIGHT * 20), MAX_VIRTUAL_SCROLL_PX);

  const jumpToStreamLine = useCallback(
    (targetLine1: number, idxOverride?: LargeTextIndex, highlight = true) => {
      const idx = idxOverride ?? lineIndexRef.current;
      const clamped = Math.max(1, Math.min(idx.totalLines, Math.floor(targetLine1)));
      setTopLine(clamped);
      setHighlightLine(highlight ? clamped : null);
      const el = streamViewportRef.current;
      if (el) {
        const vHeight = Math.min(Math.max(idx.totalLines * ROW_HEIGHT, ROW_HEIGHT * 20), MAX_VIRTUAL_SCROLL_PX);
        const maxScroll = Math.max(1, vHeight - el.clientHeight);
        const maxTop = Math.max(1, idx.totalLines - Math.floor(el.clientHeight / ROW_HEIGHT));
        const ratio = (clamped - 1) / maxTop;
        el.scrollTop = Math.round(Math.min(1, Math.max(0, ratio)) * maxScroll);
      }
    },
    [],
  );

  const handleStreamScroll = () => {
    const el = streamViewportRef.current;
    if (!el) return;
    const maxScroll = Math.max(1, virtualHeight - el.clientHeight);
    const maxTop = Math.max(1, lineIndex.totalLines - Math.floor(el.clientHeight / ROW_HEIGHT));
    const ratio = el.scrollTop / maxScroll;
    const nextTop = Math.max(1, Math.min(lineIndex.totalLines, 1 + Math.round(ratio * maxTop)));
    setTopLine(nextTop);
  };

  // 流式全文件搜索
  const handleStreamSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = streamQuery.trim();
    if (!q) {
      setStreamHits([]);
      return;
    }
    streamSearchAbortRef.current?.abort();
    const ctrl = new AbortController();
    streamSearchAbortRef.current = ctrl;
    setStreamSearching(true);
    setStreamSearchPct(0);
    setStreamHits([]);

    try {
      const hits = await streamSearchLargeFile(
        srcFile,
        q,
        encoding,
        (partial, pct) => {
          setStreamHits(partial);
          setStreamSearchPct(pct);
        },
        ctrl.signal,
      );
      if (!ctrl.signal.aborted) {
        setStreamHits(hits);
        setStreamSearchPct(100);
        if (hits.length > 0) {
          jumpToStreamLine(hits[0].lineNo);
        } else {
          onNotify(pick('未检索到匹配内容', 'No matches found'));
        }
      }
    } catch {
      if (!ctrl.signal.aborted) onNotify(pick('搜索时读取文件失败', 'Failed to read file during search'));
    } finally {
      // 被「停止」按钮中止时也要复位；被新搜索替换时由新搜索接管状态
      if (streamSearchAbortRef.current === ctrl) {
        setStreamSearching(false);
        streamSearchAbortRef.current = null;
      }
    }
  };

  useEffect(
    () => () => {
      streamSearchAbortRef.current?.abort();
      filterAbortRef.current?.abort();
    },
    [],
  );

  // ---- 行过滤 ----
  const deferredText = useDeferredValue(text);

  const filterHighlight = useMemo(() => {
    const q = filterQuery.trim();
    if (!q || filterInvert) return null;
    try {
      return filterRegex
        ? new RegExp(q, filterCase ? 'u' : 'iu')
        : new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), filterCase ? '' : 'i');
    } catch {
      return null;
    }
  }, [filterCase, filterInvert, filterQuery, filterRegex]);

  const runStreamFilter = useCallback(async () => {
    const q = filterQuery.trim();
    filterAbortRef.current?.abort();
    if (!q) {
      setFilterResult(null);
      filterResumeRef.current = null;
      return;
    }
    const { test, error } = buildLineMatcher(q, { regex: filterRegex, caseSensitive: filterCase, invert: filterInvert });
    setFilterError(error);
    if (error) return;
    const ctrl = new AbortController();
    filterAbortRef.current = ctrl;
    setFilterRunning(true);
    setFilterPct(0);
    setFilterShowResults(true);
    try {
      const res = await streamFilterLargeFile(srcFileRef.current, encodingRef.current, test, {
        signal: ctrl.signal,
        onProgress: (lines, pct) => {
          setFilterPct(pct);
          setFilterResult({ lines: [...lines], truncated: lines.length >= MAX_FILTER_LINES });
        },
      });
      if (!ctrl.signal.aborted) {
        setFilterResult({ lines: res.lines, truncated: res.truncated });
        filterResumeRef.current = { offset: res.endOffset, line: res.endLine, test };
      }
    } catch {
      if (!ctrl.signal.aborted) onNotify(pick('过滤时读取文件失败', 'Failed to read file while filtering'));
    } finally {
      if (filterAbortRef.current === ctrl) {
        setFilterRunning(false);
        filterAbortRef.current = null;
      }
    }
  }, [filterCase, filterInvert, filterQuery, filterRegex, onNotify, pick]);

  // 编辑模式：内容就在内存里，输入关键词 / 切换选项 / 文本变化（含跟踪追加）都实时过滤
  useEffect(() => {
    if (streamingMode || !filterOpen) return;
    const q = filterQuery.trim();
    if (!q) {
      setFilterResult(null);
      setFilterError(null);
      return;
    }
    const { test, error } = buildLineMatcher(q, { regex: filterRegex, caseSensitive: filterCase, invert: filterInvert });
    setFilterError(error);
    if (error) return;
    setFilterResult(filterTextLines(deferredText, test));
  }, [deferredText, filterCase, filterInvert, filterOpen, filterQuery, filterRegex, streamingMode]);

  // 流式模式：切换选项后重新扫描（输入关键词需回车，避免每个字都扫一遍大文件）
  const streamFilterOptsKey = `${filterRegex}|${filterCase}|${filterInvert}`;
  const lastStreamFilterOptsRef = useRef(streamFilterOptsKey);
  useEffect(() => {
    if (!streamingMode || lastStreamFilterOptsRef.current === streamFilterOptsKey) return;
    lastStreamFilterOptsRef.current = streamFilterOptsKey;
    if (filterResult) void runStreamFilter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamFilterOptsKey, streamingMode]);

  const filterTotalLines = streamingMode ? lineIndex.totalLines : null;

  const handlePickFilteredLine = (lineNo: number) => {
    setFilterShowResults(false);
    if (streamingMode) {
      window.requestAnimationFrame(() => jumpToStreamLine(lineNo));
    } else {
      window.requestAnimationFrame(() => editorRef.current?.gotoLine(lineNo));
    }
  };

  const filteredText = () => (filterResult?.lines ?? []).map((l) => l.text).join(fmt.eol === '\r\n' ? '\r\n' : '\n');

  const handleCopyFiltered = () => {
    if (!filterResult || filterResult.lines.length === 0) return;
    if (!navigator.clipboard) {
      onNotify(pick('当前环境不支持剪贴板（需 HTTPS）', 'Clipboard unavailable (needs HTTPS)'));
      return;
    }
    navigator.clipboard.writeText(filteredText()).then(
      () => {
        sfx.success();
        onNotify(pick(`已复制 ${filterResult.lines.length.toLocaleString()} 行`, `Copied ${filterResult.lines.length} lines`));
      },
      () => onNotify(pick('复制失败，内容可能过大，请改用「导出」', 'Copy failed; try Export')),
    );
  };

  const handleExportFiltered = async () => {
    if (!filterResult || filterResult.lines.length === 0) return;
    try {
      const base = filename.replace(/\.[^.]+$/, '');
      const blob = new Blob([filteredText()], { type: 'text/plain;charset=utf-8' });
      await saveBlobInPlaceOrAs({ blob, filename: `${base}_filtered.txt`, forceSaveAs: true });
      sfx.success();
      onNotify(pick(`已导出 ${filterResult.lines.length.toLocaleString()} 行过滤结果`, 'Filtered lines exported'));
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        onNotify(err instanceof Error ? err.message : pick('导出失败', 'Export failed'));
      }
    }
  };

  const closeFilter = () => {
    filterAbortRef.current?.abort();
    setFilterOpen(false);
    setFilterResult(null);
    setFilterError(null);
    filterResumeRef.current = null;
  };

  // ---- 日志跟踪（tail -f）：每秒检查磁盘文件，只读取新增部分 ----
  useEffect(() => {
    if (!following || !handle) return;
    let stopped = false;
    let busy = false;
    const decoder = (() => {
      try {
        return new TextDecoder(encodingRef.current);
      } catch {
        return new TextDecoder('utf-8');
      }
    })();
    let pendingCr = '';

    const stop = (msg: string) => {
      stopped = true;
      setFollowing(false);
      onNotifyRef.current(msg);
    };

    const tick = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const cur = srcFileRef.current;
        const next = await handle.getFile();
        if (stopped || (next.size === cur.size && next.lastModified === cur.lastModified)) return;

        if (next.size <= cur.size) {
          // 被截断 / 轮转 / 原地改写：整体重新载入
          if (!streamingModeRef.current && dirtyRef.current) {
            stop(pickRef.current('文件在磁盘上被改写，但这里有未保存修改，已停止跟踪', 'File rewritten on disk; tracking stopped (unsaved edits)'));
            return;
          }
          noReloadFileRef.current = null;
          filterResumeRef.current = null;
          setSrcFile(next);
          onNotifyRef.current(pickRef.current('文件被截断或轮转，已重新载入', 'File truncated/rotated; reloaded'));
          return;
        }

        if (streamingModeRef.current) {
          const idx = lineIndexRef.current;
          if (!idx.complete) return; // 首次索引还没建完，下一轮再追加
          const extended = await buildLargeTextIndex(next, () => {}, undefined, encodingRef.current, idx);
          if (stopped) return;
          noReloadFileRef.current = next;
          setSrcFile(next);
          setLineIndex(extended);
          window.requestAnimationFrame(() => jumpToStreamLine(extended.totalLines, extended, false));
          // 有过滤结果时只扫描新增部分
          const resume = filterResumeRef.current;
          if (resume) {
            const res = await streamFilterLargeFile(next, encodingRef.current, resume.test, {
              startOffset: resume.offset,
              startLine: resume.line,
            });
            if (stopped) return;
            filterResumeRef.current = { offset: res.endOffset, line: res.endLine, test: resume.test };
            setFilterResult((prev) => {
              const kept = (prev?.lines ?? []).filter((l) => l.lineNo < resume.line);
              const merged = kept.concat(res.lines);
              return {
                lines: merged.length > MAX_FILTER_LINES ? merged.slice(merged.length - MAX_FILTER_LINES) : merged,
                truncated: (prev?.truncated ?? false) || res.truncated || merged.length > MAX_FILTER_LINES,
              };
            });
          }
          return;
        }

        if (dirtyRef.current) {
          stop(pickRef.current('有未保存修改，已暂停跟踪（保存后可重新开启）', 'Unsaved edits; tracking paused'));
          return;
        }
        const bytes = new Uint8Array(await next.slice(cur.size).arrayBuffer());
        if (stopped) return;
        let added = pendingCr + decoder.decode(bytes, { stream: true });
        pendingCr = '';
        if (added.endsWith('\r')) {
          pendingCr = '\r';
          added = added.slice(0, -1);
        }
        added = added.replace(/\r\n/g, '\n');
        noReloadFileRef.current = next;
        setSrcFile(next);
        if (editorRef.current) editorRef.current.appendText(added, true);
        else setText((prev) => prev + added);
      } catch {
        stop(pickRef.current('无法读取文件（可能已被删除或失去权限），已停止跟踪', 'Cannot read file; tracking stopped'));
      } finally {
        busy = false;
      }
    };

    void tick();
    const timer = window.setInterval(() => void tick(), TAIL_INTERVAL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [following, handle, jumpToStreamLine]);

  const toggleFollow = () => {
    if (!handle) {
      onNotify(
        pick(
          '跟踪需要文件句柄：请用「打开文件」或在 Chrome / Edge 中拖入文件',
          'Tracking needs a file handle: use Open File or drag into Chrome / Edge',
        ),
      );
      return;
    }
    if (!following && !streamingMode && dirty) {
      onNotify(pick('请先保存修改再开启跟踪', 'Save your edits before tracking'));
      return;
    }
    setFollowing((v) => !v);
    sfx.tap();
    if (!following) {
      onNotify(pick('已开启跟踪：文件有新内容时自动追加并滚到末尾', 'Tracking on: new lines append automatically'));
      if (streamingMode) jumpToStreamLine(lineIndex.totalLines, undefined, false);
    }
  };

  // 截取当前流式视窗前后 200 行另存为
  const handleExportStreamWindow = async () => {
    try {
      const lines = await readIndexedLines(srcFile, lineIndex, topLine, 200, encoding);
      const snippet = lines.map((l) => l.text).join('\n');
      const blob = new Blob([snippet], { type: 'text/plain;charset=utf-8' });
      const base = filename.replace(/\.[^.]+$/, '');
      await saveBlobInPlaceOrAs({
        blob,
        filename: `${base}_L${topLine}-L${topLine + lines.length - 1}.txt`,
        forceSaveAs: true,
      });
      sfx.success();
      onNotify(pick(`已导出第 ${topLine} 起共 ${lines.length} 行片段`, `Exported ${lines.length} lines`));
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        onNotify(err instanceof Error ? err.message : pick('导出失败', 'Export failed'));
      }
    }
  };

  // ---- 保存逻辑（支持 Ctrl+S 原位覆盖写入硬盘原文件） ----
  const handleSave = useCallback(
    async (forceSaveAs = false, quiet = false) => {
      if (streamingMode) {
        if (quiet) return;
        await handleExportStreamWindow();
        return;
      }
      setSaving(true);
      try {
        const mime =
          kind === 'json'
            ? 'application/json'
            : kind === 'svg'
              ? 'image/svg+xml'
              : kind === 'csv'
                ? 'text/csv'
                : 'text/plain';
        const savedText = text;
        const body = fmt.eol === '\r\n' ? savedText.replace(/\n/g, '\r\n') : savedText;
        // 按选定编码、BOM 写回，GBK / UTF-16 文件不会被悄悄改成 UTF-8
        const bytes = encodeText(body, encoding, fmt.bom);
        const blob = new Blob([bytes], { type: `${mime};charset=${encoding}` });
        const result = await saveBlobInPlaceOrAs({ blob, filename, handle, forceSaveAs });
        const nextFile = new File([blob], result.filename, { type: mime, lastModified: Date.now() });
        noReloadFileRef.current = nextFile;
        // 保存期间又有输入时保持「未保存」状态
        const stillDirty = textRef.current !== savedText;
        // 磁盘上现在就是 savedText
        cleanTextRef.current = savedText;
        formatDirtyRef.current = false;
        dirtyRef.current = stillDirty;
        setDirty(stillDirty);
        if (!stillDirty) readerSession.staleDrafts.delete(tabId);
        onSaved(result.handle, result.filename, nextFile);
        onDirtyChange(stillDirty);
        if (quiet) {
          setAutoSaveInfo({ at: Date.now(), blocked: null });
          return;
        }
        setAutoSaveInfo((prev) => ({ ...prev, blocked: null }));
        sfx.success();
        onNotify(
          result.savedInPlace
            ? pick(`已原位保存：${result.filename}`, `Saved in place: ${result.filename}`)
            : pick(`已保存到：${result.filename}`, `Saved as: ${result.filename}`),
        );
      } catch (err) {
        if (quiet) {
          const msg = err instanceof Error ? err.message : pick('自动保存失败', 'Autosave failed');
          setAutoSaveInfo({ at: null, blocked: msg });
          onNotify(pick(`自动保存失败，已暂停：${msg}`, `Autosave paused: ${msg}`));
        } else if ((err as { name?: string })?.name !== 'AbortError') {
          sfx.guard();
          onNotify(err instanceof Error ? err.message : pick('保存失败', 'Save failed'));
        }
      } finally {
        setSaving(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [encoding, filename, fmt, handle, kind, onDirtyChange, onNotify, onSaved, pick, streamingMode, tabId, text],
  );

  // 自动保存：只对有磁盘句柄、已获得写权限的文件；停止输入 1.5 秒后原位写回
  const canAutoSave = autoSave && !!handle && !!handle.createWritable && !streamingMode;
  useEffect(() => {
    if (!canAutoSave || !dirty || saving || autoSaveInfo.blocked || !handle) return;
    const t = window.setTimeout(() => {
      void (async () => {
        // 定时器里不能弹权限确认（没有用户手势），没有写权限就提示先手动保存一次
        const perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
        if (perm !== 'granted') {
          setAutoSaveInfo({
            at: null,
            blocked: pick('需要写入权限：请先按一次 Ctrl+S 并允许', 'Needs write permission: press Ctrl+S once'),
          });
          return;
        }
        await handleSave(false, true);
      })();
    }, 1500);
    return () => window.clearTimeout(t);
  }, [autoSaveInfo.blocked, canAutoSave, dirty, handle, handleSave, pick, saving]);

  useEffect(() => {
    saveActionRef.current = handleSave;
    return () => {
      if (saveActionRef.current === handleSave) saveActionRef.current = null;
    };
  }, [handleSave, saveActionRef]);

  // Ctrl+F：编辑器内由 CodeMirror 自己处理（已 preventDefault）；焦点在别处时打开对应的查找
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (streamingModeRef.current) {
          setFindOpen(true);
          window.setTimeout(() => streamFindInputRef.current?.focus(), 0);
        } else {
          editorRef.current?.openSearch();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleEditorChange = useCallback(
    (next: string, external: boolean) => {
      setText(next);
      if (!external) syncDirtyWith(next);
      // 日志跟踪追加的是磁盘新内容：没有未保存修改时，干净基线跟着更新
      else cleanTextRef.current = dirtyRef.current ? null : next;
    },
    [syncDirtyWith],
  );

  const handleLineOp = (op: LineOpId, label: string) => {
    setLineOpsOpen(false);
    const res = editorRef.current?.applyLineOp(op);
    if (!res) {
      onNotify(pick(`「${label}」：没有需要改动的行`, `${label}: nothing changed`));
      return;
    }
    sfx.tap();
    onNotify(
      res.before === res.after
        ? pick(`「${label}」完成（${res.after.toLocaleString()} 行）`, `${label}: ${res.after} lines`)
        : pick(`「${label}」完成：${res.before.toLocaleString()} 行 → ${res.after.toLocaleString()} 行`, `${label}: ${res.before} → ${res.after} lines`),
    );
  };

  const handleCaseOp = (op: CaseOpId) => {
    setLineOpsOpen(false);
    const n = editorRef.current?.applyCaseOp(op) ?? 0;
    if (n === 0) onNotify(pick('请先选中要转换大小写的文字', 'Select some text first'));
  };

  const handleEditorCommand = (cmd: EditorCommandId) => {
    setLineOpsOpen(false);
    editorRef.current?.runCommand(cmd);
  };

  const updateEditableText = (next: string) => {
    setText(next);
    syncDirtyWith(next);
  };

  // JSON 校验与美化/压缩
  const jsonStatus = useMemo(() => {
    if (kind !== 'json' || streamingMode) return null;
    try {
      JSON.parse(deferredText);
      return { valid: true as const, message: '' };
    } catch (err) {
      return { valid: false as const, message: err instanceof Error ? err.message : 'Invalid JSON' };
    }
  }, [deferredText, kind, streamingMode]);

  const handleFormatJson = (minify: boolean) => {
    try {
      const parsed = JSON.parse(text);
      updateEditableText(JSON.stringify(parsed, null, minify ? 0 : 2));
      sfx.tap();
      onNotify(minify ? pick('已压缩 JSON', 'JSON minified') : pick('已美化格式化 JSON', 'JSON formatted'));
    } catch {
      sfx.guard();
      onNotify(pick('JSON 语法存在错误，无法格式化', 'Fix JSON syntax error first'));
    }
  };

  // CSV 表格解析与单元格更新
  const csvDelimiter = useMemo(() => (kind === 'csv' ? detectCsvDelimiter(text, filename) : ','), [filename, kind, text]);
  const csvRows = useMemo(() => {
    if (kind !== 'csv' || streamingMode || subView !== 'table') return [];
    return parseCsv(text, csvDelimiter);
  }, [csvDelimiter, kind, streamingMode, subView, text]);
  const csvColCount = useMemo(() => csvRows.reduce((m, r) => Math.max(m, r.length), 1), [csvRows]);
  const writeCsv = (rows: string[][]) =>
    updateEditableText(serializeCsv(rows, csvDelimiter) + (text.endsWith('\n') ? '\n' : ''));

  const updateCsvCell = (rIdx: number, cIdx: number, val: string) => {
    writeCsv(
      csvRows.map((r, i) => {
        if (i !== rIdx) return r;
        const copy = [...r];
        while (copy.length <= cIdx) copy.push('');
        copy[cIdx] = val;
        return copy;
      }),
    );
  };
  const addCsvRow = () => writeCsv([...csvRows, Array.from({ length: csvColCount }, () => '')]);
  const addCsvCol = () =>
    writeCsv(csvRows.length === 0 ? [['Column 1']] : csvRows.map((r, i) => [...r, i === 0 ? `Col ${csvColCount + 1}` : '']));
  const deleteCsvRow = (rIdx: number) => writeCsv(csvRows.filter((_, i) => i !== rIdx));

  // 安全 SVG Blob URL（通过 <img> 渲染隔离脚本执行）
  const [svgBlobUrl, setSvgBlobUrl] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== 'svg' || streamingMode) {
      setSvgBlobUrl(null);
      return;
    }
    const url = URL.createObjectURL(new Blob([deferredText], { type: 'image/svg+xml;charset=utf-8' }));
    setSvgBlobUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [deferredText, kind, streamingMode]);

  const lineCountEdit = useMemo(() => {
    if (streamingMode) return lineIndex.totalLines;
    if (!text) return 0;
    let count = 1;
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) count++;
    return count;
  }, [lineIndex.totalLines, streamingMode, text]);

  const indexPct =
    lineIndex.totalBytes > 0 ? Math.min(100, Math.round((lineIndex.indexedBytes / lineIndex.totalBytes) * 100)) : 100;

  // ---- 编码重新解读 / 格式转换 ----
  const handleReinterpret = (next: TextEncodingId) => {
    noReloadFileRef.current = null;
    setEncoding(next);
  };

  const applyConvert = (patch: { encoding?: TextEncodingId; bom?: boolean; eol?: Eol }, label: string) => {
    setConvertOpen(false);
    // 只改变保存时的字节格式，编辑中的文本不变，所以不重新读盘
    noReloadFileRef.current = srcFile;
    if (patch.encoding) setEncoding(patch.encoding);
    setFmt((f) => ({ eol: patch.eol ?? f.eol, bom: patch.bom ?? f.bom }));
    formatDirtyRef.current = true;
    markDirty();
    onNotify(pick(`已转换为 ${label}，保存后生效`, `Converted to ${label}; save to apply`));
  };

  const filterViewActive = filterOpen && filterShowResults && filterResult !== null && filterQuery.trim() !== '';
  const toolBtn = (active: boolean, tone = 'sky') =>
    `inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
      active
        ? tone === 'emerald'
          ? 'border-emerald-400/40 bg-emerald-500/18 text-emerald-100'
          : tone === 'indigo'
            ? 'border-indigo-400/40 bg-indigo-500/20 text-indigo-100'
            : 'border-sky-400/35 bg-sky-500/15 text-sky-200'
        : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
    }`;

  // 编码下拉框与字号调节：平时在工具条上；紧凑模式收进「⋯」菜单，保证顶部只占一行
  const encodingSelect = (
    <select
      value={encoding}
      disabled={!streamingMode && dirty}
      onChange={(e) => handleReinterpret(e.target.value as TextEncodingId)}
      title={
        !streamingMode && dirty
          ? pick('有未保存修改时不能重新解读；要改保存编码请用状态栏「转换」', 'Use "Convert" in the status bar while editing')
          : pick('按此编码重新解读文件（解决中文乱码）', 'Reinterpret file with this encoding')
      }
      className="rounded-lg border border-white/10 bg-black/55 px-2 py-1 font-mono-tabular text-[11px] text-slate-200 outline-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
    >
      <option value="utf-8">UTF-8</option>
      <option value="gb18030">GBK / GB18030</option>
      <option value="utf-16le">UTF-16 LE</option>
    </select>
  );
  const fontSizeCtl = (
    <div className="flex items-center rounded-lg border border-white/10 bg-black/40 text-[11px]">
      <button type="button" onClick={() => setFontSize((s) => Math.max(11, s - 1))} className="px-1.5 py-1 text-slate-300 hover:text-white cursor-pointer">
        A-
      </button>
      <span className="font-mono-tabular px-1 text-[10px] text-slate-400">{fontSize}</span>
      <button type="button" onClick={() => setFontSize((s) => Math.min(22, s + 1))} className="px-1.5 py-1 text-slate-300 hover:text-white cursor-pointer">
        A+
      </button>
    </div>
  );

  return (
    <div
      ref={paneRootRef}
      onScrollCapture={statusOverlay ? scheduleBadgeCheck : undefined}
      className={`relative flex min-h-[420px] flex-1 flex-col gap-2.5 ${statusOverlay ? '[&_.cm-content]:pb-10!' : ''}`}
    >
      {/* 工具条（紧凑模式下搬到顶部细栏） */}
      <ToolbarHost slot={toolbarSlot}>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {!streamingMode && kind === 'markdown' && (
            <div className="flex items-center rounded-lg border border-white/10 bg-black/40 p-0.5 text-[11px]">
              {(
                [
                  { id: 'edit', label: pick('源码', 'Edit'), icon: Code2 },
                  { id: 'split', label: pick('分栏', 'Split'), icon: Columns2 },
                  { id: 'preview', label: pick('阅读', 'Read'), icon: Eye },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSubView(id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                    subView === id ? 'bg-sky-400/20 text-sky-200 font-medium' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          )}

          {!streamingMode && kind === 'csv' && (
            <div className="flex items-center rounded-lg border border-white/10 bg-black/40 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setSubView('table')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                  subView === 'table' ? 'bg-emerald-400/20 text-emerald-200 font-medium' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Table2 className="h-3 w-3" />
                <span>{pick('表格编辑', 'Table')}</span>
              </button>
              <button
                type="button"
                onClick={() => setSubView('edit')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                  subView === 'edit' ? 'bg-emerald-400/20 text-emerald-200 font-medium' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Code2 className="h-3 w-3" />
                <span>{pick('纯文本', 'Raw')}</span>
              </button>
            </div>
          )}

          {!streamingMode && kind === 'svg' && (
            <div className="flex items-center rounded-lg border border-white/10 bg-black/40 p-0.5 text-[11px]">
              {(
                [
                  { id: 'split', label: pick('双栏实时', 'Split') },
                  { id: 'preview', label: pick('矢量预览', 'Preview') },
                  { id: 'edit', label: pick('XML 源码', 'XML') },
                ] as const
              ).map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setSubView(it.id)}
                  className={`rounded-md px-2 py-1 cursor-pointer ${
                    subView === it.id ? 'bg-violet-400/20 text-violet-200 font-medium' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {it.label}
                </button>
              ))}
            </div>
          )}

          {!streamingMode && kind === 'json' && (
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => handleFormatJson(false)} className={toolBtn(false)}>
                <Sparkles className="h-3 w-3 text-sky-300" />
                <span>{pick('美化', 'Format')}</span>
              </button>
              <button type="button" onClick={() => handleFormatJson(true)} className={toolBtn(false)}>
                <Minimize2 className="h-3 w-3 text-indigo-300" />
                <span>{pick('压缩', 'Minify')}</span>
              </button>
            </div>
          )}

          {/* 编码：按另一种编码重新解读（解决乱码）。有修改时请用状态栏「转换」 */}
          {!toolbarSlot && encodingSelect}

          <button type="button" onClick={() => setWordWrap((v) => !v)} title={pick('自动换行', 'Word wrap')} className={toolBtn(wordWrap)}>
            <WrapText className="h-3 w-3" />
          </button>

          {!streamingMode && (
            <button
              type="button"
              onClick={() => setShowWhitespace((v) => !v)}
              title={pick('显示空格 / Tab', 'Show whitespace')}
              className={toolBtn(showWhitespace)}
            >
              <Pilcrow className="h-3 w-3" />
            </button>
          )}

          {!streamingMode && subView !== 'preview' && !(kind === 'csv' && subView === 'table') && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setLineOpsOpen((v) => !v)}
                title={pick('排序 / 去重 / 删空行 / 大小写 等（作用于选中的行，未选中则全文）', 'Line operations')}
                className={toolBtn(lineOpsOpen)}
              >
                <ListOrdered className="h-3 w-3" />
                <span>{pick('行操作', 'Lines')}</span>
                <ChevronDown className="h-3 w-3" />
              </button>
              {lineOpsOpen && (
                <div
                  data-line-ops-menu=""
                  className="absolute left-0 top-8 z-40 w-64 rounded-xl border border-white/12 bg-[#0a0f1f]/98 p-1.5 text-[11px] text-slate-200 shadow-2xl backdrop-blur-xl"
                >
                  <div className="px-2.5 pb-1 pt-0.5 text-[10px] text-slate-500">
                    {pick('作用于选中的行；没有选中时作用于全文。可 Ctrl+Z 撤销', 'Applies to selected lines, or the whole file. Ctrl+Z to undo')}
                  </div>
                  {LINE_OP_MENU.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => handleLineOp(it.id, pick(it.zh, it.en))}
                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left hover:bg-sky-500/15 cursor-pointer"
                    >
                      {pick(it.zh, it.en)}
                    </button>
                  ))}
                  <div className="my-1 border-t border-white/8" />
                  {CASE_OP_MENU.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => handleCaseOp(it.id)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-sky-500/15 cursor-pointer"
                    >
                      <span>{pick(it.zh, it.en)}</span>
                      {it.keys && <span className="font-mono-tabular text-[10px] text-slate-500">{it.keys}</span>}
                    </button>
                  ))}
                  <div className="my-1 border-t border-white/8" />
                  {(
                    [
                      { id: 'duplicateLine', zh: '复制当前行', en: 'Duplicate line', keys: 'Shift+Alt+↓' },
                      { id: 'deleteLine', zh: '删除当前行', en: 'Delete line', keys: 'Ctrl+Shift+K' },
                      { id: 'moveLineUp', zh: '上移当前行', en: 'Move line up', keys: 'Alt+↑' },
                      { id: 'moveLineDown', zh: '下移当前行', en: 'Move line down', keys: 'Alt+↓' },
                      { id: 'toggleComment', zh: '注释 / 取消注释', en: 'Toggle comment', keys: 'Ctrl+/' },
                    ] as Array<{ id: EditorCommandId; zh: string; en: string; keys: string }>
                  ).map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => handleEditorCommand(it.id)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-sky-500/15 cursor-pointer"
                    >
                      <span>{pick(it.zh, it.en)}</span>
                      <span className="font-mono-tabular text-[10px] text-slate-500">{it.keys}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!toolbarSlot && fontSizeCtl}
          {toolbarSlot && (
            <div className="relative">
              <button
                type="button"
                data-more-menu-button=""
                onClick={() => setMoreOpen((v) => !v)}
                title={pick('更多：编码、字号', 'More: encoding, font size')}
                className={toolBtn(moreOpen)}
              >
                <MoreHorizontal className="h-3 w-3" />
              </button>
              {moreOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMoreOpen(false)} />
                  <div
                    data-more-menu=""
                    className="absolute left-0 top-8 z-40 flex w-56 flex-col gap-2 rounded-xl border border-white/12 bg-[#0a0f1f]/98 p-2.5 text-[11px] text-slate-300 shadow-2xl backdrop-blur-xl"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span>{pick('编码', 'Encoding')}</span>
                      {encodingSelect}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>{pick('字号', 'Font size')}</span>
                      {fontSizeCtl}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (streamingMode) {
                setFindOpen((v) => !v);
                window.setTimeout(() => streamFindInputRef.current?.focus(), 0);
              } else {
                setFilterShowResults(false);
                editorRef.current?.openSearch();
              }
            }}
            title={streamingMode ? undefined : pick('Ctrl+F 查找 · 支持正则 / 区分大小写 / 全词 / 替换', 'Ctrl+F find with regex & replace')}
            className={toolBtn(streamingMode && findOpen, 'indigo')}
          >
            <Search className="h-3 w-3" />
            <span>{streamingMode ? pick('流式全文搜', 'Stream Find') : pick('查找/替换', 'Find')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (filterOpen) {
                closeFilter();
              } else {
                setFilterOpen(true);
                setFilterShowResults(true);
                window.setTimeout(() => filterInputRef.current?.focus(), 0);
              }
            }}
            title={pick('只显示包含关键词的行（可正则、反选），可复制 / 导出结果', 'Show only matching lines')}
            className={toolBtn(filterOpen, 'emerald')}
          >
            <ListFilter className="h-3 w-3" />
            <span>{pick('过滤行', 'Filter')}</span>
          </button>

          <button
            type="button"
            onClick={toggleFollow}
            title={
              handle
                ? pick('跟踪文件变化（类似 tail -f）：日志写入新内容时自动追加并滚到末尾', 'Follow file changes like tail -f')
                : pick('需要用「打开文件」或在 Chrome / Edge 中拖入文件才能跟踪', 'Needs a file handle (Open File / drag in Chrome / Edge)')
            }
            className={`${toolBtn(following, 'emerald')} ${handle ? '' : 'opacity-50'}`}
          >
            <Activity className={`h-3 w-3 ${following ? 'animate-pulse text-emerald-300' : ''}`} />
            <span>{following ? pick('跟踪中', 'Following') : pick('跟踪', 'Follow')}</span>
          </button>

          {streamingMode && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/12 px-2.5 py-0.5 font-mono-tabular text-[10px] text-emerald-200">
                {!lineIndex.complete && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
                <span>
                  {lineIndex.complete
                    ? pick(`流式秒开 · ${lineIndex.totalLines.toLocaleString()} 行`, `Streaming · ${lineIndex.totalLines.toLocaleString()} lines`)
                    : pick(`分片建索引 ${indexPct}%`, `Indexing ${indexPct}%`)}
                </span>
              </span>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = Number(jumpInput);
                  if (Number.isFinite(n) && n >= 1) jumpToStreamLine(n);
                }}
                className="flex items-center gap-1"
              >
                <input
                  value={jumpInput}
                  onChange={(e) => setJumpInput(e.target.value)}
                  placeholder={pick('跳行号…', 'Line #')}
                  className="font-mono-tabular w-20 rounded-lg border border-white/10 bg-black/50 px-2 py-1 text-[11px] text-white placeholder-slate-500 outline-none focus:border-sky-400/50"
                />
              </form>
              {file.size <= MAX_EDITABLE_BYTES && (
                <button
                  type="button"
                  onClick={() => {
                    setFollowing(false);
                    closeFilter();
                    noReloadFileRef.current = null;
                    setStreamingMode(false);
                  }}
                  className="rounded-lg border border-amber-400/30 bg-amber-500/12 px-2 py-1 text-[11px] text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                >
                  {pick('切入编辑模式', 'Enable Edit')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* 右侧保存 & 导出操作 */}
        <div className="flex flex-wrap items-center gap-1.5">
          {!streamingMode && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (!navigator.clipboard) {
                    onNotify(pick('当前环境不支持剪贴板（需 HTTPS）', 'Clipboard unavailable (needs HTTPS)'));
                    return;
                  }
                  navigator.clipboard.writeText(text).then(
                    () => {
                      sfx.success();
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1500);
                    },
                    () => onNotify(pick('复制失败，文本可能过大或未授权', 'Copy failed')),
                  );
                }}
                title={pick('复制全文', 'Copy all')}
                className={toolBtn(false)}
              >
                {copied ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? pick('已复制', 'Copied') : pick('复制', 'Copy')}</span>
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave(false)}
                data-keep-label=""
                title={handle ? pick('Ctrl+S 直接原位覆盖写回硬盘原文件', 'Ctrl+S Save directly to disk') : pick('Ctrl+S 保存文件', 'Ctrl+S Save file')}
                className={`press-tactile inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-semibold cursor-pointer ${
                  dirty
                    ? 'bg-gradient-to-r from-emerald-200 via-white to-sky-200 text-[#05060B] shadow-[0_0_16px_rgba(52,211,153,0.35)]'
                    : 'border border-white/12 bg-white/8 text-slate-200 hover:bg-white/15'
                }`}
              >
                <Save className="h-3 w-3" />
                <span>
                  {saving
                    ? pick('保存中…', 'Saving…')
                    : toolbarSlot
                      ? pick('保存', 'Save')
                      : handle
                        ? pick('原位保存 (Ctrl+S)', 'Save (Ctrl+S)')
                        : pick('保存 (Ctrl+S)', 'Save (Ctrl+S)')}
                </span>
              </button>

              <button type="button" disabled={saving} onClick={() => void handleSave(true)} title={pick('另存为…', 'Save As…')} className={toolBtn(false)}>
                <FileDown className="h-3 w-3" />
                <span>{pick('另存为', 'Save As')}</span>
              </button>
            </>
          )}

          {streamingMode && (
            <button
              type="button"
              onClick={() => void handleExportStreamWindow()}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/12 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-sky-500/20 cursor-pointer"
            >
              <Download className="h-3 w-3" />
              <span>{pick('截取当前 200 行另存', 'Export 200 Lines')}</span>
            </button>
          )}
        </div>
      </div>
      </ToolbarHost>

      {/* 行过滤栏 */}
      {filterOpen && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-400/25 bg-[#07110d]/95 px-3 py-2 text-xs">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setFilterShowResults(true);
              if (streamingMode) void runStreamFilter();
            }}
            className="flex min-w-[220px] flex-1 items-center gap-1.5 rounded-lg border border-white/10 bg-black/50 px-2.5 py-1"
          >
            <ListFilter className="h-3.5 w-3.5 text-emerald-300" />
            <input
              ref={filterInputRef}
              value={filterQuery}
              onChange={(e) => {
                setFilterQuery(e.target.value);
                setFilterShowResults(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  closeFilter();
                }
              }}
              placeholder={
                streamingMode
                  ? pick('过滤行：输入关键词或正则，回车扫描全文件（如 ERROR|WARN）', 'Filter lines, Enter to scan')
                  : pick('过滤行：输入关键词或正则，实时显示匹配行（如 ERROR|WARN）', 'Filter lines (live)')
              }
              className="w-full bg-transparent text-xs text-white outline-none placeholder-slate-500"
            />
          </form>
          {(
            [
              { on: filterRegex, set: setFilterRegex, label: '.*', title: pick('正则表达式', 'Regular expression') },
              { on: filterCase, set: setFilterCase, label: 'Aa', title: pick('区分大小写', 'Match case') },
              { on: filterInvert, set: setFilterInvert, label: pick('反选', 'Invert'), title: pick('只保留「不匹配」的行（如排除 DEBUG）', 'Keep non-matching lines') },
            ] as const
          ).map((opt) => (
            <button
              key={opt.label}
              type="button"
              title={opt.title}
              onClick={() => opt.set((v: boolean) => !v)}
              className={`rounded-md border px-2 py-1 font-mono-tabular text-[11px] cursor-pointer ${
                opt.on ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-100' : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
          {streamingMode && (
            <button
              type="button"
              disabled={filterRunning}
              onClick={() => {
                setFilterShowResults(true);
                void runStreamFilter();
              }}
              className="rounded-lg border border-emerald-300/40 bg-emerald-400/20 px-3 py-1 text-[11px] font-medium text-emerald-50 cursor-pointer disabled:opacity-60"
            >
              {filterRunning ? `${filterPct}%` : pick('扫描', 'Scan')}
            </button>
          )}
          {filterRunning && (
            <button
              type="button"
              onClick={() => filterAbortRef.current?.abort()}
              className="rounded-lg border border-rose-400/30 bg-rose-500/15 px-2.5 py-1 text-[11px] text-rose-200 cursor-pointer"
            >
              {pick('停止', 'Stop')}
            </button>
          )}
          <span className="font-mono-tabular text-[11px] text-emerald-200/90">
            {filterError
              ? pick(`正则错误：${filterError}`, `RegExp error: ${filterError}`)
              : filterResult
                ? pick(
                    `${filterResult.lines.length.toLocaleString()}${filterResult.truncated ? '+' : ''} 行${
                      filterTotalLines ? ` / 共 ${filterTotalLines.toLocaleString()} 行` : ''
                    }`,
                    `${filterResult.lines.length.toLocaleString()}${filterResult.truncated ? '+' : ''} lines`,
                  )
                : ''}
          </span>
          {filterResult && !filterShowResults && (
            <button type="button" onClick={() => setFilterShowResults(true)} className={toolBtn(false)}>
              {pick('回到过滤结果', 'Back to results')}
            </button>
          )}
          <button type="button" disabled={!filterResult?.lines.length} onClick={handleCopyFiltered} className={`${toolBtn(false)} disabled:opacity-40`}>
            <Copy className="h-3 w-3" />
            <span>{pick('复制结果', 'Copy')}</span>
          </button>
          <button
            type="button"
            disabled={!filterResult?.lines.length}
            onClick={() => void handleExportFiltered()}
            className={`${toolBtn(false)} disabled:opacity-40`}
          >
            <FileDown className="h-3 w-3" />
            <span>{pick('导出', 'Export')}</span>
          </button>
          <button type="button" onClick={closeFilter} className="ml-auto rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 流式大文件搜索栏 */}
      {findOpen && streamingMode && (
        <div className="space-y-2 rounded-xl border border-sky-400/25 bg-[#080d1c]/95 p-3 text-xs">
          <form onSubmit={(e) => void handleStreamSearch(e)} className="flex flex-wrap items-center gap-2">
            <div className="flex flex-1 min-w-[200px] items-center gap-1.5 rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5">
              <Search className="h-3.5 w-3.5 text-sky-300" />
              <input
                ref={streamFindInputRef}
                value={streamQuery}
                onChange={(e) => setStreamQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setFindOpen(false);
                  }
                }}
                placeholder={pick('输入关键词，4MB 分块流式扫描全文件（如 RunAlarm / STOPLESS_TARGET_EOF）…', 'Stream search across full file…')}
                className="w-full bg-transparent text-xs text-white outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={streamSearching}
              className="rounded-lg bg-sky-400/20 border border-sky-300/40 px-3 py-1.5 text-xs font-medium text-sky-100 hover:bg-sky-400/30 cursor-pointer"
            >
              {streamSearching ? `${streamSearchPct}%` : pick('全文件流式搜索', 'Search All')}
            </button>
            {streamSearching && (
              <button
                type="button"
                onClick={() => streamSearchAbortRef.current?.abort()}
                className="rounded-lg border border-rose-400/30 bg-rose-500/15 px-2.5 py-1.5 text-xs text-rose-200 cursor-pointer"
              >
                {pick('停止', 'Stop')}
              </button>
            )}
            <button type="button" onClick={() => setFindOpen(false)} className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer">
              <X className="h-3.5 w-3.5" />
            </button>
          </form>

          {streamHits.length > 0 && (
            <div className="max-h-36 overflow-y-auto space-y-1 border-t border-white/8 pt-2">
              <div className="font-mono-tabular text-[10px] text-slate-400">
                {pick(`命中 ${streamHits.length} 处（点击行号直跳）`, `${streamHits.length} hits (click to jump)`)}
              </div>
              {streamHits.slice(0, 80).map((hit, idx) => (
                <button
                  key={`${hit.lineNo}-${idx}`}
                  type="button"
                  onClick={() => jumpToStreamLine(hit.lineNo)}
                  className="flex w-full items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1 text-left hover:bg-sky-500/15 cursor-pointer"
                >
                  <span className="font-mono-tabular shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-200">
                    L{hit.lineNo.toLocaleString()}
                  </span>
                  <span className="truncate font-mono-tabular text-[11px] text-slate-300">{hit.preview}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {jsonStatus && !jsonStatus.valid && (
        <div className="rounded-xl border border-rose-400/35 bg-rose-500/12 px-3 py-1.5 font-mono-tabular text-[11px] text-rose-200">
          JSON SyntaxError: {jsonStatus.message}
        </div>
      )}

      {/* 过滤结果视图（原视图保持挂载，只是隐藏，撤销历史与滚动位置不丢） */}
      {filterViewActive && filterResult && (
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-emerald-400/20 bg-[#04060d]">
          {filterResult.lines.length === 0 ? (
            <div className={`flex ${EDITOR_HEIGHT} items-center justify-center text-xs text-slate-500`}>
              {filterRunning ? pick('扫描中…', 'Scanning…') : pick('没有匹配的行', 'No matching lines')}
            </div>
          ) : (
            <LineFilterView
              lines={filterResult.lines}
              highlight={filterHighlight}
              fontSize={fontSize}
              onPick={handlePickFilteredLine}
              className={`${EDITOR_HEIGHT} w-full py-1`}
            />
          )}
          {filterResult.truncated && (
            <div className="absolute bottom-2 right-3 rounded-lg border border-amber-400/30 bg-amber-500/15 px-2 py-1 text-[10px] text-amber-100">
              {pick(`只保留前 ${MAX_FILTER_LINES.toLocaleString()} 行，请缩小过滤条件`, `Capped at ${MAX_FILTER_LINES.toLocaleString()} lines`)}
            </div>
          )}
        </div>
      )}

      {/* 主内容区域 */}
      <div className={filterViewActive ? 'hidden' : 'contents'}>
        {streamingMode ? (
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-white/10 bg-[#04060d]">
            <div ref={streamViewportRef} onScroll={handleStreamScroll} className={`${EDITOR_HEIGHT} w-full overflow-y-auto overflow-x-auto`}>
              <div style={{ height: virtualHeight, position: 'relative' }}>
                <div className="sticky top-0 left-0 right-0 py-1" style={{ fontSize: `${fontSize}px`, lineHeight: `${ROW_HEIGHT}px` }}>
                  {visibleLines.map((ln) => {
                    const isHl = highlightLine === ln.lineNo;
                    return (
                      <div
                        key={ln.lineNo}
                        className={`flex items-start px-3 font-mono-tabular ${
                          isHl ? 'bg-sky-500/20 text-white' : `hover:bg-white/[0.03] ${logLevelClass(ln.text)}`
                        }`}
                        style={{ minHeight: ROW_HEIGHT }}
                      >
                        <span className="mr-4 w-16 shrink-0 select-none text-right text-[11px] text-slate-500">
                          {ln.lineNo.toLocaleString()}
                        </span>
                        <span className={wordWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}>{ln.text || ' '}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : loadingFull ? (
          <div className="flex min-h-[240px] flex-1 items-center justify-center rounded-2xl border border-white/10 bg-[#04060d] text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-300" />
            {pick('正在解码本地文本…', 'Decoding local file…')}
          </div>
        ) : kind === 'csv' && subView === 'table' ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden rounded-2xl border border-white/10 bg-[#04060d] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={addCsvRow}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/12 px-2.5 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>{pick('新增行', 'Add Row')}</span>
                </button>
                <button
                  type="button"
                  onClick={addCsvCol}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/12 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-sky-500/20 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>{pick('新增列', 'Add Col')}</span>
                </button>
              </div>
              <input
                value={csvFilter}
                onChange={(e) => setCsvFilter(e.target.value)}
                placeholder={pick('按关键字筛选表格行…', 'Filter table rows…')}
                className="w-48 rounded-lg border border-white/10 bg-black/50 px-2.5 py-1 text-xs text-white placeholder-slate-500 outline-none"
              />
            </div>
            {csvRows.length > CSV_MAX_ROWS && (
              <div className="rounded-lg border border-amber-400/25 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-100">
                {pick(
                  `共 ${csvRows.length.toLocaleString()} 行，表格只显示前 ${CSV_MAX_ROWS} 行（数据完整保留）；用右上角筛选定位，或切到「纯文本」查看全部`,
                  `${csvRows.length.toLocaleString()} rows; table shows first ${CSV_MAX_ROWS} (data intact). Filter or switch to Raw`,
                )}
              </div>
            )}
            <div className="min-h-[200px] flex-1 overflow-auto rounded-xl border border-white/8">
              <table className="w-full border-collapse text-left text-xs">
                <tbody>
                  {csvRows
                    .map((r, idx) => ({ r, idx }))
                    .filter(
                      ({ r, idx }) =>
                        idx === 0 || !csvFilter.trim() || r.some((c) => c.toLowerCase().includes(csvFilter.trim().toLowerCase())),
                    )
                    .slice(0, CSV_MAX_ROWS)
                    .map(({ r, idx }) => (
                      <tr
                        key={idx}
                        className={
                          idx === 0 ? 'sticky top-0 z-10 bg-[#0d1426] font-semibold text-sky-200' : 'border-t border-white/6 hover:bg-white/[0.025]'
                        }
                      >
                        <td className="w-10 select-none border-r border-white/8 px-2 py-1 text-center font-mono-tabular text-[10px] text-slate-500">
                          {idx + 1}
                        </td>
                        {Array.from({ length: csvColCount }).map((_, cIdx) => (
                          <td key={cIdx} className="min-w-[120px] border-r border-white/6 p-0">
                            <input
                              value={r[cIdx] ?? ''}
                              onChange={(e) => updateCsvCell(idx, cIdx, e.target.value)}
                              className="w-full bg-transparent px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:bg-sky-500/15"
                            />
                          </td>
                        ))}
                        <td className="w-9 px-1 text-center">
                          <button
                            type="button"
                            onClick={() => deleteCsvRow(idx)}
                            title={pick('删除此行', 'Delete row')}
                            className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div
            className={`grid min-h-0 flex-1 auto-rows-[minmax(240px,1fr)] gap-3 ${
              subView === 'split' && (kind === 'markdown' || kind === 'svg') ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {subView !== 'preview' && (
              <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#04060d]">
                <React.Suspense
                  fallback={
                    <div className={`flex ${EDITOR_HEIGHT} items-center justify-center text-xs text-slate-500`}>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-300" />
                      {pick('正在载入编辑器…', 'Loading editor…')}
                    </div>
                  }
                >
                <CodeEditor
                  ref={editorRef}
                  value={text}
                  onChange={handleEditorChange}
                  onCursor={(c) => {
                    setCursor(c);
                    if (statusOverlay) scheduleBadgeCheck();
                  }}
                  language={langKey}
                  wordWrap={wordWrap}
                  fontSize={fontSize}
                  showWhitespace={showWhitespace}
                  zh={locale === 'zh'}
                  initialLine={pendingGotoRef.current ?? undefined}
                  onUnhandledEscape={onEditorEscape}
                  className={`${EDITOR_HEIGHT} w-full overflow-hidden`}
                />
                </React.Suspense>
              </div>
            )}

            {(subView === 'split' || subView === 'preview') && kind === 'markdown' && (
              <div className={`${EDITOR_HEIGHT} overflow-y-auto rounded-2xl border border-white/10 bg-[#070b16]/90 p-5`}>
                {deferredText.length > PREVIEW_MAX_CHARS && !previewFull && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
                    <span>
                      {pick(
                        `文档较大（${Math.round(deferredText.length / 1000).toLocaleString()}K 字符），预览只渲染前 ${PREVIEW_MAX_CHARS / 1000}K 字符，避免页面卡死`,
                        `Large document: previewing first ${PREVIEW_MAX_CHARS / 1000}K chars only`,
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewFull(true)}
                      className="rounded-lg border border-amber-300/40 bg-amber-400/20 px-2.5 py-1 text-amber-50 cursor-pointer"
                    >
                      {pick('渲染全文（可能较慢）', 'Render all (slow)')}
                    </button>
                  </div>
                )}
                <MarkdownRenderer
                  markdown={previewFull ? deferredText : deferredText.slice(0, PREVIEW_MAX_CHARS)}
                  onCopyCode={() => onNotify(pick('代码片段已复制', 'Code copied'))}
                />
              </div>
            )}

            {(subView === 'split' || subView === 'preview') && kind === 'svg' && (
              <div
                className={`flex ${EDITOR_HEIGHT} items-center justify-center overflow-auto rounded-2xl border border-white/10 p-6`}
                style={{
                  backgroundImage:
                    'linear-gradient(45deg, rgba(255,255,255,0.05) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.05) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.05) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.05) 75%)',
                  backgroundSize: '20px 20px',
                  backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
                  backgroundColor: '#050811',
                }}
              >
                {svgBlobUrl ? (
                  <img src={svgBlobUrl} alt={filename} className="max-h-full max-w-full object-contain drop-shadow-[0_12px_36px_rgba(0,0,0,0.65)]" />
                ) : (
                  <span className="text-xs text-slate-500">SVG Preview</span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 底部状态条（紧凑模式下是编辑区右下角的半透明角标） */}
      <div
        ref={statusRef}
        data-status-bar={statusOverlay ? 'overlay' : 'bar'}
        data-ghost={statusOverlay && badgeGhost ? '' : undefined}
        className={
          statusOverlay ? `${STATUS_OVERLAY_CLASS} ${badgeGhost ? 'pointer-events-none opacity-10!' : ''}` : STATUS_BAR_CLASS
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <span>{formatBytes(srcFile.size)}</span>
          <span>{lineCountEdit.toLocaleString()} {pick('行', 'lines')}</span>
          {!streamingMode && cursor && (
            <span className="text-slate-400">
              {pick(`行 ${cursor.line}，列 ${cursor.col}`, `Ln ${cursor.line}, Col ${cursor.col}`)}
              {cursor.selChars > 0 ? pick(`（已选 ${cursor.selChars} 字）`, ` (${cursor.selChars} selected)`) : ''}
              {cursor.selections > 1 ? pick(` · ${cursor.selections} 个光标`, ` · ${cursor.selections} cursors`) : ''}
            </span>
          )}
          <span>
            {encoding.toUpperCase()}
            {!streamingMode && fmt.bom ? ' BOM' : ''}
          </span>
          {!streamingMode && <span>{fmt.eol === '\r\n' ? 'CRLF' : 'LF'}</span>}
          {!streamingMode && <span>{LANGUAGE_LABEL[langKey]}</span>}
          {streamingMode && (
            <span className="text-sky-300/90">{pick(`当前视窗 L${topLine.toLocaleString()}`, `Viewport L${topLine.toLocaleString()}`)}</span>
          )}
          {!streamingMode && (
            <button
              type="button"
              onClick={() => setConvertOpen((v) => !v)}
              title={pick('转换保存时的编码 / BOM / 换行符（Notepad++「编码 → 转为…」）', 'Convert encoding / EOL on save')}
              className="inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-slate-300 hover:text-white cursor-pointer"
            >
              {pick('转换', 'Convert')}
              <ChevronDown className="h-3 w-3" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {autoSave && !streamingMode && (
            <span data-autosave-status="" className={autoSaveInfo.blocked ? 'text-amber-300' : 'text-sky-300/90'}>
              {!handle
                ? pick('自动保存：此文件没有磁盘句柄，不会自动保存', 'Autosave: no disk handle')
                : autoSaveInfo.blocked
                  ? pick(`自动保存已暂停：${autoSaveInfo.blocked}`, `Autosave paused: ${autoSaveInfo.blocked}`)
                  : autoSaveInfo.at
                    ? pick(
                        `已自动保存 ${new Date(autoSaveInfo.at).toLocaleTimeString()}`,
                        `Autosaved ${new Date(autoSaveInfo.at).toLocaleTimeString()}`,
                      )
                    : pick('自动保存已开启', 'Autosave on')}
            </span>
          )}
          {statusOverlay ? null : handle ? (
            <span className="text-emerald-300/90">{pick('已绑定本地磁盘句柄（Ctrl+S 原位保存）', 'Disk handle linked (Ctrl+S saves in place)')}</span>
          ) : (
            <span>{pick('内存模式（保存将弹出另存为或下载）', 'Memory mode (Save As / Download)')}</span>
          )}
        </div>

        {convertOpen && !streamingMode && (
          <div className="absolute bottom-6 left-1 z-30 w-56 rounded-xl border border-white/12 bg-[#0a0f1f]/98 p-1.5 text-[11px] text-slate-200 shadow-2xl backdrop-blur-xl">
            {(
              [
                { label: 'UTF-8', patch: { encoding: 'utf-8', bom: false } },
                { label: 'UTF-8 BOM', patch: { encoding: 'utf-8', bom: true } },
                { label: 'GBK / GB18030', patch: { encoding: 'gb18030', bom: false } },
                { label: 'UTF-16 LE BOM', patch: { encoding: 'utf-16le', bom: true } },
                { label: pick('换行 CRLF（Windows）', 'CRLF (Windows)'), patch: { eol: '\r\n' } },
                { label: pick('换行 LF（Unix）', 'LF (Unix)'), patch: { eol: '\n' } },
              ] as Array<{ label: string; patch: { encoding?: TextEncodingId; bom?: boolean; eol?: Eol } }>
            ).map((opt, i) => {
              const active =
                (opt.patch.encoding !== undefined && opt.patch.encoding === encoding && opt.patch.bom === fmt.bom) ||
                (opt.patch.eol !== undefined && opt.patch.eol === fmt.eol);
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => applyConvert(opt.patch, opt.label)}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left hover:bg-sky-500/15 cursor-pointer ${
                    i === 4 ? 'mt-1 border-t border-white/8 pt-2' : ''
                  }`}
                >
                  <span>{pick('转为 ', 'To ')}{opt.label}</span>
                  {active && <Check className="h-3 w-3 text-emerald-300" />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
