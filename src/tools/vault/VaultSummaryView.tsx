import React, { useMemo, useState } from 'react';
import {
  Archive,
  CalendarRange,
  Check,
  CheckSquare,
  Copy,
  Download,
  FolderKanban,
  HardDriveDownload,
  Hash,
  Printer,
} from 'lucide-react';
import { MarkdownRenderer } from '../../components/MarkdownRenderer';
import { useLocale } from '../../i18n/LocaleContext';
import {
  exportMarkdownToPrintPdf,
  exportSummaryWithAssetsZip,
  openMobilePrintWindow,
} from './exportUtils';
import {
  collectAllTags,
  extractAllTasks,
  generatePeriodSummaryMarkdown,
  generateProjectDossierMarkdown,
  generateTagSummaryMarkdown,
  type ExtractedTask,
} from './summaryEngine';
import type { VaultState } from './types';

type SummaryTab = 'period' | 'tasks' | 'project' | 'tag';

interface VaultSummaryViewProps {
  state: VaultState;
  diskConnected: boolean;
  resolveImageSrc?: (rawSrc: string) => string | null;
  onWikiLinkClick?: (targetTitle: string) => void;
  onToggleTask: (task: ExtractedTask) => void;
  onSaveSummaryToDisk: (fileName: string, markdown: string) => Promise<void>;
  onJumpToNote: (noteId: string) => void;
  onNotify: (msg: string) => void;
}

