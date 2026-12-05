import type {
  VaultAssetRecord,
  VaultNote,
  VaultProject,
  VaultState,
  VaultSyncSettings,
} from './types';

/**
 * 双引擎纯本地存储：
 * 1. 浏览器 IndexedDB（零配置，电脑与手机均可离线运行，云端 0 字节存储）
 * 2. 原生硬盘目录直连（Chrome/Edge File System Access API，直接读写项目子目录、标准 .md 文件与 _assets 图片）
 */

const IDB_NAME = 'stopless_project_vault_v1';
const IDB_STORE = 'kv';
const IDB_ASSETS_STORE = 'assets';
const IDB_VERSION = 2;
const KEY_STATE = 'vault_state';
const KEY_DIR_HANDLE = 'disk_dir_handle';
const SYNC_SETTINGS_KEY = 'stopless_vault_sync_settings_v1';

interface FsDirectoryHandleLike {
  name: string;
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  getDirectoryHandle: (name: string, opts?: { create?: boolean }) => Promise<FsDirectoryHandleLike>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<FsFileHandleLike>;
  removeEntry: (name: string, opts?: { recursive?: boolean }) => Promise<void>;
  values?: () => AsyncIterable<FsHandleEntry>;
}

interface FsFileHandleLike {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<{
    write: (data: string | Uint8Array) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

type FsHandleEntry =
  | FsFileHandleLike
  | (FsDirectoryHandleLike & { kind: 'directory'; name: string });

export type DiskDirectoryHandle = FsDirectoryHandleLike;

export function isDiskAccessSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'showDirectoryPicker' in window &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export function createStarterVaultState(): VaultState {
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const projId = 'proj-default-lab';
  return {
    projects: [
      {
        id: projId,
        name: '无限实验室日常',
        folderName: '无限实验室日常',
        color: '#818CF8',
        status: 'active',
        description: '默认示例项目，你可以随时重命名或新建自己的项目分类',
        createdAt: now,
        updatedAt: now,
      },
    ],
    notes: [
      {
        id: 'note-welcome-guide',
        projectId: projId,
        title: '本地项目笔记本使用指南',
        date: today,
        tags: ['指南', '本地优先'],
        pinned: true,
        content: [
          '## 100% 本地优先，隐私完全自主',
          '',
          '这里记录的所有项目笔记默认只保存在你的本地设备（支持绑定桌面真实硬盘文件夹，直接生成标准 `.md` 文件）。',
          '',
          '### 今日可尝试的操作',
          '- [ ] 点击左侧「绑定本地硬盘文件夹」，让每篇笔记自动落盘成真实 `.md` 文件',
          '- [ ] 新建你的真实项目分类（例如 `PF.AutoFramework`、`智能氮气柜`）',
          '- [ ] 切换到顶部「汇总中心」，一键生成日报/周报并直接勾选跨项目待办',
          '- [ ] 需要手机/多电脑同步时，在「COS 加密同步」中配置腾讯云存储桶（AES-256-GCM 端到端加密）',
        ].join('\n'),
        createdAt: now,
        updatedAt: now,
      },
    ],
    tombstones: [],
    trash: [],
    snapshots: {},
    templates: [],
    lastSyncBase: {},
    lastSyncedAt: null,
  };
}

let cachedDb: IDBDatabase | null = null;
let dbPromise: Promise<IDBDatabase> | null = null;

/** 复用同一个 IndexedDB 连接（原实现每次读写都新开连接且从不关闭） */
function openIdb(): Promise<IDBDatabase> {
  if (cachedDb) return Promise.resolve(cachedDb);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
      if (!db.objectStoreNames.contains(IDB_ASSETS_STORE)) {
        db.createObjectStore(IDB_ASSETS_STORE, { keyPath: 'fileName' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // 其他标签页升级数据库版本时主动释放连接，避免对方被永久阻塞
      db.onversionchange = () => {
        db.close();
        cachedDb = null;
        dbPromise = null;
      };
      cachedDb = db;
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('本地数据库被其他标签页占用，请关闭其他页面后刷新'));
  });
  return dbPromise.catch((err) => {
    dbPromise = null;
    throw err;
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openIdb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

/** 严格读取：仅「不存在」返回 null，真正的读取错误会抛出，避免被误判为空库而覆盖数据 */
async function idbGetStrict<T>(key: string): Promise<T | null> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  // 已有连接时同步开启事务（不经过 await），页面卸载前调用也能立即提交写入
  const db = cachedDb ?? (await openIdb());
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function pruneExpiredTrash(trash: VaultState['trash']): NonNullable<VaultState['trash']> {
  if (!Array.isArray(trash)) return [];
  const cutoff = Date.now() - TRASH_RETENTION_MS;
  return trash.filter((item) => {
    const ts = Date.parse(item.deletedAt);
    return Number.isNaN(ts) || ts >= cutoff;
  });
}

export class VaultLoadError extends Error {}

export async function loadVaultFromIdb(): Promise<VaultState> {
  let saved: VaultState | null;
  try {
    saved = await idbGetStrict<VaultState>(KEY_STATE);
  } catch (err) {
    throw new VaultLoadError(
      `本地笔记库读取失败：${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (saved && Array.isArray(saved.projects) && Array.isArray(saved.notes)) {
    return {
      projects: saved.projects,
      notes: saved.notes,
      tombstones: Array.isArray(saved.tombstones) ? saved.tombstones : [],
      trash: pruneExpiredTrash(saved.trash),
      snapshots: saved.snapshots && typeof saved.snapshots === 'object' ? saved.snapshots : {},
      templates: Array.isArray(saved.templates) ? saved.templates : [],
      lastSyncBase: saved.lastSyncBase ?? {},
      lastSyncedAt: saved.lastSyncedAt ?? null,
    };
  }
  const initial = createStarterVaultState();
  await idbSet(KEY_STATE, initial);
  return initial;
}

export async function saveVaultToIdb(state: VaultState): Promise<void> {
  await idbSet(KEY_STATE, state);
}

// ---- 页面卸载紧急兜底：把尚未写入 IndexedDB 的笔记同步写入 localStorage，下次启动时合并 ----

const EMERGENCY_KEY = 'stopless_vault_pending_notes_v1';

/** 同步写入（可在 pagehide / beforeunload 中安全调用）；超出配额时静默放弃 */
export function writeEmergencyNoteBackup(notes: VaultNote[]): void {
  if (notes.length === 0) return;
  try {
    window.localStorage.setItem(
      EMERGENCY_KEY,
      JSON.stringify({ savedAt: new Date().toISOString(), notes }),
    );
  } catch {
    // ignore（配额不足等）
  }
}

export function clearEmergencyNoteBackup(): void {
  try {
    window.localStorage.removeItem(EMERGENCY_KEY);
  } catch {
    // ignore
  }
}

export function hasEmergencyNoteBackup(): boolean {
  try {
    return window.localStorage.getItem(EMERGENCY_KEY) !== null;
  } catch {
    return false;
  }
}

/** 将紧急备份中比本地库更新的笔记合并进来；返回合并后的状态与合并篇数 */
export function applyEmergencyNoteBackup(state: VaultState): { state: VaultState; applied: number } {
  let parsed: { notes?: VaultNote[] } | null = null;
  try {
    const raw = window.localStorage.getItem(EMERGENCY_KEY);
    parsed = raw ? (JSON.parse(raw) as { notes?: VaultNote[] }) : null;
  } catch {
    parsed = null;
  }
  if (!parsed || !Array.isArray(parsed.notes) || parsed.notes.length === 0) {
    return { state, applied: 0 };
  }
  const tombstoned = new Set(state.tombstones.filter((t) => t.kind === 'note').map((t) => t.id));
  const projIds = new Set(state.projects.map((p) => p.id));
  const notes = [...state.notes];
  let applied = 0;
  for (const backup of parsed.notes) {
    if (!backup || typeof backup.id !== 'string') continue;
    const idx = notes.findIndex((n) => n.id === backup.id);
    if (idx >= 0) {
      if (backup.updatedAt > notes[idx].updatedAt) {
        notes[idx] = { ...backup, fileName: backup.fileName ?? notes[idx].fileName };
        applied += 1;
      }
    } else if (!tombstoned.has(backup.id)) {
      const projectId = projIds.has(backup.projectId) ? backup.projectId : state.projects[0]?.id;
      if (projectId) {
        notes.unshift({ ...backup, projectId });
        applied += 1;
      }
    }
  }
  return { state: applied > 0 ? { ...state, notes } : state, applied };
}

export async function getSavedDiskHandle(): Promise<DiskDirectoryHandle | null> {
  return idbGet<DiskDirectoryHandle>(KEY_DIR_HANDLE);
}

export async function clearSavedDiskHandle(): Promise<void> {
  await idbDelete(KEY_DIR_HANDLE);
}

export async function pickDiskDirectory(): Promise<DiskDirectoryHandle> {
  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: { mode?: 'readwrite' }) => Promise<DiskDirectoryHandle>;
    }
  ).showDirectoryPicker;
  const handle = await picker({ mode: 'readwrite' });
  await idbSet(KEY_DIR_HANDLE, handle);
  return handle;
}

export async function ensureDiskPermission(
  handle: DiskDirectoryHandle,
  interactive: boolean,
): Promise<boolean> {
  if (handle.queryPermission) {
    const state = await handle.queryPermission({ mode: 'readwrite' });
    if (state === 'granted') return true;
  }
  if (interactive && handle.requestPermission) {
    const state = await handle.requestPermission({ mode: 'readwrite' });
    return state === 'granted';
  }
  return false;
}

export function sanitizeFsName(raw: string, fallback = 'untitled'): string {
  const clean = raw
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '-')
    .replace(/\.+$/, '')
    .slice(0, 64);
  return clean || fallback;
}

export function serializeNoteMarkdown(note: VaultNote): string {
  const meta = {
    id: note.id,
    title: note.title,
    date: note.date,
    tags: note.tags,
    pinned: Boolean(note.pinned),
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
  };
  if (note.frontmatterRaw !== undefined) {
    // 保留外部编辑器（Obsidian 等）的 YAML 头信息，仅追加一行 stopless 元数据（JSON 即合法 YAML 行内映射）
    const raw = note.frontmatterRaw.replace(/\s+$/, '');
    return `---\n${raw ? `${raw}\n` : ''}stopless: ${JSON.stringify(meta)}\n---\n\n${note.content}`;
  }
  return `---\n${JSON.stringify(meta, null, 2)}\n---\n\n${note.content}`;
}

function noteFromMeta(
  meta: Partial<VaultNote>,
  projectId: string,
  fileName: string,
  fallbackUpdatedAt: string,
  content: string,
  frontmatterRaw?: string,
): VaultNote {
  return {
    id: String(meta.id),
    projectId,
    title: String(meta.title || fileName.replace(/\.md$/i, '')),
    date: String(meta.date || fallbackUpdatedAt.slice(0, 10)),
    tags: Array.isArray(meta.tags) ? meta.tags.map(String) : [],
    pinned: Boolean(meta.pinned),
    content,
    fileName,
    createdAt: String(meta.createdAt || fallbackUpdatedAt),
    updatedAt: String(meta.updatedAt || fallbackUpdatedAt),
    ...(frontmatterRaw !== undefined ? { frontmatterRaw } : {}),
  };
}

function parseNoteMarkdown(
  raw: string,
  projectId: string,
  fileName: string,
  fallbackUpdatedAt: string,
): VaultNote {
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const titleFromFile = fileName.replace(/\.md$/i, '');
  const fallbackMeta: Partial<VaultNote> = {
    id: `disk-${sanitizeFsName(`${projectId}-${titleFromFile}`, 'note')}-${simpleHash(`${projectId}/${fileName}`)}`,
    title: titleFromFile,
    createdAt: fallbackUpdatedAt,
    updatedAt: fallbackUpdatedAt,
  };
  if (fmMatch) {
    const body = fmMatch[2].replace(/^\r?\n/, '');
    try {
      const meta = JSON.parse(fmMatch[1]) as Partial<VaultNote>;
      if (meta && meta.id) {
        return noteFromMeta(meta, projectId, fileName, fallbackUpdatedAt, body);
      }
    } catch {
      // 非 JSON 头信息（如 Obsidian YAML）：保留原文，读取其中的 stopless: {...} 元数据行
      const fmLines = fmMatch[1].split(/\r?\n/);
      const metaIdx = fmLines.findIndex((l) => /^stopless:\s*\{/.test(l));
      let meta: Partial<VaultNote> | null = null;
      if (metaIdx >= 0) {
        try {
          meta = JSON.parse(fmLines[metaIdx].replace(/^stopless:\s*/, '')) as Partial<VaultNote>;
        } catch {
          meta = null;
        }
      }
      const yamlRaw = fmLines.filter((_, idx) => idx !== metaIdx).join('\n');
      return noteFromMeta(
        meta?.id ? meta : fallbackMeta,
        projectId,
        fileName,
        fallbackUpdatedAt,
        body,
        yamlRaw,
      );
    }
  }
  return noteFromMeta(fallbackMeta, projectId, fileName, fallbackUpdatedAt, raw);
}

function simpleHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * 为每个项目分配唯一的硬盘文件夹名（大小写不敏感去重，兼容 Windows / macOS），
 * 防止「a/b」与「a_b」这类清洗后同名的项目互相覆盖、删除对方的笔记文件。
 */
export function computeProjectFolderMap(projects: VaultProject[]): Map<string, string> {
  const used = new Set<string>();
  const map = new Map<string, string>();
  const sorted = [...projects].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const p of sorted) {
    const base = sanitizeFsName(p.folderName || p.name, p.id);
    let name = base;
    if (used.has(name.toLowerCase())) {
      const suffix = sanitizeFsName(p.id.slice(-6), 'p');
      name = `${base.slice(0, 56)}-${suffix}`;
      let n = 2;
      while (used.has(name.toLowerCase())) {
        name = `${base.slice(0, 52)}-${suffix}-${n}`;
        n += 1;
      }
    }
    used.add(name.toLowerCase());
    map.set(p.id, name);
  }
  return map;
}

export function buildNoteFileName(note: VaultNote): string {
  const shortId = note.id.slice(-6).replace(/[^a-zA-Z0-9]/g, '') || 'note';
  const slug = sanitizeFsName(note.title, 'note').slice(0, 40);
  return `${note.date || '2026-01-01'}-${slug}-${shortId}.md`;
}

interface DiskWriteCache {
  /** 已写入文件的内容缓存（路径 -> 内容），未变化的文件跳过写入 */
  written: Map<string, string>;
  /** 每个目录上次落盘的受管文件集合，集合未变化时跳过目录清理扫描 */
  dirFiles: Map<string, string>;
  managedFolders: Set<string> | null;
}

const diskWriteCaches = new WeakMap<object, DiskWriteCache>();

function getDiskCache(root: DiskDirectoryHandle): DiskWriteCache {
  let c = diskWriteCaches.get(root);
  if (!c) {
    c = { written: new Map(), dirFiles: new Map(), managedFolders: null };
    diskWriteCaches.set(root, c);
  }
  return c;
}

async function writeTextIfChanged(
  dir: DiskDirectoryHandle,
  cache: DiskWriteCache,
  cacheKey: string,
  fileName: string,
  text: string,
): Promise<void> {
  if (cache.written.get(cacheKey) === text) return;
  const fh = await dir.getFileHandle(fileName, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
  cache.written.set(cacheKey, text);
}

async function readMetaManagedFolders(root: DiskDirectoryHandle): Promise<Set<string>> {
  try {
    const mh = await root.getFileHandle('_vault-meta.json');
    const meta = JSON.parse(await (await mh.getFile()).text()) as { managedFolders?: unknown };
    if (Array.isArray(meta.managedFolders)) return new Set(meta.managedFolders.map(String));
  } catch {
    // 尚无元数据
  }
  return new Set();
}

/** 将整套项目和笔记以标准文件夹 + .md 格式增量落盘到用户绑定的本地目录 */
export async function writeVaultToDisk(
  root: DiskDirectoryHandle,
  state: VaultState,
): Promise<void> {
  const cache = getDiskCache(root);
  if (!cache.managedFolders) cache.managedFolders = await readMetaManagedFolders(root);

  const folderMap = computeProjectFolderMap(state.projects);
  const currentFolders = new Set(folderMap.values());

  // 1. 按项目目录写入 .md 文件（仅写有变化的文件），并清理已删除/移走的旧 .md 文件
  const notesByProject = new Map<string, VaultNote[]>();
  for (const note of state.notes) {
    const arr = notesByProject.get(note.projectId) ?? [];
    arr.push(note);
    notesByProject.set(note.projectId, arr);
  }

  for (const proj of state.projects) {
    const folderName = folderMap.get(proj.id)!;
    const dir = await root.getDirectoryHandle(folderName, { create: true });
    const projNotes = notesByProject.get(proj.id) ?? [];
    const activeFiles = new Set<string>();

    for (const note of projNotes) {
      let fileName = note.fileName || buildNoteFileName(note);
      if (activeFiles.has(fileName)) fileName = buildNoteFileName({ ...note, fileName: undefined });
      note.fileName = fileName;
      activeFiles.add(fileName);
      await writeTextIfChanged(dir, cache, `${folderName}/${fileName}`, fileName, serializeNoteMarkdown(note));
    }

    const signature = Array.from(activeFiles).sort().join('\n');
    if (cache.dirFiles.get(folderName) !== signature && dir.values) {
      for await (const entry of dir.values()) {
        if (entry.kind === 'file' && entry.name.endsWith('.md') && !activeFiles.has(entry.name)) {
          try {
            await dir.removeEntry(entry.name);
            cache.written.delete(`${folderName}/${entry.name}`);
          } catch {
            // ignore
          }
        }
      }
      cache.dirFiles.set(folderName, signature);
    }
  }

  // 2. 清理已删除或改名项目遗留的受管目录（只删 .md，目录非空则保留其他文件），防止下次读取时「复活」
  for (const oldFolder of cache.managedFolders) {
    if (currentFolders.has(oldFolder)) continue;
    try {
      const dir = await root.getDirectoryHandle(oldFolder);
      if (dir.values) {
        const names: string[] = [];
        for await (const entry of dir.values()) {
          if (entry.kind === 'file' && entry.name.endsWith('.md')) names.push(entry.name);
        }
        for (const n of names) await dir.removeEntry(n);
      }
      await root.removeEntry(oldFolder);
    } catch {
      // 目录已不存在或含有非笔记文件时忽略
    }
    cache.dirFiles.delete(oldFolder);
  }
  cache.managedFolders = currentFolders;

  // 3. 最后写入 _vault-meta.json（含项目配置、受管目录、同步基线与删除记录）
  await writeTextIfChanged(
    root,
    cache,
    '_vault-meta.json',
    '_vault-meta.json',
    JSON.stringify(
      {
        version: 1,
        projects: state.projects,
        managedFolders: Array.from(currentFolders),
        tombstones: state.tombstones,
        trash: state.trash ?? [],
        snapshots: state.snapshots ?? {},
        templates: state.templates ?? [],
        lastSyncBase: state.lastSyncBase,
        lastSyncedAt: state.lastSyncedAt,
      },
      null,
      2,
    ),
  );
}

/** 从已绑定的硬盘目录读取全部项目与真实 .md 文件（若目录为空则返回 null 以便写入初始内容） */
export interface DiskVaultSnapshot {
  state: VaultState;
  /** 每篇笔记 .md 文件的最后修改时间（毫秒） */
  noteMtimes: Record<string, number>;
  /** _vault-meta.json 的最后修改时间（毫秒），代表上次整体落盘时间 */
  metaMtime: number | null;
}

export async function readVaultFromDisk(root: DiskDirectoryHandle): Promise<DiskVaultSnapshot | null> {
  let metaMtime: number | null = null;
  let metaRaw: {
    projects?: VaultProject[];
    managedFolders?: string[];
    tombstones?: VaultState['tombstones'];
    trash?: VaultState['trash'];
    snapshots?: VaultState['snapshots'];
    templates?: VaultState['templates'];
    lastSyncBase?: VaultState['lastSyncBase'];
    lastSyncedAt?: string | null;
  } | null = null;

  try {
    const mh = await root.getFileHandle('_vault-meta.json');
    const file = await mh.getFile();
    metaMtime = file.lastModified || null;
    metaRaw = JSON.parse(await file.text());
  } catch {
    metaRaw = null;
  }

  const projects: VaultProject[] = Array.isArray(metaRaw?.projects) ? [...metaRaw.projects] : [];
  const projectByFolder = new Map<string, VaultProject>();
  for (const [projId, folder] of computeProjectFolderMap(projects)) {
    const p = projects.find((x) => x.id === projId);
    if (p) projectByFolder.set(folder.toLowerCase(), p);
  }
  // 曾由本应用管理、但已不属于任何现存项目的目录（删除/改名后残留），不再当作新项目导入
  const staleManaged = new Set(
    (Array.isArray(metaRaw?.managedFolders) ? metaRaw.managedFolders : [])
      .map((f) => String(f).toLowerCase())
      .filter((f) => !projectByFolder.has(f)),
  );

  const notes: VaultNote[] = [];
  const noteMtimes: Record<string, number> = {};
  let foundAnyDiskContent = Boolean(metaRaw);

  if (root.values) {
    for await (const entry of root.values()) {
      if (entry.kind !== 'directory') continue;
      if (entry.name.startsWith('_') || entry.name.startsWith('.')) continue;

      if (staleManaged.has(entry.name.toLowerCase())) continue;
      let proj = projectByFolder.get(entry.name.toLowerCase());
      if (!proj) {
        const ts = new Date().toISOString();
        proj = {
          id: `proj-${sanitizeFsName(entry.name)}-${Math.random().toString(36).slice(2, 6)}`,
          name: entry.name,
          folderName: entry.name,
          color: '#38BDF8',
          status: 'active',
          createdAt: ts,
          updatedAt: ts,
        };
        projects.push(proj);
        projectByFolder.set(entry.name.toLowerCase(), proj);
      }

      if (entry.values) {
        for await (const sub of entry.values()) {
          if (sub.kind === 'file' && sub.name.endsWith('.md')) {
            foundAnyDiskContent = true;
            const f = await sub.getFile();
            const content = await f.text();
            const mtime = new Date(f.lastModified || Date.now()).toISOString();
            const parsed = parseNoteMarkdown(content, proj.id, sub.name, mtime);
            if (noteMtimes[parsed.id] !== undefined) {
              // 同一 id 出现在多个文件中（例如手动复制），后者改用基于路径的新 id，避免重复
              parsed.id = `${parsed.id}-${simpleHash(`${entry.name}/${sub.name}`)}`;
            }
            noteMtimes[parsed.id] = f.lastModified || Date.now();
            notes.push(parsed);
          }
        }
      }
    }
  }

  if (!foundAnyDiskContent) return null;

  const state: VaultState = {
    projects,
    notes: notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    tombstones: Array.isArray(metaRaw?.tombstones) ? metaRaw.tombstones : [],
    trash: pruneExpiredTrash(metaRaw?.trash),
    snapshots: metaRaw?.snapshots && typeof metaRaw.snapshots === 'object' ? metaRaw.snapshots : {},
    templates: Array.isArray(metaRaw?.templates) ? metaRaw.templates : [],
    lastSyncBase: metaRaw?.lastSyncBase ?? {},
    lastSyncedAt: metaRaw?.lastSyncedAt ?? null,
  };
  return { state, noteMtimes, metaMtime };
}

/**
 * 合并「浏览器本地库」与「硬盘目录」两份数据：
 * - 同一笔记：浏览器版本修改时间晚于 .md 文件（尚未落盘的编辑）则保留浏览器版本，否则以硬盘为准（含外部编辑器的修改）
 * - 仅浏览器有：绑定新目录时全部保留；否则仅保留上次落盘之后新建的（之前的视为已在硬盘上被删除）
 * - 仅硬盘有：若浏览器在文件最后修改之后删除过它（尚未落盘的删除），则不再恢复
 * 返回合并结果以及是否需要回写硬盘。
 */
export function reconcileVaultWithDisk(
  local: VaultState,
  disk: DiskVaultSnapshot,
  mode: 'bind' | 'reopen',
): { state: VaultState; needsDiskWrite: boolean } {
  const TOLERANCE_MS = 1500;
  const diskState = disk.state;
  const diskById = new Map(diskState.notes.map((n) => [n.id, n]));
  const localById = new Map(local.notes.map((n) => [n.id, n]));
  const localNoteTombs = new Map(
    local.tombstones.filter((t) => t.kind === 'note').map((t) => [t.id, Date.parse(t.deletedAt)]),
  );
  let needsDiskWrite = false;

  const notes: VaultNote[] = [];
  for (const dn of diskState.notes) {
    const ln = localById.get(dn.id);
    const mtime = disk.noteMtimes[dn.id] ?? 0;
    if (ln) {
      if (Date.parse(ln.updatedAt) > mtime + TOLERANCE_MS) {
        notes.push({ ...ln, fileName: dn.fileName ?? ln.fileName });
        needsDiskWrite = true;
      } else {
        notes.push(dn);
      }
      continue;
    }
    const tombAt = localNoteTombs.get(dn.id);
    if (tombAt !== undefined && tombAt > mtime + TOLERANCE_MS) {
      needsDiskWrite = true;
      continue;
    }
    notes.push(dn);
  }
  for (const ln of local.notes) {
    if (diskById.has(ln.id)) continue;
    const createdAfterLastWrite =
      disk.metaMtime === null || Date.parse(ln.updatedAt) > disk.metaMtime + TOLERANCE_MS;
    if (mode === 'bind' || createdAfterLastWrite) {
      notes.push(ln);
      needsDiskWrite = true;
    }
  }

  const projById = new Map<string, VaultProject>();
  for (const p of diskState.projects) projById.set(p.id, p);
  const projTombs = new Set(local.tombstones.filter((t) => t.kind === 'project').map((t) => t.id));
  for (const p of local.projects) {
    const existing = projById.get(p.id);
    if (!existing || p.updatedAt > existing.updatedAt) {
      projById.set(p.id, p);
      if (!existing) needsDiskWrite = true;
    }
  }
  for (const id of projTombs) {
    if (projById.has(id) && !notes.some((n) => n.projectId === id)) {
      projById.delete(id);
      needsDiskWrite = true;
    }
  }
  const projects = Array.from(projById.values());
  const projIds = new Set(projects.map((p) => p.id));
  const fallbackProj = projects[0]?.id;
  const fixedNotes = notes.map((n) =>
    projIds.has(n.projectId) || !fallbackProj ? n : { ...n, projectId: fallbackProj },
  );

  const mergeById = <T,>(a: T[], b: T[], key: (x: T) => string): T[] => {
    const m = new Map<string, T>();
    for (const x of a) m.set(key(x), x);
    for (const x of b) if (!m.has(key(x))) m.set(key(x), x);
    return Array.from(m.values());
  };

  const tombMap = new Map<string, VaultState['tombstones'][number]>();
  for (const t of [...diskState.tombstones, ...local.tombstones]) {
    const k = `${t.kind}:${t.id}`;
    const prev = tombMap.get(k);
    if (!prev || t.deletedAt > prev.deletedAt) tombMap.set(k, t);
  }
  const activeIds = new Set(fixedNotes.map((n) => n.id));
  const tombstones = Array.from(tombMap.values()).filter(
    (t) => !(t.kind === 'note' && activeIds.has(t.id)),
  );

  const localNewerSync = (local.lastSyncedAt ?? '') > (diskState.lastSyncedAt ?? '');

  return {
    state: {
      projects,
      notes: fixedNotes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      tombstones,
      trash: mergeById(local.trash ?? [], diskState.trash ?? [], (t) => t.note.id),
      snapshots: { ...(diskState.snapshots ?? {}), ...(local.snapshots ?? {}) },
      templates: mergeById(local.templates ?? [], diskState.templates ?? [], (t) => t.id),
      lastSyncBase: localNewerSync ? local.lastSyncBase : diskState.lastSyncBase,
      lastSyncedAt: localNewerSync ? local.lastSyncedAt : diskState.lastSyncedAt,
    },
    needsDiskWrite,
  };
}

/** 将生成的汇总报告直接保存为硬盘目录 _summaries/<fileName>.md */
export async function saveSummaryFileToDisk(
  root: DiskDirectoryHandle,
  fileName: string,
  markdown: string,
): Promise<string> {
  const dir = await root.getDirectoryHandle('_summaries', { create: true });
  const safeName = sanitizeFsName(fileName.replace(/\.md$/i, ''), 'summary') + '.md';
  const fh = await dir.getFileHandle(safeName, { create: true });
  const w = await fh.createWritable();
  await w.write(markdown);
  await w.close();
  return `_summaries/${safeName}`;
}

// ---- 本地插图资产管理（IndexedDB + 硬盘 _assets/ 双向同步，兼容 Obsidian / VS Code 相对路径） ----

function inferMimeFromFileName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'application/octet-stream';
}

export function extractAssetFileNamesFromMarkdown(markdown: string): string[] {
  const matches = markdown.matchAll(/\(\.\.\/_assets\/([a-zA-Z0-9._-]+)\)/g);
  const set = new Set<string>();
  for (const m of matches) {
    if (m[1]) set.add(m[1]);
  }
  return Array.from(set);
}

export async function saveAssetToIdb(asset: VaultAssetRecord): Promise<void> {
  const db = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_ASSETS_STORE, 'readwrite');
    tx.objectStore(IDB_ASSETS_STORE).put(asset);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAssetFromIdb(fileName: string): Promise<VaultAssetRecord | null> {
  try {
    const db = await openIdb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_ASSETS_STORE, 'readonly');
      const req = tx.objectStore(IDB_ASSETS_STORE).get(fileName);
      req.onsuccess = () => resolve((req.result as VaultAssetRecord) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function listAssetsFromIdb(): Promise<VaultAssetRecord[]> {
  try {
    const db = await openIdb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_ASSETS_STORE, 'readonly');
      const req = tx.objectStore(IDB_ASSETS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as VaultAssetRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteAssetFromIdb(fileName: string): Promise<void> {
  const db = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_ASSETS_STORE, 'readwrite');
    tx.objectStore(IDB_ASSETS_STORE).delete(fileName);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteAssetFromDisk(
  root: DiskDirectoryHandle,
  fileName: string,
): Promise<void> {
  try {
    const dir = await root.getDirectoryHandle('_assets');
    await dir.removeEntry(fileName);
  } catch {
    // 若硬盘尚无此文件则忽略
  }
}

export async function writeAssetToDisk(
  root: DiskDirectoryHandle,
  asset: VaultAssetRecord,
): Promise<void> {
  const dir = await root.getDirectoryHandle('_assets', { create: true });
  const fh = await dir.getFileHandle(asset.fileName, { create: true });
  const w = await fh.createWritable();
  await w.write(asset.bytes);
  await w.close();
}

export async function syncAssetsFromDiskToIdb(root: DiskDirectoryHandle): Promise<VaultAssetRecord[]> {
  const loaded: VaultAssetRecord[] = [];
  try {
    const dir = await root.getDirectoryHandle('_assets');
    if (!dir.values) return loaded;
    for await (const entry of dir.values()) {
      if (entry.kind !== 'file') continue;
      if (!/\.(webp|png|jpe?g|gif)$/i.test(entry.name)) continue;
      const file = await entry.getFile();
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(new ArrayBuffer(buf.byteLength));
      bytes.set(new Uint8Array(buf));
      const record: VaultAssetRecord = {
        fileName: entry.name,
        mimeType: file.type || inferMimeFromFileName(entry.name),
        sizeBytes: bytes.byteLength,
        bytes,
        createdAt: new Date(file.lastModified || Date.now()).toISOString(),
      };
      await saveAssetToIdb(record);
      loaded.push(record);
    }
  } catch {
    // 硬盘目录尚无 _assets/ 时直接忽略
  }
  return loaded;
}

export async function writeAllAssetsToDisk(
  root: DiskDirectoryHandle,
  assets: VaultAssetRecord[],
): Promise<void> {
  if (assets.length === 0) return;
  const dir = await root.getDirectoryHandle('_assets', { create: true });
  for (const asset of assets) {
    try {
      const existing = await dir.getFileHandle(asset.fileName);
      if ((await existing.getFile()).size === asset.bytes.byteLength) continue;
    } catch {
      // 文件不存在，继续写入
    }
    const fh = await dir.getFileHandle(asset.fileName, { create: true });
    const w = await fh.createWritable();
    await w.write(asset.bytes);
    await w.close();
  }
}

export function dataUrlToAssetBytes(dataUrl: string): {
  bytes: Uint8Array<ArrayBuffer>;
  mimeType: string;
  ext: string;
} {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  const mimeType = match?.[1] || 'image/webp';
  const b64 = match?.[2] || dataUrl;
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const ext =
    mimeType === 'image/png'
      ? '.png'
      : mimeType === 'image/jpeg'
        ? '.jpg'
        : mimeType === 'image/gif'
          ? '.gif'
          : '.webp';
  return { bytes, mimeType, ext };
}

const SESSION_SECRET_KEY = 'stopless_vault_cos_secret_session_v1';

function readSessionSecret(): string {
  try {
    return window.sessionStorage.getItem(SESSION_SECRET_KEY) ?? '';
  } catch {
    return '';
  }
}

export function loadSyncSettings(): VaultSyncSettings {
  try {
    const raw = window.localStorage.getItem(SYNC_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<VaultSyncSettings>;
      return {
        mode: parsed.mode === 'direct' ? 'direct' : 'sts',
        direct: {
          bucket: parsed.direct?.bucket ?? '',
          region: parsed.direct?.region ?? 'ap-shanghai',
          prefix: parsed.direct?.prefix ?? 'stopless-vault/personal',
          secretId: parsed.direct?.secretId ?? '',
          secretKey: parsed.direct?.secretKey || readSessionSecret(),
        },
        rememberPassphrase: Boolean(parsed.rememberPassphrase),
        savedPassphrase: parsed.rememberPassphrase ? parsed.savedPassphrase ?? '' : '',
      };
    }
  } catch {
    // ignore
  }
  return {
    mode: 'sts',
    direct: {
      bucket: '',
      region: 'ap-shanghai',
      prefix: 'stopless-vault/personal',
      secretId: '',
      secretKey: readSessionSecret(),
    },
    rememberPassphrase: false,
    savedPassphrase: '',
  };
}

export function saveSyncSettings(settings: VaultSyncSettings): void {
  try {
    // SecretKey 默认只放 sessionStorage（关闭标签页即清除）；仅在用户明确勾选「记住」时才长期保存
    try {
      window.sessionStorage.setItem(SESSION_SECRET_KEY, settings.direct.secretKey ?? '');
    } catch {
      // ignore
    }
    const toStore: VaultSyncSettings = {
      ...settings,
      direct: {
        ...settings.direct,
        secretKey: settings.rememberPassphrase ? settings.direct.secretKey : '',
      },
      savedPassphrase: settings.rememberPassphrase ? settings.savedPassphrase ?? '' : '',
    };
    window.localStorage.setItem(SYNC_SETTINGS_KEY, JSON.stringify(toStore));
  } catch {
    // ignore
  }
}
