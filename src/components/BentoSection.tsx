import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Aperture,
  ArrowUpRight,
  Box,
  Check,
  Code2,
  Compass,
  Copy,
  Cpu,
  Film,
  Layers,
  Music,
  Pause,
  Play,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { siteConfig, type CapabilityItem, type ProjectItem } from '../data/site';
import { useSiteContent } from '../cms/ContentContext';
import { useLocale } from '../i18n/LocaleContext';
import { SpotlightCard } from './SpotlightCard';
import { ProjectVisual } from './ProjectVisual';
import { ParallaxMediaFrame, SectionWatermark } from './ParallaxPrimitives';
import { OdometerText } from './OdometerText';
import type { CursorMode } from './CustomCursor';

interface BentoSectionProps {
  audioPlaying: boolean;
  onToggleAudio: () => void;
  sampleAudioBars?: (out: Float32Array) => number;
  onCopyEmail: () => void;
  emailCopied: boolean;
  onSelectProject: (project: ProjectItem) => void;
  onCursorModeChange: (mode: CursorMode) => void;
}

const iconMap: Record<CapabilityItem['icon'], React.FC<{ className?: string }>> = {
  film: Film,
  box: Box,
  sparkles: Sparkles,
  code: Code2,
  layers: Layers,
  aperture: Aperture,
  cpu: Cpu,
  music: Music,
  compass: Compass,
};

