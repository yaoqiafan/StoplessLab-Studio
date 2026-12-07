/**
 * 文件对比（Notepad++ Compare 插件）：左右并排，标出增删改的行和行内差异，可折叠相同部分、逐处跳转。
 * 来源可以是任意已打开的文本标签、标签的磁盘版本（对比未保存的修改），或临时选一个本地文件。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, ChevronDown, ChevronUp, ChevronsDownUp, FilePlus2, Loader2, X } from 'lucide-react';
import { MergeView, getChunks, goToNextChunk, goToPreviousChunk } from '@codemirror/merge';
import { syntaxHighlighting } from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark';
import { EditorView, highlightSpecialChars, lineNumbers } from '@codemirror/view';
import { useLocale } from '../../i18n/LocaleContext';
import { baseTheme } from './CodeEditor';
import { decodeBytes, detectTextEncoding, formatBytes } from './fileEngine';
import { languageKeyFor } from './languageMeta';
import { loadLanguage } from './languages';
import { isTextDraft, readerSession, type ReaderTab } from './readerSession';

/** 单边超过这个大小不做对比（差异算法和渲染都会很慢） */
const MAX_COMPARE_BYTES = 8 * 1024 * 1024;

interface Source {
  id: string;
  label: string;
  name: string;
  load: () => Promise<string>;
  size: number;
}

async function decodeFile(file: File): Promise<string> {
  const enc = await detectTextEncoding(file);
  return decodeBytes(new Uint8Array(await file.arrayBuffer()), enc);
}

const mergeTheme = EditorView.theme(
  {
    '&.cm-merge-a .cm-changedLine, .cm-deletedChunk': { backgroundColor: 'rgba(244,63,94,0.12)' },
    '&.cm-merge-b .cm-changedLine': { backgroundColor: 'rgba(52,211,153,0.12)' },
    '&.cm-merge-a .cm-changedText': { background: 'rgba(244,63,94,0.38)' },
    '&.cm-merge-b .cm-changedText': { background: 'rgba(52,211,153,0.38)' },
    '&.cm-merge-a .cm-changedLineGutter': { background: '#fb7185' },
    '&.cm-merge-b .cm-changedLineGutter': { background: '#34d399' },
    '.cm-collapsedLines': {
      color: '#94a3b8',
      background: 'linear-gradient(to bottom, transparent 0, rgba(56,189,248,0.08) 30%, rgba(56,189,248,0.08) 70%, transparent 100%)',
      fontSize: '11px',
    },
  },
  { dark: true },
);

