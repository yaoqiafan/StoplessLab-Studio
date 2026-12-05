import { createCosClient, type CosSessionCreds } from './cosClient';
import {
  clearCryptoSession,
  decryptBytesPayload,
  decryptJsonPayload,
  encryptBytesPayload,
  encryptJsonPayload,
  sha256Hex,
} from './crypto';
import {
  extractAssetFileNamesFromMarkdown,
  getAssetFromIdb,
  saveAssetToIdb,
} from './localStore';
import type {
  RemoteAssetIndex,
  RemoteManifest,
  SyncBaseRecord,
  SyncReport,
  VaultNote,
  VaultProject,
  VaultState,
  VaultTombstone,
} from './types';

function noteFingerprintSource(note: VaultNote): string {
  return JSON.stringify({
    projectId: note.projectId,
    title: note.title,
    date: note.date,
    tags: note.tags,
    pinned: Boolean(note.pinned),
    content: note.content,
    frontmatterRaw: note.frontmatterRaw,
  });
}

function mergeProjects(
  localProjects: VaultProject[],
  remoteProjects: VaultProject[],
  localTombstones: VaultTombstone[],
  remoteTombstones: VaultTombstone[],
): { projects: VaultProject[]; projectTombstones: VaultTombstone[] } {
  const tombMap = new Map<string, VaultTombstone>();
  for (const t of [...localTombstones, ...remoteTombstones]) {
    if (t.kind !== 'project') continue;
    const prev = tombMap.get(t.id);
    if (!prev || t.deletedAt > prev.deletedAt) tombMap.set(t.id, t);
  }

  const projMap = new Map<string, VaultProject>();
  for (const p of [...localProjects, ...remoteProjects]) {
    const tomb = tombMap.get(p.id);
    if (tomb && tomb.deletedAt >= p.updatedAt) continue;
    const prev = projMap.get(p.id);
    if (!prev || p.updatedAt >= prev.updatedAt) {
      projMap.set(p.id, p);
    }
  }

  return {
    projects: Array.from(projMap.values()).sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    ),
    projectTombstones: Array.from(tombMap.values()),
  };
}

/**
 * 增量三向端到端加密同步引擎（Local-First <-> 腾讯云 COS 密文存储）
 * - 本地先做 AES-256-GCM 加密，COS 仅存储 manifest.enc 与 items/<id>.enc
 * - 双方离线同时修改同一篇笔记时自动生成「冲突副本」，绝不丢失任何字句
 */
export async function runEncryptedCosSync(opts: {
  creds: CosSessionCreds;
  passphrase: string;
  localState: VaultState;
}): Promise<{ nextState: VaultState; report: SyncReport }> {
  try {
    return await runEncryptedCosSyncInner(opts);
  } finally {
    clearCryptoSession();
  }
}

