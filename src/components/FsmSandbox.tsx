import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Activity, AlertTriangle, Play, RotateCcw, ShieldAlert, Square, Terminal } from 'lucide-react';
import { useLocale } from '../i18n/LocaleContext';
import { sfx } from '../utils/sfx';

type FsmStateId =
  | 'Uninitialized'
  | 'Initializing'
  | 'Ready'
  | 'Running'
  | 'Paused'
  | 'Stopping'
  | 'Alarm'
  | 'Maintenance';

type FsmTriggerId =
  | 'Initialize'
  | 'InitDone'
  | 'Start'
  | 'Pause'
  | 'Resume'
  | 'Stop'
  | 'StopDone'
  | 'RaiseAlarm'
  | 'ClearAlarm'
  | 'ToggleMaint';

interface StateMeta {
  id: FsmStateId;
  code: string;
  zh: string;
  en: string;
  color: string;
  glow: string;
  x: number;
  y: number;
  hook: string;
}

interface TriggerMeta {
  id: FsmTriggerId;
  zh: string;
  en: string;
  danger?: boolean;
}

interface LogEntry {
  id: number;
  ts: string;
  kind: 'ok' | 'alarm' | 'guard';
  text: string;
}

const STATES: StateMeta[] = [
  { id: 'Uninitialized', code: '0x00', zh: '未初始化', en: 'Uninitialized', color: '#94A3B8', glow: 'rgba(148,163,184,0.35)', x: 280, y: 40, hook: 'OnUninitialized()' },
  { id: 'Initializing', code: '0x01', zh: '回原点复位', en: 'Initializing', color: '#38BDF8', glow: 'rgba(56,189,248,0.45)', x: 438, y: 74, hook: 'HomeAllAxesAsync()' },
  { id: 'Ready', code: '0x02', zh: '待机就绪', en: 'Ready', color: '#818CF8', glow: 'rgba(129,140,248,0.45)', x: 492, y: 150, hook: 'OnStandbyReady()' },
  { id: 'Running', code: '0x03', zh: '自动运行', en: 'Running', color: '#34D399', glow: 'rgba(52,211,153,0.5)', x: 438, y: 226, hook: 'StationBase<T>.OnRun()' },
  { id: 'Paused', code: '0x04', zh: '受控暂停', en: 'Paused', color: '#FBBF24', glow: 'rgba(251,191,36,0.45)', x: 280, y: 254, hook: 'OnCycleHold()' },
  { id: 'Stopping', code: '0x05', zh: '受控停机', en: 'Stopping', color: '#FB923C', glow: 'rgba(251,146,60,0.45)', x: 122, y: 226, hook: 'DrainAndStopAsync()' },
  { id: 'Alarm', code: '0x06', zh: '报警联锁', en: 'Alarm', color: '#FB7185', glow: 'rgba(251,113,133,0.52)', x: 68, y: 150, hook: 'EStopInterlock()' },
  { id: 'Maintenance', code: '0x07', zh: '维护调试', en: 'Maintenance', color: '#C084FC', glow: 'rgba(192,132,252,0.48)', x: 122, y: 74, hook: 'ManualJogMode()' },
];

const STATE_MAP = new Map<FsmStateId, StateMeta>(STATES.map((s) => [s.id, s]));

const TRIGGERS: TriggerMeta[] = [
  { id: 'Initialize', zh: 'Initialize 初始化', en: 'Initialize' },
  { id: 'InitDone', zh: 'InitDone 复位完成', en: 'InitDone' },
  { id: 'Start', zh: 'Start 启动生产', en: 'Start' },
  { id: 'Pause', zh: 'Pause 暂停', en: 'Pause' },
  { id: 'Resume', zh: 'Resume 恢复', en: 'Resume' },
  { id: 'Stop', zh: 'Stop 受控停机', en: 'Stop' },
  { id: 'StopDone', zh: 'StopDone 停机就绪', en: 'StopDone' },
  { id: 'RaiseAlarm', zh: 'RaiseAlarm 触发报警', en: 'RaiseAlarm', danger: true },
  { id: 'ClearAlarm', zh: 'ClearAlarm 复位报警', en: 'ClearAlarm' },
  { id: 'ToggleMaint', zh: 'ToggleMaint 维护切换', en: 'ToggleMaint' },
];

