import React, { useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { useSiteContent } from '../cms/ContentContext';
import { useLocale } from '../i18n/LocaleContext';
import { SpotlightCard } from './SpotlightCard';
import { ParallaxDepth, SectionWatermark } from './ParallaxPrimitives';

export const TimelineSection: React.FC = () => {
  const { locale, pick } = useLocale();
  const { timeline } = useSiteContent();
  const sectionRef = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start 0.85', 'end 0.45'],
  });
  const railScaleX = useTransform(scrollYProgress, [0, 1], reduced ? [1, 1] : [0.06, 1]);

  return (
    <section
      ref={sectionRef}
      id="timeline"
      className="relative z-20 mx-auto w-full max-w-7xl scroll-mt-24 px-4 sm:px-8 pt-20 pb-16 sm:pt-24 sm:pb-24"
    >
      <SectionWatermark number="05" accent="violet" align="left" />

      <div className="mb-8 sm:mb-10">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-violet-300/90">
          05 // EVOLUTION
        </p>
        <h2 className="font-display mt-2 text-2xl sm:text-5xl font-bold tracking-tight text-white">
          {pick('实验室轨迹', 'Lab Evolution')}
        </h2>
      </div>

      {/* 随滚动点亮的实验室演进进度轨 */}
      <div
        aria-hidden="true"
        className="mb-6 hidden h-[2px] w-full overflow-hidden rounded-full bg-white/8 md:block"
      >
        <motion.div
          style={{ scaleX: railScaleX, transformOrigin: 'left' }}
          className="h-full w-full bg-gradient-to-r from-indigo-400 via-sky-300 to-violet-400 shadow-[0_0_16px_rgba(129,140,248,0.8)]"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-5">
        {timeline.map((item, idx) => {
          const depthOffset = idx % 3 === 0 ? 18 : idx % 3 === 1 ? -14 : 26;
          return (
            <ParallaxDepth key={item.period} offset={depthOffset} desktopOnly className="flex">
              <SpotlightCard
                initial={{ opacity: 0, y: 26, scale: 0.97 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ type: 'spring', stiffness: 255, damping: 24, delay: idx * 0.08 }}
                className="flex w-full flex-col justify-between p-5 sm:p-6"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tabular rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3 py-1 text-[11px] font-medium text-indigo-200">
                      {item.period}
                    </span>
                    <motion.span
                      initial={{ scale: 0.8 }}
                      whileInView={{ scale: 1 }}
                      className="font-mono-tabular text-xs text-slate-500"
                    >
                      0{idx + 1}
                    </motion.span>
                  </div>
                  <h3 className="mt-4 sm:mt-5 text-base sm:text-lg font-bold text-white">
                    {locale === 'zh' ? item.title : item.titleEn}
                  </h3>
                  <p className="mt-0.5 text-xs font-medium text-slate-400">{item.org}</p>
                  <p className="mt-3 text-xs sm:text-sm leading-relaxed text-slate-300/90">
                    {locale === 'zh' ? item.summary : item.summaryEn}
                  </p>
                </div>
              </SpotlightCard>
            </ParallaxDepth>
          );
        })}
      </div>
    </section>
  );
};
