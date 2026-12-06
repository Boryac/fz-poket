import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // 相对基址：生产由 edge 挂在 /caizong/；开发用 Vite 5174，API 代理到主程序 edge。
  base: './',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5174,
    strictPort: true,
    // 开发态只起前端：菜总自己的接口 /api/* 交给 edge 的 /caizong/api/*；
    // 主程序接口（如 /api/v1/fragments/exchange）直连 edge 根。
    // 字体与主程序共用 /fonts/（产物在 web/public/fonts，见 scripts/build-fonts.mjs）。
    proxy: {
      '/fonts': 'http://127.0.0.1:8080',
      '/api': {
        target: 'http://127.0.0.1:8080',
        rewrite: (path) => (path.startsWith('/api/v1/') ? path : `/caizong${path}`),
      },
    },
  },
  preview: { host: '0.0.0.0', port: 4174, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        // 第三方库单独成 chunk：应用代码发版时它的哈希不变，回访用户直接走缓存。
        manualChunks(id) {
          return /node_modules[\\/](react|react-dom|scheduler|zustand)[\\/]/.test(id) ? 'vendor' : undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
