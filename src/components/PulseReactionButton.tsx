import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import { MAX_PULSES_PER_ITEM } from '../hooks/useReactions';
import { useLocale } from '../i18n/LocaleContext';
import { sfx } from '../utils/sfx';
import { OdometerText } from './OdometerText';

interface PulseReactionButtonProps {
  count: number;
  myCount: number;
  onPulse: () => void | Promise<unknown>;
  label?: string;
}

interface BurstParticle {
  id: number;
  angle: number;
  dist: number;
  color: string;
}

const COLORS = ['#38BDF8', '#818CF8', '#C084FC', '#34D399', '#FDE68A'];

/**
 * 访客能量脉冲共鸣按钮（物理光粒微爆 + 滚筒数字 Odometer + 陶瓷晶振音效）
 */
export const PulseReactionButton: React.FC<PulseReactionButtonProps> = ({
  count,
  myCount,
  onPulse,
  label,
}) => {
  const { pick } = useLocale();
  const [bursts, setBursts] = useState<BurstParticle[]>([]);
  const capped = myCount >= MAX_PULSES_PER_ITEM;
  const active = myCount > 0;

  const handleClick = () => {
    if (capped) {
      sfx.tap();
      return;
    }
    sfx.pulse(myCount);
    const seed = Date.now() + Math.random();
    const nextParticles: BurstParticle[] = Array.from({ length: 8 }, (_, idx) => ({
      id: seed + idx,
      angle: (idx / 8) * Math.PI * 2 + ((seed % 1) * 0.5 - 0.25),
      dist: 24 + (idx % 3) * 9,
      color: COLORS[idx % COLORS.length],
    }));
    setBursts((prev) => [...prev.slice(-16), ...nextParticles]);
    window.setTimeout(() => {
      setBursts((prev) => prev.filter((p) => !nextParticles.some((n) => n.id === p.id)));
    }, 560);
    void onPulse();
  };

  return (
    <motion.button
      layout
      type="button"
      onClick={handleClick}
      transition={{ type: 'spring', stiffness: 420, damping: 28 }}
      title={
        capped
          ? pick('已送出满额能量共鸣，感谢支持！', 'Maximum energy pulses sent—thank you!')
          : pick('点击发送一次能量共鸣（可连点）', 'Click to send an energy pulse (tappable multiple times)')
      }
      className={`press-tactile relative inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium cursor-pointer select-none ${
        active
          ? 'border-sky-300/45 bg-gradient-to-r from-indigo-500/20 via-sky-500/18 to-violet-500/20 text-sky-100 shadow-[0_0_24px_rgba(56,189,248,0.25)]'
          : 'border-white/14 bg-white/[0.05] text-slate-200 hover:border-sky-300/40 hover:bg-white/10 hover:text-white'
      }`}
    >
      {/* 微光粒子径向微爆层 */}
      <span className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden="true">
        <AnimatePresence>
          {bursts.map((p) => (
            <motion.span
              key={p.id}
              initial={{ opacity: 1, x: 0, y: 0, scale: 1 }}
              animate={{
                opacity: 0,
                x: Math.cos(p.angle) * p.dist,
                y: Math.sin(p.angle) * p.dist,
                scale: 0.25,
              }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              style={{ backgroundColor: p.color }}
              className="absolute left-5 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-[0_0_8px_currentColor]"
            />
          ))}
        </AnimatePresence>
      </span>

      <Sparkles
        className={`h-3.5 w-3.5 transition-transform ${
          active ? 'text-sky-300 scale-110' : 'text-indigo-300'
        }`}
      />
      <span>{label ?? pick('能量共鸣', 'Pulse')}</span>
      <span className="inline-flex items-center rounded-full bg-black/35 px-2 py-0.5 text-[11px] font-semibold text-white">
        <OdometerText value={count} />
      </span>
      {active && (
        <span className="font-mono-tabular text-[10px] text-sky-300/90">+{myCount}</span>
      )}
    </motion.button>
  );
};