async function runEncryptedCosSyncInner(opts: {
  creds: CosSessionCreds;
  passphrase: string;
  localState: VaultState;
}): Promise<{ nextState: VaultState; report: SyncReport }> {
  const { creds, passphrase, localState } = opts;
  const cos = createCosClient(creds);

  // 1. 拉取并解密远端索引 manifest.enc（首次同步若 404 则初始化空索引）
  let remote: RemoteManifest | null = null;
  const manifestBuf = await cos.getObject('manifest.enc');
  if (manifestBuf) {
    remote = await decryptJsonPayload<RemoteManifest>(manifestBuf, passphrase);
    if (remote?.verifyToken !== 'STOPLESS_VAULT_OK') {
      throw new Error('远端索引校验失败：加密口令不匹配');
    }
  } else {
    remote = {
      version: 1,
      verifyToken: 'STOPLESS_VAULT_OK',
      updatedAt: new Date(0).toISOString(),
      projects: [],
      projectTombstones: [],
      notes: {},
    };
  }

  // 2. 合并项目分类
  const { projects, projectTombstones } = mergeProjects(
    localState.projects,
    remote.projects ?? [],
    localState.tombstones,
    remote.projectTombstones ?? [],
  );

  // 3. 计算所有本地笔记当前内容哈希
  const localNoteMap = new Map<string, VaultNote>();
  const localHashMap = new Map<string, string>();
  for (const n of localState.notes) {
    localNoteMap.set(n.id, n);
    localHashMap.set(n.id, await sha256Hex(noteFingerprintSource(n)));
  }

  const localNoteTombMap = new Map<string, VaultTombstone>();
  for (const t of localState.tombstones) {
    if (t.kind === 'note') localNoteTombMap.set(t.id, t);
  }

  const baseMap = localState.lastSyncBase ?? {};
  const remoteNotes = remote.notes ?? {};
  const allNoteIds = new Set<string>([
    ...localNoteMap.keys(),
    ...Object.keys(remoteNotes),
    ...localNoteTombMap.keys(),
  ]);

  const nextNotesMap = new Map<string, VaultNote>();
  const nextRemoteNotes: Record<string, RemoteManifest['notes'][string]> = {};
  const nextSyncBase: Record<string, SyncBaseRecord> = {};
  const nextNoteTombstones: VaultTombstone[] = [];

  const report: SyncReport = {
    uploaded: 0,
    downloaded: 0,
    deletedLocal: 0,
    deletedRemote: 0,
    conflicts: 0,
    syncedAt: new Date().toISOString(),
  };

  /** 以本地版本为准上传（用于本地新增/修改，以及远端索引存在但密文文件缺失时的自愈） */
  const uploadLocal = async (id: string, localNote: VaultNote, localHash: string) => {
    const encBytes = await encryptJsonPayload(localNote, passphrase);
    await cos.putObject(`items/${id}.enc`, encBytes);
    report.uploaded += 1;
    nextNotesMap.set(id, localNote);
    nextRemoteNotes[id] = {
      id,
      projectId: localNote.projectId,
      hash: localHash,
      updatedAt: localNote.updatedAt,
    };
    nextSyncBase[id] = { hash: localHash, updatedAt: localNote.updatedAt };
  };

  for (const id of allNoteIds) {
    const localNote = localNoteMap.get(id);
    const localHash = localHashMap.get(id);
    const localTomb = localNoteTombMap.get(id);
    const remoteMeta = remoteNotes[id];
    const base = baseMap[id];

    const localDeleted = !localNote && Boolean(localTomb);
    const remoteDeleted = Boolean(remoteMeta?.deletedAt);
    const remoteActive = Boolean(remoteMeta && !remoteMeta.deletedAt);

    const localChanged = localNote ? !base || base.hash !== localHash : localDeleted;
    const remoteChanged = remoteActive
      ? !base || base.hash !== remoteMeta.hash
      : remoteDeleted && Boolean(base);

    // Case A: 双方都已删除
    if (localDeleted && (remoteDeleted || !remoteMeta)) {
      const delAt =
        remoteMeta?.deletedAt && localTomb && remoteMeta.deletedAt > localTomb.deletedAt
          ? remoteMeta.deletedAt
          : localTomb?.deletedAt || report.syncedAt;
      nextRemoteNotes[id] = {
        id,
        projectId: remoteMeta?.projectId || '',
        hash: '',
        updatedAt: delAt,
        deletedAt: delAt,
      };
      nextNoteTombstones.push({ id, kind: 'note', deletedAt: delAt });
      continue;
    }

    // Case B: 本地删除且远端未改 -> 删除远端密文并写入软删除墓碑
    if (localDeleted && remoteActive && !remoteChanged) {
      await cos.deleteObject(`items/${id}.enc`);
      const delAt = localTomb!.deletedAt;
      nextRemoteNotes[id] = {
        id,
        projectId: remoteMeta.projectId,
        hash: '',
        updatedAt: delAt,
        deletedAt: delAt,
      };
      nextNoteTombstones.push({ id, kind: 'note', deletedAt: delAt });
      report.deletedRemote += 1;
      continue;
    }

    // Case C: 远端删除且本地未改 -> 本地移除
    if (remoteDeleted && localNote && !localChanged) {
      nextRemoteNotes[id] = remoteMeta;
      nextNoteTombstones.push({ id, kind: 'note', deletedAt: remoteMeta.deletedAt! });
      report.deletedLocal += 1;
      continue;
    }

    // Case D: 仅本地新增或修改（且远端未改，或内容哈希完全一致）
    if (localNote && (!remoteActive || !remoteChanged || localHash === remoteMeta.hash)) {
      if (!remoteActive || localHash !== remoteMeta.hash) {
        const encBytes = await encryptJsonPayload(localNote, passphrase);
        await cos.putObject(`items/${id}.enc`, encBytes);
        report.uploaded += 1;
      }
      nextNotesMap.set(id, localNote);
      nextRemoteNotes[id] = {
        id,
        projectId: localNote.projectId,
        hash: localHash!,
        updatedAt: localNote.updatedAt,
      };
      nextSyncBase[id] = { hash: localHash!, updatedAt: localNote.updatedAt };
      continue;
    }

    // Case E: 仅远端新增或修改（本地不存在或本地未改）
    if (remoteActive && (!localNote || !localChanged)) {
      const blob = await cos.getObject(`items/${id}.enc`);
      if (blob) {
        const decrypted = await decryptJsonPayload<VaultNote>(blob, passphrase);
        const h = await sha256Hex(noteFingerprintSource(decrypted));
        nextNotesMap.set(id, decrypted);
        nextRemoteNotes[id] = {
          id,
          projectId: decrypted.projectId,
          hash: h,
          updatedAt: decrypted.updatedAt,
        };
        nextSyncBase[id] = { hash: h, updatedAt: decrypted.updatedAt };
        report.downloaded += 1;
      } else if (localNote && localHash) {
        // 远端索引有记录但密文文件丢失：保留本地版本并重新上传，绝不因此删除本地笔记
        await uploadLocal(id, localNote, localHash);
      }
      continue;
    }

    // Case F: 双方都修改了同一篇笔记且内容不同 -> 冲突保护！保留远端版本 + 本地副本另存新笔记
    if (localNote && remoteActive && localChanged && remoteChanged && localHash !== remoteMeta.hash) {
      const blob = await cos.getObject(`items/${id}.enc`);
      if (blob) {
        const remoteNote = await decryptJsonPayload<VaultNote>(blob, passphrase);
        const remoteHash = await sha256Hex(noteFingerprintSource(remoteNote));
        nextNotesMap.set(id, remoteNote);
        nextRemoteNotes[id] = {
          id,
          projectId: remoteNote.projectId,
          hash: remoteHash,
          updatedAt: remoteNote.updatedAt,
        };
        nextSyncBase[id] = { hash: remoteHash, updatedAt: remoteNote.updatedAt };
        report.downloaded += 1;

        // 本地版本另存为独立冲突副本并同步上云，确保零丢失
        const stamp = new Date().toISOString().slice(5, 16).replace('T', ' ');
        const conflictId = `${id}-conflict-${Date.now().toString(36)}`;
        const conflictCopy: VaultNote = {
          ...localNote,
          id: conflictId,
          title: `${localNote.title} (冲突副本 ${stamp})`,
          fileName: undefined,
          updatedAt: report.syncedAt,
        };
        const copyHash = await sha256Hex(noteFingerprintSource(conflictCopy));
        const encCopy = await encryptJsonPayload(conflictCopy, passphrase);
        await cos.putObject(`items/${conflictId}.enc`, encCopy);
        nextNotesMap.set(conflictId, conflictCopy);
        nextRemoteNotes[conflictId] = {
          id: conflictId,
          projectId: conflictCopy.projectId,
          hash: copyHash,
          updatedAt: conflictCopy.updatedAt,
        };
        nextSyncBase[conflictId] = { hash: copyHash, updatedAt: conflictCopy.updatedAt };
        report.conflicts += 1;
        report.uploaded += 1;
      } else {
        // 远端密文文件缺失，无从冲突：直接以本地修改为准重新上传
        await uploadLocal(id, localNote, localHash!);
      }
      continue;
    }

    // 兜底：任何未覆盖的情况都保留本地笔记，绝不静默丢弃
    if (localNote && localHash) {
      nextNotesMap.set(id, localNote);
      if (base) nextSyncBase[id] = base;
      if (remoteMeta) nextRemoteNotes[id] = remoteMeta;
    } else if (remoteMeta) {
      nextRemoteNotes[id] = remoteMeta;
    }
  }

  // 确保所有笔记归属的项目都存在（防止孤儿笔记）
  const projIdSet = new Set(projects.map((p) => p.id));
  for (const n of nextNotesMap.values()) {
    if (!projIdSet.has(n.projectId)) {
      const ts = report.syncedAt;
      projects.push({
        id: n.projectId,
        name: '同步恢复项目',
        folderName: '同步恢复项目',
        color: '#38BDF8',
        status: 'active',
        createdAt: ts,
        updatedAt: ts,
      });
      projIdSet.add(n.projectId);
    }
  }

  // 4. 增量端到端加密同步笔记引用的本地插图资产（assets/<fileName>.enc）
  const referencedAssets = new Set<string>();
  for (const n of nextNotesMap.values()) {
    for (const f of extractAssetFileNamesFromMarkdown(n.content)) {
      referencedAssets.add(f);
    }
  }

  const nextRemoteAssets: Record<string, RemoteAssetIndex> = {
    ...(remote.assets ?? {}),
  };

  for (const fileName of referencedAssets) {
    const localAsset = await getAssetFromIdb(fileName);
    const remoteMeta = nextRemoteAssets[fileName];
    if (localAsset && !remoteMeta) {
      const encImg = await encryptBytesPayload(localAsset.bytes, passphrase);
      await cos.putObject(`assets/${fileName}.enc`, encImg);
      nextRemoteAssets[fileName] = {
        fileName,
        mimeType: localAsset.mimeType,
        sizeBytes: localAsset.sizeBytes,
        updatedAt: localAsset.createdAt || report.syncedAt,
      };
      report.uploaded += 1;
    } else if (!localAsset && remoteMeta) {
      const encBlob = await cos.getObject(`assets/${fileName}.enc`);
      if (encBlob) {
        const plainBytes = await decryptBytesPayload(encBlob, passphrase);
        await saveAssetToIdb({
          fileName,
          mimeType: remoteMeta.mimeType || 'image/webp',
          sizeBytes: plainBytes.byteLength,
          bytes: plainBytes,
          createdAt: remoteMeta.updatedAt || report.syncedAt,
        });
        report.downloaded += 1;
      }
    }
  }

  // 清理 COS 上不再被引用的孤儿加密图片（回收站与历史快照引用的图片同样保留，保证恢复后配图完整）
  const keepAssets = new Set(referencedAssets);
  for (const t of localState.trash ?? []) {
    for (const f of extractAssetFileNamesFromMarkdown(t.note.content)) keepAssets.add(f);
  }
  for (const list of Object.values(localState.snapshots ?? {})) {
    for (const snap of list) {
      for (const f of extractAssetFileNamesFromMarkdown(snap.content)) keepAssets.add(f);
    }
  }
  for (const remoteFileName of Object.keys(nextRemoteAssets)) {
    if (!keepAssets.has(remoteFileName)) {
      try {
        await cos.deleteObject(`assets/${remoteFileName}.enc`);
      } catch {
        // ignore
      }
      delete nextRemoteAssets[remoteFileName];
    }
  }

  // 5. 加密并上传最新 manifest.enc
  const nextManifest: RemoteManifest = {
    version: 1,
    verifyToken: 'STOPLESS_VAULT_OK',
    updatedAt: report.syncedAt,
    projects,
    projectTombstones,
    notes: nextRemoteNotes,
    assets: nextRemoteAssets,
  };
  const manifestEnc = await encryptJsonPayload(nextManifest, passphrase);
  await cos.putObject('manifest.enc', manifestEnc);

  const nextState: VaultState = {
    projects,
    notes: Array.from(nextNotesMap.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    ),
    tombstones: [...projectTombstones, ...nextNoteTombstones],
    trash: localState.trash ?? [],
    snapshots: localState.snapshots ?? {},
    templates: localState.templates ?? [],
    lastSyncBase: nextSyncBase,
    lastSyncedAt: report.syncedAt,
  };

  return { nextState, report };
}

