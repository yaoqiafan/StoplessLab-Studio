import React, { useEffect, useMemo, useRef } from 'react';
import type { Kind } from './creatures';
import { OceanEngine, type OceanTool } from './engine';
import type { OceanLocale, OceanPhase, OceanTimeMode } from './i18n';
import type { SpotlightMode } from './renderer';
import type { WorldMode } from './camera';

export interface AsciiDeepSeaCanvasProps {
  /** 兼容模式：undefined 表示完整 20 物种；否则仅生成指定物种（当未传 speciesCounts 时生效） */
  only?: readonly Kind[];
  /** 精细物种数量表：支持实时增量增删同物种数量，不重置其它正在游动的生物 */
  speciesCounts?: Partial<Record<Kind, number>>;
  /** 鱼群数量（null / undefined = 按画布面积自动适配，0–400 = 手动数量） */
  fishCount?: number | null;
  /** 像素格宽度（null / undefined = 自适应 7–11px，6–18 = 手动像素格大小） */
  cellSize?: number | null;
  locale?: OceanLocale;
  timeMode?: OceanTimeMode;
  daySpeed?: number;
  paused?: boolean;
  showHud?: boolean;
  showHoverLabel?: boolean;
  interactive?: boolean;
  /** 深海探照灯：off（默认）/ cyan 冷青声呐 / amber 暖光手电 */
  spotlight?: SpotlightMode;
  /** 流线平流洋流层（默认关闭，禅意背景等复用场景不受影响） */
  currents?: boolean;
  /** 顶部海面与波纹（默认关闭） */
  surface?: boolean;
  /** tank：一屏水缸（默认，专注页背景用它）；ocean：可漫游的大世界（开发中） */
  mode?: WorldMode;
  /** 水体雾；不传时由网址 ?fx=nofog 决定 */
  fog?: boolean;
  /** 光柱与焦散；不传时由网址 ?fx=nooptics 决定 */
  optics?: boolean;
  /** 运动调参叠加层；不传时由网址 ?debug=motion 决定 */
  debugMotion?: boolean;
  /** 大海模式的景深层次；不传时由网址 ?fx=noparallax 决定 */
  parallax?: boolean;
  /** 大海模式镜头前的虚化海草；不传时由网址 ?fx=noforeground 决定 */
  foreground?: boolean;
  /** 大海模式从浅滩到深海的地形；不传时由网址 ?fx=noterrain 决定 */
  terrain?: boolean;
  /** 大海模式珊瑚礁和海草；不传时由网址 ?fx=noflora 决定 */
  flora?: boolean;
  /** 大海模式全景缩放；不传时由网址 ?fx=nopanorama 决定 */
  panorama?: boolean;
  /** 大海模式小地图；不传时由网址 ?fx=nominimap 决定 */
  minimap?: boolean;
  /** 大海模式视野最多露出海床下多少像素；不传时由网址 ?seabed= 决定 */
  seabed?: number;
  /** 大海模式点击画面的作用：look 惊散 / feed 投喂 / place 放生物 */
  tool?: OceanTool;
  /** 放生物模式放哪一种 */
  placeKind?: Kind;
  /** 每次变化就清除用户放进海里的生物 */
  clearPlacedToken?: number;
  /** 每次变化就停止跟随 */
  stopFollowToken?: number;
  onPhaseChange?: (phase: OceanPhase) => void;
  /** 大海模式跟随的生物变了（英文名，null 为停止） */
  onFollowChange?: (name: string | null) => void;
  /** 大海模式用户放进去的生物数变了 */
  onPlacedChange?: (count: number) => void;
  className?: string;
}

