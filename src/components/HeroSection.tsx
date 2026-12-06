import React, { Suspense, lazy, useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, Move3d, Sparkles } from 'lucide-react';
import type { ProjectItem } from '../data/site';
import { useSiteContent } from '../cms/ContentContext';
import { ProjectVisual } from './ProjectVisual';
import type { CursorMode } from './CustomCursor';
import { HERO_MODELS, type HeroModelId } from '../data/heroModels';
import { HeroLoader } from './HeroLoader';
import { useLocale } from '../i18n/LocaleContext';
import { sfx } from '../utils/sfx';

const LiquidSculptureCanvas = lazy(() =>
  import('./LiquidSculptureCanvas').then((m) => ({ default: m.LiquidSculptureCanvas })),
);

interface HeroSectionProps {
  modelId: HeroModelId;
  onSelectModel: (id: HeroModelId) => void;
  autoRotate: boolean;
  onToggleAutoRotate: () => void;
  getAudioEnergy?: () => number;
  onSelectProject: (project: ProjectItem) => void;
  onCursorModeChange: (mode: CursorMode) => void;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  modelId,
  onSelectModel,
  autoRotate,
  onToggleAutoRotate,
  getAudioEnergy,
  onSelectProject,
  onCursorModeChange,
}) => {
  const { locale, pick } = useLocale();
  const { profile, projects } = useSiteContent();
  const sectionRef = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end start'],
  });
  const heroScale = useTransform(scrollYProgress, [0, 1], reduced ? [1, 1] : [1, 0.91]);
  const heroY = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [0, 115]);
  const heroOpacity = useTransform(scrollYProgress, [0, 0.85], reduced ? [1, 1] : [1, 0.2]);
  const footerLiftY = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [0, -40]);
  const footerOpacity = useTransform(scrollYProgress, [0, 0.75], reduced ? [1, 1] : [1, 0.35]);

  // 3 张透视玻璃卡片按近/中景不同速度视差上浮并向两侧轻微散开
  const card0Y = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [0, -115]);
  const card0X = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [0, -28]);
  const card1Y = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [0, -68]);
  const card1X = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [0, -16]);
  const card2Y = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [0, -96]);
  const card2X = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [0, 28]);
  const cardsOpacity = useTransform(scrollYProgress, [0, 0.7], reduced ? [1, 1] : [1, 0.15]);

  const heroCards = projects.filter((p) => p.featuredInHero).slice(0, 3);
  const currentModel = HERO_MODELS.find((m) => m.id === modelId);

  return (
    <section
      ref={sectionRef}
      id="hero"
      className="relative flex min-h-screen w-full flex-col justify-between overflow-hidden pt-20 sm:pt-24 pb-8 sm:pb-10"
    >
      {/* 语义化主标题（视觉排版已绘入 WebGL 内部以实现真实物理玻璃折射） */}
      <h1 className="sr-only">
        {profile.heroWordmark} — {locale === 'zh' ? profile.heroSubtitle : profile.heroSubtitleEn}
      </h1>

      {/* 全屏 3D 半透明折射背景层：随滚动慢速下沉缩放，营造镜头拉远景深 */}
      <motion.div
        style={{ y: heroY, scale: heroScale, opacity: heroOpacity, willChange: 'transform' }}
        className="absolute inset-0 z-0"
      >
        <Suspense
          fallback={
            <div className="flex h-full w-full items-center justify-center">
              <HeroLoader
                progress={0.05}
                ceiling={0.42}
                label={pick('加载 3D 引擎', 'Loading 3D Engine')}
              />
            </div>
          }
        >
          <LiquidSculptureCanvas
            modelId={modelId}
            autoRotate={autoRotate}
            getAudioEnergy={getAudioEnergy}
            onPointerHoverChange={(hovering) =>
              onCursorModeChange(hovering ? 'drag3d' : 'default')
            }
          />
        </Suspense>
      </motion.div>

      {/* 顶部微标语 + 3D 自转开关 */}
      <div className="pointer-events-none relative z-20 mx-auto flex w-full max-w-7xl items-center justify-center sm:justify-between px-4 sm:px-8 pt-2">
        <div className="inline-flex max-w-full items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 sm:px-3.5 py-1.5 text-[10px] sm:text-[11px] font-medium tracking-[0.12em] sm:tracking-[0.16em] text-slate-300 backdrop-blur-md">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_10px_#34d399]" />
          <span className="truncate">
            {locale === 'zh' ? profile.heroEyebrow : profile.heroEyebrowEn}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            sfx.switch();
            onToggleAutoRotate();
          }}
          className="press-tactile pointer-events-auto hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[11px] font-medium tracking-[0.12em] text-slate-300 hover:border-indigo-400/40 hover:text-white cursor-pointer backdrop-blur-md"
        >
          <Move3d className="h-3.5 w-3.5 text-indigo-300" />
          <span>{autoRotate ? '3D AUTO-ORBIT: ON' : '3D AUTO-ORBIT: PAUSED'}</span>
        </button>
      </div>

      {/* 全宽 3D 半透明折射舞台：背景 STOPLESSLAB 与极光在 WebGL 中被前方 3D 玻璃真实折射 */}
      <div
        data-hero-stage
        className="pointer-events-none relative z-10 mx-auto flex w-full max-w-[1440px] flex-1 min-h-[260px] sm:min-h-[300px] items-center justify-center px-2 sm:px-6"
      >
        {/* 桌面端环绕雕塑的 3 张透视玻璃作品悬浮卡（独立景深视差） */}
        {heroCards[0] && (
          <motion.div
            style={{ x: card0X, y: card0Y, opacity: cardsOpacity, willChange: 'transform' }}
            className="pointer-events-none hidden xl:block absolute left-8 top-[12%] z-30"
          >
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
              className="pointer-events-auto w-52 rounded-2xl border border-white/15 bg-[#0b0e1a]/70 p-2 text-left backdrop-blur-xl shadow-[0_24px_60px_rgba(0,0,0,0.65)] hover:border-indigo-300/50 transition-colors cursor-pointer"
            >
              <div className="relative h-24 w-full overflow-hidden rounded-xl">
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
          </motion.div>
        )}

        {heroCards[1] && (
          <motion.div
            style={{ x: card1X, y: card1Y, opacity: cardsOpacity, willChange: 'transform' }}
            className="pointer-events-none hidden xl:block absolute left-14 bottom-[9%] z-30"
          >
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
              className="pointer-events-auto w-56 rounded-2xl border border-white/15 bg-[#0b0e1a]/70 p-2 text-left backdrop-blur-xl shadow-[0_24px_60px_rgba(0,0,0,0.65)] hover:border-sky-300/50 transition-colors cursor-pointer"
            >
              <div className="relative h-24 w-full overflow-hidden rounded-xl">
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
          </motion.div>
        )}

        {heroCards[2] && (
          <motion.div
            style={{ x: card2X, y: card2Y, opacity: cardsOpacity, willChange: 'transform' }}
            className="pointer-events-none hidden xl:block absolute right-10 bottom-[12%] z-30"
          >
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
              className="pointer-events-auto w-56 rounded-2xl border border-white/15 bg-[#0b0e1a]/70 p-2 text-left backdrop-blur-xl shadow-[0_24px_60px_rgba(0,0,0,0.65)] hover:border-violet-300/50 transition-colors cursor-pointer"
            >
              <div className="relative h-24 w-full overflow-hidden rounded-xl">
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
          </motion.div>
        )}
      </div>

      {/* 底部：4 款折射模型实时切换胶囊 + 简介 + CTA（前景轻盈上浮视差） */}
      <motion.div
        style={{ y: footerLiftY, opacity: footerOpacity, willChange: 'transform' }}
        className="pointer-events-none relative z-20 mx-auto flex w-full max-w-7xl flex-col items-center gap-4 sm:gap-5 px-4 sm:px-6 text-center"
      >
        {/* 实时 3D 半透明折射模型切换器 */}
        <div
          role="tablist"
          aria-label={pick('切换首页 3D 折射模型', 'Switch 3D Hero Model')}
          className="pointer-events-auto inline-flex max-w-full flex-wrap items-center justify-center gap-0.5 sm:gap-1 rounded-2xl sm:rounded-full border border-white/12 bg-[#0a0d18]/80 p-1 sm:p-1.5 backdrop-blur-xl shadow-[0_12px_36px_rgba(0,0,0,0.55)]"
        >
          {HERO_MODELS.map((m) => {
            const active = modelId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  sfx.switch();
                  onSelectModel(m.id);
                }}
                className={`press-tactile relative rounded-full px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-medium whitespace-nowrap cursor-pointer ${
                  active ? 'text-[#05060B]' : 'text-slate-300 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="heroModelPill"
                    transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-gradient-to-r from-indigo-200 via-white to-sky-200 shadow-[0_0_22px_rgba(129,140,248,0.55)]"
                  />
                )}
                <span className="relative z-10">{locale === 'zh' ? m.label : m.enLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="max-w-2xl space-y-1.5 sm:space-y-2 px-1">
          <p className="text-xs sm:text-base font-medium tracking-[0.08em] sm:tracking-[0.12em] text-indigo-200/90">
            {locale === 'zh' ? profile.heroSubtitle : profile.heroSubtitleEn}
          </p>
          <p className="text-xs sm:text-sm leading-relaxed text-slate-400">
            {currentModel
              ? locale === 'zh'
                ? currentModel.desc
                : currentModel.enDesc
              : locale === 'zh'
                ? profile.heroDescription
                : profile.heroDescriptionEn}
          </p>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-3">
          <a
            href="#works"
            className="press-tactile group inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-5 sm:px-6 py-2.5 sm:py-3 text-xs sm:text-sm font-semibold text-[#05060B] shadow-[0_0_40px_rgba(129,140,248,0.45)] hover:shadow-[0_0_55px_rgba(165,180,252,0.7)] hover:-translate-y-0.5"
          >
            <Sparkles className="h-4 w-4" />
            <span>{pick('探索精选作品', 'Explore Works')}</span>
            <ArrowDownRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:translate-y-0.5" />
          </a>

          <a
            href="#bento"
            className="press-tactile inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-5 sm:px-6 py-2.5 sm:py-3 text-xs sm:text-sm font-medium text-white/90 backdrop-blur-md hover:border-white/30 hover:bg-white/10"
          >
            <span>{pick('进入 Bento 空间', 'Enter Studio')}</span>
          </a>
        </div>
      </motion.div>
    </section>
  );
};
