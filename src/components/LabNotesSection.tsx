import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, BookOpen, Calendar, Clock } from 'lucide-react';
import type { LabNoteItem, NoteCategory } from '../data/notes';
import { useSiteContent } from '../cms/ContentContext';
import { useLocale } from '../i18n/LocaleContext';
import { SpotlightCard } from './SpotlightCard';
import { ParallaxMediaFrame, SectionWatermark } from './ParallaxPrimitives';
import type { CursorMode } from './CustomCursor';

interface LabNotesSectionProps {
  onSelectNote: (note: LabNoteItem) => void;
  onCursorModeChange: (mode: CursorMode) => void;
}

const categories: Array<'All' | NoteCategory> = [
  'All',
  'Architecture',
  'AI Tooling',
  'WebGL & Lab',
  'Lab Log',
];

export const LabNotesSection: React.FC<LabNotesSectionProps> = ({
  onSelectNote,
  onCursorModeChange,
}) => {
  const { locale, pick } = useLocale();
  const { notes } = useSiteContent();
  const [activeCategory, setActiveCategory] = useState<'All' | NoteCategory>('All');

  const filtered = useMemo(() => {
    if (activeCategory === 'All') return notes;
    return notes.filter((n) => n.category === activeCategory);
  }, [activeCategory, notes]);

  return (
    <section
      id="notes"
      className="relative z-20 mx-auto w-full max-w-7xl scroll-mt-24 px-4 sm:px-8 pt-24 pb-16 sm:pt-32 sm:pb-24"
    >
      <SectionWatermark number="04" accent="emerald" align="right" />
      <div className="mb-8 sm:mb-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-300/90">
            04 // LAB NOTES &amp; CHANGELOG
          </p>
          <h2 className="font-display mt-2 text-2xl sm:text-5xl font-bold tracking-tight text-white">
            {pick('实验笔记与发版日志', 'Lab Notes & Releases')}
          </h2>
          <p className="mt-2 max-w-xl text-xs sm:text-sm text-slate-400">
            {pick(
              '纯静态沉淀架构复盘、开源发版笔记与 WebGL 实战记录——零数据库、秒级打开。',
              'Pure static engineering notes, open-source release logs, and WebGL breakdowns—zero backend overhead.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5 backdrop-blur-md">
          {categories.map((cat) => {
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`press-tactile relative rounded-xl px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  active ? 'text-[#05060B]' : 'text-slate-300 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="notesCategoryPill"
                    transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-emerald-200 via-white to-sky-200 shadow-[0_0_20px_rgba(52,211,153,0.35)]"
                  />
                )}
                <span className="relative z-10">{cat}</span>
              </button>
            );
          })}
        </div>
      </div>

      <motion.div layout className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-5">
        <AnimatePresence mode="popLayout">
          {filtered.map((note, idx) => (
            <SpotlightCard
              key={note.id}
              layout
              tactilePress
              initial={{ opacity: 0, y: 22, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              whileHover={{ y: -4 }}
              transition={{ type: 'spring', stiffness: 260, damping: 24, delay: idx * 0.055 }}
              onClick={() => onSelectNote(note)}
              onMouseEnter={() => onCursorModeChange('view')}
              onMouseLeave={() => onCursorModeChange('default')}
              className="group flex flex-col justify-between p-5 sm:p-6 cursor-pointer"
            >
              <div>
                {note.coverImage && (
                  <div className="mb-4 aspect-[16/9] w-full overflow-hidden rounded-2xl border border-white/10 bg-black/40">
                    <ParallaxMediaFrame offset={14} scale={1.1}>
                      <img
                        src={note.coverImage}
                        alt={locale === 'zh' ? note.title : note.titleEn}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    </ParallaxMediaFrame>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
                    {note.tag}
                  </span>
                  <span className="font-mono-tabular inline-flex items-center gap-1 text-[11px] text-slate-400">
                    <Calendar className="h-3 w-3" />
                    {note.date}
                  </span>
                </div>

                <h3 className="mt-4 text-base sm:text-lg font-bold leading-snug text-white group-hover:text-indigo-200 transition-colors">
                  {locale === 'zh' ? note.title : note.titleEn}
                </h3>

                <p className="mt-2.5 line-clamp-3 text-xs sm:text-[13px] leading-relaxed text-slate-400">
                  {locale === 'zh' ? note.excerpt : note.excerptEn}
                </p>
              </div>

              <div className="mt-5 flex items-center justify-between gap-2 border-t border-white/8 pt-4 text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-400">
                  <Clock className="h-3.5 w-3.5 text-indigo-300/80" />
                  <span>{locale === 'zh' ? note.readTime : note.readTimeEn}</span>
                </span>

                <span className="inline-flex items-center gap-1 font-medium text-indigo-200 group-hover:text-white transition-colors">
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>{pick('阅读全文', 'Read note')}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </SpotlightCard>
          ))}
        </AnimatePresence>
      </motion.div>
    </section>
  );
};
