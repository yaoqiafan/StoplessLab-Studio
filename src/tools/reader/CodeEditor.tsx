/**
 * CodeMirror 6 编辑器封装：语法高亮、行号、折叠、括号匹配、多光标、Alt+拖动列选择、
 * 正则查找替换面板、Tab 缩进、撤销历史。
 */
import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import {
  copyLineDown,
  defaultKeymap,
  deleteLine,
  history,
  historyKeymap,
  indentWithTab,
  moveLineDown,
  moveLineUp,
  toggleComment,
} from '@codemirror/commands';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { Annotation, Compartment, EditorSelection, EditorState, type Extension } from '@codemirror/state';
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark';
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  highlightWhitespace,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view';
import { loadLanguage, type LanguageKey } from './languages';
import { applyCaseOp, applyLineOp, type CaseOpId, type LineOpId } from './lineOps';

/** 标记「程序写入」的修改（重新载入、跟踪追加），不算用户编辑、不标记未保存 */
const externalChange = Annotation.define<boolean>();

export interface CodeEditorHandle {
  /** 程序替换全文（不计入撤销、不标记修改） */
  setText: (text: string) => void;
  /** 程序在末尾追加（日志跟踪用） */
  appendText: (text: string, scrollToEnd: boolean) => void;
  gotoLine: (line: number) => void;
  openSearch: () => void;
  focus: () => void;
  /** 对选中的行（没有选中则全文）执行行操作；返回处理前后的行数，没有变化返回 null */
  applyLineOp: (op: LineOpId) => { before: number; after: number } | null;
  /** 对选中文字转换大小写；返回处理的选区数（0 表示没有选中文字） */
  applyCaseOp: (op: CaseOpId) => number;
  runCommand: (cmd: EditorCommandId) => void;
}

export type EditorCommandId = 'duplicateLine' | 'deleteLine' | 'moveLineUp' | 'moveLineDown' | 'toggleComment';

const COMMANDS = {
  duplicateLine: copyLineDown,
  deleteLine,
  moveLineUp,
  moveLineDown,
  toggleComment,
} as const;

/** 行操作的作用范围：选中的完整行；没有选中时为全文（忽略文件末尾换行后的空行） */
function lineOpRange(state: EditorState): { from: number; to: number } {
  const sel = state.selection.main;
  const doc = state.doc;
  if (sel.empty) {
    let lastNo = doc.lines;
    if (lastNo > 1 && doc.line(lastNo).length === 0) lastNo -= 1;
    return { from: 0, to: doc.line(lastNo).to };
  }
  const first = doc.lineAt(sel.from);
  let last = doc.lineAt(sel.to);
  // 选区结束在某行行首（整行选中的常见情况）时，不包含该行
  if (last.number > first.number && sel.to === last.from) last = doc.line(last.number - 1);
  return { from: first.from, to: last.to };
}

function caseOpCommand(op: CaseOpId) {
  return (view: EditorView): boolean => {
    const { state } = view;
    if (state.selection.ranges.every((r) => r.empty)) return false;
    view.dispatch(
      state.changeByRange((range) => {
        if (range.empty) return { range };
        const next = applyCaseOp(state.sliceDoc(range.from, range.to), op);
        return {
          changes: { from: range.from, to: range.to, insert: next },
          range: EditorSelection.range(range.from, range.from + next.length),
        };
      }),
      { userEvent: 'input' },
    );
    return true;
  };
}

export interface CursorInfo {
  line: number;
  col: number;
  selChars: number;
  selections: number;
}

interface CodeEditorProps {
  value: string;
  /** external=true 表示程序写入（重新载入 / 跟踪追加） */
  onChange: (text: string, external: boolean) => void;
  onCursor?: (info: CursorInfo) => void;
  language: LanguageKey;
  wordWrap: boolean;
  fontSize: number;
  showWhitespace: boolean;
  zh: boolean;
  className?: string;
  /** 挂载后跳到这一行（在文件夹搜索结果里点开文件时用） */
  initialLine?: number;
  /** 编辑器自己没有用到的 Esc（没有查找框 / 多光标等要关）：交给外层，例如退出专注模式 */
  onUnhandledEscape?: () => void;
}

const ZH_PHRASES: Record<string, string> = {
  Find: '查找',
  Replace: '替换',
  next: '下一个',
  previous: '上一个',
  all: '全部选中',
  'match case': '区分大小写',
  regexp: '正则',
  'by word': '全词匹配',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭',
  'Go to line': '跳转到行',
  go: '跳转',
  'Folded lines': '已折叠的行',
  'Unfold line': '展开',
  'Fold line': '折叠',
  'current match': '当前匹配',
  'on line': '位于行',
  'replaced match on line $': '已替换第 $ 行的匹配',
  'replaced $ matches': '已替换 $ 处匹配',
  'Control character': '控制字符',
};

