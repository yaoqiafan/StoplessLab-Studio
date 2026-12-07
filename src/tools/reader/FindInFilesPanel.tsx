/**
 * 在文件中查找：搜索「已打开的标签」或整个文件夹（递归），结果按文件分组，点一行即在编辑器中打开并跳到该行
 */
import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FileSearch, FolderSearch, Loader2, Square, X } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import { STREAM_THRESHOLD_BYTES } from './fileEngine';
import {
  buildSearchRegex,
  compileFileFilter,
  FIND_MAX_FILE_BYTES,
  FIND_MAX_FILES,
  FIND_MAX_HITS,
  FIND_MAX_HITS_PER_FILE,
  readTextForSearch,
  searchTextLines,
  walkDirectory,
  type LineHit,
} from './findInFiles';
import type { ReaderDirectoryHandle, ReaderFileHandle } from './launchBridge';
import { isTextDraft, readerSession, type ReaderTab } from './readerSession';

export type FindHitSource = { type: 'tab'; tabId: string } | { type: 'disk'; handle: ReaderFileHandle; path: string };

interface FileResult {
  key: string;
  path: string;
  source: FindHitSource;
  total: number;
  hits: LineHit[];
}

interface Props {
  tabs: ReaderTab[];
  onOpenHit: (source: FindHitSource, lineNo: number) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

type Scope = 'tabs' | 'folder';

export const FindInFilesPanel: React.FC<Props> = ({ tabs, onOpenHit, onClose, onNotify }) => {
  const { pick } = useLocale();
  const [query, setQuery] = useState('');
  const [regex, setRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [scope, setScope] = useState<Scope>('tabs');
  const [filter, setFilter] = useState('');
  const [skipDirs, setSkipDirs] = useState(true);
  const [dir, setDir] = useState<ReaderDirectoryHandle | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ scanned: number; current: string; skipped: number }>({ scanned: 0, current: '', skipped: 0 });
  const [results, setResults] = useState<FileResult[] | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const totalHits = results?.reduce((n, r) => n + r.total, 0) ?? 0;

  const pickFolder = async (): Promise<ReaderDirectoryHandle | null> => {
    if (typeof window.showDirectoryPicker !== 'function') {
      onNotify(pick('当前浏览器不支持选择文件夹，请使用桌面 Chrome / Edge', 'Folder search needs desktop Chrome / Edge'));
      return null;
    }
    try {
      const d = await window.showDirectoryPicker({ mode: 'read' });
      setDir(d);
      setScope('folder');
      return d;
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') onNotify(pick('打开文件夹失败', 'Failed to open folder'));
      return null;
    }
  };

  const run = async (folderOverride?: ReaderDirectoryHandle) => {
    const q = query;
    if (!q) {
      inputRef.current?.focus();
      return;
    }
    const { re, error: reErr } = buildSearchRegex(q, { regex, caseSensitive, wholeWord });
    setError(reErr);
    if (!re) return;
    const targetDir = folderOverride ?? dir;
    if (scope === 'folder' && !folderOverride && !targetDir) {
      const d = await pickFolder();
      if (d) void run(d);
      return;
    }
    const useFolder = Boolean(folderOverride) || scope === 'folder';

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    setResults([]);
    setSelected(null);
    setCollapsed(new Set());
    const found: FileResult[] = [];
    let hitBudget = FIND_MAX_HITS;
    let scanned = 0;
    let skipped = 0;
    let lastFlush = performance.now();
    const flush = (current: string, force = false) => {
      const now = performance.now();
      if (!force && now - lastFlush < 120) return;
      lastFlush = now;
      setProgress({ scanned, current, skipped });
      setResults([...found]);
    };
    const searchOne = (text: string, path: string, source: FindHitSource) => {
      const { hits, total } = searchTextLines(text, re, Math.min(FIND_MAX_HITS_PER_FILE, Math.max(0, hitBudget)));
      if (total > 0) {
        hitBudget -= hits.length;
        found.push({ key: `${found.length}:${path}`, path, source, total, hits });
      }
    };

    try {
      if (!useFolder) {
        for (const t of tabs) {
          if (ctrl.signal.aborted) break;
          if (t.kind === 'image') continue;
          const draft = readerSession.drafts.get(t.id);
          let text: string | null = isTextDraft(draft) ? draft.text : null;
          if (text === null) {
            const r = await readTextForSearch(t.file, FIND_MAX_FILE_BYTES).catch(() => null);
            if (!r) {
              skipped++;
              continue;
            }
            text = r.text;
          }
          scanned++;
          searchOne(text, t.name, { type: 'tab', tabId: t.id });
          flush(t.name);
        }
      } else if (targetDir) {
        const include = compileFileFilter(filter);
        for await (const entry of walkDirectory(targetDir, { include, skipDirs, signal: ctrl.signal })) {
          if (ctrl.signal.aborted) break;
          if (scanned >= FIND_MAX_FILES || hitBudget <= 0) break;
          let file: File;
          try {
            file = await entry.handle.getFile();
          } catch {
            skipped++;
            continue;
          }
          const r = await readTextForSearch(file, FIND_MAX_FILE_BYTES).catch(() => null);
          if (!r) {
            skipped++;
            continue;
          }
          scanned++;
          searchOne(r.text, entry.path, { type: 'disk', handle: entry.handle, path: entry.path });
          flush(entry.path);
        }
      }
    } catch {
      if (!ctrl.signal.aborted) onNotify(pick('读取文件夹时出错（可能失去了访问权限）', 'Error while reading folder'));
    } finally {
      flush('', true);
      if (abortRef.current === ctrl) {
        abortRef.current = null;
        setRunning(false);
      }
      if (hitBudget <= 0) onNotify(pick(`结果超过 ${FIND_MAX_HITS} 条，只显示前 ${FIND_MAX_HITS} 条`, `Capped at ${FIND_MAX_HITS} hits`));
    }
  };

  const toggleCollapse = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const optBtn = (on: boolean) =>
    `rounded-md border px-2 py-1 font-mono-tabular text-[11px] cursor-pointer ${
      on ? 'border-indigo-400/45 bg-indigo-500/20 text-indigo-100' : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
    }`;

  return (
    <div
      className="flex flex-col gap-2 rounded-2xl border border-indigo-400/25 bg-[#080b1a]/95 p-3 text-xs"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
          onClose();
        }
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <div className="flex min-w-[220px] flex-1 items-center gap-1.5 rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5">
          <FileSearch className="h-3.5 w-3.5 text-indigo-300" />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={pick('在文件中查找：输入关键词或正则，回车搜索', 'Find in files: keyword or regex, Enter to search')}
            className="w-full bg-transparent text-xs text-white outline-none placeholder-slate-500"
          />
        </div>
        <button type="button" title={pick('区分大小写', 'Match case')} onClick={() => setCaseSensitive((v) => !v)} className={optBtn(caseSensitive)}>
          Aa
        </button>
        <button type="button" title={pick('全词匹配', 'Whole word')} onClick={() => setWholeWord((v) => !v)} className={optBtn(wholeWord)}>
          ab|
        </button>
        <button type="button" title={pick('正则表达式', 'Regular expression')} onClick={() => setRegex((v) => !v)} className={optBtn(regex)}>
          .*
        </button>
        {running ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-[11px] text-rose-200 cursor-pointer"
          >
            <Square className="h-3 w-3" />
            {pick('停止', 'Stop')}
          </button>
        ) : (
          <button
            type="submit"
            className="rounded-lg border border-indigo-300/40 bg-indigo-400/20 px-3 py-1.5 text-[11px] font-medium text-indigo-50 cursor-pointer"
          >
            {pick('全部查找', 'Find All')}
          </button>
        )}
        <button type="button" onClick={onClose} title={pick('关闭（Esc）', 'Close (Esc)')} className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer">
          <X className="h-3.5 w-3.5" />
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
        <div className="flex items-center rounded-lg border border-white/10 bg-black/40 p-0.5">
          <button
            type="button"
            onClick={() => setScope('tabs')}
            className={`rounded-md px-2 py-1 cursor-pointer ${scope === 'tabs' ? 'bg-indigo-400/20 text-indigo-100' : 'text-slate-400 hover:text-white'}`}
          >
            {pick(`已打开的标签（${tabs.filter((t) => t.kind !== 'image').length}）`, `Open tabs (${tabs.filter((t) => t.kind !== 'image').length})`)}
          </button>
          <button
            type="button"
            onClick={() => (dir ? setScope('folder') : void pickFolder())}
            className={`rounded-md px-2 py-1 cursor-pointer ${scope === 'folder' ? 'bg-indigo-400/20 text-indigo-100' : 'text-slate-400 hover:text-white'}`}
          >
            {dir ? pick(`文件夹：${dir.name}`, `Folder: ${dir.name}`) : pick('文件夹…', 'Folder…')}
          </button>
        </div>
        {scope === 'folder' && (
          <>
            <button
              type="button"
              onClick={() => void pickFolder()}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-slate-300 hover:text-white cursor-pointer"
            >
              <FolderSearch className="h-3 w-3" />
              {pick('换文件夹', 'Change')}
            </button>
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={pick('文件类型，如 *.cs; *.xaml; !*.Designer.cs（留空=所有文本）', 'Filters e.g. *.cs; *.xaml')}
              className="w-72 max-w-full rounded-lg border border-white/10 bg-black/50 px-2 py-1 text-[11px] text-white placeholder-slate-500 outline-none"
            />
            <label className="inline-flex items-center gap-1 cursor-pointer select-none" title="node_modules / .git / bin / obj / dist …">
              <input type="checkbox" checked={skipDirs} onChange={(e) => setSkipDirs(e.target.checked)} className="accent-indigo-400" />
              {pick('跳过 node_modules / .git / bin / obj 等', 'Skip node_modules / .git / bin / obj')}
            </label>
          </>
        )}
        <span className="ml-auto font-mono-tabular text-[11px] text-indigo-200/90">
          {error
            ? pick(`正则错误：${error}`, `RegExp error: ${error}`)
            : running
              ? pick(`已扫描 ${progress.scanned} 个文件… ${progress.current}`, `Scanned ${progress.scanned}… ${progress.current}`)
              : results
                ? pick(
                    `${results.length} 个文件中 ${totalHits.toLocaleString()} 行匹配 · 扫描 ${progress.scanned} 个文件${progress.skipped ? `，跳过 ${progress.skipped} 个（二进制 / 过大）` : ''}`,
                    `${totalHits} lines in ${results.length} files · scanned ${progress.scanned}${progress.skipped ? `, skipped ${progress.skipped}` : ''}`,
                  )
                : ''}
        </span>
        {running && <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-300" />}
      </div>

      {results && results.length > 0 && (
        <div className="max-h-[38vh] overflow-y-auto rounded-xl border border-white/8 bg-black/30 py-1 font-mono-tabular">
          {results.map((r) => {
            const isCollapsed = collapsed.has(r.key);
            return (
              <div key={r.key}>
                <button
                  type="button"
                  onClick={() => toggleCollapse(r.key)}
                  className="flex w-full items-center gap-1.5 px-2 py-1 text-left text-[11px] text-sky-200 hover:bg-white/[0.04] cursor-pointer"
                >
                  {isCollapsed ? <ChevronRight className="h-3 w-3 shrink-0" /> : <ChevronDown className="h-3 w-3 shrink-0" />}
                  <span className="truncate font-semibold" data-find-file="">
                    {r.path}
                  </span>
                  <span className="shrink-0 rounded bg-indigo-500/20 px-1.5 text-[10px] text-indigo-100">
                    {r.total}
                    {r.total > r.hits.length ? pick(`（显示 ${r.hits.length}）`, ` (showing ${r.hits.length})`) : ''}
                  </span>
                </button>
                {!isCollapsed &&
                  r.hits.map((h) => {
                    const id = `${r.key}:${h.lineNo}`;
                    return (
                      <button
                        key={id}
                        type="button"
                        title={pick('在编辑器中打开并跳到这一行', 'Open at this line')}
                        data-find-hit=""
                        onClick={() => {
                          setSelected(id);
                          onOpenHit(r.source, h.lineNo);
                        }}
                        className={`flex w-full items-start gap-2 py-0.5 pl-7 pr-2 text-left text-[11px] cursor-pointer ${
                          selected === id ? 'bg-indigo-500/25' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <span className="w-12 shrink-0 text-right text-slate-500">{h.lineNo}</span>
                        <span className="min-w-0 truncate whitespace-pre text-slate-300">
                          {h.preview.slice(0, h.previewCol)}
                          <mark className="rounded-sm bg-amber-300/35 px-0 text-amber-50">{h.preview.slice(h.previewCol, h.previewCol + h.matchLen)}</mark>
                          {h.preview.slice(h.previewCol + h.matchLen)}
                        </span>
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </div>
      )}
      {results && results.length === 0 && !running && !error && query && (
        <div className="px-1 text-[11px] text-slate-500">{pick('没有找到匹配', 'No matches')}</div>
      )}
      {scope === 'tabs' && tabs.some((t) => t.kind !== 'image' && t.file.size > STREAM_THRESHOLD_BYTES) && (
        <div className="px-1 text-[10px] text-slate-500">
          {pick('提示：超过 24MB 的标签不参与此搜索，请在该标签内用「流式全文搜」或「过滤行」', 'Tabs over 24MB are skipped; use stream search inside the tab')}
        </div>
      )}
    </div>
  );
};
