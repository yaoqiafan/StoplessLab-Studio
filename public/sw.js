// StoplessLab Studio PWA Service Worker
// - 页面导航（/reader.html 与 /index.html）：缓存优先（0ms 秒开，弱网不黑屏）+ 后台原子更新
// - 带内容哈希的 /assets/*：纯缓存优先（零冗余后台请求）+ 构建期注入阅读器核心预缓存清单
// - 严格保留独立缓存命名空间（如 stopless-ocr-v1 的 15MB 本地识字模型，版本升级绝不误删）

const SHELL_CACHE = 'stoplesslab-pwa-v7';
const ASSET_CACHE = 'stoplesslab-pwa-assets-v1';
const BUILD_ID = '__STOPLESS_BUILD_ID__';
const CORE_SHELL = [
  '/',
  '/index.html',
  '/reader.html',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/favicon.svg',
  '/avatar.svg',
  '/apple-touch-icon.png',
  '/icons/icon-48.png',
  '/icons/icon-128.png',
  '/icons/icon-192.png',
  '/icons/icon-256.png',
  '/icons/icon-512.png',
];
const READER_PRECACHE = /* __STOPLESS_READER_PRECACHE__ */ [];

const MAX_ASSET_CACHE_ENTRIES = 300;
const SHELL_REVALIDATE_COOLDOWN_MS = 15_000;

const inflightRevalidate = new Map();
const lastRevalidateAt = new Map();

function isValidShellHtml(shell, html) {
  if (typeof html !== 'string' || !html) return false;
  if (shell === '/reader.html') return html.includes('data-stopless-shell="reader"');
  return html.includes('data-stopless-shell="main"');
}

function extractHtmlAssetUrls(html) {
  const urls = new Set();
  const re = /(?:src|href)=["'](\/assets\/[^"'?#]+(?:\?[^"']*)?)["']/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (!m[1].endsWith('.wasm')) urls.add(m[1]);
  }
  return Array.from(urls);
}

async function ensureAssetCached(assetCache, assetUrl) {
  const existing = await assetCache.match(assetUrl);
  if (existing) return;
  const res = await fetch(assetUrl, { cache: 'no-cache' });
  if (!res || !res.ok || res.status !== 200) {
    throw new Error(`Asset precache failed: ${assetUrl} (${res ? res.status : 'no-response'})`);
  }
  await assetCache.put(assetUrl, res);
}

async function ensureAssetsCached(assetCache, urls) {
  await Promise.all(urls.map((u) => ensureAssetCached(assetCache, u)));
}

/**
 * 原子更新页面外壳：
 * 1. 拉取最新 HTML 并校验壳标记（防止公共 Wi-Fi 认证页或回退页污染缓存）；
 * 2. 先把新版 HTML 引用的全部 /assets/* 写入 ASSET_CACHE；
 * 3. 全部依赖就绪后才替换 SHELL_CACHE，绝不出现「新版 HTML + 缺失新 JS」的半更新状态。
 */
async function fetchAndCommitShell(shell, requestUrl) {
  const res = await fetch(requestUrl || shell, { cache: 'no-cache' });
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok || !contentType.includes('text/html')) {
    return { response: res, committed: false };
  }

  const html = await res.text();
  if (!isValidShellHtml(shell, html)) {
    return {
      response: new Response(html, {
        status: res.status,
        statusText: res.statusText,
        headers: { 'Content-Type': contentType || 'text/html; charset=utf-8' },
      }),
      committed: false,
    };
  }

  const assetCache = await caches.open(ASSET_CACHE);
  const assetUrls = extractHtmlAssetUrls(html);
  await ensureAssetsCached(assetCache, assetUrls);

  const shellCache = await caches.open(SHELL_CACHE);
  const existing = await shellCache.match(shell);
  const existingHtml = existing ? await existing.text().catch(() => '') : '';
  const headers = { 'Content-Type': 'text/html; charset=utf-8' };

  if (existingHtml !== html) {
    await shellCache.put(shell, new Response(html, { status: 200, headers }));
    if (shell === '/index.html') {
      await shellCache.put('/', new Response(html, { status: 200, headers }));
    }
  }

  return {
    response: new Response(html, { status: 200, headers }),
    committed: true,
  };
}

function revalidateShell(shell) {
  const now = Date.now();
  const prev = inflightRevalidate.get(shell);
  if (prev) return prev;
  const last = lastRevalidateAt.get(shell) || 0;
  if (now - last < SHELL_REVALIDATE_COOLDOWN_MS) return Promise.resolve();

  lastRevalidateAt.set(shell, now);
  const job = fetchAndCommitShell(shell, shell)
    .catch(() => {
      // 弱网 / 断网 / 认证劫持时保持旧缓存不动，等下次联网再静默重试
      lastRevalidateAt.delete(shell);
    })
    .finally(() => {
      inflightRevalidate.delete(shell);
    });
  inflightRevalidate.set(shell, job);
  return job;
}

