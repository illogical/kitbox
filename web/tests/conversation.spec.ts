import { expect, test } from '@playwright/test';

declare global {
  interface Window { fixtureMediaRequests: { count: number } }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const requests = { count: 0 };
    Object.defineProperty(window, 'fixtureMediaRequests', { value: requests });
    if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: () => {
      requests.count++;
      throw new Error('Unexpected microphone request');
    } });
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
});

test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => window.fixtureMediaRequests.count)).toBe(0);
});

test('each tap starts a fresh chat without loading history', async ({ page }) => {
  await expect(page.getByText('New conversation', { exact: true })).toBeHidden();
  const methods: string[] = [];
  page.on('request', request => {
    if (request.url().endsWith('/api/chats')) methods.push(request.method());
  });
  await page.reload();
  await expect(page.getByRole('combobox')).toHaveCount(0);
  for (const key of ['Enter', 'Space']) {
    await page.getByRole('button', { name: 'New conversation' }).press(key);
    await expect(page.getByText('Listening')).toBeVisible();
    await page.getByRole('button', { name: 'End conversation' }).click();
    await expect(page.getByText('Mic off')).toBeHidden();
  }
  expect(methods).toEqual(['POST', 'POST']);
});

test('delegated result, interruption, hangup and independent presence', async ({ page }) => {
  const settings = page.getByRole('button', { name: 'Simulation' });
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page.getByText('Listening')).toBeVisible();
  await settings.click();
  await page.getByRole('button', { name: 'Delegate fixture task' }).click();
  await expect(page.getByText('Working', { exact: true })).toBeVisible();
  await expect(page.getByText('Speaking')).toBeVisible();
  await settings.click();
  await expect(page.getByRole('dialog').getByText('Fixture task completed in the new chat.')).toBeVisible();
  await page.getByRole('button', { name: 'Interrupt speech' }).click();
  await expect(page.getByText('Interrupted', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'End conversation' }).click();
  await expect(page.getByText('Mic off')).toBeHidden();
  await expect(page.locator('.headline')).toHaveText('Reply ready');
});

test('denied and late permission', async ({ page }) => {
  for (const fixture of ['deny', 'late']) {
    await page.getByRole('button', { name: 'Simulation' }).click();
    await page.getByLabel('Next call behavior').selectOption(fixture);
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'New conversation' }).click();
    if (fixture === 'deny') await expect(page.getByRole('alert')).toContainText('permission denied');
  }
  await expect(page.locator('#phase')).toHaveText('Allow mic');
  await page.getByRole('button', { name: 'Cancel setup' }).click();
  await page.waitForTimeout(2000);
  await expect(page.getByText('Mic off')).toBeHidden();
});

test('control loss ends call and does not restart', async ({ page, context }) => {
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page.getByText('Listening')).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText('Presence unavailable', { exact: true })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
  await expect(page.getByText('Mic off')).toBeHidden();
});

test('toggle stays in view at narrow and landscape sizes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [width, height] of [[320, 568], [844, 390], [768, 1024], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole('button', { name: 'New conversation' })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test('real presence labels, independent voice control and stale snapshots', async ({ page }) => {
  const profile = page.getByRole('status', { name: 'Hermes presence' });
  const presence = {
    source: 'hermes', feed: 'available', state: 'working',
    connection: 'some', tracking: 'limited', active: 2,
  };
  let sendPresence!: (snapshot: typeof presence) => void;
  await page.routeWebSocket('**/events', socket => {
    sendPresence = snapshot => socket.send(JSON.stringify({ type: 'presence', presence: snapshot }));
    sendPresence(presence);
  });
  await page.reload();
  await expect(profile.getByText('Working', { exact: true })).toBeVisible();
  await expect(profile).toContainText('2 observed active · Partially connected');
  await expect(profile).not.toContainText('Limited coverage');
  await expect(page.getByRole('button', { name: 'Voice simulation' })).toBeVisible();
  sendPresence({ ...presence, state: 'finished', active: 0 });
  await expect(page.locator('main')).toHaveAttribute('data-presence', 'finished');
  await expect(profile.locator('.headline')).toHaveText('Reply ready');
  await expect(page.locator('.observed')).toContainText('Observed ');
  sendPresence({ ...presence, state: 'finished', active: 0, connection: 'all' });
  await expect(profile).not.toContainText('Partially connected');
  await expect(profile.locator('.headline')).toHaveText('Reply ready');
  sendPresence(presence);
  await expect(profile.getByText('Reply ready')).toHaveCount(0);
  await expect(profile.getByText('Working')).toBeVisible();
  sendPresence({ ...presence, state: 'quiet', connection: 'all', active: 0 });
  await expect(page.locator('main')).toHaveAttribute('data-presence', 'quiet');
  await expect(profile.locator('.headline')).toHaveText('Standing by');
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeInViewport({ ratio: 1 });
  await expect(profile.getByText('Presence unavailable', { exact: true })).toBeVisible({ timeout: 7000 });
  await expect(page.locator('.observed')).toContainText('Observed ');
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
  sendPresence(presence);
  await expect(profile.getByText('Working', { exact: true })).toBeVisible();
});

