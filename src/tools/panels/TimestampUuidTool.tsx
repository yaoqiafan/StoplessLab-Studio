import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, KeyRound, Pause, Play, RefreshCw } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import type { ToolPanelProps } from '../types';

function formatShanghai(date: Date): string {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
    16,
    20,
  )}-${hex.slice(20)}`;
}

function generateSecretToken(byteLen: number, encoding: 'hex' | 'base64url'): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  if (encoding === 'hex') {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateStrongPassword(len: number, includeSymbols: boolean): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*()-_=+[]{}';
  const pool = upper + lower + digits + (includeSymbols ? symbols : '');

  const arr = new Uint32Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, (v) => pool[v % pool.length]).join('');
}

const TimestampUuidTool: React.FC<ToolPanelProps> = ({ onNotify }) => {
  const { pick } = useLocale();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [ticking, setTicking] = useState(true);

  const [epochInput, setEpochInput] = useState(() => String(Math.floor(Date.now() / 1000)));
  const [dateInput, setDateInput] = useState(() => toDatetimeLocalValue(new Date()));

  const [uuidCount, setUuidCount] = useState(4);
  const [uuidUpper, setUuidUpper] = useState(false);
  const [uuidNoDash, setUuidNoDash] = useState(false);
  const [uuids, setUuids] = useState<string[]>(() => Array.from({ length: 4 }, generateUuidV4));

  const [tokenBytes, setTokenBytes] = useState(32);
  const [tokenEnc, setTokenEnc] = useState<'hex' | 'base64url'>('base64url');
  const [secretToken, setSecretToken] = useState(() => generateSecretToken(32, 'base64url'));

  const [pwdLen, setPwdLen] = useState(20);
  const [pwdSymbols, setPwdSymbols] = useState(true);
  const [password, setPassword] = useState(() => generateStrongPassword(20, true));

  useEffect(() => {
    if (!ticking) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [ticking]);

  const copyText = (val: string, label: string) => {
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(val);
    onNotify(`${pick('已复制', 'Copied')} ${label}`);
  };

  const regenUuids = useCallback((count: number) => {
    setUuids(Array.from({ length: count }, generateUuidV4));
  }, []);

  const formattedUuids = useMemo(
    () =>
      uuids.map((u) => {
        let out = uuidNoDash ? u.replace(/-/g, '') : u;
        if (uuidUpper) out = out.toUpperCase();
        return out;
      }),
    [uuids, uuidUpper, uuidNoDash],
  );

  const epochParsed = useMemo(() => {
    const raw = epochInput.trim();
    if (!raw || !/^-?\d+$/.test(raw)) return null;
    const num = Number(raw);
    if (!Number.isFinite(num)) return null;
    const isMs = Math.abs(num) >= 1e11;
    const ms = isMs ? num : num * 1000;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    return {
      unit: isMs ? 'ms' : 's',
      sec: Math.floor(ms / 1000),
      ms,
      shanghai: formatShanghai(d),
      utc: d.toISOString(),
    };
  }, [epochInput]);

  const dateParsed = useMemo(() => {
    if (!dateInput) return null;
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return null;
    return {
      sec: Math.floor(d.getTime() / 1000),
      ms: d.getTime(),
      utc: d.toISOString(),
    };
  }, [dateInput]);

  return (
    <div className="space-y-5">
      {/* 实时 Unix 时钟 */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-indigo-400/20 bg-indigo-500/[0.08] px-3.5 sm:px-4 py-3 sm:py-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4 min-w-0">
          <div>
            <div className="text-[10px] sm:text-[11px] text-slate-400">
              {pick('当前 Unix 秒级时间戳', 'Live Unix (seconds)')}
            </div>
            <button
              type="button"
              onClick={() => copyText(String(Math.floor(nowMs / 1000)), 'Unix (s)')}
              className="font-mono-tabular mt-0.5 text-base sm:text-lg font-bold text-white hover:text-sky-200 cursor-pointer"
            >
              {Math.floor(nowMs / 1000)}
            </button>
          </div>
          <div className="h-8 w-px bg-white/10 hidden sm:block" />
          <div>
            <div className="text-[10px] sm:text-[11px] text-slate-400">
              {pick('毫秒级 (ms)', 'Milliseconds (ms)')}
            </div>
            <button
              type="button"
              onClick={() => copyText(String(nowMs), 'Unix (ms)')}
              className="font-mono-tabular mt-0.5 text-xs sm:text-sm font-semibold text-indigo-200 hover:text-white cursor-pointer"
            >
              {nowMs}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setTicking((v) => !v)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 py-1.5 text-xs text-white hover:bg-white/14 cursor-pointer"
        >
          {ticking ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{ticking ? pick('暂停', 'Pause') : pick('继续', 'Resume')}</span>
        </button>
      </div>

      {/* 时间戳双向互转 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-white">
              {pick('Unix 时间戳 → 日期', 'Unix Timestamp → Date')}
            </h4>
            <button
              type="button"
              onClick={() => setEpochInput(String(Math.floor(Date.now() / 1000)))}
              className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-white/10 cursor-pointer"
            >
              {pick('填入当前', 'Now')}
            </button>
          </div>
          <input
            value={epochInput}
            onChange={(e) => setEpochInput(e.target.value)}
            placeholder="1760000000"
            className="font-mono-tabular w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-indigo-400/60"
          />
          {epochParsed ? (
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/30 px-3 py-2">
                <span className="text-slate-400">Asia/Shanghai</span>
                <button
                  type="button"
                  onClick={() => copyText(epochParsed.shanghai, 'Asia/Shanghai')}
                  className="font-mono-tabular text-indigo-100 hover:text-white cursor-pointer"
                >
                  {epochParsed.shanghai}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/30 px-3 py-2">
                <span className="text-slate-400">UTC (ISO 8601)</span>
                <button
                  type="button"
                  onClick={() => copyText(epochParsed.utc, 'UTC ISO')}
                  className="font-mono-tabular text-sky-200 hover:text-white cursor-pointer truncate"
                >
                  {epochParsed.utc}
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-rose-300">
              {pick('请输入合法的秒或毫秒整数时间戳', 'Enter a valid integer timestamp (s or ms)')}
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-white">
              {pick('本地日期时间 → Unix', 'Local Date → Unix')}
            </h4>
            <button
              type="button"
              onClick={() => setDateInput(toDatetimeLocalValue(new Date()))}
              className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-white/10 cursor-pointer"
            >
              {pick('当前时刻', 'Now')}
            </button>
          </div>
          <input
            type="datetime-local"
            step="1"
            value={dateInput}
            onChange={(e) => setDateInput(e.target.value)}
            className="font-mono-tabular w-full rounded-xl border border-white/12 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-indigo-400/60"
          />
          {dateParsed && (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => copyText(String(dateParsed.sec), 'Unix (s)')}
                className="rounded-xl border border-white/8 bg-black/30 p-2.5 text-left hover:border-indigo-400/40 cursor-pointer"
              >
                <div className="text-[11px] text-slate-400">{pick('秒 (s)', 'Seconds')}</div>
                <div className="font-mono-tabular mt-1 text-white">{dateParsed.sec}</div>
              </button>
              <button
                type="button"
                onClick={() => copyText(String(dateParsed.ms), 'Unix (ms)')}
                className="rounded-xl border border-white/8 bg-black/30 p-2.5 text-left hover:border-indigo-400/40 cursor-pointer"
              >
                <div className="text-[11px] text-slate-400">{pick('毫秒 (ms)', 'Milliseconds')}</div>
                <div className="font-mono-tabular mt-1 text-sky-200">{dateParsed.ms}</div>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* WebCrypto UUID v4 + Secret Key / Strong Password */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* UUID 批量生成 */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-white">UUID v4 (WebCrypto)</h4>
            <div className="flex items-center gap-1.5">
              {[1, 4, 8].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setUuidCount(n);
                    regenUuids(n);
                  }}
                  className={`rounded-lg px-2 py-1 text-[11px] font-mono-tabular cursor-pointer ${
                    uuidCount === n
                      ? 'bg-indigo-300 text-[#05060B] font-semibold'
                      : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  ×{n}
                </button>
              ))}
              <button
                type="button"
                onClick={() => regenUuids(uuidCount)}
                className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:text-white cursor-pointer"
                title={pick('重新生成', 'Regenerate')}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={uuidUpper}
                onChange={(e) => setUuidUpper(e.target.checked)}
                className="accent-indigo-400"
              />
              <span>{pick('大写', 'UPPERCASE')}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={uuidNoDash}
                onChange={(e) => setUuidNoDash(e.target.checked)}
                className="accent-indigo-400"
              />
              <span>{pick('去除连字符', 'No hyphens')}</span>
            </label>
            <button
              type="button"
              onClick={() => copyText(formattedUuids.join('\n'), 'UUID List')}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-indigo-200 hover:bg-white/10 cursor-pointer"
            >
              <Copy className="h-3 w-3" />
              {pick('复制全部', 'Copy All')}
            </button>
          </div>

          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
            {formattedUuids.map((u, idx) => (
              <button
                key={`${u}-${idx}`}
                type="button"
                onClick={() => copyText(u, 'UUID')}
                className="font-mono-tabular flex w-full items-center justify-between gap-2 rounded-lg border border-white/8 bg-black/35 px-3 py-1.5 text-left text-xs text-slate-200 hover:border-indigo-400/40 hover:text-white cursor-pointer"
              >
                <span className="truncate">{u}</span>
                <Copy className="h-3 w-3 shrink-0 text-slate-500" />
              </button>
            ))}
          </div>
        </div>

        {/* 密钥 Token & 强密码 */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 space-y-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
                <KeyRound className="h-4 w-4 text-sky-300" />
                {pick('API 密钥 / Token', 'Secret API Token')}
              </h4>
              <div className="flex items-center gap-1">
                {(['base64url', 'hex'] as const).map((enc) => (
                  <button
                    key={enc}
                    type="button"
                    onClick={() => {
                      setTokenEnc(enc);
                      setSecretToken(generateSecretToken(tokenBytes, enc));
                    }}
                    className={`rounded-lg px-2 py-0.5 text-[11px] cursor-pointer ${
                      tokenEnc === enc
                        ? 'bg-sky-300 text-[#05060B] font-semibold'
                        : 'border border-white/10 bg-white/5 text-slate-300'
                    }`}
                  >
                    {enc}
                  </button>
                ))}
                {[16, 32].map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => {
                      setTokenBytes(b);
                      setSecretToken(generateSecretToken(b, tokenEnc));
                    }}
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-mono-tabular cursor-pointer ${
                      tokenBytes === b
                        ? 'bg-indigo-300 text-[#05060B] font-semibold'
                        : 'border border-white/10 bg-white/5 text-slate-300'
                    }`}
                  >
                    {b * 8}b
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2">
              <code className="font-mono-tabular flex-1 truncate text-xs text-sky-200">
                {secretToken}
              </code>
              <button
                type="button"
                onClick={() => setSecretToken(generateSecretToken(tokenBytes, tokenEnc))}
                className="text-slate-400 hover:text-white cursor-pointer"
                title={pick('重新生成', 'Regenerate')}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => copyText(secretToken, 'Token')}
                className="text-slate-400 hover:text-white cursor-pointer"
                title={pick('复制', 'Copy')}
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-2 border-t border-white/8 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-white">
                {pick('高强度随机密码', 'Strong Password')}
              </span>
              <span className="font-mono-tabular text-[11px] text-emerald-300">
                {pwdLen} chars
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="range"
                min={12}
                max={48}
                value={pwdLen}
                onChange={(e) => {
                  const len = Number(e.target.value);
                  setPwdLen(len);
                  setPassword(generateStrongPassword(len, pwdSymbols));
                }}
                className="flex-1 accent-emerald-400 cursor-pointer"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pwdSymbols}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setPwdSymbols(checked);
                    setPassword(generateStrongPassword(pwdLen, checked));
                  }}
                  className="accent-emerald-400"
                />
                <span>{pick('含符号', 'Symbols')}</span>
              </label>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2">
              <code className="font-mono-tabular flex-1 truncate text-xs text-emerald-200">
                {password}
              </code>
              <button
                type="button"
                onClick={() => setPassword(generateStrongPassword(pwdLen, pwdSymbols))}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => copyText(password, 'Password')}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TimestampUuidTool;
