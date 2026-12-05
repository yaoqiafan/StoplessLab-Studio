/**
 * 无损双向转换桥：标准 Markdown (.md) <-> Tiptap/ProseMirror 富文本文档模型
 * - 完整保留本地图片相对路径 (../_assets/xxx.webp -> data-vault-src)
 * - 完整保留待办复选框 (- [ ] / - [x])、GFM 表格、代码块、Mermaid 块与 [[双链]]
 */

export interface EditorJsonMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface EditorJsonNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: EditorJsonMark[];
  content?: EditorJsonNode[];
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeHref(raw: string): string | null {
  const t = raw.trim();
  if (
    t.startsWith('https://') ||
    t.startsWith('http://') ||
    t.startsWith('/') ||
    t.startsWith('#') ||
    t.startsWith('mailto:')
  ) {
    return t;
  }
  return null;
}

function isVaultAssetPath(raw: string): boolean {
  return /^(?:\.\.\/|\.\/)?_assets\/[a-zA-Z0-9._-]+$/.test(raw.trim());
}

function renderInlineToHtml(
  text: string,
  resolveImageSrc?: (rawSrc: string) => string | null,
): string {
  const pattern =
    /(!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|~~([^~]+)~~|\*([^*]+)\*)/g;
  let lastIndex = 0;
  let out = '';
  let m: RegExpExecArray | null;

  while ((m = pattern.exec(text)) !== null) {
    if (m.index > lastIndex) {
      out += escapeHtml(text.slice(lastIndex, m.index));
    }
    if (m[1].startsWith('![')) {
      const alt = escapeHtml(m[2] || '');
      const rawSrc = (m[3] || '').trim();
      const resolved = resolveImageSrc ? resolveImageSrc(rawSrc) : null;
      const safeSrc = resolved || sanitizeHref(rawSrc) || '';
      const vaultAttr = isVaultAssetPath(rawSrc)
        ? ` data-vault-src="${escapeHtml(rawSrc)}"`
        : '';
      out += `<img src="${escapeHtml(safeSrc)}" alt="${alt}"${vaultAttr} />`;
    } else if (m[4] && m[5]) {
      const href = sanitizeHref(m[5]);
      if (href) {
        out += `<a href="${escapeHtml(href)}">${escapeHtml(m[4])}</a>`;
      } else {
        out += escapeHtml(m[4]);
      }
    } else if (m[6]) {
      out += `<code>${escapeHtml(m[6])}</code>`;
    } else if (m[7]) {
      out += `<strong>${escapeHtml(m[7])}</strong>`;
    } else if (m[8]) {
      out += `<s>${escapeHtml(m[8])}</s>`;
    } else if (m[9]) {
      out += `<em>${escapeHtml(m[9])}</em>`;
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    out += escapeHtml(text.slice(lastIndex));
  }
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

function isTaskLine(trimmed: string): RegExpMatchArray | null {
  return trimmed.match(/^[-*+]\s+\[([ xX])\]\s+(.*)$/);
}

/** 将标准 Markdown 转换为 Tiptap 富文本编辑器 HTML（支持表格、待办清单、代码块、Mermaid 与本地 _assets 图片） */
export function markdownToEditorHtml(
  markdown: string,
  resolveImageSrc?: (rawSrc: string) => string | null,
): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const parts: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // 围栏代码块 ```lang
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
      parts.push(`<pre><code${cls}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    // GFM 表格
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const headerHtml = headers
        .map((h) => `<th><p>${renderInlineToHtml(h, resolveImageSrc)}</p></th>`)
        .join('');
      const bodyHtml = rows
        .map(
          (r) =>
            `<tr>${headers
              .map((_, idx) => `<td><p>${renderInlineToHtml(r[idx] ?? '', resolveImageSrc)}</p></td>`)
              .join('')}</tr>`,
        )
        .join('');
      parts.push(`<table><tbody><tr>${headerHtml}</tr>${bodyHtml}</tbody></table>`);
      continue;
    }

    // 分割线
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      parts.push('<hr />');
      i += 1;
      continue;
    }

    // 标题
    const hm = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      const lvl = Math.min(4, hm[1].length);
      parts.push(`<h${lvl}>${renderInlineToHtml(hm[2], resolveImageSrc)}</h${lvl}>`);
      i += 1;
      continue;
    }

    // 独占一行图片 ![alt](src)
    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imgMatch) {
      const alt = escapeHtml(imgMatch[1] || '');
      const rawSrc = imgMatch[2].trim();
      const resolved = resolveImageSrc ? resolveImageSrc(rawSrc) : null;
      const safeSrc = resolved || sanitizeHref(rawSrc) || '';
      const vaultAttr = isVaultAssetPath(rawSrc)
        ? ` data-vault-src="${escapeHtml(rawSrc)}"`
        : '';
      parts.push(`<img src="${escapeHtml(safeSrc)}" alt="${alt}"${vaultAttr} />`);
      i += 1;
      continue;
    }

    // 引用块
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      const qHtml = qLines
        .map((ql) => `<p>${renderInlineToHtml(ql, resolveImageSrc)}</p>`)
        .join('');
      parts.push(`<blockquote>${qHtml}</blockquote>`);
      continue;
    }

    // 待办清单 - [ ] / - [x]
    if (isTaskLine(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const tm = isTaskLine(lines[i].trim());
        if (!tm) break;
        const checked = tm[1].toLowerCase() === 'x' ? 'true' : 'false';
        items.push(
          `<li data-type="taskItem" data-checked="${checked}"><p>${renderInlineToHtml(tm[2], resolveImageSrc)}</p></li>`,
        );
        i += 1;
      }
      parts.push(`<ul data-type="taskList">${items.join('')}</ul>`);
      continue;
    }

    // 普通无序列表
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (
        i < lines.length &&
        /^[-*+]\s+/.test(lines[i].trim()) &&
        !isTaskLine(lines[i].trim())
      ) {
        const txt = lines[i].trim().replace(/^[-*+]\s+/, '');
        items.push(`<li><p>${renderInlineToHtml(txt, resolveImageSrc)}</p></li>`);
        i += 1;
      }
      parts.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // 有序列表
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const txt = lines[i].trim().replace(/^\d+\.\s+/, '');
        items.push(`<li><p>${renderInlineToHtml(txt, resolveImageSrc)}</p></li>`);
        i += 1;
      }
      parts.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // 段落
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,})$/.test(lines[i].trim()) &&
      !/^!\[([^\]]*)\]\(([^)]+)\)$/.test(lines[i].trim()) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))
    ) {
      pLines.push(lines[i].trim());
      i += 1;
    }
    parts.push(`<p>${renderInlineToHtml(pLines.join(' '), resolveImageSrc)}</p>`);
  }

  return parts.length > 0 ? parts.join('') : '<p></p>';
}

// ---- Tiptap JSON -> 标准 Markdown 序列化器 ----

function serializeInlineNodes(nodes: EditorJsonNode[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';
  let out = '';

  for (const node of nodes) {
    if (node.type === 'hardBreak') {
      out += '\n';
      continue;
    }
    if (node.type === 'image') {
      const alt = String(node.attrs?.alt ?? '');
      const vaultSrc = String(node.attrs?.vaultSrc ?? '').trim();
      const src = vaultSrc || String(node.attrs?.src ?? '').trim();
      if (src) out += `![${alt}](${src})`;
      continue;
    }
    if (node.type === 'text') {
      let text = node.text ?? '';
      const marks = node.marks ?? [];
      const hasCode = marks.some((m) => m.type === 'code');
      if (hasCode) {
        text = `\`${text.replace(/`/g, '\\`')}\``;
      } else {
        for (const mark of marks) {
          if (mark.type === 'bold') text = `**${text}**`;
          else if (mark.type === 'italic') text = `*${text}*`;
          else if (mark.type === 'strike') text = `~~${text}~~`;
          else if (mark.type === 'link') {
            const href = String(mark.attrs?.href ?? '').trim();
            if (href) text = `[${text}](${href})`;
          }
        }
      }
      out += text;
    }
  }
  return out;
}

