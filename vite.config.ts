import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
