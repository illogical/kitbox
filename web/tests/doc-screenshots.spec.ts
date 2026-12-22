import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Reference screenshots of /status for docs/screenshots, from the simulation fixtures only (no live
// data). Opt in: DOC_SHOTS=1 pnpm test:e2e tests/doc-screenshots.spec.ts --project chromium
const enabled = Boolean(process.env.DOC_SHOTS);
const root = fileURLToPath(new URL('../../docs/screenshots/status/', import.meta.url));
const screens = { 'macbook-air-13-1470x956': [1470, 956], 'ipad-air-11-1180x820': [1180, 820] } as const;
const themes = ['bento', 'observatory', 'flight-log', 'swimlanes', 'workbench'] as const;
// The same representative moments as status.spec.ts.
const scenarios = { tour: 30, parallel: 36, attention: 20, failure: 30, quiet: 10 } as const;

test.skip(!enabled, 'set DOC_SHOTS=1 to refresh docs/screenshots');

test('reference screenshots at the owner’s primary screens', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough for reference images');
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Headless Chromium declines Wake Lock; stand in for Safari granting it, so Settings shows "on".
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () =>
      Object.assign(new EventTarget(), { released: false, type: 'screen', release: async () => {} }) } });
  });
  for (const [name, [width, height]] of Object.entries(screens)) {
    mkdirSync(`${root}${name}`, { recursive: true });
    await page.setViewportSize({ width, height });
    for (const theme of themes) {
      for (const [scenario, at] of Object.entries(scenarios)) {
        await page.goto(`/status?theme=${theme}&scenario=${scenario}&at=${at}&tier=2`);
        await expect(page.locator('.status-body .theme')).toBeVisible();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${root}${name}/${theme}-${scenario}.jpg`, type: 'jpeg', quality: 90 });
      }
    }
    // What live /status shows: presence alone (Tier 0, if the session feed is unavailable), and with
    // the Hermes session feed (steps, titles and helpers for every chat; no plan allowance yet).
    for (const theme of themes) {
      for (const [suffix, query] of [['live-presence', 'tier=0'], ['live-feed', 'tier=2&live=1']] as const) {
        await page.goto(`/status?theme=${theme}&scenario=parallel&at=30&${query}`);
        await expect(page.locator('.status-body .theme')).toBeVisible();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${root}${name}/${theme}-${suffix}.jpg`, type: 'jpeg', quality: 90 });
      }
    }
    await page.goto('/status?theme=bento&scenario=parallel&at=36&tier=2');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${root}${name}/settings.jpg`, type: 'jpeg', quality: 90 });
  }
});
