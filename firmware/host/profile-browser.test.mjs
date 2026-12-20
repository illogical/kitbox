import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';

const origin = 'http://127.0.0.1:18405/';
const activity = 'document.querySelector("#activity-status")?.textContent';
const mode = 'document.querySelector("#mode")?.textContent';
const button = 'document.querySelector("#glass").getContext("2d").getImageData(300,405,100,50).data.reduce((a,b)=>a+b,0)';
const tap = 'document.querySelector("#glass").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter"}))';

async function waitFor(fn) {
  for (let i = 0; i < 80; i++) {
    if (await fn()) return;
    await delay(100);
  }
  throw Error('Timed out waiting for isolated browser fixture');
}

test('real profile Live recovers in both renderers; Replay advances its own local cards', {timeout: 45_000}, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'kitbox-browser-'));
  const simulator = spawn('python3', ['-Bu', 'integrations/hermes/profile_simulator.py'],
    {stdio: ['pipe', 'pipe', 'inherit']});
  let simulatorOutput = '';
  simulator.stdout.setEncoding('utf8');
  simulator.stdout.on('data', data => simulatorOutput += data);
  const browser = spawn(process.env.CHROMIUM || 'chromium', [
    '--headless=new', '--no-first-run', '--disable-background-networking', '--disable-dev-shm-usage',
    '--remote-debugging-pipe', `--user-data-dir=${dir}`, 'about:blank',
  ], {stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe']});
  const exits = [once(simulator, 'close'), once(browser, 'close')];
  t.after(async () => {
    if (simulator.exitCode === null) simulator.stdin.end('q\n');
    if (browser.exitCode === null) browser.kill();
    await Promise.allSettled(exits);
    rmSync(dir, {recursive: true});
  });
  let tail = '', id = 0;
  const callbacks = new Map();
  browser.stdio[4].setEncoding('utf8');
  browser.stdio[4].on('data', data => {
    tail += data;
    for (let end; (end = tail.indexOf('\0')) >= 0;) {
      const message = JSON.parse(tail.slice(0, end));
      tail = tail.slice(end + 1);
      callbacks.get(message.id)?.(message);
      callbacks.delete(message.id);
    }
  });
  function cdp(method, params = {}, sessionId) {
    const key = ++id;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error(`${method} timed out`)), 4000);
      callbacks.set(key, message => {
        clearTimeout(timeout);
        if (message.error) reject(Error(message.error.message));
        else resolve(message.result);
      });
      browser.stdio[3].write(JSON.stringify({id: key, method, params, sessionId}) + '\0');
    });
  }
  async function page(hash, label) {
    const {targetId} = await cdp('Target.createTarget', {url: 'about:blank'});
    const {sessionId} = await cdp('Target.attachToTarget', {targetId, flatten: true});
    const call = (method, params) => cdp(method, params, sessionId);
    const evaluate = async expression => (await call('Runtime.evaluate', {expression, returnByValue: true})).result.value;
    await call('Page.navigate', {url: origin + hash});
    await waitFor(async () => label.test(await evaluate('document.querySelector("#glass")?.dataset.renderer')));
    return {evaluate, foreground: () => call('Page.bringToFront'),
      reload: () => call('Page.reload', {ignoreCache: true}),
      count: n => waitFor(async () => new RegExp(`\\b${n} observed active`).test(await evaluate(activity)))};
  }
  await waitFor(async () => {
    if (simulator.exitCode !== null) throw Error('Isolated simulator failed to start');
    return simulatorOutput.includes(`Isolated simulator: ${origin}\n`);
  });
  const pages = [await page('', /^WEBASSEMBLY$/), await page('#compat', /COMPAT/)];
  await Promise.all(pages.map(page => page.count(0)));
  simulator.stdin.write('a\nb\n');
  await Promise.all(pages.map(page => page.count(2)));
  simulator.stdin.write('f\n');
  await Promise.all(pages.map(page => page.count(1)));
  simulator.stdin.write('r\n');
  await waitFor(() => simulatorOutput.includes('Bridge restarted; tracker retained.'));
  await Promise.all(pages.map(page => page.reload()));
  await Promise.all(pages.map(page => page.count(1)));
  for (const {evaluate, foreground} of pages) {
    await foreground();
    await waitFor(() => evaluate('!document.hidden'));
    assert.equal(await evaluate(mode), 'Simulated Live · Hermes connected');
    assert.doesNotMatch(await evaluate('document.querySelector("#connection-status").textContent'), /Tracking limited|Limited coverage/);
    await evaluate('document.querySelector("#replay").click()');
    assert.match(await evaluate(mode), /Simulated/);
    const idle = await evaluate(button);
    await delay(10_000);
    await waitFor(async () => await evaluate(button) !== idle);
    await evaluate(tap);
    assert.notEqual(await evaluate(button), idle);
    await evaluate(tap);
    assert.equal(await evaluate(button), idle);
  }
});
