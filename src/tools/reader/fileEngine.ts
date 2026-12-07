import type { ReaderFileHandle } from './launchBridge';

export type ReaderFileKind =
  | 'image'
  | 'svg'
  | 'markdown'
  | 'json'
  | 'csv'
  | 'code'
  | 'text';

export type TextEncodingId = 'utf-8' | 'gb18030' | 'utf-16le';

/** 超过 6 MB 默认启用流式分片虚拟滚动只读模式，保障百 MB~GB 级文件 < 30ms 秒开 */
export const STREAM_THRESHOLD_BYTES = 6 * 1024 * 1024;
/** 允许手动切换到全量编辑模式的最大安全体积 */
export const MAX_EDITABLE_BYTES = 24 * 1024 * 1024;
/** 稀疏行号索引步长：每 512 行存一个精确字节偏移（2000 万行仅占 ~320KB 内存） */
export const LINE_CHECKPOINT_STRIDE = 512;

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico', 'avif']);
const MD_EXTS = new Set(['md', 'markdown', 'mdx']);
const JSON_EXTS = new Set(['json', 'jsonc']);
const CSV_EXTS = new Set(['csv', 'tsv']);
const CODE_EXTS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'cs',
  'xaml',
  'xml',
  'yaml',
  'yml',
  'toml',
  'html',
  'htm',
  'css',
  'scss',
  'py',
  'go',
  'rs',
  'java',
  'c',
  'cpp',
  'h',
  'hpp',
  'sql',
  'sh',
  'ps1',
  'bat',
]);

const PLAIN_TEXT_EXTS = new Set(['txt', 'log', 'ini', 'conf', 'cfg', 'env', 'properties', 'gitignore', 'svg']);

/** 文件夹批量导入时只收可读格式，跳过 exe / zip / 视频等二进制 */
export function isReadableFileName(filename: string): boolean {
  const ext = getExtension(filename);
  return (
    IMAGE_EXTS.has(ext) ||
    MD_EXTS.has(ext) ||
    JSON_EXTS.has(ext) ||
    CSV_EXTS.has(ext) ||
    CODE_EXTS.has(ext) ||
    PLAIN_TEXT_EXTS.has(ext)
  );
}

export function getExtension(filename: string): string {
  const clean = filename.trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  return idx >= 0 ? clean.slice(idx + 1) : '';
}

export function detectFileKind(filename: string, mime = ''): ReaderFileKind {
  const ext = getExtension(filename);
  const lowMime = mime.toLowerCase();
  if (ext === 'svg' || lowMime === 'image/svg+xml') return 'svg';
  if (IMAGE_EXTS.has(ext) || lowMime.startsWith('image/')) return 'image';
  if (MD_EXTS.has(ext)) return 'markdown';
  if (JSON_EXTS.has(ext) || lowMime === 'application/json') return 'json';
  if (CSV_EXTS.has(ext) || lowMime === 'text/csv' || lowMime === 'text/tab-separated-values') {
    return 'csv';
  }
  if (CODE_EXTS.has(ext)) return 'code';
  return 'text';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * 采样文件头部 64KB 自动探测文本编码（支持 UTF-8 / UTF-16LE / GB18030 防中文乱码）
 */
export async function detectTextEncoding(file: Blob): Promise<TextEncodingId> {
  const sampleBuf = await file.slice(0, Math.min(file.size, 64 * 1024)).arrayBuffer();
  const bytes = new Uint8Array(sampleBuf);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return 'utf-8';
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return 'utf-16le';
  }

  // 如果正好截断在多字节 UTF-8 字符中间，回退最多 3 字节避免误判
  let end = bytes.length;
  if (file.size > bytes.length && end > 4) {
    let tail = end - 1;
    while (tail > end - 4 && (bytes[tail] & 0xc0) === 0x80) {
      tail--;
    }
    if ((bytes[tail] & 0x80) !== 0) {
      end = tail;
    }
  }

  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end));
    return 'utf-8';
  } catch {
    return 'gb18030';
  }
}

