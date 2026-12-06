import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  BookOpen,
  Compass,
  Copy,
  Download,
  Github,
  Globe,
  Lock,
  Move3d,
  Search,
  Share2,
  Sparkles,
  Terminal,
  UserPlus,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import type { ProjectItem } from '../data/site';
import { HERO_MODELS, type HeroModelId } from '../data/heroModels';
import type { LabNoteItem } from '../data/notes';
import { useSiteContent } from '../cms/ContentContext';
import { TOOL_REGISTRY } from '../tools/registry';
import { ToolIcon } from '../tools/ToolIcon';
import { useLocale } from '../i18n/LocaleContext';
import { toggleSfx, useSfxEnabled } from '../utils/sfx';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  modelId: HeroModelId;
  onSelectModel: (id: HeroModelId) => void;
  autoRotate: boolean;
  onToggleAutoRotate: () => void;
  audioPlaying: boolean;
  onToggleAudio: () => void;
  onCopyEmail: () => void;
  onOpenShareCard: () => void;
  onOpenAdmin: () => void;
  onOpenAccount: (mode: 'login' | 'register') => void;
  onOpenTool: (toolId: string) => void;
  onSelectProject: (project: ProjectItem) => void;
  onSelectNote: (note: LabNoteItem) => void;
  onInstallPwa?: () => void;
  onOpenTerminal?: () => void;
}

