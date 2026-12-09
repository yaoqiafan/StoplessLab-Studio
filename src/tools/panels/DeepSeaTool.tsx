import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ExternalLink,
  FastForward,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  SlidersHorizontal,
  Sun,
  Sunrise,
  Sunset,
  Sparkles,
} from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import { sfx } from '../../utils/sfx';
import { useEscapeLayer } from '../../utils/useEscapeLayer';
import type { Kind } from '../deepsea/creatures';
import { AsciiDeepSeaCanvas } from '../deepsea/AsciiDeepSeaCanvas';
import {
  CREATURE_CATALOG,
  OCEAN_PRESETS,
  translatePhase,
  type OceanPhase,
  type OceanTimeMode,
} from '../deepsea/i18n';
import type { ToolPanelProps } from '../types';

const ALL_KINDS: Kind[] = CREATURE_CATALOG.map((c) => c.kind);

const TIME_MODES: Array<{
  id: OceanTimeMode;
  labelZh: string;
  labelEn: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'auto', labelZh: '自动', labelEn: 'Auto', icon: Sparkles },
  { id: 'day', labelZh: '白昼', labelEn: 'Day', icon: Sun },
  { id: 'dusk', labelZh: '黄昏', labelEn: 'Dusk', icon: Sunset },
  { id: 'night', labelZh: '深夜', labelEn: 'Night', icon: Moon },
  { id: 'dawn', labelZh: '黎明', labelEn: 'Dawn', icon: Sunrise },
];

