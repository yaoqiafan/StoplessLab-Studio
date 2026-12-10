import React, { Suspense, lazy, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import {
  ArrowDownRight,
  ArrowUpRight,
  Camera,
  Move3d,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import type { ProjectItem } from '../data/site';
import { useSiteContent } from '../cms/ContentContext';
import { ProjectVisual } from './ProjectVisual';
import type { CursorMode } from './CustomCursor';
import { HERO_MODELS, type HeroModelId } from '../data/heroModels';
import { HeroLoader } from './HeroLoader';
import { useLocale } from '../i18n/LocaleContext';
import { sfx } from '../utils/sfx';
import { DEFAULT_HERO_TUNING, loadUserPrefs, saveUserPrefs } from '../utils/userPrefs';
import {
  HERO_ASCII_CELL_RANGE,
  HERO_ASCII_PALETTES,
  HERO_ASCII_SURFACE_RANGE,
  type HeroAsciiPalette,
  type HeroOpticalTuning,
} from '../utils/heroTuning';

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
  onNotify?: (msg: string) => void;
}

const INIT_TUNING: HeroOpticalTuning = DEFAULT_HERO_TUNING;

const ASCII_PALETTE_LABELS: Record<HeroAsciiPalette, { zh: string; en: string; swatch: string }> = {
  original: { zh: '原色', en: 'Original', swatch: 'linear-gradient(135deg,#f472b6,#818cf8,#38bdf8)' },
  cyber: { zh: '极光', en: 'Aurora', swatch: 'linear-gradient(135deg,#38bdf8,#a78bfa)' },
  amber: { zh: '琥珀', en: 'Amber', swatch: '#fbbf24' },
  matrix: { zh: '矩阵', en: 'Matrix', swatch: '#34d399' },
  mono: { zh: '单色', en: 'Mono', swatch: '#dbe4f5' },
};

export const HeroSection: React.FC<HeroSectionProps> = ({
  modelId,
  onSelectModel,
  autoRotate,
  onToggleAutoRotate,
  getAudioEnergy,
  onSelectProject,
  onCursorModeChange,
  onNotify,
}) => {
  const { locale, pick } = useLocale();
  const { profile, projects } = useSiteContent();
  const sectionRef = useRef<HTMLElement>(null);
  const captureFnRef = useRef<(() => string | null) | null>(null);
  const [tunerOpen, setTunerOpen] = useState(false);
  const [tuning, setTuningState] = useState<HeroOpticalTuning>(() => loadUserPrefs().heroTuning);
  const setTuning = (
    updater: HeroOpticalTuning | ((prev: HeroOpticalTuning) => HeroOpticalTuning),
  ) => {
    setTuningState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveUserPrefs({ heroTuning: next });
      return next;
    });
  };

  const handleExportWallpaper = () => {
    const dataUrl = captureFnRef.current?.();
    if (!dataUrl) {
      onNotify?.(pick('3D 引擎尚未渲染就绪，请稍候再试', '3D canvas not ready yet'));
      return;
    }
    sfx.success();
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `stoplesslab-3d-${modelId}${tuning.asciiMode ? '-ascii' : ''}-wallpaper.png`;
    a.click();
    onNotify?.(
      tuning.asciiMode
        ? pick(`已导出无 UI 高清 ASCII 壁纸 (${modelId})`, `Exported clean HD ASCII wallpaper (${modelId})`)
        : pick(`已导出无 UI 高清 3D 光学壁纸 (${modelId})`, `Exported clean HD 3D wallpaper (${modelId})`),
    );
  };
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
            tuning={tuning}
            captureFnRef={captureFnRef}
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

        <div className="pointer-events-auto relative hidden sm:flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              sfx.switch();
              onToggleAutoRotate();
            }}
            className="press-tactile inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[11px] font-medium tracking-[0.12em] text-slate-300 hover:border-indigo-400/40 hover:text-white cursor-pointer backdrop-blur-md"
          >
            <Move3d className="h-3.5 w-3.5 text-indigo-300" />
            <span>{autoRotate ? '3D AUTO-ORBIT: ON' : '3D AUTO-ORBIT: PAUSED'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sfx.switch();
              setTuning((prev) => ({ ...prev, asciiMode: !prev.asciiMode }));
            }}
            aria-pressed={tuning.asciiMode}
            className={`press-tactile inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono-tabular text-[11px] font-semibold tracking-[0.14em] cursor-pointer backdrop-blur-md ${
              tuning.asciiMode
                ? 'border-violet-300/50 bg-gradient-to-r from-sky-500/18 to-violet-500/18 text-violet-100 shadow-[0_0_20px_rgba(167,139,250,0.35)]'
                : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-violet-400/40 hover:text-white'
            }`}
            title={pick('切换实时 3D ASCII 着色器模式', 'Toggle real-time 3D ASCII shader mode')}
          >
            <Terminal className="h-3.5 w-3.5 text-violet-300" />
            <span>ASCII</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sfx.pop();
              setTunerOpen((v) => !v);
            }}
            aria-expanded={tunerOpen}
            className={`press-tactile inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium cursor-pointer backdrop-blur-md ${
              tunerOpen
                ? 'border-sky-300/50 bg-sky-500/18 text-sky-100 shadow-[0_0_20px_rgba(56,189,248,0.25)]'
                : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-sky-400/40 hover:text-white'
            }`}
            title={pick('打开 3D 光学调参台与高清壁纸导出', 'Open 3D Optical Tuner & Wallpaper Export')}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-sky-300" />
            <span>{pick('光学调参 / 壁纸', 'Lab Tuner')}</span>
          </button>

          <AnimatePresence>
            {tunerOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                className="absolute right-0 top-11 z-40 w-68 max-h-[calc(100vh-7rem)] overflow-y-auto overscroll-contain rounded-2xl border border-white/14 bg-[#070b17]/92 p-4 text-left shadow-[0_24px_70px_rgba(0,0,0,0.85)] backdrop-blur-2xl space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular text-[11px] font-semibold uppercase tracking-wider text-sky-200">
                    3D Optical Studio
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        sfx.tap();
                        // 重置参数但保留 ASCII 模式开关本身
                        setTuning((prev) => ({ ...INIT_TUNING, asciiMode: prev.asciiMode }));
                      }}
                      title={pick('重置光学参数', 'Reset optical tuning')}
                      className="press-tactile flex h-6 w-6 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setTunerOpen(false)}
                      className="press-tactile flex h-6 w-6 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5 text-[11px]">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-slate-300">
                      <span>{pick('辉光强度 (Bloom)', 'Bloom Glow')}</span>
                      <span className="font-mono-tabular text-sky-300">
                        {tuning.bloomBoost >= 0 ? `+${tuning.bloomBoost.toFixed(2)}` : tuning.bloomBoost.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-0.35}
                      max={0.75}
                      step={0.05}
                      value={tuning.bloomBoost}
                      onChange={(e) =>
                        setTuning((prev) => ({ ...prev, bloomBoost: Number(e.target.value) }))
                      }
                      className="w-full accent-sky-400 cursor-pointer"
                    />
                  </label>

                  <label className="block space-y-1">
                    <div className="flex justify-between text-slate-300">
                      <span>{pick('曝光亮度 (Exposure)', 'Exposure')}</span>
                      <span className="font-mono-tabular text-indigo-300">
                        {tuning.exposure.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.75}
                      max={1.6}
                      step={0.05}
                      value={tuning.exposure}
                      onChange={(e) =>
                        setTuning((prev) => ({ ...prev, exposure: Number(e.target.value) }))
                      }
                      className="w-full accent-indigo-400 cursor-pointer"
                    />
                  </label>

                  <label className="block space-y-1">
                    <div className="flex justify-between text-slate-300">
                      <span>{pick('自转速率 (Orbit)', 'Orbit Speed')}</span>
                      <span className="font-mono-tabular text-violet-300">
                        {tuning.orbitSpeed.toFixed(1)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={3.0}
                      step={0.2}
                      value={tuning.orbitSpeed}
                      onChange={(e) =>
                        setTuning((prev) => ({ ...prev, orbitSpeed: Number(e.target.value) }))
                      }
                      className="w-full accent-violet-400 cursor-pointer"
                    />
                  </label>
                </div>

                <div className="space-y-2.5 border-t border-white/10 pt-3 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tabular text-[11px] font-semibold uppercase tracking-wider text-violet-200">
                      {pick('ASCII 字符着色器', 'ASCII Shader')}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={tuning.asciiMode}
                      onClick={() => {
                        sfx.switch();
                        setTuning((prev) => ({ ...prev, asciiMode: !prev.asciiMode }));
                      }}
                      className={`press-tactile relative h-5 w-9 rounded-full border cursor-pointer transition-colors ${
                        tuning.asciiMode ? 'border-violet-300/60 bg-violet-500/40' : 'border-white/15 bg-white/5'
                      }`}
                      title={pick('开关 ASCII 模式', 'Toggle ASCII mode')}
                    >
                      <span
                        className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white shadow transition-[left] ${
                          tuning.asciiMode ? 'left-[18px]' : 'left-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  {tuning.asciiMode && (
                    <>
                      <label className="block space-y-1">
                        <div className="flex justify-between text-slate-300">
                          <span>{pick('字符精细度', 'Glyph Cell')}</span>
                          <span className="font-mono-tabular text-violet-300">{tuning.asciiCellSize}px</span>
                        </div>
                        <input
                          type="range"
                          min={HERO_ASCII_CELL_RANGE.min}
                          max={HERO_ASCII_CELL_RANGE.max}
                          step={1}
                          value={tuning.asciiCellSize}
                          onChange={(e) =>
                            setTuning((prev) => ({ ...prev, asciiCellSize: Number(e.target.value) }))
                          }
                          className="w-full accent-violet-400 cursor-pointer"
                        />
                      </label>

                      <div className="space-y-1">
                        <span className="text-slate-300">{pick('色板', 'Palette')}</span>
                        <div className="flex flex-wrap gap-1">
                          {HERO_ASCII_PALETTES.map((id) => {
                            const meta = ASCII_PALETTE_LABELS[id];
                            const active = tuning.asciiPalette === id;
                            return (
                              <button
                                key={id}
                                type="button"
                                onClick={() => {
                                  sfx.tap();
                                  setTuning((prev) => ({ ...prev, asciiPalette: id }));
                                }}
                                aria-pressed={active}
                                className={`press-tactile inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] cursor-pointer ${
                                  active
                                    ? 'border-violet-300/60 bg-violet-500/20 text-white'
                                    : 'border-white/10 bg-white/[0.04] text-slate-400 hover:text-white'
                                }`}
                              >
                                <span className="h-2 w-2 rounded-full" style={{ background: meta.swatch }} />
                                {pick(meta.zh, meta.en)}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <label className="flex cursor-pointer items-center justify-between text-slate-300">
                        <span>
                          {pick('方向边缘锐化', 'Edge Glyphs')}{' '}
                          <span className="font-mono-tabular text-slate-500">| / - \</span>
                        </span>
                        <input
                          type="checkbox"
                          checked={tuning.asciiEdgeBoost}
                          onChange={(e) => {
                            sfx.tap();
                            setTuning((prev) => ({ ...prev, asciiEdgeBoost: e.target.checked }));
                          }}
                          className="h-3.5 w-3.5 accent-violet-400 cursor-pointer"
                        />
                      </label>

                      <label className="block space-y-1">
                        <div className="flex justify-between text-slate-300">
                          <span>{pick('轮廓底色留底', 'Surface Underglow')}</span>
                          <span className="font-mono-tabular text-sky-300">
                            {Math.round(tuning.asciiSurfaceMix * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={HERO_ASCII_SURFACE_RANGE.min}
                          max={HERO_ASCII_SURFACE_RANGE.max}
                          step={0.05}
                          value={tuning.asciiSurfaceMix}
                          onChange={(e) =>
                            setTuning((prev) => ({ ...prev, asciiSurfaceMix: Number(e.target.value) }))
                          }
                          className="w-full accent-sky-400 cursor-pointer"
                        />
                      </label>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleExportWallpaper}
                  className="press-tactile flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-3 py-2 text-xs font-semibold text-[#05060B] shadow-[0_0_24px_rgba(129,140,248,0.35)] cursor-pointer"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>{pick('导出当前帧高清壁纸 PNG', 'Export HD 3D Wallpaper')}</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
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