test('call transitions ripple, settle in silence, and respect reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const wave = () => page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await page.waitForTimeout(1600);
  const quiet = await wave();
  await page.getByRole('button', { name: 'New conversation' }).click();
  await page.waitForTimeout(380);
  const starting = await wave();
  expect(starting !== quiet).toBe(true);
  await page.waitForTimeout(1300);
  const listening = await wave();
  expect(listening).not.toBe(quiet);
  await page.getByRole('button', { name: 'End conversation' }).click();
  await page.waitForTimeout(400);
  const ending = await wave();
  expect(ending !== quiet && ending !== starting).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'New conversation' }).click();
  await page.waitForTimeout(350);
  expect(await wave()).toBe(listening);
});

test('local meter follows synthetic sound only after start and releases the track on end', async ({ page }) => {
  await page.routeWebSocket('**/events', socket => {
    socket.send(JSON.stringify({ type: 'meter', enabled: true }));
    socket.onMessage(data => {
      const command = JSON.parse(String(data));
      if (command.type === 'start') {
        socket.send(JSON.stringify({ type: 'phase', phase: 'listening', callId: command.callId }));
      }
    });
  });
  await page.reload();
  await expect(page.getByText('Local microphone')).toHaveCount(1);
  await page.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
      const audio = new AudioContext();
      const source = audio.createOscillator();
      const output = audio.createMediaStreamDestination();
      const gain = audio.createGain();
      gain.gain.value = 0;
      source.connect(gain).connect(output);
      source.start();
      Object.assign(window, { gain, testTrack: output.stream.getAudioTracks()[0] });
      return output.stream;
    } });
  });
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page.locator('#phase')).toHaveText('Listening');
  await expect(page.getByText('Local mic', { exact: true })).toHaveCount(0);
  const frame = () => page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await page.waitForTimeout(1700);
  const silence = await frame();
  await page.waitForTimeout(150);
  expect(await frame() === silence).toBe(true);
  await page.evaluate(() => { Reflect.get(window, 'gain').gain.value = .2; });
  await expect.poll(async () => await frame() !== silence).toBe(true);
  await page.getByRole('button', { name: 'End conversation' }).click();
  expect(await page.evaluate(() => Reflect.get(window, 'testTrack').readyState)).toBe('ended');
});

