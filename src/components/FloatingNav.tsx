import React from 'react';
import { motion } from 'framer-motion';
import { Command, Globe, User, Volume2, VolumeX } from 'lucide-react';
import { siteConfig } from '../data/site';
import { useAuth } from '../cms/AuthContext';
import { useLocale } from '../i18n/LocaleContext';
import { sfx, toggleSfx, useSfxEnabled } from '../utils/sfx';

export type NavSectionId = 'hero' | 'bento' | 'works' | 'tools' | 'notes' | 'timeline' | 'contact';

interface FloatingNavProps {
  activeSection: NavSectionId;
  onOpenCommandPalette: () => void;
  onOpenAccount: () => void;
}

export const FloatingNav: React.FC<FloatingNavProps> = ({
  activeSection,
  onOpenCommandPalette,
  onOpenAccount,
}) => {
  const { locale, toggleLocale, pick } = useLocale();
  const { authenticated, user } = useAuth();
  const sfxEnabled = useSfxEnabled();

  const navItems: Array<{
    id: NavSectionId;
    label: string;
    href: string;
    hideOnXs?: boolean;
  }> = [
    { id: 'hero', label: pick('首页', 'Home'), href: '#hero', hideOnXs: true },
    { id: 'bento', label: pick('空间', 'Studio'), href: '#bento' },
    { id: 'works', label: pick('作品', 'Works'), href: '#works' },
    { id: 'tools', label: pick('工具', 'Tools'), href: '#tools' },
    { id: 'notes', label: pick('笔记', 'Notes'), href: '#notes' },
    { id: 'timeline', label: pick('轨迹', 'Journey'), href: '#timeline', hideOnXs: true },
    { id: 'contact', label: pick('联系', 'Contact'), href: '#contact' },
  ];

  return (
    <header className="fixed top-4 sm:top-5 inset-x-0 z-40 flex justify-center px-3 sm:px-4 pointer-events-none">
      <nav
        aria-label={pick('主导航', 'Main navigation')}
        className="pointer-events-auto flex max-w-full items-center gap-1 sm:gap-1.5 rounded-full border border-white/12 bg-[#0a0c16]/78 px-1.5 sm:px-2 py-1.5 backdrop-blur-xl shadow-[0_12px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.12)]"
      >
        {/* Brand avatar monogram（手机端点击即可回首页，节省空间） */}
        <a
          href="#hero"
          aria-label={siteConfig.brandCn}
          className="flex shrink-0 items-center gap-2 rounded-full pl-1 sm:pl-2 pr-1.5 sm:pr-3 py-1 text-xs font-semibold tracking-[0.14em] text-white/90 hover:text-white transition-colors"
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

        {/* Navigation links（390px 窄屏精准单行不溢屏） */}
        <div className="flex items-center gap-0.5">
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <a
                key={item.id}
                href={item.href}
                onClick={() => sfx.tap()}
                className={`press-tactile relative rounded-full px-2 sm:px-3.5 py-1.5 text-[11px] sm:text-[13px] font-medium whitespace-nowrap ${
                  item.hideOnXs ? 'hidden sm:inline-flex' : 'inline-flex'
                } ${isActive ? 'text-[#05060B]' : 'text-slate-300/85 hover:text-white'}`}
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

        <div className="h-4 w-px bg-white/10" />

        {/* 中 / EN 语言切换胶囊（桌面 + 手机端均可见） */}
        <button
          type="button"
          onClick={() => {
            sfx.switch();
            toggleLocale();
          }}
          aria-label={pick('切换为英文', 'Switch to Chinese')}
          title={pick('切换为英文 (EN)', 'Switch to Chinese (中文)')}
          className="press-tactile inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] px-2 sm:px-2.5 py-1.5 text-[11px] font-semibold text-indigo-200 hover:border-indigo-300/50 hover:bg-white/12 hover:text-white cursor-pointer"
        >
          <Globe className="h-3 w-3 text-sky-300 hidden sm:inline" />
          <span>{locale === 'zh' ? 'EN' : '中文'}</span>
        </button>

        {/* 陶瓷微触觉音效开关（默认静音，桌面端显示，手机端可在 ⌘K 开关） */}
        <button
          type="button"
          onClick={() => toggleSfx()}
          aria-pressed={sfxEnabled}
          aria-label={
            sfxEnabled
              ? pick('关闭陶瓷微触觉音效', 'Mute tactile micro-SFX')
              : pick('开启陶瓷微触觉音效', 'Enable tactile micro-SFX')
          }
          title={
            sfxEnabled
              ? pick('微触觉音效：已开启（点击静音）', 'Tactile Micro-SFX: ON (click to mute)')
              : pick('微触觉音效：已静音（点击开启）', 'Tactile Micro-SFX: OFF (click to enable)')
          }
          className={`press-tactile hidden sm:inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border cursor-pointer ${
            sfxEnabled
              ? 'border-indigo-300/45 bg-indigo-500/20 text-indigo-200 shadow-[0_0_14px_rgba(129,140,248,0.35)]'
              : 'border-white/10 bg-white/[0.05] text-slate-400 hover:border-white/25 hover:text-white'
          }`}
        >
          {sfxEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
        </button>

        {/* 账号登录 / 邀请注册入口（手机端极简圆按钮，桌面端带状态胶囊） */}
        <button
          type="button"
          onClick={onOpenAccount}
          aria-label={
            authenticated && user
              ? `${user.displayName}`
              : pick('登录或邀请码注册', 'Sign in or invite register')
          }
          title={
            authenticated && user
              ? `${user.displayName} (@${user.username})`
              : pick('账号登录 / 邀请码注册', 'Sign In / Invite Register')
          }
          className={`press-tactile inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 sm:px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
            authenticated && user
              ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20'
              : 'border-white/10 bg-white/[0.06] text-slate-200 hover:border-sky-300/45 hover:bg-white/12 hover:text-white'
          }`}
        >
          {authenticated && user ? (
            <>
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-400/25 text-[10px] font-bold text-emerald-100 uppercase">
                {(user.displayName || user.username).slice(0, 1)}
              </span>
              <span className="hidden md:inline max-w-[72px] truncate">{user.displayName}</span>
            </>
          ) : (
            <>
              <User className="h-3.5 w-3.5 text-sky-300" />
              <span className="hidden sm:inline">{pick('登录', 'Sign In')}</span>
            </>
          )}
        </button>

        {/* Cmd+K shortcut（桌面端） */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="press-tactile hidden md:flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          title={pick('打开快捷命令面板 (Ctrl+K / ⌘K)', 'Open Command Palette (Ctrl+K / ⌘K)')}
        >
          <Command className="h-3.5 w-3.5 text-indigo-300" />
          <span className="font-mono-tabular text-[11px] text-slate-300">K</span>
        </button>
      </nav>
    </header>
  );
};
