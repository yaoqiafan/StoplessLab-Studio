const CACHE_NAME = 'stoplesslab-pwa-v5';
const CORE_SHELL = [
  '/',
  '/index.html',
  '/reader.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/avatar.svg',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API、动态上传媒体与 OCR 模型目录直连网络（OCR 模型由独立 stopless-ocr-v1 缓存管理，避免存两份）
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/uploads/') ||
    url.pathname.startsWith('/ocr/')
  ) {
    return;
  }

  // 页面导航：网络优先，离线回退缓存外壳（阅读器页面和首页各自缓存，互不覆盖）
  if (request.mode === 'navigate') {
    // 只认真实文件 /reader.html：其它路径（如 /reader）服务器会回退成首页，不能存进阅读器的位置
    const shell = url.pathname === '/reader.html' ? '/reader.html' : '/index.html';
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(shell, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches
            .match(shell)
            .then((cached) => cached || caches.match('/index.html'))
            .then((cached) => cached || caches.match('/'))
            .then((cached) => cached || Response.error()),
        ),
    );
    return;
  }

  // 静态产物与图标：缓存优先 + 后台静默刷新 (Stale-While-Revalidate)
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    }),
  );
});
