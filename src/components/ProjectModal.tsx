import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  GitFork,
  Link2,
  Sparkles,
  Star,
  Terminal,
  X,
} from 'lucide-react';
import type { ProjectItem } from '../data/site';
import type { GitHubRepoStats } from '../hooks/useGitHubStats';
import { useLocale } from '../i18n/LocaleContext';
import { DampedBottomSheet } from './DampedBottomSheet';
import { FsmSandbox } from './FsmSandbox';
import { PfUiPlayground } from './PfUiPlayground';
import { ProjectVisual } from './ProjectVisual';
import { PulseReactionButton } from './PulseReactionButton';
import { sfx } from '../utils/sfx';

interface ProjectModalProps {
  project: ProjectItem | null;
  githubStats: Record<string, GitHubRepoStats>;
  pulseCount?: number;
  myPulseCount?: number;
  onPulse?: () => void | Promise<unknown>;
  onCopyCommand?: (cmd: string) => void;
  onClose: () => void;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  project,
  githubStats,
  pulseCount = 0,
  myPulseCount = 0,
  onPulse,
  onCopyCommand,
  onClose,
}) => {
  const { locale, pick } = useLocale();
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    setCopiedCmd(false);
  }, [project?.id]);

  useEffect(() => {
    if (!project) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [project, onClose]);

  const handleCopy = () => {
    if (!project?.cloneCmd) return;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(project.cloneCmd);
    }
    sfx.success();
    setCopiedCmd(true);
    onCopyCommand?.(project.cloneCmd);
    window.setTimeout(() => setCopiedCmd(false), 2000);
  };

  const showFsmSandbox =
    project?.id === 'pf-autoframework' || project?.visualPreset === 'pf-autofw';
  const showPfUiPlayground =
    project?.id === 'pf-ui' || project?.visualPreset === 'pf-ui';

  const live = project?.githubRepo ? githubStats[project.githubRepo] : undefined;
  const stars = live?.stars ?? project?.stars;
  const forks = live?.forks ?? project?.forks;

  return (
    <AnimatePresence>
      {project && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-6 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-project-title"
        >
          <DampedBottomSheet
            onClose={onClose}
            className="relative max-h-[92dvh] sm:max-h-[90vh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-t-3xl rounded-b-none sm:rounded-3xl border-t sm:border border-white/15 bg-[#0a0d17]/95 shadow-[0_32px_100px_rgba(0,0,0,0.85)]"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label={pick('关闭作品详情', 'Close project dialog')}
              className="press-tactile absolute top-10 right-3.5 sm:top-4 sm:right-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/60 text-slate-200 hover:bg-white/15 hover:text-white cursor-pointer backdrop-blur-md"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-white/10 bg-black">
              {project.videoUrl ? (
                <video
                  src={project.videoUrl}
                  poster={project.coverImage}
                  controls
                  autoPlay
                  playsInline
                  className="h-full w-full object-cover"
                />
              ) : (
                <ProjectVisual
                  preset={project.visualPreset}
                  coverImage={project.coverImage}
                  alt={project.title}
                />
              )}

              <div className="pointer-events-none absolute bottom-3 left-4 sm:bottom-4 sm:left-5 flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-white/20 bg-black/65 px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-medium text-indigo-200 backdrop-blur-md">
                  {project.category}
                </span>
                {typeof stars === 'number' && stars > 0 && (
                  <span className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full border border-amber-300/35 bg-black/65 px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs text-amber-200 backdrop-blur-md">
                    <Star className="h-3.5 w-3.5 fill-amber-300/75" />
                    <span>{stars}</span>
                    {typeof forks === 'number' && forks > 0 && (
                      <>
                        <span className="text-white/25">·</span>
                        <GitFork className="h-3.5 w-3.5 text-slate-300" />
                        <span className="text-slate-200">{forks}</span>
                      </>
                    )}
                  </span>
                )}
                <span className="font-mono-tabular rounded-full border border-white/15 bg-black/65 px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs text-slate-200 backdrop-blur-md">
                  {project.durationOrMetric}
                </span>
              </div>
            </div>

            <div className="space-y-5 sm:space-y-6 p-5 sm:p-8">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3
                    id="modal-project-title"
                    className="font-display text-2xl sm:text-3xl font-bold text-white"
                  >
                    {project.title}
                  </h3>
                  <p className="mt-1 text-xs sm:text-sm font-medium text-indigo-300">
                    {locale === 'zh' ? project.subtitle : project.subtitleEn}
                  </p>
                </div>
                <div className="text-left sm:text-right text-xs text-slate-400">
                  <div className="font-mono-tabular text-slate-200">
                    {project.version ?? project.year}
                  </div>
                  <div className="mt-0.5">{project.role}</div>
                </div>
              </div>

              <p className="text-xs sm:text-sm leading-relaxed text-slate-300">
                {locale === 'zh' ? project.description : project.descriptionEn}
              </p>

              {project.metrics && project.metrics.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {project.metrics.map((m) => (
                    <div
                      key={m.label}
                      className="rounded-2xl border border-white/10 bg-white/[0.035] p-3 sm:p-3.5"
                    >
                      <div className="text-sm font-bold text-white">
                        {locale === 'zh' ? m.value : (m.valueEn ?? m.value)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {locale === 'zh' ? m.label : m.labelEn}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {showFsmSandbox && <FsmSandbox />}
              {showPfUiPlayground && (
                <PfUiPlayground onCopy={() => onCopyCommand?.('PF.UI ResourceDictionary XAML')} />
              )}

              {project.cloneCmd && (
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-sky-400/25 bg-black/55 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Terminal className="h-4 w-4 shrink-0 text-sky-300" />
                    <code className="font-mono-tabular truncate text-xs text-sky-100">
                      {project.cloneCmd}
                    </code>
                  </div>
                  <motion.button
                    layout
                    type="button"
                    onClick={handleCopy}
                    transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                    className={`press-tactile inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      copiedCmd
                        ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                        : 'border-sky-400/35 bg-sky-400/15 text-sky-100 hover:bg-sky-400/25'
                    }`}
                  >
                    {copiedCmd ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-300" />
                        <span className="text-emerald-200">{pick('已复制', 'Copied')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>{pick('复制命令', 'Copy CLI')}</span>
                      </>
                    )}
                  </motion.button>
                </div>
              )}

              <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4 sm:p-5">
                <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-indigo-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{pick('架构与核心亮点', 'Architecture & Highlights')}</span>
                </div>
                <ul className="space-y-2.5">
                  {(locale === 'zh' ? project.highlights : project.highlightsEn).map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-300">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-4 border-t border-white/10 pt-5">
                {project.ecosystemNote && (
                  <div className="inline-flex items-center gap-2 rounded-2xl sm:rounded-full border border-violet-400/30 bg-violet-500/12 px-3.5 py-1.5 text-xs text-violet-200">
                    <Link2 className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {pick('生态定位：', 'Ecosystem: ')}
                      {locale === 'zh'
                        ? project.ecosystemNote
                        : (project.ecosystemNoteEn ?? project.ecosystemNote)}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap gap-2">
                    {project.tools.map((tool) => (
                      <span
                        key={tool}
                        className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-slate-300"
                      >
                        {tool}
                      </span>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {onPulse && (
                      <PulseReactionButton
                        count={pulseCount}
                        myCount={myPulseCount}
                        onPulse={onPulse}
                      />
                    )}
                    {project.link && (
                      <a
                        href={project.link}
                        target="_blank"
                        rel="noreferrer"
                        className="press-tactile inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#05060B] hover:bg-indigo-100"
                      >
                        <span>
                          {project.githubRepo
                            ? pick('前往 GitHub 源码', 'View on GitHub')
                            : pick('查看在线项目', 'Visit Live Project')}
                        </span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </DampedBottomSheet>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
