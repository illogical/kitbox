import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, readlink, rename, rmdir, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const web = fileURLToPath(new URL('../', import.meta.url));
const unit = 'kitbox-web-preview.service';
const assetsKey = 'KITBOX_WEB_ASSETS_DIR';
const systemctl = (...args) => execFileSync('systemctl', ['--user', ...args], { encoding: 'utf8', timeout: 20000 }).trim();

async function talkProcess() {
  const pid = Number(systemctl('show', unit, '-p', 'MainPID', '--value'));
  assert(pid > 0, 'Talk is not running.');
  const proc = `/proc/${pid}`;
  const args = (await readFile(join(proc, 'cmdline'), 'utf8')).split('\0');
  assert(args.includes('--live') && args.includes('--assets') &&
    resolve(await readlink(join(proc, 'cwd'))) === resolve(web), 'Talk is not running the live web service from this checkout.');
  const env = new Map((await readFile(join(proc, 'environ'), 'utf8')).split('\0')
    .filter(entry => entry.includes('=')).map(entry => {
      const equal = entry.indexOf('=');
      return [entry.slice(0, equal), entry.slice(equal + 1)];
    }));
  const origin = env.get('KITBOX_HTTPS_PREVIEW_ORIGIN');
  const owner = env.get('KITBOX_TAILSCALE_OWNER');
  const port = Number(env.get('KITBOX_WEB_PORT') ?? 17117);
  assert(origin?.startsWith('https://') && owner && Number.isInteger(port) && port > 0 && port <= 65535,
    'Talk is missing its private HTTPS configuration.');
  return { pid, assets: env.get(assetsKey), port, headers: { Host: new URL(origin).host, Origin: origin, 'Tailscale-User-Login': owner } };
}

async function snapshotFingerprint(root) {
  const hash = createHash('sha256');
  async function hashFiles(prefix = '') {
    const names = (await readdir(join(root, prefix))).sort();
    for (const name of names) {
      const path = prefix ? `${prefix}/${name}` : name;
      const entry = await lstat(join(root, path));
      if (entry.isDirectory()) await hashFiles(path);
      else {
        assert(entry.isFile(), 'Release snapshots must contain only regular files and directories.');
        const bytes = await readFile(join(root, path));
        hash.update(JSON.stringify([path, bytes.length])).update(bytes);
      }
    }
  }
  await hashFiles();
  return hash.digest('hex');
}

