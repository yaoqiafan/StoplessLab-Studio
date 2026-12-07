import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Link2,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { TOOL_REGISTRY } from '../tools/registry';
import { getCategoryAccent, ToolIcon } from '../tools/ToolIcon';
import { useLocale } from '../i18n/LocaleContext';
import { loadUserPrefs, saveUserPrefs } from '../utils/userPrefs';
import { WorkbenchChromeContext, type WorkbenchChrome } from './workbenchChrome';

const SIDEBAR_COLLAPSED_KEY = 'stopless_toolkit_sidebar_collapsed_v1';

interface ToolkitWorkbenchModalProps {
  activeToolId: string | null;
  onSelectTool: (toolId: string) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const MOBILE_CHIP_LABELS: Record<string, { zh: string; en: string }> = {
  vault: { zh: '项目笔记', en: 'Vault' },
  reader: { zh: '万能阅读', en: 'Reader' },
  sketch: { zh: '架构画板', en: 'Sketch' },
  modbus: { zh: '工控报文', en: 'Modbus' },
  json: { zh: 'JSON 代码', en: 'JSON' },
  image: { zh: '图片压缩', en: 'Image' },
  color: { zh: '配色对比', en: 'Color' },
  timestamp: { zh: '时间戳/密钥', en: 'Time/UUID' },
  focus: { zh: '番茄待办', en: 'Focus' },
};

export const ToolkitWorkbenchModal: React.FC<ToolkitWorkbenchModalProps> = ({
  activeToolId,
  onSelectTool,
  onClose,
  onNotify,
}) => {
  const { locale, pick } = useLocale();
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [expanded, setExpandedState] = useState<boolean>(() => loadUserPrefs().toolkitExpanded);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => loadUserPrefs().sidebarCollapsed,
  );
  const mobileChipRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  // 专注模式：由工具发起（如阅读器），隐藏标题栏 / 右侧列表 / 四周留白；切换或关闭工具时自动退出
  const [focus, setFocus] = useState<boolean>(false);
  const focusRef = useRef(focus);
  focusRef.current = focus;
  useEffect(() => {
    setFocus(false);
  }, [activeToolId]);
  const chrome = useMemo<WorkbenchChrome>(() => ({ focus, setFocus }), [focus]);

  const toggleExpanded = () => {
    setExpandedState((prev) => {
      const next = !prev;
      saveUserPrefs({ toolkitExpanded: next });
      return next;
    });
  };

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      saveUserPrefs({ sidebarCollapsed: next });
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const activeTool = useMemo(
    () => (activeToolId ? TOOL_REGISTRY.find((t) => t.id === activeToolId) ?? null : null),
    [activeToolId],
  );

  // 手机端切换或直达工具时，自动将当前工具标签居中滚入可视区域
  useEffect(() => {
    if (!activeToolId) return;
    const chip = mobileChipRefs.current[activeToolId];
    if (chip) {
      window.setTimeout(() => {
        chip.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }, 60);
    }
  }, [activeToolId]);

