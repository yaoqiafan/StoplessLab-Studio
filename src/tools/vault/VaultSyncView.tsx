import React, { useEffect, useState } from 'react';
import {
  Cloud,
  CloudCog,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { cmsApi } from '../../cms/api';
import { useAuth } from '../../cms/AuthContext';
import type { VaultStsInfo } from '../../cms/types';
import { useLocale } from '../../i18n/LocaleContext';
import type { CosSessionCreds } from './cosClient';
import { loadSyncSettings, saveSyncSettings } from './localStore';
import { runEncryptedCosSync } from './syncEngine';
import type { SyncReport, VaultState, VaultSyncSettings } from './types';

interface VaultSyncViewProps {
  state: VaultState;
  /** syncedFrom：发起同步时的本地数据快照，用于合并同步期间用户的新编辑 */
  onSyncComplete: (nextState: VaultState, report: SyncReport, syncedFrom: VaultState) => Promise<void>;
  onNotify: (msg: string) => void;
}

const COS_REGIONS = [
  { id: 'ap-shanghai', label: '华东（上海 ap-shanghai）' },
  { id: 'ap-guangzhou', label: '华南（广州 ap-guangzhou）' },
  { id: 'ap-beijing', label: '华北（北京 ap-beijing）' },
  { id: 'ap-nanjing', label: '华东（南京 ap-nanjing）' },
  { id: 'ap-chengdu', label: '西南（成都 ap-chengdu）' },
  { id: 'ap-hongkong', label: '中国香港（ap-hongkong）' },
  { id: 'ap-singapore', label: '新加坡（ap-singapore）' },
];

export const VaultSyncView: React.FC<VaultSyncViewProps> = ({
  state,
  onSyncComplete,
  onNotify,
}) => {
  const { pick } = useLocale();
  const { authenticated, user } = useAuth();

  const [settings, setSettings] = useState<VaultSyncSettings>(() => loadSyncSettings());
  const [passphrase, setPassphrase] = useState(() => loadSyncSettings().savedPassphrase ?? '');
  const [showPass, setShowPass] = useState(false);
  const [showSecretKey, setShowSecretKey] = useState(false);
  const [stsInfo, setStsInfo] = useState<VaultStsInfo | null>(null);
  const [stsLoading, setStsLoading] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [lastReport, setLastReport] = useState<SyncReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCorsHelp, setShowCorsHelp] = useState(false);

  useEffect(() => {
    if (!authenticated) {
      setStsInfo(null);
      return;
    }
    setStsLoading(true);
    cmsApi
      .getVaultStsInfo()
      .then((info) => setStsInfo(info))
      .catch(() => setStsInfo(null))
      .finally(() => setStsLoading(false));
  }, [authenticated]);

  const updateSettings = (patch: Partial<VaultSyncSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSyncSettings(next);
      return next;
    });
  };

  const updateDirect = (patch: Partial<VaultSyncSettings['direct']>) => {
    setSettings((prev) => {
      const next = { ...prev, direct: { ...prev.direct, ...patch } };
      saveSyncSettings(next);
      return next;
    });
  };

  const handleSyncNow = async () => {
    setError(null);
    if (!passphrase || passphrase.length < 4) {
      setError(pick('请先输入至少 4 位端到端同步加密口令', 'Enter a sync passphrase (4+ chars)'));
      return;
    }

    // 按需本地记忆口令（仅保存在当前设备浏览器）
    if (settings.rememberPassphrase) {
      saveSyncSettings({ ...settings, savedPassphrase: passphrase });
    }

    setSyncing(true);
    try {
      let creds: CosSessionCreds;
      if (settings.mode === 'sts') {
        if (!authenticated) {
          throw new Error('请先点击顶部导航「登录」后再使用安全 STS 同步模式');
        }
        const sts = await cmsApi.issueVaultSts();
        creds = {
          bucket: sts.bucket,
          region: sts.region,
          prefix: sts.prefix,
          secretId: sts.tmpSecretId,
          secretKey: sts.tmpSecretKey,
          sessionToken: sts.sessionToken,
        };
      } else {
        const d = settings.direct;
        if (!d.bucket.trim() || !d.region.trim() || !d.secretId.trim() || !d.secretKey.trim()) {
          throw new Error('请完整填写自定义 COS 的 Bucket、Region、SecretId 与 SecretKey');
        }
        creds = {
          bucket: d.bucket.trim(),
          region: d.region.trim(),
          prefix: d.prefix.trim() || 'stopless-vault/personal',
          secretId: d.secretId.trim(),
          secretKey: d.secretKey.trim(),
        };
      }

      const syncedFrom = state;
      const { nextState, report } = await runEncryptedCosSync({
        creds,
        passphrase,
        localState: syncedFrom,
      });

      await onSyncComplete(nextState, report, syncedFrom);
      setLastReport(report);
      onNotify(
        pick(
          `加密同步完成：上传 ${report.uploaded} · 拉取 ${report.downloaded}${
            report.conflicts > 0 ? ` · 冲突副本 ${report.conflicts}` : ''
          }`,
          `Synced: ↑${report.uploaded} ↓${report.downloaded}`,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 零知识端到端隐私保证横幅 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.07] px-4 py-3">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4.5 w-4.5 shrink-0 text-emerald-300" />
          <div className="text-xs leading-relaxed text-emerald-100/90">
            <strong className="text-white">AES-256-GCM 端到端零知识加密：</strong>
            {pick(
              '所有笔记先在浏览器本地加密为密文再直传腾讯云 COS，网站服务器 0 字节存储、不中转笔记流量；没有你的加密口令，任何人都无法查看内容。',
              'Every note is encrypted locally with AES-256-GCM before uploading straight to Tencent Cloud COS. The website server stores zero notes.',
            )}
          </div>
        </div>
        {state.lastSyncedAt && (
          <span className="font-mono-tabular text-[11px] text-emerald-300 shrink-0">
            {pick('上次同步：', 'Last sync: ')}
            {state.lastSyncedAt.slice(0, 16).replace('T', ' ')}
          </span>
        )}
      </div>

      {/* 双模式切换：模式 A (STS) vs 模式 B (自定义直连) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => {
            updateSettings({ mode: 'sts' });
            setError(null);
          }}
          className={`rounded-2xl border p-4 text-left transition-all cursor-pointer ${
            settings.mode === 'sts'
              ? 'border-sky-300/60 bg-sky-500/12 shadow-[0_0_24px_rgba(56,189,248,0.12)]'
              : 'border-white/10 bg-white/[0.02] hover:border-white/20'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
              <Cloud className="h-4 w-4 text-sky-300" />
              {pick('模式 A：账号安全 STS 同步', 'Mode A: Secure STS Sync')}
            </span>
            <span className="rounded-full border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
              {pick('推荐', 'Recommended')}
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            {pick(
              '登录账号后由后端自动签发 15 分钟隔离临时凭证（仅限本人专属目录），换手机/新电脑免填长串 COS 密钥。',
              'Signs 15-min isolated temporary STS tokens per user—no permanent COS keys stored in browser.',
            )}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            updateSettings({ mode: 'direct' });
            setError(null);
          }}
          className={`rounded-2xl border p-4 text-left transition-all cursor-pointer ${
            settings.mode === 'direct'
              ? 'border-indigo-300/60 bg-indigo-500/12 shadow-[0_0_24px_rgba(129,140,248,0.12)]'
              : 'border-white/10 bg-white/[0.02] hover:border-white/20'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
              <CloudCog className="h-4 w-4 text-indigo-300" />
              {pick('模式 B：自定义腾讯云 COS 直连', 'Mode B: Custom Direct COS')}
            </span>
            <span className="rounded-full border border-white/15 bg-white/8 px-2 py-0.5 text-[10px] text-slate-300">
              BYOCOS
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            {pick(
              '完全脱离网站后端，在本地浏览器直接填写你自己的腾讯云 COS 子账号密钥（仅存当前设备浏览器）。',
              '100% serverless—enter your own Tencent Cloud COS sub-account keys locally in this browser.',
            )}
          </p>
        </button>
      </div>

      {/* 模式 A 配置状态 */}
      {settings.mode === 'sts' ? (
        <div className="rounded-2xl border border-white/10 bg-black/35 p-4 space-y-2.5 text-xs">
          {!authenticated || !user ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-amber-200">
              <span>
                {pick(
                  '你尚未登录实验室账号。请先点击页面顶部导航栏的「登录」（或访问 #login）后再启用 STS 自动同步。',
                  'Please sign in first via the top navbar to request temporary STS sync credentials.',
                )}
              </span>
            </div>
          ) : stsLoading ? (
            <span className="text-slate-400">{pick('正在检测服务端 STS 配置...', 'Checking STS config...')}</span>
          ) : stsInfo?.configured ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2">
                <div className="text-[10px] text-slate-500">{pick('当前账号', 'Signed-in User')}</div>
                <div className="font-mono-tabular mt-0.5 font-semibold text-white">
                  @{user.username} (ID #{user.id})
                </div>
              </div>
              <div className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2">
                <div className="text-[10px] text-slate-500">{pick('腾讯云存储桶', 'COS Bucket')}</div>
                <div className="font-mono-tabular mt-0.5 truncate text-sky-200">
                  {stsInfo.bucket} ({stsInfo.region})
                </div>
              </div>
              <div className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2">
                <div className="text-[10px] text-slate-500">{pick('隔离专属目录', 'Isolated Prefix')}</div>
                <div className="font-mono-tabular mt-0.5 truncate text-emerald-200">
                  {stsInfo.userPrefix}/*
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5 text-amber-200">
              <p className="font-semibold">
                {pick('服务端尚未配置腾讯云 COS STS 密钥', 'Server COS STS is not configured yet')}
              </p>
              <p className="text-slate-400">
                {user.role === 'admin'
                  ? pick(
                      '你是主理人：前往「管理后台 (#admin) → 档案与设置 → 腾讯云 COS STS 服务配置」填入一次子账号密钥即可全员开启模式 A；或直接切换右侧「模式 B」填写。',
                      'As admin, configure Tencent Cloud COS in #admin -> Profile & Settings, or switch to Mode B.',
                    )
                  : pick(
                      '请联系主理人在后台配置腾讯云 COS，或先切换到右侧「模式 B」绑定你自己的腾讯云存储桶。',
                      'Ask the lab admin to configure STS, or switch to Mode B to use your own COS bucket.',
                    )}
              </p>
            </div>
          )}
        </div>
      ) : (
        /* 模式 B：自定义腾讯云 COS 直连配置 */
        <div className="rounded-2xl border border-white/10 bg-black/35 p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] text-slate-400">Bucket（含 AppId 后缀）*</label>
              <input
                value={settings.direct.bucket}
                onChange={(e) => updateDirect({ bucket: e.target.value })}
                placeholder="my-notes-1250000000"
                className="font-mono-tabular mt-1 w-full rounded-xl border border-white/12 bg-black/50 px-3 py-2 text-xs text-white outline-none focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400">Region（地域）*</label>
              <select
                value={settings.direct.region}
                onChange={(e) => updateDirect({ region: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/12 bg-[#0b0f1c] px-2.5 py-2 text-xs text-white outline-none"
              >
                {COS_REGIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400">
                {pick('桶内目录前缀', 'Object Prefix')}
              </label>
              <input
                value={settings.direct.prefix}
                onChange={(e) => updateDirect({ prefix: e.target.value })}
                placeholder="stopless-vault/personal"
                className="font-mono-tabular mt-1 w-full rounded-xl border border-white/12 bg-black/50 px-3 py-2 text-xs text-white outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] text-slate-400">
                {pick('子账号 SecretId（仅存本机浏览器）*', 'Sub-Account SecretId *')}
              </label>
              <input
                value={settings.direct.secretId}
                onChange={(e) => updateDirect({ secretId: e.target.value })}
                placeholder="AKID..."
                className="font-mono-tabular mt-1 w-full rounded-xl border border-white/12 bg-black/50 px-3 py-2 text-xs text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400">
                {pick('子账号 SecretKey（默认仅保存到关闭标签页）*', 'Sub-Account SecretKey (kept for this tab session) *')}
              </label>
              <div className="relative mt-1">
                <input
                  type={showSecretKey ? 'text' : 'password'}
                  value={settings.direct.secretKey}
                  onChange={(e) => updateDirect({ secretKey: e.target.value })}
                  placeholder="••••••••"
                  className="font-mono-tabular w-full rounded-xl border border-white/12 bg-black/50 px-3 py-2 pr-9 text-xs text-white outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowSecretKey((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showSecretKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 端到端加密口令 + 立即同步操作条 */}
      <div className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
              <KeyRound className="h-3.5 w-3.5 text-amber-300" />
              {pick('端到端同步加密口令（多台设备必须填同一个口令）', 'E2EE Sync Passphrase')}
            </label>
            <div className="relative mt-1.5">
              <input
                type={showPass ? 'text' : 'password'}
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder={pick('输入你的私密同步口令（绝不上传云端）', 'Enter your secret passphrase...')}
                className="w-full rounded-xl border border-amber-400/30 bg-black/50 px-3.5 py-2.5 pr-10 text-sm text-white outline-none focus:border-amber-300"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncNow()}
            className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-200 via-white to-indigo-200 px-6 py-2.5 text-sm font-semibold text-[#05060B] shadow-[0_0_24px_rgba(56,189,248,0.3)] hover:opacity-95 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? pick('加密同步中...', 'Syncing...') : pick('立即加密同步', 'Sync Now')}</span>
          </button>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.rememberPassphrase}
            onChange={(e) =>
              updateSettings({
                rememberPassphrase: e.target.checked,
                savedPassphrase: e.target.checked ? passphrase : '',
              })
            }
            className="accent-sky-400"
          />
          <Lock className="h-3 w-3 text-slate-500" />
          <span>
            {pick('在本机浏览器长期记住口令与 SecretKey（明文保存，公用电脑请勿勾选）', 'Remember passphrase & SecretKey on this browser (stored in plain text)')}
          </span>
        </label>

        {error && (
          <div className="rounded-xl border border-rose-400/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {lastReport && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 pt-1">
            <div className="rounded-xl border border-white/8 bg-black/40 px-3 py-2 text-center">
              <div className="font-mono-tabular text-base font-bold text-sky-200">
                ↑ {lastReport.uploaded}
              </div>
              <div className="text-[10px] text-slate-400">{pick('加密上传', 'Uploaded')}</div>
            </div>
            <div className="rounded-xl border border-white/8 bg-black/40 px-3 py-2 text-center">
              <div className="font-mono-tabular text-base font-bold text-emerald-200">
                ↓ {lastReport.downloaded}
              </div>
              <div className="text-[10px] text-slate-400">{pick('解密拉取', 'Downloaded')}</div>
            </div>
            <div className="rounded-xl border border-white/8 bg-black/40 px-3 py-2 text-center">
              <div className="font-mono-tabular text-base font-bold text-slate-200">
                {lastReport.deletedLocal + lastReport.deletedRemote}
              </div>
              <div className="text-[10px] text-slate-400">{pick('同步删除', 'Deleted')}</div>
            </div>
            <div className="rounded-xl border border-white/8 bg-black/40 px-3 py-2 text-center">
              <div className="font-mono-tabular text-base font-bold text-amber-200">
                {lastReport.conflicts}
              </div>
              <div className="text-[10px] text-slate-400">{pick('冲突副本', 'Conflicts')}</div>
            </div>
          </div>
        )}
      </div>

      {/* 腾讯云 COS 跨域 CORS 一分钟配置指引 */}
      <div className="rounded-xl border border-white/8 bg-white/[0.02] px-4 py-2.5">
        <button
          type="button"
          onClick={() => setShowCorsHelp((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-300 hover:text-sky-200 cursor-pointer"
        >
          <HelpCircle className="h-3.5 w-3.5" />
          <span>
            {showCorsHelp
              ? pick('▾ 收起腾讯云 COS 跨域（CORS）配置指引', '▾ Hide COS CORS Setup Guide')
              : pick('▸ 首次使用必看：腾讯云 COS 跨域（CORS）30 秒配置指引', '▸ First-Time Setup: Tencent Cloud COS CORS Guide')}
          </span>
        </button>

        {showCorsHelp && (
          <div className="mt-3 space-y-2 text-xs leading-relaxed text-slate-300">
            <p>
              进入 <strong>腾讯云对象存储 COS 控制台 → 你的存储桶 → 安全管理 → 跨域访问 CORS 设置 → 添加规则</strong>：
            </p>
            <ul className="list-disc pl-5 space-y-1 text-slate-400 font-mono-tabular text-[11px]">
              <li>来源 Origin：填你的网站域名（如 <code>https://你的域名</code>、本地调试可加 <code>http://localhost:3080</code>）</li>
              <li>操作 Methods：勾选 <code>GET</code>、<code>PUT</code>、<code>DELETE</code>、<code>HEAD</code></li>
              <li>Allow-Headers：填 <code>*</code>（或 <code>authorization,content-type,x-cos-security-token</code>）</li>
              <li>Expose-Headers：填 <code>ETag</code>，超时 Max-Age 填 <code>600</code></li>
            </ul>
            <p className="text-[11px] text-emerald-300/90">
              安全建议：在腾讯云 CAM 创建最小权限子账号，仅授予该存储桶的 COS 读写权限，切勿使用主账号密钥。
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
