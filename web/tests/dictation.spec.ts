import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// The microphone is replaced by a generated tone, so no real one is ever opened. Words come from the
// simulation server's fixture.
async function syntheticMicrophone(page: Page) {
  await page.addInitScript(() => {
    Object.assign(window, { micStops: 0 });
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const tone = context.createOscillator(), out = context.createMediaStreamDestination();
      tone.connect(out);
      tone.start();
      await context.resume();
      const track = out.stream.getAudioTracks()[0]!;
      const stop = track.stop.bind(track);
      track.stop = () => { (window as unknown as { micStops: number }).micStops++; stop(); void context.close(); };
      return out.stream;
    };
  });
}
const box = (page: Page) => page.getByLabel('Message Kit');
const status = (page: Page) => page.locator('.chat-status');
const record = (page: Page) => page.getByRole('button', { name: 'Record', exact: true });
const stop = (page: Page) => page.getByRole('button', { name: 'Stop recording' });
const stops = (page: Page) => page.evaluate(() => (window as unknown as { micStops: number }).micStops);

test.beforeEach(async ({ page }) => {
  await syntheticMicrophone(page);
  await page.goto('/chat');
  await expect(record(page)).toBeVisible();
});

test('records, adds the text to the box without sending, and nothing moves', async ({ page }) => {
  for (const size of [{ width: 1180, height: 820 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(size);
    await box(page).fill('Typed first.');
    const before = await page.locator('.composer .box').boundingBox();
    await record(page).click();
    await expect(status(page)).toHaveAttribute('data-stage', 'recording');
    await expect(status(page)).toContainText('Recording');
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
    await page.waitForTimeout(1500);
    expect(await page.locator('.composer .box').boundingBox()).toEqual(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await stop(page).click();
    await expect(box(page)).toHaveValue('Typed first. Fixture words for AgentVault and the LMApi.');
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  }
  expect(await stops(page)).toBe(3);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(box(page)).toHaveValue('Typed first. Fixture words for agent vault and the lm api.');
  await page.getByRole('button', { name: 'Delete now' }).click();
  await expect(page.locator('.dictation-note')).toHaveCount(0);
});

test('a lost connection keeps the recording until Retry', async ({ page }) => {
  await page.route('**/api/dictation/*/passages/*', route => route.abort());
  await record(page).click();
  await page.waitForTimeout(1500);
  await stop(page).click();
  await expect(status(page)).toContainText('Waiting for connection · recording is safe');
  await page.reload();
  await expect(status(page)).toContainText('recording is safe');
  await page.unroute('**/api/dictation/*/passages/*');
  await status(page).getByRole('button', { name: 'Retry' }).click();
  await expect(box(page)).toHaveValue(/Fixture words/);
});

test('leaving Chat closes the microphone and keeps what was said', async ({ page }) => {
  await record(page).click();
  await page.waitForTimeout(1500);
  await page.getByRole('link', { name: 'Status' }).click();
  await expect.poll(() => stops(page)).toBe(1);
  await page.getByRole('link', { name: 'Chat' }).click();
  await expect(box(page)).toHaveValue(/Fixture words/);
  await expect(page.locator('.dictation-note')).toContainText('you left Chat');
});

test('Discard asks twice and adds nothing', async ({ page }) => {
  await record(page).click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(status(page)).toHaveAttribute('data-stage', 'recording');
  await page.getByRole('button', { name: 'Discard it?' }).click();
  await expect(status(page)).toHaveAttribute('data-stage', 'idle');
  await expect(box(page)).toHaveValue('');
});
