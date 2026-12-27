import { isIPv4 } from 'node:net';
import { fileURLToPath } from 'node:url';
import { bridgeUrl, readPresence } from './presence.js';
import { createHermesVoice, readDeploymentToken } from './hermes.js';
import { realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { createSimulation } from './simulation.js';
import { serviceTranscriber } from './dictation.js';
import { mkdtemp } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const simulate = process.argv.includes('--simulate');
const live = process.argv.includes('--live');
if (simulate === live) throw new Error('Select exactly one mode: --simulate or --live.');
const port = Number(process.env.KITBOX_WEB_PORT ?? 17117);
const lanPreview = process.argv.includes('--lan-preview');
// --dev-client: the owner's hot-reload Vite server on loopback serves the client and proxies /api and
// /events here, so this process serves no files. It stands in for --assets in the HTTPS checks below.
const devClient = process.argv.includes('--dev-client');
if (devClient && (lanPreview || process.argv.includes('--assets'))) throw new Error('--dev-client excludes --assets and --lan-preview.');
const served = devClient || process.argv.includes('--assets');
const host = lanPreview ? process.env.KITBOX_LAN_PREVIEW_IP ?? '' : '127.0.0.1';
const privateAddress = isIPv4(host) && /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host);
if (lanPreview && (!simulate || !privateAddress || !process.argv.includes('--assets'))) {
  console.error('LAN preview requires built fixture assets and KITBOX_LAN_PREVIEW_IP set to a private IPv4 address.');
  process.exit(1);
}
const httpsOrigin = process.env.KITBOX_HTTPS_PREVIEW_ORIGIN;
if (httpsOrigin) {
  const url = new URL(httpsOrigin);
  if (lanPreview || !served || url.protocol !== 'https:' ||
      !url.hostname.endsWith('.ts.net') || url.origin !== httpsOrigin) {
    console.error('HTTPS preview requires loopback, built fixture assets and an exact Tailscale HTTPS origin.');
    process.exit(1);
  }
}
const origin = httpsOrigin ?? `http://${host}:${lanPreview ? port : process.env.KITBOX_CLIENT_PORT ?? port}`;
const publishedAssets = process.env.KITBOX_WEB_ASSETS_DIR;
if (publishedAssets && !devClient && (!isAbsolute(publishedAssets) || !process.argv.includes('--assets'))) {
  throw new Error('Published assets require an absolute directory and --assets.');
}
const assets = process.argv.includes('--assets')
  ? publishedAssets ? await realpath(publishedAssets) : fileURLToPath(new URL('../../client/dist/', import.meta.url))
  : undefined;
const bridge = process.env.KITBOX_PRESENCE_BRIDGE_URL;
const owner = process.env.KITBOX_TAILSCALE_OWNER;
if ((bridge || owner) && (!bridge || !owner?.trim() || !httpsOrigin || lanPreview || !served)) {
  throw new Error('Live presence requires a bridge URL, owner login, and built loopback HTTPS preview.');
}
const url = bridge ? bridgeUrl(bridge) : undefined;
const localMeter = process.env.KITBOX_LOCAL_METER === '1';
if (localMeter && !url) throw new Error('Local meter requires the owner-only HTTPS preview.');
const livePresence = url && owner ? { owner, localMeter, read: (signal: AbortSignal) => readPresence(url, signal) } : undefined;
let liveVoice;
if (live) {
  if (!livePresence || !httpsOrigin || !served || lanPreview) throw new Error('Live voice requires the owner-only HTTPS service.');
  const profileHome = await realpath(process.env.KITBOX_HERMES_PROFILE_HOME ?? '');
  liveVoice = createHermesVoice({
    origin: process.env.KITBOX_HERMES_ORIGIN ?? '',
    port: Number(process.env.KITBOX_HERMES_PORT ?? 9120),
    profile: process.env.KITBOX_HERMES_PROFILE ?? '',
    profileHome,
    token: await readDeploymentToken(process.env.KITBOX_HERMES_TOKEN_FILE ?? ''),
  });
}
// The Status page's session feed reads Kit's Hermes session database, read-only, beside live presence.
const hermesHome = livePresence && process.env.KITBOX_HERMES_PROFILE_HOME ? await realpath(process.env.KITBOX_HERMES_PROFILE_HOME) : undefined;
const hermesState = hermesHome && process.env.KITBOX_HERMES_SESSION_FEED !== '0' ? `${hermesHome}/state.db` : undefined;
// Dictation: the owner's service keeps audio in a private folder. Simulation keeps it in a temporary one and
// answers with fixture words, unless a transcription address is given.
const transcriberUrl = process.env.KITBOX_TRANSCRIBE_URL ?? (livePresence ? 'http://127.0.0.1:17121' : undefined);
const dictation = lanPreview ? undefined : {
  directory: process.env.KITBOX_DICTATION_DIR ?? (livePresence ? join(homedir(), '.local/state/kitbox-dictation') : await mkdtemp(join(tmpdir(), 'kitbox-dictation-'))),
  transcribe: transcriberUrl ? serviceTranscriber(transcriberUrl) : async () => ({ text: 'Fixture words for agent vault and the lm api.', model: 'fixture' }),
};
const app = await createSimulation({ origin, backendHost: `${host}:${port}`, assets, livePresence, liveVoice, hermesState, dictation });
await app.listen({ host, port });
console.log(`KitBox Web ${liveVoice ? "LIVE VOICE" : livePresence ? "LIVE PRESENCE / VOICE SIMULATION" : "SIMULATION"} · ${origin}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void app.close(); });
}
