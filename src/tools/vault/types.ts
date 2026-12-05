export type VaultProjectStatus = 'active' | 'paused' | 'archived';

export interface VaultProject {
  id: string;
  name: string;
  folderName: string;
  color: string;
  status: VaultProjectStatus;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VaultNote {
  id: string;
  projectId: string;
  title: string;
  date: string; // YYYY-MM-DD
  tags: string[];
  pinned?: boolean;
  content: string;
  fileName?: string;
  /** 从外部 .md 导入时原有的 YAML 头信息（原样保留回写，兼容 Obsidian 等编辑器） */
  frontmatterRaw?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VaultTombstone {
  id: string;
  kind: 'note' | 'project';
  deletedAt: string;
}

export interface SyncBaseRecord {
  hash: string;
  updatedAt: string;
}

export interface VaultTrashNote {
  note: VaultNote;
  deletedAt: string;
}

export interface VaultNoteSnapshot {
  id: string;
  noteId: string;
  title: string;
  content: string;
  savedAt: string;
  reason?: 'manual' | 'auto' | 'rollback';
}

export interface VaultTemplate {
  id: string;
  name: string;
  nameEn?: string;
  description: string;
  descriptionEn?: string;
  defaultTitle: string;
  defaultTitleEn?: string;
  tags: string[];
  content: string;
  custom?: boolean;
}

export interface VaultState {
  projects: VaultProject[];
  notes: VaultNote[];
  tombstones: VaultTombstone[];
  /** 本地回收站（30 天内可一键恢复，不上传云端） */
  trash?: VaultTrashNote[];
  /** 本地历史版本快照（按 noteId 归档，每篇保留最近 15 版） */
  snapshots?: Record<string, VaultNoteSnapshot[]>;
  /** 用户自定义笔记模板 */
  templates?: VaultTemplate[];
  /** 上次成功同步后的远端基线哈希表（用于精准三向增量比对） */
  lastSyncBase: Record<string, SyncBaseRecord>;
  lastSyncedAt: string | null;
}

export type CosSyncMode = 'sts' | 'direct';

export interface DirectCosConfig {
  bucket: string;
  region: string;
  prefix: string;
  secretId: string;
  secretKey: string;
}

export interface VaultSyncSettings {
  mode: CosSyncMode;
  direct: DirectCosConfig;
  rememberPassphrase: boolean;
  savedPassphrase?: string;
}

export interface RemoteNoteIndex {
  id: string;
  projectId: string;
  hash: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface RemoteAssetIndex {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface RemoteManifest {
  version: 1;
  verifyToken: 'STOPLESS_VAULT_OK';
  updatedAt: string;
  projects: VaultProject[];
  projectTombstones: VaultTombstone[];
  notes: Record<string, RemoteNoteIndex>;
  assets?: Record<string, RemoteAssetIndex>;
}

export interface VaultAssetRecord {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  bytes: Uint8Array<ArrayBuffer>;
  createdAt: string;
}

export interface SyncReport {
  uploaded: number;
  downloaded: number;
  deletedLocal: number;
  deletedRemote: number;
  conflicts: number;
  syncedAt: string;
}