interface ActionEntry {
  id: string;
  group: string;
  label: string;
  hint?: string;
  keywords?: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  modelId,
  onSelectModel,
  autoRotate,
  onToggleAutoRotate,
  audioPlaying,
  onToggleAudio,
  onCopyEmail,
  onOpenShareCard,
  onOpenAdmin,
  onOpenAccount,
  onOpenTool,
  onSelectProject,
  onSelectNote,
  onInstallPwa,
  onOpenTerminal,
}) => {
  const { locale, toggleLocale, pick } = useLocale();
  const { profile, projects, notes } = useSiteContent();
  const sfxEnabled = useSfxEnabled();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const actions = useMemo<ActionEntry[]>(() => {
    const scrollTo = (id: string) => {
      onClose();
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    };

    const navEntries: ActionEntry[] = [
      {
        id: 'nav-hero',
        group: pick('快速跳转', 'Navigation'),
        label: pick('返回 3D 光学折射首屏', 'Jump to 3D Optical Hero'),
        hint: '#hero',
        icon: <Compass className="h-4 w-4 text-indigo-300" />,
        run: () => scrollTo('hero'),
      },
      {
        id: 'nav-bento',
        group: pick('快速跳转', 'Navigation'),
        label: pick('前往 Bento 个人空间', 'Jump to Bento Studio'),
        hint: '#bento',
        icon: <Compass className="h-4 w-4 text-indigo-300" />,
        run: () => scrollTo('bento'),
      },
      {
        id: 'nav-works',
        group: pick('快速跳转', 'Navigation'),
        label: pick('浏览开源生态与作品墙', 'Jump to Open Source & Works'),
        hint: '#works',
        icon: <Compass className="h-4 w-4 text-indigo-300" />,
        run: () => scrollTo('works'),
      },
      {
        id: 'nav-tools',
        group: pick('快速跳转', 'Navigation'),
        label: pick('前往无限实验室每日工具箱', 'Jump to Daily Toolkit'),
        hint: '#tools',
        keywords: 'toolkit 工具箱 tools 实用小工具',
        icon: <Wrench className="h-4 w-4 text-sky-300" />,
        run: () => scrollTo('tools'),
      },
      {
        id: 'nav-notes',
        group: pick('快速跳转', 'Navigation'),
        label: pick('查看 Lab Notes 实验笔记', 'Jump to Lab Notes'),
        hint: '#notes',
        icon: <BookOpen className="h-4 w-4 text-emerald-300" />,
        run: () => scrollTo('notes'),
      },
      {
        id: 'nav-contact',
        group: pick('快速跳转', 'Navigation'),
        label: pick('联系 Ethen.Ge / 无限实验室', 'Jump to Contact'),
        hint: '#contact',
        icon: <Compass className="h-4 w-4 text-indigo-300" />,
        run: () => scrollTo('contact'),
      },
    ];

    const controlEntries: ActionEntry[] = [
      {
        id: 'ctrl-lang',
        group: pick('交互控制', 'Controls'),
        label: pick('切换界面语言为 English (EN)', 'Switch Language to 中文 (ZH)'),
        hint: locale === 'zh' ? 'ZH → EN' : 'EN → ZH',
        icon: <Globe className="h-4 w-4 text-sky-300" />,
        run: () => {
          toggleLocale();
          onClose();
        },
      },
      {
        id: 'ctrl-3d',
        group: pick('交互控制', 'Controls'),
        label: autoRotate
          ? pick('暂停 3D 雕塑自动旋转', 'Pause 3D Auto-Orbit')
          : pick('开启 3D 雕塑自动旋转', 'Resume 3D Auto-Orbit'),
        hint: 'WebGL',
        icon: <Move3d className="h-4 w-4 text-sky-300" />,
        run: () => {
          onToggleAutoRotate();
          onClose();
        },
      },
      {
        id: 'ctrl-audio',
        group: pick('交互控制', 'Controls'),
        label: audioPlaying
          ? pick('关闭深空氛围合成音景', 'Mute Ambient Synth')
          : pick('开启深空氛围合成音景（含 3D 声画同步）', 'Play Ambient Synth (3D Reactive)'),
        hint: 'WebAudio',
        icon: <Volume2 className="h-4 w-4 text-violet-300" />,
        run: () => {
          onToggleAudio();
          onClose();
        },
      },
      {
        id: 'ctrl-sfx',
        group: pick('交互控制', 'Controls'),
        label: sfxEnabled
          ? pick('关闭陶瓷微触觉音效', 'Mute Tactile Micro-SFX')
          : pick('开启陶瓷微触觉音效', 'Enable Tactile Micro-SFX'),
        hint: sfxEnabled ? 'ON' : 'OFF',
        keywords: 'sfx sound audio tactile 音效 声音 触觉 静音',
        icon: sfxEnabled ? (
          <Volume2 className="h-4 w-4 text-indigo-300" />
        ) : (
          <VolumeX className="h-4 w-4 text-slate-400" />
        ),
        run: () => {
          toggleSfx();
          onClose();
        },
      },
      ...(onOpenTerminal
        ? [
            {
              id: 'ctrl-terminal',
              group: pick('交互控制', 'Controls'),
              label: pick('打开深空极客下拉终端 (stopless@lab:~$)', 'Open Quake Geek Terminal (stopless@lab:~$)'),
              hint: 'Key `',
              keywords: 'terminal cli shell console neofetch ping 终端 命令行 极客 彩蛋',
              icon: <Terminal className="h-4 w-4 text-emerald-300" />,
              run: () => {
                onClose();
                onOpenTerminal();
              },
            },
          ]
        : []),
      ...(onInstallPwa
        ? [
            {
              id: 'ctrl-pwa',
              group: pick('交互控制', 'Controls'),
              label: pick('安装为桌面 / 手机离线 App (PWA)', 'Install as Offline Desktop / Mobile App (PWA)'),
              hint: 'Offline App',
              keywords: 'pwa install app desktop offline 安装 桌面 离线 应用',
              icon: <Download className="h-4 w-4 text-emerald-300" />,
              run: () => {
                onClose();
                onInstallPwa();
              },
            },
          ]
        : []),
      {
        id: 'ctrl-account',
        group: pick('交互控制', 'Controls'),
        label: pick('账号登录 / 邀请码注册', 'Sign In / Invite-Only Register'),
        hint: '#login',
        keywords: 'login register signup account invite 登录 注册 邀请码 账号',
        icon: <UserPlus className="h-4 w-4 text-sky-300" />,
        run: () => {
          onClose();
          onOpenAccount('login');
        },
      },
      {
        id: 'ctrl-admin',
        group: pick('交互控制', 'Controls'),
        label: pick('打开站点管理后台（发帖 / 作品 / 图库）', 'Open Admin CMS (Posts / Works / Media)'),
        hint: '#admin',
        keywords: 'admin cms login 后台 管理 登录 发帖 作品 图库',
        icon: <Lock className="h-4 w-4 text-amber-300" />,
        run: () => {
          onClose();
          onOpenAdmin();
        },
      },
      {
        id: 'ctrl-share',
        group: pick('交互控制', 'Controls'),
        label: pick('打开分享名片与海报导出', 'Open Share Card & Poster Export'),
        hint: 'PNG / OG',
        icon: <Share2 className="h-4 w-4 text-sky-300" />,
        run: () => {
          onClose();
          onOpenShareCard();
        },
      },
      {
        id: 'ctrl-email',
        group: pick('交互控制', 'Controls'),
        label: `${pick('复制邮箱', 'Copy Email')} (${profile.email})`,
        hint: 'Clipboard',
        icon: <Copy className="h-4 w-4 text-emerald-300" />,
        run: () => {
          onCopyEmail();
          onClose();
        },
      },
      {
        id: 'ctrl-github',
        group: pick('交互控制', 'Controls'),
        label: pick('访问 GitHub 主页', 'Open GitHub Profile'),
        hint: 'External',
        icon: <Github className="h-4 w-4 text-slate-300" />,
        run: () => {
          window.open(profile.githubUrl, '_blank', 'noopener,noreferrer');
          onClose();
        },
      },
    ];

    const modelEntries: ActionEntry[] = HERO_MODELS.map((m) => ({
      id: `model-${m.id}`,
      group: pick('切换 3D 折射模型', '3D Hero Models'),
      label: `${pick('切换首页 3D：', 'Switch 3D Hero: ')}${locale === 'zh' ? m.label : m.enLabel}${modelId === m.id ? (locale === 'zh' ? ' · 当前' : ' · Active') : ''}`,
      hint: '3D Glass',
      icon: <Move3d className="h-4 w-4 text-sky-300" />,
      run: () => {
        onSelectModel(m.id);
        onClose();
        document.getElementById('hero')?.scrollIntoView({ behavior: 'smooth' });
      },
    }));

    const projectEntries: ActionEntry[] = projects.map((p) => ({
      id: `proj-${p.id}`,
      group: pick('精选作品', 'Projects'),
      label: `${p.title} — ${locale === 'zh' ? p.subtitle : p.subtitleEn}`,
      hint: p.category,
      icon: <Sparkles className="h-4 w-4 text-indigo-300" />,
      run: () => {
        onClose();
        onSelectProject(p);
      },
    }));

    const toolEntries: ActionEntry[] = TOOL_REGISTRY.map((t) => ({
      id: `tool-${t.id}`,
      group: pick('每日工具箱', 'Daily Toolkit'),
      label: `${pick('打开工具：', 'Launch Tool: ')}${locale === 'zh' ? t.name : t.nameEn}`,
      hint: t.badge,
      keywords: [t.id, t.name, t.nameEn, ...t.keywords].join(' '),
      icon: <ToolIcon icon={t.icon} className="h-4 w-4 text-sky-300" />,
      run: () => {
        onClose();
        onOpenTool(t.id);
      },
    }));

    const noteEntries: ActionEntry[] = notes.map((n) => ({
      id: `note-${n.id}`,
      group: pick('实验笔记', 'Lab Notes'),
      label: locale === 'zh' ? n.title : n.titleEn,
      hint: n.date,
      icon: <BookOpen className="h-4 w-4 text-emerald-300" />,
      run: () => {
        onClose();
        onSelectNote(n);
      },
    }));

    return [
      ...toolEntries,
      ...controlEntries,
      ...modelEntries,
      ...projectEntries,
      ...noteEntries,
      ...navEntries,
    ];
  }, [
    audioPlaying,
    autoRotate,
    locale,
    modelId,
    notes,
    onClose,
    onCopyEmail,
    onInstallPwa,
    onOpenAccount,
    onOpenAdmin,
    onOpenShareCard,
    onOpenTerminal,
    onOpenTool,
    onSelectModel,
    onSelectNote,
    onSelectProject,
    onToggleAudio,
    onToggleAutoRotate,
    pick,
    profile.email,
    profile.githubUrl,
    projects,
    sfxEnabled,
    toggleLocale,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q) ||
        (a.hint?.toLowerCase().includes(q) ?? false) ||
        (a.keywords?.toLowerCase().includes(q) ?? false),
    );
  }, [actions, query]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-[10vh] sm:pt-[12vh] backdrop-blur-md"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-[#0b0e19]/95 shadow-[0_30px_90px_rgba(0,0,0,0.85)]"
          >
            <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3.5">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={pick(
                  '搜索每日工具 (Modbus/JSON/配色/番茄钟)、作品、笔记或 3D 模型...',
                  'Search daily tools (Modbus/JSON/Color/Timer), works, notes, or 3D models...',
                )}
                className="w-full bg-transparent text-sm text-white placeholder-slate-500 outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-white/10 bg-white/5 p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="max-h-[55vh] overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  {pick('没有匹配的指令、作品或笔记', 'No matching commands, projects, or notes')}
                </div>
              ) : (
                filtered.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.run}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm text-slate-200 hover:bg-white/[0.07] hover:text-white transition-colors cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="shrink-0">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {item.hint && (
                        <span className="font-mono-tabular text-[11px] text-slate-500">
                          {item.hint}
                        </span>
                      )}
                      <ArrowUpRight className="h-3.5 w-3.5 text-slate-500" />
                    </div>
                  </button>
                ))
              )}
            </div>

            <div className="flex items-center justify-between border-t border-white/8 px-4 py-2.5 text-[11px] text-slate-500">
              <span>StoplessLab Command Launcher</span>
              <span className="font-mono-tabular">{pick('ESC 关闭', 'ESC to close')}</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
