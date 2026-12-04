import React from 'react';
import { motion } from 'framer-motion';
import { useSiteContent } from '../cms/ContentContext';
import { useLocale } from '../i18n/LocaleContext';
import { SpotlightCard } from './SpotlightCard';

export const TimelineSection: React.FC = () => {
  const { locale, pick } = useLocale();
  const { timeline } = useSiteContent();

  return (
    <section
      id="timeline"
      className="relative z-20 mx-auto w-full max-w-7xl scroll-mt-24 px-4 sm:px-8 pt-20 pb-16 sm:pt-24 sm:pb-24"
    >
      <div className="mb-8 sm:mb-10">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-violet-300/90">
          05 // EVOLUTION
        </p>
        <h2 className="font-display mt-2 text-2xl sm:text-5xl font-bold tracking-tight text-white">
          {pick('实验室轨迹', 'Lab Evolution')}
        </h2>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-5">
        {timeline.map((item, idx) => (
          <SpotlightCard
            key={item.period}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.55, delay: idx * 0.1 }}
            className="flex flex-col justify-between p-5 sm:p-6"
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
        ))}
      </div>
    </section>
  );
};
