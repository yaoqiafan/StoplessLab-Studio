import React, { useState } from 'react';
import { Check, CheckCircle2, Copy, Square, SquareCheck } from 'lucide-react';
import type { LabNoteItem } from '../data/notes';
import { useLocale } from '../i18n/LocaleContext';

function sanitizeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('mailto:')
  ) {
    return trimmed;
  }
  return null;
}

function resolveImgUrl(
  raw: string,
  resolveImageSrc?: (rawSrc: string) => string | null,
): string | null {
  if (resolveImageSrc) {
    const custom = resolveImageSrc(raw.trim());
    if (custom && (custom.startsWith('blob:') || custom.startsWith('data:image/'))) {
      return custom;
    }
  }
  return sanitizeHref(raw);
}

/** 将行内 Markdown（加粗、斜体、行内代码、链接、图片）安全解析为 React 节点 */
function renderInline(
  text: string,
  keyPrefix: string,
  resolveImageSrc?: (rawSrc: string) => string | null,
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern =
    /(!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const key = `${keyPrefix}-${tokenIdx++}`;
    if (match[1].startsWith('![')) {
      const alt = match[2];
      const src = resolveImgUrl(match[3], resolveImageSrc);
      if (src) {
        nodes.push(
          <img
            key={key}
            src={src}
            alt={alt}
            loading="lazy"
            className="my-3 max-h-[420px] w-auto rounded-2xl border border-white/12 object-contain shadow-[0_12px_36px_rgba(0,0,0,0.45)]"
          />,
        );
      }
    } else if (match[4] && match[5]) {
      const href = sanitizeHref(match[5]);
      if (href) {
        const external = href.startsWith('http');
        nodes.push(
          <a
            key={key}
            href={href}
            target={external ? '_blank' : undefined}
            rel={external ? 'noreferrer noopener' : undefined}
            className="text-sky-300 underline decoration-sky-400/40 underline-offset-4 hover:text-sky-200 transition-colors"
          >
            {match[4]}
          </a>,
        );
      } else {
        nodes.push(match[4]);
      }
    } else if (match[6]) {
      nodes.push(
        <code
          key={key}
          className="font-mono-tabular rounded-md border border-white/10 bg-white/[0.07] px-1.5 py-0.5 text-[12px] text-sky-200"
        >
          {match[6]}
        </code>,
      );
    } else if (match[7]) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {match[7]}
        </strong>,
      );
    } else if (match[8]) {
      nodes.push(
        <em key={key} className="italic text-indigo-100">
          {match[8]}
        </em>,
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

interface MarkdownRendererProps {
  markdown: string;
  onCopyCode?: () => void;
  resolveImageSrc?: (rawSrc: string) => string | null;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  markdown,
  onCopyCode,
  resolveImageSrc,
}) => {
  const { pick } = useLocale();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  const copySnippet = (id: string, code: string) => {
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(code);
    setCopiedId(id);
    onCopyCode?.();
    window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block ```lang
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim() || 'code';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const snippet = codeLines.join('\n');
      const cid = `code-${blockKey++}`;
      blocks.push(
        <div key={cid} className="overflow-hidden rounded-2xl border border-white/12 bg-[#04060d]">
          <div className="flex items-center justify-between border-b border-white/8 bg-white/[0.03] px-4 py-2 text-[11px] text-slate-400">
            <span className="font-mono-tabular uppercase">{lang}</span>
            <button
              type="button"
              onClick={() => copySnippet(cid, snippet)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-white/10 cursor-pointer"
            >
              {copiedId === cid ? (
                <>
                  <Check className="h-3 w-3 text-emerald-300" />
                  <span className="text-emerald-200">{pick('已复制', 'Copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>{pick('复制代码', 'Copy')}</span>
                </>
              )}
            </button>
          </div>
          <pre className="overflow-x-auto p-4 text-xs leading-relaxed text-sky-100/95 font-mono-tabular">
            <code>{snippet}</code>
          </pre>
        </div>,
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${blockKey++}`} className="border-white/10 my-4" />);
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const key = `h-${blockKey++}`;
      const cls =
        level === 1
          ? 'text-xl sm:text-2xl font-bold text-white pt-2'
          : level === 2
            ? 'text-lg sm:text-xl font-bold text-white pt-2'
            : 'text-base font-semibold text-indigo-100 pt-1';
      blocks.push(
        <h4 key={key} className={cls}>
          {renderInline(text, key)}
        </h4>,
      );
      i += 1;
      continue;
    }

    // Standalone image line
    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imgMatch) {
      const src = resolveImgUrl(imgMatch[2], resolveImageSrc);
      const key = `img-${blockKey++}`;
      if (src) {
        blocks.push(
          <figure key={key} className="my-2">
            <img
              src={src}
              alt={imgMatch[1]}
              loading="lazy"
              className="max-h-[460px] w-full rounded-2xl border border-white/12 bg-black/30 object-contain"
            />
            {imgMatch[1] && (
              <figcaption className="mt-1.5 text-center text-[11px] text-slate-500">
                {imgMatch[1]}
              </figcaption>
            )}
          </figure>,
        );
      }
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      const key = `q-${blockKey++}`;
      blocks.push(
        <blockquote
          key={key}
          className="rounded-r-xl border-l-2 border-indigo-400/70 bg-indigo-500/[0.08] px-4 py-3 text-sm leading-relaxed text-indigo-100/90"
        >
          {renderInline(quoteLines.join(' '), key)}
        </blockquote>,
      );
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i += 1;
      }
      const key = `ul-${blockKey++}`;
      blocks.push(
        <ul key={key} className="space-y-2 rounded-2xl border border-white/8 bg-white/[0.03] p-4">
          {items.map((item, idx) => {
            const taskMatch = item.match(/^\[([ xX])\]\s+(.+)$/);
            if (taskMatch) {
              const isDone = taskMatch[1].toLowerCase() === 'x';
              return (
                <li
                  key={`${key}-${idx}`}
                  className="flex items-start gap-2.5 text-xs sm:text-sm"
                >
                  {isDone ? (
                    <SquareCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <Square className="mt-0.5 h-4 w-4 shrink-0 text-sky-300/80" />
                  )}
                  <span className={isDone ? 'line-through text-slate-500' : 'text-slate-100'}>
                    {renderInline(taskMatch[2], `${key}-${idx}`)}
                  </span>
                </li>
              );
            }
            return (
              <li
                key={`${key}-${idx}`}
                className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-200"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{renderInline(item, `${key}-${idx}`)}</span>
              </li>
            );
          })}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      const key = `ol-${blockKey++}`;
      blocks.push(
        <ol
          key={key}
          className="list-decimal space-y-1.5 rounded-2xl border border-white/8 bg-white/[0.03] py-3.5 pl-8 pr-4 text-xs sm:text-sm text-slate-200"
        >
          {items.map((item, idx) => (
            <li key={`${key}-${idx}`}>{renderInline(item, `${key}-${idx}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph (collect consecutive text lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    const key = `p-${blockKey++}`;
    blocks.push(
      <p key={key} className="text-sm leading-relaxed text-slate-300">
        {renderInline(paraLines.join(' '), key, resolveImageSrc)}
      </p>,
    );
  }

  return <div className="space-y-4">{blocks}</div>;
};

/** 将早期结构化 sections 笔记自动转换为 Markdown 文本，方便在后台编辑器直接修改 */
export function noteToMarkdown(note: LabNoteItem, lang: 'zh' | 'en' = 'zh'): string {
  if (lang === 'en' && note.contentMdEn) return note.contentMdEn;
  if (note.contentMd) return note.contentMd;
  if (!note.sections || note.sections.length === 0) return '';

  return note.sections
    .map((sec) => {
      const parts: string[] = [];
      const h = lang === 'en' ? sec.headingEn || sec.heading : sec.heading;
      if (h) parts.push(`## ${h}`);
      const ps = lang === 'en' ? sec.paragraphsEn || sec.paragraphs : sec.paragraphs;
      if (ps?.length) parts.push(ps.join('\n\n'));
      const bs = lang === 'en' ? sec.bulletsEn || sec.bullets : sec.bullets;
      if (bs?.length) parts.push(bs.map((b) => `- ${b}`).join('\n'));
      if (sec.code?.snippet) {
        parts.push(`\`\`\`${sec.code.lang || ''}\n${sec.code.snippet}\n\`\`\``);
      }
      return parts.join('\n\n');
    })
    .join('\n\n');
}