export async function stageSnapshot(dist, release, digest) {
  const candidate = join(release, 'client');
  await mkdir(release, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
  const releaseStat = await lstat(release);
  assert(releaseStat.isDirectory() && (releaseStat.mode & 0o777) === 0o700, 'Candidate release directory must be private and not a symlink.');
  const clientStat = await lstat(candidate).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (!clientStat) await cp(dist, candidate, { recursive: true, errorOnExist: true, force: false });
  assert((await lstat(candidate)).isDirectory() && await snapshotFingerprint(candidate) === digest, 'Staged files do not match the tested build.');
  return candidate;
}

function http(talk, path, headers = talk.headers) {
  return new Promise((resolve, reject) => {
    const request = get({ hostname: '127.0.0.1', port: talk.port, path, headers, signal: AbortSignal.timeout(5000) }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, type: response.headers['content-type'] ?? '', body: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    request.on('error', reject);
  });
}

function entryAssets(index) {
  const paths = [...index.toString().matchAll(/(?:src|href)="(\/assets\/[a-zA-Z0-9_.-]+\.(?:js|css))"/g)].map(match => match[1]);
  assert(paths.some(path => path.endsWith('.js')) && paths.some(path => path.endsWith('.css')), 'The build must reference a JS and CSS bundle.');
  return new Set(paths);
}

async function verify(talk, snapshot, WebSocket) {
  assert.equal(talk.assets, snapshot, 'Talk loaded an unexpected asset snapshot.');
  assert.equal((await http(talk, '/', { Host: talk.headers.Host })).status, 403, 'Owner gate did not deny anonymous access.');
  const index = await http(talk, '/');
  assert(index.status === 200 && /^text\/html\b/.test(index.type) &&
    index.body.equals(await readFile(join(snapshot, 'index.html'))), 'Talk did not serve the expected HTML.');
  for (const path of entryAssets(index.body)) {
    const asset = await http(talk, path);
    assert(asset.status === 200 && (path.endsWith('.js') ? /javascript/.test(asset.type) : /^text\/css\b/.test(asset.type)) &&
      asset.body.equals(await readFile(join(snapshot, path.slice(1)))), 'Talk did not serve the expected JS/CSS bytes and content type.');
  }
  assert.equal((await http(talk, '/assets/talk-release-verification-missing.js')).status, 404, 'Talk did not return 404 for an unknown asset.');
  await new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${talk.port}/events`, { headers: talk.headers, handshakeTimeout: 5000, maxPayload: 64 * 1024 });
    let live = false;
    let presence = false;
    const timeout = setTimeout(() => { reject(new Error('Live mode and available Hermes presence were not verified.')); socket.terminate(); }, 7000);
    const fail = () => { clearTimeout(timeout); reject(new Error('Talk control socket closed before verification.')); };
    socket.on('close', fail);
    socket.on('error', fail);
    socket.on('message', wire => {
      let event;
      try { event = JSON.parse(String(wire)); } catch { socket.terminate(); return fail(); }
      live ||= event?.type === 'live-mode' && event.enabled === true;
      presence ||= event?.type === 'presence' && event.presence?.source === 'hermes' && event.presence?.feed === 'available';
      if (live && presence) { clearTimeout(timeout); socket.close(); resolve(); }
    });
  });
}

export async function activateRelease({ select, restart, verify, restore }) {
  await select();
  try {
    await restart();
    await verify('candidate');
  } catch (failure) {
    try {
      await restore();
      await restart();
      await verify('previous');
    } catch (recoveryFailure) {
      throw new Error(`Deployment failed: ${failure.message} Rollback could not be verified: ${recoveryFailure.message}`);
    }
    throw new Error(`Deployment failed: ${failure.message} Previous release restored and verified.`);
  }
}

async function deploy(apply) {
  const base = join(homedir(), '.local/share/kitbox-web/releases');
  const config = join(homedir(), '.config/kitbox-web/preview.env');
  const dist = join(web, 'apps/client/dist');
  const current = await talkProcess();
  const previous = current.assets;
  assert(previous && basename(previous) === 'client' && dirname(dirname(previous)) === base &&
    /^live-[a-f0-9]{16}$/.test(basename(dirname(previous))), 'Current asset pointer is not a managed live Talk snapshot.');
  const configStat = await lstat(config);
  assert(configStat.isFile() && (configStat.mode & 0o777) === 0o600, 'The private preview configuration must be a regular mode-0600 file.');
  const original = await readFile(config, 'utf8');
  const lines = original.split('\n');
  const pointers = lines.filter(line => line.startsWith(`${assetsKey}=`));
  assert(pointers.length === 1 && pointers[0] === `${assetsKey}=${previous}`, 'The running and configured asset pointers do not match.');
  for (const path of entryAssets(await readFile(join(dist, 'index.html')))) {
    assert((await lstat(join(dist, path.slice(1)))).isFile(), 'The tested build references a missing or non-regular asset.');
  }
  const digest = await snapshotFingerprint(dist);
  const release = join(base, `live-${digest.slice(0, 16)}`);
  const require = createRequire(new URL('../apps/server/package.json', import.meta.url));
  const WebSocket = require('ws');
  await verify(current, previous, WebSocket);
  const previousId = basename(dirname(previous));
  const candidateId = basename(release);
  console.log(`Current: ${previousId}; candidate: ${candidateId}.`);
  if (!apply) return console.log('Dry run: current release verified; no files changed or services restarted.');
  if (await snapshotFingerprint(previous) === digest) return console.log('This client build is already live; no restart needed.');
  const candidate = await stageSnapshot(dist, release, digest);
  const backup = await mkdtemp(join(dirname(config), 'talk-release-backup-'));
  await writeFile(join(backup, 'preview.env'), original, { mode: 0o600, flag: 'wx' });
  assert(await readFile(join(backup, 'preview.env'), 'utf8') === original, 'Private configuration backup did not match.');
  const updated = lines.map(line => line === pointers[0] ? `${assetsKey}=${candidate}` : line).join('\n');
  async function update(expected, value) {
    const staged = join(backup, 'next.env');
    await writeFile(staged, value, { mode: 0o600, flag: 'wx' });
    assert(await readFile(config, 'utf8') === expected, 'Preview configuration changed during deployment; inspect it before retrying.');
    await rename(staged, config);
  }
  console.log(`Private backup: ${basename(backup)}; rollback snapshot: ${previousId}.`);
  await activateRelease({
    select: () => update(original, updated),
    restore: () => update(updated, original),
    restart: () => systemctl('restart', unit),
    verify: async selected => {
      const selectedPath = selected === 'candidate' ? candidate : previous;
      for (let attempt = 0; ; attempt++) {
        try {
          const process = await talkProcess();
          assert.notEqual(process.pid, current.pid, 'Talk did not restart.');
          await verify(process, selectedPath, WebSocket);
          break;
        } catch (error) {
          if (attempt >= 2) throw error;
          await delay(500);
        }
      }
    },
  });
  console.log(`Published and verified ${candidateId}. No call started.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, apply: { type: 'boolean' } } });
    assert(!(values.apply && values['dry-run']), 'Choose either --dry-run or --apply.');
    if (values.apply) {
      const lock = join(homedir(), '.config/kitbox-web/talk-release.lock');
      await mkdir(lock, { mode: 0o700 });
      try { await deploy(true); } finally { await rmdir(lock); }
    } else await deploy(false);
  } catch (error) {
    console.error(`Talk deployment: ${error.message}`);
    process.exitCode = 1;
  }
}
