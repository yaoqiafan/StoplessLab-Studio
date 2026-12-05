import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Database,
  FileText,
  FolderKanban,
  Images,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { cmsApi } from '../../cms/api';
import { useAuth } from '../../cms/AuthContext';
import { useSiteContent } from '../../cms/ContentContext';
import type { AdminOverview, AdminUser, AuthStatus } from '../../cms/types';
import { useLocale } from '../../i18n/LocaleContext';
import { AdminAuthView } from './AdminAuthView';
import { NotesManager } from './NotesManager';
import { ProjectsManager } from './ProjectsManager';
import { MediaManager } from './MediaManager';
import { ProfileTimelineManager } from './ProfileTimelineManager';
import { UsersInvitesManager } from './UsersInvitesManager';

type AdminTab = 'notes' | 'projects' | 'media' | 'users' | 'profile';

interface AdminModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const AdminModal: React.FC<AdminModalProps> = ({ open, onClose, onNotify }) => {
  const { pick } = useLocale();
  const { refreshContent } = useSiteContent();
  const { setAuthenticatedUser, logout: globalLogout } = useAuth();

  const [tab, setTab] = useState<AdminTab>('notes');
  const [loading, setLoading] = useState(true);
  const [backendOffline, setBackendOffline] = useState(false);
  const [forbiddenMember, setForbiddenMember] = useState<AdminUser | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    setBackendOffline(false);
    setForbiddenMember(null);
    try {
      const status = await cmsApi.getAuthStatus();
      setAuthStatus(status);
      setAuthenticatedUser(status.authenticated ? status.user : null);

      if (status.authenticated && status.user) {
        if (status.user.role !== 'admin') {
          setForbiddenMember(status.user);
          setOverview(null);
        } else {
          const data = await cmsApi.getOverview();
          setOverview(data);
        }
      } else {
        setOverview(null);
      }
    } catch {
      setBackendOffline(true);
      setAuthStatus(null);
      setOverview(null);
    } finally {
      setLoading(false);
    }
  }, [setAuthenticatedUser]);

  useEffect(() => {
    if (open) {
      void loadState();
    }
  }, [loadState, open]);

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

  const handleAuthenticated = async (user: AdminUser) => {
    setAuthenticatedUser(user);
    onNotify(`${pick('欢迎回来，', 'Welcome back, ')}${user.displayName || user.username}`);
    await loadState();
    await refreshContent();
  };

  const handleLogout = async () => {
    await globalLogout();
    setOverview(null);
    setForbiddenMember(null);
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false, user: null } : null));
    onNotify(pick('已安全退出登录', 'Signed out cleanly'));
  };

  const syncPublicSite = () => {
    void refreshContent();
  };

  const tabs: Array<{ id: AdminTab; label: string; count?: number; icon: React.ReactNode }> = [
    {
      id: 'notes',
      label: pick('帖子与笔记', 'Posts & Notes'),
      count: overview?.notes.length,
      icon: <FileText className="h-3.5 w-3.5" />,
    },
    {
      id: 'projects',
      label: pick('作品墙管理', 'Projects'),
      count: overview?.projects.length,
      icon: <FolderKanban className="h-3.5 w-3.5" />,
    },
    {
      id: 'media',
      label: pick('图库上传', 'Media'),
      count: overview?.media.length,
      icon: <Images className="h-3.5 w-3.5" />,
    },
    {
      id: 'users',
      label: pick('用户与邀请码', 'Users & Invites'),
      count: overview?.users.length,
      icon: <Users className="h-3.5 w-3.5" />,
    },
    {
      id: 'profile',
      label: pick('档案与设置', 'Profile & Settings'),
      icon: <UserCog className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-2.5 sm:p-5 backdrop-blur-lg"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={pick('无限实验室管理后台', 'StoplessLab Studio Admin CMS')}
            className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#080b15]/97 shadow-[0_32px_100px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.1)]"
          >
            {/* 顶部管理栏 */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-white/[0.02] px-4 py-3.5 sm:px-6">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-indigo-400/35 bg-indigo-500/15 text-indigo-200">
                  <ShieldCheck className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-sm sm:text-base font-bold text-white">
                      {pick('无限实验室 · 站点管理中心', 'StoplessLab Studio · Admin CMS')}
                    </h2>
                    {overview && (
                      <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 font-mono-tabular text-[10px] text-emerald-200">
                        <Database className="h-2.5 w-2.5" />
                        {overview.engine}
                      </span>
                    )}
                  </div>
                  <p className="hidden sm:block text-xs text-slate-400">
                    {overview
                      ? pick(
                          `已登录为主理人 ${overview.user.username} · 所有修改即时同步到全站访客`,
                          `Signed in as admin ${overview.user.username} · Changes publish live immediately`,
                        )
                      : pick('独立轻量 Node.js + SQLite 内容与账号管理服务', 'Lightweight Node.js + SQLite CMS')}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {(overview || forbiddenMember) && (
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-3 py-1.5 text-xs text-slate-300 hover:border-rose-400/40 hover:bg-rose-500/12 hover:text-rose-200 transition-colors cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{pick('退出', 'Sign Out')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={pick('关闭后台', 'Close admin')}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-slate-300 hover:bg-white/12 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 登录后模块切换 Tab 条 */}
            {overview && (
              <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/10 bg-black/25 px-4 py-2 sm:px-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {tabs.map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-gradient-to-r from-indigo-200 via-white to-sky-200 text-[#05060B] font-semibold shadow-[0_0_20px_rgba(129,140,248,0.3)]'
                          : 'border border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                      {typeof item.count === 'number' && (
                        <span
                          className={`font-mono-tabular rounded-full px-1.5 text-[10px] ${
                            active ? 'bg-black/15 text-[#05060B]' : 'bg-white/10 text-slate-400'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* 主内容区 */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
              {loading ? (
                <div className="flex h-64 flex-col items-center justify-center gap-3 text-slate-400">
                  <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/15 border-t-indigo-300" />
                  <span className="text-xs">{pick('正在连接后台服务...', 'Connecting to CMS...')}</span>
                </div>
              ) : forbiddenMember ? (
                <div className="mx-auto flex max-w-md flex-col items-center justify-center py-14 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/35 bg-amber-500/12 text-amber-300">
                    <ShieldAlert className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 text-lg font-bold text-white">
                    {pick('仅限主理人访问站点管理中心', 'Admin Privileges Required')}
                  </h3>
                  <p className="mt-2 text-xs sm:text-sm leading-relaxed text-slate-400">
                    {pick(
                      `你当前以受邀成员 @${forbiddenMember.username} 身份登录，无权修改站点内容或生成邀请码。如需切换主理人账号，请先退出当前会话。`,
                      `Signed in as member @${forbiddenMember.username}. Only lab administrators can manage site content and invite codes.`,
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="mt-5 rounded-full border border-indigo-400/40 bg-indigo-500/18 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-500/30 cursor-pointer"
                  >
                    {pick('退出并切换为主理人登录', 'Sign Out & Switch Account')}
                  </button>
                </div>
              ) : !overview ? (
                <AdminAuthView
                  authStatus={authStatus}
                  backendOffline={backendOffline}
                  onRetryCheck={() => void loadState()}
                  onAuthenticated={(u) => void handleAuthenticated(u)}
                />
              ) : tab === 'notes' ? (
                <NotesManager
                  notes={overview.notes}
                  media={overview.media}
                  onNotesChange={(notes) => {
                    setOverview((prev) => (prev ? { ...prev, notes } : prev));
                    syncPublicSite();
                  }}
                  onMediaChange={(media) =>
                    setOverview((prev) => (prev ? { ...prev, media } : prev))
                  }
                  onNotify={onNotify}
                />
              ) : tab === 'projects' ? (
                <ProjectsManager
                  projects={overview.projects}
                  media={overview.media}
                  onProjectsChange={(projects) => {
                    setOverview((prev) => (prev ? { ...prev, projects } : prev));
                    syncPublicSite();
                  }}
                  onMediaChange={(media) =>
                    setOverview((prev) => (prev ? { ...prev, media } : prev))
                  }
                  onNotify={onNotify}
                />
              ) : tab === 'media' ? (
                <MediaManager
                  media={overview.media}
                  onMediaChange={(media) =>
                    setOverview((prev) => (prev ? { ...prev, media } : prev))
                  }
                  onNotify={onNotify}
                />
              ) : tab === 'users' ? (
                <UsersInvitesManager
                  currentUser={overview.user}
                  users={overview.users}
                  invites={overview.invites}
                  onUsersChange={(users) =>
                    setOverview((prev) => (prev ? { ...prev, users } : prev))
                  }
                  onInvitesChange={(invites) =>
                    setOverview((prev) => (prev ? { ...prev, invites } : prev))
                  }
                  onNotify={onNotify}
                />
              ) : (
                <ProfileTimelineManager
                  user={overview.user}
                  profile={overview.profile}
                  timeline={overview.timeline}
                  onProfileChange={(profile) => {
                    setOverview((prev) => (prev ? { ...prev, profile } : prev));
                    syncPublicSite();
                  }}
                  onTimelineChange={(timeline) => {
                    setOverview((prev) => (prev ? { ...prev, timeline } : prev));
                    syncPublicSite();
                  }}
                  onUserChange={(user) => {
                    setAuthenticatedUser(user);
                    setOverview((prev) => (prev ? { ...prev, user } : prev));
                  }}
                  onNotify={onNotify}
                />
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default AdminModal;
