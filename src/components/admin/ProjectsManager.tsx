import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  FolderPlus,
  ImagePlus,
  Save,
  Star,
  Trash2,
} from 'lucide-react';
import type { ProjectCategory, ProjectItem, VisualPreset } from '../../data/site';
import { cmsApi } from '../../cms/api';
import { optimizeImageForUpload } from '../../cms/imageOptimize';
import type { MediaItem } from '../../cms/types';
import { useLocale } from '../../i18n/LocaleContext';

interface ProjectsManagerProps {
  projects: ProjectItem[];
  media: MediaItem[];
  onProjectsChange: (projects: ProjectItem[]) => void;
  onMediaChange: (media: MediaItem[]) => void;
  onNotify: (msg: string) => void;
}

const CATEGORIES: ProjectCategory[] = [
  'Industrial & Vision',
  'AI Tooling',
  'Design System',
  'Visual & 3D',
];

const VISUAL_PRESETS: Array<{ id: VisualPreset; label: string }> = [
  { id: 'pf-autofw', label: 'PF.AutoFramework (工控蓝)' },
  { id: 'ai-cockpit', label: 'AI.Cockpit (星云紫)' },
  { id: 'pf-ui', label: 'PF.UI (品红组件)' },
  { id: 'liquid-chrome', label: 'Liquid Chrome (液态铬)' },
  { id: 'cinema-noir', label: 'Cinema Noir (暗黑影像)' },
  { id: 'neural-prism', label: 'Neural Prism (棱镜青)' },
];

function createBlankProject(): ProjectItem {
  return {
    id: '',
    title: '',
    subtitle: '',
    subtitleEn: '',
    category: 'Visual & 3D',
    year: String(new Date().getFullYear()),
    role: 'Author · StoplessLab',
    durationOrMetric: 'New Release',
    description: '',
    descriptionEn: '',
    highlights: [],
    highlightsEn: [],
    tools: ['TypeScript'],
    visualPreset: 'liquid-chrome',
    coverImage: '',
    videoUrl: '',
    link: '',
    githubRepo: '',
    cloneCmd: '',
    featuredInHero: false,
    featuredInBento: false,
  };
}