/**
 * 同步是异步的（可能持续数秒到数分钟），期间用户仍可继续编辑。
 * 将同步结果与「当前最新本地状态」合并：同步期间被修改/新建/删除的笔记以本地为准，
 * 其同步基线保持旧值，下次同步时会被识别为本地修改并上传。
 */
export function mergeEditsDuringSync(
  syncedFrom: VaultState,
  current: VaultState,
  synced: VaultState,
): VaultState {
  if (current === syncedFrom) return synced;

  const fromById = new Map(syncedFrom.notes.map((n) => [n.id, n]));
  const currentIds = new Set(current.notes.map((n) => n.id));
  const deletedDuringSync = new Set(
    syncedFrom.notes.filter((n) => !currentIds.has(n.id)).map((n) => n.id),
  );

  const notesById = new Map(synced.notes.map((n) => [n.id, n]));
  for (const id of deletedDuringSync) notesById.delete(id);
  for (const n of current.notes) {
    if (fromById.get(n.id) !== n) notesById.set(n.id, n);
  }

  const fromProjIds = new Set(syncedFrom.projects.map((p) => p.id));
  const currentProjById = new Map(current.projects.map((p) => [p.id, p]));
  const projects = synced.projects.filter(
    (p) => !(fromProjIds.has(p.id) && !currentProjById.has(p.id)),
  );
  const projIds = new Set(projects.map((p) => p.id));
  for (const p of current.projects) {
    if (!projIds.has(p.id)) {
      projects.push(p);
      projIds.add(p.id);
    }
  }

  const activeIds = new Set(notesById.keys());
  const tombKeys = new Set(synced.tombstones.map((t) => `${t.kind}:${t.id}`));
  const tombstones = synced.tombstones.filter((t) => !(t.kind === 'note' && activeIds.has(t.id)));
  for (const t of current.tombstones) {
    const k = `${t.kind}:${t.id}`;
    if (tombKeys.has(k)) continue;
    if (t.kind === 'note' && !deletedDuringSync.has(t.id)) continue;
    if (t.kind === 'project' && !(fromProjIds.has(t.id) && !currentProjById.has(t.id))) continue;
    tombstones.push(t);
  }

  return {
    ...synced,
    projects,
    notes: Array.from(notesById.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    tombstones,
    trash: current.trash ?? [],
    snapshots: current.snapshots ?? {},
    templates: current.templates ?? [],
  };
}
