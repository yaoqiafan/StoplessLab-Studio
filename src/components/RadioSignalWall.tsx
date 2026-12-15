import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronRight, Radio, Send, Sparkles, X } from 'lucide-react';
import { useLocale } from '../i18n/LocaleContext';
import { sfx } from '../utils/sfx';
import { usePageActive } from '../hooks/usePageActive';

interface RadioSignalItem {
  id: number;
  nickname: string;
  city: string;
  color: string;
  message: string;
  createdAt: string;
}

const SIGNAL_COLORS = ['#38BDF8', '#818CF8', '#34D399', '#FBBF24', '#C084FC', '#FB7185'];
const FALLBACK_SIGNALS: RadioSignalItem[] = [
  {
    id: 1,
    nickname: 'Ethen.Ge',
    city: 'SHANGHAI',
    color: '#38BDF8',
    message: '欢迎来到无限实验室深空电台，在这里留下一句给同行者的短信号。',
    createdAt: '',
  },
];

interface RadioSignalWallProps {
  onNotify?: (msg: string) => void;
}

export const RadioSignalWall: React.FC<RadioSignalWallProps> = ({ onNotify }) => {
  const { pick } = useLocale();
  const [signals, setSignals] = useState<RadioSignalItem[]>(FALLBACK_SIGNALS);
  const [activeIdx, setActiveIdx] = useState(0);
  const [composerOpen, setComposerOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [nickname, setNickname] = useState('');
  const [city, setCity] = useState('');
  const [color, setColor] = useState(SIGNAL_COLORS[0]);
  const [sending, setSending] = useState(false);
  const wallRef = useRef<HTMLDivElement>(null);
  // 滚出屏幕或切到后台时停止轮播
  const active = usePageActive(wallRef);

  useEffect(() => {
    let alive = true;
    fetch('/api/signals', { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { signals?: RadioSignalItem[] } | null) => {
        if (alive && Array.isArray(data?.signals) && data.signals.length > 0) {
          setSignals(data.signals);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // 每 5.5 秒柔和切换下一条深空访客电波
  useEffect(() => {
    if (signals.length <= 1 || composerOpen || !active) return;
    const t = window.setInterval(() => {
      setActiveIdx((i) => (i + 1) % signals.length);
    }, 5500);
    return () => window.clearInterval(t);
  }, [active, composerOpen, signals.length]);

  const current = signals[activeIdx % Math.max(1, signals.length)] ?? FALLBACK_SIGNALS[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMsg = message.trim();
    if (cleanMsg.length < 2) {
      onNotify?.(pick('请输入 2–80 字的电波内容', 'Please enter 2–80 characters'));
      return;
    }
    setSending(true);
    try {
      const res = await fetch('/api/signals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          message: cleanMsg,
          nickname: nickname.trim() || undefined,
          city: city.trim() || undefined,
          color,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { signals?: RadioSignalItem[] };
        if (Array.isArray(data.signals) && data.signals.length > 0) {
          setSignals(data.signals);
          setActiveIdx(0);
        }
        sfx.success();
        setMessage('');
        setComposerOpen(false);
        onNotify?.(pick('深空电波已成功发射并广播！', 'Deep-space signal transmitted!'));
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        sfx.guard();
        onNotify?.(err.error || pick('发射失败，请稍后再试', 'Failed to transmit signal'));
      }
    } catch {
      // 纯静态降级：本地即时广播
      const localItem: RadioSignalItem = {
        id: Date.now(),
        nickname: nickname.trim() || pick('星际访客', 'Visitor'),
        city: city.trim(),
        color,
        message: cleanMsg,
        createdAt: new Date().toISOString(),
      };
      setSignals((prev) => [localItem, ...prev]);
      setActiveIdx(0);
      sfx.success();
      setMessage('');
      setComposerOpen(false);
      onNotify?.(pick('已在本地广播电波信号', 'Signal broadcast locally'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div ref={wallRef} className="mt-6 rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-3 backdrop-blur-md">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        {/* 左侧：实时轮播信号条 */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/12 px-2.5 py-1 font-mono-tabular text-[10px] font-semibold uppercase tracking-wider text-sky-200">
            <Radio className="h-3 w-3 text-sky-300 animate-pulse" />
            <span>{pick('深空电台', 'RADIO')}</span>
          </span>

          <div className="min-w-0 flex-1 overflow-hidden">
            <AnimatePresence mode="wait">
              <motion.div
                key={current.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25 }}
                className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
              >
                <span className="inline-flex items-center gap-1.5 font-semibold text-white shrink-0">
                  <span
                    className="h-2 w-2 rounded-full shadow-[0_0_8px_currentColor]"
                    style={{ backgroundColor: current.color, color: current.color }}
                  />
                  <span>{current.nickname}</span>
                  {current.city && (
                    <span className="font-mono-tabular text-[10px] font-normal text-slate-500">
                      @{current.city}
                    </span>
                  )}
                </span>
                <span className="text-slate-300/95 truncate">{current.message}</span>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* 右侧：切台 + 发射电波 */}
        <div className="flex shrink-0 items-center justify-end gap-1.5">
          {signals.length > 1 && (
            <button
              type="button"
              onClick={() => {
                sfx.tap();
                setActiveIdx((i) => (i + 1) % signals.length);
              }}
              title={pick('切换下一条访客信号', 'Next radio signal')}
              className="press-tactile inline-flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono-tabular text-[10px] text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <span>
                {(activeIdx % signals.length) + 1}/{signals.length}
              </span>
              <ChevronRight className="h-3 w-3" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              sfx.pop();
              setComposerOpen((v) => !v);
            }}
            className={`press-tactile inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium cursor-pointer ${
              composerOpen
                ? 'border-sky-300/45 bg-sky-500/18 text-sky-100'
                : 'border-indigo-400/30 bg-indigo-500/12 text-indigo-100 hover:bg-indigo-500/22'
            }`}
          >
            {composerOpen ? <X className="h-3 w-3" /> : <Sparkles className="h-3 w-3 text-sky-300" />}
            <span>{composerOpen ? pick('收起', 'Close') : pick('发射电波', 'Send Signal')}</span>
          </button>
        </div>
      </div>

      {/* 展开式极简发射表单 */}
      <AnimatePresence>
        {composerOpen && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            onSubmit={(e) => void handleSubmit(e)}
            className="overflow-hidden"
          >
            <div className="mt-3 flex flex-col gap-2.5 border-t border-white/8 pt-3 sm:flex-row sm:items-center">
              <input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={80}
                placeholder={pick('留下一句给实验室的短信号（2–80字）...', 'Leave a short radio signal (2–80 chars)...')}
                className="flex-1 rounded-xl border border-white/12 bg-black/45 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-400/50"
              />
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  maxLength={20}
                  placeholder={pick('昵称(可选)', 'Name')}
                  className="w-24 rounded-xl border border-white/12 bg-black/45 px-2.5 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-400/50"
                />
                <input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  maxLength={16}
                  placeholder={pick('城市', 'City')}
                  className="w-20 rounded-xl border border-white/12 bg-black/45 px-2.5 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-400/50"
                />
                <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/35 px-2 py-1.5">
                  {SIGNAL_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      style={{ backgroundColor: c }}
                      className={`h-3.5 w-3.5 rounded-full cursor-pointer transition-transform ${
                        color === c ? 'scale-125 ring-2 ring-white' : 'opacity-70 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  disabled={sending}
                  className="press-tactile inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-3.5 py-2 text-xs font-semibold text-[#05060B] cursor-pointer disabled:opacity-60"
                >
                  <Send className="h-3 w-3" />
                  <span>{sending ? pick('发射中...', 'Sending...') : pick('发射', 'Send')}</span>
                </button>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
};
