import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

const backend = `http://127.0.0.1:${process.env.KITBOX_WEB_PORT ?? '17117'}`;
export default defineConfig({
  plugins: [react(), tailwind()],
  server: {
    host: '127.0.0.1',
    port: Number(process.env.KITBOX_CLIENT_PORT ?? 5173),
    strictPort: true,
    headers: { 'Permissions-Policy': 'microphone=(), camera=()' },
    proxy: { '/api': { target: backend, changeOrigin: false }, '/events': { target: backend, changeOrigin: false, ws: true } },
  },
});
