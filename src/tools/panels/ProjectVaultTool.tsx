import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Bold,
  BookmarkPlus,
  BookOpen,
  CheckSquare,
  Cloud,
  Code,
  Columns2,
  Eye,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Heading2,
  History,
  ImagePlus,
  LayoutTemplate,
  Link2,
  Network,
  PenLine,
  Pin,
  Printer,
  Search,
  Table2,
  Trash2,
  Unlink,
  Workflow,
} from 'lucide-react';
import { optimizeImageForUpload } from '../../cms/imageOptimize';
import { MarkdownRenderer } from '../../components/MarkdownRenderer';
import { useLocale } from '../../i18n/LocaleContext';
import type { ToolPanelProps } from '../types';
import {
  extractWikiLinks,
  findBacklinksForNote,
  findNoteByWikiTarget,
} from '../vault/backlinks';
import {
  exportFullVaultZip,
  exportMarkdownToPrintPdf,
  exportSingleNoteZip,
  openMobilePrintWindow,
} from '../vault/exportUtils';
import { mergeEditsDuringSync } from '../vault/syncEngine';
import {
  buildNoteFileName,
  clearSavedDiskHandle,
  createStarterVaultState,
  dataUrlToAssetBytes,
  deleteAssetFromDisk,
  deleteAssetFromIdb,
  applyEmergencyNoteBackup,
  clearEmergencyNoteBackup,
  ensureDiskPermission,
  extractAssetFileNamesFromMarkdown,
  getSavedDiskHandle,
  isDiskAccessSupported,
  listAssetsFromIdb,
  loadVaultFromIdb,
  pickDiskDirectory,
  readVaultFromDisk,
  reconcileVaultWithDisk,
  sanitizeFsName,
  saveAssetToIdb,
  saveSummaryFileToDisk,
  saveVaultToIdb,
  syncAssetsFromDiskToIdb,
  writeAllAssetsToDisk,
  writeAssetToDisk,
  writeEmergencyNoteBackup,
  writeVaultToDisk,
  VaultLoadError,
  type DiskDirectoryHandle,
} from '../vault/localStore';
import {
  extractAllTasks,
  toggleTaskInMarkdown,
  type ExtractedTask,
} from '../vault/summaryEngine';
import { BUILTIN_VAULT_TEMPLATES, instantiateTemplate } from '../vault/templates';
import type {
  SyncReport,
  VaultAssetRecord,
  VaultNote,
  VaultNoteSnapshot,
  VaultProject,
  VaultState,
  VaultTemplate,
} from '../vault/types';
import { VaultQuickSearchModal } from '../vault/VaultQuickSearchModal';
import { RichDocEditor, type InsertedLocalImage } from '../vault/RichDocEditor';
import { VaultSnapshotsModal } from '../vault/VaultSnapshotsModal';
import { VaultSummaryView } from '../vault/VaultSummaryView';
import { VaultSyncView } from '../vault/VaultSyncView';
import { VaultTrashAssetsModal } from '../vault/VaultTrashAssetsModal';

// 3D 星图依赖 three，按需加载
const VaultGraphView = React.lazy(() =>
  import('../vault/VaultGraphView').then((m) => ({ default: m.VaultGraphView })),
);

type MainTab = 'notes' | 'graph' | 'summary' | 'sync';
type EditorMode = 'doc' | 'write' | 'split' | 'preview';

const EDITOR_MODE_KEY = 'stopless_vault_editor_mode_v1';

function loadInitialEditorMode(): EditorMode {
  if (typeof window === 'undefined') return 'doc';
  try {
    const saved = window.localStorage.getItem(EDITOR_MODE_KEY);
    if (saved === 'doc' || saved === 'write' || saved === 'split' || saved === 'preview') {
      if (saved === 'split' && window.innerWidth < 768) return 'doc';
      return saved;
    }
  } catch {
    // ignore
  }
  return 'doc';
}

interface WikiSuggestState {
  query: string;
  startIdx: number;
  endIdx: number;
  activeIdx: number;
}

const PROJECT_COLORS = ['#818CF8', '#38BDF8', '#34D399', '#FBBF24', '#F472B6', '#A78BFA'];
const MAX_SNAPSHOTS_PER_NOTE = 15;
const AUTO_SNAPSHOT_COOLDOWN_MS = 2 * 60 * 1000;

