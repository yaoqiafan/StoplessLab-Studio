import React, { useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { ArrowUpRight, Check, Copy, Lock, Mail, Share2, ShieldCheck, Terminal } from 'lucide-react';
import { siteConfig } from '../data/site';
import { useSiteContent } from '../cms/ContentContext';
import { useLocale } from '../i18n/LocaleContext';
import { RadioSignalWall } from './RadioSignalWall';

interface FooterSectionProps {
  onCopyEmail: () => void;
  emailCopied: boolean;
  onOpenShareCard: () => void;
  onOpenAdmin: () => void;
  onOpenTerminal?: () => void;
  onNotify?: (msg: string) => void;
}

export const FooterSection: React.FC<FooterSectionProps> = ({
  onCopyEmail,
  emailCopied,
  onOpenShareCard,
  onOpenAdmin,
  onOpenTerminal,
  onNotify,
}) => {
  const { pick } = useLocale();
  const { profile } = useSiteContent();
  const footerRef = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: footerRef,
    offset: ['start end', 'end end'],
  });
  const glowY = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [70, -18]);
  const watermarkY = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [54, -8]);
  const watermarkScale = useTransform(scrollYProgress, [0, 1], reduced ? [1, 1] : [0.92, 1.02]);
  const watermarkOpacity = useTransform(scrollYProgress, [0, 1], reduced ? [1, 1] : [0.45, 1]);

  return (
    <footer
      ref={footerRef}
      id="contact"
      className="relative z-20 mt-12 scroll-mt-20 overflow-hidden border-t border-white/8 bg-[#04050a]/90 pt-16 sm:pt-20 pb-10"
    >
      {/* 底部柔光（随滚动缓缓浮起） */}
      <motion.div
        style={{ y: glowY, willChange: 'transform' }}
        className="pointer-events-none absolute -bottom-24 left-1/2 h-72 w-[720px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(99,102,241,0.22),transparent_70%)] blur-3xl"
      />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-8">
        <div className="flex flex-col items-start justify-between gap-7 lg:flex-row lg:items-end">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-indigo-300/90">
              06 // START A CONVERSATION
            </p>
            <h2 className="font-display mt-3 text-2xl sm:text-5xl font-bold tracking-tight text-white">
              {pick('有酷炫的想法？', 'Got an ambitious idea?')}
              <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-200 via-sky-200 to-indigo-300">
                {pick('一起把它做出来。', "Let's build it together.")}
              </span>
            </h2>
          </div>

          <div className="flex w-full sm:w-auto flex-wrap items-center gap-3">
            <motion.button
              layout
              type="button"
              onClick={onCopyEmail}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className={`press-tactile inline-flex max-w-full items-center gap-2.5 rounded-full px-5 sm:px-6 py-3 sm:py-3.5 text-xs sm:text-sm font-semibold hover:-translate-y-0.5 cursor-pointer ${
                emailCopied
                  ? 'bg-gradient-to-r from-emerald-200 via-white to-emerald-100 text-[#042318] shadow-[0_0_36px_rgba(52,211,153,0.45)]'
                  : 'bg-gradient-to-r from-indigo-200 via-white to-sky-200 text-[#05060B] shadow-[0_0_36px_rgba(129,140,248,0.4)]'
              }`}
            >
              {emailCopied ? (
                <>
                  <Check className="h-4 w-4 shrink-0 text-emerald-700" />
                  <span className="truncate">
                    {pick('已复制：', 'Copied: ')}
                    {profile.email}
                  </span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 shrink-0" />
                  <span className="truncate">{profile.email}</span>
                </>
              )}
            </motion.button>

            <a
              href={`mailto:${profile.email}`}
              className="press-tactile inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-5 py-3 sm:py-3.5 text-xs sm:text-sm font-medium text-white hover:bg-white/12"
            >
              <Mail className="h-4 w-4 text-indigo-300" />
              <span>{pick('发邮件', 'Email Me')}</span>
            </a>

            <button
              type="button"
              onClick={onOpenShareCard}
              className="press-tactile inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/12 px-5 py-3 sm:py-3.5 text-xs sm:text-sm font-medium text-indigo-100 hover:border-indigo-300/60 hover:bg-indigo-500/22 cursor-pointer"
            >
              <Share2 className="h-4 w-4 text-sky-300" />
              <span>{pick('分享名片', 'Share Card')}</span>
            </button>
          </div>
        </div>

        {/* 社交磁吸链接条 */}
        <div className="mt-10 sm:mt-12 flex flex-wrap items-center justify-between gap-4 border-y border-white/8 py-6">
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            {siteConfig.socials.map((s) => (
              <a
                key={s.label}
                href={s.href}
                target={s.href.startsWith('http') ? '_blank' : undefined}
                rel={s.href.startsWith('http') ? 'noreferrer' : undefined}
                className="press-tactile inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3.5 sm:px-4 py-2 text-xs font-medium text-slate-300 hover:border-indigo-300/45 hover:bg-white/[0.08] hover:text-white"
              >
                <span>{s.label}</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
              </a>
            ))}
          </div>

          <div className="flex items-center gap-2 font-mono-tabular text-[11px] text-slate-500">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span>PURE STATIC WEBGL · LIGHTWEIGHT SERVER READY</span>
          </div>
        </div>

        {/* 深空访客电台信号墙 */}
        <RadioSignalWall onNotify={onNotify} />

        {/* 巨型仪式感水印（视差上浮微放大） */}
        <div className="mt-8 sm:mt-10 select-none overflow-hidden text-center">
          <motion.p
            style={{
              y: watermarkY,
              scale: watermarkScale,
              opacity: watermarkOpacity,
              willChange: 'transform',
            }}
            className="font-display text-[13vw] lg:text-[132px] font-extrabold leading-none tracking-[-0.06em] text-white/[0.048]"
          >
            {profile.heroWordmark}
          </motion.p>
        </div>

        {/* 版权信息 + 工信部合规 ICP 备案号（直链 beian.miit.gov.cn）+ 隐蔽后台入口 */}
        <div className="mt-5 flex flex-col items-center justify-between gap-3 border-t border-white/6 pt-5 pb-1 text-center text-xs text-slate-400 sm:flex-row sm:pr-14 sm:text-left">
          <div className="flex flex-wrap items-center justify-center gap-3 sm:justify-start">
            <span className="text-slate-500">
              © {new Date().getFullYear()} {profile.ownerName} · {profile.brandCn} (
              {profile.brand} {profile.brandSuffix})
            </span>

            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-1 rounded-full border border-white/8 bg-white/[0.025] px-2.5 py-0.5 text-[11px] text-slate-500 hover:border-indigo-400/35 hover:bg-white/[0.07] hover:text-indigo-200 transition-colors cursor-pointer"
              title={pick('登录站点管理后台 (#admin)', 'Open Admin CMS (#admin)')}
            >
              <Lock className="h-2.5 w-2.5" />
              <span>{pick('管理', 'Admin')}</span>
            </button>

            {onOpenTerminal && (
              <button
                type="button"
                onClick={onOpenTerminal}
                className="press-tactile inline-flex items-center gap-1 rounded-full border border-white/8 bg-white/[0.025] px-2.5 py-0.5 font-mono-tabular text-[11px] text-slate-500 hover:border-sky-400/40 hover:bg-sky-500/10 hover:text-sky-200 cursor-pointer"
                title={pick('呼出深空极客下拉终端 (快捷键 ` )', 'Open Quake Terminal (press `)')}
              >
                <Terminal className="h-2.5 w-2.5" />
                <span>~</span>
              </button>
            )}
          </div>

          {profile.icpNumber && (
            <a
              href={profile.icpUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1.5 font-mono-tabular text-xs text-slate-400 hover:text-white underline-offset-4 hover:underline transition-colors"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-slate-500" />
              <span>{profile.icpNumber}</span>
            </a>
          )}
        </div>
      </div>
    </footer>
  );
};