export const AsciiDeepSeaCanvas: React.FC<AsciiDeepSeaCanvasProps> = ({
  only,
  speciesCounts,
  fishCount = null,
  cellSize = null,
  locale = 'zh',
  timeMode = 'auto',
  daySpeed = 1,
  paused = false,
  showHud = true,
  showHoverLabel = true,
  interactive = true,
  spotlight = 'off',
  currents = false,
  surface = false,
  mode = 'tank',
  fog,
  optics,
  debugMotion,
  parallax,
  foreground,
  terrain,
  flora,
  panorama,
  minimap,
  seabed,
  tool = 'look',
  placeKind = 'puffer',
  clearPlacedToken = 0,
  stopFollowToken = 0,
  onPhaseChange,
  onFollowChange,
  onPlacedChange,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<OceanEngine | null>(null);
  const onPhaseRef = useRef(onPhaseChange);
  onPhaseRef.current = onPhaseChange;
  const onFollowRef = useRef(onFollowChange);
  onFollowRef.current = onFollowChange;
  const onPlacedRef = useRef(onPlacedChange);
  onPlacedRef.current = onPlacedChange;

  // 仅当只用旧式 `only` 模式且名单变化时重建；使用 `speciesCounts` 时全量就地增量更新，不重建引擎
  const legacyOnlyKey = useMemo(() => {
    if (speciesCounts) return '__COUNTS_MODE__';
    if (!only) return '__ALL__';
    return [...only].sort().join(',');
  }, [only, speciesCounts]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new OceanEngine(canvas, {
      only: !speciesCounts && only ? [...only] : undefined,
      speciesCounts,
      fishCount,
      cellSize,
      locale,
      timeMode,
      daySpeed,
      paused,
      showHud,
      showHoverLabel,
      interactive,
      spotlight,
      currents,
      surface,
      mode,
      fog,
      optics,
      debugMotion,
      parallax,
      foreground,
      terrain,
      flora,
      panorama,
      minimap,
      seabed,
      onPhaseChange: (p) => onPhaseRef.current?.(p),
      onFollowChange: (n) => onFollowRef.current?.(n),
      onPlacedChange: (n) => onPlacedRef.current?.(n),
    });
    engine.setTool(tool, placeKind);
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [legacyOnlyKey, mode]);

  useEffect(() => {
    if (speciesCounts) engineRef.current?.setSpeciesCounts(speciesCounts);
  }, [speciesCounts]);

  useEffect(() => {
    engineRef.current?.setTool(tool, placeKind);
  }, [tool, placeKind]);

  useEffect(() => {
    if (clearPlacedToken) engineRef.current?.clearPlaced();
  }, [clearPlacedToken]);

  useEffect(() => {
    if (stopFollowToken) engineRef.current?.stopFollow();
  }, [stopFollowToken]);

  useEffect(() => {
    engineRef.current?.setFishCount(fishCount ?? null);
  }, [fishCount]);

  useEffect(() => {
    engineRef.current?.setCellSize(cellSize ?? null);
  }, [cellSize]);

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

  useEffect(() => {
    engineRef.current?.setSpotlight(spotlight);
  }, [spotlight]);

  useEffect(() => {
    engineRef.current?.setCurrents(currents);
  }, [currents]);

  // 以下开关只在调用方传了值时才接管（专注页等不传，保持原样）
  useEffect(() => {
    engineRef.current?.setSurface(surface);
  }, [surface]);

  useEffect(() => {
    if (fog !== undefined) engineRef.current?.setFog(fog);
  }, [fog]);

  useEffect(() => {
    if (optics !== undefined) engineRef.current?.setOptics(optics);
  }, [optics]);

  useEffect(() => {
    if (debugMotion !== undefined) engineRef.current?.setDebugMotion(debugMotion);
  }, [debugMotion]);

  useEffect(() => {
    if (parallax !== undefined) engineRef.current?.setParallax(parallax);
  }, [parallax]);

  useEffect(() => {
    if (foreground !== undefined) engineRef.current?.setForeground(foreground);
  }, [foreground]);

  useEffect(() => {
    if (terrain !== undefined) engineRef.current?.setTerrain(terrain);
  }, [terrain]);

  useEffect(() => {
    if (flora !== undefined) engineRef.current?.setFlora(flora);
  }, [flora]);

  useEffect(() => {
    if (panorama !== undefined) engineRef.current?.setPanorama(panorama);
  }, [panorama]);

  useEffect(() => {
    if (minimap !== undefined) engineRef.current?.setMinimap(minimap);
  }, [minimap]);

  useEffect(() => {
    if (seabed !== undefined) engineRef.current?.setSeabed(seabed);
  }, [seabed]);

  return (
    <canvas
      ref={canvasRef}
      data-deepsea-canvas=""
      aria-label={locale === 'zh' ? 'ASCII 深海生态实时画布' : 'ASCII Deep-Sea Aquarium live canvas'}
      className={`font-mono-tabular block h-full w-full select-none outline-none ${className}`}
    />
  );
};

export default AsciiDeepSeaCanvas;