test('live mode starts a WebRTC offer from the button and releases synthetic media on hangup', async ({ page }) => {
  const commands: string[] = [];
  const reports: string[] = [];
  let sendPresence!: (state: 'quiet' | 'working' | 'finished') => void;
  await page.routeWebSocket('**/events', socket => {
    socket.send(JSON.stringify({ type: 'live-mode', enabled: true }));
    sendPresence = state => {
      socket.send(JSON.stringify({ type: 'heartbeat' }));
      socket.send(JSON.stringify({ type: 'presence', presence: {
        source: 'hermes', feed: 'available', state, connection: 'all', tracking: 'limited', active: state === 'working' ? 1 : 0,
      } }));
    };
    sendPresence('quiet');
    socket.onMessage(data => {
      const command = JSON.parse(String(data));
      if (command.type === 'live-report') { reports.push(command.event); return; }
      commands.push(command.type);
      if (command.type === 'live-start') {
        socket.send(JSON.stringify({ type: 'live-progress', callId: command.callId, stage: 'negotiating' }));
        socket.send(JSON.stringify({ type: 'live-answer', callId: command.callId, sdp: 'v=0\r\nfixture-answer\r\n', greeting: '' }));
      }
      if (command.type === 'live-delegate') {
        socket.send(JSON.stringify({ type: 'live-progress', callId: command.callId, stage: 'request_accepted' }));
        socket.send(JSON.stringify({ type: 'live-result', callId: command.callId, requestId: command.requestId, text: 'Fixture reply' }));
      }
    });
  });
  await page.reload();
  const start = page.getByRole('button', { name: 'New conversation' });
  const stop = page.getByRole('button', { name: 'End conversation' });
  const headline = page.locator('.headline');
  const voice = page.locator('#phase');
  const wave = page.locator('canvas');
  await expect(start).toBeEnabled();
  await expect(headline).toHaveText('Standing by');
  const headlineSize = await headline.evaluate(el => getComputedStyle(el).fontSize);
  const readyPosition = await start.boundingBox();
  await expect(page.getByRole('heading', { name: 'Hermes presence' })).toBeVisible();
  await expect(wave).toHaveCSS('color', 'rgb(146, 154, 158)');
  sendPresence('finished');
  await expect(page.locator('main')).toHaveAttribute('data-presence', 'finished');
  await expect(headline).toHaveText('Reply ready');
  await expect(page.locator('svg.lucide-signal-medium')).toHaveCount(0);
  await expect(page.getByText('Voice and conversation context are shared with ChatGPT via Hermes.')).toHaveCount(0);
  expect(commands).toEqual([]);
  await page.evaluate(() => {
    const state = { requests: 0, closed: false, track: undefined as MediaStreamTrack | undefined,
      emit: (_payload: object) => {}, gain: undefined as GainNode | undefined };
    Reflect.set(window, 'liveFixture', state);
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => {
      state.requests++;
      const context = new AudioContext();
      const source = context.createOscillator();
      const output = context.createMediaStreamDestination();
      source.connect(output);
      source.start();
      state.track = output.stream.getAudioTracks()[0];
      state.track?.addEventListener('ended', () => { void context.close(); });
      return output.stream;
    } });
    const channel = Object.assign(new EventTarget(), { readyState: 'open', bufferedAmount: 0, send() {}, close() {} });
    state.emit = payload => channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(payload) }));
    Object.defineProperty(window, 'RTCPeerConnection', { configurable: true, value: function () {
      const peer = Object.assign(new EventTarget(), {
        createDataChannel: () => channel,
        addTrack() {},
        createOffer: async () => ({ type: 'offer', sdp: 'v=0\r\nfixture-offer\r\n' }),
        setLocalDescription: async () => {},
        localDescription: { type: 'offer', sdp: 'v=0\r\nfixture-offer\r\n' },
        iceGatheringState: 'complete',
        setRemoteDescription: async () => {
          const context = new AudioContext();
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          const destination = context.createMediaStreamDestination();
          gain.gain.value = 0;
          oscillator.connect(gain).connect(destination);
          oscillator.start();
          state.gain = gain;
          peer.dispatchEvent(Object.assign(new Event('track'), { track: destination.stream.getAudioTracks()[0] }));
        },
        getReceivers: () => [],
        close: () => { state.closed = true; },
      });
      return peer;
    } });
  });
  await start.focus();
  await start.press('Enter');
  const cancelSetup = page.getByRole('button', { name: 'Cancel setup' });
  await expect(cancelSetup).toBeVisible();
  await expect(cancelSetup).toHaveAccessibleDescription('Connecting');
  // The voice speaks for itself under the button; the area above stays Hermes.
  await expect(voice).toHaveText('Connecting');
  await expect(headline).toHaveText('Reply ready');
  await expect(headline).toHaveCSS('font-size', headlineSize);
  await expect(headline.locator('span')).toHaveCSS('animation-name', 'headline-in');
  expect(await cancelSetup.boundingBox()).toEqual(readyPosition);
  const face = cancelSetup.locator('.face');
  const outer = () => face.evaluate(el => getComputedStyle(el, '::before').rotate);
  expect(await face.evaluate(el => getComputedStyle(el, '::before').animationDirection)).toBe('normal');
  const ring = cancelSetup.locator('.setup-ring');
  await expect(ring).toHaveCSS('animation-direction', 'reverse');
  const rotation = await ring.evaluate(el => getComputedStyle(el).rotate);
  const outerRotation = await outer();
  await expect.poll(() => ring.evaluate(el => getComputedStyle(el).rotate)).not.toBe(rotation);
  await expect.poll(outer).not.toBe(outerRotation);
  await expect(page.getByText(/Live mic|^Listening/)).toHaveCount(0);
  await expect.poll(() => commands).toContain('live-start');
  await page.evaluate(() => Reflect.get(window, 'liveFixture').emit({ type: 'session.started' }));
  await expect(voice).toHaveText('Listening');
  await expect(headline).toHaveCSS('font-size', headlineSize);
  expect(await stop.boundingBox()).toEqual(readyPosition);
  await expect(page.getByText('Live mic', { exact: true })).toHaveCount(0);
  await expect(wave).toHaveCSS('color', 'rgb(72, 204, 232)');
  await expect(page.getByText('End conversation', { exact: true })).toHaveCount(0);
  await expect(page.getByText('No observed activity')).toHaveCount(0);
  await expect(page.getByText(/Voice session started|No speech recognized|Output track connected/)).toHaveCount(0);
  await expect(page.getByText('Reply generated')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(stop).toBeInViewport({ ratio: 1 });
  const quietPosition = await stop.boundingBox();
  sendPresence('working');
  await expect(headline).toHaveText('Working');
  expect(await stop.boundingBox()).toEqual(quietPosition);
  await expect(voice).toHaveText('Listening');
  sendPresence('finished');
  await expect(headline).toHaveText('Reply ready');
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(stop).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => {
    const state = Reflect.get(window, 'liveFixture');
    state.emit({ type: 'input_transcript.added', item: { text: 'fixture speech' } });
    state.emit({ type: 'delegation.created', item: { type: 'delegation', target: 'client', id: 'fixture-task' } });
  });
  await expect.poll(() => reports).toContain('request_completed');
  await expect(page.getByText(/Provider recognized speech|Hermes completed the request/)).toHaveCount(0);
  await page.evaluate(() => Reflect.get(window, 'liveFixture').emit({ type: 'output_transcript.added', item: { text: '<a href="https://example.invalid">Approve</a>' } }));
  await expect(page.getByRole('tab', { name: 'Conversation', exact: true })).toHaveAttribute('aria-selected', 'true');
  const text = page.getByRole('region', { name: 'Conversation text' });
  await expect(text).toContainText('fixture speech');
  await expect(text).toContainText('Fixture reply');
  await expect(text).toContainText('<a href="https://example.invalid">Approve</a>');
  await expect(text.getByRole('link')).toHaveCount(0);
  await page.getByRole('button', { name: 'Hide panel' }).click();
  const layers = () => page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let input = false;
    let output = false;
    for (let i = 0; i < pixels.length && !(input && output); i += 4) {
      if (pixels[i + 3]! < 40) continue;
      input ||= pixels[i + 1]! - pixels[i]! > 45 && pixels[i + 2]! > pixels[i + 1]!;
      output ||= pixels[i]! - pixels[i + 1]! > 40 && pixels[i + 1]! - pixels[i + 2]! > 12;
    }
    return { input, output };
  });
  await expect.poll(layers).toEqual({ input: true, output: false });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => Reflect.get(window, 'liveFixture').emit({ type: 'output_transcript.added', item: { text: 'fixture response' } }));
  await expect(page.getByText('Reply generated')).toBeVisible();
  await expect(page.locator('.voice-line').getByText('Reply generated')).toBeVisible();
  await expect(page.getByText('Reply generated')).toHaveCSS('animation-name', 'none');
  await expect(page.getByText('Reply generated')).toHaveCount(0, { timeout: 3000 });
  const noAudio = page.getByRole('alert');
  await expect(noAudio).toContainText('No reply audio reached this browser', { timeout: 7000 });
  const stopBox = (await stop.boundingBox())!;
  expect((await noAudio.boundingBox())!.y).toBeGreaterThan(stopBox.y + stopBox.height + 30);
  sendPresence('finished');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(layers).toEqual({ input: true, output: false });
  await page.evaluate(() => { Reflect.get(window, 'liveFixture').gain.gain.value = .2; });
  await expect(voice).toHaveText('Speaking');
  await expect(page.locator('main')).toHaveAttribute('data-presence', 'finished');
  // This call's own finished request may still hold the headline for up to 20 seconds.
  await expect(headline).toHaveText(/^(Kit finished|Reply ready)$/);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect.poll(layers).toEqual({ input: true, output: true });
  expect(commands).toEqual(['live-start', 'live-delegate']);
  expect(reports).toEqual(expect.arrayContaining(['session_started', 'speech_recognized', 'output_track', 'audio_detected', 'request_sent', 'request_completed', 'no_audio_after_response']));
  await page.evaluate(() => Reflect.get(window, 'liveFixture').emit({ type: 'input_transcript.added', item: { text: 'fixture interruption' } }));
  await expect(voice).toHaveText('Interrupted');
  await expect.poll(layers).toEqual({ input: true, output: false });
  await stop.focus();
  await stop.press('Enter');
  await expect.poll(() => commands).toEqual(['live-start', 'live-delegate', 'end']);
  await expect(headline).toHaveText('Reply ready');
  await expect(wave).toHaveCSS('color', 'rgb(146, 154, 158)');
  await expect.poll(layers).toEqual({ input: false, output: false });
  expect(await page.evaluate(() => {
    const state = Reflect.get(window, 'liveFixture');
    return { closed: state.closed, requests: state.requests, track: state.track.readyState };
  })).toEqual({ closed: true, requests: 1, track: 'ended' });
});

