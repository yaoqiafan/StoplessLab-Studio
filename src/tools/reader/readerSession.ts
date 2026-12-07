/**
 * 阅读器会话
 * - 内存层（模块级）：工作台关闭 / 切换工具 / 切换标签时保留标签与未保存草稿
 * - 持久层（IndexedDB）：刷新页面、重开浏览器后恢复标签（存文件句柄）与文本草稿，
 *   类似 Notepad++ 的「记住上次会话」。全部只存在本机浏览器里，不上传。
 */
import type { ReaderFileKind, TextEncodingId } from './fileEngine';
import type { ReaderFileHandle } from './launchBridge';

export interface ReaderTab {
  id: string;
  name: string;
  file: File;
  handle: ReaderFileHandle | null;
  kind: ReaderFileKind;
  dirty: boolean;
  thumbUrl?: string;
}

export interface TextDraft {
  text: string;
  encoding: TextEncodingId;
  eol: '\n' | '\r\n';
  bom: boolean;
}

export function isTextDraft(d: unknown): d is TextDraft {
  return !!d && typeof (d as TextDraft).text === 'string' && typeof (d as TextDraft).encoding === 'string';
}

/** 刷新后需要用户重新授权才能读取的文件 */
export interface PendingRestoreTab {
  id: string;
  name: string;
  kind: ReaderFileKind;
  handle: ReaderFileHandle;
}

export const readerSession: {
  tabs: ReaderTab[];
  activeId: string | null;
  drafts: Map<string, unknown>;
  /** 编辑后还没来得及写入草稿的标签 */
  staleDrafts: Set<string>;
  pendingRestore: PendingRestoreTab[];
  restoreAttempted: boolean;
} = {
  tabs: [],
  activeId: null,
  drafts: new Map(),
  staleDrafts: new Set(),
  pendingRestore: [],
  restoreAttempted: false,
};

/** 没有句柄的文件（拖拽 / 样本）直接存文件内容，超过该体积不存 */
const MAX_PERSIST_FILE_BYTES = 8 * 1024 * 1024;

// ---------------------------------------------------------------------------
// IndexedDB
// ---------------------------------------------------------------------------

const DB_NAME = 'stopless_reader';
const STORE = 'kv';
const SESSION_KEY = 'session_v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

interface PersistedTab {
  id: string;
  name: string;
  kind: ReaderFileKind;
  handle?: ReaderFileHandle;
  file?: File;
}

interface PersistedSession {
  tabs: PersistedTab[];
  activeId: string | null;
  drafts: Record<string, TextDraft>;
}

const persistSupported = () => typeof indexedDB !== 'undefined';

let persistTimer: number | null = null;
let persistInFlight = false;
let lastPersistFailed = false;

function isCloneable(v: unknown): boolean {
  try {
    structuredClone(v);
    return true;
  } catch {
    return false;
  }
}

function buildPayload(): PersistedSession {
  const tabs: PersistedTab[] = [];
  for (const t of readerSession.tabs) {
    if (t.handle && isCloneable(t.handle)) tabs.push({ id: t.id, name: t.name, kind: t.kind, handle: t.handle });
    // 句柄存不进 IndexedDB（非 Chromium / 第三方包装对象）时退回保存文件内容
    else if (t.file.size <= MAX_PERSIST_FILE_BYTES) tabs.push({ id: t.id, name: t.name, kind: t.kind, file: t.file });
  }
  // 还没重新授权的文件也保留，免得用户还没点「恢复访问」就被下一次保存覆盖掉
  for (const p of readerSession.pendingRestore) {
    tabs.push({ id: p.id, name: p.name, kind: p.kind, handle: p.handle });
  }
  const drafts: Record<string, TextDraft> = {};
  readerSession.drafts.forEach((d, id) => {
    if (isTextDraft(d) && tabs.some((t) => t.id === id)) drafts[id] = d;
  });
  return { tabs, activeId: readerSession.activeId, drafts };
}

async function persistNow(): Promise<void> {
  persistTimer = null;
  if (!persistSupported()) return;
  persistInFlight = true;
  try {
    await idbPut(SESSION_KEY, buildPayload());
    lastPersistFailed = false;
  } catch {
    // 句柄不可序列化（非 Chromium）等情况：退回只存可存的部分
    try {
      const payload = buildPayload();
      payload.tabs = payload.tabs.filter((t) => !t.handle);
      await idbPut(SESSION_KEY, payload);
      lastPersistFailed = readerSession.tabs.some((t) => t.dirty && t.handle);
    } catch {
      lastPersistFailed = true;
    }
  } finally {
    persistInFlight = false;
  }
}

/** 会话有变化时调用（防抖写入） */
export function schedulePersist(): void {
  if (!persistSupported()) return;
  if (persistTimer) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => void persistNow(), 500);
}