const TRANSITIONS: Record<FsmStateId, Partial<Record<FsmTriggerId, FsmStateId>>> = {
  Uninitialized: {
    Initialize: 'Initializing',
    ToggleMaint: 'Maintenance',
  },
  Initializing: {
    InitDone: 'Ready',
    RaiseAlarm: 'Alarm',
  },
  Ready: {
    Start: 'Running',
    ToggleMaint: 'Maintenance',
    RaiseAlarm: 'Alarm',
  },
  Running: {
    Pause: 'Paused',
    Stop: 'Stopping',
    RaiseAlarm: 'Alarm',
  },
  Paused: {
    Resume: 'Running',
    Stop: 'Stopping',
    RaiseAlarm: 'Alarm',
  },
  Stopping: {
    StopDone: 'Ready',
    RaiseAlarm: 'Alarm',
  },
  Alarm: {
    ClearAlarm: 'Uninitialized',
  },
  Maintenance: {
    ToggleMaint: 'Uninitialized',
    RaiseAlarm: 'Alarm',
  },
};

const DEMO_SEQUENCE: FsmTriggerId[] = [
  'Initialize',
  'InitDone',
  'Start',
  'Pause',
  'Resume',
  'RaiseAlarm',
  'ClearAlarm',
  'Initialize',
  'InitDone',
  'Start',
  'Stop',
  'StopDone',
];

