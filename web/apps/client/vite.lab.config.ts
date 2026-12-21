// Status lab: a dev-only page of synthetic dashboard concepts. It has no backend and no proxy, so
// it can never reach the live Talk service. `vite build` uses vite.config.ts and index.html only.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwind()],
  server: {
    host: '127.0.0.1',
    port: 17118,
    strictPort: true,
    open: false,
    headers: { 'Permissions-Policy': 'microphone=(), camera=()' },
  },
});
