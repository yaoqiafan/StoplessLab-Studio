import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ExternalLink,
  FastForward,
  Flashlight,
  Grid3x3,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Waves,
} from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import { sfx } from '../../utils/sfx';
import { useEscapeLayer } from '../../utils/useEscapeLayer';
import type { Kind } from '../deepsea/creatures';
import type { SpotlightMode } from '../deepsea/renderer';
import { AsciiDeepSeaCanvas } from '../deepsea/AsciiDeepSeaCanvas';
import type { WorldMode } from '../deepsea/camera';
import {
  CREATURE_CATALOG,
  DEFAULT_SPECIES_COUNTS,
  OCEAN_PRESETS,
  buildPresetCounts,
  translatePhase,
  type OceanPhase,
  type OceanTimeMode,
  type SpeciesCounts,
} from '../deepsea/i18n';
import type { ToolPanelProps } from '../types';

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

const SPOTLIGHT_CYCLE: SpotlightMode[] = ['off', 'cyan', 'amber'];

const SPOTLIGHT_META: Record<SpotlightMode, { zh: string; en: string; cls: string }> = {
  off: { zh: '探照灯', en: 'Spotlight', cls: 'border-white/10 bg-white/5 text-slate-300 hover:text-white' },
  cyan: { zh: '声呐冷光', en: 'Sonar', cls: 'border-cyan-300/50 bg-cyan-500/20 text-cyan-100 shadow-[0_0_14px_rgba(34,211,238,0.3)]' },
  amber: { zh: '暖光手电', en: 'Torch', cls: 'border-amber-300/50 bg-amber-500/20 text-amber-100 shadow-[0_0_14px_rgba(251,191,36,0.3)]' },
};

/** The explorable ocean is developed behind ?world=ocean (before or after the hash). */
function readWorldMode(): WorldMode {
  const hashQuery = window.location.hash.split('?')[1] ?? '';
  return [window.location.search, hashQuery].some((q) => new URLSearchParams(q).get('world') === 'ocean') ? 'ocean' : 'tank';
}

/** 输入控件聚焦时不响应单键快捷键 */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type;
    // 滑块/复选框聚焦时仍允许快捷键
    return !['range', 'checkbox', 'radio', 'button'].includes(type);
  }
  return false;
}

const EMPTY_COUNTS: SpeciesCounts = Object.fromEntries(
  CREATURE_CATALOG.map((c) => [c.kind, 0]),
) as SpeciesCounts;

