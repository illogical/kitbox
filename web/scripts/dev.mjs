import { spawn } from 'node:child_process';

const children = ['@kitbox/server', '@kitbox/client'].map(name =>
  spawn('pnpm', ['--filter', name, 'dev'], { stdio: 'inherit', env: { ...process.env, KITBOX_CLIENT_PORT: process.env.KITBOX_CLIENT_PORT ?? '5173' } }));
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