const DeepSeaTool: React.FC<ToolPanelProps> = () => {
  const { locale, pick } = useLocale();
  const [presetId, setPresetId] = useState<string>('full');
  const [selectedKinds, setSelectedKinds] = useState<Kind[] | null>(null); // null = full 20 species
  const [timeMode, setTimeMode] = useState<OceanTimeMode>('auto');
  const [livePhase, setLivePhase] = useState<OceanPhase>('day');
  const [daySpeed, setDaySpeed] = useState<number>(1);
  const [paused, setPaused] = useState<boolean>(false);
  const [speciesMenuOpen, setSpeciesMenuOpen] = useState<boolean>(false);
  const [fullscreen, setFullscreen] = useState<boolean>(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Esc 优先关闭物种下拉，其次退出全屏屏保，绝不误关外层工作台
  useEscapeLayer(speciesMenuOpen, () => setSpeciesMenuOpen(false));
  useEscapeLayer(fullscreen, () => {
    sfx.tap();
    setFullscreen(false);
  });

  // 点击外部收起物种面板
  useEffect(() => {
    if (!speciesMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setSpeciesMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [speciesMenuOpen]);

  const activeKindSet = useMemo(
    () => new Set<Kind>(selectedKinds ?? ALL_KINDS),
    [selectedKinds],
  );

  const handleSelectPreset = (id: string) => {
    const preset = OCEAN_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    sfx.switch();
    setPresetId(id);
    setSelectedKinds(preset.only ? [...preset.only] : null);
    if (preset.suggestedTime) {
      setTimeMode(preset.suggestedTime);
    } else if (id === 'full' && timeMode === 'night') {
      setTimeMode('auto');
    }
  };

  const toggleKind = (kind: Kind) => {
    sfx.tap();
    setPresetId('custom');
    setSelectedKinds((prev) => {
      const current = new Set<Kind>(prev ?? ALL_KINDS);
      if (current.has(kind)) {
        // 至少保留 1 种大型生物
        if (current.size <= 1) return Array.from(current);
        current.delete(kind);
      } else {
        current.add(kind);
      }
      if (current.size === ALL_KINDS.length) {
        setPresetId('full');
        return null;
      }
      return Array.from(current);
    });
  };

  const phaseText = translatePhase(timeMode === 'auto' ? livePhase : timeMode, locale);
  const activeCount = selectedKinds ? selectedKinds.length : ALL_KINDS.length;

  return (
    <div className="flex h-full min-h-[580px] flex-col gap-2.5" data-deepsea-tool="">
      {/* 顶部控制栏：生态预设 + 自定义物种 + 昼夜时段 + 倍速/暂停/全屏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
        {/* 左侧：预设胶囊 + 自定义物种下拉 */}
        <div className="flex flex-wrap items-center gap-1.5">
          {OCEAN_PRESETS.map((p) => {
            const active = presetId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                data-deepsea-preset={p.id}
                title={locale === 'zh' ? p.descZh : p.descEn}
                onClick={() => handleSelectPreset(p.id)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                  active
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-100 font-medium'
                    : 'border-white/8 bg-white/[0.03] text-slate-300 hover:border-white/20 hover:text-white'
                }`}
              >
                {locale === 'zh' ? p.labelZh : p.labelEn}
              </button>
            );
          })}

          {/* 自定义物种筛选器 */}
          <div ref={menuRef} className="relative">
            <button
              type="button"
              data-deepsea-species-btn=""
              onClick={() => {
                sfx.tap();
                setSpeciesMenuOpen((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                speciesMenuOpen || presetId === 'custom'
                  ? 'border-cyan-400/50 bg-cyan-500/18 text-cyan-100'
                  : 'border-white/10 bg-white/[0.04] text-slate-300 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>
                {pick(`物种 (${activeCount}/16)`, `Species (${activeCount}/16)`)}
              </span>
            </button>

            {speciesMenuOpen && (
              <div
                data-deepsea-species-menu=""
                className="absolute left-0 top-full z-40 mt-2 w-[310px] sm:w-[360px] rounded-2xl border border-white/12 bg-[#080d1b]/98 p-3 text-xs text-slate-200 shadow-[0_24px_60px_rgba(0,0,0,0.85)] backdrop-blur-xl"
              >
                <div className="mb-2 flex items-center justify-between border-b border-white/8 pb-2">
                  <span className="font-medium text-white">
                    {pick('勾选要展示的海洋生物', 'Toggle Marine Creatures')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSelectPreset('full')}
                      className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 hover:text-white cursor-pointer"
                    >
                      {pick('全选', 'All')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectPreset('biolum')}
                      className="rounded-md border border-cyan-400/25 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-200 hover:bg-cyan-500/20 cursor-pointer"
                    >
                      {pick('仅发光系', 'Glow')}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 max-h-[260px] overflow-y-auto pr-0.5">
                  {CREATURE_CATALOG.map((item) => {
                    const checked = activeKindSet.has(item.kind);
                    return (
                      <button
                        key={item.kind}
                        type="button"
                        data-deepsea-kind={item.kind}
                        onClick={() => toggleKind(item.kind)}
                        className={`flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[11px] transition-colors cursor-pointer ${
                          checked
                            ? 'border-sky-400/40 bg-sky-500/14 text-sky-100'
                            : 'border-white/8 bg-white/[0.02] text-slate-500 hover:text-slate-300'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <span>{item.emoji}</span>
                          <span className="truncate">
                            {locale === 'zh' ? item.nameZh : item.nameEn}
                          </span>
                        </span>
                        {checked && <Check className="h-3 w-3 shrink-0 text-sky-300" />}
                      </button>
                    );
                  })}
                </div>

                <p className="mt-2 border-t border-white/8 pt-2 text-[10px] text-slate-400">
                  {pick(
                    '注：沙丁鱼、凤尾鱼、灯笼鱼与磷虾 4 种鱼群始终伴随游动以维持食物链。',
                    'Note: Sardines, anchovies, lanternfish & krill schools always swim to sustain the ecosystem.',
                  )}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* 右侧：昼夜切换 + 倍速 + 暂停 + 全屏屏保 */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center rounded-lg border border-white/10 bg-black/40 p-0.5">
            {TIME_MODES.map(({ id, labelZh, labelEn, icon: Icon }) => {
              const active = timeMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-deepsea-time={id}
                  onClick={() => {
                    sfx.tap();
                    setTimeMode(id);
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-500/30 text-sky-100 font-medium'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{locale === 'zh' ? labelZh : labelEn}</span>
                </button>
              );
            })}
          </div>

          {timeMode === 'auto' && (
            <button
              type="button"
              data-deepsea-speed=""
              onClick={() => {
                sfx.tap();
                setDaySpeed((s) => (s === 1 ? 6 : 1));
              }}
              title={pick('切换昼夜循环倍速（1× 正常 / 6× 快进）', 'Toggle day/night cycle speed (1x / 6x)')}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono-tabular text-[11px] cursor-pointer ${
                daySpeed > 1
                  ? 'border-amber-400/45 bg-amber-500/18 text-amber-200'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
              }`}
            >
              <FastForward className="h-3 w-3" />
              <span>{daySpeed}×</span>
            </button>
          )}

          <button
            type="button"
            data-deepsea-pause=""
            onClick={() => {
              sfx.tap();
              setPaused((p) => !p);
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
              paused
                ? 'border-amber-400/45 bg-amber-500/18 text-amber-100'
                : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
            }`}
          >
            {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            <span>{paused ? pick('继续', 'Resume') : pick('暂停', 'Pause')}</span>
          </button>

          <button
            type="button"
            data-deepsea-fullscreen=""
            onClick={() => {
              sfx.pop();
              setSpeciesMenuOpen(false);
              setFullscreen(true);
            }}
            className="press-tactile inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-100 hover:bg-sky-500/25 cursor-pointer"
          >
            <Maximize2 className="h-3 w-3" />
            <span>{pick('全屏屏保', 'Fullscreen')}</span>
          </button>
        </div>
      </div>

      {/* 主深海画布舞台 */}
      <div className="relative flex-1 min-h-[460px] overflow-hidden rounded-2xl border border-sky-400/15 bg-[#020810] shadow-[inset_0_0_60px_rgba(0,0,0,0.65)]">
        {!fullscreen ? (
          <AsciiDeepSeaCanvas
            only={selectedKinds ?? undefined}
            locale={locale}
            timeMode={timeMode}
            daySpeed={daySpeed}
            paused={paused}
            showHud
            showHoverLabel
            interactive
            onPhaseChange={setLivePhase}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
            {pick('深海生态正在全屏屏保模式运行中…', 'Deep-sea aquarium running in fullscreen…')}
          </div>
        )}

        {paused && !fullscreen && (
          <div className="pointer-events-none absolute right-3 top-3 rounded-full border border-amber-400/35 bg-black/70 px-2.5 py-1 font-mono-tabular text-[10px] text-amber-200 backdrop-blur-md">
            {pick('已暂停 · 悬停仍可查看生物状态', 'PAUSED · Hover to inspect')}
          </div>
        )}
      </div>

      {/* 底部元信息与 MIT 开源署名 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-1.5 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-2 font-mono-tabular">
          <span className="inline-flex items-center gap-1.5 text-sky-200">
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
            <span>
              {pick(`当前时段：${phaseText}`, `Phase: ${phaseText}`)}
            </span>
          </span>
          <span>·</span>
          <span>
            {pick(`${activeCount} 种大型生物 + 4 种鱼群`, `${activeCount} creatures + 4 schools`)}
          </span>
          <span className="hidden md:inline">·</span>
          <span className="hidden md:inline text-slate-500">
            {pick('移动光标吸引海豚 · 点击惊散鱼群', 'Move cursor for dolphins · Click to startle')}
          </span>
        </div>

        <a
          href="https://github.com/inspiriflow/ascii-deepsea"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-[10px] text-slate-500 hover:text-sky-300 transition-colors"
        >
          <span>Based on ascii-deepsea (MIT)</span>
          <ExternalLink className="h-2.5 w-2.5" />
        </a>
      </div>

      {/* 全屏沉浸屏保浮层（Portal 至 body） */}
      {fullscreen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={pick('ASCII 深海生态全屏屏保', 'ASCII Deep-Sea Fullscreen')}
            data-deepsea-fullscreen-overlay=""
            className="fixed inset-0 z-[85] bg-[#020810] text-white select-none"
          >
            <AsciiDeepSeaCanvas
              only={selectedKinds ?? undefined}
              locale={locale}
              timeMode={timeMode}
              daySpeed={daySpeed}
              paused={paused}
              showHud
              showHoverLabel
              interactive
              onPhaseChange={setLivePhase}
            />

            {/* 底部淡出悬浮控制坞 */}
            <div className="fixed bottom-6 left-1/2 z-10 flex -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-full border border-white/12 bg-[#040c18]/78 px-3 py-2 opacity-55 hover:opacity-100 transition-opacity backdrop-blur-xl shadow-[0_16px_50px_rgba(0,0,0,0.85)]">
              <div className="inline-flex items-center gap-0.5">
                {TIME_MODES.map(({ id, labelZh, labelEn, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      sfx.tap();
                      setTimeMode(id);
                    }}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] cursor-pointer ${
                      timeMode === id
                        ? 'bg-sky-500/30 text-sky-100 font-medium'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    <span>{locale === 'zh' ? labelZh : labelEn}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  sfx.tap();
                  setPaused((p) => !p);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/5 px-3 py-1 text-[11px] text-slate-200 hover:bg-white/12 cursor-pointer"
              >
                {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                <span>{paused ? pick('继续', 'Resume') : pick('暂停', 'Pause')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  sfx.tap();
                  setFullscreen(false);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/5 px-3 py-1 text-[11px] text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
              >
                <Minimize2 className="h-3 w-3" />
                <span>{pick('退出 (ESC)', 'Exit (ESC)')}</span>
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};

export default DeepSeaTool;
