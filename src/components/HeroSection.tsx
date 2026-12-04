import React, { Suspense, lazy } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, Move3d, Sparkles } from 'lucide-react';
import { siteConfig, type ProjectItem } from '../data/site';
import { ProjectVisual } from './ProjectVisual';
import type { CursorMode } from './CustomCursor';

const LiquidSculptureCanvas = lazy(() =>
  import('./LiquidSculptureCanvas').then((m) => ({ default: m.LiquidSculptureCanvas })),
);

interface HeroSectionProps {
  autoRotate: boolean;
  onToggleAutoRotate: () => void;
  onSelectProject: (project: ProjectItem) => void;
  onCursorModeChange: (mode: CursorMode) => void;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  autoRotate,
  onToggleAutoRotate,
  onSelectProject,
  onCursorModeChange,
}) => {
  const { scrollY } = useScroll();
  // 随滚轮自然缩小、后退并淡出，丝滑衔接下方的 Bento 网格
  const heroScale = useTransform(scrollY, [0, 700], [1, 0.92]);
  const heroOpacity = useTransform(scrollY, [0, 620], [1, 0.25]);
  const titleY = useTransform(scrollY, [0, 620], [0, -75]);

  const heroCards = siteConfig.projects.filter((p) => p.featuredInHero).slice(0, 3);

  return (
    <section
      id="hero"
      className="relative flex min-h-screen w-full flex-col justify-between overflow-hidden pt-24 pb-10"
    >
      {/* 深空极光环境光晕 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 left-1/2 h-[540px] w-[880px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(99,102,241,0.28)_0%,rgba(56,189,248,0.14)_36%,transparent_72%)] blur-3xl" />
        <div className="absolute bottom-10 left-1/4 h-[360px] w-[420px] rounded-full bg-fuchsia-500/10 blur-[120px]" />
        <div className="absolute inset-0 bg-grid-obsidian opacity-65 [mask-image:radial-gradient(ellipse_at_center,black_38%,transparent_80%)]" />
      </div>

      {/* 顶部微标语 */}
      <div className="relative z-20 mx-auto flex w-full max-w-7xl items-center justify-between px-6 sm:px-8 pt-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[11px] font-medium tracking-[0.16em] text-slate-300 backdrop-blur-md">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_10px_#34d399]" />
          <span>{siteConfig.heroEyebrow}</span>
        </div>

        <button
          type="button"
          onClick={onToggleAutoRotate}
          className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[11px] font-medium tracking-[0.12em] text-slate-300 hover:border-indigo-400/40 hover:text-white transition-colors cursor-pointer backdrop-blur-md"
        >
          <Move3d className="h-3.5 w-3.5 text-indigo-300" />
          <span>{autoRotate ? '3D AUTO-ORBIT: ON' : '3D AUTO-ORBIT: PAUSED'}</span>
        </button>
      </div>

      {/* 方案二灵魂：3D 液态铬金舞台 + 超大排版 + 悬浮曲面预览卡 */}
      <motion.div
        style={{ scale: heroScale, opacity: heroOpacity }}
        className="relative z-10 mx-auto my-auto flex w-full max-w-7xl flex-1 items-center justify-center px-4 sm:px-8"
      >
        {/* 巨幅背景排版 */}
        <motion.div
          style={{ y: titleY }}
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center select-none"
        >
          <h1 className="font-display text-center text-[15vw] sm:text-[13vw] lg:text-[138px] font-extrabold leading-[0.86] tracking-[-0.055em] text-transparent bg-clip-text bg-gradient-to-b from-white via-white/90 to-slate-400/35 drop-shadow-[0_12px_45px_rgba(129,140,248,0.18)]">
            {siteConfig.heroWordmark}
          </h1>
        </motion.div>

        {/* 中央可拖拽 3D 液态金属雕塑 */}
        <div className="relative z-20 h-[400px] sm:h-[500px] lg:h-[560px] w-full max-w-[780px]">
          <Suspense
            fallback={
              <div className="flex h-full w-full items-center justify-center">
                <div className="animate-liquid-float h-56 w-56 rounded-full bg-gradient-to-tr from-indigo-500/60 via-sky-300/60 to-violet-400/60 blur-2xl" />
              </div>
            }
          >
            <LiquidSculptureCanvas
              autoRotate={autoRotate}
              onPointerHoverChange={(hovering) =>
                onCursorModeChange(hovering ? 'drag3d' : 'default')
              }
            />
          </Suspense>
        </div>

        {/* 桌面端环绕雕塑的 3 张透视玻璃作品悬浮卡（呼应方案二构图） */}
        {heroCards[0] && (
          <motion.button
            type="button"
            initial={{ opacity: 0, x: -30, y: -15 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={{ duration: 0.9, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
            whileHover={{ scale: 1.05, rotateY: 6 }}
            onClick={() => onSelectProject(heroCards[0])}
            onMouseEnter={() => onCursorModeChange('view')}
            onMouseLeave={() => onCursorModeChange('default')}
            style={{ transform: 'perspective(900px) rotateY(14deg) rotateZ(-2deg)' }}
            className="hidden xl:block absolute left-8 top-[14%] z-30 w-56 rounded-2xl border border-white/15 bg-[#0b0e1a]/75 p-2 text-left backdrop-blur-xl shadow-[0_24px_60px_rgba(0,0,0,0.65)] hover:border-indigo-300/50 transition-colors cursor-pointer"
          >
            <div className="relative h-28 w-full overflow-hidden rounded-xl">
              <ProjectVisual
                preset={heroCards[0].visualPreset}
                coverImage={heroCards[0].coverImage}
                alt={heroCards[0].title}
              />
              <span className="absolute top-2 right-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-indigo-200 backdrop-blur-md">
                {heroCards[0].year}
              </span>
            </div>
            <div className="mt-2 px-1 flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-semibold tracking-wide text-white/95">
                {heroCards[0].title}
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </div>
          </motion.button>
        )}

        {heroCards[1] && (
          <motion.button
            type="button"
            initial={{ opacity: 0, x: -24, y: 24 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={{ duration: 0.9, delay: 0.4, ease: [0.22, 1, 0.36, 1] }}
            whileHover={{ scale: 1.05, rotateY: 8 }}
            onClick={() => onSelectProject(heroCards[1])}
            onMouseEnter={() => onCursorModeChange('view')}
            onMouseLeave={() => onCursorModeChange('default')}
            style={{ transform: 'perspective(900px) rotateY(16deg) rotateZ(2deg)' }}
            className="hidden xl:block absolute left-14 bottom-[10%] z-30 w-60 rounded-2xl border border-white/15 bg-[#0b0e1a]/75 p-2 text-left backdrop-blur-xl shadow-[0_24px_60px_rgba(0,0,0,0.65)] hover:border-sky-300/50 transition-colors cursor-pointer"
          >
            <div className="relative h-28 w-full overflow-hidden rounded-xl">
              <ProjectVisual
                preset={heroCards[1].visualPreset}
                coverImage={heroCards[1].coverImage}
                alt={heroCards[1].title}
              />
            </div>
            <div className="mt-2 px-1 flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-semibold tracking-wide text-white/95">
                {heroCards[1].title}
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </div>
          </motion.button>
        )}

        {heroCards[2] && (
          <motion.button
            type="button"
            initial={{ opacity: 0, x: 30, y: 16 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={{ duration: 0.9, delay: 0.52, ease: [0.22, 1, 0.36, 1] }}
            whileHover={{ scale: 1.05, rotateY: -8 }}
            onClick={() => onSelectProject(heroCards[2])}
            onMouseEnter={() => onCursorModeChange('view')}
            onMouseLeave={() => onCursorModeChange('default')}
            style={{ transform: 'perspective(900px) rotateY(-15deg) rotateZ(-1.5deg)' }}
            className="hidden xl:block absolute right-10 bottom-[14%] z-30 w-60 rounded-2xl border border-white/15 bg-[#0b0e1a]/75 p-2 text-left backdrop-blur-xl shadow-[0_24px_60px_rgba(0,0,0,0.65)] hover:border-violet-300/50 transition-colors cursor-pointer"
          >
            <div className="relative h-28 w-full overflow-hidden rounded-xl">
              <ProjectVisual
                preset={heroCards[2].visualPreset}
                coverImage={heroCards[2].coverImage}
                alt={heroCards[2].title}
              />
            </div>
            <div className="mt-2 px-1 flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-semibold tracking-wide text-white/95">
                {heroCards[2].title}
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </div>
          </motion.button>
        )}
      </motion.div>

      {/* 底部简介 + 双按钮 CTA + 拖拽提示 */}
      <div className="relative z-20 mx-auto flex w-full max-w-7xl flex-col items-center gap-6 px-6 text-center">
        <div className="max-w-2xl space-y-2.5">
          <p className="text-sm sm:text-base font-medium tracking-[0.12em] text-indigo-200/90">
            {siteConfig.heroSubtitle}
          </p>
          <p className="text-xs sm:text-sm leading-relaxed text-slate-400">
            {siteConfig.heroDescription}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3.5">
          <a
            href="#works"
            className="group inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-6 py-3 text-sm font-semibold text-[#05060B] shadow-[0_0_40px_rgba(129,140,248,0.45)] hover:shadow-[0_0_55px_rgba(165,180,252,0.7)] hover:-translate-y-0.5 transition-all"
          >
            <Sparkles className="h-4 w-4" />
            <span>Explore Works</span>
            <ArrowDownRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:translate-y-0.5" />
          </a>

          <a
            href="#bento"
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-6 py-3 text-sm font-medium text-white/90 backdrop-blur-md hover:border-white/30 hover:bg-white/10 transition-all"
          >
            <span>进入 Bento 空间</span>
          </a>
        </div>

        <div className="flex items-center gap-2 text-[11px] tracking-[0.2em] text-slate-500 uppercase">
          <span>Drag sculpture to rotate</span>
          <span>·</span>
          <span>Scroll to enter studio</span>
        </div>
      </div>
    </section>
  );
};
