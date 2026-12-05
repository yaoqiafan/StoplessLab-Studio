import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bold,
  BookOpen,
  CheckSquare,
  Cloud,
  Code,
  Columns2,
  Download,
  Eye,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Heading2,
  ImagePlus,
  PenLine,
  Pin,
  Search,
  Trash2,
  Unlink,
} from 'lucide-react';
import { optimizeImageForUpload } from '../../cms/imageOptimize';
import { MarkdownRenderer } from '../../components/MarkdownRenderer';
import { useLocale } from '../../i18n/LocaleContext';
import type { ToolPanelProps } from '../types';
import {
  buildNoteFileName,
  clearSavedDiskHandle,
  createStarterVaultState,
  dataUrlToAssetBytes,
  ensureDiskPermission,
  getSavedDiskHandle,
  isDiskAccessSupported,
  listAssetsFromIdb,
  loadVaultFromIdb,
  pickDiskDirectory,
  readVaultFromDisk,
  sanitizeFsName,
  saveAssetToIdb,
  saveSummaryFileToDisk,
  saveVaultToIdb,
  syncAssetsFromDiskToIdb,
  writeAllAssetsToDisk,
  writeAssetToDisk,
  writeVaultToDisk,
  type DiskDirectoryHandle,
} from '../vault/localStore';
import {
  extractAllTasks,
  toggleTaskInMarkdown,
  type ExtractedTask,
} from '../vault/summaryEngine';
import type {
  SyncReport,
  VaultAssetRecord,
  VaultNote,
  VaultProject,
  VaultState,
} from '../vault/types';
import { VaultSummaryView } from '../vault/VaultSummaryView';
import { VaultSyncView } from '../vault/VaultSyncView';

type MainTab = 'notes' | 'summary' | 'sync';

const PROJECT_COLORS = ['#818CF8', '#38BDF8', '#34D399', '#FBBF24', '#F472B6', '#A78BFA'];

