import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, PlayCircle } from 'lucide-react';
import { siteConfig, type ProjectCategory, type ProjectItem } from '../data/site';
import { SpotlightCard } from './SpotlightCard';
import { ProjectVisual } from './ProjectVisual';
import type { CursorMode } from './CustomCursor';

interface WorksSectionProps {
  onSelectProject: (project: ProjectItem) => void;
  onCursorModeChange: (mode: CursorMode) => void;
}

const categories: Array<'All' | ProjectCategory> = [
  'All',
  'Visual & Video',
  '3D & Motion',
  'Interactive Web',
  'AIGC Lab',
];

export const WorksSection: React.FC<WorksSectionProps> = ({
  onSelectProject,
  onCursorModeChange,
}) => {
  const [activeCategory, setActiveCategory] = useState<'All' | ProjectCategory>('All');

  const filtered = useMemo(() => {
    if (activeCategory === 'All') return siteConfig.projects;
    return siteConfig.projects.filter((p) => p.category === activeCategory);
  }, [activeCategory]);

  return (
    <section id="works" className="relative z-20 mx-auto w-full max-w-7xl scroll-mt-16 px-4 sm:px-8 py-20 sm:py-28">
      <div className="mb-10 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-sky-300/90">
            02 // SELECTED ARCHIVE
          </p>
          <h2 className="font-display mt-2 text-3xl sm:text-5xl font-bold tracking-tight text-white">
            精选作品墙
          </h2>
        </div>

        {/* 丝滑布局切换筛选条 */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5 backdrop-blur-md">
          {categories.map((cat) => {
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`relative rounded-xl px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  active ? 'text-[#05060B]' : 'text-slate-300 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="worksCategoryPill"
                    transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 shadow-[0_0_20px_rgba(129,140,248,0.4)]"
                  />
                )}
                <span className="relative z-10">{cat}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 作品卡片网格 */}
      <motion.div layout className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        <AnimatePresence mode="popLayout">
          {filtered.map((project, index) => (
            <SpotlightCard
              key={project.id}
              layout
              initial={{ opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.45, delay: index * 0.05 }}
              onClick={() => onSelectProject(project)}
              onMouseEnter={() => onCursorModeChange(project.videoUrl ? 'play' : 'view')}
              onMouseLeave={() => onCursorModeChange('default')}
              className="group flex flex-col cursor-pointer hover:-translate-y-1.5"
            >
              {/* 封面视窗 */}
              <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-white/8">
                <div className="h-full w-full transition-transform duration-700 ease-out group-hover:scale-105">
                  <ProjectVisual
                    preset={project.visualPreset}
                    coverImage={project.coverImage}
                    alt={project.title}
                  />
                </div>

                {/* 顶部元信息角标 */}
                <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
                  <span className="rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[10px] font-medium tracking-wider text-slate-200 backdrop-blur-md">
                    {project.category}
                  </span>
                  <span className="font-mono-tabular rounded-full border border-white/12 bg-black/55 px-2.5 py-1 text-[10px] text-slate-300 backdrop-blur-md">
                    {project.year}
                  </span>
                </div>

                {/* 悬停提示微标 */}
                <div className="absolute bottom-3.5 right-3.5 flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white opacity-80 backdrop-blur-md transition-all duration-300 group-hover:scale-110 group-hover:border-indigo-300/70 group-hover:bg-indigo-500/30 group-hover:opacity-100">
                  {project.videoUrl ? (
                    <PlayCircle className="h-4 w-4" />
                  ) : (
                    <ArrowUpRight className="h-4 w-4" />
                  )}
                </div>
              </div>

              {/* 卡片正文 */}
              <div className="flex flex-1 flex-col justify-between p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold tracking-tight text-white group-hover:text-indigo-200 transition-colors">
                      {project.title}
                    </h3>
                  </div>
                  <p className="mt-1 text-xs font-medium text-indigo-300/85">{project.subtitle}</p>
                  <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-400">
                    {project.description}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/8 pt-3.5">
                  {project.tools.slice(0, 3).map((tool) => (
                    <span
                      key={tool}
                      className="rounded-lg border border-white/8 bg-white/[0.03] px-2 py-0.5 text-[10px] text-slate-300"
                    >
                      {tool}
                    </span>
                  ))}
                  <span className="ml-auto font-mono-tabular text-[10px] text-slate-500">
                    {project.durationOrMetric}
                  </span>
                </div>
              </div>
            </SpotlightCard>
          ))}
        </AnimatePresence>
      </motion.div>
    </section>
  );
};
