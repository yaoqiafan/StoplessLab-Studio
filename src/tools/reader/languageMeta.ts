/**
 * 语言元数据（扩展名 → 语言、显示名），不依赖 CodeMirror，可在主包里随意引用
 */
import { getExtension } from './fileEngine';

export type LanguageKey =
  | 'plain'
  | 'log'
  | 'javascript'
  | 'typescript'
  | 'jsx'
  | 'tsx'
  | 'json'
  | 'markdown'
  | 'xml'
  | 'html'
  | 'css'
  | 'sql'
  | 'python'
  | 'cpp'
  | 'java'
  | 'csharp'
  | 'yaml'
  | 'go'
  | 'rust'
  | 'toml'
  | 'shell'
  | 'powershell'
  | 'properties';

const EXT_MAP: Record<string, LanguageKey> = {
  log: 'log',
  out: 'log',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  json: 'json',
  jsonc: 'json',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  xml: 'xml',
  xaml: 'xml',
  svg: 'xml',
  csproj: 'xml',
  props: 'xml',
  targets: 'xml',
  resx: 'xml',
  config: 'xml',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'css',
  less: 'css',
  sql: 'sql',
  py: 'python',
  c: 'cpp',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  h: 'cpp',
  hpp: 'cpp',
  java: 'java',
  cs: 'csharp',
  yaml: 'yaml',
  yml: 'yaml',
  go: 'go',
  rs: 'rust',
  toml: 'toml',
  sh: 'shell',
  bash: 'shell',
  ps1: 'powershell',
  psm1: 'powershell',
  ini: 'properties',
  conf: 'properties',
  cfg: 'properties',
  properties: 'properties',
  env: 'properties',
};

export const LANGUAGE_LABEL: Record<LanguageKey, string> = {
  plain: 'Plain Text',
  log: 'Log',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  jsx: 'JSX',
  tsx: 'TSX',
  json: 'JSON',
  markdown: 'Markdown',
  xml: 'XML',
  html: 'HTML',
  css: 'CSS',
  sql: 'SQL',
  python: 'Python',
  cpp: 'C / C++',
  java: 'Java',
  csharp: 'C#',
  yaml: 'YAML',
  go: 'Go',
  rust: 'Rust',
  toml: 'TOML',
  shell: 'Shell',
  powershell: 'PowerShell',
  properties: 'INI / Properties',
};

export function languageKeyFor(filename: string): LanguageKey {
  return EXT_MAP[getExtension(filename)] ?? 'plain';
}
