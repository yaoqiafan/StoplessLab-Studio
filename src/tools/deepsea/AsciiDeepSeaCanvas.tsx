import React, { useEffect, useMemo, useRef } from 'react';
import type { Kind } from './creatures';
import { OceanEngine } from './engine';
import type { OceanLocale, OceanPhase, OceanTimeMode } from './i18n';

export interface AsciiDeepSeaCanvasProps {
  /** undefined 表示完整 20 物种；否则仅生成指定大型海洋生物（鱼群始终游动） */
  only?: readonly Kind[];
  locale?: OceanLocale;
  timeMode?: OceanTimeMode;
  daySpeed?: number;
  paused?: boolean;
  showHud?: boolean;
  showHoverLabel?: boolean;
  interactive?: boolean;
  onPhaseChange?: (phase: OceanPhase) => void;
  className?: string;
}

export const AsciiDeepSeaCanvas: React.FC<AsciiDeepSeaCanvasProps> = ({
  only,
  locale = 'zh',
  timeMode = 'auto',
  daySpeed = 1,
  paused = false,
  showHud = true,
  showHoverLabel = true,
  interactive = true,
  onPhaseChange,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<OceanEngine | null>(null);
  const onPhaseRef = useRef(onPhaseChange);
  onPhaseRef.current = onPhaseChange;

  const rosterKey = useMemo(() => {
    if (!only) return '__ALL__';
    return [...only].sort().join(',');
  }, [only]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new OceanEngine(canvas, {
      only: only ? [...only] : undefined,
      locale,
      timeMode,
      daySpeed,
      paused,
      showHud,
      showHoverLabel,
      interactive,
      onPhaseChange: (p) => onPhaseRef.current?.(p),
    });
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // 仅在物种清单切换时重建生态世界，其它状态均就地平滑更新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rosterKey]);

  useEffect(() => {
    engineRef.current?.setLocale(locale);
  }, [locale]);

  useEffect(() => {
    engineRef.current?.setTimeMode(timeMode);
  }, [timeMode]);

  useEffect(() => {
    engineRef.current?.setDaySpeed(daySpeed);
  }, [daySpeed]);

  useEffect(() => {
    engineRef.current?.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    engineRef.current?.setShowHud(showHud);
  }, [showHud]);

  useEffect(() => {
    engineRef.current?.setShowHoverLabel(showHoverLabel);
  }, [showHoverLabel]);

  useEffect(() => {
    engineRef.current?.setInteractive(interactive);
  }, [interactive]);

  return (
    <canvas
      ref={canvasRef}
      data-deepsea-canvas=""
      aria-label={locale === 'zh' ? 'ASCII 深海生态实时画布' : 'ASCII Deep-Sea Aquarium live canvas'}
      className={`font-mono-tabular block h-full w-full select-none ${className}`}
    />
  );
};

export default AsciiDeepSeaCanvas;
