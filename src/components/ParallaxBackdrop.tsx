import React from 'react';
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';

/**
 * 全站深空分层视差背景（GPU 合成）：
 * - 远景：建筑暗黑网格随滚动慢速上移
 * - 中景：3 组冷色星云光晕以不同速度与微幅水平轨迹漂移
 * - 近景装饰：2 组极细光学折射轨道环反向缓慢旋转漂移
 * 仅在离开首屏 3D Hero 后逐渐显现，既不干扰 WebGL 折射，又赋予长页强烈纵深感。
 */
export const ParallaxBackdrop: React.FC = () => {
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const smooth = useSpring(scrollYProgress, { stiffness: 90, damping: 24, mass: 0.35 });

  // 在 Hero 之后淡入，确保首屏 3D 折射画布保持纯净
  const layerOpacity = useTransform(smooth, [0, 0.09, 0.22], [0.15, 0.72, 1]);

  const gridY = useTransform(smooth, [0, 1], reduced ? [0, 0] : [0, -180]);
  const orbIndigoY = useTransform(smooth, [0, 1], reduced ? [0, 0] : [60, -240]);
  const orbIndigoX = useTransform(smooth, [0, 1], reduced ? [0, 0] : [-30, 50]);
  const orbSkyY = useTransform(smooth, [0, 1], reduced ? [0, 0] : [-80, 260]);
  const orbSkyX = useTransform(smooth, [0, 1], reduced ? [0, 0] : [35, -45]);
  const orbVioletY = useTransform(smooth, [0, 1], reduced ? [0, 0] : [180, -320]);
  const ringTopY = useTransform(smooth, [0, 1], reduced ? [0, 0] : [-40, -260]);
  const ringTopRotate = useTransform(smooth, [0, 1], reduced ? [0, 0] : [0, 38]);
  const ringBottomY = useTransform(smooth, [0, 1], reduced ? [0, 0] : [160, -190]);
  const ringBottomRotate = useTransform(smooth, [0, 1], reduced ? [0, 0] : [0, -32]);

  return (
    <motion.div
      aria-hidden="true"
      style={{ opacity: layerOpacity }}
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* 远景层：极淡深空建筑网格慢速视差 */}
      <motion.div
        style={{ y: gridY, willChange: 'transform' }}
        className="bg-grid-obsidian absolute -inset-y-48 inset-x-0 opacity-65"
      />

      {/* 中景光晕 1：靛蓝星云 */}
      <motion.div
        style={{ x: orbIndigoX, y: orbIndigoY, willChange: 'transform' }}
        className="absolute -left-24 top-[18%] h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle_at_center,rgba(99,102,241,0.16),transparent_68%)] blur-3xl"
      />

      {/* 中景光晕 2：冰蓝极光（反向缓慢下沉） */}
      <motion.div
        style={{ x: orbSkyX, y: orbSkyY, willChange: 'transform' }}
        className="absolute -right-28 top-[34%] h-[480px] w-[480px] rounded-full bg-[radial-gradient(circle_at_center,rgba(56,189,248,0.14),transparent_68%)] blur-3xl"
      />

      {/* 中景光晕 3：深紫氛围光 */}
      <motion.div
        style={{ y: orbVioletY, willChange: 'transform' }}
        className="absolute left-[22%] top-[72%] h-[440px] w-[440px] rounded-full bg-[radial-gradient(circle_at_center,rgba(167,139,250,0.13),transparent_68%)] blur-3xl"
      />

      {/* 极细光学轨道环（桌面端呈现轻盈空间纵深） */}
      <motion.div
        style={{ y: ringTopY, rotate: ringTopRotate, willChange: 'transform' }}
        className="hidden md:block absolute -right-40 top-[26%] h-[520px] w-[520px] rounded-full border border-white/[0.045]"
      >
        <div className="absolute left-1/2 top-0 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-300/60 shadow-[0_0_12px_#38bdf8]" />
      </motion.div>

      <motion.div
        style={{ y: ringBottomY, rotate: ringBottomRotate, willChange: 'transform' }}
        className="hidden md:block absolute -left-48 top-[64%] h-[460px] w-[460px] rounded-full border border-indigo-300/[0.05]"
      >
        <div className="absolute right-0 top-1/2 h-1.5 w-1.5 translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-300/60 shadow-[0_0_12px_#818cf8]" />
      </motion.div>
    </motion.div>
  );
};