export function decodeBytes(bytes: Uint8Array, encoding: TextEncodingId): string {
  try {
    return new TextDecoder(encoding, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

/** UTF-16LE 的换行是 0A 00 两字节，且必须落在偶数偏移；按字节扫 0x0A 会把「上」(U+4E0A) 等字误判为换行 */
function newlineUnit(encoding: TextEncodingId): 1 | 2 {
  return encoding === 'utf-16le' ? 2 : 1;
}

function isNewlineAt(bytes: Uint8Array, i: number, unit: 1 | 2): boolean {
  return unit === 1 ? bytes[i] === 0x0a : bytes[i] === 0x0a && bytes[i + 1] === 0x00;
}

/** 文件头是否带 BOM（保存时原样保留，避免改变文件字节签名） */
export function hasBom(bytes: Uint8Array, encoding: TextEncodingId): boolean {
  if (encoding === 'utf-8') return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  if (encoding === 'utf-16le') return bytes[0] === 0xff && bytes[1] === 0xfe;
  return false;
}

let gbTable: Map<number, number[]> | null = null;

/** 用浏览器自带 GB18030 解码器反向构建编码表（首次保存 GBK 文件时惰性构建一次，约几十毫秒） */
function getGb18030Table(): Map<number, number[]> {
  if (gbTable) return gbTable;
  const table = new Map<number, number[]>();
  const dec = new TextDecoder('gb18030');
  // 双字节区
  const trails: number[] = [];
  for (let t = 0x40; t <= 0xfe; t++) if (t !== 0x7f) trails.push(t);
  for (let lead = 0x81; lead <= 0xfe; lead++) {
    const row = new Uint8Array(trails.length * 2);
    trails.forEach((t, k) => {
      row[k * 2] = lead;
      row[k * 2 + 1] = t;
    });
    const str = dec.decode(row);
    if (str.length === trails.length) {
      for (let k = 0; k < trails.length; k++) {
        const cp = str.charCodeAt(k);
        if (cp !== 0xfffd && !table.has(cp)) table.set(cp, [lead, trails[k]]);
      }
    } else {
      trails.forEach((t) => {
        const ch = dec.decode(new Uint8Array([lead, t]));
        const cp = ch.charCodeAt(0);
        if (ch.length === 1 && cp !== 0xfffd && !table.has(cp)) table.set(cp, [lead, t]);
      });
    }
  }
  // 四字节区（覆盖 BMP 剩余字符）
  for (let b1 = 0x81; b1 <= 0x84; b1++) {
    for (let b2 = 0x30; b2 <= 0x39; b2++) {
      for (let b3 = 0x81; b3 <= 0xfe; b3++) {
        for (let b4 = 0x30; b4 <= 0x39; b4++) {
          const ch = dec.decode(new Uint8Array([b1, b2, b3, b4]));
          if (ch.length !== 1) continue;
          const cp = ch.charCodeAt(0);
          if (cp !== 0xfffd && !table.has(cp)) table.set(cp, [b1, b2, b3, b4]);
        }
      }
    }
  }
  // U+FFFD 在上面被当作解码错误过滤掉了，这里补上它真正的四字节编码
  table.set(0xfffd, [0x84, 0x31, 0xa4, 0x37]);
  gbTable = table;
  return table;
}

function encodeGb18030(text: string): Uint8Array<ArrayBuffer> {
  const table = getGb18030Table();
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp > 0xffff) {
      let linear = cp - 0x10000;
      const b4 = 0x30 + (linear % 10);
      linear = Math.floor(linear / 10);
      const b3 = 0x81 + (linear % 126);
      linear = Math.floor(linear / 126);
      const b2 = 0x30 + (linear % 10);
      const b1 = 0x90 + Math.floor(linear / 10);
      out.push(b1, b2, b3, b4);
    } else {
      const bytes = table.get(cp);
      if (bytes) out.push(...bytes);
      else out.push(0x3f); // 孤立代理项等无法编码的字符
    }
  }
  return new Uint8Array(out);
}

/** 按文件原编码（含 BOM）编码文本，保证原位保存不会把 GBK / UTF-16 文件偷偷改成 UTF-8 */
export function encodeText(
  text: string,
  encoding: TextEncodingId,
  withBom = false,
): Uint8Array<ArrayBuffer> {
  if (encoding === 'gb18030') return encodeGb18030(text);
  if (encoding === 'utf-16le') {
    const off = withBom ? 2 : 0;
    const out = new Uint8Array(off + text.length * 2);
    if (withBom) {
      out[0] = 0xff;
      out[1] = 0xfe;
    }
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      out[off + i * 2] = c & 0xff;
      out[off + i * 2 + 1] = c >> 8;
    }
    return out;
  }
  const body = new TextEncoder().encode(text);
  if (!withBom) return body;
  const out = new Uint8Array(body.length + 3);
  out.set([0xef, 0xbb, 0xbf]);
  out.set(body, 3);
  return out;
}

