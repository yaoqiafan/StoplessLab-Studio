import React, { useEffect, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring } from 'framer-motion';

export type CursorMode = 'default' | 'drag3d' | 'view' | 'play';

interface CustomCursorProps {
  mode: CursorMode;
}

export const CustomCursor: React.FC<CustomCursorProps> = ({ mode }) => {
  const [visible, setVisible] = useState(false);
  const [isTouch, setIsTouch] = useState(true);

  const mouseX = useMotionValue(-100);
  const mouseY = useMotionValue(-100);

  const springX = useSpring(mouseX, { stiffness: 380, damping: 32, mass: 0.4 });
  const springY = useSpring(mouseY, { stiffness: 380, damping: 32, mass: 0.4 });
  // 系统开启「减少动态效果」时光标标签直接跟手，不做弹簧拖尾
  const reduced = useReducedMotion();

  useEffect(() => {
    const finePointer = window.matchMedia('(pointer: fine)').matches;
    setIsTouch(!finePointer);
    if (!finePointer) return;

    const handleMove = (e: MouseEvent) => {
      mouseX.set(e.clientX);
      mouseY.set(e.clientY);
      setVisible(true);
    };
    const handleLeave = () => setVisible(false);

    window.addEventListener('mousemove', handleMove, { passive: true });
    document.addEventListener('mouseleave', handleLeave);

    return () => {
      window.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseleave', handleLeave);
    };
  }, [mouseX, mouseY]);

  if (isTouch || mode === 'default') return null;

  const label = mode === 'drag3d' ? 'DRAG 3D' : mode === 'play' ? 'PLAY' : 'VIEW';
  const isLarge = mode === 'drag3d';

  return (
    <motion.div
      aria-hidden="true"
      style={{
        x: reduced ? mouseX : springX,
        y: reduced ? mouseY : springY,
      }}
      animate={{
        opacity: visible ? 1 : 0,
        scale: visible ? 1 : 0.7,
      }}
      transition={{ duration: 0.2 }}
      className="pointer-events-none fixed top-0 left-0 z-50 -translate-x-1/2 -translate-y-1/2"
    >
      <div
        className={`flex items-center justify-center rounded-full border border-white/25 bg-[#0a0d18]/75 text-[11px] font-medium tracking-[0.18em] text-white/95 backdrop-blur-md shadow-[0_0_32px_rgba(129,140,248,0.35)] transition-all duration-200 ${
          isLarge ? 'h-16 w-16 text-center leading-tight px-2' : 'h-10 px-4'
        }`}
      >
        {label}
      </div>
    </motion.div>
  );
};