function daysAgoStr(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export const VaultSummaryView: React.FC<VaultSummaryViewProps> = ({
  state,
  diskConnected,
  resolveImageSrc,
  onWikiLinkClick,
  onToggleTask,
  onSaveSummaryToDisk,
  onJumpToNote,
  onNotify,
}) => {
  const { pick } = useLocale();
  const [subTab, setSubTab] = useState<SummaryTab>('period');

  // 周期汇总参数
  const [startDate, setStartDate] = useState(() => daysAgoStr(6));
  const [endDate, setEndDate] = useState(() => daysAgoStr(0));
  const [selectedProjIds, setSelectedProjIds] = useState<string[]>([]);

  // 单项目复盘
  const [dossierProjId, setDossierProjId] = useState<string>(() => state.projects[0]?.id ?? '');

  // 全局待办筛选
  const [taskFilter, setTaskFilter] = useState<'open' | 'all' | 'done'>('open');
  const [taskProjFilter, setTaskProjFilter] = useState<string>('all');

  // 标签汇总
  const allTags = useMemo(() => collectAllTags(state.notes), [state.notes]);
  const [selectedTag, setSelectedTag] = useState<string>(() => allTags[0]?.tag ?? '');

  const allTasks = useMemo(() => extractAllTasks(state), [state]);
  const openTasksCount = useMemo(() => allTasks.filter((t) => !t.done).length, [allTasks]);

  const filteredTasks = useMemo(() => {
    return allTasks.filter((t) => {
      if (taskFilter === 'open' && t.done) return false;
      if (taskFilter === 'done' && !t.done) return false;
      if (taskProjFilter !== 'all' && t.projectId !== taskProjFilter) return false;
      return true;
    });
  }, [allTasks, taskFilter, taskProjFilter]);

  const tasksByProject = useMemo(() => {
    const map = new Map<string, { name: string; color: string; tasks: ExtractedTask[] }>();
    for (const t of filteredTasks) {
      const group = map.get(t.projectId) ?? {
        name: t.projectName,
        color: t.projectColor,
        tasks: [],
      };
      group.tasks.push(t);
      map.set(t.projectId, group);
    }
    return Array.from(map.entries());
  }, [filteredTasks]);

  const activeMarkdown = useMemo(() => {
    if (subTab === 'period') {
      return generatePeriodSummaryMarkdown({
        state,
        startDate,
        endDate,
        projectIds: selectedProjIds,
      });
    }
    if (subTab === 'project') {
      const proj = state.projects.find((p) => p.id === dossierProjId) ?? state.projects[0];
      if (!proj) return '';
      return generateProjectDossierMarkdown(proj, state.notes);
    }
    if (subTab === 'tag') {
      const tag = selectedTag || allTags[0]?.tag;
      if (!tag) return pick('当前暂无带标签的笔记。', 'No tagged notes yet.');
      return generateTagSummaryMarkdown(tag, state);
    }
    return '';
  }, [allTags, dossierProjId, endDate, pick, selectedProjIds, selectedTag, startDate, state, subTab]);

  const summaryFileName = useMemo(() => {
    if (subTab === 'period') return `summary-${startDate}_to_${endDate}.md`;
    if (subTab === 'project') {
      const proj = state.projects.find((p) => p.id === dossierProjId);
      return `project-${proj?.name || 'dossier'}.md`;
    }
    return `tag-${selectedTag || allTags[0]?.tag || 'topic'}.md`;
  }, [allTags, dossierProjId, endDate, selectedTag, startDate, state.projects, subTab]);

  const copyMarkdown = () => {
    if (!activeMarkdown) return;
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(activeMarkdown);
    onNotify(pick('已复制汇总 Markdown 到剪贴板', 'Copied summary Markdown'));
  };

  const downloadMarkdown = () => {
    if (!activeMarkdown) return;
    const blob = new Blob([activeMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = summaryFileName;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`${pick('已导出文件：', 'Downloaded ')}${summaryFileName}`);
  };

  const handlePrintPdf = async () => {
    if (!activeMarkdown) return;
    const targetWindow = openMobilePrintWindow();
    try {
      await exportMarkdownToPrintPdf({
        targetWindow,
        title: summaryFileName.replace(/\.md$/i, ''),
        subtitle: pick('本地项目笔记本 · 汇总报告（纯本地渲染）', 'Local Project Vault · Summary Report'),
        markdown: activeMarkdown,
      });
    } catch (err) {
      targetWindow?.close();
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportZip = async () => {
    if (!activeMarkdown) return;
    try {
      const res = await exportSummaryWithAssetsZip(summaryFileName, activeMarkdown);
      onNotify(
        pick(
          `已打包导出 ${res.zipName}（含 ${res.assetCount} 张本地图片）`,
          `Exported ${res.zipName} (${res.assetCount} local images)`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  const toggleProjectChip = (id: string) => {
    setSelectedProjIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <div className="space-y-4">
      {/* 汇总模式切换条（手机端单行横滑 + 底部紧凑操作按钮） */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between rounded-2xl border border-white/10 bg-black/30 p-2">
        <div className="flex flex-nowrap overflow-x-auto items-center gap-1 sm:flex-wrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(
            [
              ['period', CalendarRange, pick('日报 / 周报汇总', 'Period Rollup')],
              ['tasks', CheckSquare, pick(`跨项目待办 (${openTasksCount})`, `Tasks (${openTasksCount})`)],
              ['project', FolderKanban, pick('单项目全景', 'Project Dossier')],
              ['tag', Hash, pick('标签专题', 'By Tag')],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                subTab === id
                  ? 'bg-gradient-to-r from-sky-200 via-white to-indigo-200 text-[#05060B] font-semibold'
                  : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {subTab !== 'tasks' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={copyMarkdown}
              className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/12 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{pick('复制汇总', 'Copy MD')}</span>
            </button>
            <button
              type="button"
              onClick={downloadMarkdown}
              className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/5 px-3 py-1.5 text-xs text-sky-200 hover:bg-white/12 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{pick('下载 .md', 'Export')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportZip()}
              title={pick('打包导出 Markdown 与配图（离线 ZIP）', 'Export Markdown + images as offline ZIP')}
              className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1 rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-3 py-1.5 text-xs text-indigo-200 hover:bg-indigo-500/20 cursor-pointer"
            >
              <Archive className="h-3.5 w-3.5" />
              <span>{pick('带图 ZIP', 'ZIP')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePrintPdf()}
              title={pick('打印或另存为清爽 PDF（内嵌图片与图表）', 'Print / Save clean PDF')}
              className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/12 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>
            {diskConnected && (
              <button
                type="button"
                onClick={() => void onSaveSummaryToDisk(summaryFileName, activeMarkdown)}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-1 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
              >
                <HardDriveDownload className="h-3.5 w-3.5" />
                <span>{pick('存入本地 _summaries', 'Save to Disk')}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* 1. 跨项目待办交互看板（打勾直接回写原笔记！） */}
      {subTab === 'tasks' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['open', pick(`待完成 (${openTasksCount})`, `Open (${openTasksCount})`)],
                  ['all', pick(`全部 (${allTasks.length})`, `All (${allTasks.length})`)],
                  [
                    'done',
                    pick(
                      `已完成 (${allTasks.length - openTasksCount})`,
                      `Done (${allTasks.length - openTasksCount})`,
                    ),
                  ],
                ] as const
              ).map(([f, label]) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTaskFilter(f)}
                  className={`rounded-lg px-2.5 py-1 text-xs cursor-pointer ${
                    taskFilter === f
                      ? 'bg-indigo-300 text-[#05060B] font-semibold'
                      : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              value={taskProjFilter}
              onChange={(e) => setTaskProjFilter(e.target.value)}
              className="rounded-xl border border-white/12 bg-[#0b0f1c] px-3 py-1.5 text-xs text-white outline-none"
            >
              <option value="all">{pick('筛选：全部项目', 'All Projects')}</option>
              {state.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {tasksByProject.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 py-14 text-center text-xs text-slate-500">
              {pick(
                '当前筛选条件下没有待办事项。在任意笔记中写 "- [ ] 待办内容" 即可自动汇聚于此！',
                'No tasks match this filter. Write "- [ ] Task" inside any note to roll it up here.',
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {tasksByProject.map(([projId, group]) => (
                <div
                  key={projId}
                  className="rounded-2xl border border-white/10 bg-black/35 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between border-b border-white/8 pb-2">
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-white">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: group.color }}
                      />
                      {group.name}
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-400">
                      {group.tasks.length}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {group.tasks.map((task) => (
                      <div
                        key={task.key}
                        className="flex items-start gap-2.5 rounded-xl border border-white/6 bg-white/[0.02] px-3 py-2 hover:border-white/15 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => onToggleTask(task)}
                          aria-label={pick('切换待办状态并回写原笔记', 'Toggle task')}
                          className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border cursor-pointer transition-colors ${
                            task.done
                              ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200'
                              : 'border-white/25 bg-white/5 text-transparent hover:border-sky-300'
                          }`}
                        >
                          <Check className="h-3 w-3" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-xs leading-relaxed ${
                              task.done ? 'line-through text-slate-500' : 'text-slate-100'
                            }`}
                          >
                            {task.text}
                          </p>
                          <button
                            type="button"
                            onClick={() => onJumpToNote(task.noteId)}
                            className="mt-0.5 text-[10px] text-slate-500 hover:text-sky-300 cursor-pointer"
                          >
                            {task.noteDate} · {task.noteTitle} ↗
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* 2 / 3 / 4. 周期汇总 / 单项目全景 / 标签专题 筛选栏 + 实时渲染报告 */
        <div className="space-y-4">
          {subTab === 'period' && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-3 sm:p-3.5 space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <div className="grid grid-cols-3 gap-1.5 sm:flex sm:items-center sm:gap-2">
                  {(
                    [
                      [0, pick('今日日报', 'Today')],
                      [6, pick('近 7 天周报', '7 Days')],
                      [29, pick('近 30 天月报', '30 Days')],
                    ] as const
                  ).map(([days, label]) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => {
                        setStartDate(daysAgoStr(days));
                        setEndDate(daysAgoStr(0));
                      }}
                      className="rounded-lg border border-white/12 bg-white/5 px-2 sm:px-2.5 py-1.5 sm:py-1 text-xs text-sky-200 hover:bg-white/12 cursor-pointer text-center"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:ml-auto sm:flex text-xs text-slate-400">
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="font-mono-tabular w-full rounded-lg border border-white/12 bg-black/45 px-2 py-1.5 sm:py-1 text-xs text-white outline-none"
                  />
                  <span>→</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="font-mono-tabular w-full rounded-lg border border-white/12 bg-black/45 px-2 py-1.5 sm:py-1 text-xs text-white outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">
                  {pick('包含项目（不选即全部）：', 'Projects:')}
                </span>
                {state.projects.map((p) => {
                  const selected = selectedProjIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleProjectChip(p.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] cursor-pointer transition-colors ${
                        selected
                          ? 'border-sky-300/60 bg-sky-500/20 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
                      <span>{p.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {subTab === 'project' && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.025] p-3.5">
              <span className="text-xs text-slate-400">{pick('选择项目：', 'Project:')}</span>
              {state.projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDossierProjId(p.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs cursor-pointer ${
                    (dossierProjId || state.projects[0]?.id) === p.id
                      ? 'border-indigo-300/60 bg-indigo-500/20 text-white font-semibold'
                      : 'border-white/10 bg-white/[0.03] text-slate-300'
                  }`}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
                  <span>{p.name}</span>
                </button>
              ))}
            </div>
          )}

          {subTab === 'tag' && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.025] p-3.5">
              {allTags.length === 0 ? (
                <span className="text-xs text-slate-500">
                  {pick('暂无标签，给笔记添加标签或在正文输入 #关键词 即可自动聚合', 'No tags yet')}
                </span>
              ) : (
                allTags.map((item) => (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => setSelectedTag(item.tag)}
                    className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs cursor-pointer ${
                      (selectedTag || allTags[0]?.tag) === item.tag
                        ? 'border-sky-300/60 bg-sky-500/20 text-white font-semibold'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:text-white'
                    }`}
                  >
                    <span>#{item.tag}</span>
                    <span className="font-mono-tabular text-[10px] text-slate-400">
                      {item.count}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}

          {/* 生成的汇总报告预览卡片 */}
          <div className="rounded-2xl border border-white/12 bg-[#070a14]/90 p-5 sm:p-6 max-h-[55vh] overflow-y-auto">
            <MarkdownRenderer
              markdown={activeMarkdown}
              resolveImageSrc={resolveImageSrc}
              onWikiLinkClick={onWikiLinkClick}
            />
          </div>
        </div>
      )}
    </div>
  );
};
