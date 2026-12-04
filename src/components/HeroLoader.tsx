import React, { useEffect, useRef, useState } from 'react';

interface HeroLoaderProps {
  /** 已确认完成的真实进度（0–1） */
  progress: number;
  /** 当前阶段可爬升到的上限（0–1）：进度条在阶段内缓慢趋近，避免停滞感 */
  ceiling: number;
  /** 当前阶段文案 */
  label: string;
  /** 紧凑模式：模型切换时的轻量提示（无百分比） */
  compact?: boolean;
}

/**
 * 首屏 3D 主视觉加载动效：双层反向光环 + 能量核呼吸 + 渐变进度条。
 * 纯 CSS / DOM 实现，不依赖 WebGL，可在 3D 引擎代码下载前即刻显示。
 */
export const HeroLoader: React.FC<HeroLoaderProps> = ({ progress, ceiling, label, compact = false }) => {
  const [shown, setShown] = useState(progress);
  const shownRef = useRef(progress);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const prev = shownRef.current;
      const cap = Math.max(ceiling, progress);
      // 快速追上真实进度，然后在阶段上限内缓慢爬升
      const next = prev < progress ? prev + (progress - prev) * 0.18 : prev + (cap - prev) * 0.012;
      if (Math.abs(next - prev) > 0.0005) {
        shownRef.current = Math.min(next, 1);
        setShown(shownRef.current);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [progress, ceiling]);

  const pct = Math.round(shown * 100);
  const ring = compact ? 'h-11 w-11' : 'h-20 w-20';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`${label} ${compact ? '' : `${pct}%`}`}
      className="pointer-events-none flex flex-col items-center gap-4"
    >
      <div className={`relative ${ring}`}>
        <div className="absolute inset-0 rounded-full border border-white/10" />
        <div className="absolute inset-0 animate-spin rounded-full border-t-2 border-sky-300/90 [animation-duration:1.4s] motion-reduce:animate-none" />
        <div className="absolute inset-[18%] animate-spin rounded-full border-b-2 border-indigo-300/80 [animation-direction:reverse] [animation-duration:2.2s] motion-reduce:animate-none" />
        <div className="absolute inset-[38%] animate-pulse rounded-full bg-gradient-to-br from-sky-200 via-indigo-300 to-violet-400 shadow-[0_0_18px_rgba(129,140,248,0.9)] motion-reduce:animate-none" />
      </div>

      {!compact && (
        <div className="h-[3px] w-48 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-indigo-300 via-white to-sky-300 shadow-[0_0_12px_rgba(125,211,252,0.8)]"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}

      <div
        className={`flex items-center font-mono text-[10px] tracking-[0.12em] text-slate-400 ${
          compact ? 'justify-center' : 'w-48 justify-between'
        }`}
      >
        <span>{label}</span>
        {!compact && <span className="text-slate-300">{pct}%</span>}
      </div>
    </div>
  );
};
