import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

declare global {
  interface Window { fixtureMediaRequests: { count: number }; wakeRequests: { taken: number; released: number } }
}

const themes = ['bento', 'observatory', 'flight-log', 'swimlanes', 'workbench'] as const;
const themeNames = { bento: 'Bento', observatory: 'Observatory', 'flight-log': 'Flight log', swimlanes: 'Swimlanes', workbench: 'Workbench' };
// A representative moment of each scenario, at the richest tier the fixtures carry.
const scenarios = { tour: 30, parallel: 36, attention: 20, failure: 30, interrupt: 25, stale: 20, quiet: 10 } as const;
// The plan's size matrix. The owner's primary screens are the 13″ MacBook Air (1470×956 full screen,
// about 1470×834 in a browser window) and the 11″ iPad Air M4 in landscape (1180×820 standalone,
// 1180×750 in a Safari tab). 590×410 at 2× stands in for an 1180×820 window at 200% zoom.
const matrix = [[1470, 956], [1470, 834], [1180, 820], [1180, 750], [1376, 1032], [1728, 1000], [1000, 700], [820, 1180], [393, 852], [899, 900], [900, 900], [590, 410]] as const;
const noPageScroll = new Set(['1470x956', '1470x834', '1180x820', '1180x750', '1376x1032', '1728x1000']);
const shots = process.env.STATUS_SHOTS;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const requests = { count: 0 };
    Object.defineProperty(window, 'fixtureMediaRequests', { value: requests });
    if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: () => {
      requests.count++;
      throw new Error('Unexpected microphone request');
    } });
    // A stand-in Wake Lock, so the toggle can be checked the same way in every browser.
    const wake = { taken: 0, released: 0 };
    Object.defineProperty(window, 'wakeRequests', { value: wake });
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
      wake.taken++;
      const target = new EventTarget();
      const sentinel = Object.assign(target, { released: false, type: 'screen', release: async () => {
        if (sentinel.released) return;
        sentinel.released = true;
        wake.released++;
        target.dispatchEvent(new Event('release'));
      } });
      return sentinel;
    } } });
  });
});

test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => window.fixtureMediaRequests.count)).toBe(0);
});

async function openFixture(page: Page, theme: string, scenario: string, at: number, tier = 2) {
  await page.goto(`/status?theme=${theme}&scenario=${scenario}&at=${at}&tier=${tier}`);
  await expect(page.locator('.sim-chip')).toHaveText('Simulated data');
  await expect(page.locator(`.status-body .theme`)).toBeVisible();
}

async function layout(page: Page) {
  return page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('.status-body')!;
    return {
      pageWidth: document.documentElement.scrollWidth, pageHeight: document.documentElement.scrollHeight,
      innerWidth, innerHeight,
      bodyWidth: body.scrollWidth, bodyClient: body.clientWidth, bodyHeight: body.scrollHeight, bodyClientHeight: body.clientHeight,
      text: document.body.innerText,
    };
  });
}

test('every theme fits every scenario across the size matrix, without coverage wording or the microphone', async ({ page }) => {
  test.setTimeout(600_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [width, height] of matrix) {
    await page.setViewportSize({ width, height });
    for (const theme of themes) for (const [scenario, at] of Object.entries(scenarios)) {
      await openFixture(page, theme, scenario, at);
      const label = `${theme} · ${scenario} at ${width}x${height}`;
      const box = await layout(page);
      expect(box.pageWidth, `${label}: no horizontal page scroll`).toBeLessThanOrEqual(box.innerWidth);
      expect(box.bodyWidth, `${label}: no horizontal scroll inside the theme`).toBeLessThanOrEqual(box.bodyClient);
      if (noPageScroll.has(`${width}x${height}`)) {
        expect(box.pageHeight, `${label}: no page scroll`).toBeLessThanOrEqual(box.innerHeight);
        expect(box.bodyHeight, `${label}: no scroll inside the theme`).toBeLessThanOrEqual(box.bodyClientHeight + 1);
      }
      expect(box.text, label).not.toMatch(/coverage|limited/i);
      expect(box.text, label).not.toMatch(/needs (bridge|hermes|viewer)/i);
      await expect(page.getByRole('link', { name: 'Talk' }), label).toBeInViewport();
      await expect(page.getByRole('button', { name: 'Settings', exact: true }), label).toBeInViewport();
      if (shots && (scenario === 'tour' || (scenario === 'quiet' && width === 1180 && height === 820))) {
        await page.screenshot({ path: `${shots}/${test.info().project.name}-${theme}-${scenario}-${width}x${height}.png` });
      }
    }
  }
});

