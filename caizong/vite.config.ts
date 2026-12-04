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
    // 开发态只起前端：/api/* 交给同机的 edge（/caizong/api/*），身份仍是主程序 fz_session。
    proxy: { '/api': 'http://127.0.0.1:8080/caizong' },
  },
  preview: { host: '0.0.0.0', port: 4174, strictPort: true },
  build: { target: 'es2022', sourcemap: false },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
