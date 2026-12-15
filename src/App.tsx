import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useScroll, useSpring } from 'framer-motion';
import type { ProjectItem } from './data/site';
import type { LabNoteItem } from './data/notes';
import { FloatingNav, type NavSectionId } from './components/FloatingNav';
import { HeroSection } from './components/HeroSection';
import { BentoSection } from './components/BentoSection';
import { WorksSection } from './components/WorksSection';
import { ToolkitSection } from './components/ToolkitSection';
import { LabNotesSection } from './components/LabNotesSection';
import { TimelineSection } from './components/TimelineSection';
import { FooterSection } from './components/FooterSection';
import type { AccountModalMode } from './components/AccountModal';
import { CustomCursor, type CursorMode } from './components/CustomCursor';
import { BackToTop } from './components/BackToTop';
import { ParallaxBackdrop } from './components/ParallaxBackdrop';
import { useScenePause } from './utils/scenePause';
import type { HeroModelId } from './data/heroModels';
import { TOOL_REGISTRY } from './tools/registry';
import { AuthProvider } from './cms/AuthContext';
import { ContentProvider, useSiteContent } from './cms/ContentContext';
import { useAmbientAudio } from './hooks/useAmbientAudio';
import { useGitHubStats, type GitHubRepoStats } from './hooks/useGitHubStats';
import { usePwaInstall } from './hooks/usePwaInstall';
import { useReactions } from './hooks/useReactions';
import { LocaleProvider, useLocale } from './i18n/LocaleContext';
import { sfx } from './utils/sfx';
import { loadUserPrefs, saveUserPrefs } from './utils/userPrefs';
import { initPwaFileLaunchBridge } from './tools/reader/launchBridge';

const AdminModal = lazy(() => import('./components/admin/AdminModal'));

// 首屏用不到的弹层按需加载：第一次打开时才挂载，之后保持挂载以保留退出动画。
// 页面空闲后会悄悄预取这些分包，点击时基本不用等。
const loadShareCardModal = () => import('./components/ShareCardModal');
const loadToolkitWorkbenchModal = () => import('./components/ToolkitWorkbenchModal');
const loadAccountModal = () => import('./components/AccountModal');
const loadCommandPalette = () => import('./components/CommandPalette');
const loadGeekTerminal = () => import('./components/GeekTerminal');
const loadProjectModal = () => import('./components/ProjectModal');
const loadNoteModal = () => import('./components/NoteModal');
const ProjectModal = lazy(() => loadProjectModal().then((m) => ({ default: m.ProjectModal })));
const NoteModal = lazy(() => loadNoteModal().then((m) => ({ default: m.NoteModal })));
const ShareCardModal = lazy(() => loadShareCardModal().then((m) => ({ default: m.ShareCardModal })));
const ToolkitWorkbenchModal = lazy(() =>
  loadToolkitWorkbenchModal().then((m) => ({ default: m.ToolkitWorkbenchModal })),
);
const AccountModal = lazy(() => loadAccountModal().then((m) => ({ default: m.AccountModal })));
const CommandPalette = lazy(() => loadCommandPalette().then((m) => ({ default: m.CommandPalette })));
const GeekTerminal = lazy(() => loadGeekTerminal().then((m) => ({ default: m.GeekTerminal })));

function prefetchOverlaysWhenIdle(): () => void {
  const run = () => {
    for (const load of [
      loadCommandPalette,
      loadAccountModal,
      loadToolkitWorkbenchModal,
      loadShareCardModal,
      loadGeekTerminal,
      loadProjectModal,
      loadNoteModal,
    ]) {
      load().catch(() => {
        /* 离线或分包失效时忽略，真正打开时会再加载一次 */
      });
    }
  };
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return () => {};
  if (w.requestIdleCallback) {
    const timer = window.setTimeout(() => {
      idleId = w.requestIdleCallback!(run, { timeout: 4000 });
    }, 2500);
    let idleId: number | undefined;
    return () => {
      window.clearTimeout(timer);
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId);
    };
  }
  const timer = window.setTimeout(run, 4000);
  return () => window.clearTimeout(timer);
}

/** 一旦变为 true 就保持 true，用于「第一次打开后再挂载」 */
function useLatch(flag: boolean): boolean {
  const [latched, setLatched] = useState(flag);
  if (flag && !latched) setLatched(true);
  return latched || flag;
}

