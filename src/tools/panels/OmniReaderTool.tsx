import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  Maximize2,
  Minimize2,
  Code2,
  FileCode2,
  FileSearch,
  FileSpreadsheet,
  GitCompare,
  History,
  Loader2,
  SaveAll,
  Trash2,
  FileText,
  FolderOpen,
  HardDrive,
  HelpCircle,
  Image as ImageIcon,
  Plus,
  Sparkles,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import { useWorkbenchChrome } from '../../components/workbenchChrome';
import { sfx } from '../../utils/sfx';
import {
  createDemoLargeLogFile,
  createDemoMarkdownFile,
  detectFileKind,
  formatBytes,
  isReadableFileName,
  STREAM_THRESHOLD_BYTES,
  type ReaderFileKind,
} from '../reader/fileEngine';
import { ImageEditorPane, type ImageGalleryThumb } from '../reader/ImageEditorPane';
import { FindInFilesPanel, type FindHitSource } from '../reader/FindInFilesPanel';
import { LargeTextPane } from '../reader/LargeTextPane';
import { terminateOcrWorker } from '../reader/ocrEngine';
import {
  isFileSystemPickerSupported,
  isPwaFileHandlingSupported,
  subscribeLaunchedFiles,
  type ReaderFileHandle,
} from '../reader/launchBridge';
import { findMatchingFileIndex, isSameFileHandle } from '../reader/tabDedup';
import {
  ensureReaderUnloadGuard,
  hasUnsavedReaderTabs,
  isTextDraft,
  loadPersistedSession,
  readerSession,
  schedulePersist,
  setDraft,
  addRecentFiles,
  clearRecentFiles,
  loadRecentFiles,
  removeRecentFile,
  type PendingRestoreTab,
  type RecentEntry,
  type ReaderTab,
} from '../reader/readerSession';
import type { ToolPanelProps } from '../types';
import { useEscapeLayer } from '../../utils/useEscapeLayer';

// 对比视图依赖 @codemirror/merge，按需加载
const CompareView = React.lazy(() => import('../reader/CompareView'));

const AUTOSAVE_KEY = 'stopless_reader_autosave_v1';
/** 顶部工具栏 + 标签栏折叠状态（记住） */
const CHROME_COLLAPSED_KEY = 'stopless_reader_chrome_collapsed_v1';
/** 从系统「默认打开方式」双击文件进入时自动进入专注模式（默认开启） */
const LAUNCH_FOCUS_KEY = 'stopless_reader_launch_focus_v1';

/** 超过这个大小的图片不生成缩略图（缩略图 <img> 也要把整张图解码一遍，几百 MB 时会很慢） */
const MAX_THUMB_BYTES = 40 * 1024 * 1024;
function makeThumbUrl(kind: ReaderFileKind, file: File): string | undefined {
  if (kind !== 'image' && kind !== 'svg') return undefined;
  if (file.size > MAX_THUMB_BYTES) return undefined;
  return URL.createObjectURL(file);
}

function timeAgo(ts: number, zh: boolean): string {
  const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (sec < 60) return zh ? '刚刚' : 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return zh ? `${min} 分钟前` : `${min}m ago`;
  const h = Math.round(min / 60);
  if (h < 24) return zh ? `${h} 小时前` : `${h}h ago`;
  const d = Math.round(h / 24);
  return zh ? `${d} 天前` : `${d}d ago`;
}

function createDemoCsvFile(): File {
  const csv = [
    'StationID,Module,CycleTimeMs,YieldPct,Status,Note',
    'ST-01,LineScanCamera,4.12,99.84,RUNNING,8K 线扫正常',
    'ST-02,WaferAligner,18.60,99.91,RUNNING,HALCON .vpk 匹配稳定',
    'ST-03,VacuumPick,512.00,98.40,WARN,偶发真空超时已重试',
    'ST-04,SecsGemHost,1.85,100.00,RUNNING,S6F11 上报正常',
  ].join('\n');
  return new File([csv], 'Production_Metrics.csv', { type: 'text/csv' });
}

function createDemoSampleImageFile(): Promise<File> {
  return new Promise((resolve) => {
    const cv = document.createElement('canvas');
    cv.width = 960;
    cv.height = 540;
    const ctx = cv.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 960, 540);
      grad.addColorStop(0, '#071024');
      grad.addColorStop(0.5, '#0f1b3d');
      grad.addColorStop(1, '#090d1a');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 960, 540);

      // 网格与光学圆环
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = 1;
      for (let x = 0; x < 960; x += 48) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 540);
        ctx.stroke();
      }
      for (let y = 0; y < 540; y += 48) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(960, y);
        ctx.stroke();
      }

      const glow = ctx.createRadialGradient(480, 270, 20, 480, 270, 220);
      glow.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
      glow.addColorStop(0.5, 'rgba(129, 140, 248, 0.25)');
      glow.addColorStop(1, 'rgba(5, 6, 11, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 960, 540);

      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(480, 250, 110, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 34px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('STOPLESS OMNIREADER', 480, 248);

      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 16px monospace';
      ctx.fillText('Try Mosaic Redaction · Crop · Rotate · Ctrl+S Save', 480, 286);

      // 模拟一段可测试打码的密钥卡片
      ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(280, 390, 400, 64);
      ctx.strokeRect(280, 390, 400, 64);
      ctx.fillStyle = '#FDA4AF';
      ctx.font = '600 15px monospace';
      ctx.fillText('DEMO_API_KEY = sk-stopless-9f8a7b6c5d4e', 480, 428);
    }
    cv.toBlob((blob) => {
      resolve(
        new File([blob ?? new Blob()], 'StoplessLab_Sample_Diagram.png', { type: 'image/png' }),
      );
    }, 'image/png');
  });
}

function isFileDrag(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files');
}

function tabIcon(kind: ReaderFileKind) {
  if (kind === 'image' || kind === 'svg') return ImageIcon;
  if (kind === 'csv') return FileSpreadsheet;
  if (kind === 'code' || kind === 'json') return Code2;
  if (kind === 'markdown') return FileCode2;
  return FileText;
}

interface OmniReaderToolProps extends ToolPanelProps {
  /** 独立页面 reader.html：整个窗口就是阅读器（没有工作台），默认紧凑排版，窗口标题跟随当前文件 */
  standalone?: boolean;
}