/**
 * 稀疏行号字节索引：支撑百 MB ~ GB 级超大文本文件毫秒级任意行跳转与虚拟滚动
 */
export interface LargeTextIndex {
  /** checkpoints[k] 表示第 k * stride 行（0-based）的起始字节偏移 */
  checkpoints: number[];
  stride: number;
  totalLines: number;
  indexedBytes: number;
  totalBytes: number;
  complete: boolean;
}

export interface NumberedLine {
  lineNo: number; // 1-based
  text: string;
}

/**
 * 首屏极速预览：仅切取前 256KB 解码，无论文件 50MB 还是 2GB 均 < 30ms 出字
 */
export async function readInitialPreviewLines(
  file: Blob,
  encoding: TextEncodingId,
  maxBytes = 256 * 1024,
): Promise<NumberedLine[]> {
  const sliceLen = Math.min(file.size, maxBytes);
  const bytes = new Uint8Array(await file.slice(0, sliceLen).arrayBuffer());
  const text = decodeBytes(bytes, encoding);
  const rawLines = text.split(/\r?\n/);
  // 如果未到文件末尾，丢弃可能被截断的最后一行残片
  if (sliceLen < file.size && rawLines.length > 1) {
    rawLines.pop();
  }
  return rawLines.map((line, i) => ({ lineNo: i + 1, text: line }));
}

/**
 * 后台 4MB 分片构建全文件稀疏换行符索引（每片之间让出主线程，不阻塞渲染与滚动）
 */
export async function buildLargeTextIndex(
  file: Blob,
  onProgress: (index: LargeTextIndex) => void,
  signal?: AbortSignal,
  encoding: TextEncodingId = 'utf-8',
  /** 传入已完成的索引则只扫描新增部分（日志跟踪：文件只追加时增量扩展） */
  resumeFrom?: LargeTextIndex,
): Promise<LargeTextIndex> {
  const unit = newlineUnit(encoding);
  const CHUNK_SIZE = 4 * 1024 * 1024;
  const stride = LINE_CHECKPOINT_STRIDE;
  const checkpoints: number[] = resumeFrom ? [...resumeFrom.checkpoints] : [0];
  let lineCount = resumeFrom ? resumeFrom.totalLines - 1 : 0; // 已遇到的换行数
  let offset = resumeFrom ? Math.min(resumeFrom.indexedBytes, file.size) : 0;
  const totalBytes = file.size;

  while (offset < totalBytes) {
    if (signal?.aborted) {
      return {
        checkpoints,
        stride,
        totalLines: Math.max(1, lineCount + 1),
        indexedBytes: offset,
        totalBytes,
        complete: false,
      };
    }

    const end = Math.min(totalBytes, offset + CHUNK_SIZE);
    const buf = await file.slice(offset, end).arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (unit === 1) {
      for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] === 0x0a) {
          lineCount++;
          if (lineCount % stride === 0) checkpoints.push(offset + i + 1);
        }
      }
    } else {
      // CHUNK_SIZE 为偶数，块内偶数下标即文件内偶数偏移
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        if (bytes[i] === 0x0a && bytes[i + 1] === 0x00) {
          lineCount++;
          if (lineCount % stride === 0) checkpoints.push(offset + i + 2);
        }
      }
    }
    offset = end;

    onProgress({
      checkpoints: [...checkpoints],
      stride,
      totalLines: Math.max(1, lineCount + 1),
      indexedBytes: offset,
      totalBytes,
      complete: offset >= totalBytes,
    });

    if (offset < totalBytes) {
      await new Promise<void>((r) => window.setTimeout(r, 0));
    }
  }

  return {
    checkpoints,
    stride,
    totalLines: Math.max(1, lineCount + 1),
    indexedBytes: totalBytes,
    totalBytes,
    complete: true,
  };
}

