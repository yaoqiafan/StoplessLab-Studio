/**
 * 双向转换桥：标准 Markdown (.md) <-> Tiptap/ProseMirror 富文本文档模型
 * - 保留本地图片相对路径 (../_assets/xxx.webp) 及任意原始图片/链接地址
 * - 保留待办复选框、嵌套列表、有序列表起始序号、段内换行、GFM 表格、代码块、Mermaid 与 [[双链]]
 * - 提供 normalizeMarkdownForCompare：文档模式用它校验「解析 -> 序列化」是否无损，
 *   一旦发现会改变原文语义的内容，编辑器自动转为只读，绝不回写损坏后的 Markdown。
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

/** 仅拦截可执行脚本类协议；相对路径（note.md、images/a.png）等原样保留 */
function isDangerousUrl(raw: string): boolean {
  const t = raw.trim().toLowerCase().replace(/\s+/g, '');
  return t.startsWith('javascript:') || t.startsWith('vbscript:') || t.startsWith('data:text');
}

/** 编辑器中可直接显示的图片地址（相对路径图片在浏览器里无法解析时留空，但原始路径保存在 data-vault-src 中） */
function displayableImageSrc(raw: string): string {
  const t = raw.trim();
  if (/^(https?:\/\/|\/|data:image\/|blob:)/i.test(t)) return t;
  return '';
}

