import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Pause, Play, Plus, RotateCcw, Trash2, Volume2, VolumeX } from 'lucide-react';
import { OdometerText } from '../../components/OdometerText';
import { useLocale } from '../../i18n/LocaleContext';
import type { ToolPanelProps } from '../types';

type NoiseMode = 'off' | 'pink' | 'brown';

interface TodoItem {
  id: string;
  text: string;
  done: boolean;
}

const TODO_STORAGE_KEY = 'stoplesslab_daily_todos_v1';
const FOCUS_COUNT_KEY = 'stoplesslab_focus_sessions_v1';

const PRESETS = [
  { id: 'focus25', minutes: 25, label: '25m 专注', labelEn: '25m Focus' },
  { id: 'deep50', minutes: 50, label: '50m 深度', labelEn: '50m Deep' },
  { id: 'short5', minutes: 5, label: '5m 短休', labelEn: '5m Break' },
  { id: 'long15', minutes: 15, label: '15m 长休', labelEn: '15m Rest' },
];

function loadTodos(): TodoItem[] {
  try {
    const raw = window.localStorage.getItem(TODO_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadTodaySessions(): number {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const raw = window.localStorage.getItem(FOCUS_COUNT_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { date?: string; count?: number };
    return parsed.date === today && typeof parsed.count === 'number' ? parsed.count : 0;
  } catch {
    return 0;
  }
}

function playCompletionChime() {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.12 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 1.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 1.15);
    });
    window.setTimeout(() => {
      void ctx.close();
    }, 1800);
  } catch {
    // 浏览器未授权音频时静默忽略
  }
}