const DeepSeaTool: React.FC<ToolPanelProps> = () => {
  const { locale, pick } = useLocale();
  const [presetId, setPresetId] = useState<string>('full');
  const [speciesCounts, setSpeciesCounts] = useState<SpeciesCounts>(() => ({ ...DEFAULT_SPECIES_COUNTS }));
  const [fishCount, setFishCount] = useState<number | null>(null);
  const [cellSize, setCellSize] = useState<number | null>(null); // null = auto (7-9px)
  const [timeMode, setTimeMode] = useState<OceanTimeMode>('auto');
  const [livePhase, setLivePhase] = useState<OceanPhase>('day');
  const [daySpeed, setDaySpeed] = useState<number>(1);
  const [paused, setPaused] = useState<boolean>(false);
  const [speciesMenuOpen, setSpeciesMenuOpen] = useState<boolean>(false);
  const [fullscreen, setFullscreen] = useState<boolean>(false);
  const [spotlight, setSpotlight] = useState<SpotlightMode>('off');
  const [currents, setCurrents] = useState<boolean>(true);
  const [worldMode] = useState<WorldMode>(readWorldMode);
  const menuRef = useRef<HTMLDivElement>(null);

  const cycleSpotlight = () => {
    sfx.switch();
    setSpotlight((m) => SPOTLIGHT_CYCLE[(SPOTLIGHT_CYCLE.indexOf(m) + 1) % SPOTLIGHT_CYCLE.length]);
  };

  // T 键循环切换探照灯（关 → 声呐冷光 → 暖光手电）；仅本工具挂载时生效，含全屏屏保
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 't' && e.key !== 'T') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      cycleSpotlight();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Esc 优先关闭物种数量面板，其次退出全屏屏保，绝不误关外层工作台
  useEscapeLayer(speciesMenuOpen, () => setSpeciesMenuOpen(false));
  useEscapeLayer(fullscreen, () => {
    sfx.tap();
    setFullscreen(false);
  });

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

  const { activeSpeciesTypes, totalCreatures } = useMemo(() => {
    let types = 0;
    let total = 0;
    for (const item of CREATURE_CATALOG) {
      const n = speciesCounts[item.kind] ?? 0;
      if (n > 0) {
        types++;
        total += n;
      }
    }
    return { activeSpeciesTypes: types, totalCreatures: total };
  }, [speciesCounts]);

  const handleSelectPreset = (id: string) => {
    const preset = OCEAN_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    sfx.switch();
    setPresetId(id);
    setSpeciesCounts(buildPresetCounts(preset.only));
    if (preset.suggestedTime) {
      setTimeMode(preset.suggestedTime);
    } else if (id === 'full' && timeMode === 'night') {
      setTimeMode('auto');
    }
  };

  const setKindCount = (kind: Kind, nextRaw: number) => {
    const meta = CREATURE_CATALOG.find((c) => c.kind === kind);
    const max = meta?.maxCount ?? 12;
    const next = Math.max(0, Math.min(max, Math.round(nextRaw)));
    setPresetId('custom');
    setSpeciesCounts((prev) => (prev[kind] === next ? prev : { ...prev, [kind]: next }));
  };

  const toggleKindQuick = (kind: Kind) => {
    sfx.tap();
    const meta = CREATURE_CATALOG.find((c) => c.kind === kind);
    const current = speciesCounts[kind] ?? 0;
    setKindCount(kind, current > 0 ? 0 : (meta?.defaultCount ?? 1));
  };

  const phaseText = translatePhase(timeMode === 'auto' ? livePhase : timeMode, locale);

  return (
    <div className="flex h-full min-h-[580px] flex-col gap-2.5" data-deepsea-tool="">
      {/* 顶部控制栏：生态预设 + 物种数量编辑 + 像素格调节 + 昼夜/暂停/全屏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
        {/* 左侧：预设胶囊 + 物种与数量编辑器 + 像素大小滑块 */}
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

          {/* 物种与数量编辑弹层 */}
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
              <span className="font-mono-tabular">
                {pick(
                  `物种 (${activeSpeciesTypes}/16 · ${totalCreatures}只)`,
                  `Species (${activeSpeciesTypes}/16 · ${totalCreatures})`,
                )}
              </span>
            </button>

            {speciesMenuOpen && (
              <div
                data-deepsea-species-menu=""
                className="absolute left-0 top-full z-40 mt-2 w-[340px] sm:w-[440px] rounded-2xl border border-white/12 bg-[#080d1b]/98 p-3 text-xs text-slate-200 shadow-[0_24px_60px_rgba(0,0,0,0.85)] backdrop-blur-xl"
              >
                <div className="mb-2 flex items-center justify-between border-b border-white/8 pb-2">
                  <span className="font-medium text-white">
                    {pick('物种与数量配置（实时生效）', 'Species & Counts (Live)')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-deepsea-reset-counts=""
                      onClick={() => {
                        sfx.tap();
                        setPresetId('full');
                        setSpeciesCounts({ ...DEFAULT_SPECIES_COUNTS });
                        setFishCount(null);
                      }}
                      className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 hover:text-white cursor-pointer"
                    >
                      {pick('恢复默认', 'Reset')}
                    </button>
                    <button
                      type="button"
                      data-deepsea-clear-counts=""
                      onClick={() => {
                        sfx.tap();
                        setPresetId('custom');
                        setSpeciesCounts({ ...EMPTY_COUNTS });
                      }}
                      className="rounded-md border border-rose-400/25 bg-rose-500/10 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20 cursor-pointer"
                    >
                      {pick('清零', 'Clear')}
                    </button>
                  </div>
                </div>

                {/* 16 种大型海洋生物：点击名称快速开关，-/+ 逐只增减 */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[270px] overflow-y-auto pr-0.5">
                  {CREATURE_CATALOG.map((item) => {
                    const count = speciesCounts[item.kind] ?? 0;
                    const active = count > 0;
                    return (
                      <div
                        key={item.kind}
                        data-deepsea-kind={item.kind}
                        className={`flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition-colors ${
                          active
                            ? 'border-sky-400/35 bg-sky-500/12 text-sky-100'
                            : 'border-white/8 bg-white/[0.02] text-slate-500'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleKindQuick(item.kind)}
                          title={pick('点击快速开启/关闭该物种', 'Click to toggle species')}
                          className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-left truncate hover:text-white cursor-pointer"
                        >
                          <span className="shrink-0">{item.emoji}</span>
                          <span className="truncate">
                            {locale === 'zh' ? item.nameZh : item.nameEn}
                          </span>
                        </button>

                        <div className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-white/10 bg-black/40 p-0.5">
                          <button
                            type="button"
                            data-deepsea-dec={item.kind}
                            disabled={count <= 0}
                            onClick={() => {
                              sfx.tap();
                              setKindCount(item.kind, count - 1);
                            }}
                            aria-label={pick(`减少${item.nameZh}`, `Decrease ${item.nameEn}`)}
                            className="flex h-5 w-5 items-center justify-center rounded text-slate-300 hover:bg-white/12 hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Minus className="h-2.5 w-2.5" />
                          </button>
                          <span
                            data-deepsea-count={item.kind}
                            className="w-6 text-center font-mono-tabular text-[11px] font-semibold text-white"
                          >
                            {count}
                          </span>
                          <button
                            type="button"
                            data-deepsea-inc={item.kind}
                            disabled={count >= item.maxCount}
                            onClick={() => {
                              sfx.tap();
                              setKindCount(item.kind, count + 1);
                            }}
                            aria-label={pick(`增加${item.nameZh}`, `Increase ${item.nameEn}`)}
                            className="flex h-5 w-5 items-center justify-center rounded text-slate-300 hover:bg-white/12 hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Plus className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 鱼群总数量滑块（沙丁鱼/凤尾鱼/灯笼鱼/磷虾） */}
                <div className="mt-2.5 border-t border-white/8 pt-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-300">
                      {pick('鱼群数量（沙丁鱼 / 凤尾鱼 / 灯笼鱼 / 磷虾）', 'Fish schools (Sardine / Anchovy / Lantern / Krill)')}
                    </span>
                    <div className="inline-flex items-center gap-1.5 font-mono-tabular">
                      <span data-deepsea-fish-label="" className="text-sky-200">
                        {fishCount === null ? pick('自动', 'Auto') : `${fishCount}`}
                      </span>
                      {fishCount !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            sfx.tap();
                            setFishCount(null);
                          }}
                          className="rounded border border-white/12 bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-300 hover:text-white cursor-pointer"
                        >
                          {pick('自动', 'Auto')}
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    data-deepsea-fish-slider=""
                    min={0}
                    max={400}
                    step={20}
                    value={fishCount ?? 220}
                    onChange={(e) => setFishCount(Number(e.target.value))}
                    className="mt-1.5 h-1.5 w-full cursor-pointer accent-sky-400"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 像素格大小调节（2–4px 高清写实像素 · 5–9px 经典 ASCII） */}
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/35 px-2 py-1 text-[11px] text-slate-300">
            <Grid3x3 className="h-3 w-3 text-sky-300 shrink-0" />
            <span className="hidden xl:inline">{pick('像素', 'Cell')}</span>
            <input
              type="range"
              data-deepsea-cell-slider=""
              aria-label={pick('调节 ASCII 像素格大小', 'Adjust ASCII pixel cell size')}
              title={pick('2–4px 高清写实像素 · 5–9px 经典 ASCII', '2-4px HD realistic pixels · 5-9px Classic ASCII')}
              min={2}
              max={9}
              step={1}
              value={cellSize ?? 9}
              onChange={(e) => setCellSize(Number(e.target.value))}
              className="h-1.5 w-16 sm:w-20 cursor-pointer accent-sky-400"
            />
            <span
              data-deepsea-cell-label=""
              className="w-8 text-right font-mono-tabular text-[10px] text-sky-200"
            >
              {cellSize === null ? pick('自动', 'Auto') : `${cellSize}px`}
            </span>
            {cellSize !== null && (
              <button
                type="button"
                data-deepsea-cell-reset=""
                onClick={() => {
                  sfx.tap();
                  setCellSize(null);
                }}
                title={pick('恢复自动像素大小', 'Reset to auto pixel size')}
                className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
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
            data-deepsea-spotlight={spotlight}
            onClick={cycleSpotlight}
            title={pick(
              '深海探照灯（快捷键 T）：关 → 声呐冷光 → 暖光手电；深夜模式下效果最佳',
              'Underwater spotlight (T): off → sonar → torch; best at night',
            )}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${SPOTLIGHT_META[spotlight].cls}`}
          >
            <Flashlight className="h-3 w-3" />
            <span>{pick(SPOTLIGHT_META[spotlight].zh, SPOTLIGHT_META[spotlight].en)}</span>
            <kbd className="hidden sm:inline rounded border border-white/15 px-1 font-mono-tabular text-[9px] opacity-70">T</kbd>
          </button>

          <button
            type="button"
            data-deepsea-currents={currents ? 'on' : 'off'}
            aria-pressed={currents}
            onClick={() => {
              sfx.tap();
              setCurrents((v) => !v);
            }}
            title={pick('流线洋流层：标点粒子沿泳道平流漂移', 'Ocean currents: drifting punctuation streams')}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
              currents
                ? 'border-sky-400/45 bg-sky-500/18 text-sky-100'
                : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
            }`}
          >
            <Waves className="h-3 w-3" />
            <span>{pick('洋流', 'Currents')}</span>
          </button>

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
            speciesCounts={speciesCounts}
            fishCount={fishCount}
            cellSize={cellSize}
            locale={locale}
            timeMode={timeMode}
            daySpeed={daySpeed}
            paused={paused}
            showHud
            showHoverLabel
            interactive
            spotlight={spotlight}
            currents={currents}
            surface
            mode={worldMode}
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
            <span>{pick(`当前时段：${phaseText}`, `Phase: ${phaseText}`)}</span>
          </span>
          <span>·</span>
          <span>
            {pick(
              `像素 ${cellSize === null ? '自动' : `${cellSize}px`}`,
              `Cell ${cellSize === null ? 'Auto' : `${cellSize}px`}`,
            )}
          </span>
          <span>·</span>
          <span>
            {pick(
              `${activeSpeciesTypes} 类 ${totalCreatures} 只大型生物`,
              `${activeSpeciesTypes} types / ${totalCreatures} creatures`,
            )}
          </span>
          <span>·</span>
          <span>
            {pick(
              `鱼群 ${fishCount === null ? '自动' : `${fishCount} 条`}`,
              `Fish ${fishCount === null ? 'Auto' : fishCount}`,
            )}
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
              speciesCounts={speciesCounts}
              fishCount={fishCount}
              cellSize={cellSize}
              locale={locale}
              timeMode={timeMode}
              daySpeed={daySpeed}
              paused={paused}
              showHud
              showHoverLabel
              interactive
              spotlight={spotlight}
              currents={currents}
              surface
              mode={worldMode}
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

              {/* 全屏下同样支持微调像素大小 */}
              <div className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/5 px-2.5 py-1 text-[11px] text-slate-200">
                <Grid3x3 className="h-3 w-3 text-sky-300" />
                <input
                  type="range"
                  min={2}
                  max={9}
                  step={1}
                  value={cellSize ?? 9}
                  onChange={(e) => setCellSize(Number(e.target.value))}
                  className="h-1.5 w-16 cursor-pointer accent-sky-400"
                />
                <span className="w-7 text-right font-mono-tabular text-[10px] text-sky-200">
                  {cellSize === null ? pick('自动', 'Auto') : `${cellSize}px`}
                </span>
              </div>

              <button
                type="button"
                onClick={cycleSpotlight}
                title={pick('深海探照灯（T）', 'Spotlight (T)')}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] cursor-pointer ${SPOTLIGHT_META[spotlight].cls}`}
              >
                <Flashlight className="h-3 w-3" />
                <span>{pick(SPOTLIGHT_META[spotlight].zh, SPOTLIGHT_META[spotlight].en)}</span>
              </button>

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
