import {
  buildNoteFileName,
  extractAssetFileNamesFromMarkdown,
  getAssetFromIdb,
  listAssetsFromIdb,
  sanitizeFsName,
  serializeNoteMarkdown,
} from './localStore';
import type { VaultNote, VaultState } from './types';
import { buildZipBlob, triggerBlobDownload, type ZipEntryInput } from './zipBuilder';

function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mimeType || 'image/webp'};base64,${btoa(binary)}`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineHtml(text: string, assetDataMap: Map<string, string>): string {
  const pattern =
    /(!\[([^\]]*)\]\(([^)]+)\)|\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]|\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;
  let lastIdx = 0;
  let out = '';
  let m: RegExpExecArray | null;

  while ((m = pattern.exec(text)) !== null) {
    if (m.index > lastIdx) out += escapeHtml(text.slice(lastIdx, m.index));
    if (m[1].startsWith('![')) {
      const alt = escapeHtml(m[2] || '');
      const rawSrc = (m[3] || '').trim();
      const assetMatch = rawSrc.match(/^(?:\.\.\/|\.\/)?_assets\/([a-zA-Z0-9._-]+)$/);
      const resolved = assetMatch ? assetDataMap.get(assetMatch[1]) : rawSrc;
      if (resolved && /^(data:image\/|https?:\/\/|\/)/.test(resolved)) {
        out += `<img src="${escapeHtml(resolved)}" alt="${alt}" />`;
      }
    } else if (m[4]) {
      const label = escapeHtml((m[5] || m[4]).trim());
      out += `<span class="wikilink">${label}</span>`;
    } else if (m[6] && m[7]) {
      const href = m[7].trim();
      if (/^(https?:\/\/|mailto:|\/|#)/.test(href)) {
        out += `<a href="${escapeHtml(href)}">${escapeHtml(m[6])}</a>`;
      } else {
        out += escapeHtml(m[6]);
      }
    } else if (m[8]) {
      out += `<code>${escapeHtml(m[8])}</code>`;
    } else if (m[9]) {
      out += `<strong>${escapeHtml(m[9])}</strong>`;
    } else if (m[10]) {
      out += `<em>${escapeHtml(m[10])}</em>`;
    }
    lastIdx = pattern.lastIndex;
  }
  if (lastIdx < text.length) out += escapeHtml(text.slice(lastIdx));
  return out;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function isTableSep(line: string): boolean {
  const t = line.trim();
  if (!t.includes('|') || !t.includes('-')) return false;
  const cells = splitTableRow(t);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

async function markdownToPrintableHtml(
  markdown: string,
  assetDataMap: Map<string, string>,
): Promise<string> {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const htmlParts: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim().toLowerCase();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const snippet = codeLines.join('\n');

      if (lang === 'mermaid' && snippet.trim()) {
        try {
          const mod = await import('mermaid');
          const mermaid = mod.default;
          mermaid.initialize({ startOnLoad: false, theme: 'default', securityLevel: 'strict' });
          const res = await mermaid.render(`print-mmd-${i}-${Date.now().toString(36)}`, snippet.trim());
          htmlParts.push(`<div class="mermaid-print">${res.svg}</div>`);
          continue;
        } catch {
          // 降级为源码块
        }
      }

      htmlParts.push(`<pre><code>${escapeHtml(snippet)}</code></pre>`);
      continue;
    }

    if (trimmed.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const ths = headers.map((h) => `<th>${renderInlineHtml(h, assetDataMap)}</th>`).join('');
      const trs = rows
        .map(
          (r) =>
            `<tr>${headers
              .map((_, idx) => `<td>${renderInlineHtml(r[idx] ?? '', assetDataMap)}</td>`)
              .join('')}</tr>`,
        )
        .join('');
      htmlParts.push(`<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`);
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      htmlParts.push('<hr />');
      i += 1;
      continue;
    }

    const hm = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (hm) {
      const lvl = Math.min(4, hm[1].length);
      htmlParts.push(`<h${lvl}>${renderInlineHtml(hm[2], assetDataMap)}</h${lvl}>`);
      i += 1;
      continue;
    }

    const im = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (im) {
      const rawSrc = im[2].trim();
      const assetMatch = rawSrc.match(/^(?:\.\.\/|\.\/)?_assets\/([a-zA-Z0-9._-]+)$/);
      const resolved = assetMatch ? assetDataMap.get(assetMatch[1]) : rawSrc;
      if (resolved && /^(data:image\/|https?:\/\/|\/)/.test(resolved)) {
        const cap = im[1] ? `<figcaption>${escapeHtml(im[1])}</figcaption>` : '';
        htmlParts.push(
          `<figure><img src="${escapeHtml(resolved)}" alt="${escapeHtml(im[1])}" />${cap}</figure>`,
        );
      }
      i += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      htmlParts.push(`<blockquote>${renderInlineHtml(qLines.join(' '), assetDataMap)}</blockquote>`);
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i += 1;
      }
      const lis = items
        .map((it) => {
          const tm = it.match(/^\[([ xX])\]\s+(.+)$/);
          if (tm) {
            const done = tm[1].toLowerCase() === 'x';
            return `<li class="task ${done ? 'done' : ''}">${done ? '☑' : '☐'} ${renderInlineHtml(tm[2], assetDataMap)}</li>`;
          }
          return `<li>${renderInlineHtml(it, assetDataMap)}</li>`;
        })
        .join('');
      htmlParts.push(`<ul>${lis}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      const lis = items.map((it) => `<li>${renderInlineHtml(it, assetDataMap)}</li>`).join('');
      htmlParts.push(`<ol>${lis}</ol>`);
      continue;
    }

    const pLines: string[] = [];
    // 首行无条件收入，避免无法识别的行（如 #标签、#####）导致死循环
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      (pLines.length === 0 ||
      !lines[i].trim().startsWith('```') &&
      !/^#{1,6}\s+\S/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,})$/.test(lines[i].trim()) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])))
    ) {
      pLines.push(lines[i].trim());
      i += 1;
    }
    htmlParts.push(`<p>${renderInlineHtml(pLines.join(' '), assetDataMap)}</p>`);
  }

  return htmlParts.join('\n');
}