/**
 * 按行号区间精准分片读取（只切取该窗口对应字节，内存恒定在几十 KB）
 */
export async function readIndexedLines(
  file: Blob,
  index: LargeTextIndex,
  startLine1Based: number,
  lineCount: number,
  encoding: TextEncodingId,
): Promise<NumberedLine[]> {
  const safeStart0 = Math.max(0, Math.floor(startLine1Based) - 1);
  const cpIdx = Math.min(
    Math.floor(safeStart0 / index.stride),
    Math.max(0, index.checkpoints.length - 1),
  );
  const cpLine0 = cpIdx * index.stride;
  const byteStart = index.checkpoints[cpIdx] ?? 0;

  // 计算结束字节上限：取覆盖目标末行的下一个检查点，兜底给足 512KB
  const unit = newlineUnit(encoding);
  const endLine0 = safeStart0 + lineCount + 2;
  const endCpIdx = Math.ceil(endLine0 / index.stride);
  // 目标落在最后一个检查点之后（尾部不足 512 行或索引仍在构建）时，读到已索引的末尾，而不是固定 512KB
  const tailEnd = index.complete ? file.size : Math.max(index.indexedBytes, byteStart + 512 * 1024);
  let byteEnd = endCpIdx < index.checkpoints.length ? index.checkpoints[endCpIdx] : Math.min(file.size, tailEnd);

  // 防止单行极长时切片过小，也限制单次读取最多 4MB 避免内存尖峰
  if (byteEnd <= byteStart) {
    byteEnd = Math.min(file.size, byteStart + 256 * 1024);
  }
  byteEnd = Math.min(file.size, Math.min(byteEnd, byteStart + 4 * 1024 * 1024));

  const bytes = new Uint8Array(await file.slice(byteStart, byteEnd).arrayBuffer());
  const skipLines = safeStart0 - cpLine0;

  // 在字节级快速跳过 skipLines 个换行符
  let pos = 0;
  let skipped = 0;
  while (skipped < skipLines && pos < bytes.length) {
    if (isNewlineAt(bytes, pos, unit)) skipped++;
    pos += unit;
  }
  // 读取窗口内没能走到目标行：宁可返回空，也不要把别的行标成错误行号
  if (skipped < skipLines) return [];

  const out: NumberedLine[] = [];
  let lineStart = pos;
  let curLineNo = safeStart0 + 1;
  const atFileEnd = byteEnd >= file.size;

  while (out.length < lineCount && pos <= bytes.length) {
    const isEof = pos >= bytes.length;
    if (isEof || isNewlineAt(bytes, pos, unit)) {
      if (isEof && lineStart >= bytes.length && (out.length > 0 || !atFileEnd)) {
        break;
      }
      let sliceEnd = Math.min(pos, bytes.length);
      const crAt = sliceEnd - unit;
      if (crAt >= lineStart && bytes[crAt] === 0x0d && (unit === 1 || bytes[crAt + 1] === 0x00)) {
        sliceEnd = crAt;
      }
      const lineText = decodeBytes(bytes.subarray(lineStart, sliceEnd), encoding);
      out.push({ lineNo: curLineNo, text: lineText });
      curLineNo++;
      lineStart = pos + unit;
      if (isEof) break;
    }
    pos += unit;
  }

  return out;
}

