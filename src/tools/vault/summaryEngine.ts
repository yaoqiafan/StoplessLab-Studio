import type { VaultNote, VaultProject, VaultState } from './types';

export interface ExtractedTask {
  key: string;
  noteId: string;
  noteTitle: string;
  noteDate: string;
  projectId: string;
  projectName: string;
  projectColor: string;
  lineIndex: number;
  done: boolean;
  text: string;
}

const TASK_LINE_RE = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.+)$/;

export function extractTasksFromNote(
  note: VaultNote,
  project?: VaultProject,
): ExtractedTask[] {
  const lines = note.content.replace(/\r\n/g, '\n').split('\n');
  const tasks: ExtractedTask[] = [];
  lines.forEach((line, idx) => {
    const m = line.match(TASK_LINE_RE);
    if (!m) return;
    tasks.push({
      key: `${note.id}:${idx}`,
      noteId: note.id,
      noteTitle: note.title,
      noteDate: note.date,
      projectId: note.projectId,
      projectName: project?.name ?? '未分组',
      projectColor: project?.color ?? '#818CF8',
      lineIndex: idx,
      done: m[2].toLowerCase() === 'x',
      text: m[4].trim(),
    });
  });
  return tasks;
}

export function extractAllTasks(state: VaultState): ExtractedTask[] {
  const projMap = new Map(state.projects.map((p) => [p.id, p]));
  const all: ExtractedTask[] = [];
  for (const note of state.notes) {
    all.push(...extractTasksFromNote(note, projMap.get(note.projectId)));
  }
  return all;
}

/** 精准翻转原 Markdown 指定行的 - [ ] / - [x] 状态，直接回写原文件 */
export function toggleTaskInMarkdown(content: string, lineIndex: number): string {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const target = lines[lineIndex];
  if (typeof target !== 'string') return content;
  const m = target.match(TASK_LINE_RE);
  if (!m) return content;
  const nextFlag = m[2].toLowerCase() === 'x' ? ' ' : 'x';
  lines[lineIndex] = `${m[1]}${nextFlag}${m[3]}${m[4]}`;
  return lines.join('\n');
}