/** 将单篇笔记或汇总报告渲染为清爽打印排版并唤起浏览器 PDF 导出（内嵌本地图片与 Mermaid 图表，0 上云） */
/** 手机/平板（触屏小屏）判定：这些设备上隐藏 iframe 打印不可靠，改为新标签页打印 */
function isMobilePrintEnv(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return (coarse && window.innerWidth < 1024) || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
}

/**
 * 必须在点击事件中「同步」调用（任何 await 之前），否则会被浏览器拦截弹窗。
 * 手机端返回新打开的标签页，桌面端返回 null（继续使用隐藏 iframe 打印）。
 */
export function openMobilePrintWindow(): Window | null {
  if (!isMobilePrintEnv()) return null;
  const win = window.open('', '_blank');
  if (win) {
    win.document.write(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>正在生成…</title><p style="font-family:system-ui;padding:24px;color:#475569">正在生成打印版本…</p>',
    );
  }
  return win;
}

export async function exportMarkdownToPrintPdf(opts: {
  title: string;
  subtitle?: string;
  markdown: string;
  /** 由 openMobilePrintWindow() 预先打开的标签页（手机端） */
  targetWindow?: Window | null;
}): Promise<void> {
  const assetNames = extractAssetFileNamesFromMarkdown(opts.markdown);
  const assetDataMap = new Map<string, string>();
  for (const name of assetNames) {
    const rec = await getAssetFromIdb(name);
    if (rec) {
      assetDataMap.set(name, bytesToDataUrl(rec.bytes, rec.mimeType));
    }
  }

  const bodyHtml = await markdownToPrintableHtml(opts.markdown, assetDataMap);
  const docHtml = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(opts.title)}</title>