export const BentoSection: React.FC<BentoSectionProps> = ({
  audioPlaying,
  onToggleAudio,
  sampleAudioBars,
  onCopyEmail,
  emailCopied,
  onSelectProject,
  onCursorModeChange,
}) => {
  const { locale, pick } = useLocale();
  const { profile, projects } = useSiteContent();
  const [timeParts, setTimeParts] = useState({ hhmm: '21:08', sec: '00', date: '' });
  const [hoveredCap, setHoveredCap] = useState<CapabilityItem | null>(null);
  const eqBarRefs = useRef<Array<HTMLSpanElement | null>>([]);

  // 实时 WebAudio FFT 频谱柱（零 React 重渲染，直接写入 transform）
  useEffect(() => {
    const bars = eqBarRefs.current;
    if (!audioPlaying || !sampleAudioBars) {
      bars.forEach((el) => {
        if (el) el.style.transform = 'scaleY(0.28)';
      });
      return;
    }

    const buf = new Float32Array(24);
    let rafId = 0;
    const tick = () => {
      sampleAudioBars(buf);
      for (let i = 0; i < 24; i++) {
        const el = bars[i];
        if (el) {
          el.style.transform = `scaleY(${buf[i].toFixed(3)})`;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [audioPlaying, sampleAudioBars]);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      const tz = profile.timezone || 'Asia/Shanghai';
      const fmtTime = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(now);
      const [hh, mm, ss] = fmtTime.split(':');
      const fmtDate = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
        timeZone: tz,
        month: 'short',
        day: 'numeric',
        weekday: 'short',
      }).format(now);
      setTimeParts({ hhmm: `${hh}:${mm}`, sec: ss, date: fmtDate });
    };

    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, [locale, profile.timezone]);

  const bentoProjects = projects.filter((p) => p.featuredInBento).slice(0, 2);

  return (
    <section
      id="bento"
      className="relative z-20 mx-auto w-full max-w-7xl scroll-mt-24 px-4 sm:px-8 pt-24 pb-16 sm:pt-32 sm:pb-24"
    >
      <SectionWatermark number="01" accent="indigo" align="right" />
      {/* 区域标题 */}
      <div className="mb-8 sm:mb-10 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-indigo-300/90">
            01 // STUDIO IDENTITY
          </p>
          <h2 className="font-display mt-2 text-2xl sm:text-5xl font-bold tracking-tight text-white">
            {pick('暗黑旗舰 Bento 空间', 'Dark Flagship Bento Studio')}
          </h2>
        </div>
        <p className="max-w-md text-xs sm:text-sm text-slate-400">
          {pick(
            '移动光标触发聚光灯玻璃高光边框——集中呈现个人状态、核心能力与实时环境音景。',
            'Interactive spotlight glass cards combining founder identity, live local telemetry, core stack, and generative audio.',
          )}
        </p>
      </div>

      {/* 不对称 Bento 网格 */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:gap-5">
        {/* Card 1: 品牌/个人主名片（3D 镜面微倾 + 物理弹簧入场） */}
        <SpotlightCard
          tiltGlare
          maxTilt={4.5}
          initial={{ opacity: 0, y: 28, scale: 0.97 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ type: 'spring', stiffness: 250, damping: 24, mass: 0.85 }}
          className="md:col-span-4 md:row-span-2 flex flex-col justify-between p-5 sm:p-6"
        >
          <div className="relative mb-5 sm:mb-6 flex h-52 sm:h-56 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[#070912]">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_35%_25%,rgba(129,140,248,0.45),transparent_55%),radial-gradient(circle_at_75%_80%,rgba(56,189,248,0.35),transparent_55%)]" />
            <div className="relative h-28 w-28 sm:h-32 sm:w-32 rounded-full p-[2px] bg-gradient-to-br from-sky-300/60 via-indigo-400/40 to-fuchsia-400/50 shadow-[0_0_55px_rgba(129,140,248,0.45)]">
              <img
                src="/avatar.svg"
                alt={`${profile.ownerName} · ${profile.brandCn}`}
                className="h-full w-full rounded-full object-cover"
              />
              <span className="absolute bottom-0.5 right-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#070912] bg-emerald-400">
                <span className="h-2 w-2 rounded-full bg-white animate-ping" />
              </span>
            </div>
            <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-[11px] text-slate-300/90">
              <span className="font-mono-tabular tracking-wider">{profile.ownerName}</span>
              <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-emerald-300">
                {profile.availability}
              </span>
            </div>
          </div>

          <div className="space-y-2.5 sm:space-y-3">
            <div>
              <h3 className="text-xl font-bold text-white">
                {profile.ownerName}{' '}
                <span className="text-indigo-300 font-medium text-base">
                  · {locale === 'zh' ? profile.brandCn : profile.brand}
                </span>
              </h3>
              <p className="text-xs tracking-wide text-slate-400 mt-0.5">
                {locale === 'zh' ? profile.ownerRole : profile.ownerRoleEn}
              </p>
            </div>
            <p className="text-xs sm:text-sm leading-relaxed text-slate-300/90">
              {locale === 'zh' ? profile.bio : profile.bioEn}
            </p>
          </div>

          <div className="mt-5 sm:mt-6 flex items-center justify-between gap-3 border-t border-white/8 pt-4">
            <motion.button
              layout
              type="button"
              onClick={onCopyEmail}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className={`press-tactile inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium cursor-pointer ${
                emailCopied
                  ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/12 bg-white/[0.06] text-white hover:bg-white/12'
              }`}
            >
              {emailCopied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-300">{pick('已复制邮箱', 'Email Copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-indigo-300" />
                  <span>{pick('复制联系邮箱', 'Copy Email')}</span>
                </>
              )}
            </motion.button>

            <a
              href={profile.githubUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white transition-colors"
            >
              <span>GitHub</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </SpotlightCard>

        {/* Card 2: 实时城市机械滚动码表时钟 */}
        <SpotlightCard
          initial={{ opacity: 0, y: 28, scale: 0.97 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ type: 'spring', stiffness: 250, damping: 24, delay: 0.06 }}
          className="md:col-span-4 flex flex-col justify-between p-5 sm:p-6"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">
              {profile.city} · {profile.utcLabel}
            </span>
            <span className="flex items-center gap-1.5 text-[11px] text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_12px_#34d399]" />
              LIVE
            </span>
          </div>

          <div className="my-3 sm:my-4 flex items-baseline gap-1.5">
            <OdometerText
              value={timeParts.hhmm}
              className="text-4xl sm:text-6xl font-bold tracking-tight text-white"
            />
            <OdometerText
              value={`:${timeParts.sec}`}
              className="text-lg sm:text-xl font-medium text-indigo-300/85"
            />
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{timeParts.date}</span>
            <span className="text-slate-500">{pick('创作在线中', 'Building online')}</span>
          </div>
        </SpotlightCard>

        {/* Card 3: Core Stack 3x3 发光能力徽章 */}
        <SpotlightCard
          initial={{ opacity: 0, y: 28, scale: 0.97 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ type: 'spring', stiffness: 250, damping: 24, delay: 0.12 }}
          className="md:col-span-4 md:row-span-2 flex flex-col justify-between p-5 sm:p-6"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-white">Core Stack</h3>
            <span className="text-[11px] font-mono-tabular text-indigo-300/90">
              {hoveredCap
                ? locale === 'zh'
                  ? hoveredCap.label
                  : hoveredCap.labelEn
                : '9 DISCIPLINES'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
            {siteConfig.capabilities.map((cap) => {
              const Icon = iconMap[cap.icon];
              const isSelected = hoveredCap?.id === cap.id;
              return (
                <button
                  key={cap.id}
                  type="button"
                  onClick={() => setHoveredCap(cap)}
                  onMouseEnter={() => setHoveredCap(cap)}
                  onFocus={() => setHoveredCap(cap)}
                  onMouseLeave={() => setHoveredCap(null)}
                  className={`press-tactile group flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-2.5 sm:p-3.5 cursor-pointer ${
                    isSelected
                      ? 'border-indigo-400/55 bg-indigo-500/15 shadow-[0_0_24px_rgba(129,140,248,0.28)]'
                      : 'border-white/8 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]'
                  }`}
                >
                  <Icon className="h-5 w-5 text-slate-200 group-hover:text-indigo-200 transition-colors" />
                  <span className="text-[10px] sm:text-[11px] font-medium text-center text-slate-300 group-hover:text-white leading-tight">
                    {locale === 'zh' ? cap.label : cap.labelEn}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-4 rounded-xl border border-white/8 bg-black/30 px-3.5 py-2.5 text-xs text-slate-300 min-h-[42px] flex items-center">
            {hoveredCap ? (
              <span>
                <strong className="text-white">
                  {locale === 'zh' ? hoveredCap.label : hoveredCap.labelEn}
                  {pick('：', ': ')}
                </strong>
                {locale === 'zh' ? hoveredCap.shortDesc : hoveredCap.shortDescEn}
              </span>
            ) : (
              <span className="text-slate-400">
                {pick('悬停或点击图标查看技能方向', 'Hover or tap any icon to inspect discipline')}
              </span>
            )}
          </div>
        </SpotlightCard>

        {/* Card 4: Web Audio 实时合成暗黑氛围音乐波形卡（播放时自动点亮流光弥散边框） */}
        <SpotlightCard
          conicGlow={audioPlaying}
          initial={{ opacity: 0, y: 28, scale: 0.97 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ type: 'spring', stiffness: 250, damping: 24, delay: 0.16 }}
          className="md:col-span-4 flex flex-col justify-between p-5"
        >
          <div className="flex items-center gap-3.5">
            <div className="relative flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/12 bg-gradient-to-br from-indigo-500/40 via-slate-900 to-sky-500/30">
              <Volume2
                className={`h-6 w-6 transition-colors ${
                  audioPlaying ? 'text-indigo-200' : 'text-slate-400'
                }`}
              />
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">
                {siteConfig.ambientTrack.title}
              </p>
              <p className="truncate text-xs text-slate-400">
                {locale === 'zh'
                  ? siteConfig.ambientTrack.artist
                  : siteConfig.ambientTrack.artistEn}
              </p>
              <div className="mt-0.5 flex items-center gap-2">
                <p className="font-mono-tabular text-[10px] uppercase tracking-wider text-indigo-300/80">
                  {siteConfig.ambientTrack.bpm}
                </p>
                {audioPlaying && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/30 bg-sky-400/12 px-1.5 py-0.5 text-[9px] font-medium text-sky-200">
                    <span className="h-1 w-1 rounded-full bg-sky-300 animate-pulse" />
                    {pick('3D 声画同步', '3D Reactive')}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleAudio}
              onMouseEnter={() => onCursorModeChange('play')}
              onMouseLeave={() => onCursorModeChange('default')}
              className="press-tactile flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#05060B] hover:scale-105 shadow-[0_0_24px_rgba(255,255,255,0.3)] cursor-pointer"
              aria-label={audioPlaying ? pick('暂停氛围音景', 'Pause ambient synth') : pick('播放氛围音景', 'Play ambient synth')}
            >
              {audioPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
            </button>

            <div className="flex flex-1 items-center justify-between gap-1 h-9 px-1">
              {Array.from({ length: 24 }).map((_, i) => (
                <span
                  key={i}
                  ref={(el) => {
                    eqBarRefs.current[i] = el;
                  }}
                  style={{
                    height: '100%',
                    transform: 'scaleY(0.28)',
                    transformOrigin: 'center',
                    willChange: audioPlaying ? 'transform' : undefined,
                  }}
                  className={`w-1 rounded-full transition-colors ${
                    audioPlaying
                      ? 'bg-gradient-to-t from-indigo-500 via-violet-300 to-sky-300'
                      : 'bg-slate-600/60'
                  }`}
                />
              ))}
            </div>
          </div>
        </SpotlightCard>

        {/* Card 5: 核心量化亮点横条 */}
        <SpotlightCard
          initial={{ opacity: 0, y: 28, scale: 0.97 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ type: 'spring', stiffness: 250, damping: 24, delay: 0.2 }}
          className="md:col-span-5 flex items-center justify-around gap-3 p-5 sm:p-6"
        >
          {siteConfig.metrics.map((m) => (
            <div key={m.label} className="text-center">
              <div className="font-display text-2xl sm:text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-b from-white to-indigo-300">
                {m.value}
              </div>
              <div className="mt-1 text-[11px] sm:text-xs text-slate-400">
                {locale === 'zh' ? m.label : m.labelEn}
              </div>
            </div>
          ))}
        </SpotlightCard>

        {/* Card 6 & 7: Bento 精选快览双卡 */}
        <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4 md:gap-5">
          {bentoProjects.map((project, index) => (
            <SpotlightCard
              key={project.id}
              tiltGlare
              maxTilt={5}
              tactilePress
              initial={{ opacity: 0, y: 28, scale: 0.97 }}
              whileInView={{ opacity: 1, y: 0, scale: 1 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ type: 'spring', stiffness: 250, damping: 24, delay: 0.24 + index * 0.06 }}
              onClick={() => onSelectProject(project)}
              onMouseEnter={() => onCursorModeChange('view')}
              onMouseLeave={() => onCursorModeChange('default')}
              className="group cursor-pointer p-3 flex flex-col justify-between"
            >
              <div className="relative h-32 w-full overflow-hidden rounded-2xl">
                <ParallaxMediaFrame offset={15} scale={1.12}>
                  <div className="h-full w-full transition-transform duration-500 group-hover:scale-105">
                    <ProjectVisual
                      preset={project.visualPreset}
                      coverImage={project.coverImage}
                      alt={project.title}
                    />
                  </div>
                </ParallaxMediaFrame>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 px-1">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{project.title}</p>
                  <p className="truncate text-xs text-slate-400">
                    {locale === 'zh' ? project.subtitle : project.subtitleEn}
                  </p>
                </div>
                <span className="shrink-0 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-medium text-indigo-200">
                  {project.category}
                </span>
              </div>
            </SpotlightCard>
          ))}
        </div>
      </div>
    </section>
  );
};
