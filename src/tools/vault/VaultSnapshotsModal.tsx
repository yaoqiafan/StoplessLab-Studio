import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { History, PlusCircle, RotateCcw, Trash2, X } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import type { VaultNote, VaultNoteSnapshot } from './types';

interface VaultSnapshotsModalProps {
  open: boolean;
  note: VaultNote | null;
  snapshots: VaultNoteSnapshot[];
  onClose: () => void;
  onSaveManualSnapshot: () => void;
  onRestoreSnapshot: (snap: VaultNoteSnapshot) => void;
  onDeleteSnapshot: (snapId: string) => void;
}

export const VaultSnapshotsModal: React.FC<VaultSnapshotsModalProps> = ({
  open,
  note,
  snapshots,
  onClose,
  onSaveManualSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
}) => {
  const { pick } = useLocale();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedId(snapshots[0]?.id ?? null);
    }
  }, [open, snapshots]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, open]);

  if (!open || !note || typeof document === 'undefined') return null;

  const activeSnap = snapshots.find((s) => s.id === selectedId) ?? snapshots[0] ?? null;

  const reasonLabel = (reason?: VaultNoteSnapshot['reason']) => {
    if (reason === 'manual') return pick('手动快照', 'Manual');
    if (reason === 'rollback') return pick('回滚前备份', 'Pre-rollback');
    return pick('自动保存', 'Auto');
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={pick('笔记历史版本快照', 'Note Version Snapshots')}
      onClick={onClose}
      className="fixed inset-0 z-[170] flex items-center justify-center bg-black/75 p-3 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl overflow-hidden rounded-2xl border border-white/15 bg-[#090d1a] shadow-[0_28px_90px_rgba(0,0,0,0.85)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <History className="h-4 w-4 text-indigo-300 shrink-0" />
            <span className="truncate text-xs sm:text-sm font-semibold text-white">
              {pick('历史版本快照', 'Version History')} · {note.title}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onSaveManualSnapshot}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-400/35 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/25 cursor-pointer"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              <span>{pick('立即存一版快照', 'Save Snapshot')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={pick('关闭', 'Close')}
              className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {snapshots.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-xs text-slate-400">
              {pick(
                '当前笔记暂无历史快照。点击右上角「立即存一版快照」，或修改笔记后切换笔记时会自动生成本地版本记录（最多保留最近 15 版）。',
                'No snapshots yet. Click "Save Snapshot" or switch notes after edits to capture local versions.',
              )}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 max-h-[65vh]">
            <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-white/10 overflow-y-auto max-h-[220px] md:max-h-[65vh] p-2.5 space-y-1.5">
              {snapshots.map((snap) => {
                const selected = activeSnap?.id === snap.id;
                const charDiff = snap.content.length - note.content.length;
                return (
                  <div
                    key={snap.id}
                    className={`rounded-xl border p-2.5 transition-colors ${
                      selected
                        ? 'border-indigo-400/50 bg-indigo-500/15 text-white'
                        : 'border-white/8 bg-white/[0.02] text-slate-300 hover:bg-white/[0.05]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(snap.id)}
                      className="w-full text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px]">
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-indigo-200">
                          {reasonLabel(snap.reason)}
                        </span>
                        <span className="font-mono-tabular text-slate-400">
                          {charDiff === 0
                            ? pick('与当前一致', 'Same')
                            : `${charDiff > 0 ? '+' : ''}${charDiff} 字`}
                        </span>
                      </div>
                      <p className="mt-1.5 font-mono-tabular text-[11px] text-slate-200">
                        {new Date(snap.savedAt).toLocaleString()}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-slate-400">{snap.title}</p>
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="md:col-span-8 flex flex-col max-h-[42vh] md:max-h-[65vh]">
              {activeSnap && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.02] px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-white">{activeSnap.title}</p>
                      <p className="font-mono-tabular text-[10px] text-slate-400">
                        {new Date(activeSnap.savedAt).toLocaleString()} · {activeSnap.content.length}{' '}
                        {pick('字符', 'chars')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onRestoreSnapshot(activeSnap)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>{pick('回滚到此版本', 'Restore Version')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSnapshot(activeSnap.id)}
                        title={pick('删除此快照', 'Delete snapshot')}
                        className="rounded-lg border border-rose-400/25 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <pre className="flex-1 overflow-y-auto whitespace-pre-wrap break-words p-4 font-mono-tabular text-xs leading-relaxed text-slate-200 bg-black/35">
                    {activeSnap.content}
                  </pre>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};