async function trimAssetCache() {
  const assetCache = await caches.open(ASSET_CACHE);
  const keys = await assetCache.keys();
  if (keys.length <= MAX_ASSET_CACHE_ENTRIES) return;
  const protectedPaths = new Set(READER_PRECACHE);
  const excess = keys.length - MAX_ASSET_CACHE_ENTRIES;
  let removed = 0;
  for (const req of keys) {
    if (removed >= excess) break;
    const p = new URL(req.url).pathname;
    if (protectedPaths.has(p) || p.endsWith('.wasm')) continue;
    await assetCache.delete(req);
    removed++;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const [shellCache, assetCache] = await Promise.all([
        caches.open(SHELL_CACHE),
        caches.open(ASSET_CACHE),
      ]);

      // 1. 预缓存阅读器核心静态产物（已命中的带哈希文件零流量跳过）
      if (Array.isArray(READER_PRECACHE) && READER_PRECACHE.length > 0) {
        await Promise.allSettled(
          READER_PRECACHE.map((url) => ensureAssetCached(assetCache, url)),
        );
      }

      // 2. 原子写入双页面外壳（确保每个外壳所引用的 JS/CSS 已全部落盘）
      await Promise.allSettled([
        fetchAndCommitShell('/reader.html', '/reader.html'),
        fetchAndCommitShell('/index.html', '/index.html'),
      ]);

      // 3. 预缓存清单与图标等非 HTML 外壳资源
      const miscShell = CORE_SHELL.filter((u) => u !== '/' && u !== '/index.html' && u !== '/reader.html');
      await Promise.allSettled(
        miscShell.map(async (u) => {
          const res = await fetch(u, { cache: 'no-cache' });
          if (res && res.ok && res.status === 200) {
            await shellCache.put(u, res);
          }
        }),
      );

      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      // 仅清理本应用的旧 PWA 外壳缓存，绝不删除 stopless-ocr-v1 等独立功能缓存
      await Promise.all(
        keys
          .filter((k) => k.startsWith('stoplesslab-pwa-') && k !== SHELL_CACHE && k !== ASSET_CACHE)
          .map((k) => caches.delete(k)),
      );
      await trimAssetCache().catch(() => {});
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API、动态上传媒体、OCR 模型目录与开发期模块直连网络
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/uploads/') ||
    url.pathname.startsWith('/ocr/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/')
  ) {
    return;
  }

  // 页面导航：仅针对无后缀 SPA 路由或 /index.html、/reader.html；直接打开 .png / .ico / .webmanifest 等文件不劫持为首页
  const isHtmlNavigation =
    request.mode === 'navigate' &&
    (url.pathname === '/' ||
      url.pathname === '/index.html' ||
      url.pathname === '/reader.html' ||
      !/\.[a-z0-9]{1,12}$/i.test(url.pathname));

  if (isHtmlNavigation) {
    // 只认真实文件 /reader.html：其它路径（如 /reader）服务器会回退成首页，不能存进阅读器的位置
    const shell = url.pathname === '/reader.html' ? '/reader.html' : '/index.html';
    event.respondWith(
      (async () => {
        const shellCache = await caches.open(SHELL_CACHE);
        const cached = await shellCache.match(shell);
        if (cached) {
          event.waitUntil(revalidateShell(shell));
          return cached;
        }
        try {
          const { response } = await fetchAndCommitShell(shell, request.url);
          return response;
        } catch {
          return (
            (await shellCache.match(shell)) ||
            (await shellCache.match('/index.html')) ||
            (await shellCache.match('/')) ||
            Response.error()
          );
        }
      })(),
    );
    return;
  }

  // Vite 带内容哈希的静态产物（/assets/*）：纯缓存优先，命中即零网络请求
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const assetCache = await caches.open(ASSET_CACHE);
        const cached = await assetCache.match(request);
        if (cached) return cached;
        const res = await fetch(request);
        if (res && res.status === 200 && res.type === 'basic') {
          await assetCache.put(request, res.clone()).catch(() => {});
        }
        return res;
      })(),
    );
    return;
  }

  // 其它同源静态文件（图标 / manifest）：缓存优先 + 后台静默刷新
  event.respondWith(
    (async () => {
      const shellCache = await caches.open(SHELL_CACHE);
      const cached = await shellCache.match(request);
      const networkUpdate = fetch(request)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            return shellCache.put(request, res.clone()).then(() => res);
          }
          return res;
        })
        .catch(() => cached);
      if (cached) {
        event.waitUntil(networkUpdate);
        return cached;
      }
      return (await networkUpdate) || Response.error();
    })(),
  );
});

// 保留构建版本号引用，避免压缩/静态检查误报未使用
void BUILD_ID;
