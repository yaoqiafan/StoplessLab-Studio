import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyCaseOp, applyLineOp, CASE_OP_MENU, LINE_OP_MENU } from '../../src/tools/reader/lineOps.ts';

test('every menu entry is handled', () => {
  for (const item of LINE_OP_MENU) assert.ok(Array.isArray(applyLineOp(['b', 'a'], item.id)), item.id);
  for (const item of CASE_OP_MENU) assert.equal(typeof applyCaseOp('ab', item.id), 'string', item.id);
});

test('sorting: natural order, length, reverse', () => {
  assert.deepEqual(applyLineOp(['file10', 'file2', 'file1'], 'sortNatural'), ['file1', 'file2', 'file10']);
  assert.deepEqual(applyLineOp(['ccc', 'a', 'bb'], 'sortLength'), ['a', 'bb', 'ccc']);
  assert.deepEqual(applyLineOp(['a', 'b', 'c'], 'reverse'), ['c', 'b', 'a']);
  assert.deepEqual(applyLineOp(['b', 'a', 'c'], 'sortDesc'), ['c', 'b', 'a']);
});

test('sorting does not mutate the input', () => {
  const lines = ['b', 'a'];
  applyLineOp(lines, 'sortAsc');
  assert.deepEqual(lines, ['b', 'a']);
});

test('dedupe keeps the first occurrence; removeEmpty drops whitespace-only lines', () => {
  assert.deepEqual(applyLineOp(['x', 'y', 'x', 'z', 'y'], 'dedupe'), ['x', 'y', 'z']);
  assert.deepEqual(applyLineOp(['a', '', '  \t', 'b'], 'removeEmpty'), ['a', 'b']);
});

test('trim handles tabs and full-width spaces', () => {
  assert.deepEqual(applyLineOp(['a \t　', '　 b'], 'trimTrailing'), ['a', '　 b']);
  assert.deepEqual(applyLineOp(['a \t　', '　 b'], 'trimLeading'), ['a \t　', 'b']);
});

test('join merges into one line and skips empty lines', () => {
  assert.deepEqual(applyLineOp(['first  ', '  second', '', 'third'], 'join'), ['first second third']);
});

test('case conversions', () => {
  assert.equal(applyCaseOp('hello wORLD', 'upper'), 'HELLO WORLD');
  assert.equal(applyCaseOp('Hello', 'lower'), 'hello');
  assert.equal(applyCaseOp("it's a NEW day-trip", 'title'), "It's A New Day-Trip");
  assert.equal(applyCaseOp('AbC 中文', 'invert'), 'aBc 中文');
});
