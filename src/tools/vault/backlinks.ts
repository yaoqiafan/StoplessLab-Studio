import type { VaultNote } from './types';

export interface WikiLinkRef {
  raw: string;
  target: string;
  alias: string;
}

export interface BacklinkMatch {
  sourceNote: VaultNote;
  snippet: string;
}

const WIKI_LINK_RE = /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g;

export function extractWikiLinks(content: string): WikiLinkRef[] {
  const seen = new Set<string>();
  const results: WikiLinkRef[] = [];
  for (const m of content.matchAll(WIKI_LINK_RE)) {
    const target = (m[1] || '').trim();
    if (!target) continue;
    const key = target.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      raw: m[0],
      target,
      alias: (m[2] || target).trim(),
    });
  }
  return results;
}

export function findNoteByWikiTarget(targetTitle: string, notes: VaultNote[]): VaultNote | null {
  const norm = targetTitle.trim().toLowerCase();
  if (!norm) return null;
  const exact = notes.find((n) => n.title.trim().toLowerCase() === norm);
  if (exact) return exact;
  return notes.find((n) => n.id === targetTitle.trim()) ?? null;
}

export function findBacklinksForNote(targetNote: VaultNote, allNotes: VaultNote[]): BacklinkMatch[] {
  const normTitle = targetNote.title.trim().toLowerCase();
  if (!normTitle) return [];

  const results: BacklinkMatch[] = [];
  for (const note of allNotes) {
    if (note.id === targetNote.id) continue;
    const lines = note.content.replace(/\r\n/g, '\n').split('\n');
    let matchedLine: string | null = null;
    for (const line of lines) {
      for (const m of line.matchAll(WIKI_LINK_RE)) {
        const ref = (m[1] || '').trim().toLowerCase();
        if (ref === normTitle || ref === targetNote.id.toLowerCase()) {
          matchedLine = line.trim();
          break;
        }
      }
      if (matchedLine) break;
    }
    if (matchedLine) {
      results.push({
        sourceNote: note,
        snippet: matchedLine.length > 110 ? `${matchedLine.slice(0, 110)}…` : matchedLine,
      });
    }
  }
  return results;
}
