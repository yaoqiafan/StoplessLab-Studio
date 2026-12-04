import React, { useRef, useState } from 'react';
import {
  Bold,
  Code,
  Columns2,
  Eye,
  FilePlus2,
  Heading2,
  ImagePlus,
  List,
  PenLine,
  Save,
  Trash2,
} from 'lucide-react';
import type { LabNoteItem, NoteCategory } from '../../data/notes';
import { cmsApi } from '../../cms/api';
import { optimizeImageForUpload } from '../../cms/imageOptimize';
import type { MediaItem } from '../../cms/types';
import { MarkdownRenderer, noteToMarkdown } from '../MarkdownRenderer';
import { useLocale } from '../../i18n/LocaleContext';

interface NotesManagerProps {
  notes: LabNoteItem[];
  media: MediaItem[];
  onNotesChange: (notes: LabNoteItem[]) => void;
  onMediaChange: (media: MediaItem[]) => void;
  onNotify: (msg: string) => void;
}

const CATEGORIES: NoteCategory[] = ['Architecture', 'AI Tooling', 'WebGL & Lab', 'Lab Log'];

function createBlankNote(): LabNoteItem {
  return {
    id: '',
    status: 'published',
    date: new Date().toISOString().slice(0, 10),
    readTime: '',
    readTimeEn: '',
    category: 'Lab Log',
    tag: 'Lab Note',
    title: '',
    titleEn: '',
    excerpt: '',
    excerptEn: '',
    coverImage: '',
    repoUrl: '',
    repoLabel: '',
    contentMd: '## 概览\n\n在这里用 Markdown 记录技术思考、发版日志或实验笔记...\n\n- 要点一\n- 要点二\n',
    contentMdEn: '',
  };
}

