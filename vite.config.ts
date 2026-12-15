import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * 构建期向 dist/sw.js 注入轻量阅读器核心离线预缓存清单与构建版本哈希：
 * - 收集 reader.html 入口、CodeEditor、CompareView、hugeImage.worker 以及 CodeMirror 语言分包；
 * - 严格排除超大或非阅读器模块（ort-wasm / ocr.worker / three / motion / mermaid / elk / cytoscape / katex）；
 * - 每次构建自动刷新 BUILD_ID，触发浏览器后台静默更新并原子切换缓存。
 */
function stoplessPwaPrecachePlugin(): Plugin {
  let outDir = 'dist';
  let precacheAssets: string[] = [];

  const EXCLUDED_RE =
    /(?:^|\/)(?:ort-wasm|ocr\.worker|vendor-three|vendor-motion|mermaid|elk|cytoscape|katex|ProjectVaultTool|AdminModal|LiquidSculptureCanvas)|\.wasm$/i;

  return {
    name: 'stopless-pwa-precache',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      const chunksByFile = new Map<
        string,
        {
          fileName: string;
          isEntry: boolean;
          name: string;
          facadeModuleId: string | null;
          moduleIds: string[];
          imports: string[];
          dynamicImports: string[];
          viteMetadata?: { importedCss?: Set<string> };
        }
      >();

      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type === 'chunk') {
          chunksByFile.set(fileName, {
            fileName,
            isEntry: output.isEntry,
            name: output.name,
            facadeModuleId: output.facadeModuleId,
            moduleIds: output.moduleIds,
            imports: output.imports,
            dynamicImports: output.dynamicImports,
            viteMetadata: (output as unknown as { viteMetadata?: { importedCss?: Set<string> } }).viteMetadata,
          });
        }
      }

      const norm = (p: string | null) => (p ? p.replace(/\\/g, '/') : '');
      const seedFiles = new Set<string>();

      for (const chunk of chunksByFile.values()) {
        const facade = norm(chunk.facadeModuleId);
        const hasMod = (suffix: string) => chunk.moduleIds.some((m) => norm(m).endsWith(suffix));

        // 1. 阅读器入口 + CodeEditor + CompareView
        if (
          (chunk.isEntry && chunk.name === 'reader') ||
          facade.endsWith('/reader.html') ||
          facade.endsWith('/src/reader-main.tsx') ||
          facade.endsWith('/src/tools/reader/CodeEditor.tsx') ||
          facade.endsWith('/src/tools/reader/CompareView.tsx')
        ) {
          seedFiles.add(chunk.fileName);
        }

        // 2. CodeMirror 各语言高亮分包（仅追踪 languages.ts 的直接动态导入）
        if (hasMod('/src/tools/reader/languages.ts')) {
          for (const dyn of chunk.dynamicImports) {
            seedFiles.add(dyn);
          }
        }
      }

      const collected = new Set<string>();
      const visitedChunks = new Set<string>();

      const addAsset = (fileName: string) => {
        if (!fileName || EXCLUDED_RE.test(fileName)) return;
        collected.add(fileName.startsWith('/') ? fileName : `/${fileName}`);
      };

      const walkStatic = (fileName: string) => {
        if (visitedChunks.has(fileName) || EXCLUDED_RE.test(fileName)) return;
        visitedChunks.add(fileName);
        addAsset(fileName);

        const chunk = chunksByFile.get(fileName);
        if (!chunk) return;
        if (chunk.viteMetadata?.importedCss) {
          for (const cssFile of chunk.viteMetadata.importedCss) addAsset(cssFile);
        }
        for (const imp of chunk.imports) {
          walkStatic(imp);
        }
      };

      for (const seed of seedFiles) {
        walkStatic(seed);
      }

      // 3. 超大图解码 Worker（仅 ~5KB，保证离线秒开超大 BMP）
      for (const fileName of Object.keys(bundle)) {
        if (fileName.startsWith('assets/hugeImage.worker-') && fileName.endsWith('.js')) {
          addAsset(fileName);
        }
        // 4. 自带字体的拉丁子集（中文走系统字体），离线打开阅读器时字形保持一致
        if (/^assets\/(inter|jetbrains-mono)-latin-wght-normal-[\w-]+\.woff2$/.test(fileName)) {
          addAsset(fileName);
        }
      }

      precacheAssets = Array.from(collected).sort();
    },
    closeBundle() {
      const swPath = path.join(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;

      const readerHtml = fs.existsSync(path.join(outDir, 'reader.html'))
        ? fs.readFileSync(path.join(outDir, 'reader.html'), 'utf8')
        : '';
      const indexHtml = fs.existsSync(path.join(outDir, 'index.html'))
        ? fs.readFileSync(path.join(outDir, 'index.html'), 'utf8')
        : '';

      const buildId = crypto
        .createHash('sha256')
        .update(readerHtml)
        .update('\0')
        .update(indexHtml)
        .update('\0')
        .update(JSON.stringify(precacheAssets))
        .digest('hex')
        .slice(0, 12);

      let swCode = fs.readFileSync(swPath, 'utf8');
      swCode = swCode.replace("'__STOPLESS_BUILD_ID__'", JSON.stringify(buildId));
      swCode = swCode.replace(
        '/* __STOPLESS_READER_PRECACHE__ */ []',
        JSON.stringify(precacheAssets, null, 2),
      );
      fs.writeFileSync(swPath, swCode, 'utf8');
      console.log(`[stopless-pwa] Injected ${precacheAssets.length} reader precache assets (build ${buildId})`);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), stoplessPwaPrecachePlugin()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3080',
      '/uploads': 'http://127.0.0.1:3080',
    },
  },
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    rollupOptions: {
      // 两个页面：网站首页 + 轻量阅读器（系统默认打开方式直达）
      input: {
        main: 'index.html',
        reader: 'reader.html',
      },
      output: {
        // 按包路径分组（对象写法会把 React 的共享运行时塞进 vendor-motion，导致只用 React 的阅读器页面也被迫加载动画库）
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[/]node_modules[/](react|react-dom|scheduler)[/]/.test(id)) return 'vendor-react';
          if (/[/]node_modules[/](framer-motion|motion-dom|motion-utils)[/]/.test(id)) return 'vendor-motion';
          if (/[/]node_modules[/]three[/]/.test(id)) return 'vendor-three';
          return undefined;
        },
      },
    },
  },
});
