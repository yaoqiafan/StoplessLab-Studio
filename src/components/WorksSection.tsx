import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, GitFork, Link2, PlayCircle, Star } from 'lucide-react';
import type { ProjectCategory, ProjectItem } from '../data/site';
import { useSiteContent } from '../cms/ContentContext';
import type { GitHubRepoStats } from '../hooks/useGitHubStats';
import { useLocale } from '../i18n/LocaleContext';
import { SpotlightCard } from './SpotlightCard';
import { ProjectVisual } from './ProjectVisual';
import { ParallaxDepth, ParallaxMediaFrame, SectionWatermark } from './ParallaxPrimitives';
import type { CursorMode } from './CustomCursor';

interface WorksSectionProps {
  githubStats: Record<string, GitHubRepoStats>;
  onSelectProject: (project: ProjectItem) => void;
  onCursorModeChange: (mode: CursorMode) => void;
}

const categories: Array<'All' | ProjectCategory> = [
  'All',
  'Industrial & Vision',
  'AI Tooling',
  'Design System',
  'Visual & 3D',
];

function resolveRepoMetrics(
  project: ProjectItem,
  githubStats: Record<string, GitHubRepoStats>,
) {
  const live = project.githubRepo ? githubStats[project.githubRepo] : undefined;
  return {
    stars: live?.stars ?? project.stars,
    forks: live?.forks ?? project.forks,
    language: live?.language ?? project.language,
  };
}

interface TiltProjectCardProps {
  project: ProjectItem;
  index: number;
  githubStats: Record<string, GitHubRepoStats>;
  onSelect: (project: ProjectItem) => void;
  onCursorModeChange: (mode: CursorMode) => void;
}