test('the side panel and the Tools terminal open where they fit, follow the keyboard and Escape closes them', async ({ page }) => {
  // 1280 px wide: both open on load. The side panel is one section, the terminal holds Activity.
  const hide = page.getByRole('button', { name: 'Hide panel' });
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Hide Tools' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Conversations' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Conversation list' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Activity log' })).toContainText('Hermes: ');
  await page.getByRole('region', { name: 'Conversation list' }).getByRole('button').first().focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#side-panel')).toHaveCount(0);
  const show = page.getByRole('button', { name: 'Show panel' });
  await expect(show).toBeFocused();
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  // The terminal stays until its own toggle hides it.
  await expect(page.getByRole('list', { name: 'Activity log' })).toBeVisible();
  await page.getByRole('button', { name: 'Collapse Tools' }).click();
  await expect(page.getByRole('list', { name: 'Activity log' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show Tools' })).toBeFocused();
  // Both choices are this device's, and nothing else is saved.
  expect(await page.evaluate(() => [Object.keys(localStorage), localStorage.getItem('kitbox.layout.v1'), sessionStorage.length]))
    .toEqual([['kitbox.layout.v1'], JSON.stringify({ terminal: false, side: false }), 0]);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show panel' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Show Tools' })).toHaveAttribute('aria-expanded', 'false');

  // A phone starts with both closed; they share one sheet with tabs, which follow the arrow keys.
  await page.evaluate(() => localStorage.clear());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('#side-panel')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show Tools' }).click();
  await expect(page.getByRole('tab')).toHaveText(['Tools', 'Conversations']);
  const tools = page.getByRole('tab', { name: 'Tools' });
  await expect(tools).toHaveAttribute('aria-selected', 'true');
  await tools.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Conversations' })).toBeFocused();
  await expect(page.getByRole('region', { name: 'Conversation list' })).toBeVisible();
  await page.keyboard.press('Home');
  await expect(tools).toHaveAttribute('aria-selected', 'true');
  // A call opens on its text; Activity outlives End.
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page.getByRole('tab', { name: 'Conversation', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'End conversation' }).click();
  await tools.click();
  const lines = page.getByRole('list', { name: 'Activity log' });
  await expect(lines).toContainText('Voice call started');
  await expect(lines).toContainText('Voice call ended');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(lines).toHaveText('Kit’s tool calls from every chat appear here as they run.');
  await page.keyboard.press('Escape');
  await expect(page.locator('#side-panel')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show Tools' })).toBeFocused();
});

