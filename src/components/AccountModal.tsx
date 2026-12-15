import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  ServerOff,
  ShieldCheck,
  Ticket,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { cmsApi } from '../cms/api';
import { useAuth } from '../cms/AuthContext';
import { useLocale } from '../i18n/LocaleContext';

export type AccountModalMode = 'login' | 'register';

interface AccountModalProps {
  open: boolean;
  initialMode: AccountModalMode;
  prefillInviteCode?: string;
  onClose: () => void;
  onOpenAdmin: () => void;
  onNotify: (msg: string) => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  initialMode,
  prefillInviteCode,
  onClose,
  onOpenAdmin,
  onNotify,
}) => {
  const { pick } = useLocale();
  const {
    initialized,
    authenticated,
    user,
    backendOffline,
    engine,
    refreshAuth,
    setAuthenticatedUser,
    logout,
  } = useAuth();

  const [mode, setMode] = useState<AccountModalMode>(initialMode);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showChangePwd, setShowChangePwd] = useState(false);
  const [currPwd, setCurrPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [newNick, setNewNick] = useState('');

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError(null);
    setPassword('');
    setConfirmPwd('');
    setShowChangePwd(false);
    if (prefillInviteCode) {
      setInviteCode(prefillInviteCode.toUpperCase());
      setMode('register');
    }
    if (user) {
      setNewNick(user.displayName);
    }
    void refreshAuth();
  }, [initialMode, open, prefillInviteCode, refreshAuth, user]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, open]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUser = username.trim();
    if (!initialized) {
      if (password.length < 8) {
        setError(pick('密码至少需要 8 位字符', 'Password must be at least 8 characters'));
        return;
      }
      if (password !== confirmPwd) {
        setError(pick('两次输入的密码不一致', 'Passwords do not match'));
        return;
      }
      setSubmitting(true);
      try {
        const res = await cmsApi.setupAdmin(cleanUser || 'admin', password, setupToken, displayName.trim());
        setAuthenticatedUser(res.user);
        onNotify(pick('主理人账号已初始化并自动登录', 'Admin account initialized!'));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'register') {
      if (!inviteCode.trim()) {
        setError(pick('当前仅支持邀请码注册，请输入邀请码', 'Invite code is required'));
        return;
      }
      if (password.length < 8) {
        setError(pick('密码至少需要 8 位字符', 'Password must be at least 8 characters'));
        return;
      }
      if (password !== confirmPwd) {
        setError(pick('两次输入的密码不一致', 'Passwords do not match'));
        return;
      }
      setSubmitting(true);
      try {
        const res = await cmsApi.registerWithInvite({
          username: cleanUser,
          displayName: displayName.trim() || cleanUser,
          password,
          inviteCode: inviteCode.trim().toUpperCase(),
        });
        setAuthenticatedUser(res.user);
        onNotify(`${pick('注册成功，欢迎加入无限实验室，', 'Welcome to StoplessLab, ')}${res.user.displayName}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Login
    setSubmitting(true);
    try {
      const res = await cmsApi.login(cleanUser, password);
      setAuthenticatedUser(res.user);
      onNotify(`${pick('欢迎回来，', 'Welcome back, ')}${res.user.displayName}`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (newPwd.length < 8) {
      setError(pick('新密码至少需要 8 位字符', 'New password must be at least 8 characters'));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await cmsApi.changePassword(currPwd, user.username, newPwd, newNick.trim());
      setAuthenticatedUser(res.user);
      setCurrPwd('');
      setNewPwd('');
      setShowChangePwd(false);
      onNotify(pick('账号资料与密码已更新', 'Account updated'));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    onNotify(pick('已安全退出当前账号', 'Signed out'));
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-3 sm:p-5 backdrop-blur-lg"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={pick('无限实验室账号中心', 'StoplessLab Account')}
            className="w-full max-w-md overflow-hidden rounded-3xl border border-white/15 bg-[#090c17]/97 shadow-[0_30px_90px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.1)]"
          >
            {/* 顶部栏 */}
            <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.02] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-indigo-400/35 bg-indigo-500/15 text-indigo-200">
                  {authenticated ? (
                    <UserCheck className="h-4 w-4" />
                  ) : mode === 'register' ? (
                    <UserPlus className="h-4 w-4" />
                  ) : (
                    <Lock className="h-4 w-4" />
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {authenticated
                      ? pick('我的实验室账号', 'My Lab Account')
                      : !initialized
                        ? pick('初始化主理人账号', 'Initialize Owner Account')
                        : mode === 'register'
                          ? pick('邀请码注册账号', 'Invite-Only Sign Up')
                          : pick('登录无限实验室', 'Sign In to StoplessLab')}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {authenticated
                      ? pick('已认证会话 · 多端能力就绪', 'Authenticated session')
                      : pick('受邀制私有实验室 · 仅支持邀请码注册', 'Private invite-only lab membership')}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label={pick('关闭账号窗口', 'Close account dialog')}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[80vh] overflow-y-auto p-5">
              {backendOffline ? (
                <div className="py-6 text-center space-y-3">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/12 text-amber-300">
                    <ServerOff className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-semibold text-white">
                    {pick('后端账号服务未连接', 'Auth Service Offline')}
                  </p>
                  <p className="text-xs text-slate-400">
                    {pick(
                      '启动轻量 Node.js + SQLite 服务后即可使用邀请码注册与账号登录。',
                      'Start the lightweight Node.js + SQLite server to enable sign-in and invite registration.',
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => void refreshAuth()}
                    className="rounded-full border border-indigo-400/35 bg-indigo-500/15 px-4 py-1.5 text-xs font-medium text-indigo-100 hover:bg-indigo-500/25 cursor-pointer"
                  >
                    {pick('重新检测', 'Retry')}
                  </button>
                </div>
              ) : authenticated && user ? (
                /* 已登录账号面板 */
                <div className="space-y-4">
                  <div className="flex items-center gap-3.5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-400/40 via-sky-400/30 to-violet-400/40 border border-white/20 text-lg font-bold text-white uppercase">
                      {(user.displayName || user.username).slice(0, 1)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-base font-bold text-white">
                          {user.displayName}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            user.role === 'admin'
                              ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                              : 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                          }`}
                        >
                          {user.role === 'admin'
                            ? pick('主理人 Admin', 'Admin')
                            : pick('受邀成员 Member', 'Member')}
                        </span>
                      </div>
                      <p className="font-mono-tabular mt-0.5 text-xs text-slate-400">
                        @{user.username} · ID #{user.id}
                      </p>
                    </div>
                  </div>

                  {user.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAdmin();
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 py-2.5 text-xs font-semibold text-[#05060B] shadow-[0_0_24px_rgba(129,140,248,0.3)] hover:opacity-95 cursor-pointer"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      <span>{pick('进入站点管理中心（发帖 / 作品 / 邀请码）', 'Open Admin Center')}</span>
                    </button>
                  )}

                  <div className="rounded-2xl border border-white/10 bg-black/30 p-3.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowChangePwd((v) => !v);
                        setError(null);
                      }}
                      className="flex w-full items-center justify-between text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <KeyRound className="h-3.5 w-3.5 text-sky-300" />
                        {pick('修改昵称与登录密码', 'Change Nickname & Password')}
                      </span>
                      <span className="text-slate-500">{showChangePwd ? '▾' : '▸'}</span>
                    </button>

                    {showChangePwd && (
                      <form onSubmit={handleChangePwd} className="mt-3 space-y-2.5">
                        <input
                          type="text"
                          value={newNick}
                          onChange={(e) => setNewNick(e.target.value)}
                          placeholder={pick('显示昵称', 'Display Name')}
                          className="w-full rounded-xl border border-white/10 bg-black/45 px-3 py-2 text-xs text-white outline-none"
                        />
                        <input
                          type="password"
                          required
                          value={currPwd}
                          onChange={(e) => setCurrPwd(e.target.value)}
                          placeholder={pick('当前密码', 'Current password')}
                          className="w-full rounded-xl border border-white/10 bg-black/45 px-3 py-2 text-xs text-white outline-none"
                        />
                        <input
                          type="password"
                          required
                          value={newPwd}
                          onChange={(e) => setNewPwd(e.target.value)}
                          placeholder={pick('新密码（至少 8 位）', 'New password (8+ chars)')}
                          className="w-full rounded-xl border border-white/10 bg-black/45 px-3 py-2 text-xs text-white outline-none"
                        />
                        {error && <p className="text-xs text-rose-300">{error}</p>}
                        <button
                          type="submit"
                          disabled={submitting}
                          className="w-full rounded-xl border border-sky-400/35 bg-sky-500/18 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/28 cursor-pointer"
                        >
                          {submitting ? pick('保存中...', 'Saving...') : pick('确认修改', 'Save Changes')}
                        </button>
                      </form>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-400/25 bg-rose-500/10 py-2.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{pick('退出登录', 'Sign Out')}</span>
                  </button>
                </div>
              ) : (
                /* 登录 / 邀请码注册 / 首次初始化表单 */
                <div className="space-y-4">
                  {initialized && (
                    <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/35 p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMode('login');
                          setError(null);
                        }}
                        className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          mode === 'login'
                            ? 'bg-gradient-to-r from-indigo-200 to-sky-200 text-[#05060B]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {pick('账号登录', 'Sign In')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('register');
                          setError(null);
                        }}
                        className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          mode === 'register'
                            ? 'bg-gradient-to-r from-indigo-200 to-sky-200 text-[#05060B]'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {pick('邀请码注册', 'Invite Sign Up')}
                      </button>
                    </div>
                  )}

                  {initialized && mode === 'register' && (
                    <div className="flex items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-200">
                      <Ticket className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {pick(
                          '当前仅开放受邀注册，请联系主理人获取邀请码。',
                          'Invite-only registration. Ask the lab owner for an invite code.',
                        )}
                      </span>
                    </div>
                  )}

                  <form onSubmit={handleAuthSubmit} className="space-y-3.5">
                    {!initialized && (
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
                          className="font-mono-tabular mt-1 w-full rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-400/70"
                        />
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                          {pick(
                            '在服务器上运行 sudo cat /var/lib/stoplesslab-cms/.setup-token 查看（或使用 SETUP_TOKEN 环境变量的值）',
                            'On the server run: sudo cat /var/lib/stoplesslab-cms/.setup-token (or use the SETUP_TOKEN env value)',
                          )}
                        </p>
                      </div>
                    )}

                    {initialized && mode === 'register' && (
                      <div>
                        <label className="block text-xs font-medium text-slate-300">
                          {pick('专属邀请码 *', 'Invite Code *')}
                        </label>
                        <input
                          type="text"
                          required
                          value={inviteCode}
                          onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                          placeholder="SLAB-XXXX-XXXX"
                          className="font-mono-tabular mt-1 w-full rounded-xl border border-sky-400/35 bg-black/45 px-3.5 py-2.5 text-sm uppercase tracking-wider text-sky-200 placeholder-slate-600 outline-none focus:border-sky-300"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-300">
                        {pick('用户名（字母/数字）*', 'Username *')}
                      </label>
                      <input
                        type="text"
                        required
                        autoComplete="username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder={!initialized ? 'admin' : 'ethen'}
                        className="mt-1 w-full rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-400/70"
                      />
                    </div>

                    {(!initialized || mode === 'register') && (
                      <div>
                        <label className="block text-xs font-medium text-slate-300">
                          {pick('显示昵称（可选）', 'Display Name (Optional)')}
                        </label>
                        <input
                          type="text"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder={pick('留空默认使用用户名', 'Defaults to username')}
                          className="mt-1 w-full rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-400/70"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-300">
                        {!initialized || mode === 'register'
                          ? pick('登录密码（至少 8 位）*', 'Password (8+ chars) *')
                          : pick('登录密码 *', 'Password *')}
                      </label>
                      <div className="relative mt-1">
                        <input
                          type={showPwd ? 'text' : 'password'}
                          required
                          autoComplete={
                            !initialized || mode === 'register'
                              ? 'new-password'
                              : 'current-password'
                          }
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 pr-10 text-sm text-white outline-none focus:border-indigo-400/70"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPwd((v) => !v)}
                          aria-label={pick('切换密码显示', 'Toggle password')}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                        >
                          {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    {(!initialized || mode === 'register') && (
                      <div>
                        <label className="block text-xs font-medium text-slate-300">
                          {pick('确认密码 *', 'Confirm Password *')}
                        </label>
                        <input
                          type={showPwd ? 'text' : 'password'}
                          required
                          autoComplete="new-password"
                          value={confirmPwd}
                          onChange={(e) => setConfirmPwd(e.target.value)}
                          placeholder="••••••••"
                          className="mt-1 w-full rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-400/70"
                        />
                      </div>
                    )}

                    {error && (
                      <div className="rounded-xl border border-rose-400/35 bg-rose-500/12 px-3 py-2 text-xs text-rose-200">
                        {error}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 py-2.5 text-sm font-semibold text-[#05060B] shadow-[0_0_24px_rgba(129,140,248,0.3)] hover:opacity-95 disabled:opacity-60 cursor-pointer"
                    >
                      {submitting
                        ? pick('提交中...', 'Submitting...')
                        : !initialized
                          ? pick('初始化主理人账号', 'Initialize Owner Account')
                          : mode === 'register'
                            ? pick('验证邀请码并注册', 'Verify Invite & Register')
                            : pick('立即登录', 'Sign In')}
                    </button>
                  </form>

                  <div className="flex items-center justify-between border-t border-white/8 pt-3 text-[11px] text-slate-500">
                    <span>scrypt · HttpOnly Cookie</span>
                    <span className="font-mono-tabular uppercase">{engine || 'sqlite'}</span>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