function serializeCellContent(cell: EditorJsonNode): string {
  const blocks = cell.content ?? [];
  const pieces = blocks
    .map((b) => serializeInlineNodes(b.content).trim())
    .filter(Boolean);
  return pieces.join(' ').replace(/\|/g, '\\|');
}

function serializeTableNode(table: EditorJsonNode): string {
  const rows = table.content ?? [];
  if (rows.length === 0) return '';

  const matrix = rows.map((row) =>
    (row.content ?? []).map((cell) => serializeCellContent(cell)),
  );
  const colCount = Math.max(1, ...matrix.map((r) => r.length));
  const padRow = (r: string[]) => {
    const cells = Array.from({ length: colCount }, (_, idx) => r[idx] || ' ');
    return `| ${cells.join(' | ')} |`;
  };

  const header = padRow(matrix[0] ?? []);
  const sep = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const body = matrix.slice(1).map(padRow);
  return [header, sep, ...body].join('\n');
}

function serializeListItemText(item: EditorJsonNode): string {
  const children = item.content ?? [];
  const lines: string[] = [];
  for (const child of children) {
    if (child.type === 'paragraph') {
      lines.push(serializeInlineNodes(child.content));
    } else if (child.type === 'image') {
      const alt = String(child.attrs?.alt ?? '');
      const src = String(child.attrs?.vaultSrc ?? child.attrs?.src ?? '').trim();
      if (src) lines.push(`![${alt}](${src})`);
    } else {
      lines.push(serializeBlockNode(child));
    }
  }
  return lines.join(' ').trim();
}