function parseTagsInput(raw: string): string[] {
  return raw
    .split(/[,，\s]+/)
    .map((t) => t.replace(/^#/, '').trim())
    .filter(Boolean);
}

/** 标签输入：保留用户正在输入的原始文本（逗号/空格不会被立即吞掉），解析结果实时写回笔记 */
const TagsInput: React.FC<{
  noteId: string;
  tags: string[];
  placeholder: string;
  onCommit: (tags: string[]) => void;
}> = ({ noteId, tags, placeholder, onCommit }) => {
  const [draft, setDraft] = useState(() => tags.join(', '));
  const focusedRef = useRef(false);
  const tagsKey = tags.join('\u0000');

  useEffect(() => {
    setDraft(tags.join(', '));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  useEffect(() => {
    if (!focusedRef.current) setDraft(tags.join(', '));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagsKey]);

  return (
    <input
      value={draft}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onChange={(e) => {
        const val = e.target.value;
        setDraft(val);
        const parsed = parseTagsInput(val);
        if (parsed.join('\u0000') !== tagsKey) onCommit(parsed);
      }}
      onBlur={() => {
        focusedRef.current = false;
        setDraft(parseTagsInput(draft).join(', '));
      }}
      placeholder={placeholder}
      className="rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-indigo-100 placeholder-slate-500 outline-none"
    />
  );
};

const PERSIST_HINT_DISMISS_KEY = 'stopless_vault_persist_hint_dismissed_v1';

const ProjectVaultTool: React.FC<ToolPanelProps> = ({ onNotify }) => {
  const { locale, pick } = useLocale();
  const [mainTab, setMainTab] = useState<MainTab>('notes');
  const [state, setState] = useState<VaultState>(() => createStarterVaultState());
  const [ready, setReady] = useState(false);
  // 始终指向最新状态，供异步回调（图片压缩、同步完成等）读取，避免基于过期快照覆盖新编辑
  const stateRef = useRef<VaultState>(state);
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const pickRef = useRef(pick);
  pickRef.current = pick;
  // 浏览器是否授予持久存储（iPhone Safari 未授予时可能在 7 天未访问后清除本地数据）
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [persistHintDismissed, setPersistHintDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(PERSIST_HINT_DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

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
  const [editorView, setEditorView] = useState<EditorMode>(loadInitialEditorMode);

  const handleChangeEditorView = (next: EditorMode) => {
    setEditorView(next);
    try {
      window.localStorage.setItem(EDITOR_MODE_KEY, next);
    } catch {
      // ignore
    }
  };

  // 弹窗与面板状态
  const [showNewProj, setShowNewProj] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjColor, setNewProjColor] = useState(PROJECT_COLORS[1]);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showQuickSearch, setShowQuickSearch] = useState(false);
  const [showTrashAssets, setShowTrashAssets] = useState(false);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [wikiSuggest, setWikiSuggest] = useState<WikiSuggestState | null>(null);

  // 本地图片资产库与 ObjectURL 缓存
  const [allAssets, setAllAssets] = useState<VaultAssetRecord[]>([]);
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const assetUrlsRef = useRef<Record<string, string>>({});
  const [insertingImg, setInsertingImg] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const diskWriteTimerRef = useRef<number | null>(null);
  const idbTimerRef = useRef<number | null>(null);
  const pendingIdbRef = useRef<VaultState | null>(null);
  const pendingDiskRef = useRef<VaultState | null>(null);
  const diskQueueRef = useRef<Promise<void>>(Promise.resolve());
  const diskHandleRef = useRef<DiskDirectoryHandle | null>(null);
  // 本地库读取失败时暂停写入，防止用空库覆盖原有数据
  const idbBlockedRef = useRef(false);
  // 最近一次交给 IndexedDB 保存的笔记（按 id），用于计算尚未落库的改动
  const lastIdbNotesRef = useRef<Map<string, VaultNote>>(new Map());
  // 写入紧急备份时对应的状态；该状态成功落库后才清除备份
  const emergencyForRef = useRef<VaultState | null>(null);

  const flushIdb = useCallback(() => {
    if (idbTimerRef.current) {
      window.clearTimeout(idbTimerRef.current);
      idbTimerRef.current = null;
    }
    const pending = pendingIdbRef.current;
    pendingIdbRef.current = null;
    if (!pending || idbBlockedRef.current) return;
    lastIdbNotesRef.current = new Map(pending.notes.map((n) => [n.id, n]));
    void saveVaultToIdb(pending)
      .then(() => {
        if (emergencyForRef.current === pending) {
          emergencyForRef.current = null;
          clearEmergencyNoteBackup();
        }
      })
      .catch((err) => {
      onNotifyRef.current(
        `${pickRef.current('本地保存失败：', 'Local save failed: ')}${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }, []);

  /** 串行化硬盘写入：同一时间只有一次写盘，避免并发写入/清理互相干扰 */
  const flushDisk = useCallback(() => {
    if (diskWriteTimerRef.current) {
      window.clearTimeout(diskWriteTimerRef.current);
      diskWriteTimerRef.current = null;
    }
    const pending = pendingDiskRef.current;
    const handle = diskHandleRef.current;
    if (!pending || !handle) return;
    pendingDiskRef.current = null;
    diskQueueRef.current = diskQueueRef.current
      .then(() => writeVaultToDisk(handle, pending))
      .catch((err) => {
        onNotifyRef.current(
          `${pickRef.current('硬盘写入提示：', 'Disk write note: ')}${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }, []);

  // 关闭工具箱 / 切换页面 / 页面隐藏时立即落盘尚未写入的编辑，避免最后几秒的修改丢失
  useEffect(() => {
    const flushAll = () => {
      flushIdb();
      flushDisk();
    };
    // 刷新 / 关闭页面时异步的 IndexedDB 事务可能被浏览器中止：先同步写一份 localStorage 紧急备份
    const flushOnUnload = () => {
      const pending = pendingIdbRef.current;
      if (pending && !idbBlockedRef.current) {
        const changed = pending.notes.filter((n) => lastIdbNotesRef.current.get(n.id) !== n);
        if (changed.length > 0) {
          writeEmergencyNoteBackup(changed);
          emergencyForRef.current = pending;
        }
      }
      flushAll();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushOnUnload();
    };
    window.addEventListener('beforeunload', flushOnUnload);
    window.addEventListener('pagehide', flushOnUnload);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', flushOnUnload);
      window.removeEventListener('pagehide', flushOnUnload);
      document.removeEventListener('visibilitychange', onVisibility);
      flushAll();
    };
  }, [flushDisk, flushIdb]);

  const attachDiskHandle = useCallback((handle: DiskDirectoryHandle | null) => {
    diskHandleRef.current = handle;
    setDiskHandle(handle);
  }, []);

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

  const refreshAssetsFromIdb = useCallback(async () => {
    const list = await listAssetsFromIdb();
    setAllAssets(list);
    hydrateAssetUrls(list);
    return list;
  }, [hydrateAssetUrls]);

  const resolveVaultImageSrc = useCallback(
    (rawSrc: string): string | null => {
      const m = rawSrc.match(/^(?:\.\.\/|\.\/)?_assets\/([a-zA-Z0-9._-]+)$/);
      if (!m) return null;
      return assetUrls[m[1]] ?? null;
    },
    [assetUrls],
  );

  // 初始加载：读取 IndexedDB（笔记 + 图片库），并检测曾绑定的桌面硬盘文件夹
  useEffect(() => {
    let active = true;
    (async () => {
      let idbState: VaultState;
      try {
        idbState = await loadVaultFromIdb();
        // 合并上次页面卸载前来不及写入 IndexedDB 的编辑
        const recovered = applyEmergencyNoteBackup(idbState);
        if (recovered.applied > 0) {
          idbState = recovered.state;
          await saveVaultToIdb(idbState);
        }
        clearEmergencyNoteBackup();
      } catch (err) {
        idbBlockedRef.current = true;
        idbState = createStarterVaultState();
        onNotifyRef.current(
          err instanceof VaultLoadError
            ? `${err.message}${pickRef.current('（为防止覆盖原数据，已暂停本地保存，请刷新重试）', ' (saving paused to protect data; please reload)')}`
            : String(err),
        );
      }
      const idbAssets = await listAssetsFromIdb();
      if (!active) return;
      lastIdbNotesRef.current = new Map(idbState.notes.map((n) => [n.id, n]));
      stateRef.current = idbState;
      setState(idbState);
      setActiveNoteId(idbState.notes[0]?.id ?? null);
      setAllAssets(idbAssets);
      hydrateAssetUrls(idbAssets);

      // 申请持久存储，降低浏览器（尤其 iPhone Safari）自动清理本地数据的风险
      try {
        if (navigator.storage?.persisted) {
          let persisted = await navigator.storage.persisted();
          if (!persisted && navigator.storage.persist) persisted = await navigator.storage.persist();
          if (active) setStoragePersisted(persisted);
        }
      } catch {
        // 不支持时忽略
      }

      if (diskSupported) {
        const savedHandle = await getSavedDiskHandle();
        if (savedHandle && active) {
          setSavedDiskName(savedHandle.name);
          const granted = await ensureDiskPermission(savedHandle, false);
          if (granted && active) {
            attachDiskHandle(savedHandle);
            const [diskData, diskAssets] = await Promise.all([
              readVaultFromDisk(savedHandle),
              syncAssetsFromDiskToIdb(savedHandle),
            ]);
            if (active && diskAssets.length > 0) {
              const latest = await listAssetsFromIdb();
              if (active) {
                setAllAssets(latest);
                hydrateAssetUrls(latest);
              }
            }
            if (diskData && active) {
              // 合并而非直接覆盖：保留尚未落盘的浏览器端编辑，同时接收外部编辑器对 .md 的修改
              const { state: merged, needsDiskWrite } = reconcileVaultWithDisk(
                stateRef.current,
                diskData,
                'reopen',
              );
              stateRef.current = merged;
              setState(merged);
              setActiveNoteId(merged.notes[0]?.id ?? null);
              pendingIdbRef.current = merged;
              flushIdb();
              if (needsDiskWrite) {
                pendingDiskRef.current = merged;
                flushDisk();
              }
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
      Object.values(assetUrlsRef.current).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [attachDiskHandle, diskSupported, flushDisk, flushIdb, hydrateAssetUrls]);

  // 全局快捷键 Ctrl+K / Cmd+K 唤起跨项目快搜（捕获阶段拦截，避免与站内全局命令面板冲突）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setShowQuickSearch((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // 统一本地持久化：IndexedDB 节流保存（≤400ms）+ 若已绑定硬盘目录则防抖增量写入真实 .md 文件
  const persistState = useCallback(
    (next: VaultState, immediateDisk = false) => {
      stateRef.current = next;
      setState(next);
      pendingIdbRef.current = next;
      if (immediateDisk) {
        flushIdb();
      } else if (!idbTimerRef.current) {
        idbTimerRef.current = window.setTimeout(flushIdb, 400);
      }
      if (!diskHandleRef.current) return;
      pendingDiskRef.current = next;
      if (immediateDisk) {
        flushDisk();
      } else {
        if (diskWriteTimerRef.current) window.clearTimeout(diskWriteTimerRef.current);
        diskWriteTimerRef.current = window.setTimeout(flushDisk, 800);
      }
    },
    [flushDisk, flushIdb],
  );

  // 为指定笔记保存历史版本快照（手动/自动/回滚前保护）
  const appendSnapshot = useCallback(
    (
      baseState: VaultState,
      note: VaultNote,
      reason: VaultNoteSnapshot['reason'] = 'auto',
    ): VaultState => {
      const existing = baseState.snapshots?.[note.id] ?? [];
      const latest = existing[0];
      if (reason === 'auto') {
        if (latest && latest.content === note.content && latest.title === note.title) {
          return baseState;
        }
        if (latest) {
          const elapsed = Date.now() - Date.parse(latest.savedAt);
          if (!Number.isNaN(elapsed) && elapsed < AUTO_SNAPSHOT_COOLDOWN_MS) {
            return baseState;
          }
        }
      }
      const snap: VaultNoteSnapshot = {
        id: `snap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        noteId: note.id,
        title: note.title,
        content: note.content,
        savedAt: new Date().toISOString(),
        reason,
      };
      const nextList = [snap, ...existing].slice(0, MAX_SNAPSHOTS_PER_NOTE);
      return {
        ...baseState,
        snapshots: {
          ...(baseState.snapshots ?? {}),
          [note.id]: nextList,
        },
      };
    },
    [],
  );

  const activeNote = useMemo(
    () => state.notes.find((n) => n.id === activeNoteId) ?? null,
    [activeNoteId, state.notes],
  );

  const selectNoteWithAutoSnapshot = useCallback(
    (nextNoteId: string) => {
      if (activeNote && activeNote.id !== nextNoteId) {
        const withSnap = appendSnapshot(state, activeNote, 'auto');
        if (withSnap !== state) persistState(withSnap);
      }
      setActiveNoteId(nextNoteId);
      setWikiSuggest(null);
      setMobilePane('editor');
      setMainTab('notes');
    },
    [activeNote, appendSnapshot, persistState, state],
  );

  /** 将硬盘目录内容与当前浏览器数据合并后写回两端 */
  const adoptDiskFolder = async (handle: DiskDirectoryHandle, mode: 'bind' | 'reopen') => {
    flushIdb();
    const existing = await readVaultFromDisk(handle);
    await syncAssetsFromDiskToIdb(handle);
    const assets = await refreshAssetsFromIdb();
    attachDiskHandle(handle);
    if (existing) {
      const { state: merged, needsDiskWrite } = reconcileVaultWithDisk(stateRef.current, existing, mode);
      stateRef.current = merged;
      setState(merged);
      if (!merged.notes.some((n) => n.id === activeNoteId)) {
        setActiveNoteId(merged.notes[0]?.id ?? null);
      }
      pendingIdbRef.current = merged;
      flushIdb();
      if (needsDiskWrite) {
        pendingDiskRef.current = merged;
        flushDisk();
      }
    } else {
      pendingDiskRef.current = stateRef.current;
      flushDisk();
    }
    await diskQueueRef.current;
    await writeAllAssetsToDisk(handle, assets);
    return existing;
  };

  // 绑定新的本地硬盘文件夹（与现有笔记合并，不会丢弃浏览器中已有的内容）
  const handleBindDiskFolder = async () => {
    try {
      const handle = await pickDiskDirectory();
      setSavedDiskName(handle.name);
      setDiskNeedReconnect(false);
      const existing = await adoptDiskFolder(handle, 'bind');
      if (existing) {
        onNotify(
          pick(
            `已连接本地目录「${handle.name}」，与现有笔记合并后共 ${stateRef.current.projects.length} 个项目 / ${stateRef.current.notes.length} 篇笔记`,
            `Connected folder "${handle.name}" (${stateRef.current.notes.length} notes after merge)`,
          ),
        );
      } else {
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
    setDiskNeedReconnect(false);
    try {
      await adoptDiskFolder(saved, 'reopen');
      onNotify(pick(`已恢复直连本地目录「${saved.name}」`, `Reconnected "${saved.name}"`));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDisconnectDisk = async () => {
    flushDisk();
    await diskQueueRef.current;
    await clearSavedDiskHandle();
    attachDiskHandle(null);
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
      trash: [
        ...removedNotes.map((note) => ({ note, deletedAt: now })),
        ...(state.trash ?? []),
      ],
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
    onNotify(
      pick(
        `已删除项目「${proj.name}」（其下 ${removedNotes.length} 篇笔记已移入回收站）`,
        `Deleted project "${proj.name}" (${removedNotes.length} note(s) moved to Trash)`,
      ),
    );
  };

  // 新建笔记（支持从内置或自定义模板实例化）
  const handleCreateNote = (template?: VaultTemplate, customTitle?: string) => {
    const targetProjId = activeProjId !== 'all' ? activeProjId : state.projects[0]?.id;
    if (!targetProjId) {
      onNotify(pick('请先创建一个项目分类', 'Create a project first'));
      return;
    }
    const baseState = activeNote ? appendSnapshot(state, activeNote, 'auto') : state;
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const id = `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

    const tplData = template
      ? instantiateTemplate(template, today, locale)
      : {
          title: customTitle || pick(`${today} 项目记录`, `${today} Project Note`),
          tags: [],
          content: '## 今日进展\n\n- [ ] 待办事项 1\n',
        };

    const note: VaultNote = {
      id,
      projectId: targetProjId,
      title: customTitle || tplData.title,
      date: today,
      tags: tplData.tags,
      content: tplData.content,
      createdAt: now,
      updatedAt: now,
    };
    note.fileName = buildNoteFileName(note);
    const next: VaultState = {
      ...baseState,
      notes: [note, ...baseState.notes],
    };
    persistState(next, true);
    setActiveNoteId(id);
    setShowTemplates(false);
    setMobilePane('editor');
    setMainTab('notes');
    if (template) {
      onNotify(
        pick(`已套用模板「${template.name}」新建笔记`, `Created note from "${template.nameEn || template.name}"`),
      );
    }
  };

  const handleSaveCurrentAsTemplate = () => {
    if (!activeNote) return;
    const tplName = activeNote.title.trim().slice(0, 28) || pick('自定义模板', 'Custom Template');
    const customTpl: VaultTemplate = {
      id: `tpl-custom-${Date.now().toString(36)}`,
      name: tplName,
      description: pick(
        `自定义模板 · ${activeNote.tags.slice(0, 2).join(', ') || '通用结构'}`,
        'Saved custom template',
      ),
      defaultTitle: `{{date}} ${tplName}`,
      tags: [...activeNote.tags],
      content: activeNote.content,
      custom: true,
    };
    const next: VaultState = {
      ...state,
      templates: [customTpl, ...(state.templates ?? [])],
    };
    persistState(next, true);
    onNotify(pick(`已存为自定义模板「${tplName}」`, `Saved template "${tplName}"`));
  };

  const handleDeleteCustomTemplate = (tplId: string) => {
    const next: VaultState = {
      ...state,
      templates: (state.templates ?? []).filter((t) => t.id !== tplId),
    };
    persistState(next, true);
    onNotify(pick('已删除自定义模板', 'Custom template deleted'));
  };

  const updateNoteById = (noteId: string, patch: Partial<VaultNote>) => {
    const curr = stateRef.current;
    if (!curr.notes.some((n) => n.id === noteId)) return;
    const now = new Date().toISOString();
    const nextNotes = curr.notes.map((n) =>
      n.id === noteId ? { ...n, ...patch, updatedAt: now } : n,
    );
    persistState({ ...curr, notes: nextNotes });
  };

  const updateActiveNote = (patch: Partial<VaultNote>) => {
    if (!activeNote) return;
    updateNoteById(activeNote.id, patch);
  };

  // 软删除 -> 移入本地回收站（30 天可一键恢复）
  const handleDeleteActiveNote = () => {
    if (!activeNote) return;
    const now = new Date().toISOString();
    const remaining = state.notes.filter((n) => n.id !== activeNote.id);
    const next: VaultState = {
      ...state,
      notes: remaining,
      trash: [{ note: activeNote, deletedAt: now }, ...(state.trash ?? [])],
      tombstones: [
        ...state.tombstones,
        { id: activeNote.id, kind: 'note', deletedAt: now },
      ],
    };
    persistState(next, true);
    setActiveNoteId(remaining[0]?.id ?? null);
    setMobilePane('list');
    onNotify(
      pick('已移入本地回收站（30 天内可随时恢复）', 'Moved to local Trash (restorable for 30 days)'),
    );
  };

  const handleRestoreTrashedNote = (noteId: string) => {
    const trashList = state.trash ?? [];
    const target = trashList.find((t) => t.note.id === noteId);
    if (!target) return;
    const projExists = state.projects.some((p) => p.id === target.note.projectId);
    const restoredNote: VaultNote = {
      ...target.note,
      projectId: projExists ? target.note.projectId : (state.projects[0]?.id ?? target.note.projectId),
      updatedAt: new Date().toISOString(),
    };
    const next: VaultState = {
      ...state,
      notes: [restoredNote, ...state.notes],
      trash: trashList.filter((t) => t.note.id !== noteId),
      tombstones: state.tombstones.filter((t) => !(t.kind === 'note' && t.id === noteId)),
    };
    persistState(next, true);
    setActiveNoteId(restoredNote.id);
    setShowTrashAssets(false);
    setMobilePane('editor');
    setMainTab('notes');
    onNotify(pick(`已恢复笔记「${restoredNote.title}」`, `Restored "${restoredNote.title}"`));
  };

  const handlePermanentDeleteTrash = (noteId: string) => {
    const next: VaultState = {
      ...state,
      trash: (state.trash ?? []).filter((t) => t.note.id !== noteId),
    };
    persistState(next, true);
    onNotify(pick('已彻底删除该回收站笔记', 'Permanently deleted note'));
  };

  const handleEmptyTrash = () => {
    const next: VaultState = { ...state, trash: [] };
    persistState(next, true);
    onNotify(pick('已清空本地回收站', 'Emptied Trash'));
  };

  // 手动保存快照 / 回滚版本 / 删除快照
  const handleManualSnapshot = () => {
    if (!activeNote) return;
    const next = appendSnapshot(state, activeNote, 'manual');
    persistState(next, true);
    onNotify(pick('已保存当前笔记的本地历史快照', 'Saved version snapshot'));
  };

  const handleRestoreSnapshot = (snap: VaultNoteSnapshot) => {
    if (!activeNote) return;
    // 先把回滚前的当前版本也存成一份快照，确保回滚本身 100% 可逆
    const backed = appendSnapshot(state, activeNote, 'rollback');
    const now = new Date().toISOString();
    const next: VaultState = {
      ...backed,
      notes: backed.notes.map((n) =>
        n.id === activeNote.id
          ? { ...n, title: snap.title, content: snap.content, updatedAt: now }
          : n,
      ),
    };
    persistState(next, true);
    setShowSnapshots(false);
    onNotify(pick('已回滚到选定历史版本（原内容已自动备份快照）', 'Restored selected snapshot'));
  };

  const handleDeleteSnapshot = (snapId: string) => {
    if (!activeNote) return;
    const curr = state.snapshots?.[activeNote.id] ?? [];
    const next: VaultState = {
      ...state,
      snapshots: {
        ...(state.snapshots ?? {}),
        [activeNote.id]: curr.filter((s) => s.id !== snapId),
      },
    };
    persistState(next, true);
  };

  // 孤儿图片计算（扫描所有在用笔记 + 回收站笔记，避免误清回收站配图）
  const orphanAssets = useMemo(() => {
    const used = new Set<string>();
    for (const n of state.notes) {
      for (const f of extractAssetFileNamesFromMarkdown(n.content)) used.add(f);
    }
    for (const t of state.trash ?? []) {
      for (const f of extractAssetFileNamesFromMarkdown(t.note.content)) used.add(f);
    }
    return allAssets.filter((a) => !used.has(a.fileName));
  }, [allAssets, state.notes, state.trash]);

  const handleCleanOrphanAssets = async () => {
    if (orphanAssets.length === 0) return;
    let freedBytes = 0;
    const removedNames = new Set<string>();
    for (const a of orphanAssets) {
      await deleteAssetFromIdb(a.fileName);
      if (diskHandle) {
        await deleteAssetFromDisk(diskHandle, a.fileName);
      }
      freedBytes += a.sizeBytes;
      removedNames.add(a.fileName);
    }
    setAssetUrls((prev) => {
      const next = { ...prev };
      for (const name of removedNames) {
        if (next[name]) {
          URL.revokeObjectURL(next[name]);
          delete next[name];
        }
      }
      assetUrlsRef.current = next;
      return next;
    });
    await refreshAssetsFromIdb();
    const kb = (freedBytes / 1024).toFixed(1);
    onNotify(
      pick(
        `已清理 ${removedNames.size} 张无用本地图片，释放 ${kb} KB`,
        `Cleaned ${removedNames.size} unused image(s), freed ${kb} KB`,
      ),
    );
  };

  // 双向链接跳转（若目标笔记不存在则自动在当前项目创建）
  const handleWikiLinkClick = (targetTitle: string) => {
      const matched = findNoteByWikiTarget(targetTitle, state.notes);
      if (matched) {
        selectNoteWithAutoSnapshot(matched.id);
        onNotify(pick(`已跳转到关联笔记「${matched.title}」`, `Jumped to "${matched.title}"`));
        return;
      }
      handleCreateNote(undefined, targetTitle.trim());
      onNotify(pick(`未找到同名笔记，已为你新建「${targetTitle.trim()}」`, `Created linked note "${targetTitle.trim()}"`));
  };

  // 检测编辑器光标前是否正在输入 [[双链
  const detectWikiTrigger = (value: string, cursorPos: number) => {
    const before = value.slice(0, cursorPos);
    const match = before.match(/\[\[([^\[\]\n]{0,40})$/);
    if (!match) {
      setWikiSuggest(null);
      return;
    }
    const startIdx = cursorPos - match[0].length;
    setWikiSuggest((prev) => ({
      query: match[1],
      startIdx,
      endIdx: cursorPos,
      activeIdx: prev && prev.query === match[1] ? prev.activeIdx : 0,
    }));
  };

  const wikiCandidates = useMemo(() => {
    if (!wikiSuggest) return [];
    const q = wikiSuggest.query.trim().toLowerCase();
    return state.notes
      .filter((n) => n.id !== activeNote?.id)
      .filter((n) => !q || n.title.toLowerCase().includes(q) || n.tags.some((t) => t.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [activeNote?.id, state.notes, wikiSuggest]);

  const applyWikiSuggestion = (targetNote: VaultNote) => {
    if (!activeNote || !wikiSuggest) return;
    const curr = stateRef.current.notes.find((n) => n.id === activeNote.id)?.content ?? activeNote.content;
    const inserted = `[[${targetNote.title}]]`;
    const nextContent =
      curr.slice(0, wikiSuggest.startIdx) + inserted + curr.slice(wikiSuggest.endIdx);
    const nextPos = wikiSuggest.startIdx + inserted.length;
    updateActiveNote({ content: nextContent });
    setWikiSuggest(null);
    window.setTimeout(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextPos, nextPos);
      }
    }, 10);
  };

  const insertSnippet = (snippet: string, triggerWikiAfter = false, targetNoteId?: string) => {
    const noteId = targetNoteId ?? activeNote?.id;
    if (!noteId) return;
    // 读取最新内容：图片压缩等异步操作期间用户可能继续输入，不能用旧快照覆盖
    const curr = stateRef.current.notes.find((n) => n.id === noteId)?.content;
    if (curr === undefined) return;
    const el = textareaRef.current;
    if (!el || noteId !== activeNote?.id) {
      updateNoteById(noteId, { content: `${curr}\n${snippet}` });
      return;
    }
    const start = el.selectionStart ?? curr.length;
    const end = el.selectionEnd ?? curr.length;
    const nextContent = curr.slice(0, start) + snippet + curr.slice(end);
    updateNoteById(noteId, { content: nextContent });
    const pos = start + snippet.length;
    window.setTimeout(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
      if (triggerWikiAfter) {
        detectWikiTrigger(nextContent, pos);
      }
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

  const handleSyncComplete = async (
    nextState: VaultState,
    _report: SyncReport,
    syncedFrom: VaultState,
  ) => {
    // 合并同步期间用户的新编辑，避免同步结果覆盖掉这段时间写的内容
    const merged = mergeEditsDuringSync(syncedFrom, stateRef.current, nextState);
    persistState(merged, true);
    const assets = await refreshAssetsFromIdb();
    const handle = diskHandleRef.current;
    if (handle) {
      await diskQueueRef.current;
      await writeAllAssetsToDisk(handle, assets);
    }
    if (!merged.notes.some((n) => n.id === activeNoteId)) {
      setActiveNoteId(merged.notes[0]?.id ?? null);
    }
  };

  /** 纯本地图片压缩转 WebP -> 存 IndexedDB + 硬盘 _assets/（供文档模式与 Markdown 模式共同复用） */
  const uploadLocalImageFiles = async (
    files: FileList | File[],
  ): Promise<InsertedLocalImage[]> => {
    if (!activeNote) return [];
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) return [];

    setInsertingImg(true);
    try {
      const results: InsertedLocalImage[] = [];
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
        const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mimeType || 'image/webp' }));
        setAssetUrls((prev) => {
          const next = { ...prev, [fileName]: blobUrl };
          assetUrlsRef.current = next;
          return next;
        });
        totalBytes += bytes.byteLength;
        const alt = file.name.replace(/\.[^.]+$/, '').replace(/[\[\]()]/g, '') || 'image';
        results.push({ alt, vaultSrc: `../_assets/${fileName}`, blobUrl });
      }

      await refreshAssetsFromIdb();
      const kb = (totalBytes / 1024).toFixed(1);
      onNotify(
        pick(
          `已压缩并插入 ${results.length} 张本地图片（${kb} KB，0 上云）`,
          `Inserted ${results.length} local image(s) (${kb} KB)`,
        ),
      );
      return results;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
      return [];
    } finally {
      setInsertingImg(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  /** Markdown 模式下插入图片文本 */
  const handleInsertLocalImages = async (files: FileList | File[]) => {
    const targetNoteId = activeNote?.id;
    const results = await uploadLocalImageFiles(files);
    if (results.length === 0 || !targetNoteId) return;
    const snippets = results.map((r) => `![${r.alt}](${r.vaultSrc})`);
    insertSnippet(`\n${snippets.join('\n\n')}\n`, false, targetNoteId);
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

  const handleExportFullZip = async () => {
    try {
      const res = await exportFullVaultZip(state);
      onNotify(
        pick(
          `已打包整库离线 ZIP：${res.zipName}（${res.noteCount} 篇笔记 · ${res.assetCount} 张图）`,
          `Exported ${res.zipName} (${res.noteCount} notes, ${res.assetCount} images)`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportActiveNoteZip = async () => {
    if (!activeNote) return;
    const projName = projMap.get(activeNote.projectId)?.name ?? '未分组';
    try {
      const res = await exportSingleNoteZip(activeNote, projName);
      onNotify(
        pick(
          `已导出 ${res.fileName}（含 ${res.assetCount} 张配图）`,
          `Exported ${res.fileName} (${res.assetCount} images)`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePrintActiveNotePdf = async () => {
    if (!activeNote) return;
    // 手机端需在点击事件中同步打开新标签页，否则会被拦截
    const targetWindow = openMobilePrintWindow();
    const projName = projMap.get(activeNote.projectId)?.name ?? '未分组';
    try {
      await exportMarkdownToPrintPdf({
        targetWindow,
        title: activeNote.title,
        subtitle: `${projName} · ${activeNote.date}${activeNote.tags.length ? ` · ${activeNote.tags.map((t) => `#${t}`).join(' ')}` : ''}`,
        markdown: activeNote.content,
      });
    } catch (err) {
      targetWindow?.close();
      onNotify(err instanceof Error ? err.message : String(err));
    }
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

  const activeBacklinks = useMemo(
    () => (activeNote ? findBacklinksForNote(activeNote, state.notes) : []),
    [activeNote, state.notes],
  );

  const activeOutlinks = useMemo(
    () => (activeNote ? extractWikiLinks(activeNote.content) : []),
    [activeNote],
  );

  const activeSnapshots = useMemo(
    () => (activeNote ? state.snapshots?.[activeNote.id] ?? [] : []),
    [activeNote, state.snapshots],
  );

  const allTemplates = useMemo(
    () => [...(state.templates ?? []), ...BUILTIN_VAULT_TEMPLATES],
    [state.templates],
  );

  const trashCount = state.trash?.length ?? 0;
  const maintenanceCount = trashCount + orphanAssets.length;

  if (!ready) {
    return (
      <div className="flex h-64 items-center justify-center text-xs text-slate-400">
        {pick('正在加载本地私有知识库...', 'Loading local vault...')}
      </div>
    );
  }

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* 顶部模式切换 + 快捷工具（Ctrl+K 快搜 / 硬盘直连 / 回收站与图片清理 / 整库 ZIP） */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between rounded-2xl border border-white/10 bg-white/[0.025] p-2 sm:p-2.5">
        <div className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap sm:items-center sm:gap-1.5">
          {(
            [
              [
                'notes',
                BookOpen,
                pick(`笔记 (${state.notes.length})`, `Notes (${state.notes.length})`),
                pick(`项目笔记 (${state.notes.length})`, `Notes (${state.notes.length})`),
              ],
              [
                'graph',
                Network,
                pick('星空图谱', 'Graph'),
                pick('星空双链图谱', 'Star Graph'),
              ],
              [
                'summary',
                BarChart3,
                pick(`汇总 · ${openTaskCount}`, `Rollup · ${openTaskCount}`),
                pick(`汇总中心 · ${openTaskCount} 待办`, `Rollup · ${openTaskCount}`),
              ],
              ['sync', Cloud, pick('COS 同步', 'COS Sync'), pick('COS 加密同步', 'COS E2EE Sync')],
            ] as const
          ).map(([id, Icon, shortLabel, fullLabel]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMainTab(id)}
              className={`press-tactile inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-xl px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium whitespace-nowrap cursor-pointer ${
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

        {/* 右侧工具条 */}
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setShowQuickSearch(true)}
            title={pick('全局快速搜索 (Ctrl+K)', 'Quick search (Ctrl+K)')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-slate-200 hover:border-sky-400/40 hover:bg-white/10 cursor-pointer"
          >
            <Search className="h-3.5 w-3.5 text-sky-300" />
            <span>{pick('快搜', 'Search')}</span>
            <kbd className="hidden sm:inline rounded border border-white/15 bg-black/40 px-1 py-0.5 font-mono-tabular text-[9px] text-slate-400">
              Ctrl+K
            </kbd>
          </button>

          {diskHandle ? (
            <div className="inline-flex min-w-0 items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-1.5 text-[11px] text-emerald-200">
              <HardDrive className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-[130px] truncate">
                {pick('硬盘：', 'Disk: ')}
                {diskHandle.name}
              </span>
              <button
                type="button"
                onClick={() => void handleDisconnectDisk()}
                title={pick('断开硬盘直连', 'Disconnect disk')}
                className="ml-0.5 text-emerald-300/70 hover:text-white cursor-pointer"
              >
                <Unlink className="h-3 w-3" />
              </button>
            </div>
          ) : diskNeedReconnect && savedDiskName ? (
            <button
              type="button"
              onClick={() => void handleReconnectDisk()}
              className="inline-flex min-w-0 items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-[120px] truncate">
                {pick(`恢复「${savedDiskName}」`, `Reconnect "${savedDiskName}"`)}
              </span>
            </button>
          ) : diskSupported ? (
            <button
              type="button"
              onClick={() => void handleBindDiskFolder()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/12 px-2.5 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/22 cursor-pointer"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">{pick('绑定硬盘', 'Folder')}</span>
              <span className="hidden sm:inline">{pick('绑定本地硬盘文件夹', 'Bind Local Folder')}</span>
            </button>
          ) : (
            <span className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-400">
              {pick('纯本地 (0 上云)', 'Local Vault')}
            </span>
          )}

          <button
            type="button"
            onClick={() => setShowTrashAssets(true)}
            title={pick('回收站与无用本地图片清理', 'Trash & unused image cleanup')}
            className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] cursor-pointer ${
              maintenanceCount > 0
                ? 'border-amber-400/35 bg-amber-500/12 text-amber-200 hover:bg-amber-500/20'
                : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/12 hover:text-white'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{pick('回收站', 'Trash')}</span>
            {maintenanceCount > 0 && (
              <span className="rounded-full bg-amber-300 px-1.5 py-0.2 font-mono-tabular text-[10px] font-bold text-[#05060B]">
                {maintenanceCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleExportFullZip()}
            title={pick('打包导出整库 .md 与 _assets 图片为离线 ZIP', 'Export full vault as offline ZIP')}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
          >
            <Archive className="h-3.5 w-3.5" />
            <span>{pick('整库 ZIP', 'ZIP')}</span>
          </button>
        </div>
      </div>

      {/* 本地数据安全提醒：未获得持久存储、未绑定硬盘且近期未同步时提示（iPhone Safari 可能清除 7 天未访问网站的数据） */}
      {storagePersisted === false &&
        !diskHandle &&
        !persistHintDismissed &&
        (!state.lastSyncedAt ||
          Date.now() - Date.parse(state.lastSyncedAt) > 3 * 24 * 60 * 60 * 1000) && (
          <div className="flex flex-col gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-100 sm:flex-row sm:items-center">
            <span className="min-w-0 flex-1 leading-relaxed">
              {pick(
                '当前浏览器未授予持久存储，笔记仅保存在本机浏览器中（iPhone Safari 可能在 7 天未访问后自动清除）。建议开启 COS 加密同步，或定期导出整库 ZIP 备份。',
                'This browser has not granted persistent storage; notes live only in this browser (iPhone Safari may clear data after 7 days without visits). Enable COS sync or export a ZIP backup regularly.',
              )}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMainTab('sync')}
                className="rounded-lg border border-amber-300/50 bg-amber-400/20 px-2.5 py-1.5 font-semibold text-amber-50 hover:bg-amber-400/30 cursor-pointer"
              >
                {pick('去设置同步', 'Set up sync')}
              </button>
              <button
                type="button"
                onClick={() => void handleExportFullZip()}
                className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-amber-50 hover:bg-white/10 cursor-pointer"
              >
                {pick('导出 ZIP', 'Export ZIP')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPersistHintDismissed(true);
                  try {
                    window.sessionStorage.setItem(PERSIST_HINT_DISMISS_KEY, '1');
                  } catch {
                    // ignore
                  }
                }}
                className="rounded-lg px-2 py-1.5 text-amber-200/80 hover:text-white cursor-pointer"
              >
                {pick('知道了', 'Dismiss')}
              </button>
            </div>
          </div>
        )}

      {/* 主视图分流 */}
      {mainTab === 'graph' ? (
        <React.Suspense
          fallback={
            <div className="flex h-[60vh] items-center justify-center rounded-2xl border border-white/10 bg-[#010207] text-xs text-slate-500">
              {pick('正在进入星域…', 'Entering star field…')}
            </div>
          }
        >
        <VaultGraphView
          state={state}
          activeNoteId={activeNoteId}
          onOpenNote={(noteId) => {
            selectNoteWithAutoSnapshot(noteId);
            setMainTab('notes');
            setMobilePane('editor');
          }}
          onOpenWikiTarget={(target) => {
            handleWikiLinkClick(target);
            setMainTab('notes');
            setMobilePane('editor');
          }}
        />
        </React.Suspense>
      ) : mainTab === 'summary' ? (
        <VaultSummaryView
          state={state}
          diskConnected={Boolean(diskHandle)}
          resolveImageSrc={resolveVaultImageSrc}
          onWikiLinkClick={handleWikiLinkClick}
          onToggleTask={handleToggleTask}
          onSaveSummaryToDisk={handleSaveSummaryToDisk}
          onJumpToNote={(noteId) => selectNoteWithAutoSnapshot(noteId)}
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
          {/* 左侧：项目分类树 + 模板库 + 笔记列表 */}
          <div
            className={`lg:col-span-4 xl:col-span-3 space-y-3 ${
              mobilePane === 'editor' ? 'hidden lg:block' : 'block'
            }`}
          >
            {/* 项目分类卡片 */}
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

            {/* 笔记搜索、模板新建与清单 */}
            <div className="rounded-2xl border border-white/10 bg-black/30 p-3 space-y-2.5">
              <div className="flex items-center gap-1.5">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-2 sm:py-1.5">
                  <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={pick('筛选笔记/标签...', 'Filter notes...')}
                    className="w-full bg-transparent text-xs text-white placeholder-slate-500 outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowTemplates((v) => !v)}
                  title={pick('从场景模板新建笔记', 'Create note from template')}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-2 sm:py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                    showTemplates
                      ? 'border-indigo-300/60 bg-indigo-500/20 text-indigo-100'
                      : 'border-white/12 bg-white/5 text-indigo-200 hover:bg-white/12'
                  }`}
                >
                  <LayoutTemplate className="h-3.5 w-3.5" />
                  <span>{pick('模板', 'Tpl')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCreateNote()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-3 py-2 sm:py-1.5 text-xs font-semibold text-[#05060B] cursor-pointer"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span>{pick('写笔记', 'New')}</span>
                </button>
              </div>

              {/* 场景模板面板（内置 6 套工程模板 + 用户自定义模板） */}
              {showTemplates && (
                <div className="rounded-xl border border-indigo-400/25 bg-indigo-500/[0.07] p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-indigo-200">
                      {pick('选择场景模板一键新建', 'New Note From Template')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowTemplates(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      {pick('收起', 'Hide')}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 max-h-56 overflow-y-auto pr-0.5">
                    {allTemplates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/40 px-2.5 py-2 hover:border-sky-400/40 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => handleCreateNote(tpl)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-white">
                              {locale === 'en' && tpl.nameEn ? tpl.nameEn : tpl.name}
                            </span>
                            {tpl.custom && (
                              <span className="rounded bg-indigo-400/25 px-1 py-0.2 text-[9px] text-indigo-200">
                                {pick('自定义', 'Custom')}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[10px] text-slate-400">
                            {locale === 'en' && tpl.descriptionEn ? tpl.descriptionEn : tpl.description}
                          </p>
                        </button>
                        {tpl.custom && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomTemplate(tpl.id)}
                            title={pick('删除自定义模板', 'Delete template')}
                            className="shrink-0 text-slate-500 hover:text-rose-300 cursor-pointer px-1"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5 lg:max-h-[44vh] lg:overflow-y-auto pr-0.5">
                {filteredNotes.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    {pick('暂无匹配笔记，点击右上角「写笔记」或「模板」开始记录', 'No matching notes')}
                  </div>
                ) : (
                  filteredNotes.map((n) => {
                    const proj = projMap.get(n.projectId);
                    const active = activeNoteId === n.id;
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => selectNoteWithAutoSnapshot(n.id)}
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

          {/* 右侧：Markdown 笔记编辑器、实时分屏预览与反向引用 */}
          <div
            className={`lg:col-span-8 xl:col-span-9 ${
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
                <span>{pick('选择左侧笔记，或新建一篇项目笔记', 'Select or create a note')}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCreateNote()}
                    className="rounded-xl bg-indigo-400/20 border border-indigo-400/35 px-4 py-2 text-xs font-semibold text-indigo-100 cursor-pointer"
                  >
                    + {pick('新建空白笔记', 'New Blank Note')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCreateNote(BUILTIN_VAULT_TEMPLATES[1])}
                    className="rounded-xl bg-sky-400/15 border border-sky-400/35 px-4 py-2 text-xs font-semibold text-sky-100 cursor-pointer"
                  >
                    + {pick('现场联调模板', 'Commissioning Template')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* 标题、元信息与单篇操作栏 */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      value={activeNote.title}
                      onChange={(e) => updateActiveNote({ title: e.target.value })}
                      placeholder={pick('笔记标题...', 'Note title...')}
                      className="min-w-[160px] flex-1 bg-transparent text-base sm:text-lg font-bold text-white outline-none"
                    />
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowSnapshots(true)}
                        title={pick('历史版本快照与回滚', 'Version history & snapshots')}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[11px] text-indigo-200 hover:bg-white/12 cursor-pointer"
                      >
                        <History className="h-3.5 w-3.5" />
                        {activeSnapshots.length > 0 && (
                          <span className="font-mono-tabular text-[10px]">{activeSnapshots.length}</span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveCurrentAsTemplate}
                        title={pick('将当前笔记存为自定义模板', 'Save note as custom template')}
                        className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportActiveNoteZip()}
                        title={pick('导出本篇笔记与配图（离线 ZIP）', 'Export note + images ZIP')}
                        className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-sky-200 hover:bg-white/12 cursor-pointer"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePrintActiveNotePdf()}
                        title={pick('打印 / 导出本篇清爽 PDF', 'Print / Export clean PDF')}
                        className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-200 hover:bg-white/12 cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </button>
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
                        title={pick('移入回收站（30 天可恢复）', 'Move to Trash')}
                        className="rounded-lg border border-rose-400/25 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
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
                    <TagsInput
                      noteId={activeNote.id}
                      tags={activeNote.tags}
                      onCommit={(tags) => updateActiveNote({ tags })}
                      placeholder={pick('标签（逗号分隔，如 bug, PLC）', 'Tags (comma-separated)')}
                    />
                  </div>
                </div>

                {/* 双模式编辑器：所见即所得「文档模式」（无需懂 Markdown） <-> 「分屏 / 源码 / 预览」一键切换 */}
                <div className="overflow-hidden rounded-2xl border border-white/12 bg-black/40">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.025] px-3 py-2">
                    {editorView === 'doc' ? (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-0.5 font-medium text-emerald-200">
                          <FileText className="h-3 w-3" />
                          <span>{pick('所见即所得文档模式', 'Visual Doc Mode')}</span>
                        </span>
                        <span className="hidden sm:inline text-slate-400">
                          {pick('无需懂 Markdown 语法，自动存为 .md', 'No Markdown syntax needed')}
                        </span>
                      </div>
                    ) : (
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
                          title={pick('加粗', 'Bold')}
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
                          <span>{pick('待办', 'Task')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => insertSnippet('\n```csharp\n// code\n```\n')}
                          className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                          title={pick('插入代码块', 'Code block')}
                        >
                          <Code className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            insertSnippet(
                              '\n| 项目 / 参数 | 数值 / 状态 | 备注 |\n| --- | --- | --- |\n| 项 1 | 正常 | — |\n| 项 2 | 待核对 | — |\n',
                            )
                          }
                          className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                          title={pick('快捷插入 Markdown 表格', 'Insert Markdown table')}
                        >
                          <Table2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            insertSnippet(
                              '\n```mermaid\nflowchart LR\n  A[上电自检] --> B{心跳正常?}\n  B -->|是| C[运行工位]\n  B -->|否| D[报警停机]\n```\n',
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/25 bg-indigo-500/10 px-2 py-1 text-[11px] text-indigo-200 hover:bg-indigo-500/20 cursor-pointer"
                          title={pick('插入 Mermaid 流程图 / 时序图', 'Insert Mermaid diagram')}
                        >
                          <Workflow className="h-3 w-3" />
                          <span>{pick('流程图', 'Flow')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => insertSnippet('[[', true)}
                          className="rounded-lg p-1.5 text-indigo-200 hover:bg-white/10 hover:text-white cursor-pointer"
                          title={pick('插入双向链接 [[笔记名]]', 'Insert [[WikiLink]]')}
                        >
                          <Link2 className="h-3.5 w-3.5" />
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
                    )}

                    <div className="flex items-center gap-0.5 rounded-lg border border-white/10 bg-black/40 p-0.5 text-[11px]">
                      {(
                        [
                          ['doc', FileText, pick('文档', 'Doc'), false],
                          ['split', Columns2, pick('分屏 MD', 'Split'), true],
                          ['write', PenLine, pick('源码', 'MD'), false],
                          ['preview', Eye, pick('预览', 'Preview'), false],
                        ] as const
                      ).map(([mode, Icon, label, hideOnMobile]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => handleChangeEditorView(mode)}
                          className={`${hideOnMobile ? 'hidden md:inline-flex' : 'inline-flex'} items-center gap-1 rounded-md px-2 py-1 whitespace-nowrap cursor-pointer transition-colors ${
                            editorView === mode
                              ? 'bg-gradient-to-r from-indigo-200 to-sky-200 text-[#05060B] font-semibold'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <Icon className="h-3 w-3" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {editorView === 'doc' ? (
                    <RichDocEditor
                      noteId={activeNote.id}
                      markdown={activeNote.content}
                      assetUrls={assetUrls}
                      resolveImageSrc={resolveVaultImageSrc}
                      allNotes={state.notes}
                      projects={state.projects}
                      insertingImg={insertingImg}
                      onChangeMarkdown={(nextMd) => updateActiveNote({ content: nextMd })}
                      onUploadLocalImages={uploadLocalImageFiles}
                      onRequestMarkdownMode={() => handleChangeEditorView('write')}
                    />
                  ) : (
                    <>
                      {/* [[ 双向链接实时联想浮条 */}
                      {wikiSuggest && editorView !== 'preview' && (
                        <div className="flex flex-wrap items-center gap-1.5 border-b border-indigo-400/25 bg-indigo-500/10 px-3 py-2 text-xs">
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-200">
                            <Link2 className="h-3 w-3" />
                            <span>{pick('双链联想：', 'Link note:')}</span>
                          </span>
                          {wikiCandidates.length === 0 ? (
                            <span className="text-[11px] text-slate-400">
                              {pick(
                                `继续输入并用 ]] 闭合，预览点击将自动创建「${wikiSuggest.query || '新笔记'}」`,
                                'Close with ]] to link or create a new note on click',
                              )}
                            </span>
                          ) : (
                            wikiCandidates.map((cand, idx) => {
                              const p = projMap.get(cand.projectId);
                              const active = idx === wikiSuggest.activeIdx;
                              return (
                                <button
                                  key={cand.id}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    applyWikiSuggestion(cand);
                                  }}
                                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] cursor-pointer transition-colors ${
                                    active
                                      ? 'border-sky-300/70 bg-sky-500/25 text-white font-semibold'
                                      : 'border-white/10 bg-black/40 text-slate-200 hover:border-white/25'
                                  }`}
                                >
                                  <span
                                    className="h-2 w-2 rounded-full"
                                    style={{ backgroundColor: p?.color ?? '#818CF8' }}
                                  />
                                  <span className="max-w-[160px] truncate">{cand.title}</span>
                                </button>
                              );
                            })
                          )}
                          <button
                            type="button"
                            onClick={() => setWikiSuggest(null)}
                            className="ml-auto text-[10px] text-slate-400 hover:text-white cursor-pointer"
                          >
                            Esc
                          </button>
                        </div>
                      )}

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
                            onChange={(e) => {
                              const val = e.target.value;
                              updateActiveNote({ content: val });
                              detectWikiTrigger(val, e.target.selectionStart ?? val.length);
                            }}
                            onClick={(e) => {
                              const el = e.currentTarget;
                              detectWikiTrigger(el.value, el.selectionStart ?? el.value.length);
                            }}
                            onKeyUp={(e) => {
                              if (
                                ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)
                              ) {
                                return;
                              }
                              const el = e.currentTarget;
                              detectWikiTrigger(el.value, el.selectionStart ?? el.value.length);
                            }}
                            onKeyDown={(e) => {
                              if (!wikiSuggest) return;
                              // 中文输入法组字期间的回车/方向键交给输入法处理
                              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                              if (e.key === 'Escape') {
                                e.preventDefault();
                                // 阻止冒泡，否则会触发外层工具箱的 Esc 关闭
                                e.stopPropagation();
                                setWikiSuggest(null);
                              } else if (e.key === 'ArrowDown' && wikiCandidates.length > 0) {
                                e.preventDefault();
                                setWikiSuggest((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        activeIdx: (prev.activeIdx + 1) % wikiCandidates.length,
                                      }
                                    : null,
                                );
                              } else if (e.key === 'ArrowUp' && wikiCandidates.length > 0) {
                                e.preventDefault();
                                setWikiSuggest((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        activeIdx:
                                          (prev.activeIdx - 1 + wikiCandidates.length) %
                                          wikiCandidates.length,
                                      }
                                    : null,
                                );
                              } else if (
                                (e.key === 'Enter' || e.key === 'Tab') &&
                                wikiCandidates[wikiSuggest.activeIdx]
                              ) {
                                e.preventDefault();
                                applyWikiSuggestion(wikiCandidates[wikiSuggest.activeIdx]);
                              }
                            }}
                            onPaste={handleEditorPaste}
                            onDrop={handleEditorDrop}
                            onDragOver={(e) => {
                              if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
                            }}
                            placeholder={pick(
                              '支持 Markdown、表格、```mermaid 流程图、[[双链]]、Ctrl+V 贴图；写 "- [ ] 待办" 自动进入汇总看板...',
                              'Markdown, tables, ```mermaid diagrams, [[WikiLinks]], Ctrl+V images & "- [ ] tasks"...',
                            )}
                            className="font-mono-tabular min-h-[340px] w-full resize-y bg-transparent p-4 text-xs sm:text-sm leading-relaxed text-slate-100 placeholder-slate-600 outline-none"
                          />
                        )}
                        {editorView !== 'write' && (
                          <div className="bg-[#070a14]/75 p-4 md:max-h-[440px] md:overflow-y-auto">
                            <MarkdownRenderer
                              markdown={activeNote.content}
                              resolveImageSrc={resolveVaultImageSrc}
                              onWikiLinkClick={handleWikiLinkClick}
                            />
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* 双向链接与反向引用面板 */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 space-y-2.5">
                  {activeBacklinks.length === 0 && activeOutlinks.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <Link2 className="h-3.5 w-3.5 text-indigo-300/70" />
                        <span>
                          {pick(
                            '输入 [[ 可实时联想并双向关联其他笔记；点击预览图片可全屏放大',
                            'Type [[ to link notes bidirectionally; click preview images to zoom',
                          )}
                        </span>
                      </span>
                      <span className="font-mono-tabular text-[10px] text-slate-500">
                        Ctrl+K {pick('全局秒搜', 'Quick Search')}
                      </span>
                    </div>
                  ) : (
                    <>
                      {activeOutlinks.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-medium text-slate-400">
                            {pick('本篇引用：', 'Links:')}
                          </span>
                          {activeOutlinks.map((link) => {
                            const exists = Boolean(findNoteByWikiTarget(link.target, state.notes));
                            return (
                              <button
                                key={link.target}
                                type="button"
                                onClick={() => handleWikiLinkClick(link.target)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] cursor-pointer transition-colors ${
                                  exists
                                    ? 'border-indigo-400/35 bg-indigo-500/15 text-indigo-100 hover:bg-indigo-500/25'
                                    : 'border-dashed border-sky-400/40 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20'
                                }`}
                                title={
                                  exists
                                    ? pick('跳转到此笔记', 'Jump to note')
                                    : pick('尚无此笔记，点击自动创建', 'Not created yet — click to create')
                                }
                              >
                                <span>{link.alias}</span>
                                <ArrowUpRight className="h-3 w-3 opacity-75" />
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {activeBacklinks.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-medium text-emerald-200/90">
                            {pick(
                              `反向引用 · 有 ${activeBacklinks.length} 篇笔记提到了当前笔记：`,
                              `Backlinks (${activeBacklinks.length}):`,
                            )}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {activeBacklinks.map((bl) => {
                              const p = projMap.get(bl.sourceNote.projectId);
                              return (
                                <button
                                  key={bl.sourceNote.id}
                                  type="button"
                                  onClick={() => selectNoteWithAutoSnapshot(bl.sourceNote.id)}
                                  className="rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-left hover:border-sky-400/40 transition-colors cursor-pointer"
                                >
                                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                                    <span
                                      className="h-2 w-2 rounded-full shrink-0"
                                      style={{ backgroundColor: p?.color ?? '#818CF8' }}
                                    />
                                    <span className="truncate font-semibold text-white">
                                      {bl.sourceNote.title}
                                    </span>
                                    <span className="ml-auto font-mono-tabular shrink-0">
                                      {bl.sourceNote.date}
                                    </span>
                                  </div>
                                  <p className="mt-1 truncate font-mono-tabular text-[10px] text-slate-400">
                                    {bl.snippet}
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 全局快搜弹窗 (Ctrl+K) */}
      <VaultQuickSearchModal
        open={showQuickSearch}
        state={state}
        onClose={() => setShowQuickSearch(false)}
        onSelectNote={(noteId) => selectNoteWithAutoSnapshot(noteId)}
        onSelectProject={(projectId) => {
          setActiveProjId(projectId);
          setMainTab('notes');
          setMobilePane('list');
        }}
      />

      {/* 回收站 & 无用图片清理弹窗 */}
      <VaultTrashAssetsModal
        open={showTrashAssets}
        trash={state.trash ?? []}
        projects={state.projects}
        allAssets={allAssets}
        orphanAssets={orphanAssets}
        assetUrls={assetUrls}
        onClose={() => setShowTrashAssets(false)}
        onRestoreNote={handleRestoreTrashedNote}
        onPermanentDeleteNote={handlePermanentDeleteTrash}
        onEmptyTrash={handleEmptyTrash}
        onCleanOrphanAssets={handleCleanOrphanAssets}
      />

      {/* 笔记历史版本快照弹窗 */}
      <VaultSnapshotsModal
        open={showSnapshots}
        note={activeNote}
        snapshots={activeSnapshots}
        onClose={() => setShowSnapshots(false)}
        onSaveManualSnapshot={handleManualSnapshot}
        onRestoreSnapshot={handleRestoreSnapshot}
        onDeleteSnapshot={handleDeleteSnapshot}
      />
    </div>
  );
};

export default ProjectVaultTool;
