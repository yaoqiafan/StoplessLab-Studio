import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeEditsDuringSync } from '../../src/tools/vault/syncEngine.ts';
import type { VaultNote, VaultState } from '../../src/tools/vault/types.ts';

const note = (id: string, updatedAt: string, content = id): VaultNote => ({
  id,
  projectId: 'p',
  title: id,
  date: '2026-12-01',
  tags: [],
  content,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt,
});
const state = (notes: VaultNote[], extra: Partial<VaultState> = {}): VaultState => ({
  projects: [],
  notes,
  tombstones: [],
  lastSyncBase: {},
  lastSyncedAt: null,
  ...extra,
});

test('no edits during sync: the synced state wins as-is', () => {
  const from = state([note('a', '1')]);
  const synced = state([note('a', '1'), note('r', '2')]);
  assert.equal(mergeEditsDuringSync(from, from, synced), synced);
});

test('a note edited during sync keeps the local edit', () => {
  const a = note('a', '2026-12-01T00:00:00Z');
  const from = state([a]);
  const edited = note('a', '2026-12-02T00:00:00Z', 'local edit');
  const current = state([edited]);
  const synced = state([note('a', '2026-12-01T00:00:00Z', 'remote')], { lastSyncedAt: 'now' });
  const merged = mergeEditsDuringSync(from, current, synced);
  assert.equal(merged.notes.find((n) => n.id === 'a')?.content, 'local edit');
  assert.equal(merged.lastSyncedAt, 'now');
});

test('a note created during sync survives; one deleted during sync stays deleted', () => {
  const a = note('a', '2026-12-01T00:00:00Z');
  const b = note('b', '2026-12-01T00:00:00Z');
  const from = state([a, b]);
  const created = note('c', '2026-12-03T00:00:00Z');
  const current = state([a, created], { tombstones: [{ id: 'b', kind: 'note', deletedAt: 'x' }] });
  const synced = state([a, b]);
  const merged = mergeEditsDuringSync(from, current, synced);
  assert.deepEqual(merged.notes.map((n) => n.id).sort(), ['a', 'c']);
  assert.ok(merged.tombstones.some((t) => t.id === 'b'));
});

test('notes are sorted newest first and local-only fields come from the current state', () => {
  const from = state([]);
  const current = state([note('x', '2026-12-05T00:00:00Z')], { templates: [], trash: [] });
  const synced = state([note('old', '2026-11-01T00:00:00Z'), note('new', '2026-12-09T00:00:00Z')]);
  const merged = mergeEditsDuringSync(from, current, synced);
  assert.deepEqual(merged.notes.map((n) => n.id), ['new', 'x', 'old']);
  assert.deepEqual(merged.trash, []);
});