export function collectAllTags(notes: VaultNote[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const note of notes) {
    for (const raw of note.tags) {
      const t = raw.trim().replace(/^#/, '');
      if (!t) continue;
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    // 也扫描正文里的 #标签
    const inlineMatches = note.content.match(/(?:^|\s)#([\u4e00-\u9fa5a-zA-Z0-9_-]{1,24})/g);
    if (inlineMatches) {
      for (const m of inlineMatches) {
        const t = m.trim().replace(/^#/, '');
        if (!note.tags.includes(t)) {
          counts.set(t, (counts.get(t) ?? 0) + 1);
        }
      }
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

function stripMarkdownBrief(md: string): string {
  const lines = md
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('```') && !TASK_LINE_RE.test(l) && !l.startsWith('#'));
  const joined = lines.join(' ').replace(/[*_`[\]()]/g, '').trim();
  return joined.length > 120 ? `${joined.slice(0, 120)}...` : joined;
}

/** 1. 按时间周期生成跨项目日报 / 周报 / 月报汇总 Markdown */
export function generatePeriodSummaryMarkdown(opts: {
  state: VaultState;
  startDate: string;
  endDate: string;
  projectIds?: string[];
  reportTitle?: string;
}): string {
  const { state, startDate, endDate, projectIds, reportTitle } = opts;
  const selectedSet = projectIds && projectIds.length > 0 ? new Set(projectIds) : null;

  const filteredNotes = state.notes
    .filter((n) => {
      if (selectedSet && !selectedSet.has(n.projectId)) return false;
      if (startDate && n.date < startDate) return false;
      if (endDate && n.date > endDate) return false;
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const projMap = new Map(state.projects.map((p) => [p.id, p]));
  const grouped = new Map<string, VaultNote[]>();
  for (const n of filteredNotes) {
    const arr = grouped.get(n.projectId) ?? [];
    arr.push(n);
    grouped.set(n.projectId, arr);
  }

  let totalDone = 0;
  let totalOpen = 0;
  for (const n of filteredNotes) {
    const tasks = extractTasksFromNote(n, projMap.get(n.projectId));
    totalDone += tasks.filter((t) => t.done).length;
    totalOpen += tasks.filter((t) => !t.done).length;
  }

  const lines: string[] = [
    `# ${reportTitle || `项目工作汇总 (${startDate} ~ ${endDate})`}`,
    '',
    `> 统计周期：\`${startDate}\` 至 \`${endDate}\` · 涉及项目：**${grouped.size}** 个 · 笔记：**${filteredNotes.length}** 篇 · 待办完成：**${totalDone}/${totalDone + totalOpen}**`,
    '',
  ];

  if (filteredNotes.length === 0) {
    lines.push('本周期内暂无匹配的笔记记录。');
    return lines.join('\n');
  }

  for (const [projId, projNotes] of grouped.entries()) {
    const proj = projMap.get(projId);
    lines.push(`## ${proj?.name ?? '未分组项目'}`);
    lines.push('');

    const doneTasks: string[] = [];
    const openTasks: string[] = [];

    for (const n of projNotes) {
      const tasks = extractTasksFromNote(n, proj);
      for (const t of tasks) {
        if (t.done) doneTasks.push(t.text);
        else openTasks.push(`${t.text} *(${n.title})*`);
      }
      const brief = stripMarkdownBrief(n.content);
      const tagStr = n.tags.length > 0 ? ` \`${n.tags.map((t) => `#${t}`).join(' ')}\`` : '';
      lines.push(`- **${n.date} · ${n.title}**${tagStr}${brief ? ` — ${brief}` : ''}`);
    }

    if (doneTasks.length > 0) {
      lines.push('');
      lines.push('### 本期已完成');
      doneTasks.forEach((t) => lines.push(`- [x] ${t}`));
    }
    if (openTasks.length > 0) {
      lines.push('');
      lines.push('### 待跟进事项');
      openTasks.forEach((t) => lines.push(`- [ ] ${t}`));
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

/** 2. 生成单项目全景复盘汇总文档 */
export function generateProjectDossierMarkdown(
  project: VaultProject,
  notes: VaultNote[],
): string {
  const projNotes = notes
    .filter((n) => n.projectId === project.id)
    .sort((a, b) => a.date.localeCompare(b.date));

  const allTasks = projNotes.flatMap((n) => extractTasksFromNote(n, project));
  const doneCount = allTasks.filter((t) => t.done).length;

  const lines: string[] = [
    `# ${project.name} — 项目全景汇总`,
    '',
    `> 项目状态：\`${project.status}\` · 累计记录：**${projNotes.length}** 篇 · 待办进度：**${doneCount}/${allTasks.length}**`,
    '',
  ];

  if (project.description) {
    lines.push(project.description);
    lines.push('');
  }

  const openTasks = allTasks.filter((t) => !t.done);
  if (openTasks.length > 0) {
    lines.push('## 当前未完成待办');
    openTasks.forEach((t) => lines.push(`- [ ] ${t.text} *(${t.noteDate} · ${t.noteTitle})*`));
    lines.push('');
  }

  lines.push('## 时间线记录明细');
  lines.push('');
  for (const n of projNotes) {
    lines.push(`### ${n.date} · ${n.title}`);
    if (n.tags.length > 0) {
      lines.push(`标签：${n.tags.map((t) => `\`#${t}\``).join(' ')}`);
    }
    lines.push('');
    lines.push(n.content.trim());
    lines.push('');
    lines.push('---');
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

/** 3. 按 #标签 生成跨项目专题汇总 */
export function generateTagSummaryMarkdown(tag: string, state: VaultState): string {
  const cleanTag = tag.trim().replace(/^#/, '');
  const projMap = new Map(state.projects.map((p) => [p.id, p]));
  const matched = state.notes
    .filter(
      (n) =>
        n.tags.some((t) => t.replace(/^#/, '') === cleanTag) ||
        n.content.includes(`#${cleanTag}`),
    )
    .sort((a, b) => b.date.localeCompare(a.date));

  const lines: string[] = [
    `# 专题汇总：#${cleanTag}`,
    '',
    `> 跨项目检索命中 **${matched.length}** 篇相关笔记`,
    '',
  ];

  for (const n of matched) {
    const proj = projMap.get(n.projectId);
    lines.push(`## [${proj?.name ?? '未分组'}] ${n.date} · ${n.title}`);
    lines.push('');
    lines.push(n.content.trim());
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}
