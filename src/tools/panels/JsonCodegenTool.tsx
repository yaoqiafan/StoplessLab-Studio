import React, { useMemo, useState } from 'react';
import { Copy, Minimize2, Sparkles } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import type { ToolPanelProps } from '../types';

type TargetLang = 'formatted' | 'ts' | 'csharp';

const SAMPLE_JSON = `{
  "stationId": "OCR-01",
  "state": "Running",
  "temperature": 24.6,
  "enabled": true,
  "visionPack": {
    "name": "wafer-inspect.vpk",
    "channels": [1, 2, 3, 4]
  }
}`;

function toPascal(key: string): string {
  return key
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('') || 'Field';
}

function generateTypeScript(value: unknown, rootName = 'RootModel'): string {
  const blocks: string[] = [];
  const infer = (val: unknown, name: string): string => {
    if (val === null) return 'null';
    if (Array.isArray(val)) {
      if (val.length === 0) return 'unknown[]';
      return `${infer(val[0], `${name}Item`)}[]`;
    }
    if (typeof val === 'object') {
      const entries = Object.entries(val as Record<string, unknown>);
      const lines = entries.map(([k, v]) => {
        const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : `"${k}"`;
        return `  ${safeKey}: ${infer(v, toPascal(k))};`;
      });
      blocks.push(`export interface ${name} {\n${lines.join('\n')}\n}`);
      return name;
    }
    return typeof val;
  };
  infer(value, rootName);
  return blocks.reverse().join('\n\n');
}

function generateCSharp(value: unknown, rootName = 'RootModel'): string {
  const blocks: string[] = [];
  const infer = (val: unknown, name: string): string => {
    if (val === null) return 'object?';
    if (Array.isArray(val)) {
      if (val.length === 0) return 'List<object>';
      return `List<${infer(val[0], `${name}Item`)}>`;
    }
    if (typeof val === 'object') {
      const entries = Object.entries(val as Record<string, unknown>);
      const lines = entries.map(([k, v]) => {
        const prop = toPascal(k);
        const type = infer(v, prop);
        return `    [JsonPropertyName("${k}")]\n    public ${type} ${prop} { get; init; } = default!;`;
      });
      blocks.push(`public sealed record ${name}\n{\n${lines.join('\n\n')}\n}`);
      return name;
    }
    if (typeof val === 'boolean') return 'bool';
    if (typeof val === 'number') return Number.isInteger(val) ? 'int' : 'double';
    return 'string';
  };
  infer(value, rootName);
  return `using System.Text.Json.Serialization;\n\n${blocks.reverse().join('\n\n')}`;
}

const JsonCodegenTool: React.FC<ToolPanelProps> = ({ onNotify }) => {
  const { pick } = useLocale();
  const [raw, setRaw] = useState(SAMPLE_JSON);
  const [target, setTarget] = useState<TargetLang>('formatted');
  const [mobilePane, setMobilePane] = useState<'input' | 'output'>('input');

  const parsed = useMemo(() => {
    try {
      const obj: unknown = JSON.parse(raw);
      return { ok: true as const, data: obj };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : 'Invalid JSON' };
    }
  }, [raw]);

  const output = useMemo(() => {
    if (!parsed.ok) return '';
    if (target === 'formatted') return JSON.stringify(parsed.data, null, 2);
    if (target === 'ts') return generateTypeScript(parsed.data);
    return generateCSharp(parsed.data);
  }, [parsed, target]);

  const handleMinify = () => {
    if (!parsed.ok) return;
    setRaw(JSON.stringify(parsed.data));
    onNotify(pick('已压缩为单行 JSON', 'Minified JSON'));
  };

  const handleFormatInput = () => {
    if (!parsed.ok) return;
    setRaw(JSON.stringify(parsed.data, null, 2));
    onNotify(pick('已格式化输入 JSON', 'Formatted JSON'));
  };

  const handleCopyOutput = () => {
    if (!output) return;
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(output);
    onNotify(pick('已复制右侧结果到剪贴板', 'Copied output to clipboard'));
  };

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={handleFormatInput}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.06] px-3 py-2 sm:py-1.5 text-xs font-medium text-white hover:bg-white/12 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-sky-300" />
            <span>{pick('美化输入', 'Prettify')}</span>
          </button>
          <button
            type="button"
            onClick={handleMinify}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 sm:py-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span>{pick('压缩一行', 'Minify')}</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 sm:flex sm:items-center rounded-xl border border-white/10 bg-black/45 p-1">
          {[
            { id: 'formatted' as const, label: 'JSON' },
            { id: 'csharp' as const, label: 'C# Record' },
            { id: 'ts' as const, label: 'TypeScript' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setTarget(tab.id);
                setMobilePane('output');
              }}
              className={`rounded-lg px-2.5 py-1.5 sm:py-1 text-xs font-semibold cursor-pointer transition-colors ${
                target === tab.id ? 'bg-indigo-300 text-[#05060B]' : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 手机端输入/输出标签切换，避免双大框竖向长滚 */}
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/35 p-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMobilePane('input')}
          className={`rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
            mobilePane === 'input'
              ? 'bg-white/14 text-white'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          {pick('输入 JSON', 'Input JSON')}
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('output')}
          className={`rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
            mobilePane === 'output'
              ? 'bg-sky-400/20 text-sky-200'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          {target === 'formatted'
            ? pick('格式化结果', 'Formatted')
            : target === 'csharp'
              ? 'C# Record'
              : 'TypeScript'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        <div
          className={`flex-col rounded-2xl border border-white/10 bg-black/50 overflow-hidden ${
            mobilePane === 'output' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="flex items-center justify-between border-b border-white/8 px-3.5 py-2 text-[11px] text-slate-400">
            <span>{pick('输入 JSON', 'Input JSON')}</span>
            <span className={parsed.ok ? 'text-emerald-300' : 'text-rose-400'}>
              {parsed.ok ? pick('✓ 语法正确', '✓ Valid JSON') : pick('✕ 语法错误', '✕ Invalid')}
            </span>
          </div>
          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            spellCheck={false}
            rows={13}
            className="font-mono-tabular w-full flex-1 resize-none bg-transparent p-3.5 text-xs leading-relaxed text-slate-100 outline-none"
          />
        </div>

        <div
          className={`flex-col rounded-2xl border border-white/10 bg-[#050814] overflow-hidden ${
            mobilePane === 'input' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="flex items-center justify-between border-b border-white/8 px-3.5 py-2 text-[11px] text-slate-400">
            <span>
              {target === 'formatted'
                ? pick('格式化输出', 'Formatted JSON')
                : target === 'csharp'
                  ? 'C# (.NET 8 Record)'
                  : 'TypeScript Interface'}
            </span>
            <button
              type="button"
              disabled={!output}
              onClick={handleCopyOutput}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-white/12 cursor-pointer disabled:opacity-40"
            >
              <Copy className="h-3 w-3" />
              <span>{pick('复制', 'Copy')}</span>
            </button>
          </div>
          {parsed.ok ? (
            <pre className="font-mono-tabular flex-1 overflow-auto p-3.5 text-xs leading-relaxed text-sky-100 max-h-[52vh] lg:max-h-[340px]">
              <code>{output}</code>
            </pre>
          ) : (
            <div className="p-4 text-xs text-rose-400 font-mono-tabular">{parsed.error}</div>
          )}
        </div>
      </div>
    </div>
  );
};

export default JsonCodegenTool;