test('modules without data are hidden at every tier, never explained', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 750 });
  for (const theme of themes) for (const tier of [0, 1, 2]) {
    await openFixture(page, theme, 'tour', 30, tier);
    const label = `${theme} at tier ${tier}`;
    const box = await layout(page);
    expect(box.text, label).not.toMatch(/coverage|limited|needs (bridge|hermes|viewer)/i);
    expect(box.bodyHeight, `${label}: no scroll`).toBeLessThanOrEqual(box.bodyClientHeight + 1);
    await expect(page.locator('.theme'), label).toHaveAttribute('data-detail', String(tier));
    // Running chats and helpers come only from the owner channel (tier 2).
    await expect(page.getByText('Survey Hermes gateway RPC methods').first(), label)[tier === 2 ? 'toBeVisible' : 'toBeHidden']();
    await expect(page.getByText('Sketch five dashboard layouts').first(), label)[tier === 2 ? 'toBeVisible' : 'toBeHidden']();
    // Sources (Hermes Web, Discord, Cron, Talk) also come from the owner channel only.
    const sources = page.locator('.status-body').getByText(/^(Hermes Web|Discord|Cron|Talk)$/);
    if (tier === 2) await expect(sources.first(), label).toBeVisible();
    else await expect(sources, label).toHaveCount(0);
    if (shots && tier < 2) await page.screenshot({ path: `${shots}/${test.info().project.name}-${theme}-tier${tier}-1180x750.png` });
  }
});

test('the headline follows the shared rules in every theme', async ({ page }) => {
  for (const theme of themes) {
    const word = page.locator('.status-body .state-word').first();
    await openFixture(page, theme, 'attention', 20);
    await expect(word).toContainText('Needs you');
    await openFixture(page, theme, 'tour', 46);
    await expect(word).toHaveAttribute('data-h', 'finished');
    await expect(word).toContainText('Reply ready');
    await openFixture(page, theme, 'tour', 66);
    await expect(word).toHaveAttribute('data-h', 'standing_by');
    await openFixture(page, theme, 'stale', 20);
    await expect(word).toHaveText('Presence unavailable');
    await openFixture(page, theme, 'failure', 30);
    await expect(word).toHaveText('Failed');
    await openFixture(page, theme, 'interrupt', 25);
    await expect(word).toHaveText('Interrupted');
  }
});

test('live mode shows presence only, keeps unknown apart from idle and never asks for fixtures', async ({ page }) => {
  const fixtures: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/status/fixture')) fixtures.push(request.url()); });
  const presence = { source: 'hermes', feed: 'available', state: 'working', connection: 'all', tracking: 'limited', active: 2 };
  let send!: (snapshot: Record<string, unknown>) => void;
  let timer: ReturnType<typeof setInterval> | undefined;
  let opened = 0;
  await page.routeWebSocket('**/events', socket => {
    opened++;
    let current: Record<string, unknown> = presence;
    send = snapshot => { current = snapshot; socket.send(JSON.stringify({ type: 'presence', presence: snapshot })); };
    send(presence);
    clearInterval(timer);
    timer = setInterval(() => socket.send(JSON.stringify({ type: 'presence', presence: current })), 1000);
  });
  await page.setViewportSize({ width: 1180, height: 820 });
  for (const theme of themes) {
    const before = opened;
    await page.goto(`/status?theme=${theme}&scenario=tour`);
    await expect.poll(() => opened).toBeGreaterThan(before);
    send(presence);
    const word = page.locator('.status-body .state-word').first();
    await expect(word).toContainText('Working');
    await expect(page.locator('.status-body')).toContainText('2 turns active');
    await expect(page.locator('.theme')).toHaveAttribute('data-detail', '0');
    await expect(page.locator('.sim-chip')).toHaveCount(0);
    const box = await layout(page);
    expect(box.text, theme).not.toMatch(/coverage|limited/i);
    expect(box.bodyHeight, theme).toBeLessThanOrEqual(box.bodyClientHeight + 1);
    if (shots) await page.screenshot({ path: `${shots}/${test.info().project.name}-${theme}-live-working-1180x820.png` });
    send({ ...presence, state: 'quiet', active: 0 });
    await expect(word).toHaveText('Standing by');
    send({ ...presence, state: 'unknown', connection: 'none', feed: 'unavailable', active: 0 });
    await expect(word).toHaveText('Presence unavailable');
    await expect(page.locator('.status-body')).toContainText('reconnecting');
  }
  clearInterval(timer);
  expect(fixtures).toEqual([]);
});

