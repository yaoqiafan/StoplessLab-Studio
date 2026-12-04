import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp } from 'lucide-react';
import { useLocale } from '../i18n/LocaleContext';

export const BackToTop: React.FC = () => {
  const { pick } = useLocale();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setVisible(window.scrollY > 420);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.button
          type="button"
          initial={{ opacity: 0, scale: 0.85, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.85, y: 12 }}
          transition={{ duration: 0.2 }}
          onClick={scrollToTop}
          aria-label={pick('回到顶部', 'Back to top')}
          title={pick('回到顶部', 'Back to top')}
          className="fixed bottom-5 right-4 sm:bottom-7 sm:right-7 z-30 flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-[#0a0d18]/80 text-slate-200 backdrop-blur-xl shadow-[0_10px_32px_rgba(0,0,0,0.6)] hover:border-indigo-300/60 hover:bg-indigo-500/20 hover:text-white hover:-translate-y-0.5 transition-all cursor-pointer"
        >
          <ArrowUp className="h-4 w-4" />
        </motion.button>
      )}
    </AnimatePresence>
  );
};
