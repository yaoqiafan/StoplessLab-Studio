/**
 * 行操作 / 大小写转换（Notepad++「编辑 → 行操作 / 转换大小写」）
 * 纯函数，不依赖编辑器，便于测试
 */

export type LineOpId =
  | 'sortAsc'
  | 'sortDesc'
  | 'sortNatural'
  | 'sortLength'
  | 'reverse'
  | 'dedupe'
  | 'removeEmpty'
  | 'trimTrailing'
  | 'trimLeading'
  | 'join';

export type CaseOpId = 'upper' | 'lower' | 'title' | 'invert';

const collator = new Intl.Collator('zh-Hans-CN', { sensitivity: 'variant' });
const naturalCollator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' });

/** 对一组行执行行操作，返回新的行数组 */
export function applyLineOp(lines: string[], op: LineOpId): string[] {
  switch (op) {
    case 'sortAsc':
      return [...lines].sort(collator.compare);
    case 'sortDesc':
      return [...lines].sort((a, b) => collator.compare(b, a));
    case 'sortNatural':
      // file2 < file10、1.5 < 10
      return [...lines].sort(naturalCollator.compare);
    case 'sortLength':
      return [...lines].sort((a, b) => a.length - b.length || collator.compare(a, b));
    case 'reverse':
      return [...lines].reverse();
    case 'dedupe': {
      const seen = new Set<string>();
      return lines.filter((l) => (seen.has(l) ? false : (seen.add(l), true)));
    }
    case 'removeEmpty':
      return lines.filter((l) => l.trim() !== '');
    case 'trimTrailing':
      return lines.map((l) => l.replace(/[ \t　]+$/, ''));
    case 'trimLeading':
      return lines.map((l) => l.replace(/^[ \t　]+/, ''));
    case 'join':
      return [
        lines
          .map((l, i) => (i === 0 ? l.replace(/[ \t]+$/, '') : l.trim()))
          .filter((l, i) => i === 0 || l !== '')
          .join(' '),
      ];
    default:
      return lines;
  }
}

export function applyCaseOp(text: string, op: CaseOpId): string {
  switch (op) {
    case 'upper':
      return text.toUpperCase();
    case 'lower':
      return text.toLowerCase();
    case 'title':
      return text.toLowerCase().replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, pre: string, ch: string) => pre + ch.toUpperCase());
    case 'invert':
      return Array.from(text)
        .map((c) => {
          const up = c.toUpperCase();
          return c === up ? c.toLowerCase() : up;
        })
        .join('');
    default:
      return text;
  }
}

export interface LineOpMenuItem {
  id: LineOpId;
  zh: string;
  en: string;
}

export const LINE_OP_MENU: LineOpMenuItem[] = [
  { id: 'sortAsc', zh: '升序排序（拼音 / 字母）', en: 'Sort ascending' },
  { id: 'sortDesc', zh: '降序排序', en: 'Sort descending' },
  { id: 'sortNatural', zh: '自然排序（file2 < file10）', en: 'Natural sort' },
  { id: 'sortLength', zh: '按长度排序', en: 'Sort by length' },
  { id: 'reverse', zh: '倒序排列', en: 'Reverse lines' },
  { id: 'dedupe', zh: '删除重复行（保留首次）', en: 'Remove duplicates' },
  { id: 'removeEmpty', zh: '删除空行（含只有空白的行）', en: 'Remove empty lines' },
  { id: 'trimTrailing', zh: '删除行尾空白', en: 'Trim trailing space' },
  { id: 'trimLeading', zh: '删除行首空白', en: 'Trim leading space' },
  { id: 'join', zh: '合并为一行', en: 'Join lines' },
];

export const CASE_OP_MENU: Array<{ id: CaseOpId; zh: string; en: string; keys?: string }> = [
  { id: 'upper', zh: '转为大写', en: 'UPPERCASE', keys: 'Ctrl+Shift+U' },
  { id: 'lower', zh: '转为小写', en: 'lowercase', keys: 'Ctrl+U' },
  { id: 'title', zh: '首字母大写', en: 'Title Case' },
  { id: 'invert', zh: '大小写互换', en: 'iNVERT cASE' },
];
