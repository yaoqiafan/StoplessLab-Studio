import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useScroll, useSpring } from 'framer-motion';
import { siteConfig, type ProjectItem } from './data/site';
import type { LabNoteItem } from './data/notes';
import { FloatingNav, type NavSectionId } from './components/FloatingNav';
import { HeroSection } from './components/HeroSection';
import { BentoSection } from './components/BentoSection';
import { WorksSection } from './components/WorksSection';
import { ToolkitSection } from './components/ToolkitSection';
import { LabNotesSection } from './components/LabNotesSection';
import { TimelineSection } from './components/TimelineSection';
import { FooterSection } from './components/FooterSection';
import { ProjectModal } from './components/ProjectModal';
import { NoteModal } from './components/NoteModal';
import { ShareCardModal } from './components/ShareCardModal';
import { ToolkitWorkbenchModal } from './components/ToolkitWorkbenchModal';
import { CommandPalette } from './components/CommandPalette';
import { CustomCursor, type CursorMode } from './components/CustomCursor';
import { BackToTop } from './components/BackToTop';
import type { HeroModelId } from './data/heroModels';
import { TOOL_REGISTRY } from './tools/registry';
import { useAmbientAudio } from './hooks/useAmbientAudio';
import { useGitHubStats, type GitHubRepoStats } from './hooks/useGitHubStats';
import { LocaleProvider, useLocale } from './i18n/LocaleContext';

