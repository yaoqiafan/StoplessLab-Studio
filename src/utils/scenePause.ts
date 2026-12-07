/**
 * 背景场景暂停开关：全屏弹窗（工具工作台、笔记、项目详情等）盖住页面时，
 * 首页 3D 和页面里的循环 CSS 动画都停下来，把 GPU / CPU 让给前台。
 *
 * - 渲染循环用 isScenePaused() / onScenePauseChange() 决定是否继续 requestAnimationFrame
 * - <html data-scene-paused> 让 index.css 里的规则暂停弹窗之外的 CSS 动画
 * - 弹窗之外正在无限循环的 Web Animations（framer-motion）也一并 pause()，恢复时 play()
 */
import { useEffect } from 'react';

let pausedCount = 0;
/** 暂停时被我们停下的 Web Animations（framer-motion 的循环动画走这条路，CSS 规则管不到） */
let pausedAnimations: Animation[] = [];

function pauseBackgroundAnimations(): void {
  if (typeof document === 'undefined' || typeof document.getAnimations !== 'function') return;
  pausedAnimations = document.getAnimations().filter((a) => {
    if (a.playState !== 'running') return false;
    const target = (a.effect as KeyframeEffect | null)?.target as Element | null | undefined;
    // 只停弹窗之外的动画；有限时长的入场动画让它播完
    if (!target || target.closest('[role="dialog"]')) return false;
    const end = a.effect?.getComputedTiming().endTime;
    return end === Infinity;
  });
  pausedAnimations.forEach((a) => a.pause());
}

function resumeBackgroundAnimations(): void {
  pausedAnimations.forEach((a) => {
    if (a.playState === 'paused') a.play();
  });
  pausedAnimations = [];
}
const listeners = new Set<(paused: boolean) => void>();

export const isScenePaused = (): boolean => pausedCount > 0;

export function onScenePauseChange(fn: (paused: boolean) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function update(delta: number): void {
  const was = pausedCount > 0;
  pausedCount = Math.max(0, pausedCount + delta);
  const now = pausedCount > 0;
  if (was === now) return;
  if (typeof document !== 'undefined') {
    if (now) document.documentElement.setAttribute('data-scene-paused', '');
    else document.documentElement.removeAttribute('data-scene-paused');
  }
  if (now) {
    // 等弹窗挂载后再收集（弹窗自身的动画不受影响）
    window.setTimeout(() => {
      if (pausedCount > 0 && pausedAnimations.length === 0) pauseBackgroundAnimations();
    }, 400);
  } else {
    resumeBackgroundAnimations();
  }
  listeners.forEach((fn) => fn(now));
}

/** 在 active 为 true 期间暂停背景场景（可多处同时使用，引用计数） */
export function useScenePause(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    update(1);
    return () => update(-1);
  }, [active]);
}
