/**
 * 在文件中查找（Notepad++「在文件中查找」）：递归遍历文件夹、按通配符过滤、逐行匹配
 */
import { decodeBytes, detectTextEncoding, getExtension, isReadableFileName, type TextEncodingId } from './fileEngine';
import type { ReaderDirectoryHandle, ReaderFileHandle } from './launchBridge';

export interface SearchOptions {
  regex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
}

export interface LineHit {
  lineNo: number;
  /** 第一处匹配在行内的位置（0 起） */
  col: number;
  matchLen: number;
  /** 截断后的行内容（长行只保留匹配附近） */
  preview: string;
  /** 匹配在 preview 里的位置 */
  previewCol: number;
}

/** 默认跳过的目录（依赖、构建产物、版本库） */
export const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  'bin',
  'obj',
  'dist',
  'build',
  'out',
  '.vs',
  '.idea',
  '.vscode',
  'packages',
  '__pycache__',
  '.next',
  'target',
  '.cache',
]);

export const FIND_MAX_FILE_BYTES = 24 * 1024 * 1024;
export const FIND_MAX_FILES = 20_000;
export const FIND_MAX_HITS = 5_000;
export const FIND_MAX_HITS_PER_FILE = 200;

const IMAGE_ONLY_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico', 'avif']);

export function buildSearchRegex(query: string, opts: SearchOptions): { re: RegExp | null; error: string | null } {
  if (!query) return { re: null, error: null };
  const body = opts.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const source = opts.wholeWord ? `(?<![\\p{L}\\p{N}_])(?:${body})(?![\\p{L}\\p{N}_])` : body;
  const flags = `g${opts.caseSensitive ? '' : 'i'}`;
  try {
    return { re: new RegExp(source, `${flags}u`), error: null };
  } catch (err) {
    // 有些写法（如 \-）只在非 Unicode 模式下合法
    if (!opts.wholeWord) {
      try {
        return { re: new RegExp(source, flags), error: null };
      } catch {
        /* 用下面的错误信息 */
      }
    }
    return { re: null, error: err instanceof Error ? err.message : String(err) };
  }
}

const PREVIEW_MAX = 240;

/** 在一段文本里逐行查找；返回命中的行（每行一条）与命中总行数 */
export function searchTextLines(text: string, re: RegExp, maxHits = FIND_MAX_HITS_PER_FILE): { hits: LineHit[]; total: number } {
  const hits: LineHit[] = [];
  let total = 0;
  let lineNo = 1;
  let start = 0;
  const len = text.length;
  while (start <= len) {
    let end = text.indexOf('\n', start);
    if (end === -1) end = len;
    let line = text.slice(start, end);
    if (line.endsWith('\r')) line = line.slice(0, -1);
    re.lastIndex = 0;
    const m = re.exec(line);
    if (m) {
      total++;
      if (hits.length < maxHits) {
        const col = m.index;
        const matchLen = m[0].length;
        let preview = line;
        let previewCol = col;
        if (line.length > PREVIEW_MAX) {
          const from = Math.max(0, col - 60);
          preview = (from > 0 ? '…' : '') + line.slice(from, from + PREVIEW_MAX) + (from + PREVIEW_MAX < line.length ? '…' : '');
          previewCol = col - from + (from > 0 ? 1 : 0);
        }
        hits.push({ lineNo, col, matchLen, preview, previewCol });
      }
    }
    if (end === len) break;
    start = end + 1;
    lineNo++;
  }
  return { hits, total };
}

/**
 * 「*.cs; *.xaml」→ 文件名过滤函数。留空时只搜文本类文件（跳过图片）。
 * 以 ! 开头表示排除，如「*.cs; !*.Designer.cs」
 */
export function compileFileFilter(pattern: string): (name: string) => boolean {
  const parts = pattern
    .split(/[;,\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const toRe = (glob: string) =>
    new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
  const include = parts.filter((p) => !p.startsWith('!')).map(toRe);
  const exclude = parts.filter((p) => p.startsWith('!')).map((p) => toRe(p.slice(1)));
  return (name: string) => {
    if (exclude.some((re) => re.test(name))) return false;
    if (include.length > 0) return include.some((re) => re.test(name));
    return isReadableFileName(name) && !IMAGE_ONLY_EXTS.has(getExtension(name));
  };
}

export interface WalkedFile {
  /** 相对所选文件夹的路径，如 src/app/Main.cs */
  path: string;
  handle: ReaderFileHandle;
}

/** 递归遍历文件夹（深度优先，同层按名称排序） */
export async function* walkDirectory(
  dir: ReaderDirectoryHandle,
  opts: { include: (name: string) => boolean; skipDirs: boolean; signal?: AbortSignal; prefix?: string },
): AsyncGenerator<WalkedFile> {
  const files: ReaderFileHandle[] = [];
  const dirs: ReaderDirectoryHandle[] = [];
  for await (const entry of dir.values()) {
    if (opts.signal?.aborted) return;
    if (entry.kind === 'file') {
      if (opts.include(entry.name)) files.push(entry);
    } else if (!(opts.skipDirs && (SKIP_DIRS.has(entry.name.toLowerCase()) || entry.name.startsWith('.')))) {
      dirs.push(entry);
    }
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true });
  files.sort(byName);
  dirs.sort(byName);
  const prefix = opts.prefix ?? '';
  for (const f of files) {
    if (opts.signal?.aborted) return;
    yield { path: prefix + f.name, handle: f };
  }
  for (const d of dirs) {
    if (opts.signal?.aborted) return;
    yield* walkDirectory(d, { ...opts, prefix: `${prefix}${d.name}/` });
  }
}

/** 读取文件文本用于搜索；二进制或过大返回 null */
export async function readTextForSearch(
  file: Blob,
  maxBytes = FIND_MAX_FILE_BYTES,
): Promise<{ text: string; encoding: TextEncodingId } | null> {
  if (file.size > maxBytes) return null;
  const encoding = await detectTextEncoding(file);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (encoding !== 'utf-16le') {
    // 前 8KB 含 NUL 视为二进制
    const n = Math.min(bytes.length, 8192);
    for (let i = 0; i < n; i++) if (bytes[i] === 0) return null;
  }
  return { text: decodeBytes(bytes, encoding), encoding };
}
