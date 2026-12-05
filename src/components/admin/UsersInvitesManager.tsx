import React, { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Plus,
  ShieldAlert,
  Ticket,
  Trash2,
  Users,
} from 'lucide-react';
import { cmsApi } from '../../cms/api';
import type { AdminUser, InviteCodeItem, ManagedUser } from '../../cms/types';
import { useLocale } from '../../i18n/LocaleContext';

interface UsersInvitesManagerProps {
  currentUser: AdminUser;
  users: ManagedUser[];
  invites: InviteCodeItem[];
  onUsersChange: (users: ManagedUser[]) => void;
  onInvitesChange: (invites: InviteCodeItem[]) => void;
  onNotify: (msg: string) => void;
}

function formatDateShort(iso: string | null): string {
  if (!iso) return '—';
  return iso.slice(0, 16).replace('T', ' ');
}

export const UsersInvitesManager: React.FC<UsersInvitesManagerProps> = ({
  currentUser,
  users,
  invites,
  onUsersChange,
  onInvitesChange,
  onNotify,
}) => {
  const { pick } = useLocale();
  const [note, setNote] = useState('');
  const [maxUses, setMaxUses] = useState(1);
  const [count, setCount] = useState(1);
  const [expiresInDays, setExpiresInDays] = useState<string>('7');
  const [creating, setCreating] = useState(false);

  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPwd, setResetPwd] = useState('');
  const [busyUserId, setBusyUserId] = useState<number | null>(null);

  const copyText = (val: string, label: string) => {
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(val);
    onNotify(`${pick('已复制', 'Copied')} ${label}`);
  };

  const buildInviteLink = (code: string) =>
    `${window.location.origin}${window.location.pathname}#register?code=${encodeURIComponent(code)}`;

  const handleGenerateInvites = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await cmsApi.createInvites({
        count,
        maxUses,
        note: note.trim(),
        expiresInDays: expiresInDays === 'never' ? null : Number(expiresInDays),
      });
      onInvitesChange(res.invites);
      setNote('');
      const firstCode = res.created[0]?.code;
      if (res.created.length === 1 && firstCode) {
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(firstCode);
        }
        onNotify(
          pick(`已生成并复制邀请码：${firstCode}`, `Generated & copied invite: ${firstCode}`),
        );
      } else {
        onNotify(
          pick(`成功生成 ${res.created.length} 个邀请码`, `Generated ${res.created.length} invite codes`),
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const handleRevokeInvite = async (inv: InviteCodeItem) => {
    try {
      const res = await cmsApi.revokeInvite(inv.id);
      onInvitesChange(res.invites);
      onNotify(pick(`已作废邀请码 ${inv.code}`, `Revoked ${inv.code}`));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteInvite = async (inv: InviteCodeItem) => {
    try {
      const res = await cmsApi.deleteInvite(inv.id);
      onInvitesChange(res.invites);
      onNotify(pick(`已删除邀请码 ${inv.code}`, `Deleted ${inv.code}`));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleUserStatus = async (u: ManagedUser) => {
    setBusyUserId(u.id);
    try {
      const nextStatus = u.status === 'active' ? 'disabled' : 'active';
      const res = await cmsApi.updateUser(u.id, { status: nextStatus });
      onUsersChange(res.users);
      onNotify(
        nextStatus === 'disabled'
          ? pick(`已停用账号 @${u.username}`, `Disabled @${u.username}`)
          : pick(`已恢复启用 @${u.username}`, `Enabled @${u.username}`),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleResetPassword = async (u: ManagedUser) => {
    if (resetPwd.length < 8) {
      onNotify(pick('重置密码至少需要 8 位字符', 'New password must be at least 8 characters'));
      return;
    }
    setBusyUserId(u.id);
    try {
      const res = await cmsApi.updateUser(u.id, { newPassword: resetPwd });
      onUsersChange(res.users);
      setResetUserId(null);
      setResetPwd('');
      onNotify(pick(`已重置 @${u.username} 的登录密码`, `Reset password for @${u.username}`));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteUser = async (u: ManagedUser) => {
    setBusyUserId(u.id);
    try {
      const res = await cmsApi.deleteUser(u.id);
      onUsersChange(res.users);
      onNotify(pick(`已移除成员 @${u.username}`, `Deleted @${u.username}`));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyUserId(null);
    }
  };

  const statusBadge = (status: InviteCodeItem['effectiveStatus']) => {
    switch (status) {
      case 'active':
        return {
          label: pick('可用', 'Active'),
          cls: 'border-emerald-400/30 bg-emerald-500/12 text-emerald-200',
        };
      case 'exhausted':
        return {
          label: pick('已用完', 'Used'),
          cls: 'border-white/15 bg-white/8 text-slate-400',
        };
      case 'expired':
        return {
          label: pick('已过期', 'Expired'),
          cls: 'border-amber-400/30 bg-amber-500/12 text-amber-200',
        };
      case 'revoked':
        return {
          label: pick('已作废', 'Revoked'),
          cls: 'border-rose-400/30 bg-rose-500/12 text-rose-200',
        };
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. 生成专属邀请码 */}
      <form
        onSubmit={handleGenerateInvites}
        className="rounded-2xl border border-sky-400/20 bg-sky-500/[0.05] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="inline-flex items-center gap-2 text-sm font-bold text-white">
              <Ticket className="h-4 w-4 text-sky-300" />
              {pick('生成注册邀请码（受邀制闭环注册）', 'Generate Registration Invite Codes')}
            </h4>
            <p className="mt-0.5 text-xs text-slate-400">
              {pick(
                '当前仅允许凭有效邀请码注册新账号；可一键复制邀请直达链接发给受邀成员。',
                'Registration is invite-only. Share a code or direct #register?code=... link with invited members.',
              )}
            </p>
          </div>
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-200 via-white to-indigo-200 px-4 py-2 text-xs font-semibold text-[#05060B] shadow-[0_0_20px_rgba(56,189,248,0.3)] hover:opacity-95 disabled:opacity-60 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{creating ? pick('生成中...', 'Generating...') : pick('立即生成邀请码', 'Generate Code')}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="block text-[11px] text-slate-400">
              {pick('邀请备注（可选）', 'Memo / Recipient (optional)')}
            </label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={pick('例如：发给团队同事测试笔记同步', 'e.g. For teammate vault sync')}
              className="mt-1 w-full rounded-xl border border-white/12 bg-black/45 px-3 py-2 text-xs text-white outline-none focus:border-sky-400/60"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400">
              {pick('可用次数 & 数量', 'Max Uses & Count')}
            </label>
            <div className="mt-1 grid grid-cols-2 gap-1.5">
              <select
                value={maxUses}
                onChange={(e) => setMaxUses(Number(e.target.value))}
                className="rounded-xl border border-white/12 bg-[#0b0f1c] px-2 py-2 text-xs text-white outline-none"
                title={pick('单码可用次数', 'Max uses per code')}
              >
                <option value={1}>{pick('1 次', '1 use')}</option>
                <option value={3}>{pick('3 次', '3 uses')}</option>
                <option value={5}>{pick('5 次', '5 uses')}</option>
                <option value={10}>{pick('10 次', '10 uses')}</option>
              </select>
              <select
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="rounded-xl border border-white/12 bg-[#0b0f1c] px-2 py-2 text-xs text-white outline-none"
                title={pick('一次生成个数', 'Batch count')}
              >
                <option value={1}>{pick('生成 1 个', '×1')}</option>
                <option value={3}>{pick('生成 3 个', '×3')}</option>
                <option value={5}>{pick('生成 5 个', '×5')}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400">{pick('有效期', 'Expiration')}</label>
            <select
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
              className="mt-1 w-full rounded-xl border border-white/12 bg-[#0b0f1c] px-2.5 py-2 text-xs text-white outline-none"
            >
              <option value="1">{pick('24 小时内有效', '24 hours')}</option>
              <option value="7">{pick('7 天内有效', '7 days')}</option>
              <option value="30">{pick('30 天内有效', '30 days')}</option>
              <option value="never">{pick('永久有效', 'Never expires')}</option>
            </select>
          </div>
        </div>
      </form>

      {/* 2. 邀请码列表 */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-bold text-white">
            {pick(`邀请码清单 (${invites.length})`, `Invite Codes (${invites.length})`)}
          </h4>
          <span className="text-[11px] text-slate-400">
            {pick(
              `当前可用：${invites.filter((i) => i.effectiveStatus === 'active').length} 个`,
              `Active: ${invites.filter((i) => i.effectiveStatus === 'active').length}`,
            )}
          </span>
        </div>

        {invites.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-slate-500">
            {pick('尚未生成邀请码，点击上方按钮即可生成专属注册邀请码', 'No invite codes generated yet')}
          </div>
        ) : (
          <div className="space-y-2">
            {invites.map((inv) => {
              const badge = statusBadge(inv.effectiveStatus);
              const isActive = inv.effectiveStatus === 'active';
              return (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/35 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="font-mono-tabular text-xs sm:text-sm font-bold tracking-wider text-sky-200">
                        {inv.code}
                      </code>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-slate-400">
                        {pick('已用', 'Used')} {inv.usedCount}/{inv.maxUses}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      {inv.note && <span className="text-slate-300">{inv.note}</span>}
                      <span>
                        {inv.expiresAt
                          ? `${pick('到期：', 'Exp: ')}${formatDateShort(inv.expiresAt)}`
                          : pick('永久有效', 'No expiry')}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyText(inv.code, inv.code)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/12 cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      <span>{pick('复制码', 'Code')}</span>
                    </button>
                    {isActive && (
                      <button
                        type="button"
                        onClick={() => copyText(buildInviteLink(inv.code), pick('邀请注册链接', 'Invite Link'))}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-400/25 bg-sky-500/12 px-2.5 py-1.5 text-[11px] text-sky-200 hover:bg-sky-500/22 cursor-pointer"
                      >
                        <Link2 className="h-3 w-3" />
                        <span>{pick('邀请链接', 'Link')}</span>
                      </button>
                    )}
                    {isActive && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeInvite(inv)}
                        title={pick('立即作废', 'Revoke')}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-400/25 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                      >
                        <Ban className="h-3 w-3" />
                        <span>{pick('作废', 'Revoke')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteInvite(inv)}
                      aria-label={pick('删除邀请码', 'Delete invite')}
                      className="rounded-lg border border-rose-400/20 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. 已注册成员账号列表 */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="inline-flex items-center gap-2 text-sm font-bold text-white">
            <Users className="h-4 w-4 text-indigo-300" />
            {pick(`已注册账号 (${users.length})`, `Registered Accounts (${users.length})`)}
          </h4>
          <span className="text-[11px] text-slate-400">
            {pick('后续接入 COS 同步后将按账号 ID 自动隔离存储空间', 'Each user ID gets isolated sync storage')}
          </span>
        </div>

        <div className="space-y-2">
          {users.map((u) => {
            const isSelf = u.id === currentUser.id;
            const isAdmin = u.role === 'admin';
            const isDisabled = u.status === 'disabled';
            const busy = busyUserId === u.id;

            return (
              <div
                key={u.id}
                className="rounded-xl border border-white/10 bg-black/35 px-3.5 py-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">{u.displayName}</span>
                      <span className="font-mono-tabular text-xs text-slate-400">
                        @{u.username}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          isAdmin
                            ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                            : 'border-sky-400/30 bg-sky-500/12 text-sky-200'
                        }`}
                      >
                        {isAdmin ? pick('主理人', 'Admin') : pick('受邀成员', 'Member')}
                      </span>
                      {isDisabled && (
                        <span className="rounded-full border border-rose-400/35 bg-rose-500/15 px-2 py-0.5 text-[10px] text-rose-200">
                          {pick('已停用', 'Disabled')}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      <span className="font-mono-tabular">ID #{u.id}</span>
                      {u.inviteCodeUsed && (
                        <span className="font-mono-tabular text-indigo-300/80">
                          {pick('邀请码：', 'Invite: ')}
                          {u.inviteCodeUsed}
                        </span>
                      )}
                      <span>
                        {pick('注册：', 'Joined: ')}
                        {formatDateShort(u.createdAt)}
                      </span>
                      {u.lastLoginAt && (
                        <span>
                          {pick('最近登录：', 'Last seen: ')}
                          {formatDateShort(u.lastLoginAt)}
                        </span>
                      )}
                    </div>
                  </div>

                  {!isSelf && !isAdmin && (
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleUserStatus(u)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${
                          isDisabled
                            ? 'border-emerald-400/30 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20'
                            : 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                        }`}
                      >
                        {isDisabled ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" />
                            <span>{pick('启用', 'Enable')}</span>
                          </>
                        ) : (
                          <>
                            <ShieldAlert className="h-3 w-3" />
                            <span>{pick('停用', 'Disable')}</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setResetUserId((curr) => (curr === u.id ? null : u.id));
                          setResetPwd('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-white/12 cursor-pointer"
                      >
                        <KeyRound className="h-3 w-3" />
                        <span>{pick('重置密码', 'Reset Pwd')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteUser(u)}
                        aria-label={pick('删除成员', 'Delete user')}
                        className="rounded-lg border border-rose-400/20 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {resetUserId === u.id && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-white/8 pt-2.5">
                    <input
                      type="password"
                      value={resetPwd}
                      onChange={(e) => setResetPwd(e.target.value)}
                      placeholder={pick('输入新密码（至少 8 位）', 'Enter new password (8+ chars)')}
                      className="min-w-[180px] flex-1 rounded-lg border border-white/12 bg-black/50 px-3 py-1.5 text-xs text-white outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleResetPassword(u)}
                      className="rounded-lg bg-amber-300 px-3 py-1.5 text-xs font-semibold text-[#05060B] cursor-pointer"
                    >
                      {pick('确认重置', 'Apply')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setResetUserId(null)}
                      className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      {pick('取消', 'Cancel')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
