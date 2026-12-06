import React, { useRef, useState } from 'react';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  type HTMLMotionProps,
} from 'framer-motion';

interface SpotlightCardProps extends HTMLMotionProps<'div'> {
  children: React.ReactNode;
  className?: string;
  /** 01 3D 倾斜光影面板：跟随指针做阻尼 3D 俯仰微倾 + 镜面掠光（纯 GPU 零重渲染，触屏自动禁用） */
  tiltGlare?: boolean;
  /** 最大倾斜角度（默认 5.5°） */
  maxTilt?: number;
  /** 06 动态弥散光晕边框：缓慢旋转的折射流光边框 */
  conicGlow?: boolean;
  /** 08 弹性微缩触觉反馈 */
  tactilePress?: boolean;
}

export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  children,
  className = '',
  tiltGlare = false,
  maxTilt = 5.5,
  conicGlow = false,
  tactilePress = false,
  style,
  onMouseMove,
  onMouseEnter,
  onMouseLeave,
  ...rest
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [glareVisible, setGlareVisible] = useState(false);

  const rawRx = useMotionValue(0);
  const rawRy = useMotionValue(0);
  const rotateX = useSpring(rawRx, { stiffness: 260, damping: 24, mass: 0.6 });
  const rotateY = useSpring(rawRy, { stiffness: 260, damping: 24, mass: 0.6 });

  const canTilt =
    tiltGlare &&
    !reduced &&
    (typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)').matches);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      el.style.setProperty('--mx', `${x}px`);
      el.style.setProperty('--my', `${y}px`);

      if (canTilt) {
        const px = x / Math.max(rect.width, 1) - 0.5;
        const py = y / Math.max(rect.height, 1) - 0.5;
        rawRx.set(-py * maxTilt * 2);
        rawRy.set(px * maxTilt * 2);
        el.style.setProperty('--gx', `${((0.5 - px) * 100).toFixed(1)}%`);
        el.style.setProperty('--gy', `${((0.5 - py) * 100).toFixed(1)}%`);
      }
    }
    onMouseMove?.(e);
  };

  const handleMouseEnter = (e: React.MouseEvent<HTMLDivElement>) => {
    if (canTilt) setGlareVisible(true);
    onMouseEnter?.(e);
  };

  const handleMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    if (canTilt) {
      rawRx.set(0);
      rawRy.set(0);
      setGlareVisible(false);
    }
    onMouseLeave?.(e);
  };

  return (
    <motion.div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      style={
        canTilt
          ? {
              transformPerspective: 960,
              rotateX,
              rotateY,
              willChange: 'transform',
              ...style,
            }
          : style
      }
      className={`spotlight-card rounded-3xl overflow-hidden ${conicGlow ? 'conic-glow-card' : ''} ${tactilePress ? 'press-tactile' : ''} ${className}`}
      {...rest}
    >
      {canTilt && (
        <div
          aria-hidden="true"
          className={`tilt-glare-layer pointer-events-none absolute inset-0 z-20 rounded-[inherit] transition-opacity duration-300 ${
            glareVisible ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
      {children}
    </motion.div>
  );
};
