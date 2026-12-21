// Talk dev: runs the live Talk service with hot reload, for kitbox-web-preview.service via the
// deploy/talk-dev.conf drop-in. Vite (client HMR) takes KITBOX_WEB_PORT, which Tailscale serve forwards;
// Fastify restarts on server edits from a loopback back port; the shared package rebuilds on save.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('../', import.meta.url));
const front = process.env.KITBOX_WEB_PORT ?? '17117';
const back = process.env.KITBOX_WEB_BACKEND_PORT ?? '17119';
if (front === back) throw new Error('Talk dev needs distinct front and back ports.');
const bin = name => `${web}node_modules/.bin/${name}`;
const run = (cmd, args, cwd, env = {}) => spawn(cmd, args, { cwd: `${web}${cwd}`, stdio: 'inherit', env: { ...process.env, ...env } });

const children = [
  run(bin('tsc'), ['-w', '--preserveWatchOutput', '-p', 'tsconfig.json'], 'packages/shared'),
  run(`${web}apps/server/node_modules/.bin/tsx`, ['watch', '--clear-screen=false', 'src/index.ts', '--live', '--dev-client'], 'apps/server', { KITBOX_WEB_PORT: back }),
  run(`${web}apps/client/node_modules/.bin/vite`, ['--config', 'vite.talk-dev.config.ts'], 'apps/client',
    { KITBOX_WEB_PORT: front, KITBOX_WEB_BACKEND_PORT: back }),
];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
}
for (const child of children) {
  child.on('exit', code => stop(code ?? 1));
  child.on('error', () => stop(1));
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