export interface StreamSearchHit {
  lineNo: number;
  preview: string;
}

/**
 * 流式全文件搜索（4MB 分块扫完几百 MB~GB 文件，绝不把全文加载进内存）
 */
export async function streamSearchLargeFile(
  file: Blob,
  query: string,
  encoding: TextEncodingId,
  onProgress: (hits: StreamSearchHit[], progressPct: number) => void,
  signal?: AbortSignal,
  maxHits = 300,
): Promise<StreamSearchHit[]> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const CHUNK_SIZE = 3 * 1024 * 1024;
  const hits: StreamSearchHit[] = [];
  let offset = 0;
  let carry = '';
  let lineNo = 1;
  // 流式解码器：分块边界切断的多字节字符（中文）会留到下一块拼接，而不是变成乱码导致漏搜
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(encoding);
  } catch {
    decoder = new TextDecoder('utf-8');
  }

  while (offset < file.size && hits.length < maxHits) {
    if (signal?.aborted) break;
    const end = Math.min(file.size, offset + CHUNK_SIZE);
    const bytes = new Uint8Array(await file.slice(offset, end).arrayBuffer());
    const text = carry + decoder.decode(bytes, { stream: end < file.size });
    const parts = text.split(/\r?\n/);

    // 最后一行可能被分块截断，留给下一块拼接
    if (end < file.size) {
      carry = parts.pop() ?? '';
    } else {
      carry = '';
    }

    for (let i = 0; i < parts.length; i++) {
      const line = parts[i];
      if (line.toLowerCase().includes(needle)) {
        hits.push({
          lineNo,
          preview: line.length > 180 ? `${line.slice(0, 180)}…` : line,
        });
        if (hits.length >= maxHits) break;
      }
      lineNo++;
    }

    offset = end;
    onProgress([...hits], Math.min(100, Math.round((offset / Math.max(1, file.size)) * 100)));
    await new Promise<void>((r) => window.setTimeout(r, 0));
  }

  if (carry && hits.length < maxHits && !signal?.aborted) {
    if (carry.toLowerCase().includes(needle)) {
      hits.push({
        lineNo,
        preview: carry.length > 180 ? `${carry.slice(0, 180)}…` : carry,
      });
    }
    onProgress([...hits], 100);
  }

  return hits;
}

// ---------------------------------------------------------------------------
// 行过滤（Notepad++「标记 → 复制标记行」/ 只看匹配行），小文件与流式大文件共用
// ---------------------------------------------------------------------------

export interface LineMatcherOptions {
  regex: boolean;
  caseSensitive: boolean;
  /** 反选：保留「不匹配」的行（如排除 DEBUG） */
  invert: boolean;
}

export interface FilteredLine {
  lineNo: number;
  text: string;
}

/** 过滤结果最多保留的行数，防止几 GB 日志全部命中时内存爆掉 */
export const MAX_FILTER_LINES = 100_000;
const MAX_FILTER_LINE_CHARS = 10_000;

export function buildLineMatcher(
  query: string,
  opts: LineMatcherOptions,
): { test: (line: string) => boolean; error: string | null } {
  let base: (line: string) => boolean;
  if (opts.regex) {
    try {
      const re = new RegExp(query, opts.caseSensitive ? 'u' : 'iu');
      base = (line) => re.test(line);
    } catch (err) {
      return { test: () => false, error: err instanceof Error ? err.message : 'Invalid RegExp' };
    }
  } else if (opts.caseSensitive) {
    base = (line) => line.includes(query);
  } else {
    const needle = query.toLowerCase();
    base = (line) => line.toLowerCase().includes(needle);
  }
  return { test: opts.invert ? (line) => !base(line) : base, error: null };
}

function clipLine(text: string): string {
  return text.length > MAX_FILTER_LINE_CHARS ? `${text.slice(0, MAX_FILTER_LINE_CHARS)}…` : text;
}

