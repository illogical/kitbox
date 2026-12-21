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
    const beat = setInterval(() => push({ type: 'heartbeat' }), 4000);
    push({ type: 'presence', presence: { source: 'hermes', feed: 'available', state: 'quiet', connection: 'all', tracking: 'limited', active: 0 } });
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
  await expect(page.getByTestId('work-accent')).toHaveText('');
  await expect(voice).toHaveText('Listening');
  expect(await end.boundingBox()).toEqual(before);
  // Only the words are announced; the ticking clock is outside every live region.
  await expect(presence).toContainText('Kit is working');
  await expect(page.getByRole('status').filter({ hasText: /0:0\d/ })).toHaveCount(0);

  // The panel is open where it fits, on this call's text.
  await expect(page.getByRole('tab', { name: 'Conversation', exact: true })).toHaveAttribute('aria-selected', 'true');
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
  await expect(row.locator('summary')).toHaveText('2 steps so far');
  await expect(row.getByRole('listitem')).toHaveCount(0);
  await row.locator('summary').click();
  await expect(row.getByRole('listitem')).toHaveText([/Tool · Search notes <b>x<\/b>/, /Agent · Helper agent/]);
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
  await expect(row).toContainText(/Worked 0:\d\d · 2 steps · done/);
  await expect(page.getByTestId('work-headline')).toHaveText('Kit finished');
  await expect(page.getByTestId('work-detail')).toHaveText(/^Finished at \d{1,2}:\d\d\s?[AP]M · Took \d{1,2} seconds?$/);
  await expect(page.getByTestId('work-accent')).toHaveText('1 tool call · 1 helper');
  await expect(presence).toContainText('Kit finished');
  await expect(text.getByRole('listitem').filter({ hasText: 'Fixture reply' })).toHaveCount(1);
  // The settled row stays ahead of Kit's own reply.
  const sources = await text.locator('> ol > li').evaluateAll(items => items.map(item => item.getAttribute('data-source')));
  expect(sources.indexOf('work')).toBeLessThan(sources.indexOf('kit'));
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, location.href.includes('Search')])).toEqual([0, 0, false]);

  // Activity keeps the steps as plain text, outlives End and holds nothing that was said.
  await page.getByRole('tab', { name: 'Activity' }).click();
  const activityLog = page.getByRole('list', { name: 'Activity log' });
  await expect(activityLog).toContainText('Kit started working');
  await expect(activityLog).toContainText('▸ tool · Search notes <b>x</b>');
  await expect(activityLog).toContainText(/Kit finished · took \d+ seconds? · 1 tool call · 1 helper/);
  await expect(activityLog.locator('b')).toHaveCount(0);
  await expect(activityLog).not.toContainText(/save my notes|Fixture reply|Never shown/);
  await end.press('Enter');
  await expect(text).toHaveCount(0);
  await expect(page.getByTestId('work-headline')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Activity' })).toHaveAttribute('aria-selected', 'true');
  await expect(activityLog).toContainText('Voice call ended');
  await expect(activityLog).toContainText('Search notes');
  await start.click();
  await expect(page.getByRole('tab', { name: 'Conversation', exact: true })).toHaveAttribute('aria-selected', 'true');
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