const TiltProjectCard: React.FC<TiltProjectCardProps> = ({
  project,
  index,
  githubStats,
  onSelect,
  onCursorModeChange,
}) => {
  const { locale } = useLocale();
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, hovered: false });
  const videoRef = useRef<HTMLVideoElement>(null);
  const repoInfo = resolveRepoMetrics(project, githubStats);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
    const py = (e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
    setTilt({ rx: -py * 7, ry: px * 8, hovered: true });
  };

  const handleMouseEnter = () => {
    onCursorModeChange(project.videoUrl ? 'play' : 'view');
    if (videoRef.current) {
      void videoRef.current.play().catch(() => {});
    }
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 0, ry: 0, hovered: false });
    onCursorModeChange('default');
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
  };

  return (
    <div style={{ perspective: '1000px' }}>
      <SpotlightCard
        layout
        initial={{ opacity: 0, y: 24, scale: 0.97 }}
        animate={{
          opacity: 1,
          y: tilt.hovered ? -6 : 0,
          scale: 1,
          rotateX: tilt.rx,
          rotateY: tilt.ry,
        }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{
          opacity: { duration: 0.45, delay: index * 0.05 },
          y: { type: 'spring', stiffness: 320, damping: 26 },
          rotateX: { type: 'spring', stiffness: 280, damping: 24 },
          rotateY: { type: 'spring', stiffness: 280, damping: 24 },
        }}
        onClick={() => onSelect(project)}
        onMouseMove={handleMouseMove}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        style={{ transformStyle: 'preserve-3d' }}
        className="group flex h-full flex-col cursor-pointer shadow-[0_18px_45px_rgba(0,0,0,0.4)] hover:shadow-[0_28px_70px_rgba(79,70,229,0.22)]"
      >
        <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-white/8">
          <ParallaxMediaFrame offset={16} scale={1.12}>
            <div className="h-full w-full transition-transform duration-700 ease-out group-hover:scale-105">
              <ProjectVisual
                preset={project.visualPreset}
                coverImage={project.coverImage}
                alt={project.title}
              />
            </div>
          </ParallaxMediaFrame>

          {project.videoUrl && (
            <video
              ref={videoRef}
              src={project.videoUrl}
              muted
              loop
              playsInline
              preload="none"
              className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${
                tilt.hovered ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-transparent via-white/[0.08] to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100"
          />

          <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
            <span className="rounded-full border border-white/15 bg-black/60 px-2.5 py-1 text-[11px] font-medium tracking-wide text-slate-100 backdrop-blur-md">
              {project.category}
            </span>
            {typeof repoInfo.stars === 'number' && repoInfo.stars > 0 ? (
              <span className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-black/65 px-2.5 py-1 text-[11px] text-amber-200 backdrop-blur-md">
                <Star className="h-3 w-3 fill-amber-300/70 text-amber-200" />
                <span>{repoInfo.stars}</span>
                {typeof repoInfo.forks === 'number' && repoInfo.forks > 0 && (
                  <>
                    <span className="text-white/25">·</span>
                    <GitFork className="h-3 w-3 text-slate-300" />
                    <span className="text-slate-200">{repoInfo.forks}</span>
                  </>
                )}
              </span>
            ) : (
              <span className="font-mono-tabular rounded-full border border-white/12 bg-black/60 px-2.5 py-1 text-[11px] text-slate-300 backdrop-blur-md">
                {project.githubRepo ? 'Open Source' : project.year}
              </span>
            )}
          </div>

          <div className="absolute bottom-3.5 right-3.5 flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white opacity-80 backdrop-blur-md transition-all duration-300 group-hover:scale-110 group-hover:border-indigo-300/70 group-hover:bg-indigo-500/30 group-hover:opacity-100">
            {project.videoUrl ? (
              <PlayCircle className="h-4 w-4" />
            ) : (
              <ArrowUpRight className="h-4 w-4" />
            )}
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold tracking-tight text-white group-hover:text-indigo-200 transition-colors">
                {project.title}
              </h3>
              {project.version && (
                <span className="font-mono-tabular text-[11px] text-slate-400">
                  {project.version}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs font-medium text-indigo-300/90">
              {locale === 'zh' ? project.subtitle : project.subtitleEn}
            </p>
            <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-400">
              {locale === 'zh' ? project.description : project.descriptionEn}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/8 pt-3.5">
            {repoInfo.language && (
              <span className="mr-1 inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: project.langColor ?? '#818cf8' }}
                />
                {repoInfo.language}
              </span>
            )}
            {project.tools.slice(0, 2).map((tool) => (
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
    </div>
  );
};

export const WorksSection: React.FC<WorksSectionProps> = ({
  githubStats,
  onSelectProject,
  onCursorModeChange,
}) => {
  const { locale, pick } = useLocale();
  const { profile, projects } = useSiteContent();
  const [activeCategory, setActiveCategory] = useState<'All' | ProjectCategory>('All');

  const flagship = useMemo(
    () => projects.find((p) => p.ecosystemSlot === 'flagship'),
    [projects],
  );
  const secondaryRepos = useMemo(
    () => projects.filter((p) => p.ecosystemSlot === 'secondary').slice(0, 2),
    [projects],
  );
  const otherWorks = useMemo(() => {
    const secondaryIds = new Set(secondaryRepos.map((p) => p.id));
    return projects.filter((p) => p.id !== flagship?.id && !secondaryIds.has(p.id));
  }, [flagship?.id, projects, secondaryRepos]);

  const filtered = useMemo(() => {
    if (activeCategory === 'All') return projects;
    return projects.filter((p) => p.category === activeCategory);
  }, [activeCategory, projects]);

  const flagshipStats = flagship ? resolveRepoMetrics(flagship, githubStats) : null;

  return (
    <section
      id="works"
      className="relative z-20 mx-auto w-full max-w-7xl scroll-mt-24 px-4 sm:px-8 pt-24 pb-16 sm:pt-32 sm:pb-24"
    >
      <SectionWatermark number="02" accent="sky" align="right" />
      {/* 方案 A 灵魂：顶部标题 + 生态微标 + 丝滑弹簧筛选胶囊 */}
      <div className="mb-8 sm:mb-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-sky-300/90">
            02 // OPEN SOURCE &amp; SELECTED ARCHIVE
          </p>
          <h2 className="font-display mt-2 text-2xl sm:text-5xl font-bold tracking-tight text-white">
            {pick('开源生态与精选作品', 'Open Source & Selected Works')}
          </h2>
          <div className="mt-3 inline-flex max-w-full items-center gap-2 rounded-2xl sm:rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3.5 py-1.5 text-[11px] sm:text-xs text-indigo-200/95">
            <Link2 className="h-3.5 w-3.5 text-sky-300 shrink-0" />
            <span>{locale === 'zh' ? profile.ecosystemBanner : profile.ecosystemBannerEn}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5 backdrop-blur-md">
          {categories.map((cat) => {
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`relative rounded-xl px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs font-medium transition-colors cursor-pointer ${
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

      {/* 方案 B 灵魂（All 视图）：上方 7:5 开源生态旗舰矩阵 + 下方创意实验室作品网格 */}
      {activeCategory === 'All' && flagship ? (
        <div className="space-y-5 sm:space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
            {/* 左侧 7 列：PF.AutoFramework 超大旗舰主卡（轻度纵深视差 + 窗口画幅视差） */}
            <ParallaxDepth offset={16} desktopOnly className="lg:col-span-7 flex">
              <SpotlightCard
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.55 }}
                onClick={() => onSelectProject(flagship)}
                onMouseEnter={() => onCursorModeChange('view')}
                onMouseLeave={() => onCursorModeChange('default')}
                className="group flex w-full flex-col justify-between cursor-pointer hover:-translate-y-1 shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
              >
                <div className="relative aspect-[16/10] sm:aspect-[16/8.8] w-full overflow-hidden border-b border-white/10">
                  <ParallaxMediaFrame offset={22} scale={1.14}>
                    <div className="h-full w-full transition-transform duration-700 ease-out group-hover:scale-[1.03]">
                      <ProjectVisual
                        preset={flagship.visualPreset}
                        coverImage={flagship.coverImage}
                        alt={flagship.title}
                      />
                    </div>
                  </ParallaxMediaFrame>
                <div className="absolute top-3 left-3 right-3 sm:top-4 sm:left-4 sm:right-4 flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full border border-sky-300/40 bg-sky-500/20 px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-semibold tracking-wide text-sky-100 backdrop-blur-md">
                    {pick('FLAGSHIP · 旗舰开源框架', 'FLAGSHIP · OPEN SOURCE')}
                  </span>
                  <span className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full border border-amber-300/35 bg-black/70 px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs text-amber-200 backdrop-blur-md">
                    <Star className="h-3.5 w-3.5 fill-amber-300/80 text-amber-200" />
                    <span>{flagshipStats?.stars ?? flagship.stars}</span>
                    <span className="text-white/25">·</span>
                    <GitFork className="h-3.5 w-3.5 text-slate-300" />
                    <span className="text-slate-200">{flagshipStats?.forks ?? flagship.forks}</span>
                    <span className="text-white/25">·</span>
                    <span className="text-sky-200">{flagship.version}</span>
                  </span>
                </div>
              </div>

              <div className="flex flex-1 flex-col justify-between p-5 sm:p-7 space-y-5">
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-display text-2xl sm:text-3xl font-bold text-white group-hover:text-sky-200 transition-colors">
                      {flagship.title}
                    </h3>
                    <span className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white group-hover:border-sky-300/60 group-hover:bg-sky-400/20 transition-all">
                      <ArrowUpRight className="h-4 w-4" />
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs sm:text-sm font-medium text-sky-300/95">
                    {locale === 'zh' ? flagship.subtitle : flagship.subtitleEn}
                  </p>
                  <p className="mt-2.5 text-xs sm:text-sm leading-relaxed text-slate-300/90">
                    {locale === 'zh' ? flagship.description : flagship.descriptionEn}
                  </p>
                </div>

                {flagship.metrics && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {flagship.metrics.map((m) => (
                      <div
                        key={m.label}
                        className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2.5 sm:px-3.5 sm:py-3"
                      >
                        <div className="text-sm font-bold text-white">
                          {locale === 'zh' ? m.value : (m.valueEn ?? m.value)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {locale === 'zh' ? m.label : m.labelEn}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4 text-xs">
                  {flagship.ecosystemNote && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/35 bg-violet-500/15 px-3 py-1 text-violet-200">
                      <Link2 className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {locale === 'zh'
                          ? flagship.ecosystemNote
                          : (flagship.ecosystemNoteEn ?? flagship.ecosystemNote)}
                      </span>
                    </span>
                  )}
                  <span className="font-medium text-white group-hover:text-sky-200 transition-colors">
                    {pick('查看架构详情与克隆命令 →', 'Inspect architecture & CLI →')}
                  </span>
                </div>
                </div>
              </SpotlightCard>
            </ParallaxDepth>

            {/* 右侧 5 列：AI.Cockpit + PF.UI 叠放双星卡（反向错位列视差） */}
            <ParallaxDepth offset={-20} desktopOnly className="lg:col-span-5 flex flex-col gap-4 sm:gap-5">
              {secondaryRepos.map((repo, idx) => {
                const stats = resolveRepoMetrics(repo, githubStats);
                return (
                  <SpotlightCard
                    key={repo.id}
                    initial={{ opacity: 0, y: 24 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.15 }}
                    transition={{ duration: 0.55, delay: 0.08 * (idx + 1) }}
                    onClick={() => onSelectProject(repo)}
                    onMouseEnter={() => onCursorModeChange('view')}
                    onMouseLeave={() => onCursorModeChange('default')}
                    className="group flex flex-1 flex-col justify-between cursor-pointer hover:-translate-y-1"
                  >
                    <div className="relative h-36 sm:h-40 w-full overflow-hidden border-b border-white/10">
                      <ParallaxMediaFrame offset={16} scale={1.12}>
                        <div className="h-full w-full transition-transform duration-700 ease-out group-hover:scale-105">
                          <ProjectVisual
                            preset={repo.visualPreset}
                            coverImage={repo.coverImage}
                            alt={repo.title}
                          />
                        </div>
                      </ParallaxMediaFrame>
                      <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                        <span className="rounded-full border border-white/15 bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-slate-200 backdrop-blur-md">
                          {repo.category}
                        </span>
                        <span className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/65 px-2.5 py-0.5 text-[11px] text-slate-200 backdrop-blur-md">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: repo.langColor ?? '#818cf8' }}
                          />
                          <span>{stats.language ?? repo.language}</span>
                          {typeof stats.stars === 'number' && stats.stars > 0 && (
                            <>
                              <span className="text-white/25">·</span>
                              <span className="text-amber-200">★ {stats.stars}</span>
                            </>
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-5 space-y-3">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-lg font-bold text-white group-hover:text-indigo-200 transition-colors">
                            {repo.title}
                          </h3>
                          <ArrowUpRight className="h-4 w-4 text-slate-400 group-hover:text-white transition-colors" />
                        </div>
                        <p className="mt-1 text-xs font-medium text-indigo-300/90">
                          {locale === 'zh' ? repo.subtitle : repo.subtitleEn}
                        </p>
                      </div>

                      {repo.metrics && (
                        <div className="flex flex-wrap gap-1.5">
                          {repo.metrics.slice(0, 3).map((m) => (
                            <span
                              key={m.label}
                              className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-200"
                            >
                              {locale === 'zh' ? m.value : (m.valueEn ?? m.value)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </SpotlightCard>
                );
              })}
            </ParallaxDepth>
          </div>

          {otherWorks.length > 0 && (
            <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-3 pt-1">
              {otherWorks.map((project, index) => (
                <TiltProjectCard
                  key={project.id}
                  project={project}
                  index={index}
                  githubStats={githubStats}
                  onSelect={onSelectProject}
                  onCursorModeChange={onCursorModeChange}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <motion.div layout className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2 lg:grid-cols-3">
          <AnimatePresence mode="popLayout">
            {filtered.map((project, index) => (
              <TiltProjectCard
                key={project.id}
                project={project}
                index={index}
                githubStats={githubStats}
                onSelect={onSelectProject}
                onCursorModeChange={onCursorModeChange}
              />
            ))}
          </AnimatePresence>
        </motion.div>
      )}
    </section>
  );
};