export const baseTheme = EditorView.theme(
  {
    '&': { height: '100%', backgroundColor: 'transparent', color: '#e2e8f0' },
    '.cm-scroller': {
      fontFamily: 'ui-monospace, "JetBrains Mono", "Cascadia Code", Consolas, "Microsoft YaHei Mono", monospace',
      lineHeight: '1.6',
    },
    '.cm-content': { caretColor: '#7dd3fc' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#7dd3fc' },
    '.cm-gutters': {
      backgroundColor: '#04060d',
      color: '#475569',
      border: 'none',
      borderRight: '1px solid rgba(255,255,255,0.06)',
    },
    '.cm-activeLine': { backgroundColor: 'rgba(56,189,248,0.06)' },
    '.cm-activeLineGutter': { backgroundColor: 'rgba(56,189,248,0.1)', color: '#bae6fd' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection':
      { backgroundColor: 'rgba(56,189,248,0.28) !important' },
    '.cm-selectionMatch': { backgroundColor: 'rgba(129,140,248,0.22)' },
    '.cm-searchMatch': {
      backgroundColor: 'rgba(250,204,21,0.22)',
      outline: '1px solid rgba(250,204,21,0.45)',
    },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(250,204,21,0.5)' },
    '&.cm-focused .cm-matchingBracket': { backgroundColor: 'rgba(52,211,153,0.25)', outline: '1px solid rgba(52,211,153,0.5)' },
    '.cm-foldPlaceholder': { backgroundColor: 'rgba(56,189,248,0.15)', border: 'none', color: '#7dd3fc' },
    '.cm-panels': { backgroundColor: '#0a0f1f', color: '#e2e8f0' },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid rgba(129,140,248,0.3)' },
    '.cm-panels.cm-panels-bottom': { borderTop: '1px solid rgba(129,140,248,0.3)' },
    '.cm-panel.cm-search': { padding: '6px 10px', fontSize: '12px' },
    '.cm-panel.cm-search label': { fontSize: '12px', color: '#cbd5e1' },
    '.cm-textfield': {
      backgroundColor: 'rgba(0,0,0,0.5)',
      border: '1px solid rgba(255,255,255,0.12)',
      borderRadius: '6px',
      color: '#fff',
      padding: '3px 6px',
      fontSize: '12px',
    },
    '.cm-button': {
      backgroundImage: 'none',
      backgroundColor: 'rgba(255,255,255,0.06)',
      border: '1px solid rgba(255,255,255,0.12)',
      borderRadius: '6px',
      color: '#e2e8f0',
      fontSize: '12px',
      cursor: 'pointer',
    },
    '.cm-button:active': { backgroundColor: 'rgba(56,189,248,0.25)' },
    '.cm-highlightSpace': { backgroundImage: 'radial-gradient(circle at 50% 55%, #475569 12%, transparent 15%)' },
    '.cm-highlightTab': {
      backgroundImage:
        'url(\'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="20"><path stroke="%23475569" stroke-width="1" fill="none" d="M2 10H196l-6-4m6 4-6 4"/></svg>\')',
    },
    '.cm-tooltip': { backgroundColor: '#0a0f1f', border: '1px solid rgba(255,255,255,0.12)' },
  },
  { dark: true },
);

const fontTheme = (px: number) => EditorView.theme({ '&': { fontSize: `${px}px` } });

export const CodeEditor = React.forwardRef<CodeEditorHandle, CodeEditorProps>(function CodeEditor(
  { value, onChange, onCursor, language, wordWrap, fontSize, showWhitespace, zh, className, initialLine, onUnhandledEscape },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastKnownRef = useRef<string>(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCursorRef = useRef(onCursor);
  onCursorRef.current = onCursor;
  const onUnhandledEscapeRef = useRef(onUnhandledEscape);
  onUnhandledEscapeRef.current = onUnhandledEscape;

  const compartments = useRef({
    language: new Compartment(),
    wrap: new Compartment(),
    font: new Compartment(),
    whitespace: new Compartment(),
    phrases: new Compartment(),
  }).current;

  // 创建编辑器（只在挂载时一次）
  // 编辑器内的 Esc 只用于关闭查找面板 / 收起多光标，不能冒泡到 window 去关闭整个工作台。
  // 必须用原生监听：React 合成事件的 stopPropagation 拦不住 window 上的原生 keydown 监听
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 编辑器里的 Esc 不冒泡到工作台（避免误关）；CodeMirror 没处理的交给外层
      e.stopPropagation();
      if (!e.defaultPrevented && !e.isComposing) onUnhandledEscapeRef.current?.();
    };
    host.addEventListener('keydown', onKey);
    return () => host.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const emitCursor = (state: EditorState) => {
      const sel = state.selection.main;
      const line = state.doc.lineAt(sel.head);
      onCursorRef.current?.({
        line: line.number,
        col: sel.head - line.from + 1,
        selChars: state.selection.ranges.reduce((n, r) => n + (r.to - r.from), 0),
        selections: state.selection.ranges.length,
      });
    };
    const extensions: Extension[] = [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      foldGutter(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      syntaxHighlighting(oneDarkHighlightStyle, { fallback: true }),
      bracketMatching(),
      closeBrackets(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      search({ top: true }),
      keymap.of([
        { key: 'Mod-Shift-u', run: caseOpCommand('upper') },
        { key: 'Mod-u', run: caseOpCommand('lower') },
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        indentWithTab,
      ]),
      baseTheme,
      compartments.language.of([]),
      compartments.wrap.of(wordWrap ? EditorView.lineWrapping : []),
      compartments.font.of(fontTheme(fontSize)),
      compartments.whitespace.of(showWhitespace ? highlightWhitespace() : []),
      compartments.phrases.of(zh ? EditorState.phrases.of(ZH_PHRASES) : []),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) {
          const text = u.state.doc.toString();
          lastKnownRef.current = text;
          const external = u.transactions.some((tr) => tr.annotation(externalChange));
          onChangeRef.current(text, external);
        }
        if (u.docChanged || u.selectionSet) emitCursor(u.state);
      }),
    ];
    const view = new EditorView({
      state: EditorState.create({ doc: value, extensions }),
      parent: host,
    });
    viewRef.current = view;
    lastKnownRef.current = value;
    if (initialLine && initialLine > 1) {
      const n = Math.min(view.state.doc.lines, Math.floor(initialLine));
      const line = view.state.doc.line(n);
      view.dispatch({
        selection: { anchor: line.from, head: line.to },
        effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
      });
    }
    emitCursor(view.state);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 父级主动改了文本（如 JSON 美化）：作为一次可撤销的用户编辑写入
  useEffect(() => {
    const view = viewRef.current;
    if (!view || value === lastKnownRef.current) return;
    lastKnownRef.current = value;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      userEvent: 'input.replace',
    });
  }, [value]);

  useEffect(() => {
    let alive = true;
    loadLanguage(language).then((ext) => {
      if (alive) viewRef.current?.dispatch({ effects: compartments.language.reconfigure(ext) });
    });
    return () => {
      alive = false;
    };
  }, [compartments, language]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.wrap.reconfigure(wordWrap ? EditorView.lineWrapping : []),
    });
  }, [compartments, wordWrap]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: compartments.font.reconfigure(fontTheme(fontSize)) });
  }, [compartments, fontSize]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.whitespace.reconfigure(showWhitespace ? highlightWhitespace() : []),
    });
  }, [compartments, showWhitespace]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: compartments.phrases.reconfigure(zh ? EditorState.phrases.of(ZH_PHRASES) : []),
    });
  }, [compartments, zh]);

  useImperativeHandle(
    ref,
    () => ({
      setText(text) {
        const view = viewRef.current;
        if (!view) return;
        lastKnownRef.current = text;
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
          annotations: [externalChange.of(true)],
        });
      },
      appendText(text, scrollToEnd) {
        const view = viewRef.current;
        if (!view || !text) return;
        const end = view.state.doc.length;
        view.dispatch({
          changes: { from: end, insert: text },
          annotations: [externalChange.of(true)],
          effects: scrollToEnd ? EditorView.scrollIntoView(end + text.length, { y: 'end' }) : [],
        });
      },
      gotoLine(lineNo) {
        const view = viewRef.current;
        if (!view) return;
        const n = Math.max(1, Math.min(view.state.doc.lines, Math.floor(lineNo)));
        const line = view.state.doc.line(n);
        view.dispatch({
          selection: { anchor: line.from, head: line.to },
          effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
        });
        view.focus();
      },
      openSearch() {
        const view = viewRef.current;
        if (!view) return;
        openSearchPanel(view);
      },
      focus() {
        viewRef.current?.focus();
      },
      applyLineOp(op) {
        const view = viewRef.current;
        if (!view) return null;
        const { from, to } = lineOpRange(view.state);
        const original = view.state.sliceDoc(from, to);
        const lines = original.split('\n');
        const nextLines = applyLineOp(lines, op);
        const next = nextLines.join('\n');
        if (next === original) return null;
        view.dispatch({
          changes: { from, to, insert: next },
          selection: EditorSelection.range(from, from + next.length),
          userEvent: 'input',
          scrollIntoView: true,
        });
        view.focus();
        return { before: lines.length, after: nextLines.length };
      },
      applyCaseOp(op) {
        const view = viewRef.current;
        if (!view) return 0;
        const count = view.state.selection.ranges.filter((r) => !r.empty).length;
        if (count > 0) caseOpCommand(op)(view);
        view.focus();
        return count;
      },
      runCommand(cmd) {
        const view = viewRef.current;
        if (!view) return;
        COMMANDS[cmd](view);
        view.focus();
      },
    }),
    [],
  );

  return (
    <div
      ref={hostRef}
      className={className}
    />
  );
});
