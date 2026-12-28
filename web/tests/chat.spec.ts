import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// The Chat page against the simulation server's scripted Hermes. Nothing here reaches a real one.
const box = (page: Page) => page.getByLabel('Message Kit');
const status = (page: Page) => page.locator('.chat-status');
const log = (page: Page) => page.getByRole('region', { name: 'Conversation' });
const title = (page: Page) => page.locator('.chat-title');
const rows = (page: Page) => page.locator('#chat-rows li');
const garden = 'Plan the fixture garden and review every seasonal bed now';

async function open(page: Page) {
  await page.goto('/chat');
  await expect(box(page)).toBeVisible();
  await expect(status(page)).toHaveAttribute('data-stage', /idle|note/);
}
async function send(page: Page, text: string) {
  await box(page).fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
}
const finished = (page: Page) => expect(status(page)).toHaveAttribute('data-stage', 'done', { timeout: 20_000 });

test('a request names each stage in one place, and the message box never moves', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await open(page);
  const before = await page.locator('.composer').boundingBox();
  await page.evaluate(() => {
    const seen: string[] = []; const boxes = new Set<string>();
    Object.assign(window, { seen, boxes });
    const look = () => {
      const stage = document.querySelector<HTMLElement>('.chat-status')!.dataset.stage!;
      if (seen.at(-1) !== stage) seen.push(stage);
      const { y, height } = document.querySelector('.composer')!.getBoundingClientRect();
      boxes.add(`${y} ${height}`);
      requestAnimationFrame(look);
    };
    look();
  });
  await box(page).fill('Run the parallel checks');
  await page.keyboard.press('Enter');
  await expect(status(page)).toContainText('3 steps running');
  await expect(log(page).locator('.steps li')).toHaveCount(3);
  await finished(page);
  const { seen, boxes } = await page.evaluate(() => { const it = window as unknown as { seen: string[]; boxes: Set<string> }; return { seen: it.seen, boxes: [...it.boxes] }; });
  expect(seen.filter((stage, index) => seen.indexOf(stage) === index).filter(stage => stage !== 'idle')).toEqual(['sending', 'waiting', 'working', 'replying', 'done']);
  expect(boxes).toHaveLength(1);
  expect(await page.locator('.composer').boundingBox()).toEqual(before);
  await expect(log(page).locator('.steps li')).toHaveText([/Read .*plan\.md/, /fixture-check/, /tulips/]);
  expect(await log(page).locator('.steps li').evaluateAll(items => items.map(item => item.getAttribute('data-status')))).toEqual(['done', 'failed', 'done']);
  await expect(log(page).getByRole('table')).toBeVisible();
  await expect(log(page).getByRole('link', { name: 'the example site' })).toHaveAttribute('rel', 'noopener noreferrer');
  // The words happened around the steps, in that order.
  expect(await log(page).locator('.chat-column > *').evaluateAll(items => items.map(item => item.className))).toEqual(['you', 'kit', 'steps', 'kit', 'kit']);
});

test('text being read stays put while steps settle and a reply streams', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 700 });
  await open(page);
  await send(page, 'A long reply please');
  await expect(status(page)).toHaveAttribute('data-stage', 'replying');
  await expect(log(page).getByText('Part 4', { exact: true })).toBeAttached();
  await log(page).hover();
  await page.mouse.wheel(0, -4000);
  await expect(page.getByRole('button', { name: 'Latest' })).toBeVisible();
  const paragraph = log(page).getByText('Part 1', { exact: true });
  const y = (await paragraph.boundingBox())!.y;
  const height = await log(page).evaluate(it => it.scrollHeight);
  await expect.poll(() => log(page).evaluate(it => it.scrollHeight)).toBeGreaterThan(height + 200);
  expect((await paragraph.boundingBox())!.y).toBe(y);
  await finished(page);
  expect((await paragraph.boundingBox())!.y).toBe(y);
  await page.getByRole('button', { name: 'Latest' }).click();
  expect(await log(page).evaluate(it => it.scrollHeight - it.scrollTop - it.clientHeight)).toBeLessThan(3);
});