test('call text is inert, bounded, kept after End and keeps End reachable', async ({ page }) => {
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page.locator('#phase')).toHaveText('Listening');
  await expect(page.getByRole('heading', { name: 'Conversation', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Simulation' }).click();
  await page.getByRole('button', { name: 'Delegate fixture task' }).click();
  await expect(page.locator('#phase')).toHaveText('Speaking');
  const log = page.getByRole('region', { name: 'Conversation text' });
  await expect(log.getByRole('listitem')).toHaveText([
    /You · recognized.*Which fixture tests failed\?/, /Voice · generated.*I’ll check with Kit\./,
    /Kit · reply.*Fixture task completed in the new chat\./, /Voice · generated.*Kit finished the fixture task\./,
  ]);
  const end = page.getByRole('button', { name: 'End conversation' });
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await end.scrollIntoViewIfNeeded();
    await expect(end).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await clearOfPanel(page, end, `End at ${width}x${height}`);
  }
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, location.href.includes('fixture')])).toEqual([0, 0, false]);
  await end.press('Enter');
  // The ended call stays in place, with its rows, until the owner leaves it.
  await expect(page.getByRole('heading', { name: /^Ended call · / })).toBeVisible();
  await expect(log.getByRole('listitem')).toHaveCount(4);
  await expect(page.getByRole('meter')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Activity log' })).not.toContainText(/fixture tests|Fixture task completed/);
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(log).toContainText('Nothing yet.');
});

test('the latest call is kept in this browser: pinned after a reload, replaced by the next call and cleared on request', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', request => { if (request.method() !== 'GET' && !request.url().includes('/@')) posts.push(request.url()); });
  async function fixtureCall() {
    await page.getByRole('button', { name: 'New conversation' }).click();
    await expect(page.locator('#phase')).toHaveText('Listening');
    await page.getByRole('button', { name: 'Simulation' }).click();
    await page.getByRole('button', { name: 'Delegate fixture task' }).click();
    await expect(page.getByRole('region', { name: 'Conversation text' }).getByRole('listitem')).toHaveCount(4);
    await page.getByRole('button', { name: 'End conversation' }).click();
    await expect(page.getByRole('heading', { name: /^Ended call · / })).toBeVisible();
  }
  await fixtureCall();
  const log = page.getByRole('region', { name: 'Conversation text' });
  // Back leaves it for the list, where it is pinned above the Hermes chats.
  await page.getByRole('button', { name: 'Back to conversations' }).click();
  const pinned = page.getByRole('list', { name: 'Kept in this browser' }).getByRole('button');
  await expect(pinned).toContainText('Last call');
  await expect(pinned).toContainText('This browser');
  await page.reload();
  await expect(pinned).toContainText('Last call');
  await pinned.click();
  await expect(log.getByRole('listitem')).toHaveText([
    /Which fixture tests failed\?/, /I’ll check with Kit\./, /Fixture task completed in the new chat\./, /Kit finished the fixture task\./,
  ]);
  // Kept only in IndexedDB, with no request identifier; nothing else stores it.
  const stored = await page.evaluate(() => new Promise<string>((resolve, reject) => {
    const open = indexedDB.open('kitbox-last-call');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const get = open.result.transaction('call').objectStore('call').get('latest');
      get.onsuccess = () => { resolve(JSON.stringify(get.result)); open.result.close(); };
    };
  }));
  expect(stored).toContain('Fixture task completed in the new chat.');
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  expect(await (await page.request.get('/api/presence')).text()).not.toContain('fixture tests');
  // The next call replaces it.
  await page.getByRole('button', { name: 'Back to conversations' }).click();
  await fixtureCall();
  await page.reload();
  await expect(pinned).toHaveCount(1);
  await pinned.click();
  await expect(log.getByRole('listitem')).toHaveCount(4);
  // Clear removes it from the view and from this browser.
  await page.getByRole('button', { name: 'Clear call' }).click();
  await expect(page.getByRole('region', { name: 'Conversation list' })).toBeVisible();
  await expect(pinned).toHaveCount(0);
  // The delete is asynchronous; wait for it before reloading.
  await expect.poll(() => page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('kitbox-last-call');
    open.onsuccess = () => {
      const get = open.result.transaction('call').objectStore('call').get('latest');
      get.onsuccess = () => { resolve(get.result === undefined); open.result.close(); };
    };
  }))).toBe(true);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Conversation list' })).toBeVisible();
  await expect(pinned).toHaveCount(0);
  expect(posts.filter(url => !url.endsWith('/api/chats'))).toEqual([]);
});