const FocusFlowTool: React.FC<ToolPanelProps> = ({ onNotify }) => {
  const { pick } = useLocale();
  const [presetMinutes, setPresetMinutes] = useState(25);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [sessionsToday, setSessionsToday] = useState(loadTodaySessions);

  const [noiseMode, setNoiseMode] = useState<NoiseMode>('off');
  const [volume, setVolume] = useState(32);

  const [todos, setTodos] = useState<TodoItem[]>(loadTodos);
  const [draft, setDraft] = useState('');

  const audioRef = useRef<{
    ctx: AudioContext;
    gain: GainNode;
    source: AudioBufferSourceNode;
  } | null>(null);

  // 番茄钟倒计时
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          playCompletionChime();
          const today = new Date().toISOString().slice(0, 10);
          setSessionsToday((c) => {
            const next = c + 1;
            try {
              window.localStorage.setItem(
                FOCUS_COUNT_KEY,
                JSON.stringify({ date: today, count: next }),
              );
            } catch {
              // ignore storage quota errors
            }
            return next;
          });
          onNotify(pick('专注周期完成！休息一下吧', 'Focus session complete! Take a breather.'));
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [onNotify, pick, running]);

  // WebAudio 程序化白噪音（零网络音频文件）
  useEffect(() => {
    const stopAudio = () => {
      if (audioRef.current) {
        try {
          audioRef.current.source.stop();
          void audioRef.current.ctx.close();
        } catch {
          // ignore
        }
        audioRef.current = null;
      }
    };

    if (noiseMode === 'off') {
      stopAudio();
      return;
    }

    stopAudio();
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const bufferSize = ctx.sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);

      if (noiseMode === 'pink') {
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        let b3 = 0;
        let b4 = 0;
        let b5 = 0;
        let b6 = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.969 * b2 + white * 0.153852;
          b3 = 0.8665 * b3 + white * 0.3104856;
          b4 = 0.55 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.016898;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
          b6 = white * 0.115926;
        }
      } else {
        let lastOut = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          data[i] = (lastOut + 0.02 * white) / 1.02;
          lastOut = data[i];
          data[i] *= 0.95;
        }
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = noiseMode === 'pink' ? 1400 : 420;

      const gain = ctx.createGain();
      gain.gain.value = (volume / 100) * 0.35;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start();

      audioRef.current = { ctx, gain, source };
    } catch {
      // ignore audio init error
    }

    return stopAudio;
  }, [noiseMode]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.gain.gain.value = (volume / 100) * 0.35;
    }
  }, [volume]);

  // 本地持久化 Todo
  useEffect(() => {
    try {
      window.localStorage.setItem(TODO_STORAGE_KEY, JSON.stringify(todos));
    } catch {
      // ignore
    }
  }, [todos]);

  const totalSeconds = presetMinutes * 60;
  const progress = totalSeconds > 0 ? (totalSeconds - secondsLeft) / totalSeconds : 0;
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');
  const ringRadius = 72;
  const ringCircumference = 2 * Math.PI * ringRadius;

  const doneCount = useMemo(() => todos.filter((t) => t.done).length, [todos]);

  const addTodo = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setTodos((prev) => [{ id: `${Date.now()}-${Math.random()}`, text, done: false }, ...prev]);
    setDraft('');
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* 左侧：深空番茄钟 + 零带宽环境白噪音 */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-5 lg:col-span-6 flex flex-col justify-between gap-4 sm:gap-5">
        <div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="grid grid-cols-4 gap-1 sm:flex sm:flex-wrap sm:items-center sm:gap-1.5">
              {PRESETS.map((p) => {
                const active = presetMinutes === p.minutes;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setRunning(false);
                      setPresetMinutes(p.minutes);
                      setSecondsLeft(p.minutes * 60);
                    }}
                    className={`rounded-lg px-1.5 sm:px-2.5 py-1.5 sm:py-1 text-[11px] sm:text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? 'bg-gradient-to-r from-indigo-200 to-sky-200 text-[#05060B] font-semibold'
                        : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
                    }`}
                  >
                    {pick(p.label, p.labelEn)}
                  </button>
                );
              })}
            </div>
            <span className="self-start sm:self-auto font-mono-tabular rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-200">
              {pick(`今日 ${sessionsToday} 轮`, `${sessionsToday} today`)}
            </span>
          </div>

          {/* 环形计时器（手机端紧凑防滚屏） */}
          <div className="my-3.5 sm:my-6 flex flex-col items-center justify-center">
            <div className="relative flex h-36 w-36 sm:h-44 sm:w-44 items-center justify-center">
              <svg className="h-full w-full -rotate-90" viewBox="0 0 168 168">
                <circle
                  cx="84"
                  cy="84"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="7"
                />
                <circle
                  cx="84"
                  cy="84"
                  r={ringRadius}
                  fill="none"
                  stroke="url(#focusRingGrad)"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringCircumference * (1 - progress)}
                  className="transition-[stroke-dashoffset] duration-500 ease-linear"
                />
                <defs>
                  <linearGradient id="focusRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#818CF8" />
                    <stop offset="100%" stopColor="#38BDF8" />
                  </linearGradient>
                </defs>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <OdometerText
                  value={`${mm}:${ss}`}
                  className="text-3xl sm:text-4xl font-bold tracking-tight text-white"
                />
                <span className="mt-1 text-[11px] uppercase tracking-[0.2em] text-slate-400">
                  {running ? pick('心流进行中', 'IN FLOW') : pick('准备就绪', 'READY')}
                </span>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (secondsLeft === 0) setSecondsLeft(presetMinutes * 60);
                  setRunning((r) => !r);
                }}
                className="press-tactile inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-indigo-200 via-white to-sky-200 px-6 py-2.5 text-sm font-semibold text-[#05060B] shadow-[0_0_24px_rgba(129,140,248,0.35)] hover:-translate-y-0.5 cursor-pointer"
              >
                {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                <span>{running ? pick('暂停', 'Pause') : pick('开始专注', 'Start Focus')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRunning(false);
                  setSecondsLeft(presetMinutes * 60);
                }}
                className="press-tactile inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{pick('重置', 'Reset')}</span>
              </button>
            </div>
          </div>
        </div>

        {/* WebAudio 实时程序化白噪音 */}
        <div className="rounded-xl border border-white/8 bg-black/35 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
              {noiseMode === 'off' ? (
                <VolumeX className="h-3.5 w-3.5 text-slate-500" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-sky-300" />
              )}
              {pick('程序化白噪音 (零流量)', 'Procedural Ambience (0 KB)')}
            </span>
            <div className="flex items-center gap-1">
              {(
                [
                  ['off', pick('关', 'Off')],
                  ['pink', pick('细雨粉噪', 'Pink Rain')],
                  ['brown', pick('深空棕噪', 'Brown Deep')],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setNoiseMode(mode)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] cursor-pointer transition-colors ${
                    noiseMode === mode
                      ? 'bg-sky-300 text-[#05060B] font-semibold'
                      : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {noiseMode !== 'off' && (
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span>{pick('音量', 'Vol')}</span>
              <input
                type="range"
                min={5}
                max={100}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="flex-1 accent-sky-400 cursor-pointer"
              />
              <span className="font-mono-tabular w-9 text-right text-sky-200">{volume}%</span>
            </div>
          )}
        </div>
      </div>

      {/* 右侧：本地持久化每日待办 */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-5 lg:col-span-6 flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-white">
              {pick('今日轻量待办清单', 'Daily Quick Tasks')}
            </h4>
            <p className="text-[11px] text-slate-400">
              {pick('自动保存于本地浏览器 localStorage', 'Persisted locally in your browser')}
            </p>
          </div>
          <span className="font-mono-tabular inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/5 px-2.5 py-0.5 text-xs text-indigo-200">
            <OdometerText value={doneCount} />
            <span>/</span>
            <OdometerText value={todos.length} />
          </span>
        </div>

        <form onSubmit={addTodo} className="mt-4 flex items-center gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={pick('输入今日小目标，回车添加...', 'Add a quick daily task, press Enter...')}
            className="flex-1 rounded-xl border border-white/12 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-indigo-400/60"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-400/20 border border-indigo-400/35 px-3.5 py-2.5 text-xs font-semibold text-indigo-100 hover:bg-indigo-400/30 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>{pick('添加', 'Add')}</span>
          </button>
        </form>

        <div className="mt-4 flex-1 space-y-2 max-h-[300px] overflow-y-auto pr-1">
          {todos.length === 0 ? (
            <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-slate-500">
              {pick('清单空空如也，添加一个当下最想搞定的事吧', 'No tasks yet—add your next focus target')}
            </div>
          ) : (
            todos.map((item) => (
              <div
                key={item.id}
                className="group flex items-center gap-3 rounded-xl border border-white/8 bg-black/30 px-3 py-2.5 hover:border-white/15 transition-colors"
              >
                <button
                  type="button"
                  onClick={() =>
                    setTodos((prev) =>
                      prev.map((t) => (t.id === item.id ? { ...t, done: !t.done } : t)),
                    )
                  }
                  aria-label={pick('切换完成状态', 'Toggle task')}
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                    item.done
                      ? 'border-emerald-400/60 bg-emerald-400/25 text-emerald-200'
                      : 'border-white/20 bg-white/5 text-transparent hover:border-indigo-300/60'
                  }`}
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <span
                  className={`flex-1 text-sm break-all ${
                    item.done ? 'line-through text-slate-500' : 'text-slate-100'
                  }`}
                >
                  {item.text}
                </span>
                <button
                  type="button"
                  onClick={() => setTodos((prev) => prev.filter((t) => t.id !== item.id))}
                  aria-label={pick('删除待办', 'Delete task')}
                  className="text-slate-500 opacity-70 hover:text-rose-300 hover:opacity-100 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        {doneCount > 0 && (
          <div className="mt-3 flex justify-end border-t border-white/8 pt-3">
            <button
              type="button"
              onClick={() => setTodos((prev) => prev.filter((t) => !t.done))}
              className="text-xs text-slate-400 hover:text-rose-300 cursor-pointer"
            >
              {pick(`清除已完成 (${doneCount})`, `Clear completed (${doneCount})`)}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default FocusFlowTool;
