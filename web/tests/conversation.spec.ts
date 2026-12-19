import { expect, test } from '@playwright/test';

declare global {
  interface Window { fixtureMediaRequests: { count: number } }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const requests = { count: 0 };
    Object.defineProperty(window, 'fixtureMediaRequests', { value: requests });
    if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: () => {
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
  await expect(page.getByText('Fixture task completed in the new chat.')).toBeVisible();
  await page.getByRole('button', { name: 'Interrupt speech' }).click();
  await expect(page.getByText('Interrupted', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'End conversation' }).click();
  await expect(page.getByText('Mic off')).toBeHidden();
  await page.getByRole('button', { name: 'Dismiss Reply ready' }).press('Enter');
  await expect(page.getByText('Standing by')).toBeVisible();
});

test('denied and late permission', async ({ page }) => {
  for (const fixture of ['deny', 'late']) {
    await page.getByRole('button', { name: 'Simulation' }).click();
    await page.getByLabel('Next call behavior').selectOption(fixture);
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'New conversation' }).click();
    if (fixture === 'deny') await expect(page.getByRole('alert')).toContainText('permission denied');
  }
  await page.getByRole('button', { name: 'End conversation' }).click();
  await page.waitForTimeout(2000);
  await expect(page.getByText('Mic off')).toBeHidden();
});

test('control loss ends call and does not restart', async ({ page, context }) => {
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page.getByText('Listening')).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText('Unavailable', { exact: true })).toBeVisible();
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
  await expect(profile).toContainText('2 observed active · Partial connection · Limited coverage');
  await expect(page.getByRole('button', { name: 'Voice simulation' })).toBeVisible();
  sendPresence({ ...presence, state: 'finished', active: 0 });
  await profile.getByText('Reply ready').click();
  await expect(profile.getByText('No observed activity')).toBeVisible();
  sendPresence({ ...presence, state: 'finished', active: 0, connection: 'all' });
  await expect(profile).not.toContainText('Partial connection');
  await expect(profile.getByText('No observed activity')).toBeVisible();
  sendPresence(presence);
  await expect(profile.getByText('Working')).toBeVisible();
  sendPresence({ ...presence, state: 'finished', active: 0 });
  await expect(profile.getByText('Reply ready')).toBeVisible();
  sendPresence({ ...presence, state: 'quiet', connection: 'all', active: 0 });
  await expect(profile.getByText('No observed activity')).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeInViewport({ ratio: 1 });
  await expect(profile.getByText('Unavailable', { exact: true })).toBeVisible({ timeout: 7000 });
  await expect(page.getByRole('button', { name: 'New conversation' })).toBeEnabled();
  sendPresence(presence);
  await expect(profile.getByText('Working', { exact: true })).toBeVisible();
});
