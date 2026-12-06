import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

interface OdometerTextProps {
  value: string | number;
  className?: string;
}

/**
 * 04 机械滚动码表 (ODOMETER)
 * 仅对变化的数字位做纵轴物理弹簧翻滚，符号与等宽排版零抖动；尊重 prefers-reduced-motion。
 */
export const OdometerText: React.FC<OdometerTextProps> = ({ value, className = '' }) => {
  const reduced = useReducedMotion();
  const str = String(value);

  if (reduced) {
    return <span className={`font-mono-tabular ${className}`}>{str}</span>;
  }

  return (
    <span className={`font-mono-tabular inline-flex items-baseline ${className}`} aria-label={str}>
      {Array.from(str).map((ch, idx) => {
        const isDigit = ch >= '0' && ch <= '9';
        if (!isDigit) {
          return (
            <span key={`sep-${idx}`} aria-hidden="true">
              {ch}
            </span>
          );
        }
        return (
          <span
            key={`slot-${idx}`}
            aria-hidden="true"
            className="relative inline-flex h-[1.12em] w-[0.62em] items-center justify-center overflow-hidden align-baseline"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={`${idx}-${ch}`}
                initial={{ y: '80%', opacity: 0 }}
                animate={{ y: '0%', opacity: 1 }}
                exit={{ y: '-80%', opacity: 0 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.7 }}
                className="inline-block leading-none will-change-transform"
              >
                {ch}
              </motion.span>
            </AnimatePresence>
          </span>
        );
      })}
    </span>
  );
};
