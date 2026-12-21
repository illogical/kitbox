// Talk dev: the owner's hot-reload Talk at the Tailscale HTTPS origin. Tailscale serve forwards the origin
// to this loopback Vite server, which proxies /api and /events to the live Fastify service on its back
// port. Fastify still enforces the owner identity, host and origin on every API call and socket; the
// middleware below applies the same owner check to the page and source files. `vite build` ignores this.
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

const origin = new URL(process.env.KITBOX_HTTPS_PREVIEW_ORIGIN ?? '');
const owner = process.env.KITBOX_TAILSCALE_OWNER?.trim();
if (origin.protocol !== 'https:' || !origin.hostname.endsWith('.ts.net') || !owner) {
  throw new Error('Talk dev requires KITBOX_HTTPS_PREVIEW_ORIGIN and KITBOX_TAILSCALE_OWNER.');
}
const backend = `http://127.0.0.1:${process.env.KITBOX_WEB_BACKEND_PORT ?? '17119'}`;

const ownerOnly: Plugin = {
  name: 'kitbox-owner-only',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress ?? '');
      if (loopback && request.headers['tailscale-user-login'] === owner) return next();
      response.statusCode = 403;
      response.end('Forbidden identity');
    });
  },
};

export default defineConfig({
  plugins: [ownerOnly, react(), tailwind()],
  clearScreen: false,
  server: {
    host: '127.0.0.1',
    port: Number(process.env.KITBOX_WEB_PORT ?? 17117),
    strictPort: true,
    allowedHosts: [origin.hostname],
    hmr: { protocol: 'wss', host: origin.hostname, clientPort: 443 },
    headers: { 'Cache-Control': 'no-store', 'Permissions-Policy': 'microphone=(self), camera=()' },
    proxy: { '/api': { target: backend, changeOrigin: false }, '/events': { target: backend, changeOrigin: false, ws: true } },
  },
});