function serializeBlockNode(node: EditorJsonNode): string {
  switch (node.type) {
    case 'heading': {
      const lvl = Math.min(4, Math.max(1, Number(node.attrs?.level ?? 2)));
      return `${'#'.repeat(lvl)} ${serializeInlineNodes(node.content).trim()}`;
    }
    case 'paragraph': {
      return serializeInlineNodes(node.content);
    }
    case 'image': {
      const alt = String(node.attrs?.alt ?? '');
      const vaultSrc = String(node.attrs?.vaultSrc ?? '').trim();
      const src = vaultSrc || String(node.attrs?.src ?? '').trim();
      return src ? `![${alt}](${src})` : '';
    }
    case 'horizontalRule': {
      return '---';
    }
    case 'blockquote': {
      const inner = (node.content ?? [])
        .map((child) => serializeBlockNode(child))
        .filter(Boolean)
        .join('\n');
      return inner
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
    }
    case 'codeBlock': {
      const lang = String(node.attrs?.language ?? '').trim();
      const raw = (node.content ?? []).map((n) => n.text ?? '').join('');
      return `\`\`\`${lang}\n${raw}\n\`\`\``;
    }
    case 'taskList': {
      return (node.content ?? [])
        .map((item) => {
          const checked = Boolean(item.attrs?.checked);
          const text = serializeListItemText(item);
          return `- [${checked ? 'x' : ' '}] ${text}`;
        })
        .join('\n');
    }
    case 'bulletList': {
      return (node.content ?? [])
        .map((item) => `- ${serializeListItemText(item)}`)
        .join('\n');
    }
    case 'orderedList': {
      const start = Number(node.attrs?.start ?? 1);
      return (node.content ?? [])
        .map((item, idx) => `${start + idx}. ${serializeListItemText(item)}`)
        .join('\n');
    }
    case 'table': {
      return serializeTableNode(node);
    }
    default: {
      if (node.content) {
        return node.content.map(serializeBlockNode).filter(Boolean).join('\n\n');
      }
      return '';
    }
  }
}

export function tiptapJsonToMarkdown(doc: EditorJsonNode): string {
  const blocks = (doc.content ?? []).map(serializeBlockNode);
  // 去掉首尾完全空行，保持干净的双换行段落间距
  const cleaned: string[] = [];
  for (const b of blocks) {
    if (b === '' && (cleaned.length === 0 || cleaned[cleaned.length - 1] === '')) continue;
    cleaned.push(b);
  }
  while (cleaned.length > 0 && cleaned[cleaned.length - 1] === '') cleaned.pop();
  return cleaned.join('\n\n');
}