function parseToolIdFromHash(hash: string): string | null {
  const match = hash.match(/^#tool\/([a-z0-9-]+)$/i);
  if (!match) return null;
  const id = match[1].toLowerCase();
  return TOOL_REGISTRY.some((t) => t.id === id) ? id : null;
}

function AppShell() {
  const { pick } = useLocale();
  const [activeSection, setActiveSection] = useState<NavSectionId>('hero');
  const [selectedProject, setSelectedProject] = useState<ProjectItem | null>(null);
  const [selectedNote, setSelectedNote] = useState<LabNoteItem | null>(null);
  const [activeToolId, setActiveToolId] = useState<string | null>(() =>
    typeof window !== 'undefined' ? parseToolIdFromHash(window.location.hash) : null,
  );
  const [shareOpen, setShareOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [heroModel, setHeroModel] = useState<HeroModelId>('mobius');
  const [autoRotate, setAutoRotate] = useState(true);
  const [cursorMode, setCursorMode] = useState<CursorMode>('default');
  const [emailCopied, setEmailCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const { playing: audioPlaying, toggle: toggleAudio } = useAmbientAudio();

  const { repoSlugs, initialGitHubStats } = useMemo(() => {
    const slugs: string[] = [];
    const init: Record<string, GitHubRepoStats> = {};
    for (const p of siteConfig.projects) {
      if (p.githubRepo) {
        slugs.push(p.githubRepo);
        init[p.githubRepo] = {
          stars: p.stars ?? 0,
          forks: p.forks ?? 0,
          language: p.language,
        };
      }
    }
    return { repoSlugs: slugs, initialGitHubStats: init };
  }, []);

  const githubStats = useGitHubStats(repoSlugs, initialGitHubStats);

  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 30,
    restDelta: 0.001,
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  const handleCopyEmail = useCallback(() => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(siteConfig.email);
    }
    setEmailCopied(true);
    showToast(`${pick('已复制邮箱：', 'Email copied: ')}${siteConfig.email}`);
    window.setTimeout(() => setEmailCopied(false), 2200);
  }, [pick, showToast]);

  const handleOpenTool = useCallback((toolId: string) => {
    setActiveToolId(toolId);
    const targetHash = `#tool/${toolId}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}${targetHash}`,
      );
    }
  }, []);

  const handleCloseTool = useCallback(() => {
    setActiveToolId(null);
    if (window.location.hash.startsWith('#tool/')) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`,
      );
    }
  }, []);

  // 监听 #tool/<id> 书签直达与外部 hash 变更
  useEffect(() => {
    const onHashChange = () => {
      const id = parseToolIdFromHash(window.location.hash);
      if (id) setActiveToolId(id);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // 全局 Cmd/Ctrl + K 打开命令面板
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 滚动监听高亮当前导航板块
  useEffect(() => {
    const sectionIds: NavSectionId[] = [
      'hero',
      'bento',
      'works',
      'tools',
      'notes',
      'timeline',
      'contact',
    ];
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target.id) {
          setActiveSection(visible[0].target.id as NavSectionId);
        }
      },
      { rootMargin: '-25% 0px -45% 0px', threshold: [0.1, 0.35, 0.6] },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="relative min-h-screen bg-[#05060B] text-white">
      {/* 极细胶片颗粒滤镜 */}
      <div className="noise-overlay" aria-hidden="true" />

      {/* 桌面端自定义悬浮状态光标 */}
      <CustomCursor mode={cursorMode} />

      {/* 右侧极简垂直滚动进度轨 */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed right-4 top-1/2 z-30 hidden h-44 w-[2px] -translate-y-1/2 overflow-hidden rounded-full bg-white/10 lg:block"
      >
        <motion.div
          style={{ scaleY: smoothProgress, transformOrigin: 'top' }}
          className="h-full w-full rounded-full bg-gradient-to-b from-indigo-300 via-white to-sky-300 shadow-[0_0_12px_rgba(129,140,248,0.9)]"
        />
      </div>

      {/* 悬浮回到顶部按钮（桌面 & 手机端） */}
      <BackToTop />

      {/* 悬浮毛玻璃导航（含中英切换） */}
      <FloatingNav
        activeSection={activeSection}
        onOpenCommandPalette={() => setCommandOpen(true)}
      />

      <main>
        {/* 4 款可选电影级半透明光学折射 3D 首屏 */}
        <HeroSection
          modelId={heroModel}
          onSelectModel={setHeroModel}
          autoRotate={autoRotate}
          onToggleAutoRotate={() => setAutoRotate((v) => !v)}
          onSelectProject={setSelectedProject}
          onCursorModeChange={setCursorMode}
        />

        {/* 暗黑旗舰 Bento 个人空间 */}
        <BentoSection
          audioPlaying={audioPlaying}
          onToggleAudio={toggleAudio}
          onCopyEmail={handleCopyEmail}
          emailCopied={emailCopied}
          onSelectProject={setSelectedProject}
          onCursorModeChange={setCursorMode}
        />

        {/* 开源生态与精选作品墙（A 筛选顶部 × B 7:5 旗舰矩阵） */}
        <WorksSection
          githubStats={githubStats}
          onSelectProject={setSelectedProject}
          onCursorModeChange={setCursorMode}
        />

        {/* 无限实验室 · 每日实用工具箱（100% 本地按需懒加载） */}
        <ToolkitSection
          onOpenTool={handleOpenTool}
          onCursorModeChange={setCursorMode}
        />

        {/* 纯静态 Lab Notes 实验笔记与发版日志 */}
        <LabNotesSection
          onSelectNote={setSelectedNote}
          onCursorModeChange={setCursorMode}
        />

        {/* 经历与实验室轨迹 */}
        <TimelineSection />
      </main>

      {/* 仪式感页脚 + 工信部合规 ICP 备案号 */}
      <FooterSection
        onCopyEmail={handleCopyEmail}
        emailCopied={emailCopied}
        onOpenShareCard={() => setShareOpen(true)}
      />

      {/* 沉浸式工程级作品详情弹窗 */}
      <ProjectModal
        project={selectedProject}
        githubStats={githubStats}
        onCopyCommand={(cmd) => showToast(`${pick('已复制命令：', 'Copied CLI: ')}${cmd}`)}
        onClose={() => setSelectedProject(null)}
      />

      {/* 实验笔记全文阅读弹窗 */}
      <NoteModal
        note={selectedNote}
        onCopySnippet={() => showToast(pick('代码片段已复制到剪贴板', 'Code snippet copied'))}
        onClose={() => setSelectedNote(null)}
      />

      {/* 专属分享名片与海报导出弹窗 */}
      <ShareCardModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        onNotify={showToast}
      />

      {/* 每日实用工具箱工作台弹窗 */}
      <ToolkitWorkbenchModal
        activeToolId={activeToolId}
        onSelectTool={handleOpenTool}
        onClose={handleCloseTool}
        onNotify={showToast}
      />

      {/* 全局 ⌘K 命令面板 */}
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        modelId={heroModel}
        onSelectModel={setHeroModel}
        autoRotate={autoRotate}
        onToggleAutoRotate={() => setAutoRotate((v) => !v)}
        audioPlaying={audioPlaying}
        onToggleAudio={toggleAudio}
        onCopyEmail={handleCopyEmail}
        onOpenShareCard={() => setShareOpen(true)}
        onOpenTool={handleOpenTool}
        onSelectProject={setSelectedProject}
        onSelectNote={setSelectedNote}
      />

      {/* 轻量 Toast 提示 */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 14 }}
            className="fixed bottom-6 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 truncate rounded-full border border-white/15 bg-[#0d1120]/90 px-4 py-2 text-xs font-medium text-white shadow-[0_12px_40px_rgba(0,0,0,0.65)] backdrop-blur-xl"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function App() {
  return (
    <LocaleProvider>
      <AppShell />
    </LocaleProvider>
  );
}

export default App;