export function setDraft(id: string, draft: unknown | null): void {
  // 已关闭的标签卸载时不再回写草稿
  if (draft == null || !readerSession.tabs.some((t) => t.id === id)) readerSession.drafts.delete(id);
  else readerSession.drafts.set(id, draft);
  readerSession.staleDrafts.delete(id);
  schedulePersist();
}

export async function loadPersistedSession(): Promise<PersistedSession | null> {
  if (!persistSupported()) return null;
  try {
    return (await idbGet<PersistedSession>(SESSION_KEY)) ?? null;
  } catch {
    return null;
  }
}

export function hasUnsavedReaderTabs(): boolean {
  return readerSession.tabs.some((t) => t.dirty);
}

/** 刷新会丢失的修改：草稿还没写进 IndexedDB，或是图片修改（图片草稿只保存在内存里） */
function hasUnpersistedChanges(): boolean {
  if (persistTimer !== null || persistInFlight || readerSession.staleDrafts.size > 0 || lastPersistFailed) {
    return hasUnsavedReaderTabs() || readerSession.staleDrafts.size > 0;
  }
  return readerSession.tabs.some((t) => {
    if (!t.dirty) return false;
    if ((!t.handle || !isCloneable(t.handle)) && t.file.size > MAX_PERSIST_FILE_BYTES) return true;
    return !isTextDraft(readerSession.drafts.get(t.id));
  });
}

let unloadGuardInstalled = false;

/** 只有在刷新会真正丢失修改时才弹出浏览器原生确认 */
export function ensureReaderUnloadGuard(): void {
  if (unloadGuardInstalled || typeof window === 'undefined') return;
  unloadGuardInstalled = true;
  window.addEventListener('beforeunload', (e) => {
    if (!hasUnpersistedChanges()) return;
    e.preventDefault();
    e.returnValue = '';
  });
}

// ---------------------------------------------------------------------------
// 最近打开的文件（只记录有磁盘句柄的文件，可以一键重新打开）
// ---------------------------------------------------------------------------

const RECENT_KEY = 'recent_v1';
export const MAX_RECENT = 20;

export interface RecentEntry {
  name: string;
  /** 在文件夹搜索里打开时的相对路径，便于区分同名文件 */
  path?: string;
  kind: ReaderFileKind;
  size: number;
  openedAt: number;
  handle: ReaderFileHandle;
}

type SameEntryHandle = ReaderFileHandle & { isSameEntry?: (other: ReaderFileHandle) => Promise<boolean> };

async function sameEntry(a: ReaderFileHandle, b: ReaderFileHandle): Promise<boolean> {
  if (a === b) return true;
  const fn = (a as SameEntryHandle).isSameEntry;
  if (typeof fn === 'function') {
    try {
      return await fn.call(a, b);
    } catch {
      return false;
    }
  }
  return false;
}

export async function loadRecentFiles(): Promise<RecentEntry[]> {
  if (!persistSupported()) return [];
  try {
    return (await idbGet<RecentEntry[]>(RECENT_KEY)) ?? [];
  } catch {
    return [];
  }
}

let recentChain: Promise<unknown> = Promise.resolve();

/** 记录最近打开（串行执行，避免并发打开多个文件时互相覆盖） */
export function addRecentFiles(entries: Array<Omit<RecentEntry, 'openedAt'>>): Promise<RecentEntry[]> {
  const usable = entries.filter((e) => e.handle && isCloneable(e.handle));
  if (!persistSupported() || usable.length === 0) return loadRecentFiles();
  const run = recentChain.then(async () => {
    let list = await loadRecentFiles();
    const now = Date.now();
    for (const [i, e] of usable.entries()) {
      const kept: RecentEntry[] = [];
      for (const old of list) {
        if (!(old.name === e.name && (await sameEntry(old.handle, e.handle)))) kept.push(old);
      }
      list = [{ ...e, openedAt: now + i }, ...kept];
    }
    list = list.slice(0, MAX_RECENT);
    try {
      await idbPut(RECENT_KEY, list);
    } catch {
      /* 忽略 */
    }
    return list;
  });
  recentChain = run.catch(() => undefined);
  return run;
}

export async function removeRecentFile(entry: RecentEntry): Promise<RecentEntry[]> {
  const list = (await loadRecentFiles()).filter((e) => !(e.openedAt === entry.openedAt && e.name === entry.name));
  try {
    await idbPut(RECENT_KEY, list);
  } catch {
    /* 忽略 */
  }
  return list;
}

export async function clearRecentFiles(): Promise<void> {
  try {
    await idbPut(RECENT_KEY, []);
  } catch {
    /* 忽略 */
  }
}