export function filterTextLines(
  text: string,
  test: (line: string) => boolean,
  max = MAX_FILTER_LINES,
): { lines: FilteredLine[]; truncated: boolean; totalLines: number } {
  const lines: FilteredLine[] = [];
  let truncated = false;
  let lineNo = 0;
  let start = 0;
  while (start <= text.length) {
    let nl = text.indexOf('\n', start);
    if (nl < 0) nl = text.length;
    lineNo++;
    let line = text.slice(start, nl);
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (test(line)) {
      if (lines.length >= max) {
        truncated = true;
      } else {
        lines.push({ lineNo, text: clipLine(line) });
      }
    }
    start = nl + 1;
  }
  return { lines, truncated, totalLines: lineNo };
}

/**
 * 流式过滤大文件：按完整行切分（以换行字节为界，不会切断多字节字符），
 * 返回下一次增量过滤的起点（字节偏移 + 行号），供日志跟踪时只扫描新增内容
 */
export async function streamFilterLargeFile(
  file: Blob,
  encoding: TextEncodingId,
  test: (line: string) => boolean,
  opts: {
    startOffset?: number;
    startLine?: number;
    signal?: AbortSignal;
    onProgress?: (lines: FilteredLine[], pct: number) => void;
    max?: number;
  } = {},
): Promise<{ lines: FilteredLine[]; truncated: boolean; endOffset: number; endLine: number }> {
  const unit = newlineUnit(encoding);
  const max = opts.max ?? MAX_FILTER_LINES;
  const CHUNK_SIZE = 3 * 1024 * 1024;
  const lines: FilteredLine[] = [];
  let truncated = false;
  let offset = opts.startOffset ?? 0; // 已完整处理到的字节（总在行首）
  let lineNo = opts.startLine ?? 1; // offset 处那一行的行号
  let carry = new Uint8Array(0);
  let readPos = offset;

  const consume = (bytes: Uint8Array) => {
    const text = decodeBytes(bytes, encoding);
    const parts = text.split('\n');
    // bytes 以换行结尾时最后一段为空串，不是一行
    if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
    for (let part of parts) {
      if (part.endsWith('\r')) part = part.slice(0, -1);
      if (test(part)) {
        if (lines.length >= max) truncated = true;
        else lines.push({ lineNo, text: clipLine(part) });
      }
      lineNo++;
    }
  };

  while (readPos < file.size) {
    if (opts.signal?.aborted) break;
    const end = Math.min(file.size, readPos + CHUNK_SIZE);
    const chunk = new Uint8Array(await file.slice(readPos, end).arrayBuffer());
    readPos = end;
    const buf = new Uint8Array(carry.length + chunk.length);
    buf.set(carry);
    buf.set(chunk, carry.length);
    // 找最后一个换行（UTF-16 需两字节对齐；buf 起点总在行首，偶数对齐成立）
    let lastNl = -1;
    for (let i = buf.length - unit; i >= 0; i -= 1) {
      if (unit === 2 && i % 2 !== 0) continue;
      if (isNewlineAt(buf, i, unit)) {
        lastNl = i;
        break;
      }
    }
    if (lastNl >= 0) {
      const cut = lastNl + unit;
      consume(buf.subarray(0, cut));
      offset += cut;
      carry = buf.slice(cut);
    } else if (buf.length > 16 * 1024 * 1024) {
      // 极端超长单行：强制当作一行处理，避免 carry 无限增长
      consume(buf);
      offset += buf.length;
      carry = new Uint8Array(0);
    } else {
      carry = buf;
    }
    opts.onProgress?.(lines, Math.min(100, Math.round((readPos / Math.max(1, file.size)) * 100)));
    if (readPos < file.size) await new Promise<void>((r) => window.setTimeout(r, 0));
  }
  // 末尾没有换行的最后一行（日志可能正写到一半）：本次计入结果，但 endOffset / endLine 停在它的行首，
  // 下次增量过滤会重新检查这一行；调用方需丢弃旧结果中 lineNo >= endLine 的行
  if (!opts.signal?.aborted && carry.length > 0) {
    const resumeLine = lineNo;
    consume(carry);
    lineNo = resumeLine;
  }
  return { lines, truncated, endOffset: offset, endLine: lineNo };
}

