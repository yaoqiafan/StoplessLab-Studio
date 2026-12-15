import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findMatchingFileIndex, isSameOpenedFile } from '../../src/tools/reader/tabDedup.ts';

const meta = (name: string, size = 10, lastModified = 1000) => ({ name, size, lastModified });
// 模拟 Chromium 的 FileSystemFileHandle：同一个 path 视为同一个文件
const handle = (name: string, path: string) =>
  ({
    kind: 'file',
    name,
    path,
    isSameEntry: async (other: { path?: string }) => other.path === path,
  }) as never;

test('falls back to name + size + mtime without handles', async () => {
  assert.equal(await isSameOpenedFile({ file: meta('a.txt') }, { file: meta('a.txt') }), true);
  assert.equal(await isSameOpenedFile({ file: meta('a.txt') }, { file: meta('a.txt', 11) }), false);
  assert.equal(await isSameOpenedFile({ file: meta('a.txt') }, { file: meta('b.txt') }), false);
});

test('unknown modification time never matches', async () => {
  assert.equal(await isSameOpenedFile({ file: meta('a.txt', 10, 0) }, { file: meta('a.txt', 10, 0) }), false);
  assert.equal(await isSameOpenedFile({ file: null }, { file: null }), false);
});

test('same name in different folders is not merged when handles can tell', async () => {
  const a = { file: meta('notes.md'), handle: handle('notes.md', '/x/notes.md') };
  const b = { file: meta('notes.md'), handle: handle('notes.md', '/y/notes.md') };
  const c = { file: meta('notes.md'), handle: handle('notes.md', '/x/notes.md') };
  assert.equal(await isSameOpenedFile(a, b), false);
  assert.equal(await isSameOpenedFile(a, c), true);
});

test('a throwing isSameEntry counts as different files', async () => {
  const bad = { kind: 'file', name: 'a', isSameEntry: async () => { throw new Error('gone'); } } as never;
  assert.equal(await isSameOpenedFile({ handle: bad }, { handle: handle('a', '/a') }), false);
});

test('findMatchingFileIndex returns the first match or -1', async () => {
  const list = [{ file: meta('a') }, { file: meta('b') }, { file: meta('b') }];
  assert.equal(await findMatchingFileIndex(list, { file: meta('b') }), 1);
  assert.equal(await findMatchingFileIndex(list, { file: meta('z') }), -1);
});
