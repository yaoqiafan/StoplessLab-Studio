import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, CheckCircle2, Download, ShieldCheck, Wrench } from 'lucide-react';
import { TOOL_CATEGORIES, TOOL_REGISTRY } from '../tools/registry';
import { getCategoryAccent, ToolIcon } from '../tools/ToolIcon';
import type { ToolCategory } from '../tools/types';
import { useLocale } from '../i18n/LocaleContext';
import { sfx } from '../utils/sfx';
import { SpotlightCard } from './SpotlightCard';
import { SectionWatermark } from './ParallaxPrimitives';
import type { CursorMode } from './CustomCursor';

interface ToolkitSectionProps {
  onOpenTool: (toolId: string) => void;
  onCursorModeChange: (mode: CursorMode) => void;
  pwaInstalled?: boolean;
  onInstallPwa?: () => void;
}

export const ToolkitSection: React.FC<ToolkitSectionProps> = ({
  onOpenTool,
  onCursorModeChange,
  pwaInstalled = false,
  onInstallPwa,
}) => {
  const { locale, pick } = useLocale();
  const [activeCategory, setActiveCategory] = useState<'all' | ToolCategory>('all');

  const filteredTools = useMemo(() => {
    if (activeCategory === 'all') return TOOL_REGISTRY;
    return TOOL_REGISTRY.filter((t) => t.category === activeCategory);
  }, [activeCategory]);

  return (
    <section
      id="tools"
      className="relative z-20 mx-auto w-full max-w-7xl scroll-mt-24 px-4 sm:px-8 pt-24 pb-16 sm:pt-32 sm:pb-24"
    >
      <SectionWatermark number="03" accent="sky" align="left" />
      <div className="mb-8 sm:mb-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-sky-300/90">
              03 // STOPLESS TOOLKIT
            </p>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
              <ShieldCheck className="h-3 w-3" />
              {pick('100% 本地运行 · 隐私零上传', '100% Local · Zero Upload')}
            </span>
          </div>

          <h2 className="font-display mt-2 text-2xl sm:text-5xl font-bold tracking-tight text-white">
            {pick('无限实验室 · 每日工具箱', 'Stopless Daily Toolkit')}
          </h2>

          <p className="mt-2 max-w-2xl text-xs sm:text-sm text-slate-400">
            {pick(
              '为工控硬件、日常研发与专注心流打造的常驻纯前端工具集。按需懒加载、零服务端开销，每个工具均支持书签直达。',
              'Everyday browser-native utilities for industrial protocols, dev workflows, media, and deep focus—lazily loaded with zero backend.',
            )}
          </p>
        </div>

        {/* 分类筛选胶囊（手机端单行横向滑动，不折行） */}
        <div className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.03] p-1.5 backdrop-blur-md sm:flex-wrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TOOL_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`press-tactile relative shrink-0 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  active ? 'text-[#05060B]' : 'text-slate-300 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="toolkitCategoryPill"
                    transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-sky-200 via-white to-indigo-200 shadow-[0_0_20px_rgba(56,189,248,0.35)]"
                  />
                )}
                <span className="relative z-10">
                  {locale === 'zh' ? cat.label : cat.labelEn}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 工具启动器矩阵 */}
      <motion.div layout className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 md:gap-5">
        <AnimatePresence mode="popLayout">
          {filteredTools.map((tool, idx) => {
            const accent = getCategoryAccent(tool.category);
            return (
              <SpotlightCard
                key={tool.id}
                layout
                conicGlow={tool.id === 'vault'}
                tiltGlare
                maxTilt={4.5}
                tactilePress
                initial={{ opacity: 0, y: 22, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                whileHover={{ y: -4 }}
                transition={{ type: 'spring', stiffness: 270, damping: 24, delay: idx * 0.045 }}
                onClick={() => onOpenTool(tool.id)}
                onMouseEnter={() => onCursorModeChange('view')}
                onMouseLeave={() => onCursorModeChange('default')}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenTool(tool.id);
                  }
                }}
                className="group flex cursor-pointer flex-col justify-between p-4 sm:p-6"
              >
                <div>
                  <div className="flex items-start justify-between gap-2.5">
                    <div
                      className={`flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl border ${accent.iconBox} shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`}
                    >
                      <ToolIcon icon={tool.icon} className="h-4 w-4 sm:h-5 sm:w-5" />
                    </div>
                    <span
                      className={`font-mono-tabular rounded-full border px-2 sm:px-2.5 py-0.5 text-[10px] font-medium ${accent.badge}`}
                    >
                      {tool.badge}
                    </span>
                  </div>

                  <h3 className="mt-3 sm:mt-4 text-sm sm:text-lg font-bold text-white group-hover:text-sky-100 transition-colors">
                    {locale === 'zh' ? tool.name : tool.nameEn}
                  </h3>

                  <p className="mt-1.5 sm:mt-2 line-clamp-2 sm:line-clamp-none text-xs sm:text-sm leading-relaxed text-slate-400">
                    {locale === 'zh' ? tool.shortDesc : tool.shortDescEn}
                  </p>
                </div>

                <div className="mt-3.5 sm:mt-5 flex items-center justify-between border-t border-white/8 pt-2.5 sm:pt-3.5 text-xs">
                  <span className="font-mono-tabular text-[11px] text-slate-500">
                    #tool/{tool.id}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-indigo-200 group-hover:text-white transition-colors">
                    <span>{pick('打开工作台', 'Launch')}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </div>
              </SpotlightCard>
            );
          })}
        </AnimatePresence>
      </motion.div>

      {/* 可扩展架构提示条 */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/8 bg-white/[0.02] px-4 py-3 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <Wrench className="h-3.5 w-3.5 text-sky-300 shrink-0" />
          <span>
            {pick(
              '插件化注册架构：随时按 Ctrl / ⌘ + K 搜索工具名称，或将 #tool/modbus 等地址加入浏览器书签栏每日秒开。',
              'Modular registry: press Ctrl / ⌘ + K to jump into any tool, or bookmark #tool/<id> for instant daily access.',
            )}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onInstallPwa && (
            <button
              type="button"
              onClick={() => {
                sfx.pop();
                onInstallPwa();
              }}
              className={`press-tactile inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium cursor-pointer ${
                pwaInstalled
                  ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
                  : 'border-indigo-400/35 bg-indigo-500/12 text-indigo-100 hover:border-sky-300/50 hover:bg-indigo-500/22'
              }`}
            >
              {pwaInstalled ? (
                <>
                  <CheckCircle2 className="h-3 w-3 text-emerald-300" />
                  <span>{pick('已安装离线 App', 'Installed as App')}</span>
                </>
              ) : (
                <>
                  <Download className="h-3 w-3 text-sky-300" />
                  <span>{pick('安装离线桌面版 (PWA)', 'Install Offline App')}</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              sfx.pop();
              onOpenTool(TOOL_REGISTRY[0].id);
            }}
            className="press-tactile inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-3 py-1 text-[11px] font-medium text-white hover:border-sky-300/40 hover:bg-white/10 cursor-pointer"
          >
            <span>{pick('进入全部工具工作台', 'Open Full Workbench')}</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
      </div>
    </section>
  );
};
