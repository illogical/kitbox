import { isIPv4 } from 'node:net';
import { fileURLToPath } from 'node:url';
import { bridgeUrl, readPresence } from './presence.js';
import { createSimulation } from './simulation.js';

// Live mode requires the authenticated Hermes adapter and private proxy setup.
if (!process.argv.includes('--simulate')) {
  console.error('Live KitBox Web is unavailable: the authenticated Hermes adapter is pending.');
  process.exit(1);
}
const port = Number(process.env.KITBOX_WEB_PORT ?? 17117);
const lanPreview = process.argv.includes('--lan-preview');
const host = lanPreview ? process.env.KITBOX_LAN_PREVIEW_IP ?? '' : '127.0.0.1';
const privateAddress = isIPv4(host) && /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host);
if (lanPreview && (!privateAddress || !process.argv.includes('--assets'))) {
  console.error('LAN preview requires built fixture assets and KITBOX_LAN_PREVIEW_IP set to a private IPv4 address.');
  process.exit(1);
}
const httpsOrigin = process.env.KITBOX_HTTPS_PREVIEW_ORIGIN;
if (httpsOrigin) {
  const url = new URL(httpsOrigin);
  if (lanPreview || !process.argv.includes('--assets') || url.protocol !== 'https:' ||
      !url.hostname.endsWith('.ts.net') || url.origin !== httpsOrigin) {
    console.error('HTTPS preview requires loopback, built fixture assets and an exact Tailscale HTTPS origin.');
    process.exit(1);
  }
}
const origin = httpsOrigin ?? `http://${host}:${lanPreview ? port : process.env.KITBOX_CLIENT_PORT ?? port}`;
const assets = process.argv.includes('--assets')
  ? fileURLToPath(new URL('../../client/dist/', import.meta.url)) : undefined;
const bridge = process.env.KITBOX_PRESENCE_BRIDGE_URL;
const owner = process.env.KITBOX_TAILSCALE_OWNER;
if ((bridge || owner) && (!bridge || !owner?.trim() || !httpsOrigin || lanPreview || !assets)) {
  throw new Error('Live presence requires a bridge URL, owner login, and built loopback HTTPS preview.');
}
const url = bridge ? bridgeUrl(bridge) : undefined;
const localMeter = process.env.KITBOX_LOCAL_METER === '1';
if (localMeter && !url) throw new Error('Local meter requires the owner-only HTTPS preview.');
const livePresence = url && owner ? { owner, localMeter, read: (signal: AbortSignal) => readPresence(url, signal) } : undefined;
const app = await createSimulation({ origin, backendHost: `${host}:${port}`, assets, livePresence });
await app.listen({ host, port });
console.log(`KitBox Web ${livePresence ? "LIVE PRESENCE / VOICE SIMULATION" : "SIMULATION"} · ${origin}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void app.close(); });
}
