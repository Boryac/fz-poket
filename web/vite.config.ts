import { existsSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

const fontManifest = fileURLToPath(new URL('./public/fonts/manifest.json', import.meta.url));

/** 首屏两片字体的 preload：文件名带内容哈希，构建时从字体清单读取（见 scripts/build-fonts.mjs）。 */
function preloadFonts(): Plugin {
  return {
    name: 'fz-preload-fonts',
    transformIndexHtml() {
      if (!existsSync(fontManifest)) return [];
      const items = JSON.parse(readFileSync(fontManifest, 'utf8')) as { file: string; preload?: boolean }[];
      return items
        .filter((item) => item.preload)
        .map((item) => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/fonts/${item.file}`, crossorigin: true },
          injectTo: 'head-prepend' as const,
        }));
    },
  };
}

/**
 * 默认落地路由是 /play/map：把地图页 chunk 及其静态依赖提前声明为 modulepreload，
 * 省掉「入口执行 → 发起 lazy import → 再取依赖」这一轮往返，瓦片（LCP 元素）更早开始加载。
 */
function preloadLandingRoute(): Plugin {
  return {
    name: 'fz-preload-landing-route',
    apply: 'build',
    transformIndexHtml(_html, ctx) {
      if (!ctx.bundle) return [];
      // 输出配置为数组时会有多份 bundle；这里只取 modulepreload 用到的字段。
      const items = (Array.isArray(ctx.bundle) ? ctx.bundle.flat() : Object.values(ctx.bundle)) as {
        type: string; fileName: string; name: string; isEntry?: boolean; imports: string[];
      }[];
      const chunks = items.filter((item) => item.type === 'chunk');
      const entry = chunks.find((c) => c.isEntry);
      const landing = chunks.find((c) => c.name === 'MapPage');
      if (!entry || !landing) return [];
      const already = new Set([entry.fileName, ...entry.imports]);
      const files = [landing.fileName, ...landing.imports].filter((f) => !already.has(f) && f.endsWith('.js'));
      return files.map((file) => ({
        tag: 'link',
          attrs: { rel: 'modulepreload', href: `/${file}`, crossorigin: true },
        injectTo: 'head-prepend' as const,
      }));
    },
  };
}

// 第三方库单独成 chunk：应用代码发版时这些文件的哈希不变，回访用户直接走缓存。
const VENDOR = /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|zustand)[\\/]/;
const MOTION = /node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/;
const LEAFLET = /node_modules[\\/]leaflet[\\/]/;
// 灯箱 3D 运行时只在 /play/hub 首次进入时按需加载，绝不进入口 chunk（非 3D 路由零加载）。
const DIORAMA3D = /node_modules[\\/](three|three-stdlib|@react-three[\\/](fiber|drei)|its-fine|react-reconciler|suspend-react|maath)[\\/]/;
// 后处理（Bloom/Vignette）只在高画质按需加载；Medium（手机默认）不下载。
const POSTFX = /node_modules[\\/](@react-three[\\/]postprocessing|postprocessing)[\\/]/;

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadFonts(), preloadLandingRoute()],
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
        // three/@react-three 仅在未启用的 PackScene 中引用；不再强制打进包，
        // 开包首屏走 SVG 撕包，避免为未使用的 3D 展示层下载 three。
        manualChunks(id) {
          if (MOTION.test(id)) return 'motion';
          if (LEAFLET.test(id)) return 'maps';
          if (POSTFX.test(id)) return 'postfx';
          if (DIORAMA3D.test(id)) return 'diorama3d';
          if (VENDOR.test(id)) return 'vendor';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx'],
  },
});
