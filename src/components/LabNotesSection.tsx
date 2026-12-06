import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, BookOpen, Calendar, Clock, Search, Sparkles, X, Zap } from 'lucide-react';
import type { LabNoteItem, NoteCategory } from '../data/notes';
import { useSiteContent } from '../cms/ContentContext';
import { useLocale } from '../i18n/LocaleContext';
import { SpotlightCard } from './SpotlightCard';
import { ParallaxMediaFrame, SectionWatermark } from './ParallaxPrimitives';
import type { CursorMode } from './CustomCursor';
import { sfx } from '../utils/sfx';

interface LabNotesSectionProps {
  reactionCounts?: Record<string, number>;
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

const CATEGORY_BADGE_STYLES: Record<NoteCategory, string> = {
  Architecture: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  'AI Tooling': 'border-indigo-400/25 bg-indigo-500/12 text-indigo-200',
  'WebGL & Lab': 'border-sky-400/25 bg-sky-500/10 text-sky-200',
  'Lab Log': 'border-violet-400/25 bg-violet-500/12 text-violet-200',
};

export const LabNotesSection: React.FC<LabNotesSectionProps> = ({
  reactionCounts = {},
  onSelectNote,
  onCursorModeChange,
}) => {
  const { locale, pick } = useLocale();
  const { notes } = useSiteContent();
  const [activeCategory, setActiveCategory] = useState<'All' | NoteCategory>('All');
  const [query, setQuery] = useState('');

  const sortedNotes = useMemo(
    () => [...notes].sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [notes],
  );

  const latestNoteId = sortedNotes[0]?.id ?? null;

  const categoryCounts = useMemo(() => {
    const map: Record<'All' | NoteCategory, number> = {
      All: sortedNotes.length,
      Architecture: 0,
      'AI Tooling': 0,
      'WebGL & Lab': 0,
      'Lab Log': 0,
    };
    for (const n of sortedNotes) {
      if (n.category in map) map[n.category] += 1;
    }
    return map;
  }, [sortedNotes]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortedNotes.filter((n) => {
      if (activeCategory !== 'All' && n.category !== activeCategory) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.titleEn.toLowerCase().includes(q) ||
        n.excerpt.toLowerCase().includes(q) ||
        n.excerptEn.toLowerCase().includes(q) ||
        n.tag.toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q) ||
        (n.repoLabel ?? '').toLowerCase().includes(q)
      );
    });
  }, [activeCategory, query, sortedNotes]);

  return (
    <section
      id="notes"
      className="relative z-20 mx-auto w-full max-w-7xl scroll-mt-24 px-4 sm:px-8 pt-24 pb-16 sm:pt-32 sm:pb-24"
    >
      <SectionWatermark number="04" accent="emerald" align="right" />
      <div className="mb-7 sm:mb-9 flex flex-col gap-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-300/90">
              04 // DEV POSTS &amp; LAB NOTES
            </p>
            <h2 className="font-display mt-2 text-2xl sm:text-5xl font-bold tracking-tight text-white">
              {pick('开发帖子与实验笔记', 'Dev Posts & Lab Notes')}
            </h2>
            <p className="mt-2 max-w-2xl text-xs sm:text-sm text-slate-400">
              {pick(
                '沉淀一线工程开发帖子、架构复盘、开源发版日志与 WebGL 实战拆解——点击任意卡片即可沉浸阅读全文与源码片段。',
                'First-hand engineering dev posts, architecture breakdowns, open-source releases, and WebGL deep dives—click any card to read in full.',
              )}
            </p>
          </div>

          {/* 轻量关键词检索（仅展示筛选） */}
          <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2 backdrop-blur-md sm:w-72">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={pick('检索开发帖子 / 关键词…', 'Filter dev posts…')}
              aria-label={pick('检索开发帖子', 'Filter dev posts')}
              className="w-full bg-transparent text-xs text-white placeholder-slate-500 outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={pick('清空检索', 'Clear search')}
                className="flex h-5 w-5 items-center justify-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* 分类筛选胶囊 + 数量徽标 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5 backdrop-blur-md">
            {categories.map((cat) => {
              const active = activeCategory === cat;
              const count = categoryCounts[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    sfx.tap();
                    setActiveCategory(cat);
                  }}
                  className={`press-tactile relative inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium cursor-pointer ${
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
                  <span
                    className={`relative z-10 font-mono-tabular text-[10px] ${
                      active ? 'text-[#05060B]/70' : 'text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <span className="font-mono-tabular text-[11px] text-slate-500">
            {pick(
              `共展示 ${filtered.length} / ${sortedNotes.length} 篇开发帖子`,
              `Showing ${filtered.length} of ${sortedNotes.length} dev posts`,
            )}
          </span>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-white/10 bg-white/[0.02] px-6 py-14 text-center">
          <p className="text-sm text-slate-300">
            {pick('没有匹配当前关键词的开发帖子', 'No dev posts match this filter')}
          </p>
          <button
            type="button"
            onClick={() => {
              setActiveCategory('All');
              setQuery('');
            }}
            className="press-tactile mt-4 rounded-full border border-white/15 bg-white/8 px-4 py-1.5 text-xs font-medium text-white hover:bg-white/15 cursor-pointer"
          >
            {pick('查看全部帖子', 'Show all posts')}
          </button>
        </div>
      ) : (
        <motion.div layout className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-5">
          <AnimatePresence mode="popLayout">
            {filtered.map((note, idx) => {
              const isLatest = note.id === latestNoteId;
              const badgeCls =
                CATEGORY_BADGE_STYLES[note.category] ??
                'border-emerald-400/25 bg-emerald-500/10 text-emerald-200';
              const pulses = reactionCounts[`note:${note.id}`] ?? 0;

              return (
                <SpotlightCard
                  key={note.id}
                  layout
                  tactilePress
                  initial={{ opacity: 0, y: 22, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  whileHover={{ y: -4 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 24, delay: Math.min(idx, 5) * 0.045 }}
                  onClick={() => {
                    sfx.pop();
                    onSelectNote(note);
                  }}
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
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badgeCls}`}
                        >
                          {note.tag}
                        </span>
                        {isLatest && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/30 bg-amber-400/12 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase text-amber-200">
                            <Sparkles className="h-2.5 w-2.5" />
                            NEW
                          </span>
                        )}
                      </div>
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
                    <div className="flex items-center gap-3 text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-indigo-300/80" />
                        <span>{locale === 'zh' ? note.readTime : note.readTimeEn}</span>
                      </span>
                      {pulses > 0 && (
                        <span className="font-mono-tabular inline-flex items-center gap-1 text-[11px] text-amber-200/85">
                          <Zap className="h-3 w-3 text-amber-300" />
                          <span>{pulses}</span>
                        </span>
                      )}
                    </div>

                    <span className="inline-flex items-center gap-1 font-medium text-indigo-200 group-hover:text-white transition-colors">
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>{pick('阅读全文', 'Read post')}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </SpotlightCard>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}
    </section>
  );
};
