import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// A synthetic live call: fake WebSocket, fake WebRTC and a synthetic tone. No provider, Hermes or microphone.
const matrix = [[320, 568], [393, 852], [852, 393], [744, 1133], [1133, 744], [834, 1194], [1194, 834], [820, 1180],
  [1032, 1376], [1376, 1032], [899, 900], [900, 900], [1440, 900]] as const;

async function liveCall(page: Page) {
  const sent: { type: string; [key: string]: unknown }[] = [];
  let push!: (message: object) => void;
  await page.addInitScript(() => {
    const state = { emit: (_payload: object) => {} };
    Reflect.set(window, 'liveFixture', state);
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => {
      const context = new AudioContext();
      const source = context.createOscillator();
      const output = context.createMediaStreamDestination();
      source.connect(output);
      source.start();
      return output.stream;
    } });
    const channel = Object.assign(new EventTarget(), { readyState: 'open', bufferedAmount: 0, send() {}, close() {} });
    state.emit = payload => channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(payload) }));
    Object.defineProperty(window, 'RTCPeerConnection', { configurable: true, value: function () {
      return Object.assign(new EventTarget(), {
        createDataChannel: () => channel, addTrack() {}, getReceivers: () => [], close() {},
        createOffer: async () => ({ type: 'offer', sdp: 'v=0\r\nfixture-offer\r\n' }),
        setLocalDescription: async () => {},
        localDescription: { type: 'offer', sdp: 'v=0\r\nfixture-offer\r\n' }, iceGatheringState: 'complete',
        setRemoteDescription: async () => {},
      });
    } });
  });
  await page.routeWebSocket('**/events', socket => {
    push = message => socket.send(JSON.stringify(message));
    push({ type: 'live-mode', enabled: true });
    // Presence is fresh for 5 s, so like the real bridge the fixture keeps sending it.
    const presence = { type: 'presence', presence: { source: 'hermes', feed: 'available', state: 'quiet', connection: 'all', tracking: 'limited', active: 0 } };
    const beat = setInterval(() => { push({ type: 'heartbeat' }); push(presence); }, 2000);
    push(presence);
    socket.onClose(() => clearInterval(beat));
    socket.onMessage(data => {
      const command = JSON.parse(String(data));
      if (command.type === 'live-report') return;
      sent.push(command);
      if (command.type === 'live-start') push({ type: 'live-answer', callId: command.callId, sdp: 'v=0\r\nfixture-answer\r\n', greeting: '' });
    });
  });
  await page.goto('/');
  return { sent, push: (message: object) => push(message) };
}

