import React from 'react';
import { motion } from 'framer-motion';
import { Command } from 'lucide-react';
import { siteConfig } from '../data/site';

export type NavSectionId = 'hero' | 'bento' | 'works' | 'timeline' | 'contact';

interface FloatingNavProps {
  activeSection: NavSectionId;
  onOpenCommandPalette: () => void;
}

const navItems: Array<{ id: NavSectionId; label: string; href: string }> = [
  { id: 'hero', label: 'Home', href: '#hero' },
  { id: 'bento', label: 'Studio', href: '#bento' },
  { id: 'works', label: 'Works', href: '#works' },
  { id: 'timeline', label: 'Journey', href: '#timeline' },
  { id: 'contact', label: 'Contact', href: '#contact' },
];

export const FloatingNav: React.FC<FloatingNavProps> = ({
  activeSection,
  onOpenCommandPalette,
}) => {
  return (
    <header className="fixed top-5 inset-x-0 z-40 flex justify-center px-4 pointer-events-none">
      <nav
        aria-label="主导航"
        className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/12 bg-[#0a0c16]/70 px-2 py-1.5 backdrop-blur-xl shadow-[0_12px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.12)]"
      >
        {/* Brand monogram */}
        <a
          href="#hero"
          className="flex items-center gap-2 rounded-full pl-2 pr-3 py-1.5 text-xs font-semibold tracking-[0.14em] text-white/90 hover:text-white transition-colors"
        >
          <img
            src="/avatar.svg"
            alt={siteConfig.brandCn}
            className="h-6 w-6 rounded-full border border-white/20 object-cover shadow-[0_0_16px_rgba(129,140,248,0.55)]"
          />
          <span className="hidden sm:inline uppercase">{siteConfig.brand}</span>
          <span className="hidden lg:inline text-[11px] font-medium tracking-normal text-indigo-300/85">
            {siteConfig.brandCn}
          </span>
        </a>

        <div className="h-4 w-px bg-white/10 hidden sm:block" />

        {/* Navigation links */}
        <div className="flex items-center gap-0.5">
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <a
                key={item.id}
                href={item.href}
                className={`relative rounded-full px-3 sm:px-3.5 py-1.5 text-xs sm:text-[13px] font-medium transition-colors ${
                  isActive ? 'text-[#05060B]' : 'text-slate-300/85 hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="navActivePill"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-gradient-to-r from-indigo-200 via-white to-sky-200 shadow-[0_0_24px_rgba(165,180,252,0.55)]"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </a>
            );
          })}
        </div>

        <div className="h-4 w-px bg-white/10 hidden md:block" />

        {/* Cmd+K shortcut */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="hidden md:flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          title="打开快捷命令面板 (Ctrl+K / ⌘K)"
        >
          <Command className="h-3.5 w-3.5 text-indigo-300" />
          <span className="font-mono-tabular text-[11px] text-slate-300">K</span>
        </button>
      </nav>
    </header>
  );
};
