/**
 * 编辑器语言按扩展名懒加载（每种语言单独分包，只在打开对应文件时下载）
 * 另含一个日志高亮：时间戳、ERROR / WARN / INFO / DEBUG 级别、数字、字符串
 */
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { Tag } from '@lezer/highlight';

import type { LanguageKey } from './languageMeta';

export type { LanguageKey } from './languageMeta';

// ---------------------------------------------------------------------------
// 日志高亮
// ---------------------------------------------------------------------------

// 注意：不能用 error / tag / type 等名字，StreamLanguage 内置表会把 'error' 映射成 invalid，覆盖自定义颜色
const logTags = {
  logError: Tag.define(),
  logWarn: Tag.define(),
  logInfo: Tag.define(),
  logDebug: Tag.define(),
  logTime: Tag.define(),
  logNum: Tag.define(),
  logStr: Tag.define(),
};

const logLanguage = StreamLanguage.define<null>({
  name: 'log',
  token(stream) {
    if (stream.match(/^\d{4}[-/]\d{2}[-/]\d{2}[ T]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?/)) return 'logTime';
    if (stream.match(/^\d{2}:\d{2}:\d{2}(?:[.,]\d+)?/)) return 'logTime';
    if (stream.match(/^(?:FATAL|ERROR|ERR|CRITICAL|EXCEPTION|FAIL(?:ED|URE)?|[A-Z]\w*Exception)\b/)) return 'logError';
    if (stream.match(/^(?:WARN(?:ING)?)\b/)) return 'logWarn';
    if (stream.match(/^(?:INFO|NOTICE)\b/)) return 'logInfo';
    if (stream.match(/^(?:DEBUG|TRACE|VERBOSE)\b/)) return 'logDebug';
    if (stream.match(/^"(?:[^"\\]|\\.)*"/)) return 'logStr';
    if (stream.match(/^0x[0-9a-fA-F]+\b/) || stream.match(/^-?\d+(?:\.\d+)?\b/)) return 'logNum';
    if (!stream.match(/^[A-Za-z_][\w.]*/)) stream.next();
    return null;
  },
  tokenTable: logTags,
});

const logHighlight = HighlightStyle.define([
  { tag: logTags.logError, color: '#fb7185', fontWeight: '700' },
  { tag: logTags.logWarn, color: '#fbbf24', fontWeight: '600' },
  { tag: logTags.logInfo, color: '#38bdf8' },
  { tag: logTags.logDebug, color: '#64748b' },
  { tag: logTags.logTime, color: '#94a3b8' },
  { tag: logTags.logNum, color: '#f0abfc' },
  { tag: logTags.logStr, color: '#86efac' },
]);

const cache = new Map<LanguageKey, Promise<Extension>>();

export function loadLanguage(key: LanguageKey): Promise<Extension> {
  const hit = cache.get(key);
  if (hit) return hit;
  const p = (async (): Promise<Extension> => {
    switch (key) {
      case 'log':
        return [logLanguage, syntaxHighlighting(logHighlight)];
      case 'javascript':
      case 'typescript':
      case 'jsx':
      case 'tsx': {
        const m = await import('@codemirror/lang-javascript');
        return m.javascript({
          typescript: key === 'typescript' || key === 'tsx',
          jsx: key === 'jsx' || key === 'tsx',
        });
      }
      case 'json':
        return (await import('@codemirror/lang-json')).json();
      case 'markdown':
        return (await import('@codemirror/lang-markdown')).markdown();
      case 'xml':
        return (await import('@codemirror/lang-xml')).xml();
      case 'html':
        return (await import('@codemirror/lang-html')).html();
      case 'css':
        return (await import('@codemirror/lang-css')).css();
      case 'sql':
        return (await import('@codemirror/lang-sql')).sql();
      case 'python':
        return (await import('@codemirror/lang-python')).python();
      case 'cpp':
        return (await import('@codemirror/lang-cpp')).cpp();
      case 'java':
        return (await import('@codemirror/lang-java')).java();
      case 'yaml':
        return (await import('@codemirror/lang-yaml')).yaml();
      case 'csharp':
        return StreamLanguage.define((await import('@codemirror/legacy-modes/mode/clike')).csharp);
      case 'go':
        return StreamLanguage.define((await import('@codemirror/legacy-modes/mode/go')).go);
      case 'rust':
        return StreamLanguage.define((await import('@codemirror/legacy-modes/mode/rust')).rust);
      case 'toml':
        return StreamLanguage.define((await import('@codemirror/legacy-modes/mode/toml')).toml);
      case 'shell':
        return StreamLanguage.define((await import('@codemirror/legacy-modes/mode/shell')).shell);
      case 'powershell':
        return StreamLanguage.define((await import('@codemirror/legacy-modes/mode/powershell')).powerShell);
      case 'properties':
        return StreamLanguage.define((await import('@codemirror/legacy-modes/mode/properties')).properties);
      default:
        return [];
    }
  })().catch(() => [] as Extension);
  cache.set(key, p);
  return p;
}