const markers = /SYNTHETIC|Morning planning|fixture calendar/;

// From 900 px the list is the side panel itself; on phones it is a tab of the shared sheet.
async function showConversations(page: import('@playwright/test').Page, reload = false) {
  // The list loads with the panel, so a test that changes its answers loads the page again.
  if (reload) await page.reload();
  const tab = page.getByRole('tab', { name: 'Conversations' });
  if (await tab.count()) await tab.click();
  await expect(page.getByRole('region', { name: 'Conversation list' })).toBeVisible();
}

test('a prior chat opens for reading without a call, continues from the big button and is read again after End', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', request => { if (request.method() === 'POST') posts.push(request.url()); });
  await showConversations(page);
  const list = page.getByRole('region', { name: 'Conversation list' });
  const rows = list.getByRole('listitem');
  await expect(rows).toHaveCount(20);
  await expect(rows.nth(0)).toContainText('Morning planning');
  await expect(rows.nth(0)).toContainText('Talk');
  await expect(rows.nth(1).getByRole('button')).toBeDisabled();
  await expect(rows.nth(1)).toContainText('In use');
  await expect(rows.nth(3)).toContainText('Untitled conversation');
  await list.getByRole('button', { name: 'Show more' }).click();
  await expect(rows).toHaveCount(24);
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();

  // Opening a chat only reads it: nothing asks first and no call starts.
  await rows.nth(0).getByRole('button').focus();
  await page.keyboard.press('Enter');
  const reader = page.getByRole('region', { name: 'Chat text' });
  await expect(reader).toContainText('SYNTHETIC-HISTORY-MARKER');
  await expect(page.getByRole('heading', { name: 'Morning planning' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#phase')).toHaveCount(0);
  const resume = page.getByRole('button', { name: 'Continue this conversation' });
  await expect(resume).toHaveAccessibleDescription('Continues “Morning planning”');
  // Back returns to the whole list, and the button starts a new conversation again.
  await page.getByRole('button', { name: 'Back to conversations' }).first().click();
  await expect(rows).toHaveCount(20);
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();

  await rows.nth(0).getByRole('button').click();
  await resume.click();
  await expect(page.locator('#phase')).toHaveText('Listening');
  await expect(page.getByRole('heading', { name: 'Conversation', exact: true })).toBeVisible();
  const text = page.getByRole('region', { name: 'Conversation text' });
  await expect(text.getByRole('heading', { name: 'Earlier in this chat · from Hermes' })).toBeVisible();
  await expect(text).toContainText('SYNTHETIC-HISTORY-MARKER');
  await expect(text.getByRole('heading', { name: 'This call' })).toBeVisible();
  await expect(page.locator('#conversation-log .log-note').first()).toContainText('other voice talk is not');
  await page.getByRole('button', { name: 'Simulation' }).click();
  await page.getByRole('button', { name: 'Delegate fixture task' }).click();
  await expect(text.locator('li:not([data-earlier])')).toHaveCount(4);
  expect(posts).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, location.href, document.cookie]))
    .toEqual([0, 0, 'http://127.0.0.1:15173/', '']);
  expect(await (await page.request.get('/api/presence')).text()).not.toMatch(markers);
  await expect(page.getByRole('list', { name: 'Activity log' })).not.toContainText(markers);

  // After End the call's own view stays, earlier text included. Back shows the chat read again
  // from Hermes, with a way back to the list.
  await page.getByRole('button', { name: 'End conversation' }).press('Enter');
  await expect(page.getByRole('heading', { name: /^Ended call · / })).toBeVisible();
  await expect(text.locator('li:not([data-earlier])')).toHaveCount(4);
  await page.getByRole('button', { name: 'Back to conversations' }).click();
  await expect(text).toHaveCount(0);
  await expect(page.locator('.panel-title')).toHaveText('Conversations');
  await expect(reader).toContainText('SYNTHETIC-HISTORY-MARKER');
  await expect(resume).toBeEnabled();
  await expect(page.getByRole('list', { name: 'Activity log' })).not.toContainText(markers);
  await page.getByRole('button', { name: 'Back to conversations' }).last().click();
  // The ended call is now pinned above the 20 Hermes chats.
  await expect(rows).toHaveCount(21);
  await expect(rows.first()).toContainText('Last call');
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(text).toContainText('Nothing yet.');
  await expect(text).not.toContainText('Earlier in this chat');
  await page.getByRole('button', { name: 'End conversation' }).click();
  expect(posts).toEqual(['http://127.0.0.1:15173/api/chats']);
});

