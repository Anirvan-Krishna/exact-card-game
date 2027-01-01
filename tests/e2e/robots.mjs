/**
 * One person and three bots: the bots must appear as robot heads, never on video.
 * Usage: npm run test:e2e:robots [screenshot folder]     NO_VIDEO=1 = a site without video
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { DEV_SETTINGS, startLiveKit } from '../../dev/livekit.mjs';
import { FAKE_DEVICES, facesClearOfCards, joinVideo, seesFaces } from './video-helpers.mjs';

const shots = process.argv[2] ?? join(tmpdir(), 'exact-card-game-shots');
mkdirSync(shots, { recursive: true });
const withVideo = !process.env.NO_VIDEO;
const port = withVideo ? 5196 : 5195;
const livekit = withVideo ? await startLiveKit(7980) : null;
Object.assign(process.env, DEV_SETTINGS, {
  LIVEKIT_URL: livekit?.url ?? '', VITE_LIVEKIT_URL: livekit?.url ?? '', VITE_SUPABASE_URL: '', VITE_SUPABASE_KEY: '',
});
const server = await createServer({ configLoader: 'native', server: { port, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', args: FAKE_DEVICES });
let bots, failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  page.setDefaultTimeout(20_000);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const robots = page.getByRole('img', { name: /\(bot\), computer player$/ });
  await page.goto(`http://localhost:${port}/`);
  await page.fill('[name=nickname]', 'Mina');
  await page.fill('[name=pin]', '1234');
  await button('Create room').click();
  const code = await page.locator('.big-code').innerText();
  bots = spawn(process.execPath, ['dev/bots.mjs', code, `http://localhost:${port}`], { env: { ...process.env, BOT_SPEED: '4' } });
  await robots.nth(2).waitFor();
  assert.equal(await button('Join video').count(), withVideo ? 1 : 0);
  if (withVideo) await joinVideo(page);
  await button('Shuffle and deal').click();
  await page.locator('.in-hand').nth(12).waitFor();
  await page.locator('.bids').waitFor();
  await page.waitForTimeout(800);

  const check = async (name) => {
    assert.equal(await robots.count(), 3);
    assert.equal(await page.locator('.video-tile svg.robot').count(), 3);
    await seesFaces(page, withVideo ? 1 : 0); // only the person is ever on video
    await facesClearOfCards(page);
    await page.screenshot({ path: join(shots, `robots-${withVideo ? 'video' : 'plain'}-${name}.png`) });
    console.log(`ok ${name}: three robot heads, ${withVideo ? 'one real picture' : 'no video'}, nothing covered`);
  };
  await check('laptop');
  const tile = page.locator(".video-tile[data-side='1']");
  const before = await tile.boundingBox();
  await page.mouse.move(before.x + 40, before.y + 40);
  await page.mouse.down();
  await page.mouse.move(before.x + 140, before.y + 60, { steps: 5 });
  await page.mouse.up();
  assert.ok(Math.abs((await tile.boundingBox()).x - before.x - 100) < 3);
  await button('Reset layout').click();
  assert.ok(Math.abs((await tile.boundingBox()).x - before.x) < 2);
  console.log('ok a robot head can be moved, and reset');
  await page.setViewportSize({ width: 390, height: 780 });
  await page.waitForTimeout(700);
  await check('phone');
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  bots?.kill();
  await browser.close();
  await server.close();
  livekit?.stop();
  process.exit(failed ? 1 : 0);
}
