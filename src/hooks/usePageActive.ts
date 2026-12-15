import { useEffect, useState, type RefObject } from 'react';

/**
 * 元素在视口内、且标签页在前台时返回 true。
 * 给定时轮播、计时器这类循环用：切到后台或滚出屏幕就停下，回来再继续。
 */
export function usePageActive(ref: RefObject<Element | null>, rootMargin = '120px'): boolean {
  const [pageVisible, setPageVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  );
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const onVisibility = () => setPageVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => setInView(entries[0]?.isIntersecting ?? true),
      { rootMargin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, rootMargin]);

  return pageVisible && inView;
}
