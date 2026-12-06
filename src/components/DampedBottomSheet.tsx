import React, { useEffect, useState } from 'react';
import { motion, useDragControls, type PanInfo } from 'framer-motion';

interface DampedBottomSheetProps {
  children: React.ReactNode;
  onClose: () => void;
  className?: string;
  as?: 'div' | 'article';
}

function useIsMobileSm(): boolean {
  const [mobile, setMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = () => setMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return mobile;
}

/**
 * 05 阻尼弹性抽屉 (BOTTOM SHEET)
 * - 手机端 (<640px)：底部贴合弹出，顶部带原生感拖拽指示条，支持橡皮筋阻尼下拉关闭（仅拖拽把手触发，不与正文滚动冲突）
 * - 桌面端 (>=640px)：保持居中的物理弹簧缩放弹窗体验
 */
export const DampedBottomSheet: React.FC<DampedBottomSheetProps> = ({
  children,
  onClose,
  className = '',
  as = 'div',
}) => {
  const isMobile = useIsMobileSm();
  const dragControls = useDragControls();
  const Comp = as === 'article' ? motion.article : motion.div;

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 90 || info.velocity.y > 480) {
      onClose();
    }
  };

  return (
    <Comp
      initial={isMobile ? { opacity: 0, y: 72 } : { opacity: 0, scale: 0.94, y: 18 }}
      animate={isMobile ? { opacity: 1, y: 0 } : { opacity: 1, scale: 1, y: 0 }}
      exit={isMobile ? { opacity: 0, y: 96 } : { opacity: 0, scale: 0.95, y: 12 }}
      transition={{ type: 'spring', stiffness: 340, damping: 30, mass: 0.85 }}
      drag={isMobile ? 'y' : false}
      dragControls={dragControls}
      dragListener={false}
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0.08, bottom: 0.48 }}
      onDragEnd={isMobile ? handleDragEnd : undefined}
      onClick={(e) => e.stopPropagation()}
      className={className}
    >
      {/* 手机端专属顶部阻尼拖拽把手（不干扰内部正文滚动） */}
      <div
        onPointerDown={(e) => {
          if (isMobile) dragControls.start(e);
        }}
        style={{ touchAction: 'none' }}
        className="sticky top-0 z-30 flex w-full cursor-grab active:cursor-grabbing items-center justify-center bg-gradient-to-b from-[#090c16]/95 via-[#090c16]/80 to-transparent py-2.5 backdrop-blur-sm sm:hidden"
        aria-hidden="true"
      >
        <span className="h-1.5 w-11 rounded-full bg-white/25 transition-colors active:bg-sky-300/60" />
      </div>
      {children}
    </Comp>
  );
};
