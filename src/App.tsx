import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useScroll, useSpring } from 'framer-motion';
import { siteConfig, type ProjectItem } from './data/site';
import { FloatingNav, type NavSectionId } from './components/FloatingNav';
import { HeroSection } from './components/HeroSection';
import { BentoSection } from './components/BentoSection';
import { WorksSection } from './components/WorksSection';
import { TimelineSection } from './components/TimelineSection';
import { FooterSection } from './components/FooterSection';
import { ProjectModal } from './components/ProjectModal';
import { CommandPalette } from './components/CommandPalette';
import { CustomCursor, type CursorMode } from './components/CustomCursor';
import type { HeroModelId } from './data/heroModels';
import { useAmbientAudio } from './hooks/useAmbientAudio';
import { useGitHubStats, type GitHubRepoStats } from './hooks/useGitHubStats';

export function App() {
  const [activeSection, setActiveSection] = useState<NavSectionId>('hero');
  const [selectedProject, setSelectedProject] = useState<ProjectItem | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [heroModel, setHeroModel] = useState<HeroModelId>('singularity');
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
    showToast(`已复制邮箱：${siteConfig.email}`);
    window.setTimeout(() => setEmailCopied(false), 2200);
  }, [showToast]);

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
    const sectionIds: NavSectionId[] = ['hero', 'bento', 'works', 'timeline', 'contact'];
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

      {/* 方案二细节：右侧极简垂直滚动进度轨 */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed right-4 top-1/2 z-30 hidden h-44 w-[2px] -translate-y-1/2 overflow-hidden rounded-full bg-white/10 lg:block"
      >
        <motion.div
          style={{ scaleY: smoothProgress, transformOrigin: 'top' }}
          className="h-full w-full rounded-full bg-gradient-to-b from-indigo-300 via-white to-sky-300 shadow-[0_0_12px_rgba(129,140,248,0.9)]"
        />
      </div>

      {/* 悬浮毛玻璃导航 */}
      <FloatingNav
        activeSection={activeSection}
        onOpenCommandPalette={() => setCommandOpen(true)}
      />

      <main>
        {/* 方案二：4 款可选半透明光学折射 3D 首屏 */}
        <HeroSection
          modelId={heroModel}
          onSelectModel={setHeroModel}
          autoRotate={autoRotate}
          onToggleAutoRotate={() => setAutoRotate((v) => !v)}
          onSelectProject={setSelectedProject}
          onCursorModeChange={setCursorMode}
        />

        {/* 方案一：暗黑旗舰 Bento 个人空间 */}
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

        {/* 经历与实验室轨迹 */}
        <TimelineSection />
      </main>

      {/* 仪式感页脚 */}
      <FooterSection onCopyEmail={handleCopyEmail} emailCopied={emailCopied} />

      {/* 沉浸式工程级作品详情弹窗 */}
      <ProjectModal
        project={selectedProject}
        githubStats={githubStats}
        onCopyCommand={(cmd) => showToast(`已复制命令：${cmd}`)}
        onClose={() => setSelectedProject(null)}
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
        onSelectProject={setSelectedProject}
      />

      {/* 轻量 Toast 提示 */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 14 }}
            className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-[#0d1120]/90 px-4 py-2 text-xs font-medium text-white shadow-[0_12px_40px_rgba(0,0,0,0.65)] backdrop-blur-xl"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default App;