<style>
  @page { size: A4; margin: 16mm 15mm; }
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    color: #0f172a; background: #ffffff; line-height: 1.7; font-size: 13.5px; margin: 0; padding: 0;
  }
  header { border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 18px; }
  header h1 { margin: 0; font-size: 22px; font-weight: 700; color: #0f172a; }
  header .meta { margin-top: 6px; font-size: 11.5px; color: #475569; }
  h1 { font-size: 19px; margin: 18px 0 8px; }
  h2 { font-size: 16px; margin: 16px 0 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
  h3 { font-size: 14.5px; margin: 14px 0 6px; color: #1e293b; }
  h4 { font-size: 13.5px; margin: 12px 0 4px; }
  p { margin: 8px 0; }
  ul, ol { margin: 8px 0 10px; padding-left: 22px; }
  li { margin: 4px 0; }
  li.task { list-style: none; margin-left: -18px; }
  li.task.done { color: #64748b; text-decoration: line-through; }
  blockquote { margin: 10px 0; padding: 8px 14px; border-left: 3px solid #6366f1; background: #f8fafc; color: #334155; }
  code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; background: #f1f5f9; padding: 1px 5px; border-radius: 4px; color: #0f172a; }
  pre { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; overflow-x: auto; font-size: 11.5px; line-height: 1.55; page-break-inside: avoid; }
  pre code { background: transparent; padding: 0; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 12px; page-break-inside: avoid; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 9px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; }
  figure { margin: 12px 0; text-align: center; page-break-inside: avoid; }
  img { max-width: 100%; max-height: 360px; border-radius: 8px; border: 1px solid #e2e8f0; object-fit: contain; }
  figcaption { margin-top: 4px; font-size: 11px; color: #64748b; }
  .wikilink { display: inline-block; padding: 0 5px; border-radius: 4px; background: #eef2ff; color: #3730a3; font-weight: 500; }
  .mermaid-print { margin: 12px 0; text-align: center; page-break-inside: avoid; }
  .mermaid-print svg { max-width: 100%; height: auto; }
  hr { border: none; border-top: 1px solid #e2e8f0; margin: 16px 0; }
  footer { margin-top: 26px; padding-top: 8px; border-top: 1px solid #e2e8f0; font-size: 10.5px; color: #94a3b8; display: flex; justify-content: space-between; }
</style>
</head>
<body>
  <header>
    <h1>${escapeHtml(opts.title)}</h1>
    ${opts.subtitle ? `<div class="meta">${escapeHtml(opts.subtitle)}</div>` : ''}
  </header>
  <main>${bodyHtml}</main>
  <footer>
    <span>StoplessLab Local Project Vault</span>
    <span>导出时间：${new Date().toLocaleString()}</span>
  </footer>
</body>
</html>`;

  if (opts.targetWindow && !opts.targetWindow.closed) {
    // 手机端：在新标签页中展示打印版，自动唤起系统打印 / 存为 PDF，并保留手动按钮
    const mobileHtml = docHtml
      .replace(
        '</head>',
        '<meta name="viewport" content="width=device-width,initial-scale=1"><style>.print-bar{position:sticky;top:0;display:flex;gap:8px;justify-content:flex-end;padding:10px 0;background:#fff}.print-bar button{font-size:16px;padding:8px 14px;border-radius:10px;border:1px solid #cbd5e1;background:#eef2ff;color:#3730a3}@media print{.print-bar{display:none}}</style></head>',
      )
      .replace(
        '<body>',
        '<body><div class="print-bar"><button onclick="window.print()">打印 / 存为 PDF</button><button onclick="window.close()">关闭</button></div>',
      )
      .replace('</body>', '<script>setTimeout(function(){window.print()},600)</script></body>');
    const tdoc = opts.targetWindow.document;
    tdoc.open();
    tdoc.write(mobileHtml);
    tdoc.close();
    return;
  }

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    iframe.remove();
    throw new Error('无法初始化打印视图');
  }
  doc.open();
  doc.write(docHtml);
  doc.close();

  await new Promise<void>((resolve) => {
    window.setTimeout(() => {
      const win = iframe.contentWindow;
      let done = false;
      const cleanup = () => {
        if (done) return;
        done = true;
        iframe.remove();
        resolve();
      };
      // 打印对话框关闭后再移除 iframe（原先固定 800ms 删除会导致部分浏览器打印空白或取消）
      win?.addEventListener('afterprint', () => window.setTimeout(cleanup, 100));
      win?.focus();
      win?.print();
      window.setTimeout(cleanup, 60_000);
    }, 260);
  });
}

/** 导出单篇笔记 + 其引用的本地图片为离线 ZIP（解压即看图） */
export async function exportSingleNoteZip(note: VaultNote, projectName: string): Promise<{
  fileName: string;
  assetCount: number;
}> {
  const safeBase = sanitizeFsName(`${note.date}-${note.title}`, 'note');
  const assetNames = extractAssetFileNamesFromMarkdown(note.content);
  const normalizedMd = note.content.replace(/\(\.\.\/_assets\//g, '(./_assets/');
  const header = `# ${note.title}\n\n> 项目：${projectName} · 日期：${note.date}${note.tags.length ? ` · 标签：${note.tags.map((t) => `#${t}`).join(' ')}` : ''}\n\n`;

  const entries: ZipEntryInput[] = [
    { path: `${safeBase}.md`, data: `${header}${normalizedMd}`, modifiedAt: new Date(note.updatedAt) },
  ];

  let assetCount = 0;
  for (const name of assetNames) {
    const rec = await getAssetFromIdb(name);
    if (rec) {
      entries.push({ path: `_assets/${rec.fileName}`, data: rec.bytes });
      assetCount += 1;
    }
  }

  const blob = buildZipBlob(entries);
  const zipName = `${safeBase}.zip`;
  triggerBlobDownload(blob, zipName);
  return { fileName: zipName, assetCount };
}

/** 导出汇总 Markdown 报告 + 所含本地图片为离线 ZIP */
export async function exportSummaryWithAssetsZip(
  fileName: string,
  markdown: string,
): Promise<{ zipName: string; assetCount: number }> {
  const safeBase = sanitizeFsName(fileName.replace(/\.md$/i, ''), 'summary');
  const assetNames = extractAssetFileNamesFromMarkdown(markdown);
  const normalizedMd = markdown.replace(/\(\.\.\/_assets\//g, '(./_assets/');

  const entries: ZipEntryInput[] = [{ path: `${safeBase}.md`, data: normalizedMd }];
  let assetCount = 0;
  for (const name of assetNames) {
    const rec = await getAssetFromIdb(name);
    if (rec) {
      entries.push({ path: `_assets/${rec.fileName}`, data: rec.bytes });
      assetCount += 1;
    }
  }

  const zipName = `${safeBase}.zip`;
  triggerBlobDownload(buildZipBlob(entries), zipName);
  return { zipName, assetCount };
}

/** 导出整套本地知识库（项目目录 + .md + _assets 图片 + 元数据）为 Obsidian 兼容离线 ZIP */
export async function exportFullVaultZip(state: VaultState): Promise<{
  zipName: string;
  noteCount: number;
  assetCount: number;
}> {
  const projById = new Map(state.projects.map((p) => [p.id, p]));
  const entries: ZipEntryInput[] = [];

  entries.push({
    path: '_vault-meta.json',
    data: JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        projects: state.projects,
        templates: state.templates ?? [],
      },
      null,
      2,
    ),
  });

  const usedAssets = new Set<string>();
  for (const note of state.notes) {
    const proj = projById.get(note.projectId);
    const folder = sanitizeFsName(proj?.folderName || proj?.name || 'notes', 'notes');
    const fname = note.fileName || buildNoteFileName(note);
    entries.push({
      path: `${folder}/${fname}`,
      data: serializeNoteMarkdown(note),
      modifiedAt: new Date(note.updatedAt),
    });
    for (const a of extractAssetFileNamesFromMarkdown(note.content)) {
      usedAssets.add(a);
    }
  }

  const allAssets = await listAssetsFromIdb();
  let assetCount = 0;
  for (const asset of allAssets) {
    if (usedAssets.has(asset.fileName)) {
      entries.push({
        path: `_assets/${asset.fileName}`,
        data: asset.bytes,
        modifiedAt: new Date(asset.createdAt),
      });
      assetCount += 1;
    }
  }

  const zipName = `stopless-vault-offline-${new Date().toISOString().slice(0, 10)}.zip`;
  triggerBlobDownload(buildZipBlob(entries), zipName);
  return { zipName, noteCount: state.notes.length, assetCount };
}
