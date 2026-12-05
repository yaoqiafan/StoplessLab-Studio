import React, { useEffect, useId, useState } from 'react';
import { AlertTriangle, Check, Code2, Copy, Eye, Workflow } from 'lucide-react';
import { useLocale } from '../i18n/LocaleContext';

let mermaidInitialized = false;

async function getMermaid() {
  const mod = await import('mermaid');
  const mermaid = mod.default;
  if (!mermaidInitialized) {
    mermaid.initialize({
      startOnLoad: false,
      theme: 'dark',
      securityLevel: 'strict',
      fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
      themeVariables: {
        darkMode: true,
        background: '#060913',
        primaryColor: '#1e293b',
        primaryTextColor: '#e2e8f0',
        primaryBorderColor: '#38bdf8',
        lineColor: '#818cf8',
        secondaryColor: '#0f172a',
        tertiaryColor: '#111827',
        actorBkg: '#0f172a',
        actorBorder: '#38bdf8',
        actorTextColor: '#f8fafc',
        signalColor: '#7dd3fc',
        signalTextColor: '#e2e8f0',
        labelBoxBkgColor: '#1e1b4b',
        labelTextColor: '#e0e7ff',
      },
    });
    mermaidInitialized = true;
  }
  return mermaid;
}

interface MermaidDiagramProps {
  code: string;
  onCopy?: () => void;
}

export const MermaidDiagram: React.FC<MermaidDiagramProps> = ({ code, onCopy }) => {
  const { pick } = useLocale();
  const rawId = useId();
  const safeId = `mmd-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const trimmed = code.trim();
    if (!trimmed) {
      setSvg('');
      setError(null);
      return;
    }

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const mermaid = await getMermaid();
          const renderId = `${safeId}-${Date.now().toString(36)}`;
          const res = await mermaid.render(renderId, trimmed);
          if (!cancelled) {
            setSvg(res.svg);
            setError(null);
          }
        } catch (err) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : String(err));
          }
        }
      })();
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code, safeId]);

  const handleCopy = () => {
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(code);
    setCopied(true);
    onCopy?.();
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-indigo-400/25 bg-[#050814]">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-indigo-500/[0.06] px-3.5 py-2 text-[11px] text-slate-300">
        <span className="inline-flex items-center gap-1.5 font-mono-tabular text-indigo-200">
          <Workflow className="h-3.5 w-3.5 text-sky-300" />
          <span>MERMAID</span>
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowSource((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/12 cursor-pointer"
          >
            {showSource ? <Eye className="h-3 w-3" /> : <Code2 className="h-3 w-3" />}
            <span>{showSource ? pick('图表', 'Diagram') : pick('源码', 'Source')}</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/12 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-300" />
                <span className="text-emerald-200">{pick('已复制', 'Copied')}</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>{pick('复制', 'Copy')}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {showSource ? (
        <pre className="overflow-x-auto p-4 text-xs leading-relaxed text-sky-100/95 font-mono-tabular">
          <code>{code}</code>
        </pre>
      ) : error ? (
        <div className="space-y-2 p-4">
          <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0">
              <p className="font-semibold">{pick('Mermaid 语法待完善', 'Mermaid syntax incomplete')}</p>
              <p className="mt-0.5 break-all text-[11px] text-amber-200/80">{error}</p>
            </div>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-white/8 bg-black/40 p-3 text-[11px] text-slate-400 font-mono-tabular">
            <code>{code}</code>
          </pre>
        </div>
      ) : svg ? (
        <div
          className="overflow-x-auto p-4 flex justify-center [&>svg]:max-w-full [&>svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="py-8 text-center text-xs text-slate-500">
          {pick('正在渲染 Mermaid 图表...', 'Rendering Mermaid diagram...')}
        </div>
      )}
    </div>
  );
};