test('the Hermes session feed shows a Discord turn’s steps, title and helpers in every theme', async ({ page }) => {
  const presence = { source: 'hermes', feed: 'available', state: 'working', connection: 'all', tracking: 'limited', active: 1 };
  let timer: ReturnType<typeof setInterval> | undefined;
  await page.routeWebSocket('**/events', socket => {
    const post = () => {
      const now = Date.now();
      socket.send(JSON.stringify({ type: 'presence', presence }));
      socket.send(JSON.stringify({ type: 'hermes-status', now, history: [
        { startedAt: now - 900_000, endedAt: now - 840_000, outcome: 'finished', steps: 4, categories: { file: 2, run: 2 }, source: 'discord', title: 'Morning check' },
      ], runs: [{
        id: 'h1', source: 'discord', title: 'Dashboard demo', model: 'gpt-5.5', startedAt: now - 9000,
        steps: [
          { id: 's1', category: 'file', label: 'Read ~/dev/kitbox-demo/notes.txt', status: 'done', startedAt: now - 8000, endedAt: now - 7900 },
          { id: 's2', category: 'run', label: 'Run sleep 14', status: 'running', startedAt: now - 4000 },
        ],
        helpers: [{ id: 'h2', goal: 'Demo helper A', status: 'running', startedAt: now - 3000 }],
      }] }));
    };
    post();
    clearInterval(timer);
    timer = setInterval(post, 1000);
  });
  for (const [width, height] of [[1470, 956], [1180, 820]] as const) {
    await page.setViewportSize({ width, height });
    for (const theme of themes) {
      await page.goto(`/status?theme=${theme}&scenario=tour`);
      const label = `${theme} at ${width}x${height}`;
      const body = page.locator('.status-body');
      await expect(page.locator('.theme'), label).toHaveAttribute('data-detail', '2');
      await expect(body.getByText('Run sleep 14').filter({ visible: true }).first(), label).toBeVisible();
      await expect(body.getByText('Dashboard demo').filter({ visible: true }).first(), label).toBeVisible();
      const box = await layout(page);
      expect(box.text, label).not.toMatch(/coverage|limited/i);
      expect(box.bodyHeight, `${label}: no scroll`).toBeLessThanOrEqual(box.bodyClientHeight + 1);
      await expect(page.locator('.sim-chip'), label).toHaveCount(0);
      if (shots) await page.screenshot({ path: `${shots}/${test.info().project.name}-${theme}-feed-${width}x${height}.png` });
    }
  }
  clearInterval(timer);
});

test('presence alone still fills the screen with what the page saw, in every theme', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [width, height] of [[1470, 956], [1180, 820]] as const) {
    await page.setViewportSize({ width, height });
    for (const theme of themes) {
      await openFixture(page, theme, 'parallel', 30, 0);
      const label = `${theme} at ${width}x${height}`;
      const text = await page.locator('.status-body').innerText();
      expect(text, label).toMatch(/turns seen/i);
      expect(text, label).toMatch(/busy/i);
      expect(text, label).not.toMatch(/coverage|limited/i);
      await expect(page.locator('.status-body .achart').first(), label).toBeVisible();
    }
  }
});

