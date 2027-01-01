/**
 * Fills empty seats with the "Add bot" button and plays one full game.
 * Usage: npm run test:e2e:bots [screenshot folder]
 *   PEOPLE=2         two people and two bots (default: one person and three bots)
 *   BASE_URL=https://...   test a deployed site instead of a local server
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const shots = process.argv[2] ?? join(tmpdir(), 'exact-card-game-shots');
mkdirSync(shots, { recursive: true });
const people = Number(process.env.PEOPLE ?? 1);
let base = process.env.BASE_URL, server;
if (!base) {
  Object.assign(process.env, { VITE_SUPABASE_URL: '', VITE_SUPABASE_KEY: '', VITE_LIVEKIT_URL: '' });
  const port = 5190 + people;
  server = await createServer({ configLoader: 'native', server: { port, strictPort: true }, logLevel: 'error' });
  await server.listen();
  base = `http://localhost:${port}`;
}
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const pages = [], replies = [];
let failed = false;
const button = (page, name) => page.getByRole('button', { name, exact: true });
async function open(hash, nickname) {
  const page = await (await browser.newContext({ viewport: pages.length ? { width: 390, height: 780 } : { width: 1280, height: 760 } })).newPage();
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (e) => { console.log('page error', e.message); failed = true; });
  page.on('response', async (r) => {
    if (/\/(bot-turn|__local\/bot)$/.test(r.url()) && r.request().method() === 'POST')
      replies.push([r.status(), await r.text().catch(() => '')]);
  });
  await page.goto(`${base}/${hash}`);
  await page.fill('[name=nickname]', nickname);
  await page.fill('[name=pin]', '1234');
  await page.locator('form button[type=submit], form button.primary').first().click();
  pages.push(page);
  return page;
}
try {
  const host = await open('', 'Mina');
  const code = await host.locator('.big-code').innerText();
  const bots = host.locator('.seats svg.robot');
  for (let seat = 4; seat > people; seat--) await button(host, `Add bot to seat ${seat}`).click();
  await bots.nth(3 - people).waitFor();
  await host.screenshot({ path: join(shots, `add-bots-${people}-lobby.png`) });
  await host.getByRole('button', { name: /^Remove / }).first().click();   // change your mind
  await bots.nth(3 - people).waitFor({ state: 'detached' });
  await button(host, `Add bot to seat ${people + 1}`).click();
  await bots.nth(3 - people).waitFor();
  if (people === 2) {
    const friend = await open(`#${code}`, 'Omar');
    await friend.locator('.seats').waitFor();
    await friend.screenshot({ path: join(shots, 'add-bots-phone-lobby.png') });
  }
  console.log('ok bots added and removed');
  await button(host, 'Shuffle and deal').click();

  const started = Date.now();
  const over = () => host.getByRole('button', { name: 'Deal next game' }).isVisible();
  while (!(await over())) {
    assert.ok(Date.now() - started < 240_000, 'the game stalled');
    for (const page of pages) {
      const choice = page.locator('.bids button:enabled, .trumps button:enabled, button.in-hand:enabled, .in-hand button:enabled').first();
      if (await page.locator('.status[data-mine]').count() && await choice.count()) await choice.click({ timeout: 2000, force: true }).catch(() => {});
    }
    await host.waitForTimeout(250);
  }
  await host.screenshot({ path: join(shots, `add-bots-${people}-end.png`) });
  console.log(`ok full game in ${Math.round((Date.now() - started) / 1000)}s`);
  assert.ok(replies.every(([status, text]) => status === 200 && /^\{"played":(true|false)\}$/.test(text)), JSON.stringify(replies.find((r) => r[0] !== 200)));
  const played = replies.filter((r) => r[1].includes('true')).length;
  console.log(`ok ${played} bot moves from ${replies.length} requests, and no cards in any reply`);
  for (const page of pages) {
    await button(page, 'Leave').click();
    await page.locator('dialog .danger').click();
    await page.locator('.home').waitFor();
  }
  console.log('ok everyone left');
} catch (e) {
  failed = true;
  console.error(e);
  for (const [i, p] of pages.entries()) await p.screenshot({ path: join(shots, `add-bots-failed-${i}.png`) }).catch(() => {});
}
await browser.close();
await server?.close();
process.exit(failed ? 1 : 0);
