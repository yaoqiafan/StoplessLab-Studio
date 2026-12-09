/**
 * 阅读器标签页去重判定（纯函数，便于 Node 单测）：
 * - 双方都有磁盘句柄且支持 FileSystemFileHandle.isSameEntry 时，以系统级文件标识为准
 *   （同名但不同目录的两个文件不会误合并；同一文件跨会话/多次双击/从最近列表打开精准命中）
 * - 任一方缺少句柄（如 <input type="file"> 或拖拽降级）时，按「文件名 + 字节数 + 最后修改时间」匹配
 */
import type { ReaderFileHandle } from './launchBridge';

type SameEntryHandle = ReaderFileHandle & {
  isSameEntry?: (other: ReaderFileHandle) => Promise<boolean>;
};

export interface FileIdentityLike {
  file?: { name: string; size: number; lastModified: number } | null;
  handle?: ReaderFileHandle | null;
}

export async function isSameFileHandle(a: ReaderFileHandle, b: ReaderFileHandle): Promise<boolean> {
  if (a === b) return true;
  if (a.name !== b.name) return false;
  const fn = (a as SameEntryHandle).isSameEntry;
  if (typeof fn !== 'function') return false;
  try {
    return await fn.call(a, b);
  } catch {
    return false;
  }
}

function sameFileMetadata(
  a?: { name: string; size: number; lastModified: number } | null,
  b?: { name: string; size: number; lastModified: number } | null,
): boolean {
  if (!a || !b) return false;
  if (a.lastModified <= 0 || b.lastModified <= 0) return false;
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
}

/**
 * 判断两个文件条目是否指向同一份本地文件。
 */
export async function isSameOpenedFile(a: FileIdentityLike, b: FileIdentityLike): Promise<boolean> {
  const ha = a.handle ?? null;
  const hb = b.handle ?? null;
  if (ha && hb) {
    if (ha === hb) return true;
    const hasNativeCheck =
      typeof (ha as SameEntryHandle).isSameEntry === 'function' ||
      typeof (hb as SameEntryHandle).isSameEntry === 'function';
    if (hasNativeCheck) {
      if (typeof (ha as SameEntryHandle).isSameEntry === 'function') {
        return await isSameFileHandle(ha, hb);
      }
      return await isSameFileHandle(hb, ha);
    }
    // 非 Chromium 模拟句柄不支持 isSameEntry 时，退回按文件元数据比对
    return sameFileMetadata(a.file, b.file);
  }
  return sameFileMetadata(a.file, b.file);
}

/**
 * 在已有列表中查找与目标指向同一份文件的下标，未命中返回 -1。
 */
export async function findMatchingFileIndex<T extends FileIdentityLike>(
  list: readonly T[],
  target: FileIdentityLike,
): Promise<number> {
  for (let i = 0; i < list.length; i++) {
    if (await isSameOpenedFile(list[i], target)) return i;
  }
  return -1;
}