test('the picker shows whole titles, previews by arrow key, and Escape returns', async ({ page }) => {
  await open(page);
  await box(page).fill('A draft for a new chat');
  for (const [width, height] of [[1180, 820], [1024, 720]] as const) {
    await page.setViewportSize({ width, height });
    await title(page).click();
    const row = rows(page).filter({ hasText: garden }).locator('.row-title');
    await expect(row).toBeVisible();
    expect(await row.evaluate(it => it.scrollWidth <= it.clientWidth && it.clientHeight < 30)).toBe(true);
    await page.getByLabel('Find a chat by title').fill('garden seasonal');
    await expect(rows(page)).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    await expect(title(page)).toContainText(garden);
    await expect(log(page).getByRole('table')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.chat-picker')).toHaveCount(0);
    await expect(title(page)).toContainText('New chat');
    await expect(box(page)).toHaveValue('A draft for a new chat');
  }
  // Enter stays in the chat being looked at, which has its own draft.
  await title(page).click();
  await page.getByLabel('Find a chat by title').fill('project notes');
  await expect(rows(page)).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(title(page)).toContainText('Fixture project notes');
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveValue('');
  await page.getByRole('button', { name: 'New chat' }).click();
  await expect(box(page)).toHaveValue('A draft for a new chat');
});

test('on a phone the list fills the page, a tap opens a chat, and older chats load on request', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await title(page).click();
  await expect(rows(page).first()).toBeVisible();
  await expect(box(page)).toBeHidden();
  const count = await rows(page).count();
  await page.getByRole('button', { name: 'Show older chats' }).click();
  await expect.poll(() => rows(page).count()).toBeGreaterThan(count);
  await page.getByLabel('Source').selectOption('discord');
  await rows(page).filter({ hasText: 'weekly summary' }).click();
  await expect(page.locator('.chat-picker')).toHaveCount(0);
  await expect(log(page)).toContainText('All fixture tasks are done.');
  await expect(status(page)).toContainText('Discord chats are read-only here');
  await expect(box(page)).toBeDisabled();
});

test('a reply keeps going through other chats, other pages and a reload', async ({ page }) => {
  await open(page);
  await send(page, 'A long reply that survives');
  await expect(status(page)).toHaveAttribute('data-stage', 'replying');
  await page.getByRole('link', { name: 'Status' }).click();
  await expect(page.locator('.status-body')).toBeVisible();
  await page.getByRole('link', { name: 'Chat' }).click();
  await expect(log(page).getByText('Part 2', { exact: true })).toBeAttached();
  await title(page).click();
  await page.getByLabel('Find a chat by title').fill('project notes');
  await expect(rows(page)).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await expect(title(page)).toContainText('Fixture project notes');
  await page.keyboard.press('Escape');
  await expect(log(page)).toContainText('A long reply that survives');
  await page.reload();
  await expect(log(page)).toContainText('A long reply that survives');
  await finished(page);
  await expect(log(page).locator('.you')).toHaveCount(1);
  await expect(log(page).getByRole('heading', { level: 3 })).toHaveCount(24);
});

test('Stop ends the request, and a lost connection says so without losing anything', async ({ page, context }) => {
  await open(page);
  await send(page, 'Start the slow task');
  await expect(status(page)).toContainText('1 step running');
  await box(page).fill('A thought for later');
  await page.keyboard.press('Enter');
  await expect(box(page)).toHaveValue('A thought for later');
  await context.setOffline(true);
  await expect(status(page)).toContainText('Reconnecting · Kit may still be working');
  await context.setOffline(false);
  await expect(status(page)).toContainText('1 step running', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Stop Kit' }).click();
  await expect(status(page)).toContainText(/Stopped after/);
  await expect(log(page).locator('.steps li')).toHaveAttribute('data-status', 'stopped');
  await expect(box(page)).toHaveValue('A thought for later');
});

test('a question and a failure are both plain, and a failure stays', async ({ page }) => {
  await open(page);
  await send(page, 'Please ask me something');
  await expect(status(page)).toContainText('Kit has a question · open Hermes Web');
  await finished(page);
  await send(page, 'Now fail');
  await expect(status(page)).toHaveAttribute('data-stage', 'failed');
  await expect(log(page)).toContainText('Kit could not finish this one.');
});

test('100,000 characters survive a reload and send once; more goes in parts', async ({ page }) => {
  await open(page);
  const text = `START ${'fixture words '.repeat(7142)}END`.slice(0, 99_990) + ' LAST-WORD';
  expect(text).toHaveLength(100_000);
  await box(page).fill(text);
  await page.getByRole('button', { name: 'Expand message box' }).click();
  expect((await box(page).boundingBox())!.height).toBeGreaterThan(350);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(box(page)).toHaveValue(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await finished(page);
  await expect(log(page).locator('.you')).toHaveCount(1);
  await expect(log(page).locator('.you')).not.toContainText('LAST-WORD');
  await page.getByRole('button', { name: 'Show all 100,000 characters' }).click();
  await expect(log(page).locator('.you')).toContainText('LAST-WORD');
  await box(page).fill(`${text} and more`);
  await expect(page.locator('.part-note')).toContainText('2 numbered parts');
  await page.getByRole('button', { name: 'Send part 1 of 2' }).click();
  await finished(page);
  await expect(box(page)).toHaveValue(/and more$/);
  await page.getByRole('button', { name: 'Send part 2 of 2' }).click();
  await expect(log(page).locator('.you')).toHaveCount(3);
  await expect(box(page)).toHaveValue('');
});

test('replies never run markup or load images', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', request => { if (request.url().includes('tracker.example')) outside.push(request.url()); });
  await open(page);
  await send(page, 'Something unsafe');
  await finished(page);
  await expect(log(page).getByRole('link', { name: 'Image: Remote' })).toBeVisible();
  await expect(log(page).locator('img, script')).toHaveCount(0);
  expect(await log(page).locator('a').evaluateAll(links => links.map(link => link.getAttribute('href')))).not.toContain('javascript:window.unsafe=1');
  expect(await page.evaluate(() => 'unsafe' in window)).toBe(false);
  expect(outside).toEqual([]);
});

test('every size fits: nothing overlaps, and Send stays in view', async ({ page }) => {
  await open(page);
  for (const [width, height] of [[1470, 956], [1180, 820], [1024, 720], [744, 1133], [390, 844], [385, 595], [320, 640]] as const) {
    await page.setViewportSize({ width, height });
    const label = `${width}x${height}`;
    await expect(page.getByRole('button', { name: 'Send', exact: true }), label).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight), label).toBe(true);
    const links = (await page.locator('.page-switch').boundingBox())!;
    const gear = (await page.getByRole('button', { name: 'Settings', exact: true }).boundingBox())!;
    expect(links.x, label).toBeGreaterThanOrEqual(0);
    expect(links.x + links.width, label).toBeLessThanOrEqual(gear.x);
  }
});

