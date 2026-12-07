/**
 * 阅读器紧凑排版的小工具：
 * - ToolbarHost：把各面板自己的工具条「搬」到顶部细栏里（React Portal，事件和状态不受影响）
 * - STATUS_OVERLAY_CLASS：底部状态条改成编辑区右下角的半透明角标
 */
import React from 'react';
import { createPortal } from 'react-dom';

export interface ReaderChromeProps {
  /** 紧凑模式下面板工具条要挂到的位置；null 表示按原样放在面板顶部 */
  toolbarSlot?: HTMLElement | null;
  /** 紧凑模式下底部状态条以角标形式浮在编辑区右下角 */
  statusOverlay?: boolean;
}

export const ToolbarHost: React.FC<{ slot?: HTMLElement | null; children: React.ReactNode }> = ({ slot, children }) =>
  slot ? createPortal(children, slot) : <>{children}</>;

/** 角标：默认半透明，鼠标移上去变清楚；pointer-events 只在角标本身 */
export const STATUS_OVERLAY_CLASS =
  'absolute bottom-3 right-5 z-20 flex max-w-[calc(100%-2.5rem)] flex-wrap items-center justify-end gap-x-3 gap-y-0.5 rounded-lg border border-white/10 bg-[#070b16]/80 px-2 py-1 font-mono-tabular text-[10px] text-slate-400 opacity-60 shadow-lg backdrop-blur transition-opacity hover:opacity-100 focus-within:opacity-100';

export const STATUS_BAR_CLASS = 'relative flex flex-wrap items-center justify-between gap-2 px-1 font-mono-tabular text-[11px] text-slate-500';