test('Hermes work takes the area above the button, the voice sits below it, and End stays reachable', async ({ page }) => {
  const call = await liveCall(page);
  const start = page.getByRole('button', { name: 'New conversation' });
  await expect(start).toBeEnabled();
  await start.click();
  const end = page.getByRole('button', { name: 'End conversation' });
  await expect.poll(() => call.sent.map(message => message.type)).toContain('live-start');
  expect(call.sent.find(message => message.type === 'live-start')).toMatchObject({ activity: true });
  await page.evaluate(() => Reflect.get(window, 'liveFixture').emit({ type: 'session.started' }));
  await expect(end).toBeVisible();
  const headline = page.locator('.headline');
  const voice = page.locator('#phase');
  const presence = page.getByRole('status', { name: 'Hermes presence' });
  await expect(headline).toHaveText('Standing by');
  await expect(voice).toHaveText('Listening');
  await expect(end).toHaveAccessibleDescription('Listening');
  await expect(page.getByText(/Live mic|Local mic|keep talking/)).toHaveCount(0);
  const before = await end.boundingBox();
  await page.evaluate(() => {
    const state = Reflect.get(window, 'liveFixture');
    state.emit({ type: 'input_transcript.added', item: { text: ' save my notes' } });
    state.emit({ type: 'delegation.created', item: { type: 'delegation', target: 'client', id: 'fixture-task' } });
  });
  await expect.poll(() => call.sent.some(message => message.type === 'live-delegate')).toBe(true);
  // The request is the headline, its start time below it; the voice keeps listening under the button.
  await expect(page.getByTestId('work-headline')).toHaveText(/^Kit is working · 0:0\d$/);
  await expect(page.getByTestId('work-detail')).toHaveText(/^Started at \d{1,2}:\d\d\s?[AP]M$/);
  // A plain placeholder fills the line before the first step, so the owner is never left guessing.
  await expect(page.getByTestId('work-accent')).toHaveText(/^(Warming up|Making moves|Preparing chaos|Taking a short breath|Realizing the possibilities)$/);
  await expect(voice).toHaveText('Listening');
  expect(await end.boundingBox()).toEqual(before);
  // Only the words are announced; the ticking clock is outside every live region.
  await expect(presence).toContainText('Kit is working');
  await expect(page.getByRole('status').filter({ hasText: /0:0\d/ })).toHaveCount(0);

  // The panel is open where it fits, on this call's text.
  await expect(page.getByRole('heading', { name: 'Conversation', exact: true })).toBeVisible();
  const text = page.getByRole('region', { name: 'Conversation text' });
  await expect(text.getByRole('listitem').first()).toHaveText(/save my notes/);
  await expect(text.getByRole('listitem').first().locator('p')).toHaveText('save my notes');
  const row = text.locator('li[data-source="work"]');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(/Kit is working · 0:\d\d/);
  const requestId = String(call.sent.find(message => message.type === 'live-delegate')?.requestId);
  const activity = (id: string, label: string, phase: 'start' | 'end', kind = 'tool') =>
    call.push({ type: 'live-activity', callId: String(call.sent[0]?.callId), requestId: id, kind, label, phase });
  activity(requestId, 'Search notes <b>x</b>', 'start');
  activity('another-request', 'Never shown', 'start');
  activity(requestId, 'Helper agent', 'start', 'agent');
  activity(requestId, 'Search notes <b>x</b>', 'end');
  await expect(page.getByTestId('work-accent')).toHaveText('Now: Helper agent · 1 tool call · 1 helper');
  // Steps are open by default, with a button to close them.
  const toggle = row.getByRole('button', { name: /steps$/ });
  await expect(toggle).toHaveText('Hide 2 steps');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(row.getByRole('listitem')).toHaveText([/Tool · Search notes <b>x<\/b>/, /Agent · Helper agent/]);
  await toggle.click();
  await expect(toggle).toHaveText('Show 2 steps');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(row.getByRole('listitem')).toHaveCount(0);
  // A row the owner closed stays closed as new steps arrive.
  activity(requestId, 'Third step', 'start');
  await expect(toggle).toHaveText('Show 3 steps');
  await expect(row.getByRole('listitem')).toHaveCount(0);
  await toggle.click();
  await expect(row.getByRole('listitem')).toHaveText([/Tool · Search notes/, /Agent · Helper agent/, /Tool · Third step/]);
  activity(requestId, 'Third step', 'end');
  await expect(row.locator('b')).toHaveCount(0);
  await expect(text).not.toContainText('Never shown');
  await expect(page.locator('main')).not.toContainText('Never shown');

  for (const [width, height] of matrix) {
    await page.setViewportSize({ width, height });
    await end.scrollIntoViewIfNeeded();
    await expect(end, `End at ${width}x${height}`).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}x${height}`).toBe(width);
    const box = (await end.boundingBox())!;
    const panel = (await page.locator('.log').boundingBox())!;
    expect(box.y + box.height <= panel.y || box.x + box.width <= panel.x, `End is covered at ${width}x${height}`).toBe(true);
    await expect(voice, `voice at ${width}x${height}`).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('work-headline'), `work headline at ${width}x${height}`).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('work-accent'), `steps at ${width}x${height}`).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  call.push({ type: 'live-result', callId: String(call.sent[0]?.callId), requestId, text: 'Fixture reply' });
  await expect(row).toContainText(/Worked 0:\d\d · 3 steps · done/);
  await expect(page.getByTestId('work-headline')).toHaveText('Kit finished');
  await expect(page.getByTestId('work-detail')).toHaveText(/^Finished at \d{1,2}:\d\d\s?[AP]M · Took \d{1,2} seconds?$/);
  await expect(page.getByTestId('work-accent')).toHaveText('2 tool calls · 1 helper');
  await expect(presence).toContainText('Kit finished');
  await expect(text.getByRole('listitem').filter({ hasText: 'Fixture reply' })).toHaveCount(1);
  // The settled row stays ahead of Kit's own reply.
  const sources = await text.locator('> ol > li').evaluateAll(items => items.map(item => item.getAttribute('data-source')));
  expect(sources.indexOf('work')).toBeLessThan(sources.indexOf('kit'));
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, location.href.includes('Search')])).toEqual([0, 0, false]);

  // The Tools terminal keeps the steps as plain text, one line each, outlives End and holds nothing that was said.
  const activityLog = page.getByRole('list', { name: 'Activity log' });
  await expect(activityLog).toContainText('Kit started working');
  await expect(activityLog.getByRole('listitem').filter({ hasText: 'Search notes <b>x</b>' })).toHaveCount(1);
  await expect(activityLog.getByRole('listitem').filter({ hasText: 'Search notes <b>x</b>' })).toHaveAttribute('data-status', 'done');
  await expect(activityLog).toContainText(/Kit finished · took \d+ seconds? · 2 tool calls · 1 helper/);
  await expect(activityLog.locator('b')).toHaveCount(0);
  await expect(activityLog).not.toContainText(/save my notes|Fixture reply|Never shown/);
  await end.press('Enter');
  // The ended call keeps its Work row and steps; the status above the button does not.
  await expect(page.getByRole('heading', { name: /^Ended call · / })).toBeVisible();
  await expect(text.locator('li[data-source="work"]')).toHaveAttribute('data-outcome', 'done');
  await expect(text).toContainText('Search notes <b>x</b>');
  await expect(page.getByTestId('work-headline')).toHaveCount(0);
  await expect(activityLog).toContainText('Voice call ended');
  await expect(activityLog).toContainText('Search notes');
  await start.click();
  await expect(page.getByRole('heading', { name: 'Conversation', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Conversation text' })).toContainText('Nothing yet.');
  await expect(page.getByRole('region', { name: 'Conversation text' })).not.toContainText(/Worked|Search notes/);
});

test('a cancelled request stays in the log as cancelled and stays above the button as a problem', async ({ page }) => {
  const call = await liveCall(page);
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect.poll(() => call.sent.map(message => message.type)).toContain('live-start');
  await page.evaluate(() => {
    const state = Reflect.get(window, 'liveFixture');
    state.emit({ type: 'session.started' });
    state.emit({ type: 'input_transcript.added', item: { text: 'do something long' } });
    state.emit({ type: 'delegation.created', item: { type: 'delegation', target: 'client', id: 'long-task' } });
  });
  await expect(page.getByTestId('work-headline')).toBeVisible();
  const requestId = String(call.sent.find(message => message.type === 'live-delegate')?.requestId);
  call.push({ type: 'live-notice', callId: String(call.sent[0]?.callId), requestId, notice: 'cancelled' });
  await expect(page.getByTestId('work-headline')).toHaveText('Request cancelled');
  await expect(page.getByTestId('work-detail')).toHaveText(/^Stopped at .* · Took \d+ seconds?$/);
  await expect(page.getByTestId('work-accent')).toHaveAttribute('data-tone', 'problem');
  await expect(page.locator('li[data-source="work"]')).toContainText(/Worked 0:\d\d · cancelled/);
  await expect(page.locator('#phase')).toHaveText('Listening');
});

test('a call lost while Kit works says where the result will be', async ({ page }) => {
  const call = await liveCall(page);
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect.poll(() => call.sent.map(message => message.type)).toContain('live-start');
  await page.evaluate(() => {
    const state = Reflect.get(window, 'liveFixture');
    state.emit({ type: 'session.started' });
    state.emit({ type: 'input_transcript.added', item: { text: 'do something long' } });
    state.emit({ type: 'delegation.created', item: { type: 'delegation', target: 'client', id: 'long-task' } });
  });
  await expect(page.getByTestId('work-headline')).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.getByRole('alert')).toContainText('Kit was still working; check Hermes Web for the result.');
  await page.context().setOffline(false);
});

// The panel toggle is pinned to the page's upper-right corner, so opening the panel never moves it.
const toggleWidths = [[320, 568], [390, 844], [844, 390], [667, 375], [898, 700], [899, 900], [900, 900], [901, 900], [1024, 768], [1440, 900]] as const;

test('the panel toggle stays at one screen position whether the panel is open or closed', async ({ page }) => {
  await liveCall(page);
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
  for (const [width, height] of toggleWidths) {
    await page.setViewportSize({ width, height });
    const label = `${width}x${height}`;
    const toggle = page.getByRole('button', { name: /^(Hide|Show) panel$/ });
    // Start from a known state, whatever the width opened with.
    if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click();
    await expect(toggle, label).toHaveAttribute('aria-expanded', 'false');
    const closed = (await toggle.boundingBox())!;
    expect(closed.width, label).toBeCloseTo(44, 1);
    expect(closed.height, label).toBeCloseTo(44, 1);
    expect(closed.x + closed.width, `${label} reaches the right edge`).toBeGreaterThan(width - 24);
    expect(closed.y, `${label} sits at the top`).toBeLessThan(40);
    await toggle.click();
    await expect(toggle, label).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveAttribute('aria-controls', 'side-panel');
    expect(await toggle.boundingBox(), `moved at ${label}`).toEqual(closed);
    const toggleBox = closed;
    const clear = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
      a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
    // The toggle never covers the tabs, the headline, the brand or the Simulation button.
    for (const target of [page.getByRole('tab').first(), page.getByRole('tab').last(), page.locator('h1'), page.locator('.profile .headline')]) {
      if (!await target.count()) continue;
      if (!await target.isVisible()) continue;
      expect(clear(toggleBox, (await target.boundingBox())!), `toggle covers an element at ${label}`).toBe(true);
    }
    const settings = page.locator('.settings');
    if (await settings.count()) expect(clear(toggleBox, (await settings.boundingBox())!), `toggle covers Simulation at ${label}`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(width);
  }
});

test('the corner buttons do not cover End or the panel controls, and Escape returns focus to the toggle', async ({ page }) => {
  const call = await liveCall(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect.poll(() => call.sent.map(message => message.type)).toContain('live-start');
  await page.evaluate(() => Reflect.get(window, 'liveFixture').emit({ type: 'session.started' }));
  const toggle = page.getByRole('button', { name: 'Hide panel' });
  const box = (await toggle.boundingBox())!;
  const gear = (await page.getByRole('button', { name: 'Settings', exact: true }).boundingBox())!;
  const title = (await page.getByRole('heading', { name: 'Conversation', exact: true }).boundingBox())!;
  expect(title.x + title.width).toBeLessThanOrEqual(gear.x);
  // The terminal's controls sit below the corner, and End is clear of both panels.
  const clearButton = (await page.getByRole('button', { name: 'Clear', exact: true }).boundingBox())!;
  expect(clearButton.y).toBeGreaterThanOrEqual(box.y + box.height);
  const end = (await page.getByRole('button', { name: 'End conversation' }).boundingBox())!;
  const terminal = (await page.locator('.term-slot').boundingBox())!;
  expect(end.y + end.height).toBeLessThanOrEqual(terminal.y);
  await page.getByRole('region', { name: 'Conversation text' }).press('Escape');
  await expect(page.getByRole('button', { name: 'Show panel' })).toBeFocused();
  expect(await page.getByRole('button', { name: 'Show panel' }).boundingBox()).toEqual(box);
});

// The Talk | Status switch, the gear and both toggles stay put whichever panels are open.
test('the switch, the gear and both toggles never move when the panels open or close', async ({ page }) => {
  await liveCall(page);
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
  for (const [width, height] of [[1470, 956], [1180, 820], [1133, 744], [1440, 900], [900, 900], [744, 1133]] as const) {
    await page.setViewportSize({ width, height });
    const label = `${width}x${height}`;
    const side = page.getByRole('button', { name: /^(Hide|Show) panel$/ });
    const tools = page.getByRole('button', { name: /^(Hide|Show) Tools$/ });
    const boxes = () => Promise.all([page.getByRole('link', { name: 'Talk' }), page.getByRole('button', { name: 'Settings', exact: true }), tools, side]
      .map(control => control.boundingBox()));
    const seen: string[] = [];
    for (const [sideOpen, toolsOpen] of [[true, true], [false, true], [false, false], [true, false]]) {
      if ((await side.getAttribute('aria-expanded') === 'true') !== sideOpen) await side.click();
      if ((await tools.getAttribute('aria-expanded') === 'true') !== toolsOpen) await tools.click();
      seen.push(JSON.stringify(await boxes()));
      const end = page.getByRole('button', { name: 'New conversation' });
      await expect(end, `${label} side=${sideOpen} tools=${toolsOpen}`).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]), label).toEqual([width, height]);
    }
    expect(new Set(seen).size, `moved at ${label}`).toBe(1);
  }
});

// Every chat's tool calls from the Hermes session feed: one line each, settled in place.
test('the Tools terminal shows feed steps as they run and settles them in place, full paths included', async ({ page }) => {
  const call = await liveCall(page);
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
  const now = Date.now();
  const path = 'read web/apps/client/src/components/status/themes/parts.tsx'; // 60 characters
  const step = (status: 'running' | 'done') => ({ id: 's1', category: 'file', label: path, startedAt: now - 4000, status,
    ...(status === 'done' ? { endedAt: now - 1000 } : {}) });
  const feed = (status: 'running' | 'done') => ({ type: 'hermes-status', now, history: [], runs: [
    { id: 'r1', title: 'Tidy the status parts', source: 'discord', startedAt: now - 5000, steps: [step(status)] }] });
  call.push(feed('running'));
  const log = page.getByRole('list', { name: 'Activity log' });
  const line = log.getByRole('listitem').filter({ hasText: path });
  await expect(line).toHaveAttribute('data-status', 'running');
  await expect(log).toContainText('Tidy the status parts');
  await expect(page.getByRole('region', { name: 'Tools' })).toContainText('1 running');
  // Never cut short: the whole label is on screen.
  const label = line.locator('.t-label');
  expect(await label.evaluate(element => element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight + 1)).toBe(true);
  call.push(feed('done'));
  await expect(line).toHaveAttribute('data-status', 'done');
  await expect(log.getByRole('listitem').filter({ hasText: path })).toHaveCount(1);
  await expect(line.locator('.t-dur')).toHaveText('3s');
  await expect(page.getByText(/coverage/i)).toHaveCount(0);
  // The terminal is resizable from the keyboard, and the stage keeps Start in view.
  const grip = page.getByRole('separator', { name: 'Resize Tools' });
  const before = (await page.locator('.term-slot').boundingBox())!.height;
  await grip.focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await page.locator('.term-slot').boundingBox())!.height).toBeGreaterThan(before);
  for (let index = 0; index < 40; index++) await page.keyboard.press('PageUp');
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeInViewport({ ratio: 1 });
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('kitbox.layout.v1') ?? '{}')).height).toBeGreaterThan(before);
});