test('Settings choose a theme at once, keep it per device and let ?theme= override one load', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('/status');
  await expect(page.locator('.theme.bento')).toBeVisible();
  const gear = page.getByRole('button', { name: 'Settings', exact: true });
  await gear.click();
  await expect(gear).toHaveAttribute('aria-expanded', 'true');
  const panel = page.getByRole('complementary', { name: 'Settings' });
  const box = (await panel.boundingBox())!;
  expect(box.x, 'right column from 900 px').toBeGreaterThan(1180 / 2);
  await expect(panel.getByRole('radio', { name: /Bento/ })).toBeChecked();
  await panel.getByText('Flight log', { exact: true }).click();
  await expect(page.locator('.theme.flog')).toBeVisible();
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('kitbox.settings.v1')))!)).toEqual({ statusTheme: 'flight-log', keepAwake: true });
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(gear).toBeFocused();
  await page.reload();
  await expect(page.locator('.theme.flog')).toBeVisible();
  await page.goto('/status?theme=swimlanes');
  await expect(page.locator('.theme.lanes')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('kitbox.settings.v1'))).toContain('flight-log');
  await gear.click();
  await expect(panel.getByRole('radio', { name: /Swimlanes/ })).toBeChecked();
  await expect(panel).toContainText('from its link, without saving it');
  await page.goto('/status');
  await expect(page.locator('.theme.flog')).toBeVisible();
  // Choosing the theme a link shows saves it and drops the override.
  await page.goto('/status?theme=observatory');
  await gear.click();
  await panel.getByText('Observatory', { exact: true }).click();
  await expect(page).toHaveURL(/\/status$/);
  await page.reload();
  await expect(page.locator('.theme.obs')).toBeVisible();
  // Corrupt storage falls back to Bento.
  await page.evaluate(() => localStorage.setItem('kitbox.settings.v1', '{"statusTheme":"orbit"'));
  await page.reload();
  await expect(page.locator('.theme.bento')).toBeVisible();
  // Below 900 px Settings are a bottom sheet.
  await page.setViewportSize({ width: 393, height: 852 });
  await gear.click();
  const sheet = (await panel.boundingBox())!;
  expect(sheet.width).toBe(393);
  expect(sheet.y + sheet.height).toBeCloseTo(852, 0);
  await expect(panel.getByRole('switch', { name: /Keep screen awake/ })).toBeInViewport();
  for (const name of Object.values(themeNames)) await expect(panel.getByRole('radio', { name: new RegExp(name) })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/${test.info().project.name}-settings-393x852.png` });
});

test('Keep screen awake holds a lock on Status only, shows its state and releases it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
  expect(await page.evaluate(() => window.wakeRequests.taken)).toBe(0);
  await page.getByRole('link', { name: 'Status' }).click();
  await expect(page).toHaveURL(/\/status$/);
  await expect.poll(() => page.evaluate(() => window.wakeRequests.taken)).toBe(1);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const awake = page.getByRole('switch', { name: /Keep screen awake/ });
  await expect(awake).toBeChecked();
  await expect(page.getByText('On · this screen stays awake')).toBeVisible();
  await awake.click();
  await expect(page.getByRole('complementary', { name: 'Settings' }).getByText('Off', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.wakeRequests.released)).toBe(1);
  await awake.click();
  await expect.poll(() => page.evaluate(() => window.wakeRequests.taken)).toBe(2);
  await page.getByRole('link', { name: 'Talk' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => page.evaluate(() => window.wakeRequests.released)).toBe(2);
  if (shots) await page.screenshot({ path: `${shots}/${test.info().project.name}-talk-header-1280x720.png` });
});

test('Talk | Status switch keeps the socket, and is blocked in this tab during a call', async ({ page, context }) => {
  let sockets = 0;
  page.on('websocket', socket => { if (socket.url().endsWith('/events')) sockets++; });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
  const status = page.getByRole('link', { name: 'Status' });
  await expect(page.getByRole('link', { name: 'Talk' })).toHaveAttribute('aria-current', 'page');
  await status.click();
  await expect(page.locator('.status-body .theme')).toBeVisible();
  await expect(status).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'Talk' }).click();
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page.locator('#phase')).toHaveText('Listening');
  await expect(status).toHaveAttribute('aria-disabled', 'true');
  await expect(status).toHaveAccessibleDescription('End the call to open Status');
  // aria-disabled keeps it clickable for people, so the hint can explain; Playwright needs force.
  await status.click({ force: true });
  await expect(page.getByRole('status').filter({ hasText: 'End the call to open Status' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#phase')).toHaveText('Listening');
  // A new tab is still fine.
  const opened = context.waitForEvent('page');
  await status.click({ force: true, modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
  const tab = await opened;
  await expect(tab).toHaveURL(/\/status$/);
  await tab.close();
  await expect(page.locator('#phase')).toHaveText('Listening');
  await page.getByRole('button', { name: 'End conversation' }).click();
  await expect(status).not.toHaveAttribute('aria-disabled', 'true');
  await status.click();
  await expect(page).toHaveURL(/\/status$/);
  expect(sockets, 'one socket for both pages').toBe(1);
});

test('Talk opens Settings in its panel slot and the chosen theme opens on Status', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
  const gear = page.getByRole('button', { name: 'Settings', exact: true });
  await gear.click();
  const panel = page.getByRole('complementary', { name: 'Side panel' });
  await expect(panel.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await panel.getByText('Swimlanes', { exact: true }).click();
  await expect(panel.getByRole('radio', { name: /Swimlanes/ })).toBeChecked();
  await gear.click();
  await expect(panel.getByRole('heading', { name: 'Conversations' })).toBeVisible();
  await gear.click();
  await panel.getByRole('radio', { name: /Swimlanes/ }).focus();
  await page.keyboard.press('Escape');
  await expect(panel.getByRole('heading', { name: 'Conversations' })).toBeVisible();
  await expect(gear).toBeFocused();
  // Starting a call returns the panel to the call's text.
  await gear.click();
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(panel.getByRole('heading', { name: 'Conversation', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'End conversation' }).click();
  await page.getByRole('link', { name: 'Status' }).click();
  await expect(page.locator('.theme.lanes')).toBeVisible();
});

test('Talk’s header and End stay reachable with the switch at narrow sizes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  for (const [width, height] of [[320, 568], [393, 852], [844, 390], [899, 900], [900, 900]] as const) {
    await page.setViewportSize({ width, height });
    const label = `${width}x${height}`;
    expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(width);
    for (const control of [page.getByRole('link', { name: 'Talk' }), page.getByRole('link', { name: 'Status' }),
      page.getByRole('button', { name: 'Settings', exact: true }), page.getByRole('button', { name: 'Simulation' })]) await expect(control, label).toBeInViewport({ ratio: 1 });
    const boxes = await Promise.all(['Talk', 'Status'].map(name => page.getByRole('link', { name }).boundingBox()));
    for (const box of boxes) expect(Math.round(box!.height), `${label}: 44 px target`).toBeGreaterThanOrEqual(44);
    const toggle = (await page.locator('.panel-toggle').first().boundingBox())!;
    const gear = (await page.getByRole('button', { name: 'Settings', exact: true }).boundingBox())!;
    expect(gear.x + gear.width, `${label}: gear clear of the panel toggles`).toBeLessThanOrEqual(toggle.x);
    const talk = (await page.getByRole('link', { name: 'Status' }).boundingBox())!;
    expect(talk.x + talk.width, `${label}: switch clear of the corner`).toBeLessThanOrEqual(gear.x);
    await expect(page.getByRole('button', { name: 'New conversation' }), label).toBeInViewport({ ratio: 1 });
  }
});

test('Talk downloads no theme, and Status loads only the theme it shows', async ({ page }) => {
  const modules: string[] = [];
  page.on('request', request => { if (/\/status\//.test(new URL(request.url()).pathname)) modules.push(new URL(request.url()).pathname); });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
  expect(modules.filter(path => /themes\/(bento|observatory|flight-log|swimlanes|workbench)\.tsx/.test(path))).toEqual([]);
  expect(modules.filter(path => path.endsWith('/status/page.tsx'))).toEqual([]);
  await page.goto('/status?theme=observatory');
  await expect(page.locator('.theme.obs')).toBeVisible();
  const themesLoaded = modules.filter(path => /themes\/(bento|observatory|flight-log|swimlanes|workbench)\.tsx/.test(path)).map(path => path.split('/').at(-1));
  expect([...new Set(themesLoaded)]).toEqual(['observatory.tsx']);
});

test('reduced motion stops the Status animations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFixture(page, 'bento', 'tour', 30);
  const animation = await page.locator('.status-body .spin').first().evaluate(node => getComputedStyle(node).animationName);
  expect(animation).toBe('none');
});