  const filteredTools = useMemo(() => {
    const q = sidebarQuery.trim().toLowerCase();
    if (!q) return TOOL_REGISTRY;
    return TOOL_REGISTRY.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.nameEn.toLowerCase().includes(q) ||
        t.badge.toLowerCase().includes(q) ||
        t.keywords.some((k) => k.toLowerCase().includes(q)),
    );
  }, [sidebarQuery]);

  useEffect(() => {
    if (!activeTool) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      // 中文输入法组字时按 Esc 是取消候选词，不应关闭工作台
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
      // 专注模式下 Esc 先退出专注，再按一次才关闭工作台
      if (focusRef.current) setFocus(false);
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeTool, onClose]);

  const handleCopyDeepLink = () => {
    if (!activeTool) return;
    const url = `${window.location.origin}${window.location.pathname}#tool/${activeTool.id}`;
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(url);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
    onNotify(`${pick('已复制直达书签链接：', 'Copied tool bookmark: ')}#tool/${activeTool.id}`);
  };

  const ActiveComponent = activeTool?.component;
  const activeAccent = activeTool ? getCategoryAccent(activeTool.category) : null;

  return (
    <AnimatePresence>
      {activeTool && ActiveComponent && activeAccent && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/82 backdrop-blur-lg transition-[padding] duration-200 ${
            focus ? 'p-0' : expanded ? 'p-0 sm:p-1.5' : 'p-0 sm:p-6'
          }`}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.985, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.985, y: 10 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={locale === 'zh' ? activeTool.name : activeTool.nameEn}
            className={`toolkit-workbench flex flex-col overflow-hidden bg-[#090c17]/98 shadow-[0_32px_100px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.1)] transition-all ${
              focus
                ? 'h-[100dvh] w-full max-w-none rounded-none border-0'
                : expanded
                ? 'h-[100dvh] w-full rounded-none border-0 sm:h-[calc(100dvh-12px)] sm:w-[calc(100vw-12px)] sm:max-w-none sm:rounded-2xl sm:border sm:border-white/15'
                : 'h-[100dvh] w-full rounded-none border-0 sm:h-[88vh] sm:w-full sm:max-w-6xl sm:rounded-3xl sm:border sm:border-white/15'
            }`}
          >
            {/* 顶部工作台标题栏（默认全屏高效留白，手机端紧凑原生质感） */}
            <div className={`${focus ? 'hidden' : 'flex'} shrink-0 items-center justify-between gap-2.5 border-b border-white/10 bg-white/[0.025] px-3.5 py-2.5 sm:px-5 sm:py-2.5`}>
              <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                <div
                  className={`flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border ${activeAccent.iconBox}`}
                >
                  <ToolIcon icon={activeTool.icon} className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-sm sm:text-base font-bold text-white">
                      {locale === 'zh' ? activeTool.name : activeTool.nameEn}
                    </h3>
                    <span
                      className={`hidden sm:inline-flex font-mono-tabular rounded-full border px-2 py-0.5 text-[10px] ${activeAccent.badge}`}
                    >
                      {activeTool.badge}
                    </span>
                  </div>
                  <p className="hidden sm:block truncate text-xs text-slate-400">
                    {locale === 'zh' ? activeTool.shortDesc : activeTool.shortDescEn}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                <motion.button
                  layout
                  type="button"
                  onClick={handleCopyDeepLink}
                  transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                  className={`press-tactile inline-flex h-10 min-w-10 sm:min-w-0 sm:h-auto items-center justify-center gap-1.5 rounded-full border px-2.5 sm:px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    copiedLink
                      ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                      : 'border-white/12 bg-white/[0.05] text-slate-200 hover:border-sky-300/40 hover:bg-white/10 hover:text-white'
                  }`}
                  title={pick('复制此工具的直达书签链接', 'Copy direct bookmark link')}
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-300" />
                      <span className="hidden sm:inline">{pick('已复制链接', 'Copied')}</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="h-3.5 w-3.5 text-sky-300" />
                      <span className="hidden sm:inline">{pick('复制直达链接', 'Copy Link')}</span>
                    </>
                  )}
                </motion.button>
                <button
                  type="button"
                  onClick={toggleSidebarCollapsed}
                  aria-label={
                    sidebarCollapsed
                      ? pick('展开右侧工具列表', 'Expand tool list')
                      : pick('向右收起工具列表', 'Collapse tool list right')
                  }
                  title={
                    sidebarCollapsed
                      ? pick('展开右侧工具列表', 'Expand tool list')
                      : pick('向右收起工具列表', 'Collapse tool list right')
                  }
                  className="press-tactile hidden md:inline-flex h-8 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-2.5 text-xs font-medium text-slate-300 hover:border-sky-300/40 hover:bg-white/12 hover:text-white cursor-pointer"
                >
                  {sidebarCollapsed ? (
                    <>
                      <PanelRightOpen className="h-3.5 w-3.5 text-sky-300" />
                      <span>{pick('工具列表', 'Tools')}</span>
                    </>
                  ) : (
                    <>
                      <PanelRightClose className="h-3.5 w-3.5 text-slate-300" />
                      <span>{pick('收起列表', 'Hide List')}</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={toggleExpanded}
                  aria-label={expanded ? pick('退出宽屏', 'Restore size') : pick('宽屏展开', 'Expand workspace')}
                  title={expanded ? pick('退出宽屏', 'Restore size') : pick('宽屏展开', 'Expand workspace')}
                  className="press-tactile hidden sm:flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
                >
                  {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={pick('关闭工具箱', 'Close workbench')}
                  className="press-tactile flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 手机端横向工具快速切换条（选中项自动居中滚入视野） */}
            <div className={`${focus ? 'hidden' : 'flex'} shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/10 bg-black/30 px-3 py-2 md:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}>
              {TOOL_REGISTRY.map((tool) => {
                const isActive = tool.id === activeTool.id;
                const chip = MOBILE_CHIP_LABELS[tool.id];
                return (
                  <button
                    key={tool.id}
                    ref={(el) => {
                      mobileChipRefs.current[tool.id] = el;
                    }}
                    type="button"
                    onClick={() => onSelectTool(tool.id)}
                    className={`press-tactile inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium cursor-pointer ${
                      isActive
                        ? 'bg-gradient-to-r from-sky-200 via-white to-indigo-200 text-[#05060B] font-semibold shadow-[0_0_16px_rgba(56,189,248,0.3)]'
                        : 'border border-white/10 bg-white/[0.04] text-slate-300'
                    }`}
                  >
                    <ToolIcon icon={tool.icon} className="h-3.5 w-3.5" />
                    <span className="whitespace-nowrap">
                      {chip
                        ? locale === 'zh'
                          ? chip.zh
                          : chip.en
                        : locale === 'zh'
                          ? tool.name.slice(0, 4)
                          : tool.nameEn.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 主工作区：左侧活跃工具画布 + 右侧可向右收起折叠的工具列表（桌面端） */}
            <div className="relative flex min-h-0 flex-1 overflow-hidden">
              {/* 活跃工具渲染区（手机端防背景联动滚动 + 底部安全区留白） */}
              <div
                className={`flex-1 min-w-0 overflow-y-auto overscroll-contain ${
                  focus
                    ? 'p-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] sm:p-2'
                    : activeTool.dense
                      ? 'p-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-3'
                      : 'p-3.5 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:p-6'
                }`}
              >
                <Suspense
                  fallback={
                    <div className="flex h-64 flex-col items-center justify-center gap-3 text-slate-400">
                      <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/15 border-t-sky-300" />
                      <span className="text-xs">
                        {pick('正在按需加载工具模块...', 'Loading tool module...')}
                      </span>
                    </div>
                  }
                >
                  <WorkbenchChromeContext.Provider value={chrome}>
                    <ActiveComponent key={activeTool.id} onNotify={onNotify} />
                  </WorkbenchChromeContext.Provider>
                </Suspense>
              </div>

              {/* 桌面端右侧边栏折叠把手（贴边微悬浮，一键向右收起 / 向左展开） */}
              <div className={`hidden shrink-0 items-center ${focus ? '' : 'md:flex'}`}>
                <button
                  type="button"
                  onClick={toggleSidebarCollapsed}
                  aria-label={
                    sidebarCollapsed
                      ? pick('向左展开工具列表', 'Expand tool list')
                      : pick('向右收起工具列表', 'Collapse tool list right')
                  }
                  title={
                    sidebarCollapsed
                      ? pick('展开右侧工具列表', 'Expand tool list')
                      : pick('向右收起工具列表', 'Collapse tool list right')
                  }
                  className="group relative z-10 -mr-px flex h-14 w-4.5 items-center justify-center rounded-l-xl border border-r-0 border-white/12 bg-[#0d1224]/95 text-slate-400 shadow-[-4px_0_16px_rgba(0,0,0,0.45)] hover:border-sky-400/45 hover:bg-sky-500/15 hover:text-sky-200 transition-colors cursor-pointer"
                >
                  {sidebarCollapsed ? (
                    <ChevronLeft className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              {/* 右侧工具列表抽屉（平滑向右收起至 0px，释放完整写作宽度） */}
              <aside
                aria-hidden={sidebarCollapsed}
                className={`hidden ${focus ? '' : 'md:flex'} shrink-0 flex-col overflow-hidden bg-black/30 transition-[width,opacity,border-color] duration-200 ease-out ${
                  sidebarCollapsed
                    ? 'w-0 border-l-0 opacity-0 pointer-events-none'
                    : 'w-64 border-l border-white/10 opacity-100'
                }`}
              >
                <div className="flex h-full w-64 flex-col p-3">
                  <div className="flex items-center gap-1.5">
                    <div className="flex flex-1 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
                      <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <input
                        value={sidebarQuery}
                        onChange={(e) => setSidebarQuery(e.target.value)}
                        placeholder={pick('筛选工具...', 'Filter tools...')}
                        className="w-full bg-transparent text-xs text-white placeholder-slate-500 outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={toggleSidebarCollapsed}
                      title={pick('向右收起', 'Collapse right')}
                      aria-label={pick('向右收起工具列表', 'Collapse tool list right')}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-400 hover:border-sky-300/40 hover:bg-white/10 hover:text-white cursor-pointer transition-colors"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-3 flex-1 space-y-1 overflow-y-auto pr-0.5">
                    {filteredTools.map((tool) => {
                      const isActive = tool.id === activeTool.id;
                      const accent = getCategoryAccent(tool.category);
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          onClick={() => onSelectTool(tool.id)}
                          className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors cursor-pointer ${
                            isActive
                              ? 'border border-sky-300/35 bg-sky-500/12 text-white shadow-[0_0_20px_rgba(56,189,248,0.12)]'
                              : 'border border-transparent text-slate-300 hover:bg-white/[0.05] hover:text-white'
                          }`}
                        >
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${accent.iconBox}`}
                          >
                            <ToolIcon icon={tool.icon} className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold">
                              {locale === 'zh' ? tool.name : tool.nameEn}
                            </div>
                            <div className="font-mono-tabular truncate text-[10px] text-slate-500">
                              {tool.badge}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] px-3 py-2 text-[11px] text-emerald-200/90">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span>{pick('纯本地计算 · 零数据上传', 'Local-only · Zero upload')}</span>
                  </div>
                </div>
              </aside>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