test('a call blocks Chat here but not in a new tab; Talk can hand a chat over', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('/');
  await page.getByRole('button', { name: 'New conversation' }).click();
  const chat = page.getByRole('link', { name: 'Chat', exact: true });
  await expect(chat).toHaveAttribute('aria-disabled', 'true');
  await expect(chat).toHaveAccessibleDescription('End the call to open Chat');
  await chat.click({ force: true });
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('status').filter({ hasText: 'End the call to open Chat' })).toBeVisible();
  await page.getByRole('button', { name: /End conversation|Cancel setup/ }).click();
  await expect(chat).not.toHaveAttribute('aria-disabled', 'true');

  const list = await (await page.request.get('/api/chat/conversations')).json() as { rows: { ref: string; title: string }[] };
  const { ref } = list.rows.find(row => row.title === 'Fixture project notes')!;
  const handle = 'H'.repeat(43);
  await page.route('**/api/conversations**', route => route.fulfill({ json: route.request().url().includes(handle)
    ? { messages: [{ role: 'you', text: 'Hi' }], handle, continueHandle: handle }
    : { rows: [{ handle, title: 'Fixture project notes', lastActiveAt: Date.now(), running: false, fromTalk: true }] } }));
  await page.route('**/api/chat/ref/**', route => route.fulfill({ json: { ref } }));
  await page.reload();
  await page.getByRole('button', { name: /Fixture project notes/ }).click();
  await page.getByRole('button', { name: 'Open in Chat' }).click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(log(page)).toContainText('Three open items remain.');
});

test('the context meter sits in the message box, grows with replies and fits a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await open(page);
  const meter = page.getByRole('meter', { name: 'Context used' });
  await expect(meter).toHaveCount(0); // nothing measured yet, so nothing is claimed
  const before = await page.locator('.composer .box').boundingBox();
  await send(page, 'A first fixture message');
  await finished(page);
  await expect(meter).toContainText(/\d+k \/ 272k · \d+%/);
  expect((await page.locator('.composer .box').boundingBox())!.height).toBe(before!.height);
  await title(page).click();
  await rows(page).filter({ hasText: 'long history' }).click();
  await expect(meter).toContainText('62% · summarized 1×');
  await expect(meter).toHaveAttribute('data-level', 'filling');
  await title(page).click(); // close the list, which covers the box on a phone
  await page.setViewportSize({ width: 320, height: 640 });
  await box(page).fill('x'.repeat(60_000));
  await expect(meter).toContainText('62%');
  const sendBox = (await page.locator('.box-button.send').boundingBox())!;
  expect(sendBox.x + sendBox.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
