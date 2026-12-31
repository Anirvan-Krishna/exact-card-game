/**
 * End-to-end check in real browsers against the offline backend:
 *   Room A: four players (one on a phone-sized screen) play a complete game.
 *   Room B: a player leaves; the others wait; they return; then everyone leaves.
 * VIDEO=1 plays Room A with all four on live video (offline backend, local LiveKit).
 * VIDEO=live does the same on the real Supabase and LiveKit projects; set VITE_LIVEKIT_URL too.
 * OFFLINE=1 ignores .env.local and uses the offline backend.
 * Usage: npm run test:e2e [screenshot folder]. Uses the installed Microsoft Edge
 * (set BROWSER_CHANNEL=chrome for Chrome).
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { DEV_SETTINGS, startLiveKit } from '../../dev/livekit.mjs';
import { FAKE_DEVICES, facesClearOfCards, joinVideo, seesFaces } from './video-helpers.mjs';

const shots = process.argv[2] ?? join(tmpdir(), 'exact-card-game-shots');
mkdirSync(shots, { recursive: true });
const VIDEO = Boolean(process.env.VIDEO);
const PORT = Number(process.env.PORT ?? 5199);
const LIVE = process.env.VIDEO === 'live';
const livekit = VIDEO && !LIVE ? await startLiveKit(7980) : null;
if (livekit) Object.assign(process.env, DEV_SETTINGS, { LIVEKIT_URL: livekit.url, VITE_LIVEKIT_URL: livekit.url });
if ((VIDEO && !LIVE) || process.env.OFFLINE) Object.assign(process.env, { VITE_SUPABASE_URL: '', VITE_SUPABASE_KEY: '' });
const server = await createServer({ configLoader: 'native', server: { port: PORT, strictPort: true }, logLevel: 'error' });
await server.listen();
const URL_ = `http://localhost:${PORT}/`;
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', args: VIDEO ? FAKE_DEVICES : [] });
const problems = [];
const WIDE = { width: 1280, height: 760 };
const PHONE = { width: 390, height: 780 };

async function newPlayer(viewport = WIDE) {
  const page = await (await browser.newContext(viewport === PHONE ? { viewport, isMobile: true, hasTouch: true } : { viewport })).newPage();
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()} ${m.location().url}`); });
  await page.goto(URL_);
  return page;
}
const shot = (page, name) => page.screenshot({ path: join(shots, `${name}.png`) });
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function join_(page, code, name, pin) {
  await button(page, 'Join a room').click();
  await page.fill('[name=code]', code);
  await page.fill('[name=nickname]', name);
  await page.fill('[name=pin]', pin);
  await button(page, 'Take a seat').click();
}
async function openRoom(names, viewports = []) {
  const pages = await Promise.all(names.map((_, i) => newPlayer(viewports[i])));
  await pages[0].fill('[name=nickname]', names[0]);
  await pages[0].fill('[name=pin]', '1000');
  await button(pages[0], 'Create room').click();
  const code = await pages[0].locator('.big-code').innerText();
  for (let i = 1; i < 4; i++) {           // one at a time, so seats are predictable
    await join_(pages[i], code, names[i], `${1000 + i}`);
    await pages[i].locator('.big-code').waitFor();
  }
  return { pages, code };
}
const bid = async (page, n) => { await page.locator('.bids button').nth(n).click(); };

async function fullGame() {
  const { pages } = await openRoom(['Asha', 'Ben', 'Chen', 'Dev'], [WIDE, WIDE, PHONE, WIDE]);
  if (VIDEO) {
    await Promise.all(pages.map(joinVideo));
    await Promise.all(pages.map((p) => seesFaces(p, 4)));
  } else assert.equal(await button(pages[0], 'Join video').count(), process.env.VITE_LIVEKIT_URL ? 1 : 0);
  await shot(pages[0], '01-lobby');
  await button(pages[0], 'Shuffle and deal').click();
  await pages[0].getByText('Shuffling').waitFor();
  await pages[0].waitForTimeout(500); await shot(pages[0], '02-shuffle');
  await pages[0].waitForTimeout(3800); await shot(pages[0], '03-deal');

  await bid(pages[0], 4); await bid(pages[1], 3); await bid(pages[2], 3);
  await pages[3].locator('.bids').waitFor();
  assert.ok(await pages[3].locator('.bids button').nth(3).isDisabled(), 'last bidder cannot make 13');
  await shot(pages[3], '04-last-bid');
  await bid(pages[3], 2);
  await pages[0].locator('.trumps').waitFor(); await shot(pages[0], '05-trump');
  await pages[0].locator('.trumps button').first().click();

  for (let n = 0; n < 52; n++) {
    // Whoever has a playable card is the one whose turn it is.
    const seat = await Promise.any(pages.map((p, i) =>
      p.locator('.in-hand[data-playable]').first().waitFor().then(() => i)));
    if (VIDEO && n === 21) {                 // two cards lie in the middle, on opposite or neighbouring sides
      await pages[0].waitForTimeout(900);
      for (const p of pages) await facesClearOfCards(p);
      for (const [w, h] of [[844, 390], [1024, 720], [1600, 900]]) {
        await pages[0].setViewportSize({ width: w, height: h });
        await pages[0].waitForTimeout(900); await shot(pages[0], `06-video-${w}`); await facesClearOfCards(pages[0]);
      }
      await pages[0].setViewportSize(WIDE); await pages[0].waitForTimeout(600);
    }
    if (n === 21) await shot(pages[seat], '06-play');
    if (n === 22) await shot(pages[2], '07-phone');
    const card = pages[seat].locator('.in-hand[data-playable]').first();
    if (seat === 2) {                      // touch: first tap lifts, second plays
      await card.tap({ position: { x: 9, y: 22 } });
      assert.ok(await card.isVisible(), 'one tap does not play a card');
      await card.tap({ position: { x: 9, y: 22 } });
    } else {
      await card.focus();
      await pages[seat].keyboard.press('Enter');
    }
    await pages[seat].locator('.in-hand[data-playable]').first().waitFor({ state: 'detached' });
    if (n === 23) { await pages[0].waitForTimeout(900); await shot(pages[0], '08-round-won'); if (VIDEO) for (const p of pages) await facesClearOfCards(p); }
  }
  for (const p of pages) await p.locator('.result').waitFor();
  if (VIDEO) await Promise.all(pages.map((p) => seesFaces(p, 4)));   // still live after 13 rounds
  await shot(pages[0], '09-result'); await shot(pages[2], '10-result-phone');
  const made = await pages[0].locator('.result tbody td:nth-child(3)').allInnerTexts();
  assert.equal(made.map(Number).reduce((a, b) => a + b), 13, 'rounds made add up to 13');

  await button(pages[1], 'Room stats').click();
  await pages[1].locator('dialog table').first().waitFor(); await shot(pages[1], '11-stats');
  await button(pages[1], 'Close').click();
  await button(pages[1], 'Deal next game').click();
  await pages[1].locator('.bids').waitFor();   // game 2: seat 1 bids first
  console.log('room A: full game played, stats shown, next game dealt');
}

async function leaveAndReturn() {
  const { pages, code } = await openRoom(['Eli', 'Fay', 'Gus', 'Hana']);
  const leave = async (p) => { await button(p, 'Leave').click(); await p.locator('dialog .danger').click(); };
  await button(pages[3], 'Shuffle and deal').click();
  await bid(pages[0], 1);
  await pages[1].locator('.bids').waitFor();
  const cards = () => pages[1].locator('.in-hand').evaluateAll((els) => els.map((e) => e.ariaLabel));
  const before = await cards();

  await leave(pages[1]);
  await pages[1].locator('.home').waitFor();
  await pages[0].getByText('Game paused').waitFor(); await shot(pages[0], '12-paused');
  await button(pages[0], 'Wait in the room').click(); await button(pages[2], 'Wait in the room').click();
  await pages[0].locator('.pause-bar').waitFor(); await shot(pages[0], '13-waiting');

  await join_(pages[1], code, 'Fay', '9999');
  await pages[1].getByText('PIN doesn’t match').waitFor();
  await pages[1].fill('[name=pin]', '1001'); await button(pages[1], 'Take a seat').click();
  await pages[1].locator('.bids').waitFor();
  assert.deepEqual(await cards(), before, 'same hand after returning');
  await pages[0].locator('.pause-bar').waitFor({ state: 'detached' });
  await pages[1].reload();
  await bid(pages[1], 1);                      // a refresh keeps the seat too
  await pages[2].locator('.bids').waitFor();

  for (const [i, p] of pages.entries()) {
    // Once the first has left, the others are shown the "Game paused" choice.
    if (i > 0) await button(p, 'Leave room').click();
    else await button(p, 'Leave').click();
    await p.locator('dialog .danger').click();
    await p.locator('.home').waitFor();
  }
  await join_(pages[0], code, 'Eli', '1000');
  await pages[0].getByText('No room has that code').waitFor();
  console.log('room B: paused, waited, returned to the same hand, then deleted');
}

let failed = false;
try {
  await Promise.all([fullGame(), leaveAndReturn()]);
} catch (e) {
  failed = true;
  console.error(e);
  let i = 0;
  for (const c of browser.contexts()) for (const p of c.pages()) await shot(p, `failure-${i++}`).catch(() => {});
}
await browser.close();
await server.close();
livekit?.stop();
// Rejected moves answer with HTTP 400, which browsers log; the wrong PIN and the
// deleted room above are expected to.
// Signing out of a login the server already deleted answers 403.
const real = problems.filter((p) => !/status of 400|status of 403.*\/auth\/v1\/logout/.test(p));
if (real.length) { failed = true; console.error([...new Set(real)].join('\n')); }
console.log(`screenshots: ${shots}`);
process.exit(failed ? 1 : 0);
