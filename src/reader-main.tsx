/**
 * 轻量阅读器入口（/reader.html）：系统「默认打开方式」双击文件时直接打开这里。
 * 只加载阅读器本身——没有首页、3D、工作台，窗口里只有编辑区。
 * 与网站共用同一个 PWA、同一个 Service Worker 和同一份本地数据（最近文件、会话、设置）。
 */
import { StrictMode, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './index.css';
import { LocaleProvider, useLocale } from './i18n/LocaleContext';
import { initPwaFileLaunchBridge } from './tools/reader/launchBridge';

import OmniReaderTool from './tools/panels/OmniReaderTool';

// 越早注册越好：系统传入的文件句柄先暂存，阅读器挂载后立即消费
initPwaFileLaunchBridge(() => {});

function ReaderShell() {
  const { pick } = useLocale();
  const [toast, setToast] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);
  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-[#05060B] p-1.5 text-white sm:p-2" data-reader-standalone="">
      <Suspense
        fallback={
          <div className="flex flex-1 items-center justify-center gap-2 text-xs text-slate-400">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/15 border-t-sky-300" />
            {pick('正在打开万能阅读…', 'Opening Omni Reader…')}
          </div>
        }
      >
        <OmniReaderTool onNotify={showToast} standalone />
      </Suspense>
      {toast && (
        <div
          role="status"
          className="pointer-events-none fixed bottom-6 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 truncate rounded-full border border-indigo-300/25 bg-[#0d1120]/92 px-4 py-2 text-xs font-medium text-white shadow-[0_14px_44px_rgba(0,0,0,0.7)] backdrop-blur-xl"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider>
      <ReaderShell />
    </LocaleProvider>
  </StrictMode>,
);

if (
  'serviceWorker' in navigator &&
  (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