export const ProjectsManager: React.FC<ProjectsManagerProps> = ({
  projects,
  media,
  onProjectsChange,
  onMediaChange,
  onNotify,
}) => {
  const { pick } = useLocale();
  const [selectedId, setSelectedId] = useState<string | null>(projects[0]?.id ?? null);
  const [draft, setDraft] = useState<ProjectItem>(() =>
    projects[0] ? { ...projects[0] } : createBlankProject(),
  );
  const [toolsText, setToolsText] = useState(() => (projects[0]?.tools ?? ['TypeScript']).join(', '));
  const [highlightsText, setHighlightsText] = useState(() =>
    (projects[0]?.highlights ?? []).join('\n'),
  );
  const [showGallery, setShowGallery] = useState(false);
  const [saving, setSaving] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const selectProject = (p: ProjectItem) => {
    setSelectedId(p.id);
    setDraft({
      ...p,
      coverImage: p.coverImage ?? '',
      videoUrl: p.videoUrl ?? '',
      link: p.link ?? '',
      githubRepo: p.githubRepo ?? '',
      cloneCmd: p.cloneCmd ?? '',
    });
    setToolsText((p.tools ?? []).join(', '));
    setHighlightsText((p.highlights ?? []).join('\n'));
  };

  const startNew = () => {
    const blank = createBlankProject();
    setSelectedId(null);
    setDraft(blank);
    setToolsText(blank.tools.join(', '));
    setHighlightsText('');
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= projects.length) return;
    const next = [...projects];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onProjectsChange(next);
    try {
      const res = await cmsApi.reorderProjects(next.map((p) => p.id));
      onProjectsChange(res.projects);
      onNotify(pick('作品排序已更新', 'Project order updated'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUploadCover = async (file: File) => {
    try {
      const opt = await optimizeImageForUpload(file, { maxWidth: 1600, quality: 0.85 });
      const res = await cmsApi.uploadImage({
        originalName: opt.originalName,
        dataUrl: opt.dataUrl,
        width: opt.width,
        height: opt.height,
      });
      onMediaChange(res.media);
      setDraft((d) => ({ ...d, coverImage: res.item.url }));
      onNotify(pick('封面图已转 WebP 并关联', 'Cover optimized to WebP & attached'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSave = async () => {
    if (!draft.title.trim()) {
      onNotify(pick('请填写作品名称', 'Project title is required'));
      return;
    }
    setSaving(true);
    try {
      const tools = toolsText
        .split(/[,，\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const highlights = highlightsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const payload: ProjectItem = {
        ...draft,
        tools,
        highlights,
        highlightsEn: draft.highlightsEn?.length ? draft.highlightsEn : highlights,
        coverImage: draft.coverImage?.trim() || undefined,
        videoUrl: draft.videoUrl?.trim() || undefined,
        link: draft.link?.trim() || undefined,
        githubRepo: draft.githubRepo?.trim() || undefined,
        cloneCmd: draft.cloneCmd?.trim() || undefined,
      };
      const res = await cmsApi.saveProject(payload);
      onProjectsChange(res.projects);
      selectProject(res.project);
      onNotify(pick('作品已保存并实时同步前台！', 'Project saved live!'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedId) {
      startNew();
      return;
    }
    try {
      const res = await cmsApi.deleteProject(selectedId);
      onProjectsChange(res.projects);
      if (res.projects[0]) selectProject(res.projects[0]);
      else startNew();
      onNotify(pick('作品已删除', 'Project deleted'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadCover(f);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* 左侧作品列表与排序 */}
      <div className="lg:col-span-4 flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-black/30 p-3">
        <button
          type="button"
          onClick={startNew}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 py-2 text-xs font-semibold text-[#05060B] cursor-pointer hover:opacity-95"
        >
          <FolderPlus className="h-3.5 w-3.5" />
          <span>{pick('发布新作品', 'New Project')}</span>
        </button>

        <div className="space-y-1.5 max-h-[60vh] overflow-y-auto pr-0.5">
          {projects.map((p, idx) => {
            const active = selectedId === p.id;
            return (
              <div
                key={p.id}
                onClick={() => selectProject(p)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') selectProject(p);
                }}
                className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 transition-colors cursor-pointer ${
                  active
                    ? 'border-indigo-400/50 bg-indigo-500/14 text-white'
                    : 'border-white/8 bg-white/[0.02] text-slate-300 hover:bg-white/[0.05]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {p.ecosystemSlot === 'flagship' && (
                      <Star className="h-3 w-3 shrink-0 fill-amber-300 text-amber-300" />
                    )}
                    <span className="truncate text-xs font-bold">{p.title}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-slate-400">
                    <span>{p.category}</span>
                    {p.ecosystemSlot && (
                      <span className="rounded bg-sky-500/20 px-1.5 text-sky-200">
                        {p.ecosystemSlot}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className="flex shrink-0 flex-col gap-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void handleMove(idx, -1)}
                    aria-label={pick('上移', 'Move up')}
                    className="rounded border border-white/10 bg-white/5 p-0.5 text-slate-300 hover:bg-white/15 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === projects.length - 1}
                    onClick={() => void handleMove(idx, 1)}
                    aria-label={pick('下移', 'Move down')}
                    className="rounded border border-white/10 bg-white/5 p-0.5 text-slate-300 hover:bg-white/15 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 右侧作品表单 */}
      <div className="lg:col-span-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.025] p-3.5">
          <input
            value={draft.title}
            onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
            placeholder={pick('作品名称（如 PF.AutoFramework）', 'Project Title')}
            className="min-w-[180px] flex-1 bg-transparent text-base sm:text-lg font-bold text-white placeholder-slate-500 outline-none"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-4 py-1.5 text-xs font-semibold text-[#05060B] hover:opacity-95 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? pick('保存中...', 'Saving...') : pick('保存作品', 'Save Project')}</span>
            </button>
            {selectedId && (
              <button
                type="button"
                onClick={() => void handleDelete()}
                title={pick('删除作品', 'Delete project')}
                className="rounded-xl border border-rose-400/25 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-[11px] text-slate-400">{pick('一句话副标题', 'Subtitle')}</label>
            <input
              value={draft.subtitle}
              onChange={(e) => setDraft((d) => ({ ...d, subtitle: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">Subtitle (EN)</label>
            <input
              value={draft.subtitleEn}
              onChange={(e) => setDraft((d) => ({ ...d, subtitleEn: e.target.value }))}
              placeholder={pick('留空自动复用中文', 'Optional EN subtitle')}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label className="block text-[11px] text-slate-400">{pick('分类', 'Category')}</label>
            <select
              value={draft.category}
              onChange={(e) =>
                setDraft((d) => ({ ...d, category: e.target.value as ProjectCategory }))
              }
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
            <label className="block text-[11px] text-slate-400">{pick('年份', 'Year')}</label>
            <input
              value={draft.year}
              onChange={(e) => setDraft((d) => ({ ...d, year: e.target.value }))}
              className="font-mono-tabular mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-2.5 py-2 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">{pick('角色 / 定位', 'Role')}</label>
            <input
              value={draft.role}
              onChange={(e) => setDraft((d) => ({ ...d, role: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-2.5 py-2 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">{pick('版本 / 亮点短标', 'Metric / Version')}</label>
            <input
              value={draft.durationOrMetric}
              onChange={(e) => setDraft((d) => ({ ...d, durationOrMetric: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-2.5 py-2 text-xs text-white outline-none"
            />
          </div>
        </div>

        {/* 封面图与默认视觉底纹 */}
        <div className="rounded-2xl border border-white/10 bg-black/30 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">
              {pick('作品封面与视觉样式', 'Cover Image & Visual Preset')}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => coverInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/12 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-sky-500/20 cursor-pointer"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>{pick('上传 WebP 封面', 'Upload Cover')}</span>
              </button>
              {media.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowGallery((v) => !v)}
                  className="rounded-lg border border-white/12 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/10 cursor-pointer"
                >
                  {pick('从图库选择', 'Gallery')}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              value={draft.coverImage || ''}
              onChange={(e) => setDraft((d) => ({ ...d, coverImage: e.target.value }))}
              placeholder={pick('封面图片 URL（留空使用内置程序化卡片）', 'Cover URL (optional)')}
              className="font-mono-tabular rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
            <select
              value={draft.visualPreset}
              onChange={(e) =>
                setDraft((d) => ({ ...d, visualPreset: e.target.value as VisualPreset }))
              }
              className="rounded-xl border border-white/10 bg-[#0b0f1c] px-3 py-2 text-xs text-white outline-none"
            >
              {VISUAL_PRESETS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          {showGallery && media.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pt-1">
              {media.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setDraft((d) => ({ ...d, coverImage: m.url }));
                    setShowGallery(false);
                  }}
                  className="shrink-0 overflow-hidden rounded-xl border border-white/12 hover:border-sky-300 cursor-pointer"
                >
                  <img src={m.url} alt={m.originalName} className="h-14 w-24 object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 展示位与置顶设置 */}
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 text-xs text-slate-300">
          <label className="inline-flex items-center gap-2">
            <span className="text-slate-400">{pick('矩阵卡槽', 'Matrix Slot')}</span>
            <select
              value={draft.ecosystemSlot || ''}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  ecosystemSlot: (e.target.value || undefined) as
                    | 'flagship'
                    | 'secondary'
                    | undefined,
                }))
              }
              className="rounded-lg border border-white/12 bg-[#0b0f1c] px-2 py-1 text-xs text-white outline-none"
            >
              <option value="">{pick('标准卡片', 'Standard')}</option>
              <option value="flagship">{pick('左侧 7 列旗舰主卡', 'Flagship Hero Card')}</option>
              <option value="secondary">{pick('右侧 5 列精选副卡', 'Secondary Card')}</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(draft.featuredInHero)}
              onChange={(e) => setDraft((d) => ({ ...d, featuredInHero: e.target.checked }))}
              className="accent-indigo-400"
            />
            <span>{pick('展示于首屏 3D 悬浮卡', 'Pin in Hero')}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(draft.featuredInBento)}
              onChange={(e) => setDraft((d) => ({ ...d, featuredInBento: e.target.checked }))}
              className="accent-indigo-400"
            />
            <span>{pick('展示于 Bento 快览', 'Pin in Bento')}</span>
          </label>
        </div>

        {/* 描述、亮点与技术栈 */}
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] text-slate-400">{pick('项目简介', 'Description')}</label>
            <textarea
              rows={3}
              value={draft.description}
              onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 p-3 text-xs leading-relaxed text-white outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] text-slate-400">
                {pick('核心亮点（每行一条）', 'Highlights (one per line)')}
              </label>
              <textarea
                rows={4}
                value={highlightsText}
                onChange={(e) => setHighlightsText(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 p-3 text-xs leading-relaxed text-white outline-none"
              />
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-slate-400">
                  {pick('技术栈标签（逗号分隔）', 'Tech Stack Tags (comma-separated)')}
                </label>
                <input
                  value={toolsText}
                  onChange={(e) => setToolsText(e.target.value)}
                  placeholder=".NET 8, WPF, Halcon, Three.js"
                  className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400">
                  {pick('GitHub 仓库（如 yaoqiafan/PF.UI）', 'GitHub Repo (owner/repo)')}
                </label>
                <input
                  value={draft.githubRepo || ''}
                  onChange={(e) => setDraft((d) => ({ ...d, githubRepo: e.target.value }))}
                  className="font-mono-tabular mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400">
                  {pick('项目链接 / 一键克隆命令', 'External Link')}
                </label>
                <input
                  value={draft.link || ''}
                  onChange={(e) => setDraft((d) => ({ ...d, link: e.target.value }))}
                  placeholder="https://github.com/..."
                  className="font-mono-tabular mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