function nowStamp(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

export const FsmSandbox: React.FC = () => {
  const { locale, pick } = useLocale();
  const [current, setCurrent] = useState<FsmStateId>('Ready');
  const [lastEdge, setLastEdge] = useState<{ from: FsmStateId; to: FsmStateId; seq: number } | null>(
    null,
  );
  const [transitionCount, setTransitionCount] = useState(2);
  const [autoDemo, setAutoDemo] = useState(false);
  const demoStepRef = useRef(0);
  const logSeqRef = useRef(3);
  const [logs, setLogs] = useState<LogEntry[]>(() => [
    {
      id: 1,
      ts: nowStamp(),
      kind: 'ok',
      text: 'Uninitialized ──[Initialize]──▶ Initializing  (HomeAllAxesAsync)',
    },
    {
      id: 2,
      ts: nowStamp(),
      kind: 'ok',
      text: 'Initializing ──[InitDone]──▶ Ready  (OnStandbyReady · SECS S6F11)',
    },
  ]);

  const currentMeta = STATE_MAP.get(current)!;
  const validMap = TRANSITIONS[current];

  const validTargets = useMemo(() => {
    const map = new Map<FsmStateId, FsmTriggerId>();
    (Object.entries(validMap) as Array<[FsmTriggerId, FsmStateId]>).forEach(([tr, target]) => {
      if (target) map.set(target, tr);
    });
    return map;
  }, [validMap]);

  const fireTrigger = useCallback(
    (trigger: FsmTriggerId) => {
      const target = TRANSITIONS[current][trigger];
      if (!target) {
        sfx.guard();
        const id = ++logSeqRef.current;
        setLogs((prev) => [
          {
            id,
            ts: nowStamp(),
            kind: 'guard',
            text: `GUARD BLOCKED: [${trigger}] invalid in ${current} state`,
          },
          ...prev.slice(0, 5),
        ]);
        return;
      }

      if (target === 'Alarm') {
        sfx.guard();
      } else if (target === 'Running' || target === 'Ready') {
        sfx.success();
      } else {
        sfx.pop();
      }

      const nextMeta = STATE_MAP.get(target)!;
      const id = ++logSeqRef.current;
      setCurrent(target);
      setTransitionCount((c) => c + 1);
      setLastEdge({ from: current, to: target, seq: id });
      setLogs((prev) => [
        {
          id,
          ts: nowStamp(),
          kind: target === 'Alarm' ? 'alarm' : 'ok',
          text: `${current} ──[${trigger}]──▶ ${target}  (${nextMeta.hook})`,
        },
        ...prev.slice(0, 5),
      ]);
    },
    [current],
  );

  // 自动巡演模式
  useEffect(() => {
    if (!autoDemo) return;
    const timer = window.setInterval(() => {
      const nextTrig = DEMO_SEQUENCE[demoStepRef.current % DEMO_SEQUENCE.length];
      demoStepRef.current += 1;
      fireTrigger(nextTrig);
    }, 1150);
    return () => window.clearInterval(timer);
  }, [autoDemo, fireTrigger]);

  const handleReset = () => {
    sfx.switch();
    setAutoDemo(false);
    demoStepRef.current = 0;
    setCurrent('Uninitialized');
    setLastEdge(null);
    setTransitionCount(0);
    setLogs([
      {
        id: ++logSeqRef.current,
        ts: nowStamp(),
        kind: 'ok',
        text: 'SYSTEM RESET ──▶ Uninitialized  (Awaiting Initialize trigger)',
      },
    ]);
  };

  const handleToggleDemo = () => {
    sfx.switch();
    if (!autoDemo) {
      setCurrent('Uninitialized');
      demoStepRef.current = 0;
      setAutoDemo(true);
    } else {
      setAutoDemo(false);
    }
  };

  // 构建所有有向边（高亮当前可达边与刚刚触发的轨迹）
  const allEdges = useMemo(() => {
    const list: Array<{ from: StateMeta; to: StateMeta; trigger: FsmTriggerId; key: string }> = [];
    (Object.entries(TRANSITIONS) as Array<[FsmStateId, Partial<Record<FsmTriggerId, FsmStateId>>]>).forEach(
      ([fromId, targets]) => {
        const from = STATE_MAP.get(fromId);
        if (!from) return;
        (Object.entries(targets) as Array<[FsmTriggerId, FsmStateId]>).forEach(([trigger, toId]) => {
          const to = STATE_MAP.get(toId);
          if (!to) return;
          list.push({ from, to, trigger, key: `${fromId}-${trigger}-${toId}` });
        });
      },
    );
    return list;
  }, []);

  return (
    <div className="rounded-2xl border border-sky-400/25 bg-[#050812]/90 p-3.5 sm:p-5 space-y-3.5">
      {/* 沙盘顶部遥测条 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200">
            <Activity className="h-3.5 w-3.5 text-sky-300" />
            <span>{pick('8 状态工控状态机交互沙盘', 'Interactive 8-State Industrial FSM')}</span>
          </span>

          <span
            style={{
              borderColor: `${currentMeta.color}66`,
              backgroundColor: `${currentMeta.color}1a`,
              color: currentMeta.color,
            }}
            className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
          >
            <span
              className="h-1.5 w-1.5 rounded-full animate-pulse"
              style={{ backgroundColor: currentMeta.color }}
            />
            <span>
              {currentMeta.code} · {current} ({locale === 'zh' ? currentMeta.zh : currentMeta.en})
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleDemo}
            className={`press-tactile inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold cursor-pointer ${
              autoDemo
                ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200'
                : 'border-white/15 bg-white/[0.06] text-slate-200 hover:border-sky-300/45 hover:text-white'
            }`}
          >
            {autoDemo ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3" />}
            <span>{autoDemo ? pick('停止巡演', 'Stop Demo') : pick('自动巡演', 'Auto Demo')}</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="press-tactile inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
            title={pick('重置为 Uninitialized', 'Reset to Uninitialized')}
          >
            <RotateCcw className="h-3 w-3" />
            <span>{pick('重置', 'Reset')}</span>
          </button>
        </div>
      </div>

      {/* 环形状态拓扑 SVG 画布 */}
      <div className="relative overflow-hidden rounded-xl border border-white/8 bg-[radial-gradient(circle_at_50%_50%,rgba(56,189,248,0.09),rgba(5,6,11,0.96)_72%)]">
        <svg
          viewBox="0 0 560 292"
          className="block w-full h-auto select-none"
          role="img"
          aria-label={pick('PF.AutoFramework 8状态工控状态机拓扑图', 'PF.AutoFramework 8-State FSM Diagram')}
        >
          {/* 中心虚线轨道环 */}
          <ellipse
            cx="280"
            cy="148"
            rx="192"
            ry="104"
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeDasharray="4 6"
          />

          {/* 所有状态迁移边 */}
          {allEdges.map(({ from, to, key }) => {
            const isOutgoing = from.id === current;
            const isRecent = lastEdge?.from === from.id && lastEdge?.to === to.id;
            const mx = (from.x + to.x) / 2 + (280 - (from.x + to.x) / 2) * 0.22;
            const my = (from.y + to.y) / 2 + (148 - (from.y + to.y) / 2) * 0.22;
            const d = `M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`;
            return (
              <g key={key}>
                <path
                  d={d}
                  fill="none"
                  stroke={
                    isRecent
                      ? to.color
                      : isOutgoing
                        ? 'rgba(186,230,253,0.48)'
                        : 'rgba(148,163,184,0.11)'
                  }
                  strokeWidth={isRecent ? 2.4 : isOutgoing ? 1.5 : 0.9}
                  strokeDasharray={isOutgoing && !isRecent ? '4 4' : undefined}
                />
                {isRecent && (
                  <motion.circle
                    key={`pulse-${lastEdge.seq}`}
                    r="4"
                    fill={to.color}
                    initial={{ cx: from.x, cy: from.y, opacity: 1 }}
                    animate={{ cx: to.x, cy: to.y, opacity: [1, 1, 0] }}
                    transition={{ duration: 0.55, ease: 'easeOut' }}
                  />
                )}
              </g>
            );
          })}

          {/* 中心核心遥测圆 */}
          <circle
            cx="280"
            cy="148"
            r="46"
            fill="rgba(7,10,20,0.92)"
            stroke={currentMeta.color}
            strokeOpacity="0.55"
            strokeWidth="1.5"
          />
          <circle
            cx="280"
            cy="148"
            r="54"
            fill="none"
            stroke={currentMeta.color}
            strokeOpacity="0.2"
            strokeDasharray="3 5"
          />
          <text
            x="280"
            y="141"
            textAnchor="middle"
            fill="#F8FAFC"
            fontSize="11"
            fontWeight="700"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
          >
            {current.toUpperCase()}
          </text>
          <text
            x="280"
            y="158"
            textAnchor="middle"
            fill={currentMeta.color}
            fontSize="10"
            fontWeight="600"
          >
            {locale === 'zh' ? currentMeta.zh : currentMeta.code}
          </text>
          <text
            x="280"
            y="174"
            textAnchor="middle"
            fill="#64748B"
            fontSize="8.5"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
          >
            TX #{transitionCount}
          </text>

          {/* 8 个状态节点（点击可达节点即可直接触发迁移） */}
          {STATES.map((st) => {
            const isActive = st.id === current;
            const reachableTrigger = validTargets.get(st.id);
            const isReachable = Boolean(reachableTrigger);
            return (
              <g
                key={st.id}
                onClick={() => {
                  if (reachableTrigger) {
                    setAutoDemo(false);
                    fireTrigger(reachableTrigger);
                  }
                }}
                className={isReachable ? 'cursor-pointer' : 'cursor-default'}
              >
                {isActive && (
                  <circle
                    cx={st.x}
                    cy={st.y}
                    r="28"
                    fill={st.glow}
                    opacity="0.45"
                  />
                )}
                <rect
                  x={st.x - 49}
                  y={st.y - 16}
                  width="98"
                  height="32"
                  rx="11"
                  fill={isActive ? 'rgba(12,17,32,0.98)' : 'rgba(9,13,24,0.88)'}
                  stroke={isActive ? st.color : isReachable ? `${st.color}88` : 'rgba(255,255,255,0.12)'}
                  strokeWidth={isActive ? 2 : isReachable ? 1.4 : 1}
                />
                <circle
                  cx={st.x - 36}
                  cy={st.y}
                  r="3.2"
                  fill={isActive || isReachable ? st.color : '#475569'}
                />
                <text
                  x={st.x - 27}
                  y={st.y - 2}
                  fill={isActive ? '#FFFFFF' : isReachable ? '#E2E8F0' : '#94A3B8'}
                  fontSize="9.5"
                  fontWeight={isActive ? '700' : '600'}
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                >
                  {st.id}
                </text>
                <text
                  x={st.x - 27}
                  y={st.y + 9}
                  fill={isActive ? st.color : '#64748B'}
                  fontSize="8"
                >
                  {locale === 'zh' ? st.zh : st.code}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* 10 个工控触发指令按钮 */}
      <div>
        <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
          <span>
            {pick(
              '点击亮起的触发指令（或直接点击图中高亮节点），点击灰态指令可体验安全联锁拦截：',
              'Click lit triggers (or highlighted nodes) to transition; dimmed triggers demonstrate interlock guards:',
            )}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TRIGGERS.map((tr) => {
            const valid = Boolean(validMap[tr.id]);
            return (
              <button
                key={tr.id}
                type="button"
                onClick={() => {
                  setAutoDemo(false);
                  fireTrigger(tr.id);
                }}
                className={`press-tactile inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-mono-tabular text-[11px] font-medium cursor-pointer ${
                  valid
                    ? tr.danger
                      ? 'border-rose-400/50 bg-rose-500/18 text-rose-100 hover:bg-rose-500/28 shadow-[0_0_16px_rgba(251,113,133,0.22)]'
                      : 'border-sky-400/45 bg-sky-500/16 text-sky-100 hover:bg-sky-500/26 shadow-[0_0_14px_rgba(56,189,248,0.18)]'
                    : 'border-white/8 bg-white/[0.025] text-slate-500 hover:border-white/18 hover:text-slate-300'
                }`}
              >
                {tr.danger && <AlertTriangle className="h-3 w-3 shrink-0" />}
                <span>{locale === 'zh' ? tr.zh : tr.en}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 微型 PLC / FSM 遥测日志终端 */}
      <div className="rounded-xl border border-white/8 bg-black/55 p-3 font-mono-tabular text-[11px]">
        <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-500">
          <span className="inline-flex items-center gap-1.5 text-slate-400">
            <Terminal className="h-3 w-3 text-sky-400" />
            <span>FSM TELEMETRY STREAM</span>
          </span>
          <span>PF.Core.StateMachine</span>
        </div>
        <div className="space-y-1 max-h-24 overflow-y-auto">
          {logs.map((entry) => (
            <div
              key={entry.id}
              className={`flex items-start gap-2 leading-relaxed ${
                entry.kind === 'alarm'
                  ? 'text-rose-300'
                  : entry.kind === 'guard'
                    ? 'text-amber-300/90'
                    : 'text-emerald-200/90'
              }`}
            >
              <span className="shrink-0 text-slate-500">[{entry.ts}]</span>
              {entry.kind === 'guard' && <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0" />}
              <span className="break-all">{entry.text}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
