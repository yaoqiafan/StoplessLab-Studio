import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckSquare, FileText, FolderKanban, Search, X } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import { extractAllTasks } from './summaryEngine';
import type { VaultState } from './types';

interface SearchResultItem {
  id: string;
  kind: 'note' | 'task' | 'project';
  title: string;
  subtitle: string;
  snippet?: string;
  color: string;
  noteId?: string;
  projectId?: string;
  done?: boolean;
}

interface VaultQuickSearchModalProps {
  open: boolean;
  state: VaultState;
  onClose: () => void;
  onSelectNote: (noteId: string) => void;
  onSelectProject: (projectId: string) => void;
}

function findMatchingSnippet(content: string, q: string): string {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.toLowerCase().includes(q)) {
      return line.length > 96 ? `${line.slice(0, 96)}…` : line;
    }
  }
  const first = lines.find((l) => l.trim().length > 0)?.trim() ?? '';
  return first.length > 96 ? `${first.slice(0, 96)}…` : first;
}

export const VaultQuickSearchModal: React.FC<VaultQuickSearchModalProps> = ({
  open,
  state,
  onClose,
  onSelectNote,
  onSelectProject,
}) => {
  const { pick } = useLocale();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIdx(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  const projMap = useMemo(
    () => new Map(state.projects.map((p) => [p.id, p])),
    [state.projects],
  );
  const allTasks = useMemo(() => extractAllTasks(state), [state]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: SearchResultItem[] = [];

    // 1. 笔记匹配
    const sortedNotes = [...state.notes].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    for (const note of sortedNotes) {
      const proj = projMap.get(note.projectId);
      const hit =
        !q ||
        note.title.toLowerCase().includes(q) ||
        note.content.toLowerCase().includes(q) ||
        note.tags.some((t) => t.toLowerCase().includes(q)) ||
        (proj?.name.toLowerCase().includes(q) ?? false);
      if (!hit) continue;
      list.push({
        id: `note-${note.id}`,
        kind: 'note',
        title: note.title,
        subtitle: `${proj?.name ?? '未分组'} · ${note.date}${note.tags.length ? ` · ${note.tags.map((t) => `#${t}`).join(' ')}` : ''}`,
        snippet: q ? findMatchingSnippet(note.content, q) : undefined,
        color: proj?.color ?? '#818CF8',
        noteId: note.id,
      });
      if (list.length >= 12) break;
    }

    // 2. 待办事项匹配
    if (q) {
      let taskAdded = 0;
      for (const t of allTasks) {
        if (t.text.toLowerCase().includes(q) || t.noteTitle.toLowerCase().includes(q)) {
          list.push({
            id: `task-${t.key}`,
            kind: 'task',
            title: t.text,
            subtitle: `${pick('待办来源：', 'Task in ')}${t.projectName} · ${t.noteTitle}`,
            color: t.projectColor,
            noteId: t.noteId,
            done: t.done,
          });
          taskAdded += 1;
          if (taskAdded >= 6) break;
        }
      }
    }

    // 3. 项目匹配
    for (const proj of state.projects) {
      if (!q || proj.name.toLowerCase().includes(q)) {
        const cnt = state.notes.filter((n) => n.projectId === proj.id).length;
        list.push({
          id: `proj-${proj.id}`,
          kind: 'project',
          title: proj.name,
          subtitle: pick(`项目分类 · ${cnt} 篇笔记`, `Project · ${cnt} notes`),
          color: proj.color,
          projectId: proj.id,
        });
      }
    }

    return list;
  }, [allTasks, pick, projMap, query, state.notes, state.projects]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const activate = (item: SearchResultItem) => {
    if (item.kind === 'project' && item.projectId) {
      onSelectProject(item.projectId);
    } else if (item.noteId) {
      onSelectNote(item.noteId);
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // 中文输入法组字期间的回车/方向键交给输入法
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (results.length ? (i + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
      } else if (e.key === 'Enter' && results[activeIdx]) {
        e.preventDefault();
        activate(results[activeIdx]);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [activeIdx, onClose, open, results]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={pick('全局快速搜索笔记与待办', 'Quick search notes & tasks')}
      onClick={onClose}
      className="fixed inset-0 z-[170] flex items-start justify-center bg-black/75 px-3 pt-[10vh] backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-[#090d1a] shadow-[0_28px_90px_rgba(0,0,0,0.85)]"
      >
        <div className="flex items-center gap-2.5 border-b border-white/10 px-4 py-3">
          <Search className="h-4 w-4 text-sky-300 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={pick(
              '跨项目秒搜标题、正文、#标签、待办事项...',
              'Search titles, body, #tags, tasks across all projects...',
            )}
            className="vault-portal-input w-full bg-transparent text-sm text-white placeholder-slate-500 outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={pick('关闭搜索', 'Close search')}
            className="rounded-lg border border-white/10 bg-white/5 p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[58vh] overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {pick('没有找到匹配的笔记、待办或项目', 'No matching notes, tasks, or projects')}
            </div>
          ) : (
            results.map((item, idx) => {
              const selected = idx === activeIdx;
              const Icon =
                item.kind === 'project'
                  ? FolderKanban
                  : item.kind === 'task'
                    ? CheckSquare
                    : FileText;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => activate(item)}
                  className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-sky-500/18 border border-sky-400/40 text-white'
                      : 'border border-transparent hover:bg-white/[0.04] text-slate-200'
                  }`}
                >
                  <span
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04]"
                    style={{ color: item.color }}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p
                        className={`truncate text-xs font-semibold ${
                          item.done ? 'line-through text-slate-400' : 'text-white'
                        }`}
                      >
                        {item.title}
                      </p>
                      <span className="shrink-0 rounded bg-white/8 px-1.5 py-0.5 text-[9px] uppercase text-slate-400">
                        {item.kind === 'note'
                          ? pick('笔记', 'Note')
                          : item.kind === 'task'
                            ? pick('待办', 'Task')
                            : pick('项目', 'Project')}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">{item.subtitle}</p>
                    {item.snippet && (
                      <p className="mt-1 truncate rounded bg-black/35 px-2 py-1 font-mono-tabular text-[11px] text-sky-200/85">
                        {item.snippet}
                      </p>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/10 bg-white/[0.02] px-4 py-2 text-[10px] text-slate-500">
          <span>{pick('↑ ↓ 选择 · Enter 跳转 · Esc 关闭', '↑ ↓ Navigate · Enter Jump · Esc Close')}</span>
          <span className="font-mono-tabular">Ctrl / ⌘ + K</span>
        </div>
      </div>
    </div>,
    document.body,
  );
};