const ProjectVaultTool: React.FC<ToolPanelProps> = ({ onNotify }) => {
  const { pick } = useLocale();
  const [mainTab, setMainTab] = useState<MainTab>('notes');
  const [state, setState] = useState<VaultState>(() => createStarterVaultState());
  const [ready, setReady] = useState(false);

  // 原生本地硬盘目录连接状态
  const diskSupported = useMemo(() => isDiskAccessSupported(), []);
  const [diskHandle, setDiskHandle] = useState<DiskDirectoryHandle | null>(null);
  const [savedDiskName, setSavedDiskName] = useState<string | null>(null);
  const [diskNeedReconnect, setDiskNeedReconnect] = useState(false);

  // 当前选中的项目与笔记
  const [activeProjId, setActiveProjId] = useState<string>('all');
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<'list' | 'editor'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [editorView, setEditorView] = useState<'write' | 'split' | 'preview'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'write' : 'split',
  );

  // 新建项目内联表单
  const [showNewProj, setShowNewProj] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjColor, setNewProjColor] = useState(PROJECT_COLORS[1]);

  // 本地图片 ObjectURL 缓存（将 ../_assets/xxx.webp 映射为浏览器本地 blob URL）
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const assetUrlsRef = useRef<Record<string, string>>({});
  const [insertingImg, setInsertingImg] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const diskWriteTimerRef = useRef<number | null>(null);

  const hydrateAssetUrls = useCallback((records: VaultAssetRecord[]) => {
    setAssetUrls((prev) => {
      const next = { ...prev };
      for (const rec of records) {
        if (!next[rec.fileName]) {
          const blob = new Blob([rec.bytes], { type: rec.mimeType || 'image/webp' });
          next[rec.fileName] = URL.createObjectURL(blob);
        }
      }
      assetUrlsRef.current = next;
      return next;
    });
  }, []);

  const resolveVaultImageSrc = useCallback(
    (rawSrc: string): string | null => {
      const m = rawSrc.match(/^(?:\.\.\/)?_assets\/([a-zA-Z0-9._-]+)$/);
      if (!m) return null;
      return assetUrls[m[1]] ?? null;
    },
    [assetUrls],
  );

  // 初始加载：先读取本地 IndexedDB（含本地图片库），并检查是否曾绑定桌面硬盘文件夹
  useEffect(() => {
    let active = true;
    (async () => {
      const [idbState, idbAssets] = await Promise.all([loadVaultFromIdb(), listAssetsFromIdb()]);
      if (!active) return;
      setState(idbState);
      setActiveNoteId(idbState.notes[0]?.id ?? null);
      hydrateAssetUrls(idbAssets);

      if (diskSupported) {
        const savedHandle = await getSavedDiskHandle();
        if (savedHandle && active) {
          setSavedDiskName(savedHandle.name);
          const granted = await ensureDiskPermission(savedHandle, false);
          if (granted && active) {
            setDiskHandle(savedHandle);
            const [diskData, diskAssets] = await Promise.all([
              readVaultFromDisk(savedHandle),
              syncAssetsFromDiskToIdb(savedHandle),
            ]);
            if (active && diskAssets.length > 0) hydrateAssetUrls(diskAssets);
            if (diskData && active) {
              setState(diskData);
              setActiveNoteId(diskData.notes[0]?.id ?? null);
              await saveVaultToIdb(diskData);
            }
          } else if (active) {
            setDiskNeedReconnect(true);
          }
        }
      }
      if (active) setReady(true);
    })();
    return () => {
      active = false;
      if (diskWriteTimerRef.current) window.clearTimeout(diskWriteTimerRef.current);
      Object.values(assetUrlsRef.current).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [diskSupported, hydrateAssetUrls]);

  // 统一本地持久化（IndexedDB 实时落库 + 若已绑定硬盘目录则防抖写入真实 .md 文件）
  const persistState = useCallback(
    (next: VaultState, immediateDisk = false) => {
      setState(next);
      void saveVaultToIdb(next);
      if (!diskHandle) return;
      if (diskWriteTimerRef.current) window.clearTimeout(diskWriteTimerRef.current);
      const flush = () => {
        void writeVaultToDisk(diskHandle, next).catch((err) => {
          onNotify(
            `${pick('硬盘写入提示：', 'Disk write note: ')}${err instanceof Error ? err.message : String(err)}`,
          );
        });
      };
      if (immediateDisk) flush();
      else diskWriteTimerRef.current = window.setTimeout(flush, 450);
    },
    [diskHandle, onNotify, pick],
  );

  // 绑定新的本地硬盘文件夹
  const handleBindDiskFolder = async () => {
    try {
      const handle = await pickDiskDirectory();
      setDiskHandle(handle);
      setSavedDiskName(handle.name);
      setDiskNeedReconnect(false);

      const existing = await readVaultFromDisk(handle);
      if (existing) {
        const diskAssets = await syncAssetsFromDiskToIdb(handle);
        if (diskAssets.length > 0) hydrateAssetUrls(diskAssets);
        setState(existing);
        setActiveNoteId(existing.notes[0]?.id ?? null);
        await saveVaultToIdb(existing);
        onNotify(
          pick(
            `已连接本地目录「${handle.name}」，读取 ${existing.projects.length} 个项目 / ${existing.notes.length} 篇 .md 笔记`,
            `Connected folder "${handle.name}" (${existing.notes.length} notes)`,
          ),
        );
      } else {
        await writeVaultToDisk(handle, state);
        const allAssets = await listAssetsFromIdb();
        await writeAllAssetsToDisk(handle, allAssets);
        onNotify(
          pick(
            `已绑定目录「${handle.name}」，现有笔记与图片已自动落盘为真实 .md / _assets`,
            `Bound folder "${handle.name}" and exported local .md & _assets`,
          ),
        );
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  // 一键恢复上次绑定的硬盘目录授权
  const handleReconnectDisk = async () => {
    const saved = await getSavedDiskHandle();
    if (!saved) {
      await handleBindDiskFolder();
      return;
    }
    const granted = await ensureDiskPermission(saved, true);
    if (!granted) {
      onNotify(pick('未授予本地目录读写权限', 'Directory permission denied'));
      return;
    }
    setDiskHandle(saved);
    setDiskNeedReconnect(false);
    const existing = await readVaultFromDisk(saved);
    const diskAssets = await syncAssetsFromDiskToIdb(saved);
    if (diskAssets.length > 0) hydrateAssetUrls(diskAssets);
    if (existing) {
      setState(existing);
      setActiveNoteId(existing.notes[0]?.id ?? null);
      await saveVaultToIdb(existing);
    }
    onNotify(pick(`已恢复直连本地目录「${saved.name}」`, `Reconnected "${saved.name}"`));
  };

  const handleDisconnectDisk = async () => {
    await clearSavedDiskHandle();
    setDiskHandle(null);
    setSavedDiskName(null);
    setDiskNeedReconnect(false);
    onNotify(pick('已断开硬盘直连（原硬盘 .md 文件已完整保留）', 'Disconnected disk folder'));
  };

  // 新建项目分类
  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newProjName.trim();
    if (!name) return;
    const now = new Date().toISOString();
    const id = `proj-${Date.now().toString(36)}`;
    const proj: VaultProject = {
      id,
      name,
      folderName: sanitizeFsName(name, id),
      color: newProjColor,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    const next: VaultState = {
      ...state,
      projects: [...state.projects, proj],
    };
    persistState(next, true);
    setActiveProjId(id);
    setNewProjName('');
    setShowNewProj(false);
    onNotify(pick(`已创建项目分类「${name}」`, `Created project "${name}"`));
  };

  const handleDeleteProject = (proj: VaultProject) => {
    if (state.projects.length <= 1) {
      onNotify(pick('至少需保留一个项目分类', 'Keep at least one project'));
      return;
    }
    const now = new Date().toISOString();
    const removedNotes = state.notes.filter((n) => n.projectId === proj.id);
    const next: VaultState = {
      ...state,
      projects: state.projects.filter((p) => p.id !== proj.id),
      notes: state.notes.filter((n) => n.projectId !== proj.id),
      tombstones: [
        ...state.tombstones,
        { id: proj.id, kind: 'project', deletedAt: now },
        ...removedNotes.map((n) => ({ id: n.id, kind: 'note' as const, deletedAt: now })),
      ],
    };
    persistState(next, true);
    if (activeProjId === proj.id) setActiveProjId('all');
    if (removedNotes.some((n) => n.id === activeNoteId)) {
      setActiveNoteId(next.notes[0]?.id ?? null);
    }
    onNotify(pick(`已删除项目「${proj.name}」`, `Deleted project "${proj.name}"`));
  };

  // 新建笔记
  const handleCreateNote = () => {
    const targetProjId =
      activeProjId !== 'all' ? activeProjId : state.projects[0]?.id;
    if (!targetProjId) {
      onNotify(pick('请先创建一个项目分类', 'Create a project first'));
      return;
    }
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const id = `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const note: VaultNote = {
      id,
      projectId: targetProjId,
      title: pick(`${today} 项目记录`, `${today} Project Note`),
      date: today,
      tags: [],
      content: '## 今日进展\n\n- [ ] 待办事项 1\n',
      createdAt: now,
      updatedAt: now,
    };
    note.fileName = buildNoteFileName(note);
    const next: VaultState = {
      ...state,
      notes: [note, ...state.notes],
    };
    persistState(next, true);
    setActiveNoteId(id);
    setMobilePane('editor');
    setMainTab('notes');
  };

  const activeNote = useMemo(
    () => state.notes.find((n) => n.id === activeNoteId) ?? null,
    [activeNoteId, state.notes],
  );

  const updateActiveNote = (patch: Partial<VaultNote>) => {
    if (!activeNote) return;
    const now = new Date().toISOString();
    const nextNotes = state.notes.map((n) =>
      n.id === activeNote.id ? { ...n, ...patch, updatedAt: now } : n,
    );
    persistState({ ...state, notes: nextNotes });
  };

  const handleDeleteActiveNote = () => {
    if (!activeNote) return;
    const now = new Date().toISOString();
    const remaining = state.notes.filter((n) => n.id !== activeNote.id);
    const next: VaultState = {
      ...state,
      notes: remaining,
      tombstones: [
        ...state.tombstones,
        { id: activeNote.id, kind: 'note', deletedAt: now },
      ],
    };
    persistState(next, true);
    setActiveNoteId(remaining[0]?.id ?? null);
    setMobilePane('list');
    onNotify(pick('已删除该笔记', 'Note deleted'));
  };

  const insertSnippet = (snippet: string) => {
    if (!activeNote) return;
    const el = textareaRef.current;
    const curr = activeNote.content;
    if (!el) {
      updateActiveNote({ content: `${curr}\n${snippet}` });
      return;
    }
    const start = el.selectionStart ?? curr.length;
    const end = el.selectionEnd ?? curr.length;
    const nextContent = curr.slice(0, start) + snippet + curr.slice(end);
    updateActiveNote({ content: nextContent });
    window.setTimeout(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    }, 10);
  };

  // 汇总看板勾选待办 -> 精准回写原笔记并自动写盘
  const handleToggleTask = (task: ExtractedTask) => {
    const target = state.notes.find((n) => n.id === task.noteId);
    if (!target) return;
    const nextContent = toggleTaskInMarkdown(target.content, task.lineIndex);
    const now = new Date().toISOString();
    const nextNotes = state.notes.map((n) =>
      n.id === target.id ? { ...n, content: nextContent, updatedAt: now } : n,
    );
    persistState({ ...state, notes: nextNotes }, true);
    onNotify(
      task.done
        ? pick('已恢复为待办并同步原笔记', 'Marked open in source note')
        : pick('已完成待办并同步回写原笔记', 'Completed & saved back to source note'),
    );
  };

  const handleSaveSummaryToDisk = async (fileName: string, markdown: string) => {
    if (!diskHandle) return;
    const rel = await saveSummaryFileToDisk(diskHandle, fileName, markdown);
    onNotify(`${pick('汇总报告已存入本地硬盘：', 'Saved summary to disk: ')}${rel}`);
  };

  const handleSyncComplete = async (nextState: VaultState, _report: SyncReport) => {
    setState(nextState);
    await saveVaultToIdb(nextState);
    const allAssets = await listAssetsFromIdb();
    hydrateAssetUrls(allAssets);
    if (diskHandle) {
      await writeVaultToDisk(diskHandle, nextState);
      await writeAllAssetsToDisk(diskHandle, allAssets);
    }
    if (!nextState.notes.some((n) => n.id === activeNoteId)) {
      setActiveNoteId(nextState.notes[0]?.id ?? null);
    }
  };

  /** 本地图片压缩转 WebP -> 存 IndexedDB + 硬盘 _assets/ -> 插入标准相对路径 ![alt](../_assets/xxx.webp) */
  const handleInsertLocalImages = async (files: FileList | File[]) => {
    if (!activeNote) return;
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) return;

    setInsertingImg(true);
    try {
      const snippets: string[] = [];
      let totalBytes = 0;

      for (const file of list) {
        const opt = await optimizeImageForUpload(file, { maxWidth: 1400, quality: 0.82 });
        const { bytes, mimeType, ext } = dataUrlToAssetBytes(opt.dataUrl);
        const fileName = `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}${ext}`;
        const record: VaultAssetRecord = {
          fileName,
          mimeType,
          sizeBytes: bytes.byteLength,
          bytes,
          createdAt: new Date().toISOString(),
        };
        await saveAssetToIdb(record);
        if (diskHandle) {
          await writeAssetToDisk(diskHandle, record);
        }
        hydrateAssetUrls([record]);
        totalBytes += bytes.byteLength;
        const alt = file.name.replace(/\.[^.]+$/, '').replace(/[\[\]()]/g, '') || 'image';
        snippets.push(`![${alt}](../_assets/${fileName})`);
      }

      insertSnippet(`\n${snippets.join('\n\n')}\n`);
      const kb = (totalBytes / 1024).toFixed(1);
      onNotify(
        pick(
          `已压缩并插入 ${snippets.length} 张本地图片（${kb} KB，0 上云）`,
          `Inserted ${snippets.length} local image(s) (${kb} KB)`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setInsertingImg(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleEditorPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imgFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imgFiles.push(file);
      }
    }
    if (imgFiles.length > 0) {
      e.preventDefault();
      void handleInsertLocalImages(imgFiles);
    }
  };

  const handleEditorDrop = (e: React.DragEvent<HTMLTextAreaElement>) => {
    if (e.dataTransfer?.files?.length) {
      const imgs = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
      if (imgs.length > 0) {
        e.preventDefault();
        void handleInsertLocalImages(imgs);
      }
    }
  };

  const handleExportLocalJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stopless-vault-local-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(pick('已导出本地全库 JSON 备份', 'Exported local JSON backup'));
  };

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.notes
      .filter((n) => {
        if (activeProjId !== 'all' && n.projectId !== activeProjId) return false;
        if (!q) return true;
        return (
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [activeProjId, searchQuery, state.notes]);

  const openTaskCount = useMemo(
    () => extractAllTasks(state).filter((t) => !t.done).length,
    [state],
  );

  const projMap = useMemo(() => new Map(state.projects.map((p) => [p.id, p])), [state.projects]);

  if (!ready) {
    return (
      <div className="flex h-64 items-center justify-center text-xs text-slate-400">
        {pick('正在加载本地私有知识库...', 'Loading local vault...')}
      </div>
    );
  }

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* 顶部模式切换（手机端单行 3 等分分段条） + 本地存储状态栏 */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between rounded-2xl border border-white/10 bg-white/[0.025] p-2 sm:p-2.5">
        <div className="grid grid-cols-3 gap-1 sm:flex sm:flex-wrap sm:items-center sm:gap-1.5">
          {(
            [
              ['notes', BookOpen, pick(`笔记 (${state.notes.length})`, `Notes (${state.notes.length})`), pick(`项目笔记 (${state.notes.length})`, `Notes (${state.notes.length})`)],
              ['summary', BarChart3, pick(`汇总 · ${openTaskCount}`, `Rollup · ${openTaskCount}`), pick(`汇总中心 · ${openTaskCount} 待办`, `Rollup · ${openTaskCount}`)],
              ['sync', Cloud, pick('COS 同步', 'COS Sync'), pick('COS 加密同步', 'COS E2EE Sync')],
            ] as const
          ).map(([id, Icon, shortLabel, fullLabel]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMainTab(id)}
              className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-xl px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                mainTab === id
                  ? 'bg-gradient-to-r from-indigo-200 via-white to-sky-200 text-[#05060B] font-semibold'
                  : 'border border-white/10 bg-white/[0.03] text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">{shortLabel}</span>
              <span className="hidden sm:inline">{fullLabel}</span>
            </button>
          ))}
        </div>

        {/* 本地存储引擎状态（硬盘直连 / 恢复授权 / 导出备份） */}
        <div className="flex items-center justify-between sm:justify-end gap-1.5 text-xs">
          {diskHandle ? (
            <div className="inline-flex min-w-0 items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-1.5 text-[11px] text-emerald-200">
              <HardDrive className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-[160px] truncate">
                {pick('硬盘直连：', 'Disk: ')}
                {diskHandle.name}
              </span>
              <button
                type="button"
                onClick={() => void handleDisconnectDisk()}
                title={pick('断开硬盘直连', 'Disconnect disk')}
                className="ml-1 text-emerald-300/70 hover:text-white cursor-pointer"
              >
                <Unlink className="h-3 w-3" />
              </button>
            </div>
          ) : diskNeedReconnect && savedDiskName ? (
            <button
              type="button"
              onClick={() => void handleReconnectDisk()}
              className="inline-flex min-w-0 items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {pick(`恢复目录「${savedDiskName}」`, `Reconnect "${savedDiskName}"`)}
              </span>
            </button>
          ) : diskSupported ? (
            <button
              type="button"
              onClick={() => void handleBindDiskFolder()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/12 px-2.5 sm:px-3 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/22 cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span>{pick('绑定本地硬盘文件夹', 'Bind Local Folder')}</span>
            </button>
          ) : (
            <span className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-400">
              {pick('本机私有存储 (0 上云)', 'Local Private Vault')}
            </span>
          )}

          <button
            type="button"
            onClick={handleExportLocalJson}
            title={pick('导出本地 JSON 备份', 'Export local JSON backup')}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{pick('备份', 'Backup')}</span>
          </button>
        </div>
      </div>

      {/* 主视图分流 */}
      {mainTab === 'summary' ? (
        <VaultSummaryView
          state={state}
          diskConnected={Boolean(diskHandle)}
          resolveImageSrc={resolveVaultImageSrc}
          onToggleTask={handleToggleTask}
          onSaveSummaryToDisk={handleSaveSummaryToDisk}
          onJumpToNote={(noteId) => {
            setActiveNoteId(noteId);
            setMobilePane('editor');
            setMainTab('notes');
          }}
          onNotify={onNotify}
        />
      ) : mainTab === 'sync' ? (
        <VaultSyncView
          state={state}
          onSyncComplete={handleSyncComplete}
          onNotify={onNotify}
        />
      ) : (
        /* 项目笔记主工作区（桌面左右分栏，手机主从切换免长滚动） */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* 左侧：项目分类树 + 笔记列表（手机处于编辑态时隐藏） */}
          <div
            className={`lg:col-span-4 space-y-3 ${
              mobilePane === 'editor' ? 'hidden lg:block' : 'block'
            }`}
          >
            {/* 项目分类卡片（手机端横向单行滑动不占屏） */}
            <div className="rounded-2xl border border-white/10 bg-black/30 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {pick('项目分类', 'Projects')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowNewProj((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2 py-1 text-[11px] text-sky-200 hover:bg-white/12 cursor-pointer"
                >
                  <FolderPlus className="h-3 w-3" />
                  <span>{pick('新建项目', 'New')}</span>
                </button>
              </div>

              {showNewProj && (
                <form
                  onSubmit={handleCreateProject}
                  className="rounded-xl border border-sky-400/25 bg-sky-500/[0.06] p-2.5 space-y-2"
                >
                  <input
                    value={newProjName}
                    onChange={(e) => setNewProjName(e.target.value)}
                    placeholder={pick('项目名称（如 PF.AutoFramework）', 'Project name...')}
                    className="w-full rounded-lg border border-white/12 bg-black/50 px-2.5 py-2 text-xs text-white outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {PROJECT_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setNewProjColor(c)}
                          className={`h-4 w-4 rounded-full cursor-pointer transition-transform ${
                            newProjColor === c ? 'scale-125 ring-2 ring-white' : ''
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <button
                      type="submit"
                      className="rounded-lg bg-sky-300 px-3 py-1 text-[11px] font-semibold text-[#05060B] cursor-pointer"
                    >
                      {pick('创建', 'Add')}
                    </button>
                  </div>
                </form>
              )}

              <div className="flex flex-nowrap overflow-x-auto gap-1.5 pb-0.5 sm:flex-wrap sm:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <button
                  type="button"
                  onClick={() => setActiveProjId('all')}
                  className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs cursor-pointer transition-colors ${
                    activeProjId === 'all'
                      ? 'bg-indigo-300 text-[#05060B] font-semibold'
                      : 'border border-white/10 bg-white/[0.03] text-slate-300 hover:text-white'
                  }`}
                >
                  {pick(`全部 (${state.notes.length})`, `All (${state.notes.length})`)}
                </button>
                {state.projects.map((p) => {
                  const cnt = state.notes.filter((n) => n.projectId === p.id).length;
                  const active = activeProjId === p.id;
                  return (
                    <div
                      key={p.id}
                      className={`group inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                        active
                          ? 'border-sky-300/60 bg-sky-500/18 text-white font-semibold'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/20'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveProjId(p.id)}
                        className="inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: p.color }}
                        />
                        <span className="max-w-[110px] truncate">{p.name}</span>
                        <span className="font-mono-tabular text-[10px] text-slate-400">{cnt}</span>
                      </button>
                      {state.projects.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteProject(p)}
                          title={pick('删除项目', 'Delete project')}
                          className="text-slate-500 hover:text-rose-300 cursor-pointer"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 笔记搜索与清单 */}
            <div className="rounded-2xl border border-white/10 bg-black/30 p-3 space-y-2.5">
              <div className="flex items-center gap-2">
                <div className="flex flex-1 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-2 sm:py-1.5">
                  <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={pick('搜索笔记/标签...', 'Search notes...')}
                    className="w-full bg-transparent text-xs text-white placeholder-slate-500 outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleCreateNote}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-3 py-2 sm:py-1.5 text-xs font-semibold text-[#05060B] cursor-pointer"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span>{pick('写笔记', 'New')}</span>
                </button>
              </div>

              <div className="space-y-1.5 lg:max-h-[44vh] lg:overflow-y-auto pr-0.5">
                {filteredNotes.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    {pick('暂无匹配笔记，点击右上角「写笔记」开始记录', 'No matching notes')}
                  </div>
                ) : (
                  filteredNotes.map((n) => {
                    const proj = projMap.get(n.projectId);
                    const active = activeNoteId === n.id;
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setActiveNoteId(n.id);
                          setMobilePane('editor');
                        }}
                        className={`w-full rounded-xl border p-3 sm:p-2.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-sky-300/45 bg-sky-500/12 text-white'
                            : 'border-white/8 bg-white/[0.02] text-slate-300 hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5 text-[10px]">
                          <span className="inline-flex items-center gap-1 truncate text-slate-400">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: proj?.color ?? '#818CF8' }}
                            />
                            <span className="truncate">{proj?.name ?? '未分组'}</span>
                          </span>
                          <span className="font-mono-tabular shrink-0 text-slate-500">
                            {n.pinned ? '📌 ' : ''}
                            {n.date}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs font-semibold">{n.title}</p>
                        {n.tags.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {n.tags.slice(0, 3).map((t) => (
                              <span
                                key={t}
                                className="rounded bg-white/8 px-1.5 py-0.5 text-[9px] text-indigo-200"
                              >
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* 右侧：Markdown 笔记编辑器与实时预览（手机处于列表态时隐藏） */}
          <div
            className={`lg:col-span-8 ${
              mobilePane === 'list' ? 'hidden lg:block' : 'block'
            }`}
          >
            {/* 手机端返回笔记列表条 */}
            <div className="mb-2.5 flex items-center justify-between lg:hidden">
              <button
                type="button"
                onClick={() => setMobilePane('list')}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-white/12 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{pick('返回笔记列表', 'Back to Notes')}</span>
              </button>
              <span className="text-[11px] text-slate-500">
                {pick('实时自动本地保存', 'Auto-saved locally')}
              </span>
            </div>
            {!activeNote ? (
              <div className="flex h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-white/12 text-xs text-slate-500 gap-3">
                <span>{pick('选择左侧笔记，或点击新建一篇项目笔记', 'Select or create a note')}</span>
                <button
                  type="button"
                  onClick={handleCreateNote}
                  className="rounded-xl bg-indigo-400/20 border border-indigo-400/35 px-4 py-2 text-xs font-semibold text-indigo-100 cursor-pointer"
                >
                  + {pick('新建项目笔记', 'Create Note')}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {/* 标题与归属栏 */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      value={activeNote.title}
                      onChange={(e) => updateActiveNote({ title: e.target.value })}
                      placeholder={pick('笔记标题...', 'Note title...')}
                      className="min-w-0 flex-1 bg-transparent text-base sm:text-lg font-bold text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => updateActiveNote({ pinned: !activeNote.pinned })}
                      title={pick('置顶笔记', 'Pin note')}
                      className={`rounded-lg border p-1.5 cursor-pointer ${
                        activeNote.pinned
                          ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                          : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteActiveNote}
                      title={pick('删除笔记', 'Delete note')}
                      className="rounded-lg border border-rose-400/25 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <select
                      value={activeNote.projectId}
                      onChange={(e) => updateActiveNote({ projectId: e.target.value })}
                      className="rounded-xl border border-white/10 bg-[#0b0f1c] px-2.5 py-1.5 text-xs text-white outline-none"
                    >
                      {state.projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={activeNote.date}
                      onChange={(e) => updateActiveNote({ date: e.target.value })}
                      className="font-mono-tabular rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none"
                    />
                    <input
                      value={activeNote.tags.join(', ')}
                      onChange={(e) =>
                        updateActiveNote({
                          tags: e.target.value
                            .split(/[,，\s]+/)
                            .map((s) => s.replace(/^#/, '').trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder={pick('标签（逗号分隔，如 bug, PLC）', 'Tags (comma-separated)')}
                      className="rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-indigo-100 placeholder-slate-500 outline-none"
                    />
                  </div>
                </div>

                {/* Markdown 编辑器 + 实时分屏预览 */}
                <div className="overflow-hidden rounded-2xl border border-white/12 bg-black/40">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.025] px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => insertSnippet('\n## 章节标题\n')}
                        className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                        title="H2"
                      >
                        <Heading2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippet('**重点内容**')}
                        className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                        title="Bold"
                      >
                        <Bold className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippet('\n- [ ] 待办事项\n')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                        title={pick('插入待办（自动进入汇总看板）', 'Insert task checkbox')}
                      >
                        <CheckSquare className="h-3 w-3" />
                        <span>{pick('插入待办', 'Task')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippet('\n```csharp\n// code\n```\n')}
                        className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                        title="Code"
                      >
                        <Code className="h-3.5 w-3.5" />
                      </button>
                      <input
                        ref={imageInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={(e) => {
                          if (e.target.files?.length) void handleInsertLocalImages(e.target.files);
                        }}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={insertingImg}
                        onClick={() => imageInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-400/25 bg-sky-500/10 px-2 py-1 text-[11px] text-sky-200 hover:bg-sky-500/20 disabled:opacity-50 cursor-pointer"
                        title={pick('插入本地图片（亦支持 Ctrl+V 粘贴截图或拖入）', 'Insert local image (or Ctrl+V paste)')}
                      >
                        <ImagePlus className="h-3 w-3" />
                        <span>{insertingImg ? pick('处理中...', 'Adding...') : pick('插图', 'Image')}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-black/40 p-0.5 text-[11px]">
                      {(
                        [
                          ['write', PenLine, pick('编辑', 'Write'), false],
                          ['split', Columns2, pick('分屏', 'Split'), true],
                          ['preview', Eye, pick('预览', 'Preview'), false],
                        ] as const
                      ).map(([mode, Icon, label, hideOnMobile]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setEditorView(mode)}
                          className={`${hideOnMobile ? 'hidden md:inline-flex' : 'inline-flex'} items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                            editorView === mode
                              ? 'bg-indigo-300 text-[#05060B] font-semibold'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <Icon className="h-3 w-3" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div
                    className={`grid min-h-[340px] ${
                      editorView === 'split'
                        ? 'grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/10'
                        : 'grid-cols-1'
                    }`}
                  >
                    {editorView !== 'preview' && (
                      <textarea
                        ref={textareaRef}
                        value={activeNote.content}
                        onChange={(e) => updateActiveNote({ content: e.target.value })}
                        onPaste={handleEditorPaste}
                        onDrop={handleEditorDrop}
                        onDragOver={(e) => {
                          if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
                        }}
                        placeholder={pick(
                          '支持 Markdown、Ctrl+V 直接粘贴截图或拖入图片；写 "- [ ] 待办" 自动进入汇总看板...',
                          'Write in Markdown, paste (Ctrl+V) or drop images; "- [ ] task" appears in Rollup.',
                        )}
                        className="font-mono-tabular min-h-[340px] w-full resize-y bg-transparent p-4 text-xs sm:text-sm leading-relaxed text-slate-100 placeholder-slate-600 outline-none"
                      />
                    )}
                    {editorView !== 'write' && (
                      <div className="max-h-[440px] overflow-y-auto bg-[#070a14]/75 p-4">
                        <MarkdownRenderer
                          markdown={activeNote.content}
                          resolveImageSrc={resolveVaultImageSrc}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ProjectVaultTool;