const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const HR_RE = /^(-{3,}|\*{3,}|_{3,})$/;
const LIST_RE = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;
const IMAGE_LINE_RE = /^!\[([^\]]*)\]\(([^)]+)\)$/;
const FENCE_RE = /^(`{3,}|~{3,})(.*)$/;

function indentWidth(line: string): number {
  const m = line.match(/^[ \t]*/);
  if (!m) return 0;
  let w = 0;
  for (const ch of m[0]) w += ch === '\t' ? 4 : 1;
  return w;
}

function isHeadingLine(trimmed: string): boolean {
  return HEADING_RE.test(trimmed);
}

function renderImageHtml(
  alt: string,
  rawSrc: string,
  resolveImageSrc?: (rawSrc: string) => string | null,
): string {
  const src = rawSrc.trim();
  const resolved = resolveImageSrc ? resolveImageSrc(src) : null;
  const shown = resolved || displayableImageSrc(src);
  return `<img src="${escapeHtml(shown)}" alt="${escapeHtml(alt)}" data-vault-src="${escapeHtml(src)}" />`;
}

function renderInlineToHtml(
  text: string,
  resolveImageSrc?: (rawSrc: string) => string | null,
): string {
  const pattern =
    /(!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|~~([^~]+)~~|\*([^*]+)\*)/g;
  let lastIndex = 0;
  let out = '';
  let m: RegExpExecArray | null;

  while ((m = pattern.exec(text)) !== null) {
    if (m.index > lastIndex) {
      out += escapeHtml(text.slice(lastIndex, m.index));
    }
    if (m[1].startsWith('![')) {
      out += renderImageHtml(m[2] || '', m[3] || '', resolveImageSrc);
    } else if (m[4] !== undefined && m[5] !== undefined) {
      const href = m[5].trim();
      if (!isDangerousUrl(href)) {
        out += `<a href="${escapeHtml(href)}">${escapeHtml(m[4])}</a>`;
      } else {
        out += escapeHtml(m[0]);
      }
    } else if (m[6] !== undefined) {
      out += `<code>${escapeHtml(m[6])}</code>`;
    } else if (m[7] !== undefined) {
      out += `<strong><em>${escapeHtml(m[7])}</em></strong>`;
    } else if (m[8] !== undefined) {
      out += `<strong>${escapeHtml(m[8])}</strong>`;
    } else if (m[9] !== undefined) {
      out += `<s>${escapeHtml(m[9])}</s>`;
    } else if (m[10] !== undefined) {
      out += `<em>${escapeHtml(m[10])}</em>`;
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    out += escapeHtml(text.slice(lastIndex));
  }
  return out;
}

/** 按未转义的 | 拆分表格行，并还原单元格内的 \| */
function splitTableRow(line: string): string[] {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  const cells: string[] = [];
  let curr = '';
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '\\' && t[i + 1] === '|') {
      curr += '|';
      i += 1;
    } else if (ch === '|') {
      cells.push(curr.trim());
      curr = '';
    } else {
      curr += ch;
    }
  }
  cells.push(curr.trim());
  return cells;
}

function isTableSep(line: string): boolean {
  const t = line.trim();
  if (!t.includes('|') || !t.includes('-')) return false;
  const cells = splitTableRow(t);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

type ListKind = 'task' | 'bullet' | 'ordered';

interface ParsedListItem {
  kind: ListKind;
  checked: boolean;
  text: string;
  num: number;
  childrenHtml: string;
}

/** 该行是否开启了独立块（代码围栏、标题、引用、分割线、独占图片、表格） */
function isBlockStartLine(lines: string[], i: number): boolean {
  const t = lines[i].trim();
  return (
    FENCE_RE.test(t) ||
    isHeadingLine(t) ||
    t.startsWith('>') ||
    HR_RE.test(t) ||
    IMAGE_LINE_RE.test(t) ||
    (t.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))
  );
}

function renderMultilineInline(
  text: string,
  resolveImageSrc?: (rawSrc: string) => string | null,
): string {
  return text
    .split('\n')
    .map((l) => renderInlineToHtml(l, resolveImageSrc))
    .join('<br>');
}

function classifyListLine(line: string): { indent: number; kind: ListKind; checked: boolean; text: string; num: number } | null {
  const m = line.match(LIST_RE);
  if (!m) return null;
  const marker = m[2];
  const rest = m[3];
  const indent = indentWidth(line);
  if (/^\d+\.$/.test(marker)) {
    return { indent, kind: 'ordered', checked: false, text: rest, num: parseInt(marker, 10) };
  }
  const task = rest.match(/^\[([ xX])\]\s+(.*)$/);
  if (task) {
    return { indent, kind: 'task', checked: task[1].toLowerCase() === 'x', text: task[2], num: 0 };
  }
  return { indent, kind: 'bullet', checked: false, text: rest, num: 0 };
}

/** 解析一段（可嵌套的）列表，遇到空行或非列表行结束 */
function parseListBlock(
  lines: string[],
  start: number,
  resolveImageSrc?: (rawSrc: string) => string | null,
): { html: string; next: number } {
  const baseIndent = indentWidth(lines[start]);
  let i = start;
  let html = '';
  let currentKind: ListKind | null = null;
  let items: ParsedListItem[] = [];

  const flush = () => {
    if (!currentKind || items.length === 0) return;
    if (currentKind === 'task') {
      html += `<ul data-type="taskList">${items
        .map(
          (it) =>
            `<li data-type="taskItem" data-checked="${it.checked ? 'true' : 'false'}"><p>${renderMultilineInline(it.text, resolveImageSrc)}</p>${it.childrenHtml}</li>`,
        )
        .join('')}</ul>`;
    } else {
      const tag = currentKind === 'ordered' ? 'ol' : 'ul';
      const startAttr =
        currentKind === 'ordered' && items[0].num !== 1 ? ` start="${items[0].num}"` : '';
      html += `<${tag}${startAttr}>${items
        .map((it) => `<li><p>${renderMultilineInline(it.text, resolveImageSrc)}</p>${it.childrenHtml}</li>`)
        .join('')}</${tag}>`;
    }
    items = [];
  };

  while (i < lines.length) {
    const info = classifyListLine(lines[i]);
    if (!info) {
      // 缩进的续行（列表项下一行缩进书写的文字）属于上一列表项的同一段落，以段内换行保留
      const raw = lines[i];
      const t = raw.trim();
      const last = items[items.length - 1];
      if (
        t &&
        last &&
        !last.childrenHtml &&
        indentWidth(raw) > baseIndent &&
        !isBlockStartLine(lines, i)
      ) {
        last.text += `\n${t}`;
        i += 1;
        continue;
      }
      break;
    }
    if (info.indent < baseIndent) break;
    if (info.indent > baseIndent && items.length > 0) {
      const nested = parseListBlock(lines, i, resolveImageSrc);
      items[items.length - 1].childrenHtml += nested.html;
      i = nested.next;
      continue;
    }
    if (info.kind !== currentKind) {
      flush();
      currentKind = info.kind;
    }
    items.push({ ...info, childrenHtml: '' });
    i += 1;
  }
  flush();
  return { html, next: i };
}

/** 将标准 Markdown 转换为 Tiptap 富文本编辑器 HTML */
export function markdownToEditorHtml(
  markdown: string,
  resolveImageSrc?: (rawSrc: string) => string | null,
): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const parts: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // 围栏代码块 ```lang / ~~~lang（支持更长的围栏以包含内部 ```）
    const fence = trimmed.match(FENCE_RE);
    if (fence) {
      const fenceChar = fence[1][0];
      const fenceLen = fence[1].length;
      const lang = fence[2].trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const t = lines[i].trim();
        const close = t.match(/^(`{3,}|~{3,})\s*$/);
        if (close && close[1][0] === fenceChar && close[1].length >= fenceLen) break;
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
    if (HR_RE.test(trimmed)) {
      parts.push('<hr />');
      i += 1;
      continue;
    }

    // 标题 H1 - H6
    const hm = trimmed.match(HEADING_RE);
    if (hm) {
      const lvl = hm[1].length;
      parts.push(`<h${lvl}>${renderInlineToHtml(hm[2], resolveImageSrc)}</h${lvl}>`);
      i += 1;
      continue;
    }

    // 独占一行图片 ![alt](src)
    const imgMatch = trimmed.match(IMAGE_LINE_RE);
    if (imgMatch) {
      parts.push(renderImageHtml(imgMatch[1] || '', imgMatch[2], resolveImageSrc));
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

    // 列表（待办 / 无序 / 有序，支持缩进嵌套）
    if (LIST_RE.test(lines[i])) {
      const res = parseListBlock(lines, i, resolveImageSrc);
      parts.push(res.html);
      i = res.next;
      continue;
    }

    // 段落：首行无条件收入，防止无法识别的行（如 #标签）造成死循环；段内换行保留为 <br>
    const pLines: string[] = [lines[i].trim()];
    i += 1;
    while (i < lines.length) {
      const t = lines[i].trim();
      if (
        t === '' ||
        FENCE_RE.test(t) ||
        isHeadingLine(t) ||
        t.startsWith('>') ||
        LIST_RE.test(lines[i]) ||
        HR_RE.test(t) ||
        IMAGE_LINE_RE.test(t) ||
        (t.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))
      ) {
        break;
      }
      pLines.push(t);
      i += 1;
    }
    parts.push(`<p>${pLines.map((l) => renderInlineToHtml(l, resolveImageSrc)).join('<br>')}</p>`);
  }

  return parts.length > 0 ? parts.join('') : '<p></p>';
}

