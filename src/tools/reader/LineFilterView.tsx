/**
 * 「只显示匹配行」结果视图：虚拟滚动，十万行也只渲染可见部分；点击行号跳回原文
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { FilteredLine } from './fileEngine';

const ROW = 22;

interface LineFilterViewProps {
  lines: FilteredLine[];
  /** 用于在行内高亮命中片段（反选模式下不高亮） */
  highlight: RegExp | null;
  fontSize: number;
  onPick: (lineNo: number) => void;
  className?: string;
}

/** 按日志级别给整行上色（流式视图与过滤结果共用） */
export function logLevelClass(text: string): string {
  if (/\b(?:FATAL|ERROR|CRITICAL|EXCEPTION)\b|\b[A-Z]\w*Exception\b/.test(text)) return 'text-rose-300';
  if (/\bWARN(?:ING)?\b/.test(text)) return 'text-amber-200';
  if (/\b(?:DEBUG|TRACE)\b/.test(text)) return 'text-slate-500';
  return 'text-slate-200';
}

function renderWithHighlight(text: string, re: RegExp | null): React.ReactNode {
  if (!re || !text) return text || ' ';
  re.lastIndex = 0;
  const m = re.exec(text);
  if (!m || m[0].length === 0) return text;
  return (
    <>
      {text.slice(0, m.index)}
      <mark className="rounded-sm bg-amber-300/35 text-amber-50">{m[0]}</mark>
      {text.slice(m.index + m[0].length)}
    </>
  );
}

export const LineFilterView: React.FC<LineFilterViewProps> = ({ lines, highlight, fontSize, onPick, className }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(480);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight || 480));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const digits = useMemo(() => String(lines.length ? lines[lines.length - 1].lineNo : 1).length, [lines]);
  const first = Math.max(0, Math.floor(scrollTop / ROW) - 10);
  const last = Math.min(lines.length, Math.ceil((scrollTop + height) / ROW) + 10);

  return (
    <div
      ref={scrollRef}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      className={`overflow-auto ${className ?? ''}`}
    >
      <div style={{ height: Math.max(lines.length * ROW, ROW), position: 'relative', minWidth: 'max-content' }}>
        {lines.slice(first, last).map((ln, i) => (
          <button
            key={ln.lineNo}
            type="button"
            onClick={() => onPick(ln.lineNo)}
            title="跳到原文这一行"
            style={{ top: (first + i) * ROW, height: ROW, lineHeight: `${ROW}px`, fontSize }}
            className="absolute left-0 right-0 flex w-full items-center px-3 text-left font-mono-tabular hover:bg-sky-500/12 cursor-pointer"
          >
            <span
              style={{ width: `${digits + 1}ch` }}
              className="mr-3 shrink-0 select-none text-right text-[11px] text-sky-300/70"
            >
              {ln.lineNo}
            </span>
            <span className={`whitespace-pre ${logLevelClass(ln.text)}`}>{renderWithHighlight(ln.text, highlight)}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
