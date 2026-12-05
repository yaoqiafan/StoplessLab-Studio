import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  RotateCcw,
  Square,
  SquareCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { LabNoteItem } from '../data/notes';
import { useLocale } from '../i18n/LocaleContext';
import { MermaidDiagram } from './MermaidDiagram';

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

interface InlineOptions {
  resolveImageSrc?: (rawSrc: string) => string | null;
  onWikiLinkClick?: (targetTitle: string) => void;
  onImageClick?: (src: string, alt: string) => void;
}

/** 将行内 Markdown（加粗、斜体、行内代码、双链 [[...]]、链接、图片）安全解析为 React 节点 */
function renderInline(text: string, keyPrefix: string, opts: InlineOptions = {}): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern =
    /(!\[([^\]]*)\]\(([^)]+)\)|\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]|\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;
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
      const src = resolveImgUrl(match[3], opts.resolveImageSrc);
      if (src) {
        nodes.push(
          <img
            key={key}
            src={src}
            alt={alt}
            loading="lazy"
            onClick={() => opts.onImageClick?.(src, alt)}
            title={alt || undefined}
            className="my-3 max-h-[420px] w-auto cursor-zoom-in rounded-2xl border border-white/12 object-contain shadow-[0_12px_36px_rgba(0,0,0,0.45)] transition-transform hover:border-sky-400/40"
          />,
        );
      }
    } else if (match[4]) {
      const target = match[4].trim();
      const label = (match[5] || target).trim();
      if (opts.onWikiLinkClick) {
        nodes.push(
          <button
            key={key}
            type="button"
            onClick={() => opts.onWikiLinkClick?.(target)}
            className="mx-0.5 inline-flex items-center gap-0.5 rounded-md border border-indigo-400/35 bg-indigo-500/15 px-1.5 py-0.5 text-[12px] font-medium text-indigo-200 hover:border-sky-300/60 hover:bg-sky-500/20 hover:text-white cursor-pointer transition-colors align-baseline"
          >
            <span>{label}</span>
            <ArrowUpRight className="h-3 w-3 shrink-0 opacity-75" />
          </button>,
        );
      } else {
        nodes.push(
          <span
            key={key}
            className="mx-0.5 inline-flex items-center rounded-md border border-indigo-400/25 bg-indigo-500/10 px-1.5 py-0.5 text-[12px] text-indigo-200"
          >
            {label}
          </span>,
        );
      }
    } else if (match[6] && match[7]) {
      const href = sanitizeHref(match[7]);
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
            {match[6]}
          </a>,
        );
      } else {
        nodes.push(match[6]);
      }
    } else if (match[8]) {
      nodes.push(
        <code
          key={key}
          className="font-mono-tabular rounded-md border border-white/10 bg-white/[0.07] px-1.5 py-0.5 text-[12px] text-sky-200"
        >
          {match[8]}
        </code>,
      );
    } else if (match[9]) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {match[9]}
        </strong>,
      );
    } else if (match[10]) {
      nodes.push(
        <em key={key} className="italic text-indigo-100">
          {match[10]}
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

function splitTableRow(line: string): string[] {
  const cleaned = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return cleaned.split('|').map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function parseTableAlignments(sepLine: string): Array<'left' | 'center' | 'right'> {
  return splitTableRow(sepLine).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

interface MarkdownRendererProps {
  markdown: string;
  onCopyCode?: () => void;
  resolveImageSrc?: (rawSrc: string) => string | null;
  onWikiLinkClick?: (targetTitle: string) => void;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  markdown,
  onCopyCode,
  resolveImageSrc,
  onWikiLinkClick,
}) => {
  const { pick } = useLocale();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setLightbox(null);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)));
      } else if (e.key === '0') {
        setZoom(1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [lightbox]);

  const openLightbox = (src: string, alt: string) => {
    setZoom(1);
    setLightbox({ src, alt });
  };

  const inlineOpts: InlineOptions = {
    resolveImageSrc,
    onWikiLinkClick,
    onImageClick: openLightbox,
  };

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

    // Fenced code block ```lang (special support for ```mermaid diagrams)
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

      if (lang.toLowerCase() === 'mermaid') {
        blocks.push(<MermaidDiagram key={cid} code={snippet} onCopy={onCopyCode} />);
        continue;
      }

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

    // GFM Markdown Table (header row + separator row + body rows)
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(trimmed);
      const alignments = parseTableAlignments(lines[i + 1]);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        bodyRows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const key = `tbl-${blockKey++}`;
      const alignClass = (colIdx: number) => {
        const a = alignments[colIdx] ?? 'left';
        return a === 'center' ? 'text-center' : a === 'right' ? 'text-right' : 'text-left';
      };
      blocks.push(
        <div
          key={key}
          className="overflow-x-auto rounded-2xl border border-white/12 bg-white/[0.02]"
        >
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/12 bg-white/[0.05] text-slate-200">
                {headers.map((h, colIdx) => (
                  <th
                    key={`${key}-h-${colIdx}`}
                    className={`px-3 py-2.5 font-semibold whitespace-nowrap ${alignClass(colIdx)}`}
                  >
                    {renderInline(h, `${key}-h-${colIdx}`, inlineOpts)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8 text-slate-300">
              {bodyRows.map((row, rIdx) => (
                <tr key={`${key}-r-${rIdx}`} className="hover:bg-white/[0.03] transition-colors">
                  {headers.map((_, colIdx) => (
                    <td
                      key={`${key}-r-${rIdx}-c-${colIdx}`}
                      className={`px-3 py-2 align-top font-mono-tabular ${alignClass(colIdx)}`}
                    >
                      {renderInline(row[colIdx] ?? '', `${key}-r-${rIdx}-c-${colIdx}`, inlineOpts)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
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
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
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
          {renderInline(text, key, inlineOpts)}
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
          <figure key={key} className="group my-2">
            <div className="relative overflow-hidden rounded-2xl border border-white/12 bg-black/30">
              <img
                src={src}
                alt={imgMatch[1]}
                loading="lazy"
                onClick={() => openLightbox(src, imgMatch[1])}
                className="max-h-[460px] w-full cursor-zoom-in object-contain transition-transform duration-200 group-hover:scale-[1.01]"
              />
              <button
                type="button"
                onClick={() => openLightbox(src, imgMatch[1])}
                aria-label={pick('全屏放大查看图片', 'Zoom image')}
                className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/65 px-2.5 py-1 text-[10px] text-slate-200 opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100 cursor-pointer"
              >
                <ZoomIn className="h-3 w-3 text-sky-300" />
                <span>{pick('放大', 'Zoom')}</span>
              </button>
            </div>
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
          {renderInline(quoteLines.join(' '), key, inlineOpts)}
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
                    {renderInline(taskMatch[2], `${key}-${idx}`, inlineOpts)}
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
                <span>{renderInline(item, `${key}-${idx}`, inlineOpts)}</span>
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
            <li key={`${key}-${idx}`}>{renderInline(item, `${key}-${idx}`, inlineOpts)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph (collect consecutive text lines)
    const paraLines: string[] = [];
    // 首行无条件收入，避免无法识别的行（如 #标签、#####）导致死循环
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      (paraLines.length === 0 ||
      !lines[i].trim().startsWith('```') &&
      !/^#{1,6}\s+\S/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,})$/.test(lines[i].trim()) &&
      !(
        lines[i].includes('|') &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      ))
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    const key = `p-${blockKey++}`;
    blocks.push(
      <p key={key} className="text-sm leading-relaxed text-slate-300">
        {renderInline(paraLines.join(' '), key, inlineOpts)}
      </p>,
    );
  }

  return (
    <>
      <div className="space-y-4">{blocks}</div>

      {/* 全屏图片灯箱（点击任意 Markdown 图片放大查看细节） */}
      {lightbox &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={lightbox.alt || pick('图片全屏预览', 'Image preview')}
            onClick={() => setLightbox(null)}
            className="fixed inset-0 z-[200] flex flex-col bg-black/90 backdrop-blur-md"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center justify-between gap-2 border-b border-white/10 bg-black/60 px-4 py-3 text-xs text-slate-200"
            >
              <span className="truncate font-medium text-white">
                {lightbox.alt || pick('图片预览', 'Image Preview')}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
                  title={pick('缩小 (-)', 'Zoom out')}
                  className="rounded-lg border border-white/15 bg-white/8 p-1.5 hover:bg-white/15 cursor-pointer"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="font-mono-tabular w-12 text-center text-[11px] text-sky-200">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
                  title={pick('放大 (+)', 'Zoom in')}
                  className="rounded-lg border border-white/15 bg-white/8 p-1.5 hover:bg-white/15 cursor-pointer"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  title={pick('重置 100%', 'Reset zoom')}
                  className="rounded-lg border border-white/15 bg-white/8 p-1.5 hover:bg-white/15 cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  aria-label={pick('关闭图片预览', 'Close lightbox')}
                  className="ml-1 rounded-lg border border-white/15 bg-white/10 p-1.5 text-white hover:bg-rose-500/30 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto p-4 sm:p-8">
              <img
                src={lightbox.src}
                alt={lightbox.alt}
                onClick={(e) => {
                  e.stopPropagation();
                  setZoom((z) => (z >= 2 ? 1 : +(z + 0.5).toFixed(2)));
                }}
                style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
                className="max-h-[82vh] max-w-[92vw] cursor-pointer rounded-xl object-contain shadow-[0_24px_80px_rgba(0,0,0,0.8)] transition-transform duration-150"
              />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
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