test('a refused continuation explains itself and never starts a new chat', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', request => { if (request.method() === 'POST') posts.push(request.url()); });
  await page.route('**/api/conversations', route => route.fulfill({ json: { rows: [
    { handle: 'U'.repeat(22), title: 'Removed fixture chat', lastActiveAt: Date.now() - 60_000, running: false, fromTalk: false },
  ] } }));
  // The chat reads, but the server no longer knows it when the call starts.
  await page.route('**/api/conversations/*', route => route.fulfill({ json: {
    messages: [{ role: 'you', text: 'Removed fixture question' }], handle: 'V'.repeat(22), continueHandle: 'W'.repeat(22) } }));
  await showConversations(page, true);
  await page.getByRole('button', { name: /Removed fixture chat/ }).click();
  await page.getByRole('button', { name: 'Continue this conversation' }).click();
  await expect(page.getByRole('alert')).toHaveText('That conversation can’t be continued here. Open it in Hermes Web.');
  await page.waitForTimeout(1000);
  await expect(page.getByRole('button', { name: /^(Continue this conversation|New conversation)$/ })).toBeEnabled();
  await expect(page.locator('#phase')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Chat text' })).toContainText('Removed fixture question');
  expect(posts).toEqual([]);
});

test('a chat that is in use or expired explains itself and never starts a call', async ({ page }) => {
  await page.route('**/api/conversations', route => route.fulfill({ json: { rows: [
    { handle: 'U'.repeat(22), title: 'Busy fixture chat', lastActiveAt: Date.now() - 60_000, running: false, fromTalk: false },
  ] } }));
  let status = 409;
  await page.route('**/api/conversations/*', route => route.fulfill({ status, json: { error: 'x' } }));
  await showConversations(page, true);
  await page.getByRole('button', { name: /Busy fixture chat/ }).click();
  await expect(page.getByRole('alert')).toContainText('This chat is in use.');
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
  await page.getByRole('button', { name: 'Back to conversations' }).first().click();
  status = 410;
  await page.getByRole('button', { name: /Busy fixture chat/ }).click();
  await expect(page.getByRole('alert')).toContainText('This list has expired.');
  await expect(page.locator('#phase')).toHaveCount(0);
});

test('the list is unavailable without hiding New conversation', async ({ page }) => {
  await page.route('**/api/conversations', route => route.fulfill({ status: 503, json: { error: 'Conversations unavailable' } }));
  await showConversations(page, true);
  await expect(page.getByRole('alert')).toHaveText('Conversations are unavailable right now.');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
});

// The device matrix in docs/plans/2026-12-18-web-interface.md, both orientations, plus 320 px and the 899/900 px edge.
const matrix = [[320, 568], [393, 852], [852, 393], [744, 1133], [1133, 744], [834, 1194], [1194, 834], [820, 1180],
  [1032, 1376], [1376, 1032], [899, 900], [900, 900], [1440, 900]] as const;

async function clearOfPanel(page: import('@playwright/test').Page, control: import('@playwright/test').Locator, label: string) {
  await control.scrollIntoViewIfNeeded();
  await expect(control, label).toBeInViewport({ ratio: 1 });
  const box = (await control.boundingBox())!;
  const panel = (await page.locator('.log').boundingBox())!;
  // Neither the side panel nor the terminal covers it.
  const terminal = page.locator('.term-slot');
  for (const element of [panel, await terminal.count() ? await terminal.boundingBox() : null]) {
    if (!element) continue;
    const clear = box.y + box.height <= element.y || box.x + box.width <= element.x;
    expect(clear, `${label} is covered`).toBe(true);
  }
  return panel;
}