const OmniReaderTool: React.FC<OmniReaderToolProps> = ({ onNotify, standalone = false }) => {
  const { pick, locale } = useLocale();
  // 标签页与草稿来自模块级会话：关闭工作台再打开不会丢失未保存修改
  const [tabs, setTabs] = useState<ReaderTab[]>(() => readerSession.tabs);
  const [activeId, setActiveId] = useState<string | null>(() => readerSession.activeId);
  const [pendingCloseId, setPendingCloseId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [showDefaultHelp, setShowDefaultHelp] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveActionRef = useRef<((forceSaveAs?: boolean) => Promise<void>) | null>(null);

  // ---- 在文件中查找 / 对比 / 最近文件 / 自动保存 ----
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchMounted, setSearchMounted] = useState<boolean>(false);
  const [compareOpen, setCompareOpen] = useState<boolean>(false);
  const [recentOpen, setRecentOpen] = useState<boolean>(false);
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  const [gotoReq, setGotoReq] = useState<{ tabId: string; line: number; nonce: number } | null>(null);
  const [autoSave, setAutoSave] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTOSAVE_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(AUTOSAVE_KEY, autoSave ? '1' : '0');
    } catch {
      /* 忽略 */
    }
  }, [autoSave]);
  // 紧凑模式：工具栏收成一行图标 + 当前文件切换器，标签栏隐藏，把高度让给编辑区
  const [chromeCollapsed, setChromeCollapsed] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(CHROME_COLLAPSED_KEY);
      // 独立页面第一次打开默认紧凑（之后记住用户的选择）
      return stored === null ? standalone : stored === '1';
    } catch {
      return standalone;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(CHROME_COLLAPSED_KEY, chromeCollapsed ? '1' : '0');
    } catch {
      /* 忽略 */
    }
  }, [chromeCollapsed]);
  const [tabMenuOpen, setTabMenuOpen] = useState<boolean>(false);
  // 下拉菜单打开时 Esc 只关菜单，不退出专注 / 不关工作台
  useEscapeLayer(tabMenuOpen, () => setTabMenuOpen(false));
  useEscapeLayer(recentOpen, () => setRecentOpen(false));
  // 专注模式（工作台提供）：隐藏工作台标题栏 / 右侧列表 / 留白；专注时总是紧凑排版
  const workbench = useWorkbenchChrome();
  const focus = !!workbench?.focus;
  const compact = chromeCollapsed || focus;
  // 紧凑时各面板的工具条通过 Portal 挂到顶部细栏这个位置
  const [toolbarSlot, setToolbarSlot] = useState<HTMLDivElement | null>(null);
  const [launchFocus, setLaunchFocus] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LAUNCH_FOCUS_KEY) !== '0';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(LAUNCH_FOCUS_KEY, launchFocus ? '1' : '0');
    } catch {
      /* 忽略 */
    }
  }, [launchFocus]);
  const launchFocusRef = useRef(launchFocus);
  launchFocusRef.current = launchFocus;
  const workbenchRef = useRef(workbench);
  workbenchRef.current = workbench;
  const exitFocus = useCallback(() => workbenchRef.current?.setFocus(false), []);
  useEffect(() => {
    if (!workbench) return;
    const onKey = (e: KeyboardEvent) => {
      // Ctrl+Alt+F 切换专注模式（捕获阶段，编辑器里也能用）
      if (e.ctrlKey && e.altKey && !e.shiftKey && e.code === 'KeyF') {
        e.preventDefault();
        e.stopPropagation();
        workbench.setFocus((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [workbench]);
  useEffect(() => {
    void loadRecentFiles().then(setRecent);
  }, []);
  // 换到别的标签后，旧的跳行请求作废（免得以后切回来又跳一次）
  useEffect(() => {
    setGotoReq((g) => (g && g.tabId !== activeId ? null : g));
  }, [activeId]);

  const openSearch = useCallback(() => {
    setSearchMounted(true);
    setSearchOpen(true);
    setCompareOpen(false);
  }, []);

  const isStandalonePwa = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
    );
  }, []);

  useEffect(() => {
    readerSession.tabs = tabs;
    readerSession.activeId = activeId;
    schedulePersist();
  }, [activeId, tabs]);

  // ---- 恢复上次会话（刷新页面 / 重开浏览器后） ----
  const [pendingRestore, setPendingRestore] = useState<PendingRestoreTab[]>(() => readerSession.pendingRestore);
  const [restoringAccess, setRestoringAccess] = useState<boolean>(false);
  useEffect(() => {
    readerSession.pendingRestore = pendingRestore;
    schedulePersist();
  }, [pendingRestore]);

  // 串行化标签页打开与会话恢复操作，避免系统双击（launchQueue）与 IndexedDB 恢复并发产生重复标签
  const tabOpQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const enqueueTabOp = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const next = tabOpQueueRef.current.then(task, task);
    tabOpQueueRef.current = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }, []);

  useEffect(() => {
    if (readerSession.restoreAttempted) return;
    readerSession.restoreAttempted = true;
    let alive = true;
    void enqueueTabOp(async () => {
      const saved = await loadPersistedSession();
      if (!alive || !saved || saved.tabs.length === 0) return;
      const restored: ReaderTab[] = [];
      const pending: PendingRestoreTab[] = [];
      for (const t of saved.tabs) {
        // 已经打开着的（按 id 或按真实文件句柄/元数据比对，避免系统双击刚打开的文件被重复恢复）
        if (readerSession.tabs.some((x) => x.id === t.id)) continue;
        const alreadyOpenIdx = await findMatchingFileIndex(readerSession.tabs, {
          file: t.file ?? null,
          handle: t.handle ?? null,
        });
        if (alreadyOpenIdx >= 0) continue;
        // 旧会话里若曾留下重复条目，恢复时一并去重
        if (
          (await findMatchingFileIndex(restored, { file: t.file ?? null, handle: t.handle ?? null })) >= 0 ||
          (t.handle && (await findMatchingFileIndex(pending, { handle: t.handle })) >= 0)
        ) {
          continue;
        }
        let file: File | null = t.file ?? null;
        if (!file && t.handle) {
          try {
            const perm = (await t.handle.queryPermission?.({ mode: 'read' })) ?? 'granted';
            if (perm === 'granted') file = await t.handle.getFile();
            else pending.push({ id: t.id, name: t.name, kind: t.kind, handle: t.handle });
          } catch {
            // 文件已被删除 / 移动：跳过
          }
        }
        const draft = saved.drafts[t.id];
        // 待授权的文件也先把草稿放回内存，授权后打开即可继续编辑
        if (isTextDraft(draft)) readerSession.drafts.set(t.id, draft);
        if (!file) continue;
        // 再次核对（无句柄文件读取出 File 后可按 name/size/lastModified 兜底去重）
        if (
          (await findMatchingFileIndex(readerSession.tabs, { file, handle: t.handle ?? null })) >= 0 ||
          (await findMatchingFileIndex(restored, { file, handle: t.handle ?? null })) >= 0
        ) {
          continue;
        }
        restored.push({
          id: t.id,
          name: t.name,
          file,
          handle: t.handle ?? null,
          kind: t.kind,
          dirty: isTextDraft(draft),
          thumbUrl: makeThumbUrl(t.kind, file),
        });
      }
      if (!alive) return;
      if (restored.length > 0) {
        const nextTabs = [...restored, ...readerSession.tabs];
        readerSession.tabs = nextTabs;
        setTabs(nextTabs);
        setActiveId((prev) => {
          const nextActive = prev ?? (restored.some((t) => t.id === saved.activeId) ? saved.activeId : restored[0].id);
          readerSession.activeId = nextActive;
          return nextActive;
        });
      }
      if (pending.length > 0) {
        readerSession.pendingRestore = pending;
        setPendingRestore(pending);
      }
      if (restored.length > 0) {
        const drafts = restored.filter((t) => t.dirty).length;
        onNotify(
          pick(
            `已恢复上次会话的 ${restored.length} 个文件${drafts ? `（含 ${drafts} 个未保存草稿）` : ''}`,
            `Restored ${restored.length} file(s) from last session`,
          ),
        );
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 浏览器要求用户点击后才能重新授予文件读取权限；一次点击可能只能授权一个，剩下的保留待下次点击
  const handleRestoreAccess = async () => {
    setRestoringAccess(true);
    const remaining = [...readerSession.pendingRestore];
    const opened: Array<{ file: File; handle: ReaderFileHandle; id: string }> = [];
    try {
      while (remaining.length > 0) {
        const t = remaining[0];
        let perm: string = 'granted';
        try {
          perm = (await t.handle.requestPermission?.({ mode: 'read' })) ?? 'granted';
        } catch {
          break; // 需要再次点击（用户激活已用完）
        }
        remaining.shift();
        if (perm !== 'granted') continue;
        try {
          opened.push({ file: await t.handle.getFile(), handle: t.handle, id: t.id });
        } catch {
          // 文件已不存在
        }
      }
    } finally {
      setRestoringAccess(false);
      readerSession.pendingRestore = remaining;
      setPendingRestore(remaining);
    }
    if (opened.length > 0) {
      await enqueueTabOp(async () => {
        const working = [...readerSession.tabs];
        let firstTargetId: string | null = null;
        let changed = false;
        for (const { file, handle, id } of opened) {
          const hitIdx = await findMatchingFileIndex(working, { file, handle });
          if (hitIdx >= 0) {
            if (!firstTargetId) firstTargetId = working[hitIdx].id;
            continue;
          }
          const kind = detectFileKind(file.name, file.type);
          const tab: ReaderTab = {
            id,
            name: file.name,
            file,
            handle,
            kind,
            dirty: isTextDraft(readerSession.drafts.get(id)),
            thumbUrl: makeThumbUrl(kind, file),
          };
          working.push(tab);
          changed = true;
          if (!firstTargetId) firstTargetId = tab.id;
        }
        if (changed) {
          readerSession.tabs = working;
          setTabs(working);
        }
        if (firstTargetId) {
          readerSession.activeId = firstTargetId;
          setActiveId(firstTargetId);
        }
      });
    }
    if (remaining.length > 0) {
      onNotify(pick(`还有 ${remaining.length} 个文件待授权，请再点一次「恢复访问」`, `${remaining.length} file(s) still need access`));
    }
  };

  useEffect(() => {
    ensureReaderUnloadGuard();
  }, []);

  // 卸载（关闭工作台 / 切到其它工具）时，终止后台 OCR Worker 回收内存；若有未保存修改提示已暂存
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const pickRef = useRef(pick);
  pickRef.current = pick;
  useEffect(
    () => () => {
      terminateOcrWorker();
      // 等子面板卸载时把草稿写回会话后再检查
      window.setTimeout(() => {
        if (hasUnsavedReaderTabs()) {
          onNotifyRef.current(
            pickRef.current(
              '阅读器有未保存的修改，已暂存；重新打开「万能阅读」可继续编辑',
              'Unsaved reader edits are kept; reopen the reader to continue',
            ),
          );
        }
      }, 0);
    },
    [],
  );

  const stashDraft = useCallback((id: string, draft: unknown | null) => setDraft(id, draft), []);

  const openEntries = useCallback(
    (
      entries: Array<{ file: File; handle: ReaderFileHandle | null; path?: string }>,
      opts?: { onNewOpened?: (createdCount: number) => void },
    ): Promise<ReaderTab[]> => {
      if (entries.length === 0) return Promise.resolve([]);
      const withHandle = entries.filter((e) => e.handle);
      if (withHandle.length > 0) {
        void addRecentFiles(
          withHandle.map((e) => ({
            name: e.file.name,
            path: e.path,
            kind: detectFileKind(e.file.name, e.file.type),
            size: e.file.size,
            handle: e.handle!,
          })),
        ).then(setRecent);
      }

      return enqueueTabOp(async () => {
        const workingTabs = [...readerSession.tabs];
        let workingPending = [...readerSession.pendingRestore];
        let tabsChanged = false;
        let pendingChanged = false;
        const created: ReaderTab[] = [];
        const resolved: ReaderTab[] = [];

        for (const entry of entries) {
          const { file, handle } = entry;
          // 1. 已有相同文件的标签：直接切换过去，绝不重复新建标签
          const hitIdx = await findMatchingFileIndex(workingTabs, entry);
          if (hitIdx >= 0) {
            let existing = workingTabs[hitIdx];
            let updated = false;
            const nextHandle = handle ?? existing.handle;
            if (nextHandle !== existing.handle) {
              existing = { ...existing, handle: nextHandle };
              updated = true;
            }
            // 无未保存修改且磁盘文件已更新时，刷新该标签的文件对象
            if (
              !existing.dirty &&
              (file.lastModified !== existing.file.lastModified || file.size !== existing.file.size)
            ) {
              let thumbUrl = existing.thumbUrl;
              if (existing.kind === 'image' || existing.kind === 'svg') {
                if (thumbUrl) URL.revokeObjectURL(thumbUrl);
                thumbUrl = makeThumbUrl(existing.kind, file);
              }
              existing = { ...existing, name: file.name, file, thumbUrl };
              updated = true;
            }
            if (updated) {
              workingTabs[hitIdx] = existing;
              tabsChanged = true;
            }
            if (!resolved.some((t) => t.id === existing.id)) resolved.push(existing);

            // 若待授权列表里也有该文件，顺手移除
            const pendDupIdx = await findMatchingFileIndex(workingPending, entry);
            if (pendDupIdx >= 0) {
              workingPending = workingPending.filter((_, idx) => idx !== pendDupIdx);
              pendingChanged = true;
            }
            continue;
          }

          // 2. 若在待授权恢复列表中，沿用原 id（保留未保存草稿）并移出待授权列表
          let reuseId: string | null = null;
          const pendIdx = await findMatchingFileIndex(workingPending, entry);
          if (pendIdx >= 0) {
            reuseId = workingPending[pendIdx].id;
            workingPending = workingPending.filter((_, idx) => idx !== pendIdx);
            pendingChanged = true;
          }

          const kind = detectFileKind(file.name, file.type);
          const thumbUrl = makeThumbUrl(kind, file);
          const id = reuseId ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
          const newTab: ReaderTab = {
            id,
            name: file.name,
            file,
            handle,
            kind,
            dirty: reuseId ? isTextDraft(readerSession.drafts.get(id)) : false,
            thumbUrl,
          };
          workingTabs.push(newTab);
          created.push(newTab);
          resolved.push(newTab);
          tabsChanged = true;
        }

        if (pendingChanged) {
          readerSession.pendingRestore = workingPending;
          setPendingRestore(workingPending);
        }
        if (tabsChanged) {
          readerSession.tabs = workingTabs;
          setTabs(workingTabs);
        }
        const targetId = resolved[0]?.id ?? null;
        if (targetId) {
          readerSession.activeId = targetId;
          setActiveId(targetId);
        }

        if (created.length === 0 && resolved.length > 0) {
          sfx.tap();
          if (resolved.length === 1) {
            onNotify(
              pick(
                `「${resolved[0].name}」已在标签页中打开，已切换过去`,
                `"${resolved[0].name}" is already open — switched to it`,
              ),
            );
          }
        } else if (created.length > 0) {
          sfx.pop();
          if (opts?.onNewOpened) {
            opts.onNewOpened(created.length);
          } else {
            const big = created.find((t) => t.kind !== 'image' && t.file.size > STREAM_THRESHOLD_BYTES);
            if (big) {
              onNotify(
                pick(
                  `已用流式分片引擎秒开 ${big.name} (${formatBytes(big.file.size)})`,
                  `Opened ${big.name} via streaming engine`,
                ),
              );
            } else if (created.length > 1) {
              onNotify(pick(`已打开 ${created.length} 个本地文件`, `Opened ${created.length} local files`));
            }
          }
        }
        setCompareOpen(false);
        return resolved;
      });
    },
    [enqueueTabOp, onNotify, pick],
  );

  const requestGoto = (tabId: string, line: number) => {
    setActiveId(tabId);
    setCompareOpen(false);
    setGotoReq({ tabId, line, nonce: Date.now() + Math.random() });
  };

  // 在文件中查找：点击结果 → 打开（或切到已打开的）文件并跳到该行
  const handleOpenHit = async (source: FindHitSource, line: number) => {
    if (source.type === 'tab') {
      if (tabs.some((t) => t.id === source.tabId)) requestGoto(source.tabId, line);
      else onNotify(pick('该标签已关闭', 'That tab was closed'));
      return;
    }
    for (const t of readerSession.tabs) {
      if (t.handle && (await isSameFileHandle(t.handle, source.handle))) {
        requestGoto(t.id, line);
        return;
      }
    }
    try {
      const file = await source.handle.getFile();
      const opened = await openEntries([{ file, handle: source.handle, path: source.path }]);
      if (opened[0]) requestGoto(opened[0].id, line);
    } catch {
      onNotify(pick(`无法打开 ${source.path}（可能已被删除）`, `Cannot open ${source.path}`));
    }
  };

  const openRecent = async (entry: RecentEntry) => {
    setRecentOpen(false);
    const existingIdx = await findMatchingFileIndex(readerSession.tabs, { handle: entry.handle });
    if (existingIdx >= 0) {
      const existing = readerSession.tabs[existingIdx];
      readerSession.activeId = existing.id;
      setActiveId(existing.id);
      setCompareOpen(false);
      sfx.tap();
      return;
    }
    try {
      let perm = (await entry.handle.queryPermission?.({ mode: 'read' })) ?? 'granted';
      if (perm !== 'granted') perm = (await entry.handle.requestPermission?.({ mode: 'read' })) ?? 'granted';
      if (perm !== 'granted') {
        onNotify(pick('没有获得读取权限', 'Read permission denied'));
        return;
      }
      const file = await entry.handle.getFile();
      await openEntries([{ file, handle: entry.handle, path: entry.path }]);
    } catch {
      onNotify(pick(`「${entry.name}」已不存在或无法读取，已从最近列表移除`, `${entry.name} is gone; removed from recent`));
      setRecent(await removeRecentFile(entry));
    }
  };

  // 订阅 PWA File Handling API (launchQueue) 系统双击传入的文件句柄
  useEffect(() => {
    return subscribeLaunchedFiles((handles) => {
      void Promise.all(
        handles.map(async (h) => ({
          file: await h.getFile(),
          handle: h,
        })),
      )
        .then(async (loaded) => {
          await openEntries(loaded, {
            onNewOpened: (count) => {
              onNotify(
                pick(
                  `已从系统默认打开方式载入 ${count} 个文件`,
                  `Opened ${count} file(s) from OS file handler`,
                ),
              );
            },
          });
          // 系统默认应用双击打开：直接进入专注模式（可在「设为系统默认打开应用」说明里关闭）
          if (loaded.length > 0 && launchFocusRef.current) workbenchRef.current?.setFocus(true);
        })
        .catch(() => {
          onNotify(pick('读取系统传入文件失败，请重试', 'Failed to read launched file'));
        });
    });
  }, [onNotify, openEntries, pick]);

  // 打开本地文件（优先使用 File System Access Picker 以支持 Ctrl+S 原位保存！）
  const handlePickFiles = useCallback(async () => {
    if (isFileSystemPickerSupported() && window.showOpenFilePicker) {
      try {
        const handles = await window.showOpenFilePicker({
          multiple: true,
          types: [
            {
              description: '文本 / 代码 / Markdown / CSV / 图片',
              accept: {
                'text/*': [
                  '.txt',
                  '.log',
                  '.md',
                  '.markdown',
                  '.csv',
                  '.tsv',
                  '.json',
                  '.yaml',
                  '.yml',
                  '.xml',
                  '.xaml',
                  '.ini',
                  '.conf',
                  '.ts',
                  '.tsx',
                  '.js',
                  '.jsx',
                  '.cs',
                  '.py',
                  '.sql',
                  '.html',
                  '.css',
                ],
                'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.bmp', '.ico'],
              },
            },
          ],
        });
        const loaded = await Promise.all(
          handles.map(async (h) => ({ file: await h.getFile(), handle: h })),
        );
        openEntries(loaded);
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    fileInputRef.current?.click();
  }, [openEntries]);

  // 打开整个文件夹（一次性载入同目录图片/文档，解决浏览器单图翻页限制！）
  const handlePickFolder = useCallback(async () => {
    if (typeof window === 'undefined' || typeof window.showDirectoryPicker !== 'function') {
      onNotify(
        pick(
          '当前浏览器不支持目录直连，请使用 Chrome / Edge 或直接多选文件拖入',
          'Directory picker requires Chrome / Edge—or drop multiple files directly',
        ),
      );
      return;
    }
    try {
      const dir = await window.showDirectoryPicker({ mode: 'readwrite' });
      const loaded: Array<{ file: File; handle: ReaderFileHandle }> = [];
      for await (const entry of dir.values()) {
        if (entry.kind !== 'file') continue;
        if (!isReadableFileName(entry.name)) continue;
        const file = await entry.getFile();
        loaded.push({ file, handle: entry });
        if (loaded.length >= 60) break;
      }
      loaded.sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
      if (loaded.length === 0) {
        onNotify(pick('该文件夹根目录下没有可读的文本 / 图片文件', 'No readable text or image files in directory'));
        return;
      }
      openEntries(loaded);
      onNotify(
        pick(
          `已从文件夹「${dir.name}」载入 ${loaded.length} 个文件（图片支持 ← → 连续翻阅）`,
          `Loaded ${loaded.length} files from "${dir.name}"`,
        ),
      );
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        onNotify(pick('打开文件夹失败', 'Failed to open directory'));
      }
    }
  }, [onNotify, openEntries, pick]);

  // 拖拽文件进入（Chrome/Edge 自动尝试 getAsFileSystemHandle 保留原位写回权限！）
  // 注意：DataTransferItem 只在 drop 事件同步阶段有效，必须先同步取出所有句柄 Promise / File，再 await
  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    setDragActive(false);
    type HandleLike = { kind: string; getFile?: () => Promise<File> } | null;
    const pending = Array.from(e.dataTransfer.items ?? [])
      .filter((item) => item.kind === 'file')
      .map((item) => {
        const withHandle = item as DataTransferItem & {
          getAsFileSystemHandle?: () => Promise<HandleLike>;
          webkitGetAsEntry?: () => { isDirectory: boolean } | null;
        };
        const isDir = withHandle.webkitGetAsEntry?.()?.isDirectory ?? false;
        const handlePromise: Promise<HandleLike> =
          typeof withHandle.getAsFileSystemHandle === 'function'
            ? withHandle.getAsFileSystemHandle().catch(() => null)
            : Promise.resolve(null);
        return { isDir, file: item.getAsFile(), handlePromise };
      });
    const fallbackFiles = Array.from(e.dataTransfer.files ?? []);

    const entries: Array<{ file: File; handle: ReaderFileHandle | null }> = [];
    let skippedDirs = 0;
    for (const p of pending) {
      if (p.isDir) {
        skippedDirs++;
        continue;
      }
      const h = await p.handlePromise;
      if (h && h.kind === 'directory') {
        skippedDirs++;
        continue;
      }
      if (h && h.kind === 'file' && typeof h.getFile === 'function') {
        try {
          const fh = h as ReaderFileHandle;
          entries.push({ file: await fh.getFile(), handle: fh });
          continue;
        } catch {
          // 回退到普通 File
        }
      }
      if (p.file) entries.push({ file: p.file, handle: null });
    }

    if (pending.length === 0 && fallbackFiles.length) {
      fallbackFiles.forEach((f) => entries.push({ file: f, handle: null }));
    }
    if (skippedDirs > 0) {
      onNotify(
        pick(
          '拖入的文件夹已跳过：整个文件夹请用「打开文件夹」按钮',
          'Dropped folders were skipped; use "Open Folder" instead',
        ),
      );
    }
    openEntries(entries);
  };

  // 全局快捷键 Ctrl+S 原位保存、Ctrl+O 打开文件
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (saveActionRef.current) {
          e.preventDefault();
          void saveActionRef.current(e.shiftKey);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void handlePickFiles();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openSearch();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePickFiles, openSearch]);

  // 关闭标签：有未保存修改时需要再点一次确认，避免误点 × 丢失编辑
  const pendingCloseTimerRef = useRef<number | null>(null);
  const closeTab = (id: string) => {
    const target = tabs.find((t) => t.id === id);
    if (!target) return;
    if (target.dirty && pendingCloseId !== id) {
      setPendingCloseId(id);
      if (pendingCloseTimerRef.current) window.clearTimeout(pendingCloseTimerRef.current);
      pendingCloseTimerRef.current = window.setTimeout(() => setPendingCloseId(null), 4000);
      sfx.guard();
      onNotify(
        pick(
          `「${target.name}」有未保存修改，再点一次 × 放弃修改并关闭`,
          `"${target.name}" has unsaved changes. Click × again to discard`,
        ),
      );
      return;
    }
    setPendingCloseId(null);
    if (target.thumbUrl) URL.revokeObjectURL(target.thumbUrl);
    readerSession.drafts.delete(id);
    const idx = tabs.findIndex((t) => t.id === id);
    const next = tabs.filter((t) => t.id !== id);
    readerSession.tabs = next; // 同步更新，子面板卸载回写草稿时能看到该标签已关闭
    setTabs(next);
    if ((activeTab?.id ?? null) === id) {
      setActiveId(next[Math.min(idx, next.length - 1)]?.id ?? null);
    }
  };

  const tabStripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = tabStripRef.current?.querySelector('[data-active]');
    if (el) (el as HTMLElement).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId, tabs.length, chromeCollapsed]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeId) ?? tabs[0] ?? null,
    [activeId, tabs],
  );

  // 独立页面：窗口 / 任务栏标题显示当前文件
  useEffect(() => {
    if (!standalone) return;
    const app = pick('万能阅读', 'Omni Reader');
    document.title = activeTab ? `${activeTab.dirty ? '● ' : ''}${activeTab.name} · ${app}` : app;
  }, [activeTab, pick, standalone]);

  const imageGallery: ImageGalleryThumb[] = useMemo(
    () =>
      tabs
        .filter((t) => t.kind === 'image')
        .map((t) => ({ id: t.id, name: t.name, url: t.thumbUrl ?? '' })),
    [tabs],
  );

  const handleTabDirty = useCallback((id: string, dirty: boolean) => {
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, dirty } : t)));
  }, []);

  const handleTabSaved = useCallback(
    (id: string, nextHandle: ReaderFileHandle | null, nextName: string, nextFile: File) => {
      setDraft(id, null);
      const prevHandle = readerSession.tabs.find((t) => t.id === id)?.handle ?? null;
      if (nextHandle && nextHandle !== prevHandle) {
        void addRecentFiles([
          { name: nextName, kind: detectFileKind(nextName, nextFile.type), size: nextFile.size, handle: nextHandle },
        ]).then(setRecent);
      }
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== id) return t;
          let thumbUrl = t.thumbUrl;
          if (t.kind === 'image' || t.kind === 'svg') {
            if (thumbUrl) URL.revokeObjectURL(thumbUrl);
            thumbUrl = makeThumbUrl(t.kind, nextFile);
          }
          return {
            ...t,
            name: nextName,
            file: nextFile,
            handle: nextHandle ?? t.handle,
            dirty: false,
            thumbUrl,
          };
        }),
      );
    },
    [],
  );

  return (
    <div
      onDragOver={(e) => {
        // 只拦截「文件」拖拽；编辑器内拖动选中文字等仍走浏览器默认行为
        if (!isFileDrag(e)) return;
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={(e) => {
        const next = e.relatedTarget as Node | null;
        if (!next || !e.currentTarget.contains(next)) setDragActive(false);
      }}
      onDrop={(e) => void handleDrop(e)}
      className={`relative flex h-full ${standalone ? 'min-h-0' : 'min-h-[600px]'} flex-col ${compact ? 'gap-2' : 'gap-3'}`}
    >
      {/* 隐藏原生文件回退选择器 */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          openEntries(files.map((f) => ({ file: f, handle: null })));
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* 第一栏：文件与工具（紧凑模式下只留图标 + 当前文件切换器） */}
      <div
        data-reader-chrome={compact ? 'collapsed' : 'expanded'}
        className={`flex flex-wrap items-center gap-1.5 border border-white/10 bg-white/[0.025] ${compact ? 'rounded-xl px-1.5 py-1' : 'rounded-2xl px-2 py-1.5'}`}
      >
          <button
            type="button"
            onClick={() => void handlePickFiles()}
            className="press-tactile inline-flex shrink-0 items-center gap-1 rounded-xl border border-sky-400/30 bg-sky-500/12 px-2.5 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/22 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className={compact ? 'hidden' : ''}>{pick('打开文件', 'Open File')}</span>
          </button>

          <button
            type="button"
            onClick={() => void handlePickFolder()}
            title={pick('打开文件夹：一次性载入整个文件夹，图片支持左右连续翻页', 'Open directory for batch browsing')}
            className="press-tactile inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5 text-indigo-300" />
            <span className={compact ? 'hidden' : 'hidden sm:inline'}>{pick('打开文件夹', 'Open Folder')}</span>
          </button>

          <span className="mx-0.5 hidden h-5 w-px bg-white/10 sm:block" />

          {/* 紧凑模式：当前文件切换器（◀ 文件名 ▾ ▶） */}
          {compact && activeTab && (
            <>
              <div className="relative flex min-w-0 items-center gap-0.5" data-tab-switcher="">
                <button
                  type="button"
                  disabled={tabs.length < 2}
                  title={pick('上一个文件', 'Previous file')}
                  onClick={() => {
                    const i = tabs.findIndex((t) => t.id === activeTab.id);
                    setActiveId(tabs[(i - 1 + tabs.length) % tabs.length].id);
                    setCompareOpen(false);
                  }}
                  className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  data-tab-switcher-button=""
                  onClick={() => setTabMenuOpen((v) => !v)}
                  title={pick('切换已打开的文件', 'Switch open file')}
                  className="flex min-w-0 max-w-[46vw] items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/12 px-2 py-1 text-xs text-white cursor-pointer sm:max-w-[360px]"
                >
                  {(() => {
                    const Icon = tabIcon(activeTab.kind);
                    return <Icon className="h-3.5 w-3.5 shrink-0 text-sky-300" />;
                  })()}
                  <span className="truncate font-medium">{activeTab.name}</span>
                  {activeTab.dirty && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300" />}
                  {tabs.length > 1 && (
                    <span className="shrink-0 font-mono-tabular text-[10px] text-slate-400">
                      {tabs.findIndex((t) => t.id === activeTab.id) + 1}/{tabs.length}
                    </span>
                  )}
                  <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                </button>
                <button
                  type="button"
                  disabled={tabs.length < 2}
                  title={pick('下一个文件', 'Next file')}
                  onClick={() => {
                    const i = tabs.findIndex((t) => t.id === activeTab.id);
                    setActiveId(tabs[(i + 1) % tabs.length].id);
                    setCompareOpen(false);
                  }}
                  className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                {tabMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setTabMenuOpen(false)} />
                    <div
                      data-tab-menu=""
                      className="absolute left-0 top-9 z-40 max-h-[60vh] w-80 max-w-[90vw] overflow-y-auto rounded-xl border border-white/12 bg-[#0a0f1f]/98 p-1.5 text-xs text-slate-200 shadow-2xl backdrop-blur-xl"
                    >
                      {tabs.map((tab) => {
                        const Icon = tabIcon(tab.kind);
                        const active = tab.id === activeTab.id;
                        return (
                          <div
                            key={tab.id}
                            className={`group flex items-center gap-1.5 rounded-lg px-2 py-1.5 cursor-pointer ${active ? 'bg-sky-500/18 text-white' : 'hover:bg-white/8'}`}
                            onClick={() => {
                              setActiveId(tab.id);
                              setCompareOpen(false);
                              setTabMenuOpen(false);
                            }}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                            <span className="min-w-0 flex-1 truncate">{tab.name}</span>
                            {tab.dirty && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300" />}
                            <button
                              type="button"
                              aria-label={pick('关闭标签', 'Close tab')}
                              onClick={(e) => {
                                e.stopPropagation();
                                closeTab(tab.id);
                              }}
                              className={`rounded p-0.5 cursor-pointer ${
                                pendingCloseId === tab.id ? 'bg-rose-500/30 text-rose-100' : 'text-slate-500 hover:bg-white/10 hover:text-white'
                              }`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
              <span className="mx-0.5 hidden h-5 w-px bg-white/10 sm:block" />
            </>
          )}

          <button
            type="button"
            onClick={() => (searchOpen ? setSearchOpen(false) : openSearch())}
            title={pick('在文件中查找：已打开的标签或整个文件夹（Ctrl+Shift+F）', 'Find in files (Ctrl+Shift+F)')}
            className={`inline-flex items-center gap-1 rounded-xl border ${compact ? 'px-2 py-1.5' : 'px-2.5 py-1.5'} text-[11px] cursor-pointer ${
              searchOpen ? 'border-indigo-400/45 bg-indigo-500/20 text-indigo-100' : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
            }`}
          >
            <FileSearch className="h-3.5 w-3.5" />
            <span className={compact ? 'hidden' : 'hidden sm:inline'}>{pick('文件中查找', 'Find in Files')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCompareOpen((v) => !v);
              setRecentOpen(false);
            }}
            title={pick('左右对比两个文件，或对比未保存修改与磁盘版本', 'Compare two files or unsaved changes vs disk')}
            className={`inline-flex items-center gap-1 rounded-xl border ${compact ? 'px-2 py-1.5' : 'px-2.5 py-1.5'} text-[11px] cursor-pointer ${
              compareOpen ? 'border-sky-400/45 bg-sky-500/20 text-sky-100' : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
            }`}
          >
            <GitCompare className="h-3.5 w-3.5" />
            <span className={compact ? 'hidden' : 'hidden sm:inline'}>{pick('对比', 'Compare')}</span>
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setRecentOpen((v) => !v)}
              title={pick('最近打开的文件', 'Recent files')}
              className={`inline-flex items-center gap-1 rounded-xl border ${compact ? 'px-2 py-1.5' : 'px-2.5 py-1.5'} text-[11px] cursor-pointer ${
                recentOpen ? 'border-sky-400/45 bg-sky-500/20 text-sky-100' : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span className={compact ? 'hidden' : 'hidden sm:inline'}>{pick('最近', 'Recent')}</span>
            </button>
            {recentOpen && (
              <div
                data-recent-menu=""
                className="absolute left-0 top-9 z-40 w-80 max-w-[90vw] rounded-xl border border-white/12 bg-[#0a0f1f]/98 p-1.5 text-[11px] text-slate-200 shadow-2xl backdrop-blur-xl"
              >
                {recent.length === 0 ? (
                  <div className="px-2.5 py-2 text-slate-500">
                    {pick('还没有记录。用「打开文件」/ 拖入（Chrome / Edge）打开的文件会出现在这里', 'Files opened from disk will appear here')}
                  </div>
                ) : (
                  <>
                    {recent.map((e) => (
                      <div key={`${e.openedAt}-${e.name}`} className="group flex items-center gap-1 rounded-lg hover:bg-sky-500/15">
                        <button
                          type="button"
                          onClick={() => void openRecent(e)}
                          className="flex min-w-0 flex-1 flex-col px-2.5 py-1.5 text-left cursor-pointer"
                        >
                          <span className="truncate font-medium text-white">{e.name}</span>
                          <span className="truncate text-[10px] text-slate-500">
                            {e.path && e.path !== e.name ? `${e.path} · ` : ''}
                            {formatBytes(e.size)} · {timeAgo(e.openedAt, locale === 'zh')}
                          </span>
                        </button>
                        <button
                          type="button"
                          title={pick('从列表移除', 'Remove')}
                          onClick={() => void removeRecentFile(e).then(setRecent)}
                          className="mr-1 rounded p-1 text-slate-500 opacity-0 hover:text-rose-300 group-hover:opacity-100 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        void clearRecentFiles();
                        setRecent([]);
                      }}
                      className="mt-1 flex w-full items-center gap-1 rounded-lg border-t border-white/8 px-2.5 py-1.5 text-slate-400 hover:text-rose-200 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      {pick('清空列表', 'Clear list')}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setAutoSave((v) => !v);
              onNotify(
                autoSave
                  ? pick('已关闭自动保存', 'Autosave off')
                  : pick('已开启自动保存：有磁盘句柄的文件停止输入 1.5 秒后自动原位保存', 'Autosave on: files with disk handle save 1.5s after typing stops'),
              );
            }}
            title={autoSave ? pick('自动保存：已开启（点击关闭）', 'Autosave: on') : pick('自动保存（只对用「打开文件」/ 拖入打开、能原位保存的文件生效）', 'Autosave (files with disk handle only)')}
            className={`inline-flex items-center gap-1 rounded-xl border ${compact ? 'px-2 py-1.5' : 'px-2.5 py-1.5'} text-[11px] cursor-pointer ${
              autoSave ? 'border-emerald-400/45 bg-emerald-500/18 text-emerald-100' : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
            }`}
          >
            <SaveAll className="h-3.5 w-3.5" />
            <span className={compact ? 'hidden' : 'hidden sm:inline'}>{autoSave ? pick('自动保存：开', 'Autosave: on') : pick('自动保存', 'Autosave')}</span>
          </button>

        {compact && (
          <div
            ref={setToolbarSlot}
            data-toolbar-slot=""
            className="flex min-w-0 flex-1 items-center border-l border-white/10 pl-1.5 [&>div]:min-w-0 [&>div]:flex-1 [&>div]:rounded-none! [&>div]:border-0! [&>div]:bg-transparent! [&>div]:p-0! [&_button[title]:not([data-keep-label])>span]:hidden"
          />
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            hidden={compact}
            onClick={() => setShowDefaultHelp((v) => !v)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] cursor-pointer ${
              isStandalonePwa
                ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
                : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
            }`}
          >
            {isStandalonePwa ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
            ) : (
              <HelpCircle className="h-3.5 w-3.5 text-sky-300" />
            )}
            <span className="hidden md:inline">
              {isStandalonePwa
                ? pick('已安装本地 PWA · 支持系统默认打开', 'Installed PWA · OS File Handler Ready')
                : pick('设为系统默认打开应用', 'Set as OS Default App')}
            </span>
          </button>
          {workbench && (
            <button
              type="button"
              data-focus-toggle=""
              onClick={() => {
                workbench.setFocus((v) => !v);
                setTabMenuOpen(false);
              }}
              title={
                focus
                  ? pick('退出专注模式（Ctrl+Alt+F / Esc）', 'Exit focus mode (Ctrl+Alt+F / Esc)')
                  : pick('专注模式：隐藏工作台标题栏和工具列表，编辑区铺满窗口（Ctrl+Alt+F）', 'Focus mode (Ctrl+Alt+F)')
              }
              className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] cursor-pointer ${
                focus ? 'border-sky-400/45 bg-sky-500/20 text-sky-100' : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
              }`}
            >
              {focus ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              <span className={focus ? '' : compact ? 'hidden' : 'hidden sm:inline'}>{focus ? pick('退出专注', 'Exit Focus') : pick('专注', 'Focus')}</span>
            </button>
          )}
          <button
            type="button"
            hidden={focus}
            data-chrome-toggle=""
            onClick={() => {
              setChromeCollapsed((v) => !v);
              setTabMenuOpen(false);
            }}
            title={
              compact
                ? pick('展开工具栏和文件标签', 'Expand toolbar & tabs')
                : pick('收起工具栏和文件标签，把空间留给编辑区', 'Collapse toolbar & tabs for more editing space')
            }
            className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2 py-1.5 text-[11px] text-slate-300 hover:text-white cursor-pointer"
          >
            {compact ? <ChevronsDown className="h-3.5 w-3.5" /> : <ChevronsUp className="h-3.5 w-3.5" />}
            <span className={compact ? 'hidden' : 'hidden sm:inline'}>{pick('收起', 'Collapse')}</span>
          </button>
        </div>
      </div>

      {/* 第二栏：已打开的文件（多行换行，超过 3 行时纵向滚动，不再左右滑） */}
      {tabs.length > 0 && !compact && (
        <div
          ref={tabStripRef}
          data-tab-strip=""
          className="flex max-h-[6.1rem] flex-wrap content-start items-center gap-1.5 overflow-y-auto rounded-2xl border border-white/8 bg-black/20 p-1.5 [scrollbar-width:thin]"
        >
          {tabs.map((tab) => {
            const Icon = tabIcon(tab.kind);
            const active = activeTab?.id === tab.id;
            return (
              <div
                key={tab.id}
                data-active={active ? '' : undefined}
                onClick={() => {
                  setActiveId(tab.id);
                  setCompareOpen(false);
                }}
                className={`group flex max-w-[220px] shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-xs cursor-pointer transition-colors ${
                  active
                    ? 'border-sky-400/45 bg-sky-500/15 text-white'
                    : 'border-white/8 bg-white/[0.03] text-slate-400 hover:border-white/20 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                <span className="truncate font-medium">{tab.name}</span>
                {tab.dirty && (
                  <span
                    title={pick('有未保存修改', 'Unsaved changes')}
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300"
                  />
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  aria-label={pick('关闭标签', 'Close tab')}
                  title={
                    pendingCloseId === tab.id
                      ? pick('再点一次放弃修改并关闭', 'Click again to discard & close')
                      : undefined
                  }
                  className={`ml-0.5 rounded p-0.5 cursor-pointer ${
                    pendingCloseId === tab.id
                      ? 'bg-rose-500/30 text-rose-100'
                      : 'text-slate-500 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
          {tabs.length > 1 && (
            <span className="ml-auto px-1.5 font-mono-tabular text-[10px] text-slate-500">
              {pick(`${tabs.length} 个文件`, `${tabs.length} files`)}
            </span>
          )}
        </div>
      )}

      {pendingRestore.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/[0.08] px-4 py-2.5 text-xs text-amber-50">
          <span>
            {pick(
              `上次会话还有 ${pendingRestore.length} 个文件需要重新授权读取：${pendingRestore
                .slice(0, 3)
                .map((t) => t.name)
                .join('、')}${pendingRestore.length > 3 ? ' 等' : ''}`,
              `${pendingRestore.length} file(s) from last session need permission again`,
            )}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={restoringAccess}
              onClick={() => void handleRestoreAccess()}
              className="rounded-lg bg-amber-300 px-3 py-1 text-[11px] font-semibold text-[#05060B] cursor-pointer disabled:opacity-60"
            >
              {pick('恢复访问', 'Restore access')}
            </button>
            <button
              type="button"
              onClick={() => {
                pendingRestore.forEach((t) => readerSession.drafts.delete(t.id));
                setPendingRestore([]);
              }}
              className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-slate-200 cursor-pointer"
            >
              {pick('忽略', 'Dismiss')}
            </button>
          </div>
        </div>
      )}

      {searchMounted && (
        <div className={searchOpen ? '' : 'hidden'}>
          <FindInFilesPanel
            tabs={tabs}
            onOpenHit={(src, line) => void handleOpenHit(src, line)}
            onClose={() => setSearchOpen(false)}
            onNotify={onNotify}
          />
        </div>
      )}

      {/* PWA 系统默认打开应用 2 步指引 */}
      {showDefaultHelp && (
        <div className="rounded-2xl border border-sky-400/25 bg-sky-500/[0.06] p-4 text-xs leading-relaxed text-slate-200">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="font-semibold text-white">
                {pick(
                  '如何将「无限实验室」设为 Windows / macOS 默认阅读编辑器（仅需安装这 1 个应用）：',
                  'How to set StoplessLab as your OS default file reader/editor:',
                )}
              </div>
              <ol className="list-decimal space-y-1 pl-5 text-slate-300">
                <li>
                  {pick(
                    '在 Chrome / Edge 点击地址栏右侧「安装」图标（或首页工具箱「安装到本地」），将其安装为桌面 PWA 应用。',
                    'Install this site as a PWA via Chrome/Edge address bar or the Toolkit install button.',
                  )}
                </li>
                <li>
                  {pick(
                    '在文件资源管理器中右键任意 .txt / .log / .md / .json / .csv / .png / .jpg / .webp / .svg →「打开方式」→ 选择「无限实验室」并勾选「始终使用」。',
                    'Right-click any .txt / .log / .md / .json / .csv / .png / .jpg / .webp / .svg → Open With → StoplessLab → Always use.',
                  )}
                </li>
                <li>
                  {pick(
                    '此后直接双击文件即可秒开并复用同一窗口开新标签页，修改后按 Ctrl+S 直接原位写回硬盘！',
                    'Double-clicking files will launch directly into a tab here with Ctrl+S in-place saving.',
                  )}
                </li>
              </ol>
              <div className="pt-1 font-mono-tabular text-[11px] text-sky-300/90">
                File Handling API (`launchQueue`):{' '}
                {isPwaFileHandlingSupported()
                  ? pick('当前浏览器已就绪 ✅', 'Supported ✅')
                  : pick('请使用桌面 Chrome / Edge 开启系统默认关联', 'Requires desktop Chrome / Edge')}
              </div>
              <label className="flex cursor-pointer items-center gap-2 pt-1 text-[11px] text-slate-200">
                <input
                  type="checkbox"
                  data-launch-focus=""
                  checked={launchFocus}
                  onChange={(e) => setLaunchFocus(e.target.checked)}
                  className="h-3.5 w-3.5 accent-sky-400"
                />
                {pick(
                  '从系统双击文件打开时，直接进入专注模式（编辑区铺满窗口，Ctrl+Alt+F / Esc 退出）',
                  'Enter focus mode when opened from the OS (Ctrl+Alt+F / Esc to exit)',
                )}
              </label>
            </div>
            <button
              type="button"
              onClick={() => setShowDefaultHelp(false)}
              className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* 主视图：对比 / 空态欢迎台 / 激活文件阅读编辑器 */}
      {compareOpen ? (
        <React.Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center text-xs text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-300" />
              {pick('正在载入对比视图…', 'Loading compare…')}
            </div>
          }
        >
          <CompareView
            tabs={tabs}
            initialLeft={activeTab && activeTab.kind !== 'image' ? activeTab.id : undefined}
            onClose={() => setCompareOpen(false)}
            onNotify={onNotify}
          />
        </React.Suspense>
      ) : !activeTab ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-3xl border border-dashed border-white/15 bg-gradient-to-b from-white/[0.025] to-black/30 px-6 py-12 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-400/30 bg-sky-500/12 text-sky-300 shadow-[0_0_32px_rgba(56,189,248,0.2)]">
            <HardDrive className="h-7 w-7" />
          </div>
          <h4 className="mt-4 text-lg font-bold text-white">
            {pick('把任意文本、大日志、CSV 或图片直接拖到这里', 'Drop any text, huge log, CSV, Markdown or image here')}
          </h4>
          <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-slate-400">
            {pick(
              '100% 本地零上传 · 大于 6MB 自动启用分片流式虚拟滚动秒开（支持百 MB~GB 级日志与 UTF-8/GBK 自动防乱码）；支持 Ctrl+S 原位保存与图片打码/裁剪/转格式。',
              '100% local & offline · Files >6MB stream instantly via chunked virtual scrolling; supports Ctrl+S in-place disk saves & image annotation/redaction.',
            )}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => void handlePickFiles()}
              className="press-tactile inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-sky-200 via-white to-indigo-200 px-5 py-2.5 text-xs font-semibold text-[#05060B] shadow-[0_0_24px_rgba(56,189,248,0.3)] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{pick('选择本地文件（支持多选）', 'Open Local Files')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePickFolder()}
              className="press-tactile inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/8 px-4 py-2.5 text-xs font-medium text-white hover:bg-white/14 cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 text-indigo-300" />
              <span>{pick('打开整个文件夹', 'Open Folder')}</span>
            </button>
          </div>

          {recent.length > 0 && (
            <div className="mt-6 w-full max-w-2xl text-left" data-recent-empty="">
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-slate-500">{pick('最近打开', 'Recent files')}</p>
              <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {recent.slice(0, 8).map((e) => (
                  <button
                    key={`${e.openedAt}-${e.name}`}
                    type="button"
                    onClick={() => void openRecent(e)}
                    className="flex min-w-0 items-center gap-2 rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2 text-left hover:border-sky-400/35 cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                    <span className="min-w-0 flex-1 truncate text-xs text-slate-200">{e.path ?? e.name}</span>
                    <span className="shrink-0 text-[10px] text-slate-500">{timeAgo(e.openedAt, locale === 'zh')}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 一键加载内置测试样本，立刻体验流式大文件、Markdown、CSV 与图片修图 */}
          <div className="mt-8 w-full max-w-2xl border-t border-white/8 pt-6">
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-slate-500">
              {pick('或一键载入内置样本立即体验', 'Or try instant built-in samples')}
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => openEntries([{ file: createDemoLargeLogFile(), handle: null }])}
                className="press-tactile flex flex-col items-start rounded-xl border border-emerald-400/25 bg-emerald-500/[0.07] p-3 text-left hover:border-emerald-300/45 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-200">
                  <Zap className="h-3.5 w-3.5" />
                  {pick('12MB 流式大日志', '12MB Stream Log')}
                </span>
                <span className="mt-1 text-[10px] text-slate-400">
                  {pick('12 万行毫秒秒开 + 流式搜索', '120k lines instant stream')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => openEntries([{ file: createDemoMarkdownFile(), handle: null }])}
                className="press-tactile flex flex-col items-start rounded-xl border border-sky-400/25 bg-sky-500/[0.07] p-3 text-left hover:border-sky-300/45 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-200">
                  <FileCode2 className="h-3.5 w-3.5" />
                  {pick('Markdown 分栏', 'Markdown Split')}
                </span>
                <span className="mt-1 text-[10px] text-slate-400">
                  {pick('实时预览 + Mermaid 图表', 'Live preview + Mermaid')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => openEntries([{ file: createDemoCsvFile(), handle: null }])}
                className="press-tactile flex flex-col items-start rounded-xl border border-indigo-400/25 bg-indigo-500/[0.07] p-3 text-left hover:border-indigo-300/45 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-200">
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {pick('CSV 表格编辑', 'CSV Table Edit')}
                </span>
                <span className="mt-1 text-[10px] text-slate-400">
                  {pick('单元格改写 + 增删行列', 'Inline cell editing')}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  void createDemoSampleImageFile().then((f) =>
                    openEntries([{ file: f, handle: null }]),
                  )
                }
                className="press-tactile flex flex-col items-start rounded-xl border border-violet-400/25 bg-violet-500/[0.07] p-3 text-left hover:border-violet-300/45 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-violet-200">
                  <Sparkles className="h-3.5 w-3.5" />
                  {pick('图片看图 & 打码', 'Image & Mosaic')}
                </span>
                <span className="mt-1 text-[10px] text-slate-400">
                  {pick('缩放、裁剪、马赛克与导出', 'Zoom, crop, redact & save')}
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : activeTab.kind === 'image' ? (
        <ImageEditorPane
          toolbarSlot={compact ? toolbarSlot : null}
          statusOverlay={compact}
          key={activeTab.id}
          tabId={activeTab.id}
          file={activeTab.file}
          handle={activeTab.handle}
          filename={activeTab.name}
          gallery={imageGallery}
          onSelectTab={setActiveId}
          saveActionRef={saveActionRef}
          draft={readerSession.drafts.get(activeTab.id)}
          onStashDraft={(d) => stashDraft(activeTab.id, d)}
          onDirtyChange={(d) => handleTabDirty(activeTab.id, d)}
          onSaved={(h, n, f) => handleTabSaved(activeTab.id, h, n, f)}
          onOpenTextTab={(name, text) =>
            openEntries([{ file: new File([text], name, { type: 'text/plain;charset=utf-8' }), handle: null }])
          }
          onNotify={onNotify}
        />
      ) : (
        <LargeTextPane
          toolbarSlot={compact ? toolbarSlot : null}
          statusOverlay={compact}
          onEditorEscape={focus ? exitFocus : undefined}
          key={activeTab.id}
          tabId={activeTab.id}
          file={activeTab.file}
          handle={activeTab.handle}
          filename={activeTab.name}
          kind={activeTab.kind}
          saveActionRef={saveActionRef}
          draft={readerSession.drafts.get(activeTab.id)}
          onStashDraft={(d) => stashDraft(activeTab.id, d)}
          onDirtyChange={(d) => handleTabDirty(activeTab.id, d)}
          onSaved={(h, n, f) => handleTabSaved(activeTab.id, h, n, f)}
          onNotify={onNotify}
          autoSave={autoSave}
          gotoLine={gotoReq && gotoReq.tabId === activeTab.id ? gotoReq : null}
        />
      )}

      {/* 全局拖拽覆盖层 */}
      {dragActive && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-sky-300 bg-[#050814]/88 backdrop-blur-md">
          <div className="text-center">
            <Upload className="mx-auto h-10 w-10 text-sky-300" />
            <p className="mt-2 text-sm font-semibold text-white">
              {pick('松开鼠标即可本地秒开（支持多文件与大文件）', 'Drop files to open locally')}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default OmniReaderTool;
