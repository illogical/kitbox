// Tells the owner's webhooks what Kit is doing. Who listens is only a URL and a token in a private file.
import {closeSync, constants, fstatSync, openSync, readFileSync} from 'node:fs';
import {isIPv4} from 'node:net';
import {isAbsolute} from 'node:path';
import {createWebhook} from './activity-webhook.mjs';

const home = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

function allowed(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  // Plain HTTP would show the token to anyone on the way, so it stays on the home network or tailnet.
  return !url.username && !url.password && !url.hash &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && isIPv4(url.hostname) && home.test(url.hostname)));
}

export function parseWebhooks(text) {
  let list;
  try { list = JSON.parse(text); } catch { throw Error('The webhooks file is not valid JSON'); }
  if (!Array.isArray(list) || !list.length || list.length > 8 || list.some(hook => !hook || typeof hook !== 'object' ||
      Object.keys(hook).some(key => !['name', 'urls', 'token'].includes(key)) ||
      typeof hook.name !== 'string' || !/^[A-Za-z0-9 _-]{1,30}$/.test(hook.name) ||
      typeof hook.token !== 'string' || !/^[\x21-\x7e]{16,256}$/.test(hook.token) ||
      !Array.isArray(hook.urls) || !hook.urls.length || hook.urls.length > 4 || !hook.urls.every(allowed)) ||
      new Set(list.map(hook => hook.name)).size !== list.length)
    throw Error('Each webhook needs a distinct name, a token of 16 or more characters, and urls that use https or a private IPv4 address');
  return list;
}

export function readWebhooks(path) {
  if (!isAbsolute(path)) throw Error('KITBOX_WEBHOOKS_FILE must be an absolute path');
  let file;
  try { file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch { throw Error('The webhooks file could not be opened'); }
  try {
    const stat = fstatSync(file);
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0 || stat.size > 16_384)
      throw Error('The webhooks file must be small, private and owned by the bridge user');
    return parseWebhooks(readFileSync(file, 'utf8'));
  } finally { closeSync(file); }
}

export function startWebhooks(observer, list, {log = console.log, ...options} = {}) {
  const hooks = list.map(({name, urls, token}) =>
    createWebhook({urls, token, source: 'kitbox', log: state => log(`Webhook ${name}: ${state}`), ...options}));
  const changed = () => {
    const activity = observer.activity();
    for (const hook of hooks) hook.report(activity);
  };
  observer.watch({changed, ended: result => { for (const hook of hooks) hook.finished(result); }});
  changed();
  return {stop() { for (const hook of hooks) hook.stop(); }};
}
