import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Dev 页面默认通过边缘服务代理瓦片；没有 edge 时可显式设置 VITE_TILE_URL。
    proxy: {
      '/tiles': 'http://127.0.0.1:8080',
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          // three/@react-three 仅在未启用的 PackScene 中引用；不再强制打进包，
          // 开包首屏走 SVG 撕包，避免为未使用的 3D 展示层下载 three。
          motion: ['framer-motion'],
          maps: ['leaflet'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx'],
  },
});
