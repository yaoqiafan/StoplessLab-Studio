import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, CheckCircle2, Sparkles, X } from 'lucide-react';
import type { ProjectItem } from '../data/site';
import { ProjectVisual } from './ProjectVisual';

interface ProjectModalProps {
  project: ProjectItem | null;
  onClose: () => void;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({ project, onClose }) => {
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

  return (
    <AnimatePresence>
      {project && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 sm:p-6 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-project-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-white/15 bg-[#0a0d17]/95 shadow-[0_32px_100px_rgba(0,0,0,0.85)]"
          >
            {/* 关闭按钮 */}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭作品详情"
              className="absolute top-4 right-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/60 text-slate-200 hover:bg-white/15 hover:text-white transition-colors cursor-pointer backdrop-blur-md"
            >
              <X className="h-4 w-4" />
            </button>

            {/* 沉浸式顶部预览区（有 videoUrl 时自动切为原生高清视频播放器） */}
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

              <div className="pointer-events-none absolute bottom-4 left-5 flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-white/20 bg-black/60 px-3 py-1 text-xs font-medium text-indigo-200 backdrop-blur-md">
                  {project.category}
                </span>
                <span className="font-mono-tabular rounded-full border border-white/15 bg-black/60 px-3 py-1 text-xs text-slate-200 backdrop-blur-md">
                  {project.durationOrMetric}
                </span>
              </div>
            </div>

            {/* 详情内容区 */}
            <div className="space-y-6 p-6 sm:p-8">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 id="modal-project-title" className="font-display text-2xl sm:text-3xl font-bold text-white">
                    {project.title}
                  </h3>
                  <p className="mt-1 text-sm font-medium text-indigo-300">{project.subtitle}</p>
                </div>
                <div className="text-left sm:text-right text-xs text-slate-400">
                  <div className="font-mono-tabular text-slate-200">{project.year}</div>
                  <div className="mt-0.5">{project.role}</div>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-slate-300">{project.description}</p>

              {/* 项目亮点 */}
              <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-5">
                <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-indigo-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>创作与技术亮点</span>
                </div>
                <ul className="space-y-2.5">
                  {project.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-sm text-slate-300">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* 工具栈 + 外链 */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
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

                {project.link && (
                  <a
                    href={project.link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#05060B] hover:bg-indigo-100 transition-colors"
                  >
                    <span>查看在线项目</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
