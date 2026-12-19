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
  await expect(page.getByText('Control connection: Connected')).toBeVisible();
  await page.getByLabel('Kit chat').selectOption('fixture-1');
});

test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => window.fixtureMediaRequests.count)).toBe(0);
});

test('selected chat, delegated result, interruption, hangup and independent presence', async ({ page }) => {
  await expect(page.getByText('Simulation', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start conversation' }).click();
  await expect(page.getByText('Listening (simulated)')).toBeVisible();
  await page.getByRole('button', { name: 'Delegate fixture task' }).click();
  await expect(page.getByText('Working', { exact: true })).toBeVisible();
  await expect(page.getByText('Fixture task completed in the selected chat.')).toBeVisible();
  await page.getByRole('button', { name: 'Interrupt speech' }).click();
  await expect(page.getByText('Interrupted', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'End conversation' }).click();
  await expect(page.getByText('Synthetic input off')).toBeVisible();
  await expect(page.getByText('Reply ready')).toBeVisible();
  await expect(page.getByLabel('Kit chat')).toHaveValue('fixture-1');
});

test('new chat, denied and late permission', async ({ page }) => {
  await page.getByRole('button', { name: 'New chat' }).click();
  await expect(page.getByLabel('Kit chat')).not.toHaveValue('fixture-1');
  await page.getByLabel('Next call behavior').selectOption('deny');
  await page.getByRole('button', { name: 'Start conversation' }).click();
  await expect(page.getByRole('alert')).toContainText('permission denied');
  await page.getByLabel('Next call behavior').selectOption('late');
  await page.getByRole('button', { name: 'Start conversation' }).click();
  await page.getByRole('button', { name: 'End conversation' }).click();
  await page.waitForTimeout(2000);
  await expect(page.getByText('Synthetic input off')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start conversation' })).toBeEnabled();
});

test('control loss ends call and does not restart', async ({ page, context }) => {
  await page.getByRole('button', { name: 'Start conversation' }).click();
  await expect(page.getByText('Listening (simulated)')).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText('Synthetic input off')).toBeVisible();
  await expect(page.getByText('Unavailable', { exact: true })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole('button', { name: 'Start conversation' })).toBeEnabled();
});