function parseToolIdFromHash(hash: string): string | null {
  // An optional query after the id (e.g. #tool/deepsea?debug=motion) is the tool's own.
  const match = hash.match(/^#tool\/([a-z0-9-]+)(?:\?.*)?$/i);
  if (!match) return null;
  const id = match[1].toLowerCase();
  return TOOL_REGISTRY.some((t) => t.id === id) ? id : null;
}

function isAdminHash(hash: string): boolean {
  return /^#admin(\/.*)?$/i.test(hash);
}

function parseAccountHash(hash: string): { mode: AccountModalMode; code?: string } | null {
  if (/^#login(\?.*)?$/i.test(hash)) {
    return { mode: 'login' };
  }
  const regMatch = hash.match(/^#register(?:\?(.*))?$/i);
  if (regMatch) {
    const params = new URLSearchParams(regMatch[1] || '');
    const code = params.get('code')?.trim() || undefined;
    return { mode: 'register', code };
  }
  return null;
}

function parseInitialToolId(): string | null {
  if (typeof window === 'undefined') return null;
  const fromHash = parseToolIdFromHash(window.location.hash);
  if (fromHash) return fromHash;
  const openParam = new URLSearchParams(window.location.search).get('open')?.trim().toLowerCase();
  if (openParam && TOOL_REGISTRY.some((t) => t.id === openParam)) {
    return openParam;
  }
  return null;
}

function AppShell() {
  const { pick } = useLocale();
  const { profile, projects, notes } = useSiteContent();
  const [activeSection, setActiveSection] = useState<NavSectionId>('hero');
  const [selectedProject, setSelectedProject] = useState<ProjectItem | null>(null);
  const [selectedNote, setSelectedNote] = useState<LabNoteItem | null>(null);
  const [activeToolId, setActiveToolId] = useState<string | null>(parseInitialToolId);
  const [adminOpen, setAdminOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isAdminHash(window.location.hash) : false,
  );
  const [accountState, setAccountState] = useState<{
    open: boolean;
    mode: AccountModalMode;
    code?: string;
  }>(() => {
    if (typeof window === 'undefined') return { open: false, mode: 'login' };
    const parsed = parseAccountHash(window.location.hash);
    return parsed ? { open: true, mode: parsed.mode, code: parsed.code } : { open: false, mode: 'login' };
  });
  const [shareOpen, setShareOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const shareMounted = useLatch(shareOpen);
  const workbenchMounted = useLatch(activeToolId !== null);
  const accountMounted = useLatch(accountState.open);
  const commandMounted = useLatch(commandOpen);
  const terminalMounted = useLatch(terminalOpen);
  const projectMounted = useLatch(selectedProject !== null);
  const noteMounted = useLatch(selectedNote !== null);

  useEffect(() => prefetchOverlaysWhenIdle(), []);
  const [heroModel, setHeroModelState] = useState<HeroModelId>(() => loadUserPrefs().heroModel);
  const [autoRotate, setAutoRotateState] = useState<boolean>(() => loadUserPrefs().autoRotate);
  const setHeroModel = useCallback((next: HeroModelId) => {
    setHeroModelState(next);
    saveUserPrefs({ heroModel: next });
  }, []);
  const toggleAutoRotate = useCallback(() => {
    setAutoRotateState((prev) => {
      const next = !prev;
      saveUserPrefs({ autoRotate: next });
      return next;
    });
  }, []);
  const [cursorMode, setCursorMode] = useState<CursorMode>('default');
  const [emailCopied, setEmailCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const {
    playing: audioPlaying,
    toggle: toggleAudio,
    getAudioEnergy,
    sampleFrequencyBars,
  } = useAmbientAudio();

  const { counts: reactionCounts, mine: myReactions, sendPulse } = useReactions();
  const { installed: pwaInstalled, promptInstall } = usePwaInstall();

  const sortedNotes = useMemo(
    () => [...notes].sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [notes],
  );
  const selectedNoteIdx = selectedNote
    ? sortedNotes.findIndex((n) => n.id === selectedNote.id)
    : -1;
  const prevNote = selectedNoteIdx > 0 ? sortedNotes[selectedNoteIdx - 1] : null;
  const nextNote =
    selectedNoteIdx >= 0 && selectedNoteIdx < sortedNotes.length - 1
      ? sortedNotes[selectedNoteIdx + 1]
      : null;

  const { repoSlugs, initialGitHubStats } = useMemo(() => {
    const slugs: string[] = [];
    const init: Record<string, GitHubRepoStats> = {};
    for (const p of projects) {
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
  }, [projects]);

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

  const handleInstallPwa = useCallback(async () => {
    if (pwaInstalled) {
      showToast(pick('当前已作为离线桌面 App 运行', 'Already running as an installed app'));
      return;
    }
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      sfx.success();
      showToast(pick('已添加到桌面，断网也能秒开工具箱！', 'Installed! Toolkit works offline now.'));
    } else if (outcome === 'manual') {
      showToast(
        pick(
          '点击浏览器地址栏右侧「安装」或 Safari 分享 →「添加到主屏幕」即可离线使用',
          'Use browser address bar "Install" or Safari Share → "Add to Home Screen"',
        ),
      );
    }
  }, [pick, promptInstall, pwaInstalled, showToast]);

  const handleCopyEmail = useCallback(() => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(profile.email);
    }
    sfx.success();
    setEmailCopied(true);
    showToast(`${pick('已复制邮箱：', 'Email copied: ')}${profile.email}`);
    window.setTimeout(() => setEmailCopied(false), 2200);
  }, [pick, profile.email, showToast]);

  const handleOpenTool = useCallback((toolId: string) => {
    setAdminOpen(false);
    setAccountState((s) => ({ ...s, open: false }));
    setActiveToolId(toolId);
    const targetHash = `#tool/${toolId}`;
    const hash = window.location.hash;
    if (hash !== targetHash && !hash.startsWith(`${targetHash}?`)) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}${targetHash}`,
      );
    }
  }, []);

  const handleCloseTool = useCallback(() => {
    setActiveToolId(null);
    const params = new URLSearchParams(window.location.search);
    const hadOpen = params.has('open');
    if (hadOpen) params.delete('open');
    const nextSearch = params.toString() ? `?${params.toString()}` : '';
    if (window.location.hash.startsWith('#tool/') || hadOpen) {
      window.history.replaceState(null, '', `${window.location.pathname}${nextSearch}`);
    }
  }, []);

  const handleOpenAdmin = useCallback(() => {
    setActiveToolId(null);
    setAccountState((s) => ({ ...s, open: false }));
    setAdminOpen(true);
    if (!isAdminHash(window.location.hash)) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}#admin`,
      );
    }
  }, []);

  const handleCloseAdmin = useCallback(() => {
    setAdminOpen(false);
    if (isAdminHash(window.location.hash)) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`,
      );
    }
  }, []);

  const handleOpenAccount = useCallback((mode: AccountModalMode = 'login', code?: string) => {
    setActiveToolId(null);
    setAdminOpen(false);
    setAccountState({ open: true, mode, code });
  }, []);

  const handleCloseAccount = useCallback(() => {
    setAccountState((s) => ({ ...s, open: false, code: undefined }));
    if (parseAccountHash(window.location.hash)) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`,
      );
    }
  }, []);

  // 注册 PWA File Handling (window.launchQueue)：双击本地文件直接唤起万能阅读编辑器
  useEffect(() => {
    initPwaFileLaunchBridge(() => handleOpenTool('reader'));
  }, [handleOpenTool]);

  // 监听 #tool/<id>、#admin、#login、#register?code= 书签与邀请直达
  useEffect(() => {
    const onHashChange = () => {
      if (isAdminHash(window.location.hash)) {
        setActiveToolId(null);
        setAccountState((s) => ({ ...s, open: false }));
        setAdminOpen(true);
        return;
      }
      const acc = parseAccountHash(window.location.hash);
      if (acc) {
        setActiveToolId(null);
        setAdminOpen(false);
        setAccountState({ open: true, mode: acc.mode, code: acc.code });
        return;
      }
      const id = parseToolIdFromHash(window.location.hash);
      if (id) {
        setAdminOpen(false);
        setAccountState((s) => ({ ...s, open: false }));
        setActiveToolId(id);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // 全局 Cmd/Ctrl + K 打开命令面板；反引号 ` 呼出 Quake 极客下拉终端
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // 只认纯 Ctrl/Cmd+K：编辑器已处理的组合键（如 Ctrl+Shift+K 删除行）不再冒泡触发命令面板
      if (
        !e.defaultPrevented &&
        !e.isComposing &&
        !e.shiftKey &&
        !e.altKey &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k'
      ) {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        return;
      }
      if (e.key === '`' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        const isEditable =
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          Boolean(target?.isContentEditable);
        if (!isEditable) {
          e.preventDefault();
          sfx.pop();
          setTerminalOpen((prev) => !prev);
        }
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

  // 全屏弹窗盖住页面时暂停首页 3D 与页面循环动画，把 GPU 让给前台
  useScenePause(
    !!activeToolId || !!selectedProject || !!selectedNote || shareOpen || accountState.open || adminOpen,
  );

  return (
    <div className="relative min-h-screen bg-[#05060B] text-white">
      {/* 全站深空多层视差背景（GPU 合成，离开首屏后渐显） */}
      <ParallaxBackdrop />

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

      {/* 悬浮毛玻璃导航（含中英切换与账号入口） */}
      <FloatingNav
        activeSection={activeSection}
        onOpenCommandPalette={() => setCommandOpen(true)}
        onOpenAccount={() => handleOpenAccount('login')}
      />

      <main>
        {/* 4 款可选电影级半透明光学折射 3D 首屏（支持环境音声画联动） */}
        <HeroSection
          modelId={heroModel}
          onSelectModel={setHeroModel}
          autoRotate={autoRotate}
          onToggleAutoRotate={toggleAutoRotate}
          getAudioEnergy={getAudioEnergy}
          onSelectProject={(p) => {
            sfx.pop();
            setSelectedProject(p);
          }}
          onCursorModeChange={setCursorMode}
          onNotify={showToast}
        />

        {/* 暗黑旗舰 Bento 个人空间 */}
        <BentoSection
          audioPlaying={audioPlaying}
          onToggleAudio={toggleAudio}
          sampleAudioBars={sampleFrequencyBars}
          onCopyEmail={handleCopyEmail}
          emailCopied={emailCopied}
          onSelectProject={(p) => {
            sfx.pop();
            setSelectedProject(p);
          }}
          onCursorModeChange={setCursorMode}
        />

        {/* 开源生态与精选作品墙（A 筛选顶部 × B 7:5 旗舰矩阵） */}
        <WorksSection
          githubStats={githubStats}
          onSelectProject={setSelectedProject}
          onCursorModeChange={setCursorMode}
        />

        {/* 无限实验室 · 每日实用工具箱（100% 本地按需懒加载，支持 PWA 离线安装） */}
        <ToolkitSection
          onOpenTool={(id) => {
            sfx.pop();
            handleOpenTool(id);
          }}
          onCursorModeChange={setCursorMode}
          pwaInstalled={pwaInstalled}
          onInstallPwa={() => void handleInstallPwa()}
        />

        {/* 开发帖子与实验笔记 */}
        <LabNotesSection
          reactionCounts={reactionCounts}
          onSelectNote={setSelectedNote}
          onCursorModeChange={setCursorMode}
        />

        {/* 经历与实验室轨迹 */}
        <TimelineSection />
      </main>

      {/* 仪式感页脚 + 深空访客电台 + 工信部合规 ICP 备案号 + 隐蔽后台入口 */}
      <FooterSection
        onCopyEmail={handleCopyEmail}
        emailCopied={emailCopied}
        onOpenShareCard={() => setShareOpen(true)}
        onOpenAdmin={handleOpenAdmin}
        onOpenTerminal={() => {
          sfx.pop();
          setTerminalOpen(true);
        }}
        onNotify={showToast}
      />

      {/* 沉浸式工程级作品详情弹窗 */}
      {projectMounted && (
        <Suspense fallback={null}>
          <ProjectModal
            project={selectedProject}
            githubStats={githubStats}
            pulseCount={selectedProject ? (reactionCounts[`project:${selectedProject.id}`] ?? 0) : 0}
            myPulseCount={selectedProject ? (myReactions[`project:${selectedProject.id}`] ?? 0) : 0}
            onPulse={
              selectedProject
                ? () => sendPulse(`project:${selectedProject.id}`)
                : undefined
            }
            onCopyCommand={(cmd) => showToast(`${pick('已复制命令：', 'Copied CLI: ')}${cmd}`)}
            onClose={() => setSelectedProject(null)}
          />
        </Suspense>
      )}

      {/* 实验笔记与开发帖子全文阅读弹窗 */}
      {noteMounted && (
        <Suspense fallback={null}>
          <NoteModal
            note={selectedNote}
            prevNote={prevNote}
            nextNote={nextNote}
            onNavigateNote={(n) => {
              sfx.tap();
              setSelectedNote(n);
            }}
            pulseCount={selectedNote ? (reactionCounts[`note:${selectedNote.id}`] ?? 0) : 0}
            myPulseCount={selectedNote ? (myReactions[`note:${selectedNote.id}`] ?? 0) : 0}
            onPulse={
              selectedNote
                ? () => sendPulse(`note:${selectedNote.id}`)
                : undefined
            }
            onCopySnippet={() => showToast(pick('代码片段已复制到剪贴板', 'Code snippet copied'))}
            onClose={() => setSelectedNote(null)}
          />
        </Suspense>
      )}

      {/* 专属分享名片与海报导出弹窗 */}
      {shareMounted && (
        <Suspense fallback={null}>
          <ShareCardModal
            open={shareOpen}
            onClose={() => setShareOpen(false)}
            onNotify={showToast}
          />
        </Suspense>
      )}

      {/* 每日实用工具箱工作台弹窗 */}
      {workbenchMounted && (
        <Suspense fallback={null}>
          <ToolkitWorkbenchModal
            activeToolId={activeToolId}
            onSelectTool={handleOpenTool}
            onClose={handleCloseTool}
            onNotify={showToast}
          />
        </Suspense>
      )}

      {/* 账号登录 / 邀请码注册弹窗 */}
      {accountMounted && (
        <Suspense fallback={null}>
          <AccountModal
            open={accountState.open}
            initialMode={accountState.mode}
            prefillInviteCode={accountState.code}
            onClose={handleCloseAccount}
            onOpenAdmin={handleOpenAdmin}
            onNotify={showToast}
          />
        </Suspense>
      )}

      {/* 按需懒加载暗黑旗舰管理后台（访客首屏 0 KB 负担） */}
      {adminOpen && (
        <Suspense fallback={null}>
          <AdminModal open={adminOpen} onClose={handleCloseAdmin} onNotify={showToast} />
        </Suspense>
      )}

      {/* 全局 ⌘K 命令面板 */}
      {commandMounted && (
        <Suspense fallback={null}>
          <CommandPalette
            open={commandOpen}
            onClose={() => setCommandOpen(false)}
            modelId={heroModel}
            onSelectModel={setHeroModel}
            autoRotate={autoRotate}
            onToggleAutoRotate={toggleAutoRotate}
            audioPlaying={audioPlaying}
            onToggleAudio={toggleAudio}
            onCopyEmail={handleCopyEmail}
            onOpenShareCard={() => setShareOpen(true)}
            onOpenAdmin={handleOpenAdmin}
            onOpenAccount={(m) => handleOpenAccount(m)}
            onOpenTool={handleOpenTool}
            onSelectProject={setSelectedProject}
            onSelectNote={setSelectedNote}
            onInstallPwa={() => void handleInstallPwa()}
            onOpenTerminal={() => {
              sfx.pop();
              setTerminalOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* Quake 风格深空极客下拉终端（快捷键 ` ） */}
      {terminalMounted && (
        <Suspense fallback={null}>
          <GeekTerminal
            open={terminalOpen}
            onClose={() => setTerminalOpen(false)}
            modelId={heroModel}
            onSelectModel={setHeroModel}
            autoRotate={autoRotate}
            onToggleAutoRotate={toggleAutoRotate}
            audioPlaying={audioPlaying}
            onToggleAudio={toggleAudio}
            onOpenTool={handleOpenTool}
            onSelectProject={setSelectedProject}
            onSelectNote={setSelectedNote}
            onOpenShareCard={() => setShareOpen(true)}
            onOpenAdmin={handleOpenAdmin}
          />
        </Suspense>
      )}

      {/* 轻量 Fluid Morph 灵动胶囊 Toast 提示 */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key="global-toast"
            layout
            initial={{ opacity: 0, y: 20, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="fixed bottom-6 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 truncate rounded-full border border-indigo-300/25 bg-[#0d1120]/92 px-4 py-2 text-xs font-medium text-white shadow-[0_14px_44px_rgba(0,0,0,0.7),0_0_24px_rgba(99,102,241,0.22)] backdrop-blur-xl"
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
      <AuthProvider>
        <ContentProvider>
          <AppShell />
        </ContentProvider>
      </AuthProvider>
    </LocaleProvider>
  );
}

export default App;
