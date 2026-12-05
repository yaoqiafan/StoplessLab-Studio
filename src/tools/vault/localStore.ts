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

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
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
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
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

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openIdb();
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

export async function loadVaultFromIdb(): Promise<VaultState> {
  const saved = await idbGet<VaultState>(KEY_STATE);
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
  return `---\n${JSON.stringify(meta, null, 2)}\n---\n\n${note.content}`;
}

function parseNoteMarkdown(
  raw: string,
  projectId: string,
  fileName: string,
  fallbackUpdatedAt: string,
): VaultNote {
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (fmMatch) {
    try {
      const meta = JSON.parse(fmMatch[1]) as Partial<VaultNote>;
      if (meta && meta.id) {
        return {
          id: String(meta.id),
          projectId,
          title: String(meta.title || fileName.replace(/\.md$/i, '')),
          date: String(meta.date || fallbackUpdatedAt.slice(0, 10)),
          tags: Array.isArray(meta.tags) ? meta.tags.map(String) : [],
          pinned: Boolean(meta.pinned),
          content: fmMatch[2].replace(/^\r?\n/, ''),
          fileName,
          createdAt: String(meta.createdAt || fallbackUpdatedAt),
          updatedAt: String(meta.updatedAt || fallbackUpdatedAt),
        };
      }
    } catch {
      // 标准非 JSON frontmatter 笔记直接作为正文导入
    }
  }
  const titleFromFile = fileName.replace(/\.md$/i, '');
  return {
    id: `disk-${sanitizeFsName(`${projectId}-${titleFromFile}`)}`,
    projectId,
    title: titleFromFile,
    date: fallbackUpdatedAt.slice(0, 10),
    tags: [],
    content: raw,
    fileName,
    createdAt: fallbackUpdatedAt,
    updatedAt: fallbackUpdatedAt,
  };
}

export function buildNoteFileName(note: VaultNote): string {
  const shortId = note.id.slice(-6).replace(/[^a-zA-Z0-9]/g, '') || 'note';
  const slug = sanitizeFsName(note.title, 'note').slice(0, 40);
  return `${note.date || '2026-01-01'}-${slug}-${shortId}.md`;
}

/** 将整套项目和笔记以标准文件夹 + .md 格式同步落盘到用户绑定的本地目录 */
export async function writeVaultToDisk(
  root: DiskDirectoryHandle,
  state: VaultState,
): Promise<void> {
  // 1. 写入 _vault-meta.json（含项目配置、同步基线与删除记录）
  const metaHandle = await root.getFileHandle('_vault-meta.json', { create: true });
  const metaWriter = await metaHandle.createWritable();
  await metaWriter.write(
    JSON.stringify(
      {
        version: 1,
        projects: state.projects,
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
  await metaWriter.close();

  // 2. 按项目目录写入 .md 文件，并清理已删除的旧 .md 文件
  const notesByProject = new Map<string, VaultNote[]>();
  for (const note of state.notes) {
    const arr = notesByProject.get(note.projectId) ?? [];
    arr.push(note);
    notesByProject.set(note.projectId, arr);
  }

  for (const proj of state.projects) {
    const folderName = sanitizeFsName(proj.folderName || proj.name, proj.id);
    const dir = await root.getDirectoryHandle(folderName, { create: true });
    const projNotes = notesByProject.get(proj.id) ?? [];
    const activeFiles = new Set<string>();

    for (const note of projNotes) {
      const fileName = note.fileName || buildNoteFileName(note);
      note.fileName = fileName;
      activeFiles.add(fileName);
      const fh = await dir.getFileHandle(fileName, { create: true });
      const w = await fh.createWritable();
      await w.write(serializeNoteMarkdown(note));
      await w.close();
    }

    // 清理该目录里已被删除的受管 .md 文件
    if (dir.values) {
      for await (const entry of dir.values()) {
        if (entry.kind === 'file' && entry.name.endsWith('.md') && !activeFiles.has(entry.name)) {
          try {
            await dir.removeEntry(entry.name);
          } catch {
            // ignore
          }
        }
      }
    }
  }
}

/** 从已绑定的硬盘目录读取全部项目与真实 .md 文件（若目录为空则返回 null 以便写入初始内容） */
export async function readVaultFromDisk(root: DiskDirectoryHandle): Promise<VaultState | null> {
  let metaRaw: {
    projects?: VaultProject[];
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
    metaRaw = JSON.parse(await file.text());
  } catch {
    metaRaw = null;
  }

  const projects: VaultProject[] = Array.isArray(metaRaw?.projects) ? [...metaRaw.projects] : [];
  const projectByFolder = new Map<string, VaultProject>();
  for (const p of projects) {
    projectByFolder.set(sanitizeFsName(p.folderName || p.name, p.id), p);
  }

  const notes: VaultNote[] = [];
  let foundAnyDiskContent = Boolean(metaRaw);

  if (root.values) {
    for await (const entry of root.values()) {
      if (entry.kind !== 'directory') continue;
      if (entry.name.startsWith('_') || entry.name.startsWith('.')) continue;

      let proj = projectByFolder.get(entry.name);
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
        projectByFolder.set(entry.name, proj);
      }

      if (entry.values) {
        for await (const sub of entry.values()) {
          if (sub.kind === 'file' && sub.name.endsWith('.md')) {
            foundAnyDiskContent = true;
            const f = await sub.getFile();
            const content = await f.text();
            const mtime = new Date(f.lastModified || Date.now()).toISOString();
            notes.push(parseNoteMarkdown(content, proj.id, sub.name, mtime));
          }
        }
      }
    }
  }

  if (!foundAnyDiskContent) return null;

  return {
    projects,
    notes: notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    tombstones: Array.isArray(metaRaw?.tombstones) ? metaRaw.tombstones : [],
    trash: pruneExpiredTrash(metaRaw?.trash),
    snapshots: metaRaw?.snapshots && typeof metaRaw.snapshots === 'object' ? metaRaw.snapshots : {},
    templates: Array.isArray(metaRaw?.templates) ? metaRaw.templates : [],
    lastSyncBase: metaRaw?.lastSyncBase ?? {},
    lastSyncedAt: metaRaw?.lastSyncedAt ?? null,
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
          secretKey: parsed.direct?.secretKey ?? '',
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
      secretKey: '',
    },
    rememberPassphrase: false,
    savedPassphrase: '',
  };
}

export function saveSyncSettings(settings: VaultSyncSettings): void {
  try {
    const toStore: VaultSyncSettings = {
      ...settings,
      savedPassphrase: settings.rememberPassphrase ? settings.savedPassphrase ?? '' : '',
    };
    window.localStorage.setItem(SYNC_SETTINGS_KEY, JSON.stringify(toStore));
  } catch {
    // ignore
  }
}
