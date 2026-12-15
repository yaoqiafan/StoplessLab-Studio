import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ServerOff, ShieldCheck } from 'lucide-react';
import { cmsApi } from '../../cms/api';
import type { AdminUser, AuthStatus } from '../../cms/types';
import { useLocale } from '../../i18n/LocaleContext';

interface AdminAuthViewProps {
  authStatus: AuthStatus | null;
  backendOffline: boolean;
  onRetryCheck: () => void;
  onAuthenticated: (user: AdminUser) => void;
}

export const AdminAuthView: React.FC<AdminAuthViewProps> = ({
  authStatus,
  backendOffline,
  onRetryCheck,
  onAuthenticated,
}) => {
  const { pick } = useLocale();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (backendOffline) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center justify-center py-12 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/12 text-amber-300">
          <ServerOff className="h-6 w-6" />
        </div>
        <h3 className="mt-4 text-lg font-bold text-white">
          {pick('未检测到 CMS 后端服务', 'CMS Backend Not Connected')}
        </h3>
        <p className="mt-2 text-xs sm:text-sm leading-relaxed text-slate-400">
          {pick(
            '当前页面以纯静态模式运行。启动 Node.js + SQLite 轻量后台服务后即可登录管理帖子、作品、图库与个人档案。',
            'The site is running in pure static fallback mode. Start the lightweight Node.js + SQLite CMS server to sign in and edit content.',
          )}
        </p>
        <div className="mt-5 w-full rounded-xl border border-white/10 bg-black/45 p-3.5 text-left font-mono-tabular text-xs text-sky-200 space-y-1.5">
          <div className="text-[11px] text-slate-500">
            {pick('# 本地一键全栈启动：', '# Local full-stack preview:')}
          </div>
          <div>npm run start</div>
          <div className="pt-1.5 text-[11px] text-slate-500">
            {pick('# 轻量云服务器启动：', '# Cloud VPS systemd service:')}
          </div>
          <div>sudo systemctl status stoplesslab-cms</div>
        </div>
        <button
          type="button"
          onClick={onRetryCheck}
          className="mt-5 rounded-full border border-indigo-400/40 bg-indigo-500/18 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-500/30 cursor-pointer transition-colors"
        >
          {pick('重新检测服务连接', 'Retry Connection')}
        </button>
      </div>
    );
  }

  const isSetup = authStatus && !authStatus.initialized;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSetup) {
      if (password.length < 8) {
        setError(pick('管理员密码至少需要 8 位字符', 'Password must be at least 8 characters'));
        return;
      }
      if (password !== confirmPwd) {
        setError(pick('两次输入的密码不一致', 'Passwords do not match'));
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = isSetup
        ? await cmsApi.setupAdmin(username.trim(), password, setupToken)
        : await cmsApi.login(username.trim(), password);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center justify-center py-8 sm:py-12">
      <div className="w-full rounded-3xl border border-white/12 bg-white/[0.03] p-6 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.5)]">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-indigo-400/35 bg-indigo-500/15 text-indigo-200">
            {isSetup ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">
              {isSetup
                ? pick('初始化主理人账号', 'Initialize Admin Account')
                : pick('登录无限实验室后台', 'Sign In to StoplessLab CMS')}
            </h3>
            <p className="text-xs text-slate-400">
              {isSetup
                ? pick('首次启动安全设置：创建后此入口将永久锁定', 'First-time setup: locks permanently after creation')
                : pick('管理实验笔记、作品墙、WebP 图库与个人档案', 'Manage posts, works, WebP gallery & site profile')}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {isSetup && (
            <div>
              <label className="block text-xs font-medium text-slate-300">
                {pick('初始化口令 *', 'Setup Token *')}
              </label>
              <input
                type="text"
                required
                autoComplete="off"
                spellCheck={false}
                value={setupToken}
                onChange={(e) => setSetupToken(e.target.value)}
                placeholder={pick('服务器数据目录里的 .setup-token', 'From .setup-token on the server')}
                className="font-mono-tabular mt-1.5 w-full rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-400/70"
              />
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                {pick(
                  '在服务器上运行 sudo cat /var/lib/stoplesslab-cms/.setup-token 查看（或使用 SETUP_TOKEN 环境变量的值）',
                  'On the server run: sudo cat /var/lib/stoplesslab-cms/.setup-token (or use the SETUP_TOKEN env value)',
                )}
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300">
              {pick('管理员用户名', 'Username')}
            </label>
            <input
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-400/70"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              {isSetup ? pick('设置强密码（至少 8 位）', 'Strong Password (8+ chars)') : pick('登录密码', 'Password')}
            </label>
            <div className="relative mt-1.5">
              <input
                type={showPwd ? 'text' : 'password'}
                required
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 pr-10 text-sm text-white outline-none focus:border-indigo-400/70"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={pick('切换密码可见性', 'Toggle password visibility')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {isSetup && (
            <div>
              <label className="block text-xs font-medium text-slate-300">
                {pick('确认密码', 'Confirm Password')}
              </label>
              <input
                type={showPwd ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={confirmPwd}
                onChange={(e) => setConfirmPwd(e.target.value)}
                placeholder="••••••••"
                className="mt-1.5 w-full rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-400/70"
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-400/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 py-2.5 text-sm font-semibold text-[#05060B] shadow-[0_0_28px_rgba(129,140,248,0.35)] hover:opacity-95 disabled:opacity-60 cursor-pointer transition-all"
          >
            {submitting
              ? pick('验证中...', 'Authenticating...')
              : isSetup
                ? pick('创建管理员并进入后台', 'Create Admin & Enter')
                : pick('安全登录后台', 'Sign In')}
          </button>
        </form>

        <div className="mt-5 flex items-center justify-between border-t border-white/8 pt-4 text-[11px] text-slate-500">
          <span>scrypt · HttpOnly Cookie</span>
          <span className="font-mono-tabular uppercase">
            {authStatus?.engine ?? 'sqlite'}
          </span>
        </div>
      </div>
    </div>
  );
};
