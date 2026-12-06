import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  X,
} from 'lucide-react';
import type { LabNoteItem } from '../data/notes';
import { useLocale } from '../i18n/LocaleContext';
import { DampedBottomSheet } from './DampedBottomSheet';
import { MarkdownRenderer } from './MarkdownRenderer';
import { PulseReactionButton } from './PulseReactionButton';
import { sfx } from '../utils/sfx';

interface NoteModalProps {
  note: LabNoteItem | null;
  prevNote?: LabNoteItem | null;
  nextNote?: LabNoteItem | null;
  onNavigateNote?: (note: LabNoteItem) => void;
  pulseCount?: number;
  myPulseCount?: number;
  onPulse?: () => void | Promise<unknown>;
  onCopySnippet?: () => void;
  onClose: () => void;
}

export const NoteModal: React.FC<NoteModalProps> = ({
  note,
  prevNote = null,
  nextNote = null,
  onNavigateNote,
  pulseCount = 0,
  myPulseCount = 0,
  onPulse,
  onCopySnippet,
  onClose,
}) => {
  const { locale, pick } = useLocale();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setCopiedKey(null);
    if (note?.id) {
      document
        .getElementById('note-modal-title')
        ?.closest('article')
        ?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [note?.id]);

  useEffect(() => {
    if (!note) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [note, onClose]);

  const handleCopyCode = (key: string, snippet: string) => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(snippet);
    }
    sfx.success();
    setCopiedKey(key);
    onCopySnippet?.();
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <AnimatePresence>
      {note && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/78 p-0 sm:p-6 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="note-modal-title"
        >
          <DampedBottomSheet
            as="article"
            onClose={onClose}
            className="relative max-h-[92dvh] sm:max-h-[90vh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-t-3xl rounded-b-none sm:rounded-3xl border-t sm:border border-white/15 bg-[#090c16]/96 px-5 pb-7 pt-1 sm:p-8 shadow-[0_32px_100px_rgba(0,0,0,0.88)]"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label={pick('关闭笔记', 'Close note')}
              className="press-tactile sticky float-right top-7 sm:top-0 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/70 text-slate-200 hover:bg-white/15 hover:text-white cursor-pointer backdrop-blur-md"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="space-y-4 pr-10">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full border border-emerald-400/30 bg-emerald-500/12 px-3 py-0.5 font-medium text-emerald-200">
                  {note.tag}
                </span>
                <span className="rounded-full border border-white/12 bg-white/5 px-3 py-0.5 text-slate-300">
                  {note.category}
                </span>
                <span className="font-mono-tabular inline-flex items-center gap-1 text-slate-400">
                  <Calendar className="h-3.5 w-3.5" />
                  {note.date}
                </span>
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <Clock className="h-3.5 w-3.5" />
                  {locale === 'zh' ? note.readTime : note.readTimeEn}
                </span>
              </div>

              <h3
                id="note-modal-title"
                className="font-display text-xl sm:text-3xl font-bold leading-snug text-white"
              >
                {locale === 'zh' ? note.title : note.titleEn}
              </h3>

              <p className="text-sm leading-relaxed text-indigo-200/85">
                {locale === 'zh' ? note.excerpt : note.excerptEn}
              </p>
            </div>

            {note.coverImage && (
              <div className="mt-5 overflow-hidden rounded-2xl border border-white/10 bg-black/40">
                <img
                  src={note.coverImage}
                  alt={locale === 'zh' ? note.title : note.titleEn}
                  className="max-h-72 w-full object-cover"
                />
              </div>
            )}

            <div className="mt-7 space-y-7 border-t border-white/10 pt-6">
              {note.contentMd || note.contentMdEn ? (
                <MarkdownRenderer
                  markdown={
                    locale === 'en' && note.contentMdEn
                      ? note.contentMdEn
                      : note.contentMd || note.contentMdEn || ''
                  }
                  onCopyCode={onCopySnippet}
                />
              ) : (
                (note.sections ?? []).map((sec, idx) => {
                  const heading = locale === 'zh' ? sec.heading : sec.headingEn;
                  const paragraphs = locale === 'zh' ? sec.paragraphs : sec.paragraphsEn;
                  const bullets = locale === 'zh' ? sec.bullets : sec.bulletsEn;
                  const codeKey = `${note.id}-${idx}`;

                  return (
                    <div key={heading} className="space-y-3.5">
                      <h4 className="text-base sm:text-lg font-bold text-white">{heading}</h4>
                      {paragraphs.map((p) => (
                        <p key={p} className="text-sm leading-relaxed text-slate-300">
                          {p}
                        </p>
                      ))}

                      {bullets && bullets.length > 0 && (
                        <ul className="space-y-2 rounded-2xl border border-white/8 bg-white/[0.03] p-4">
                          {bullets.map((b) => (
                            <li
                              key={b}
                              className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-200"
                            >
                              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                              <span>{b}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {sec.code && (
                        <div className="overflow-hidden rounded-2xl border border-white/12 bg-[#04060d]">
                          <div className="flex items-center justify-between border-b border-white/8 bg-white/[0.03] px-4 py-2 text-[11px] text-slate-400">
                            <span className="font-mono-tabular uppercase">{sec.code.lang}</span>
                            <button
                              type="button"
                              onClick={() => handleCopyCode(codeKey, sec.code!.snippet)}
                              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-white/10 cursor-pointer"
                            >
                              {copiedKey === codeKey ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-300" />
                                  <span className="text-emerald-200">{pick('已复制', 'Copied')}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>{pick('复制代码', 'Copy')}</span>
                                </>
                              )}
                            </button>
                          </div>
                          <pre className="overflow-x-auto p-4 text-xs leading-relaxed text-sky-100/95 font-mono-tabular">
                            <code>{sec.code.snippet}</code>
                          </pre>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
              <div className="flex flex-wrap items-center gap-3">
                {onPulse && (
                  <PulseReactionButton
                    count={pulseCount}
                    myCount={myPulseCount}
                    onPulse={onPulse}
                  />
                )}
                {note.repoUrl && (
                  <span className="text-xs text-slate-400">
                    {pick('关联开源仓库：', 'Related repository: ')}{' '}
                    <strong className="text-slate-200">{note.repoLabel}</strong>
                  </span>
                )}
              </div>
              {note.repoUrl && (
                <a
                  href={note.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="press-tactile inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#05060B] hover:bg-indigo-100"
                >
                  <span>{pick('前往 GitHub 查看源码', 'View on GitHub')}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            {onNavigateNote && (prevNote || nextNote) && (
              <div className="mt-5 grid grid-cols-1 gap-2.5 border-t border-white/8 pt-5 sm:grid-cols-2">
                {prevNote ? (
                  <button
                    type="button"
                    onClick={() => onNavigateNote(prevNote)}
                    className="press-tactile group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-3 text-left hover:border-indigo-400/35 hover:bg-white/[0.05] cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-indigo-200 transition-colors" />
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        {pick('上一篇', 'Previous')}
                      </div>
                      <div className="mt-0.5 truncate text-xs font-medium text-slate-200 group-hover:text-white">
                        {locale === 'zh' ? prevNote.title : prevNote.titleEn}
                      </div>
                    </div>
                  </button>
                ) : (
                  <div className="hidden sm:block" />
                )}

                {nextNote && (
                  <button
                    type="button"
                    onClick={() => onNavigateNote(nextNote)}
                    className="press-tactile group flex items-center justify-end gap-3 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-3 text-right hover:border-indigo-400/35 hover:bg-white/[0.05] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        {pick('下一篇', 'Next')}
                      </div>
                      <div className="mt-0.5 truncate text-xs font-medium text-slate-200 group-hover:text-white">
                        {locale === 'zh' ? nextNote.title : nextNote.titleEn}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-indigo-200 transition-colors" />
                  </button>
                )}
              </div>
            )}
          </DampedBottomSheet>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
