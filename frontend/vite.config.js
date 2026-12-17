import { defineConfig } from 'vite';

// VITE_BASE lets the static demo live under a sub-path (GitHub Pages: /<repo>/)
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET || 'http://localhost:3000',
        changeOrigin: false,
      },
    },
  },
  build: { target: 'es2020' },
});
