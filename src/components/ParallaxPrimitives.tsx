import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';

function useIsDesktopMd(): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return isDesktop;
}

interface ParallaxDepthProps {
  children: React.ReactNode;
  /** 随滚动产生的垂直视差位移幅度（px）：正值表示进入时略偏下、离开时略偏上；负值则反向错位 */
  offset?: number;
  /** 仅桌面端启用（手机单栏布局时保持零位移以免打乱间距） */
  desktopOnly?: boolean;
  className?: string;
}

/** GPU 加速块级视差容器：仅改变 transform，零重排 */
export const ParallaxDepth: React.FC<ParallaxDepthProps> = ({
  children,
  offset = 24,
  desktopOnly = true,
  className = '',
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const isDesktop = useIsDesktopMd();
  const activeOffset = reduced ? 0 : desktopOnly && !isDesktop ? 0 : isDesktop ? offset : offset * 0.45;

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });
  const y = useTransform(scrollYProgress, [0, 1], [activeOffset, -activeOffset]);

  return (
    <motion.div
      ref={ref}
      style={activeOffset !== 0 ? { y, willChange: 'transform' } : undefined}
      className={className}
    >
      {children}
    </motion.div>
  );
};

interface ParallaxMediaFrameProps {
  children: React.ReactNode;
  /** 窗口内画面视差滑移像素（默认 18px），内部自动放大留出裁切安全边 */
  offset?: number;
  scale?: number;
  className?: string;
}

/** 苹果/Stripe 风格「窗口画幅视差」：外框裁剪，内部封面画面随滚动反向微滑 */
export const ParallaxMediaFrame: React.FC<ParallaxMediaFrameProps> = ({
  children,
  offset = 18,
  scale = 1.12,
  className = '',
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const isDesktop = useIsDesktopMd();
  const activeOffset = reduced ? 0 : isDesktop ? offset : Math.round(offset * 0.55);

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });
  const y = useTransform(scrollYProgress, [0, 1], [-activeOffset, activeOffset]);

  return (
    <div ref={ref} className={`relative h-full w-full overflow-hidden ${className}`}>
      <motion.div
        style={
          activeOffset !== 0
            ? { y, scale, willChange: 'transform' }
            : undefined
        }
        className="h-full w-full"
      >
        {children}
      </motion.div>
    </div>
  );
};

type AccentTone = 'indigo' | 'sky' | 'emerald' | 'violet';

const ACCENT_HALOS: Record<AccentTone, string> = {
  indigo: 'bg-[radial-gradient(circle_at_center,rgba(99,102,241,0.2),transparent_70%)]',
  sky: 'bg-[radial-gradient(circle_at_center,rgba(56,189,248,0.18),transparent_70%)]',
  emerald: 'bg-[radial-gradient(circle_at_center,rgba(16,185,129,0.16),transparent_70%)]',
  violet: 'bg-[radial-gradient(circle_at_center,rgba(167,139,250,0.2),transparent_70%)]',
};

interface SectionWatermarkProps {
  number: string;
  accent?: AccentTone;
  align?: 'right' | 'left';
}

/** 板块背景巨型序号水印 + 光晕慢速视差层 */
export const SectionWatermark: React.FC<SectionWatermarkProps> = ({
  number,
  accent = 'indigo',
  align = 'right',
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });
  const yNum = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [52, -52]);
  const yHalo = useTransform(scrollYProgress, [0, 1], reduced ? [0, 0] : [-36, 36]);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-4 sm:top-8 -z-10 overflow-hidden select-none"
    >
      <motion.div
        style={{ y: yHalo, willChange: 'transform' }}
        className={`absolute -top-20 h-64 w-64 sm:h-80 sm:w-80 rounded-full ${ACCENT_HALOS[accent]} blur-3xl ${
          align === 'right' ? 'right-0 sm:right-8' : 'left-0 sm:left-8'
        }`}
      />
      <motion.span
        style={{ y: yNum, willChange: 'transform' }}
        className={`font-display block text-[112px] sm:text-[184px] font-extrabold leading-none tracking-[-0.08em] text-white/[0.028] ${
          align === 'right' ? 'text-right pr-2 sm:pr-6' : 'text-left pl-2 sm:pl-6'
        }`}
      >
        {number}
      </motion.span>
    </div>
  );
};
