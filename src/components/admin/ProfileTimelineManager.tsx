import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Download, KeyRound, Plus, Save, Trash2 } from 'lucide-react';
import type { TimelineItem } from '../../data/site';
import { cmsApi } from '../../cms/api';
import type { AdminUser, SiteProfile } from '../../cms/types';
import { useLocale } from '../../i18n/LocaleContext';

interface ProfileTimelineManagerProps {
  user: AdminUser;
  profile: SiteProfile;
  timeline: TimelineItem[];
  onProfileChange: (profile: SiteProfile) => void;
  onTimelineChange: (timeline: TimelineItem[]) => void;
  onUserChange: (user: AdminUser) => void;
  onNotify: (msg: string) => void;
}

export const ProfileTimelineManager: React.FC<ProfileTimelineManagerProps> = ({
  user,
  profile,
  timeline,
  onProfileChange,
  onTimelineChange,
  onUserChange,
  onNotify,
}) => {
  const { pick } = useLocale();
  const [form, setForm] = useState<SiteProfile>(profile);
  const [tl, setTl] = useState<TimelineItem[]>(timeline);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingTimeline, setSavingTimeline] = useState(false);

  const [currPwd, setCurrPwd] = useState('');
  const [newUser, setNewUser] = useState(user.username);
  const [newPwd, setNewPwd] = useState('');
  const [savingAuth, setSavingAuth] = useState(false);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await cmsApi.saveProfile(form);
      onProfileChange(res.profile);
      onNotify(pick('站点档案与状态已更新！', 'Site profile updated live!'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const saveTimeline = async () => {
    setSavingTimeline(true);
    try {
      const res = await cmsApi.saveTimeline(tl);
      onTimelineChange(res.timeline);
      onNotify(pick('实验室轨迹已保存！', 'Timeline saved live!'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingTimeline(false);
    }
  };

  const moveTimeline = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= tl.length) return;
    const next = [...tl];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setTl(next);
  };

  const handleChangePwd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwd.length < 8) {
      onNotify(pick('新密码至少需要 8 位字符', 'New password must be at least 8 characters'));
      return;
    }
    setSavingAuth(true);
    try {
      const res = await cmsApi.changePassword(currPwd, newUser.trim(), newPwd);
      onUserChange(res.user);
      setCurrPwd('');
      setNewPwd('');
      onNotify(pick('管理员账号密码已更新', 'Admin credentials updated'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingAuth(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. 个人简介、实时状态与站点信息 */}
      <form
        onSubmit={saveProfile}
        className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-white">
              {pick('个人名片、在线状态与站点基础信息', 'Founder Profile, Status & Site Meta')}
            </h4>
            <p className="text-xs text-slate-400">
              {pick('保存后首页、Bento 名片与页脚立即同步刷新', 'Updates Hero, Bento card, and Footer instantly')}
            </p>
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-4 py-1.5 text-xs font-semibold text-[#05060B] hover:opacity-95 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingProfile ? pick('保存中...', 'Saving...') : pick('保存档案', 'Save Profile')}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-[11px] text-slate-400">{pick('主理人称呼', 'Owner Name')}</label>
            <input
              value={form.ownerName}
              onChange={(e) => setForm((f) => ({ ...f, ownerName: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">
              {pick('实时状态徽章（绿点旁）', 'Availability Status Badge')}
            </label>
            <input
              value={form.availability}
              onChange={(e) => setForm((f) => ({ ...f, availability: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-emerald-400/30 bg-black/40 px-3 py-2 text-xs text-emerald-200 outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">{pick('所在城市', 'City')}</label>
            <input
              value={form.city}
              onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-[11px] text-slate-400">{pick('中文简介 (Bento)', 'Bio (ZH)')}</label>
            <textarea
              rows={3}
              value={form.bio}
              onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 p-3 text-xs leading-relaxed text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">Bio (EN)</label>
            <textarea
              rows={3}
              value={form.bioEn}
              onChange={(e) => setForm((f) => ({ ...f, bioEn: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 p-3 text-xs leading-relaxed text-white outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-[11px] text-slate-400">{pick('首屏副标题', 'Hero Subtitle')}</label>
            <input
              value={form.heroSubtitle}
              onChange={(e) => setForm((f) => ({ ...f, heroSubtitle: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">{pick('作品区生态横幅', 'Ecosystem Banner')}</label>
            <input
              value={form.ecosystemBanner}
              onChange={(e) => setForm((f) => ({ ...f, ecosystemBanner: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-[11px] text-slate-400">{pick('联系邮箱', 'Email')}</label>
            <input
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              className="font-mono-tabular mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">GitHub URL</label>
            <input
              value={form.githubUrl}
              onChange={(e) => setForm((f) => ({ ...f, githubUrl: e.target.value }))}
              className="font-mono-tabular mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400">{pick('ICP 备案号', 'ICP Number')}</label>
            <input
              value={form.icpNumber}
              onChange={(e) => setForm((f) => ({ ...f, icpNumber: e.target.value }))}
              className="font-mono-tabular mt-1 w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
          </div>
        </div>
      </form>

      {/* 2. 实验室轨迹管理 */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-white">
              {pick('实验室轨迹 (Timeline)', 'Lab Evolution Timeline')}
            </h4>
            <p className="text-xs text-slate-400">
              {pick('记录重要里程碑、开源发版或职业节点', 'Track major milestones & lab releases')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setTl((prev) => [
                  {
                    period: `${new Date().getFullYear()}`,
                    title: '',
                    titleEn: '',
                    org: 'StoplessLab',
                    summary: '',
                    summaryEn: '',
                  },
                  ...prev,
                ])
              }
              className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-white/5 px-3 py-1.5 text-xs text-white hover:bg-white/12 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{pick('新增节点', 'Add Entry')}</span>
            </button>
            <button
              type="button"
              disabled={savingTimeline}
              onClick={() => void saveTimeline()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-200 via-white to-indigo-200 px-4 py-1.5 text-xs font-semibold text-[#05060B] cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{savingTimeline ? pick('保存中...', 'Saving...') : pick('保存轨迹', 'Save Timeline')}</span>
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {tl.map((item, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-white/10 bg-black/35 p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={item.period}
                  onChange={(e) =>
                    setTl((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, period: e.target.value } : x)),
                    )
                  }
                  placeholder="2026 — NOW"
                  className="font-mono-tabular w-32 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-indigo-200 outline-none"
                />
                <input
                  value={item.title}
                  onChange={(e) =>
                    setTl((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)),
                    )
                  }
                  placeholder={pick('节点标题', 'Milestone title')}
                  className="min-w-[180px] flex-1 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs font-semibold text-white outline-none"
                />
                <input
                  value={item.org}
                  onChange={(e) =>
                    setTl((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, org: e.target.value } : x)),
                    )
                  }
                  placeholder={pick('标签 / 组织', 'Org / Tag')}
                  className="w-36 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-slate-300 outline-none"
                />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveTimeline(idx, -1)}
                    className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/12 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === tl.length - 1}
                    onClick={() => moveTimeline(idx, 1)}
                    className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/12 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTl((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded-lg border border-rose-400/20 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <textarea
                rows={2}
                value={item.summary}
                onChange={(e) =>
                  setTl((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, summary: e.target.value } : x)),
                  )
                }
                placeholder={pick('详细描述...', 'Summary...')}
                className="w-full rounded-lg border border-white/10 bg-black/40 p-2.5 text-xs text-slate-200 outline-none"
              />
            </div>
          ))}
        </div>
      </div>

      {/* 3. 安全密码修改 & 一键全站数据备份 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <form
          onSubmit={handleChangePwd}
          className="lg:col-span-8 rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5 space-y-3"
        >
          <h4 className="inline-flex items-center gap-2 text-sm font-bold text-white">
            <KeyRound className="h-4 w-4 text-amber-300" />
            {pick('修改管理员账号与密码', 'Update Admin Credentials')}
          </h4>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="password"
              required
              value={currPwd}
              onChange={(e) => setCurrPwd(e.target.value)}
              placeholder={pick('当前密码', 'Current password')}
              className="rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
            <input
              type="text"
              required
              value={newUser}
              onChange={(e) => setNewUser(e.target.value)}
              placeholder={pick('管理员用户名', 'Username')}
              className="rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
            <input
              type="password"
              required
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              placeholder={pick('新密码（至少 8 位）', 'New password (8+ chars)')}
              className="rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-xs text-white outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={savingAuth}
            className="rounded-xl border border-amber-400/35 bg-amber-500/15 px-4 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/25 cursor-pointer"
          >
            {savingAuth ? pick('更新中...', 'Updating...') : pick('更新登录凭据', 'Update Credentials')}
          </button>
        </form>

        <div className="lg:col-span-4 flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5">
          <div>
            <h4 className="text-sm font-bold text-white">{pick('全站数据备份', 'Full JSON Backup')}</h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              {pick(
                '一键导出所有帖子、作品、轨迹与档案快照，随时可迁移或归档。',
                'Download a complete JSON snapshot of all posts, works, timeline, and profile.',
              )}
            </p>
          </div>
          <a
            href="/api/admin/backup"
            className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl border border-sky-400/35 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/25 transition-colors"
          >
            <Download className="h-4 w-4" />
            <span>{pick('下载 JSON 备份', 'Download Backup')}</span>
          </a>
        </div>
      </div>
    </div>
  );
};