// ---- Tiptap JSON -> 标准 Markdown 序列化器 ----

function imageNodeToMarkdown(node: EditorJsonNode): string {
  const alt = String(node.attrs?.alt ?? '');
  const raw = String(node.attrs?.vaultSrc ?? '').trim();
  const src = raw || String(node.attrs?.src ?? '').trim();
  // blob: 地址仅在当前会话有效，绝不写入 Markdown
  if (!src || src.startsWith('blob:')) return '';
  return `![${alt}](${src})`;
}

function wrapCode(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const longest = runs.reduce((max, r) => Math.max(max, r.length), 0);
  const ticks = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

function serializeInlineNodes(nodes: EditorJsonNode[] | undefined, lineBreak = '\n'): string {
  if (!nodes || nodes.length === 0) return '';
  let out = '';

  for (const node of nodes) {
    if (node.type === 'hardBreak') {
      out += lineBreak;
      continue;
    }
    if (node.type === 'image') {
      out += imageNodeToMarkdown(node);
      continue;
    }
    if (node.type === 'text') {
      let text = node.text ?? '';
      const marks = node.marks ?? [];
      const has = (t: string) => marks.some((m) => m.type === t);
      if (has('code')) {
        text = wrapCode(text);
      } else {
        if (has('bold') && has('italic')) text = `***${text}***`;
        else if (has('bold')) text = `**${text}**`;
        else if (has('italic')) text = `*${text}*`;
        if (has('strike')) text = `~~${text}~~`;
      }
      const link = marks.find((m) => m.type === 'link');
      if (link) {
        const href = String(link.attrs?.href ?? '').trim();
        if (href) text = `[${text}](${href})`;
      }
      out += text;
    }
  }
  return out;
}

function serializeCellContent(cell: EditorJsonNode): string {
  const blocks = cell.content ?? [];
  const pieces = blocks
    .map((b) => serializeInlineNodes(b.content, ' ').trim())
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

function indentBlock(text: string, indent: string): string {
  return text
    .split('\n')
    .map((l) => (l ? indent + l : l))
    .join('\n');
}

function serializeListNode(node: EditorJsonNode): string {
  const kind: ListKind =
    node.type === 'taskList' ? 'task' : node.type === 'orderedList' ? 'ordered' : 'bullet';
  const start = Number(node.attrs?.start ?? 1) || 1;

  return (node.content ?? [])
    .map((item, idx) => {
      let marker = '- ';
      if (kind === 'task') marker = `- [${item.attrs?.checked ? 'x' : ' '}] `;
      else if (kind === 'ordered') marker = `${start + idx}. `;
      const childIndent = ' '.repeat(kind === 'ordered' ? marker.length : 2);

      const children = item.content ?? [];
      let firstLine = '';
      let restBlocks = children;
      if (children[0]?.type === 'paragraph') {
        firstLine = serializeInlineNodes(children[0].content, `\n${childIndent}`);
        restBlocks = children.slice(1);
      }
      const lines = [`${marker}${firstLine}`.trimEnd()];
      for (const child of restBlocks) {
        const serialized = serializeBlockNode(child);
        if (serialized) lines.push(indentBlock(serialized, childIndent));
      }
      return lines.join('\n');
    })
    .join('\n');
}

function serializeBlockNode(node: EditorJsonNode): string {
  switch (node.type) {
    case 'heading': {
      const lvl = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 2)));
      return `${'#'.repeat(lvl)} ${serializeInlineNodes(node.content, ' ').trim()}`;
    }
    case 'paragraph': {
      return serializeInlineNodes(node.content);
    }
    case 'image': {
      return imageNodeToMarkdown(node);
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
      const runs = raw.match(/`{3,}/g) ?? [];
      const longest = runs.reduce((max, r) => Math.max(max, r.length), 0);
      const fence = '`'.repeat(Math.max(3, longest + 1));
      return `${fence}${lang}\n${raw}\n${fence}`;
    }
    case 'taskList':
    case 'bulletList':
    case 'orderedList': {
      return serializeListNode(node);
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
  // 去掉连续空块与首尾空行，保持干净的双换行段落间距
  const cleaned: string[] = [];
  for (const b of blocks) {
    if (b === '' && (cleaned.length === 0 || cleaned[cleaned.length - 1] === '')) continue;
    cleaned.push(b);
  }
  while (cleaned.length > 0 && cleaned[cleaned.length - 1] === '') cleaned.pop();
  return cleaned.join('\n\n');
}

// ---- 无损校验：只忽略纯排版差异（空行、列表符号、缩进宽度、表格对齐空格等） ----

function normalizeTableLine(line: string): string {
  const cells = splitTableRow(line).map((c) => (/^:?-{3,}:?$/.test(c) ? '---' : c));
  while (cells.length > 1 && cells[cells.length - 1] === '') cells.pop();
  return `|${cells.join('|')}|`;
}

export function normalizeMarkdownForCompare(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let fence: { char: string; len: number } | null = null;
  let listStack: number[] = [];
  // 最近一个列表项的层级；紧随其后（无空行）的非列表行属于该项的续行
  let lastListDepth: number | null = null;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    const t = line.trim();

    if (fence) {
      const close = t.match(/^(`{3,}|~{3,})$/);
      if (close && close[1][0] === fence.char && close[1].length >= fence.len) {
        out.push('```');
        fence = null;
      } else {
        out.push(line);
      }
      continue;
    }

    if (!t) {
      listStack = [];
      lastListDepth = null;
      continue;
    }

    const open = t.match(FENCE_RE);
    if (open) {
      fence = { char: open[1][0], len: open[1].length };
      out.push('```' + open[2].trim());
      listStack = [];
      lastListDepth = null;
      continue;
    }

    const li = classifyListLine(line);
    if (li) {
      while (listStack.length > 0 && li.indent < listStack[listStack.length - 1]) listStack.pop();
      if (listStack.length === 0 || li.indent > listStack[listStack.length - 1]) {
        listStack.push(li.indent);
      }
      const depth = listStack.length - 1;
      const marker =
        li.kind === 'task' ? `- [${li.checked ? 'x' : ' '}]` : li.kind === 'ordered' ? '1.' : '-';
      out.push(`${'  '.repeat(depth)}${marker} ${li.text.trim()}`);
      lastListDepth = depth;
      continue;
    }
    if (lastListDepth !== null) {
      if (indentWidth(line) > 0) {
        // 缩进续行：与列表项同属一段，按所属层级规范化
        out.push(`${'  '.repeat(lastListDepth + 1)}${t}`);
        continue;
      }
      // 无缩进的「懒续行」：文档模式无法保留其归属，加标记确保比对不通过 -> 只读保护
      out.push(`[lazy-continuation] ${t}`);
      listStack = [];
      lastListDepth = null;
      continue;
    }
    listStack = [];

    if (HR_RE.test(t)) {
      out.push('---');
      continue;
    }
    const hm = t.match(HEADING_RE);
    if (hm) {
      out.push(`${hm[1]} ${hm[2].trim()}`);
      continue;
    }
    if (t.startsWith('>')) {
      const inner = t.replace(/^>\s?/, '').trim();
      if (inner) out.push(`> ${inner}`);
      continue;
    }
    if (t.includes('|')) {
      out.push(normalizeTableLine(t));
      continue;
    }
    out.push(t);
  }
  if (fence) out.push('```');
  return out.join('\n');
}
