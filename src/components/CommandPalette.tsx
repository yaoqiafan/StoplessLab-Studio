import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  Compass,
  Copy,
  Github,
  Move3d,
  Search,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { siteConfig, type ProjectItem } from '../data/site';
import { HERO_MODELS, type HeroModelId } from '../data/heroModels';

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
  onSelectProject: (project: ProjectItem) => void;
}

interface ActionEntry {
  id: string;
  group: string;
  label: string;
  hint?: string;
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
  onSelectProject,
}) => {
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
        group: '快速跳转',
        label: '返回 3D 液态金属首屏',
        hint: '#hero',
        icon: <Compass className="h-4 w-4 text-indigo-300" />,
        run: () => scrollTo('hero'),
      },
      {
        id: 'nav-bento',
        group: '快速跳转',
        label: '前往 Bento 个人空间',
        hint: '#bento',
        icon: <Compass className="h-4 w-4 text-indigo-300" />,
        run: () => scrollTo('bento'),
      },
      {
        id: 'nav-works',
        group: '快速跳转',
        label: '浏览精选作品墙',
        hint: '#works',
        icon: <Compass className="h-4 w-4 text-indigo-300" />,
        run: () => scrollTo('works'),
      },
      {
        id: 'nav-contact',
        group: '快速跳转',
        label: '联系 StoplessLab Studio',
        hint: '#contact',
        icon: <Compass className="h-4 w-4 text-indigo-300" />,
        run: () => scrollTo('contact'),
      },
    ];

    const controlEntries: ActionEntry[] = [
      {
        id: 'ctrl-3d',
        group: '交互控制',
        label: autoRotate ? '暂停 3D 雕塑自动旋转' : '开启 3D 雕塑自动旋转',
        hint: 'WebGL',
        icon: <Move3d className="h-4 w-4 text-sky-300" />,
        run: () => {
          onToggleAutoRotate();
          onClose();
        },
      },
      {
        id: 'ctrl-audio',
        group: '交互控制',
        label: audioPlaying ? '关闭深空氛围合成音景' : '开启深空氛围合成音景',
        hint: 'WebAudio',
        icon: <Volume2 className="h-4 w-4 text-violet-300" />,
        run: () => {
          onToggleAudio();
          onClose();
        },
      },
      {
        id: 'ctrl-email',
        group: '交互控制',
        label: `复制邮箱 (${siteConfig.email})`,
        hint: 'Clipboard',
        icon: <Copy className="h-4 w-4 text-emerald-300" />,
        run: () => {
          onCopyEmail();
          onClose();
        },
      },
      {
        id: 'ctrl-github',
        group: '交互控制',
        label: '访问 GitHub 仓库',
        hint: 'External',
        icon: <Github className="h-4 w-4 text-slate-300" />,
        run: () => {
          window.open(siteConfig.githubUrl, '_blank', 'noopener,noreferrer');
          onClose();
        },
      },
    ];

    const projectEntries: ActionEntry[] = siteConfig.projects.map((p) => ({
      id: `proj-${p.id}`,
      group: '精选作品',
      label: `${p.title} — ${p.subtitle}`,
      hint: p.category,
      icon: <Sparkles className="h-4 w-4 text-indigo-300" />,
      run: () => {
        onClose();
        onSelectProject(p);
      },
    }));

    const modelEntries: ActionEntry[] = HERO_MODELS.map((m) => ({
      id: `model-${m.id}`,
      group: '切换 3D 折射模型',
      label: `切换首页 3D：${m.label} (${m.enLabel})${modelId === m.id ? ' · 当前' : ''}`,
      hint: '3D Glass',
      icon: <Move3d className="h-4 w-4 text-sky-300" />,
      run: () => {
        onSelectModel(m.id);
        onClose();
        document.getElementById('hero')?.scrollIntoView({ behavior: 'smooth' });
      },
    }));

    return [...modelEntries, ...controlEntries, ...navEntries, ...projectEntries];
  }, [audioPlaying, autoRotate, modelId, onClose, onCopyEmail, onSelectModel, onSelectProject, onToggleAudio, onToggleAutoRotate]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.group.toLowerCase().includes(q) ||
        (a.hint?.toLowerCase().includes(q) ?? false),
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
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-[12vh] backdrop-blur-md"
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
                placeholder="输入关键词搜索作品、跳转页面或切换 3D / 音效..."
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
                <div className="py-10 text-center text-sm text-slate-500">没有匹配的指令或作品</div>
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
              <span className="font-mono-tabular">ESC 关闭</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
