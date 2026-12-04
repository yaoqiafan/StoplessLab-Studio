import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, Calendar, Check, CheckCircle2, Clock, Copy, X } from 'lucide-react';
import type { LabNoteItem } from '../data/notes';
import { useLocale } from '../i18n/LocaleContext';
import { MarkdownRenderer } from './MarkdownRenderer';

interface NoteModalProps {
  note: LabNoteItem | null;
  onCopySnippet?: () => void;
  onClose: () => void;
}

export const NoteModal: React.FC<NoteModalProps> = ({ note, onCopySnippet, onClose }) => {
  const { locale, pick } = useLocale();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setCopiedKey(null);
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-3 sm:p-6 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="note-modal-title"
        >
          <motion.article
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-white/15 bg-[#090c16]/96 p-5 sm:p-8 shadow-[0_32px_100px_rgba(0,0,0,0.88)]"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label={pick('关闭笔记', 'Close note')}
              className="sticky float-right top-0 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/70 text-slate-200 hover:bg-white/15 hover:text-white transition-colors cursor-pointer backdrop-blur-md"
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

            {note.repoUrl && (
              <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
                <span className="text-xs text-slate-400">
                  {pick('关联开源仓库：', 'Related repository: ')}{' '}
                  <strong className="text-slate-200">{note.repoLabel}</strong>
                </span>
                <a
                  href={note.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#05060B] hover:bg-indigo-100 transition-colors"
                >
                  <span>{pick('前往 GitHub 查看源码', 'View on GitHub')}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </motion.article>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