// ---------------------------------------------------------------------------
// RFC 4180 CSV / TSV 解析与序列化（用于表格编辑 + 原位保存）
// ---------------------------------------------------------------------------

export function detectCsvDelimiter(sample: string, filename = ''): ',' | '\t' {
  if (getExtension(filename) === 'tsv') return '\t';
  const nl = sample.indexOf('\n');
  const firstLine = nl >= 0 ? sample.slice(0, nl) : sample.slice(0, 64 * 1024);
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  return tabs > commas ? '\t' : ',';
}

export function parseCsv(text: string, delimiter: ',' | '\t' = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function serializeCsv(rows: string[][], delimiter: ',' | '\t' = ','): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const s = String(cell ?? '');
          if (s.includes('"') || s.includes('\n') || s.includes('\r') || s.includes(delimiter)) {
            return `"${s.replace(/"/g, '""')}"`;
          }
          return s;
        })
        .join(delimiter),
    )
    .join('\n');
}

// ---------------------------------------------------------------------------
// 原位原子写回硬盘（FileSystemFileHandle.createWritable）+ 另存降级
// ---------------------------------------------------------------------------

async function ensureWritePermission(handle: ReaderFileHandle): Promise<boolean> {
  if (!handle.createWritable) return false;
  if (handle.queryPermission) {
    const perm = await handle.queryPermission({ mode: 'readwrite' });
    if (perm === 'granted') return true;
  }
  if (handle.requestPermission) {
    const next = await handle.requestPermission({ mode: 'readwrite' });
    return next === 'granted';
  }
  return true;
}

export async function saveBlobInPlaceOrAs(opts: {
  blob: Blob;
  filename: string;
  handle?: ReaderFileHandle | null;
  forceSaveAs?: boolean;
}): Promise<{ savedInPlace: boolean; handle: ReaderFileHandle | null; filename: string }> {
  const { blob, filename, handle, forceSaveAs = false } = opts;

  // 1. 已有文件句柄且非「另存为」→ 直接原子写回原文件
  if (handle && !forceSaveAs && handle.createWritable) {
    const granted = await ensureWritePermission(handle);
    if (!granted) {
      throw new Error('未获得该文件的磁盘写入权限，请允许写入或改用「另存为」');
    }
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return { savedInPlace: true, handle, filename: handle.name || filename };
  }

  // 2. 支持 showSaveFilePicker → 弹出原生另存为对话框，并绑定句柄以便后续直接 Ctrl+S 原位保存
  if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
    const newHandle = await window.showSaveFilePicker({ suggestedName: filename });
    if (newHandle.createWritable) {
      const writable = await newHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { savedInPlace: false, handle: newHandle, filename: newHandle.name || filename };
    }
  }

  // 3. 兼容降级：触发浏览器下载
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { savedInPlace: false, handle: handle ?? null, filename };
}

// ---------------------------------------------------------------------------
// 记住大文件上次阅读位置（按 文件名+体积 索引，最多保留 80 条）
// ---------------------------------------------------------------------------

const PROGRESS_KEY = 'stopless_omni_reader_progress_v1';

interface SavedProgressEntry {
  line: number;
  encoding?: TextEncodingId;
  updatedAt: number;
}

export function loadFileProgress(name: string, size: number): SavedProgressEntry | null {
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, SavedProgressEntry>;
    return map[`${name}:${size}`] ?? null;
  } catch {
    return null;
  }
}