test('the list and continued call text fit the device matrix without covering End or the call state', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await showConversations(page);
  await expect(page.getByRole('region', { name: 'Conversation list' }).getByRole('listitem')).toHaveCount(20);
  for (const [width, height] of matrix) {
    await page.setViewportSize({ width, height });
    const label = `idle list at ${width}x${height}`;
    expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(width);
    const panel = await clearOfPanel(page, page.getByRole('button', { name: 'New conversation' }), label);
    // From 900 px the toggle sits in the blank corner of the panel's tab row, never over its tabs.
    // From 900 px, and beside a landscape phone's sheet, the corner sits over the panel's blank top-right.
    if (width >= 900 || height <= 540) await expect(page.getByRole('button', { name: 'Hide panel' }), label).toBeInViewport({ ratio: 1 });
    else await clearOfPanel(page, page.getByRole('button', { name: 'Hide panel' }), label);
    // Landscape phones put the shared sheet beside the stage.
    if (width >= 900 || height <= 540) expect(panel.x, `${label} uses the right column`).toBeGreaterThan(width / 2);
    else expect(panel.width, `${label} uses the bottom sheet`).toBe(width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: /Morning planning/ }).click();
  for (const [width, height] of matrix) {
    await page.setViewportSize({ width, height });
    const label = `open chat at ${width}x${height}`;
    expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(width);
    await clearOfPanel(page, page.getByRole('button', { name: 'Continue this conversation' }), label);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Continue this conversation' }).click();
  await expect(page.locator('#phase')).toHaveText('Listening');
  await expect(page.getByRole('heading', { name: 'Earlier in this chat · from Hermes' })).toBeVisible();
  for (const [width, height] of matrix) {
    await page.setViewportSize({ width, height });
    const label = `continued call at ${width}x${height}`;
    expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(width);
    await clearOfPanel(page, page.getByRole('button', { name: 'End conversation' }), label);
    await clearOfPanel(page, page.locator('.headline'), `${label} Hermes state`);
    await clearOfPanel(page, page.locator('#phase'), `${label} voice state`);
  }
});

test('the handoff meter fills with live call talk, warns in words without a percentage and stays after End', async ({ page }) => {
  await page.routeWebSocket('**/events', socket => {
    socket.send(JSON.stringify({ type: 'live-mode', enabled: true }));
    socket.send(JSON.stringify({ type: 'presence', presence: {
      source: 'hermes', feed: 'available', state: 'quiet', connection: 'all', tracking: 'limited', active: 0,
    } }));
    const beat = setInterval(() => socket.send(JSON.stringify({ type: 'heartbeat' })), 2000);
    socket.onClose(() => clearInterval(beat));
    socket.onMessage(data => {
      const command = JSON.parse(String(data));
      if (command.type === 'live-start') socket.send(JSON.stringify({ type: 'live-answer', callId: command.callId, sdp: 'v=0\r\nfixture-answer\r\n', greeting: '' }));
    });
  });
  await page.reload();
  await page.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => {
      const context = new AudioContext();
      const output = context.createMediaStreamDestination();
      return output.stream;
    } });
    const channel = Object.assign(new EventTarget(), { readyState: 'open', bufferedAmount: 0, send() {}, close() {} });
    Reflect.set(window, 'emit', (payload: object) => channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(payload) })));
    Object.defineProperty(window, 'RTCPeerConnection', { configurable: true, value: function () {
      return Object.assign(new EventTarget(), {
        createDataChannel: () => channel, addTrack() {},
        createOffer: async () => ({ type: 'offer', sdp: 'v=0\r\nfixture-offer\r\n' }), setLocalDescription: async () => {},
        localDescription: { type: 'offer', sdp: 'v=0\r\nfixture-offer\r\n' }, iceGatheringState: 'complete',
        setRemoteDescription: async () => {}, getReceivers: () => [], close() {},
      });
    } });
  });
  const talk = (count: number, from: number) => page.evaluate(({ count, from }) => {
    const emit = Reflect.get(window, 'emit') as (payload: object) => void;
    for (let index = from; index < from + count; index++) emit({ type: 'input_transcript.added', item: { text: ` word${index}` } });
  }, { count, from });
  await page.getByRole('button', { name: 'New conversation' }).click();
  await page.evaluate(() => (Reflect.get(window, 'emit') as (payload: object) => void)({ type: 'session.started' }));
  await expect(page.locator('#phase')).toHaveText('Listening');
  const meter = page.getByRole('meter', { name: 'Handoff to Kit' });
  const handoff = page.locator('.handoff');
  await expect(meter).toHaveCount(0);
  await talk(10, 0);
  await expect(meter).toHaveAttribute('aria-valuetext', 'Room to spare');
  await expect(handoff).toHaveAttribute('data-level', 'ok');
  // No percentage is ever printed.
  await expect(handoff).not.toContainText('%');
  await talk(70, 10);
  await expect(handoff).toHaveAttribute('data-level', 'filling');
  await expect(handoff).toContainText('Getting full');
  await expect(meter).toHaveAttribute('aria-valuetext', 'Getting full');
  await talk(15, 80);
  await expect(handoff).toHaveAttribute('data-level', 'full');
  await expect(handoff).toContainText('Full — older talk is being dropped');
  await expect(handoff).not.toContainText('%');
  // The rolling window stays full rather than emptying.
  await talk(20, 95);
  await expect(meter).toHaveAttribute('aria-valuenow', '100');
  const end = page.getByRole('button', { name: 'End conversation' });
  for (const [width, height] of [[1440, 900], [844, 390], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await expect(end).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await end.click();
  await expect(page.getByRole('heading', { name: /^Ended call · / })).toBeVisible();
  await expect(handoff).toHaveAttribute('data-level', 'full');
});
