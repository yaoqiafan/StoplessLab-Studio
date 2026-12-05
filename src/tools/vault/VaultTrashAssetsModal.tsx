import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImageOff, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import type { VaultAssetRecord, VaultProject, VaultTrashNote } from './types';

interface VaultTrashAssetsModalProps {
  open: boolean;
  trash: VaultTrashNote[];
  projects: VaultProject[];
  allAssets: VaultAssetRecord[];
  orphanAssets: VaultAssetRecord[];
  assetUrls: Record<string, string>;
  onClose: () => void;
  onRestoreNote: (noteId: string) => void;
  onPermanentDeleteNote: (noteId: string) => void;
  onEmptyTrash: () => void;
  onCleanOrphanAssets: () => Promise<void>;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function daysRemaining(deletedAt: string): number {
  const ms = Date.parse(deletedAt);
  if (Number.isNaN(ms)) return 30;
  const elapsedDays = Math.floor((Date.now() - ms) / (24 * 60 * 60 * 1000));
  return Math.max(0, 30 - elapsedDays);
}

export const VaultTrashAssetsModal: React.FC<VaultTrashAssetsModalProps> = ({
  open,
  trash,
  projects,
  allAssets,
  orphanAssets,
  assetUrls,
  onClose,
  onRestoreNote,
  onPermanentDeleteNote,
  onEmptyTrash,
  onCleanOrphanAssets,
}) => {
  const { pick } = useLocale();
  const [tab, setTab] = useState<'trash' | 'assets'>('trash');
  const [cleaning, setCleaning] = useState(false);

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

  if (!open || typeof document === 'undefined') return null;

  const projMap = new Map(projects.map((p) => [p.id, p]));
  const totalBytes = allAssets.reduce((sum, a) => sum + a.sizeBytes, 0);
  const orphanBytes = orphanAssets.reduce((sum, a) => sum + a.sizeBytes, 0);

  const handleClean = async () => {
    setCleaning(true);
    try {
      await onCleanOrphanAssets();
    } finally {
      setCleaning(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={pick('回收站与本地图片维护', 'Trash & Local Asset Maintenance')}
      onClick={onClose}
      className="fixed inset-0 z-[170] flex items-center justify-center bg-black/75 p-3 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-white/15 bg-[#090d1a] shadow-[0_28px_90px_rgba(0,0,0,0.85)]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('trash')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium cursor-pointer ${
                tab === 'trash'
                  ? 'bg-rose-400/20 border border-rose-400/40 text-rose-100'
                  : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{pick(`回收站 (${trash.length})`, `Trash (${trash.length})`)}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('assets')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium cursor-pointer ${
                tab === 'assets'
                  ? 'bg-sky-400/20 border border-sky-400/40 text-sky-100'
                  : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
              }`}
            >
              <ImageOff className="h-3.5 w-3.5" />
              <span>
                {pick(`无用图片清理 (${orphanAssets.length})`, `Unused Images (${orphanAssets.length})`)}
              </span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={pick('关闭', 'Close')}
            className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-4">
          {tab === 'trash' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                  {pick(
                    '删除的笔记会在本地保留 30 天，可随时一键恢复；彻底删除后不可找回。',
                    'Deleted notes stay locally for 30 days before auto-purge.',
                  )}
                </span>
                {trash.length > 0 && (
                  <button
                    type="button"
                    onClick={onEmptyTrash}
                    className="rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                  >
                    {pick('清空回收站', 'Empty Trash')}
                  </button>
                )}
              </div>

              {trash.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-xs text-slate-500">
                  {pick('回收站很干净，暂无已删除的笔记。', 'Trash is empty.')}
                </div>
              ) : (
                <div className="space-y-2">
                  {trash.map((entry) => {
                    const proj = projMap.get(entry.note.projectId);
                    return (
                      <div
                        key={entry.note.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-[11px] text-slate-400">
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: proj?.color ?? '#94a3b8' }}
                            />
                            <span className="truncate">{proj?.name ?? pick('原项目已删（恢复至默认项目）', 'Fallback project')}</span>
                            <span>·</span>
                            <span className="font-mono-tabular">
                              {pick(`剩余 ${daysRemaining(entry.deletedAt)} 天`, `${daysRemaining(entry.deletedAt)}d left`)}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-xs font-semibold text-white">
                            {entry.note.title}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-slate-500">
                            {entry.note.content.slice(0, 80)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onRestoreNote(entry.note.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>{pick('恢复', 'Restore')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onPermanentDeleteNote(entry.note.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-400/25 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>{pick('彻底删除', 'Delete')}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <p className="text-[11px] text-slate-400">{pick('本地图片总数', 'Total Assets')}</p>
                  <p className="mt-1 font-mono-tabular text-sm font-bold text-white">
                    {allAssets.length} ({formatSize(totalBytes)})
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <p className="text-[11px] text-slate-400">{pick('正在使用', 'Referenced')}</p>
                  <p className="mt-1 font-mono-tabular text-sm font-bold text-emerald-300">
                    {allAssets.length - orphanAssets.length}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-3">
                  <p className="text-[11px] text-amber-200/80">{pick('可清理孤儿图', 'Unused Orphans')}</p>
                  <p className="mt-1 font-mono-tabular text-sm font-bold text-amber-200">
                    {orphanAssets.length} ({formatSize(orphanBytes)})
                  </p>
                </div>
              </div>

              {orphanAssets.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 py-10 text-center text-xs text-slate-400">
                  {pick(
                    '所有本地图片都已被现有笔记或回收站引用，无需清理。',
                    'All local images are actively referenced. Nothing to clean.',
                  )}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100">
                    <span>
                      {pick(
                        '以下图片未在任何笔记或回收站中被引用，可安全释放本地与硬盘 _assets 空间（下次 COS 同步也会自动清理云端对应密文）。',
                        'These images are not referenced by any note or trashed note and can be safely removed.',
                      )}
                    </span>
                    <button
                      type="button"
                      disabled={cleaning}
                      onClick={() => void handleClean()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-300 px-3 py-1.5 text-xs font-semibold text-[#05060B] hover:bg-amber-200 disabled:opacity-50 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {cleaning
                          ? pick('清理中...', 'Cleaning...')
                          : pick(`一键清理 (${formatSize(orphanBytes)})`, `Clean (${formatSize(orphanBytes)})`)}
                      </span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {orphanAssets.map((a) => (
                      <div
                        key={a.fileName}
                        className="overflow-hidden rounded-xl border border-white/10 bg-black/40"
                      >
                        {assetUrls[a.fileName] ? (
                          <img
                            src={assetUrls[a.fileName]}
                            alt={a.fileName}
                            className="h-24 w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-24 items-center justify-center text-[10px] text-slate-500">
                            {a.fileName}
                          </div>
                        )}
                        <div className="px-2 py-1.5">
                          <p className="truncate font-mono-tabular text-[10px] text-slate-300">
                            {a.fileName}
                          </p>
                          <p className="font-mono-tabular text-[10px] text-slate-500">
                            {formatSize(a.sizeBytes)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
