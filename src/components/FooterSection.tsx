import React from 'react';
import { ArrowUpRight, Check, Copy, Mail } from 'lucide-react';
import { siteConfig } from '../data/site';

interface FooterSectionProps {
  onCopyEmail: () => void;
  emailCopied: boolean;
}

export const FooterSection: React.FC<FooterSectionProps> = ({ onCopyEmail, emailCopied }) => {
  return (
    <footer
      id="contact"
      className="relative z-20 mt-12 overflow-hidden border-t border-white/8 bg-[#04050a]/90 pt-20 pb-12"
    >
      {/* 底部柔光 */}
      <div className="pointer-events-none absolute -bottom-24 left-1/2 h-72 w-[720px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(99,102,241,0.22),transparent_70%)] blur-3xl" />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-8">
        <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-end">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-indigo-300/90">
              04 // START A CONVERSATION
            </p>
            <h2 className="font-display mt-3 text-3xl sm:text-5xl font-bold tracking-tight text-white">
              有酷炫的想法？
              <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-200 via-sky-200 to-violet-300">
                一起把它做出来。
              </span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onCopyEmail}
              className="inline-flex items-center gap-2.5 rounded-full bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-6 py-3.5 text-sm font-semibold text-[#05060B] shadow-[0_0_36px_rgba(129,140,248,0.4)] hover:-translate-y-0.5 transition-all cursor-pointer"
            >
              {emailCopied ? (
                <>
                  <Check className="h-4 w-4 text-emerald-700" />
                  <span>已复制：{siteConfig.email}</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>{siteConfig.email}</span>
                </>
              )}
            </button>

            <a
              href={`mailto:${siteConfig.email}`}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-5 py-3.5 text-sm font-medium text-white hover:bg-white/12 transition-colors"
            >
              <Mail className="h-4 w-4 text-indigo-300" />
              <span>发邮件</span>
            </a>
          </div>
        </div>

        {/* 社交磁吸链接条 */}
        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-y border-white/8 py-6">
          <div className="flex flex-wrap items-center gap-2.5">
            {siteConfig.socials.map((s) => (
              <a
                key={s.label}
                href={s.href}
                target={s.href.startsWith('http') ? '_blank' : undefined}
                rel={s.href.startsWith('http') ? 'noreferrer' : undefined}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-4 py-2 text-xs font-medium text-slate-300 hover:border-indigo-300/45 hover:bg-white/[0.08] hover:text-white transition-all"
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

        {/* 巨型仪式感水印 */}
        <div className="mt-10 select-none overflow-hidden text-center">
          <p className="font-display text-[12vw] lg:text-[132px] font-extrabold leading-none tracking-[-0.06em] text-white/[0.045]">
            {siteConfig.heroWordmark}
          </p>
        </div>

        <div className="mt-4 flex flex-col items-center justify-between gap-2 text-xs text-slate-500 sm:flex-row">
          <span>
            © {new Date().getFullYear()} {siteConfig.brandCn} · {siteConfig.brand}{' '}
            {siteConfig.brandSuffix}. All rights reserved.
          </span>
          <span className="font-mono-tabular">Press Ctrl / ⌘ + K for Command Palette</span>
        </div>
      </div>
    </footer>
  );
};