export function saveFileProgress(
  name: string,
  size: number,
  entry: { line: number; encoding?: TextEncodingId },
): void {
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    const map: Record<string, SavedProgressEntry> = raw ? JSON.parse(raw) : {};
    map[`${name}:${size}`] = { ...entry, updatedAt: Date.now() };
    const keys = Object.keys(map);
    if (keys.length > 80) {
      keys
        .sort((a, b) => (map[a].updatedAt ?? 0) - (map[b].updatedAt ?? 0))
        .slice(0, keys.length - 80)
        .forEach((k) => delete map[k]);
    }
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

/**
 * 内置流式大文件体验样本生成器：瞬间构造 ~10.5 MB（约 12 万行）真实工控诊断日志，用于直接体验秒开、虚拟滚动与流式搜索
 */
export function createDemoLargeLogFile(): File {
  const levels = ['INFO ', 'INFO ', 'INFO ', 'DEBUG', 'WARN ', 'ERROR'];
  const mods = ['LineScan', 'AxisCtrl', 'HalconVpk', 'SecsGem', 'AlarmFSM', 'CosSync'];
  const msgs = [
    'Frame grabbed 8192x2048 px in 4.12ms · exposure=180us · gain=1.0',
    'Axis[X1] MoveAbs target=142.850mm velocity=450mm/s status=IN_POSITION',
    'Vision pipeline wafer-inspect.vpk matched ROI score=0.9842 latency=6.8ms',
    'SECS/GEM S6F11 EventReport CEID=4002 acknowledged by MES host',
    'Ring buffer utilization 74.2% · GC pause 0.4ms · threadPool ok',
    'RunAlarm triggered on Station[03]: Vacuum sensor timeout > 500ms (auto-retry #1)',
  ];
  const blockLines: string[] = [];
  for (let i = 0; i < 600; i++) {
    const lv = levels[i % levels.length];
    const mod = mods[i % mods.length];
    const msg = msgs[i % msgs.length];
    const sec = String(i % 60).padStart(2, '0');
    const ms = String((i * 17) % 1000).padStart(3, '0');
    blockLines.push(`[2026-12-06 14:22:${sec}.${ms}] [${lv}] [${mod.padEnd(9)}] #${String(i + 1).padStart(4, '0')} ${msg}`);
  }
  const chunk = `${blockLines.join('\n')}\n`;
  // 200 次重复 ≈ 120,000 行 ≈ 11.8 MB（自动触发流式分片虚拟滚动引擎！）
  const parts: string[] = [];
  for (let r = 0; r < 200; r++) {
    parts.push(`--- CYCLE_BATCH_${String(r + 1).padStart(3, '0')} | PF.AutoFramework Telemetry ---\n`, chunk);
  }
  parts.push('[2026-12-06 14:59:59.999] [WARN ] [OmniReader] END_OF_12MB_DEMO_LOG · 流式分片定位测试标记 STOPLESS_TARGET_EOF\n');
  return new File(parts, 'PF_AutoFramework_12MB_Telemetry.log', { type: 'text/plain' });
}

export function createDemoMarkdownFile(): File {
  const md = `# 无限万能阅读编辑器 · 快速上手

欢迎使用 **OmniReader Studio**！本工具 100% 在本地浏览器离线运行，支持安装为 PWA 默认应用。

## 核心特性
- **百 MB ～ GB 级大文件秒开**：使用 \`File.slice()\` 分片读取 + 稀疏行索引 + 虚拟滚动，首屏 < 30ms 出字
- **UTF-8 / GBK 自动识别**：中文旧日志、TXT 小说与 CSV 告别乱码
- **Ctrl+S 原位保存**：通过 Chrome / Edge 文件句柄直接写回本地原文件，无需重复下载副本
- **图片专业看图 & 轻量修图**：光标锚点缩放、旋转翻转、裁剪、画笔/矩形/箭头/文字、**马赛克打码**与 PNG/WebP/JPG 导出

## 实时 Mermaid 架构图预览
\`\`\`mermaid
flowchart LR
  OS["系统双击 / 拖拽"] --> PWA["PWA launchQueue"]
  PWA --> Size{"体积 > 6MB?"}
  Size -->|是| Stream["File.slice 流式虚拟滚动"]
  Size -->|否| Edit["多模编辑 + Ctrl+S 原位保存"]
\`\`\`

> 试着切换到「分栏」修改上面的文字，再按 \`Ctrl+S\` 体验保存吧！
`;
  return new File([md], 'OmniReader_Guide.md', { type: 'text/markdown' });
}