interface Props {
  tabs: ReaderTab[];
  initialLeft?: string;
  initialRight?: string;
  fontSize?: number;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const CompareView: React.FC<Props> = ({ tabs, initialLeft, initialRight, fontSize = 13, onClose, onNotify }) => {
  const { pick } = useLocale();
  const [extra, setExtra] = useState<Source[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pickSideRef = useRef<'left' | 'right'>('right');

  // 编辑面板卸载时才把最新草稿写回会话（晚于本组件首次渲染），挂载后再取一次
  const [draftVersion, setDraftVersion] = useState(0);
  useEffect(() => setDraftVersion(1), []);

  const sources = useMemo<Source[]>(() => {
    void draftVersion;
    const list: Source[] = [];
    for (const t of tabs) {
      if (t.kind === 'image') continue;
      const draft = readerSession.drafts.get(t.id);
      if (isTextDraft(draft)) {
        list.push({
          id: t.id,
          name: t.name,
          label: pick(`${t.name}（含未保存修改）`, `${t.name} (unsaved)`),
          load: async () => draft.text,
          size: draft.text.length,
        });
        list.push({
          id: `${t.id}::disk`,
          name: t.name,
          label: pick(`${t.name}（磁盘版本）`, `${t.name} (on disk)`),
          load: () => decodeFile(t.file),
          size: t.file.size,
        });
      } else {
        list.push({ id: t.id, name: t.name, label: t.name, load: () => decodeFile(t.file), size: t.file.size });
      }
    }
    return [...list, ...extra];
  }, [draftVersion, extra, pick, tabs]);

  const [leftId, setLeftId] = useState<string>(() => initialLeft ?? '');
  const [rightId, setRightId] = useState<string>(() => initialRight ?? '');

  // 默认：有未保存修改的标签 → 左磁盘版本、右当前修改；否则当前标签 vs 下一个文本标签
  useEffect(() => {
    if (draftVersion === 0 || sources.length === 0) return;
    const has = (id: string) => sources.some((s) => s.id === id);
    if (leftId && rightId && has(leftId) && has(rightId)) return;
    const active = initialLeft ?? sources[0].id;
    if (has(`${active}::disk`)) {
      setLeftId(`${active}::disk`);
      setRightId(active);
      return;
    }
    const l = has(active) ? active : sources[0].id;
    const r = sources.find((s) => s.id !== l && !s.id.endsWith('::disk'))?.id ?? sources.find((s) => s.id !== l)?.id ?? '';
    setLeftId(l);
    setRightId(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources]);

  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<MergeView | null>(null);
  const [loading, setLoading] = useState(false);
  const [collapse, setCollapse] = useState(true);
  const [stats, setStats] = useState<{ chunks: number; added: number; removed: number; identical: boolean } | null>(null);

  const left = sources.find((s) => s.id === leftId);
  const right = sources.find((s) => s.id === rightId);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !left || !right) return;
    if (left.size > MAX_COMPARE_BYTES || right.size > MAX_COMPARE_BYTES) {
      onNotify(pick(`对比只支持 ${formatBytes(MAX_COMPARE_BYTES)} 以内的文件`, `Compare supports files up to ${formatBytes(MAX_COMPARE_BYTES)}`));
      return;
    }
    let alive = true;
    setLoading(true);
    setStats(null);
    void (async () => {
      try {
        const [a, b, lang] = await Promise.all([left.load(), right.load(), loadLanguage(languageKeyFor(right.name))]);
        if (!alive) return;
        const norm = (s: string) => s.replace(/\r\n?/g, '\n');
        const ext: Extension[] = [
          lineNumbers(),
          highlightSpecialChars(),
          syntaxHighlighting(oneDarkHighlightStyle, { fallback: true }),
          EditorState.readOnly.of(true),
          baseTheme,
          mergeTheme,
          EditorView.theme({ '&': { fontSize: `${fontSize}px` } }),
          lang,
        ];
        viewRef.current?.destroy();
        const view = new MergeView({
          a: { doc: norm(a), extensions: ext },
          b: { doc: norm(b), extensions: ext },
          parent: host,
          highlightChanges: true,
          gutter: true,
          collapseUnchanged: collapse ? { margin: 3, minSize: 6 } : undefined,
          diffConfig: { scanLimit: 5000, timeout: 3000 },
        });
        viewRef.current = view;
        const info = getChunks(view.b.state);
        const chunks = info?.chunks ?? [];
        const docA = view.a.state.doc;
        const docB = view.b.state.doc;
        const countLines = (doc: typeof docA, from: number, to: number) =>
          to > from ? doc.lineAt(Math.max(from, to - 1)).number - doc.lineAt(from).number + 1 : 0;
        setStats({
          chunks: chunks.length,
          removed: chunks.reduce((n, c) => n + countLines(docA, c.fromA, c.toA), 0),
          added: chunks.reduce((n, c) => n + countLines(docB, c.fromB, c.toB), 0),
          identical: chunks.length === 0,
        });
      } catch {
        if (alive) onNotify(pick('读取对比文件失败', 'Failed to read files for compare'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left?.id, right?.id, collapse, fontSize]);

  useEffect(
    () => () => {
      viewRef.current?.destroy();
      viewRef.current = null;
    },
    [],
  );

  const jump = (dir: 1 | -1) => {
    const view = viewRef.current?.b;
    if (!view) return;
    const cmd = dir > 0 ? goToNextChunk : goToPreviousChunk;
    if (!cmd({ state: view.state, dispatch: view.dispatch })) {
      onNotify(dir > 0 ? pick('已经是最后一处差异', 'No more differences') : pick('已经是第一处差异', 'No previous difference'));
    }
    view.focus();
  };

  const selectCls =
    'min-w-0 max-w-[260px] flex-1 rounded-lg border border-white/10 bg-black/55 px-2 py-1 text-[11px] text-slate-200 outline-none cursor-pointer';

  return (
    <div className="flex min-h-[420px] flex-1 flex-col gap-2">
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          const id = `file:${Date.now()}`;
          setExtra((prev) => [
            ...prev,
            { id, name: f.name, label: pick(`${f.name}（本地文件）`, `${f.name} (file)`), load: () => decodeFile(f), size: f.size },
          ]);
          if (pickSideRef.current === 'left') setLeftId(id);
          else setRightId(id);
        }}
      />
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-slate-300">
        <span className="inline-flex items-center gap-1 text-rose-300">{pick('左（旧）', 'Left (old)')}</span>
        <select value={leftId} onChange={(e) => setLeftId(e.target.value)} className={selectCls} data-compare-side="left">
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          title={pick('左右互换', 'Swap sides')}
          onClick={() => {
            setLeftId(rightId);
            setRightId(leftId);
          }}
          className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:text-white cursor-pointer"
        >
          <ArrowLeftRight className="h-3 w-3" />
        </button>
        <span className="inline-flex items-center gap-1 text-emerald-300">{pick('右（新）', 'Right (new)')}</span>
        <select value={rightId} onChange={(e) => setRightId(e.target.value)} className={selectCls} data-compare-side="right">
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            pickSideRef.current = 'right';
            fileInputRef.current?.click();
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-slate-300 hover:text-white cursor-pointer"
        >
          <FilePlus2 className="h-3 w-3" />
          {pick('选本地文件', 'Pick file')}
        </button>
        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" onClick={() => jump(-1)} title={pick('上一处差异', 'Previous difference')} className="rounded-lg border border-white/10 bg-white/5 p-1.5 hover:text-white cursor-pointer">
            <ChevronUp className="h-3 w-3" />
          </button>
          <button type="button" onClick={() => jump(1)} title={pick('下一处差异', 'Next difference')} className="rounded-lg border border-white/10 bg-white/5 p-1.5 hover:text-white cursor-pointer">
            <ChevronDown className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setCollapse((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 cursor-pointer ${
              collapse ? 'border-sky-400/35 bg-sky-500/15 text-sky-200' : 'border-white/10 bg-white/5 text-slate-300'
            }`}
          >
            <ChevronsDownUp className="h-3 w-3" />
            {pick('折叠相同部分', 'Collapse unchanged')}
          </button>
          <button type="button" onClick={onClose} title={pick('关闭对比', 'Close compare')} className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3 px-1 font-mono-tabular text-[11px]" data-compare-stats="">
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-300" />}
        {stats &&
          (stats.identical ? (
            <span className="text-emerald-300">{pick('两边内容完全相同（忽略 CRLF / LF 差别）', 'Identical (ignoring CRLF / LF)')}</span>
          ) : (
            <>
              <span className="text-slate-300">{pick(`${stats.chunks} 处差异`, `${stats.chunks} differences`)}</span>
              <span className="text-rose-300">−{stats.removed} {pick('行', 'lines')}</span>
              <span className="text-emerald-300">+{stats.added} {pick('行', 'lines')}</span>
            </>
          ))}
        {sources.length < 2 && (
          <span className="text-amber-200">{pick('至少需要两个文本来源：再打开一个文件，或点「选本地文件」', 'Open another text file or pick a file')}</span>
        )}
      </div>

      <div
        ref={hostRef}
        className="min-h-[300px] flex-1 overflow-auto rounded-2xl border border-white/10 bg-[#04060d] [&_.cm-mergeView]:h-full"
      />
    </div>
  );
};

export default CompareView;