export const NotesManager: React.FC<NotesManagerProps> = ({
  notes,
  media,
  onNotesChange,
  onMediaChange,
  onNotify,
}) => {
  const { pick } = useLocale();
  const [selectedId, setSelectedId] = useState<string | null>(notes[0]?.id ?? null);
  const [draft, setDraft] = useState<LabNoteItem>(() =>
    notes[0]
      ? {
          ...notes[0],
          contentMd: noteToMarkdown(notes[0], 'zh'),
          contentMdEn: notes[0].contentMdEn || '',
        }
      : createBlankNote(),
  );
  const [viewMode, setViewMode] = useState<'write' | 'split' | 'preview'>('split');
  const [showBilingual, setShowBilingual] = useState(false);
  const [showGalleryPicker, setShowGalleryPicker] = useState<'cover' | 'inline' | null>(null);
  const [saving, setSaving] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const uploadPurposeRef = useRef<'cover' | 'inline'>('inline');

  const selectNote = (note: LabNoteItem) => {
    setSelectedId(note.id);
    setDraft({
      ...note,
      status: note.status ?? 'published',
      contentMd: noteToMarkdown(note, 'zh'),
      contentMdEn: note.contentMdEn ?? '',
      coverImage: note.coverImage ?? '',
      repoUrl: note.repoUrl ?? '',
      repoLabel: note.repoLabel ?? '',
    });
  };

  const startNewNote = () => {
    setSelectedId(null);
    setDraft(createBlankNote());
  };

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    const current = draft.contentMd || '';
    if (!el) {
      setDraft((d) => ({ ...d, contentMd: `${current}\n${snippet}` }));
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const next = current.slice(0, start) + snippet + current.slice(end);
    setDraft((d) => ({ ...d, contentMd: next }));
    window.setTimeout(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    }, 10);
  };

  const uploadAndUseImage = async (file: File, purpose: 'cover' | 'inline') => {
    try {
      const opt = await optimizeImageForUpload(file, { maxWidth: 1600, quality: 0.84 });
      const res = await cmsApi.uploadImage({
        originalName: opt.originalName,
        dataUrl: opt.dataUrl,
        width: opt.width,
        height: opt.height,
      });
      onMediaChange(res.media);
      if (purpose === 'cover') {
        setDraft((d) => ({ ...d, coverImage: res.item.url }));
      } else {
        insertAtCursor(`\n![${res.item.originalName}](${res.item.url})\n`);
      }
      onNotify(pick('图片已自动转 WebP 并插入', 'Image optimized to WebP & inserted'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void uploadAndUseImage(file, 'inline');
        }
      }
    }
  };

  const handleSave = async (overrideStatus?: 'published' | 'draft') => {
    if (!draft.title.trim()) {
      onNotify(pick('请先填写帖子标题', 'Please enter a post title'));
      return;
    }
    setSaving(true);
    try {
      const payload: LabNoteItem = {
        ...draft,
        status: overrideStatus ?? draft.status ?? 'published',
        excerpt:
          draft.excerpt.trim() ||
          (draft.contentMd || '').replace(/[#*`>\-\[\]()!]/g, '').trim().slice(0, 140),
      };
      const res = await cmsApi.saveNote(payload);
      onNotesChange(res.notes);
      setSelectedId(res.note.id);
      setDraft({ ...res.note, contentMd: res.note.contentMd || noteToMarkdown(res.note, 'zh') });
      onNotify(
        res.note.status === 'draft'
          ? pick('已保存为草稿（前台隐藏）', 'Saved as draft')
          : pick('帖子已发布，前台实时生效！', 'Post published live!'),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedId) {
      startNewNote();
      return;
    }
    try {
      const res = await cmsApi.deleteNote(selectedId);
      onNotesChange(res.notes);
      if (res.notes[0]) selectNote(res.notes[0]);
      else startNewNote();
      onNotify(pick('已删除帖子', 'Post deleted'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* 隐藏文件选择框 */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void uploadAndUseImage(f, uploadPurposeRef.current);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* 左侧帖子列表 */}
      <div className="lg:col-span-3 flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-black/30 p-3">
        <button
          type="button"
          onClick={startNewNote}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 py-2 text-xs font-semibold text-[#05060B] cursor-pointer hover:opacity-95"
        >
          <FilePlus2 className="h-3.5 w-3.5" />
          <span>{pick('发布新帖子', 'New Post')}</span>
        </button>

        <div className="space-y-1.5 max-h-[58vh] overflow-y-auto pr-0.5">
          {notes.map((n) => {
            const active = selectedId === n.id;
            const isDraft = n.status === 'draft';
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => selectNote(n)}
                className={`w-full rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-sky-300/45 bg-sky-500/12 text-white'
                    : 'border-white/8 bg-white/[0.02] text-slate-300 hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 text-[10px]">
                  <span
                    className={`rounded-full px-2 py-0.5 font-medium ${
                      isDraft
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'bg-emerald-500/15 text-emerald-200'
                    }`}
                  >
                    {isDraft ? pick('草稿', 'Draft') : pick('已发布', 'Live')}
                  </span>
                  <span className="font-mono-tabular text-slate-500">{n.date}</span>
                </div>
                <p className="mt-1.5 line-clamp-2 text-xs font-semibold leading-snug">{n.title}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 右侧 Markdown 编辑器与实时预览 */}
      <div className="lg:col-span-9 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.025] p-3.5">
          <input
            value={draft.title}
            onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
            placeholder={pick('输入帖子 / 实验笔记标题...', 'Enter post title...')}
            className="min-w-[200px] flex-1 bg-transparent text-base sm:text-lg font-bold text-white placeholder-slate-500 outline-none"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave('draft')}
              className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20 cursor-pointer"
            >
              {pick('存草稿', 'Draft')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave('published')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-300 to-sky-200 px-4 py-1.5 text-xs font-semibold text-[#05060B] hover:opacity-95 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? pick('保存中...', 'Saving...') : pick('立即发布', 'Publish')}</span>
            </button>
            {selectedId && (
              <button
                type="button"
                onClick={() => void handleDelete()}
                title={pick('删除帖子', 'Delete post')}
                className="rounded-xl border border-rose-400/25 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* 元信息配置 */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label className="block text-[11px] text-slate-400">{pick('分类', 'Category')}</label>
            <select
              value={draft.category}
              onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value as NoteCategory }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-[#0b0f1c] px-2.5 py-2 text-xs text-white outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">{pick('徽章标签', 'Tag')}</label>
            <input
              value={draft.tag}
              onChange={(e) => setDraft((d) => ({ ...d, tag: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-2.5 py-2 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">{pick('发布日期', 'Date')}</label>
            <input
              type="date"
              value={draft.date}
              onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))}
              className="font-mono-tabular mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-2.5 py-2 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">{pick('封面图（可选）', 'Cover Image')}</label>
            <div className="mt-1 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  uploadPurposeRef.current = 'cover';
                  uploadInputRef.current?.click();
                }}
                className="flex-1 rounded-xl border border-white/12 bg-white/5 py-2 text-[11px] text-sky-200 hover:bg-white/10 cursor-pointer"
              >
                {draft.coverImage ? pick('更换封面', 'Replace') : pick('上传封面', 'Upload')}
              </button>
              {media.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowGalleryPicker((v) => (v === 'cover' ? null : 'cover'))}
                  className="rounded-xl border border-white/12 bg-white/5 px-2.5 py-2 text-[11px] text-slate-300 hover:bg-white/10 cursor-pointer"
                >
                  {pick('图库', 'Pick')}
                </button>
              )}
            </div>
          </div>
        </div>

        {draft.coverImage && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={draft.coverImage}
                alt="cover"
                className="h-9 w-16 rounded-lg object-cover border border-white/10"
              />
              <span className="truncate font-mono-tabular text-slate-400">{draft.coverImage}</span>
            </div>
            <button
              type="button"
              onClick={() => setDraft((d) => ({ ...d, coverImage: '' }))}
              className="text-rose-300 hover:text-rose-200 cursor-pointer shrink-0"
            >
              {pick('移除', 'Clear')}
            </button>
          </div>
        )}

        <div>
          <input
            value={draft.excerpt}
            onChange={(e) => setDraft((d) => ({ ...d, excerpt: e.target.value }))}
            placeholder={pick('一句话摘要（留空将自动从正文提取）...', 'Short summary (auto-extracted if empty)...')}
            className="w-full rounded-xl border border-white/10 bg-black/35 px-3.5 py-2 text-xs text-slate-200 placeholder-slate-500 outline-none focus:border-indigo-400/60"
          />
        </div>

        {/* 图库快捷选择器 */}
        {showGalleryPicker && media.length > 0 && (
          <div className="rounded-2xl border border-sky-400/25 bg-sky-500/[0.06] p-3">
            <div className="mb-2 flex items-center justify-between text-xs text-sky-200">
              <span>
                {showGalleryPicker === 'cover'
                  ? pick('从图库选择封面图', 'Pick cover from gallery')
                  : pick('从图库插入配图到正文', 'Insert image from gallery')}
              </span>
              <button
                type="button"
                onClick={() => setShowGalleryPicker(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                {pick('收起', 'Close')}
              </button>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {media.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    if (showGalleryPicker === 'cover') {
                      setDraft((d) => ({ ...d, coverImage: m.url }));
                    } else {
                      insertAtCursor(`\n![${m.originalName}](${m.url})\n`);
                    }
                    setShowGalleryPicker(null);
                  }}
                  className="shrink-0 overflow-hidden rounded-xl border border-white/12 hover:border-sky-300 cursor-pointer"
                >
                  <img src={m.url} alt={m.originalName} className="h-14 w-24 object-cover" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Markdown 工具栏 + 视图切换 */}
        <div className="overflow-hidden rounded-2xl border border-white/12 bg-black/40">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.025] px-3 py-2">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => insertAtCursor('\n## 章节标题\n')}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                title="H2"
              >
                <Heading2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => insertAtCursor('**加粗文本**')}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                title="Bold"
              >
                <Bold className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => insertAtCursor('\n- 列表要点\n')}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                title="List"
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => insertAtCursor('\n```ts\n// code here\n```\n')}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                title="Code block"
              >
                <Code className="h-3.5 w-3.5" />
              </button>
              <div className="mx-1 h-4 w-px bg-white/10" />
              <button
                type="button"
                onClick={() => {
                  uploadPurposeRef.current = 'inline';
                  uploadInputRef.current?.click();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-sky-200 hover:bg-white/12 cursor-pointer"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>{pick('上传插图', 'Image')}</span>
              </button>
              {media.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowGalleryPicker((v) => (v === 'inline' ? null : 'inline'))}
                  className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/12 cursor-pointer"
                >
                  {pick('从图库插图', 'Gallery')}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-black/40 p-0.5 text-[11px]">
              {(
                [
                  ['write', PenLine, pick('编辑', 'Write')],
                  ['split', Columns2, pick('分屏', 'Split')],
                  ['preview', Eye, pick('预览', 'Preview')],
                ] as const
              ).map(([mode, Icon, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                    viewMode === mode ? 'bg-indigo-300 text-[#05060B] font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div
            className={`grid min-h-[300px] ${
              viewMode === 'split' ? 'grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/10' : 'grid-cols-1'
            }`}
          >
            {viewMode !== 'preview' && (
              <textarea
                ref={textareaRef}
                value={draft.contentMd || ''}
                onChange={(e) => setDraft((d) => ({ ...d, contentMd: e.target.value }))}
                onPaste={handlePaste}
                placeholder={pick(
                  '支持 Markdown 语法，且可直接 Ctrl+V 粘贴截图自动转 WebP 上传...',
                  'Write in Markdown—paste screenshots (Ctrl+V) to auto-compress & upload...',
                )}
                className="font-mono-tabular min-h-[300px] w-full resize-y bg-transparent p-4 text-xs sm:text-sm leading-relaxed text-slate-100 placeholder-slate-600 outline-none"
              />
            )}
            {viewMode !== 'write' && (
              <div className="max-h-[420px] overflow-y-auto p-4 bg-[#070a14]/70">
                <MarkdownRenderer markdown={draft.contentMd || ''} />
              </div>
            )}
          </div>
        </div>

        {/* 可折叠英文双语与关联仓库 */}
        <div className="rounded-xl border border-white/8 bg-white/[0.02] px-3.5 py-2.5">
          <button
            type="button"
            onClick={() => setShowBilingual((v) => !v)}
            className="text-xs font-medium text-indigo-300 hover:text-indigo-200 cursor-pointer"
          >
            {showBilingual
              ? pick('▾ 收起英文双语与关联仓库配置', '▾ Hide Bilingual & Repo Fields')
              : pick('▸ 展开英文双语与 GitHub 仓库配置（可选）', '▸ Optional English & GitHub Repo Fields')}
          </button>

          {showBilingual && (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                value={draft.titleEn}
                onChange={(e) => setDraft((d) => ({ ...d, titleEn: e.target.value }))}
                placeholder="English Title (optional)"
                className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none"
              />
              <input
                value={draft.excerptEn}
                onChange={(e) => setDraft((d) => ({ ...d, excerptEn: e.target.value }))}
                placeholder="English Excerpt (optional)"
                className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none"
              />
              <input
                value={draft.repoLabel || ''}
                onChange={(e) => setDraft((d) => ({ ...d, repoLabel: e.target.value }))}
                placeholder="Repo Label (e.g. PF.AutoFramework)"
                className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none"
              />
              <input
                value={draft.repoUrl || ''}
                onChange={(e) => setDraft((d) => ({ ...d, repoUrl: e.target.value }))}
                placeholder="https://github.com/..."
                className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
