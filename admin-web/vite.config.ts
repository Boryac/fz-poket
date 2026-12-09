import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const adminProxyTarget = process.env.ADMIN_PROXY_TARGET || 'http://127.0.0.1:8095'

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: adminProxyTarget,
        changeOrigin: true,
      },
    },
  },
})
