/**
 * Live video in four real browsers, with LiveKit's own server on this computer.
 * Usage: npm run test:e2e:video [screenshot folder]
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
const livekit = await startLiveKit(7990);
Object.assign(process.env, DEV_SETTINGS, {
  LIVEKIT_URL: livekit.url, VITE_LIVEKIT_URL: livekit.url, VITE_SUPABASE_URL: '', VITE_SUPABASE_KEY: '',
});
const server = await createServer({ configLoader: 'native', server: { port: 5197, strictPort: true }, logLevel: 'error' });
await server.listen();
const base = 'http://localhost:5197';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', args: FAKE_DEVICES });
const problems = [];
const button = (p, name) => p.getByRole('button', { name, exact: true });
const cutout = (p, name) => p.getByRole('img', { name: new RegExp(`^${name},`) });
const shot = (p, name) => p.screenshot({ path: join(shots, `video-${name}.png`) });
const post = async (path, user, body = {}) => {
  const r = await fetch(`${base}/__local${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'x-user': user ?? '' } });
  return { status: r.status, body: await r.json() };
};

/** A voice-like sound: the browser's own fake beeps are too short to count as speech. */
function talking() {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (want) => {
    const stream = await real(want);
    if (!want.audio) return stream;
    const ctx = new AudioContext(); const out = ctx.createMediaStreamDestination();
    const tone = new OscillatorNode(ctx, { type: 'sawtooth', frequency: 160 }); const level = new GainNode(ctx, { gain: 0.5 });
    tone.connect(level).connect(out); tone.start();
    return new MediaStream([...stream.getVideoTracks(), ...out.stream.getAudioTracks()]);
  };
}

async function openRoom() {
  const names = ['Asha', 'Ben', 'Chen', 'Dev'];
  const users = [];
  let code;
  for (const [i, n] of names.entries()) {
    users.push((await post('/session')).body);
    const who = { p_nickname: n, p_pin: `100${i}` };
    const r = await post(`/rpc/${i ? 'join_room' : 'create_room'}`, users[i], i ? { p_code: code, ...who } : who);
    code ??= r.body.code;
  }
  const open = async (user, phone, script) => {
    const context = await browser.newContext(phone
      ? { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 760 } });
    if (script) await context.addInitScript(script);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto(`${base}/#watch=${user}`);
    await page.locator('.big-code, .felt').first().waitFor();
    return page;
  };
  const pages = await Promise.all(users.map((u, i) => open(u, i === 2, i === 1 ? talking : undefined)));
  return { users, pages, open };
}

/** Room A: preview, sound, the table, mute and camera, then LiveKit itself disappearing. */
async function calling() {
  const { pages } = await openRoom();
  const [asha, ben, chen, dev] = pages;

  // The preview is private.
  await joinVideo(ben);
  await button(asha, 'Join video').click();
  await asha.locator('.preview video').waitFor(); await asha.waitForTimeout(600); await shot(asha, '1-preview');
  assert.equal(await ben.locator('.cutout').count(), 1, 'nobody sees a preview');
  await button(asha, 'Join').click();
  await seesFaces(ben, 2);
  await Promise.all([chen, dev].map(joinVideo));
  await Promise.all(pages.map((p) => seesFaces(p, 4)));
  await shot(asha, '2-lobby');
  console.log('ok: private preview; all four see each other');

  // Sound: three voices each, playing; the ring shows who is speaking.
  for (const p of pages) assert.equal(await p.locator('body > audio').count(), 3);
  assert.ok(await asha.locator('body > audio').evaluateAll((a) => a.every((x) => !x.paused && !x.muted)));
  await asha.locator('.cutout[data-speaking][aria-label^="Ben"]').waitFor();
  console.log('ok: sound plays, speaking ring shows');

  await button(asha, 'Shuffle and deal').click();
  await Promise.all(pages.map((p) => p.getByText(/Your turn to bid|Waiting for Asha to bid/).waitFor()));
  await asha.waitForTimeout(500);
  await Promise.all(pages.map((p) => seesFaces(p, 4)));
  for (const p of pages) await facesClearOfCards(p);
  await shot(asha, '3-table'); await shot(chen, '4-phone');
  await button(chen, 'Video').click(); await shot(chen, '5-phone-menu'); await facesClearOfCards(chen); await button(chen, 'Close').click();
  console.log('ok: the call carries on from the waiting room to the table; faces cover nothing');

  await arranging(asha, chen);

  await button(ben, 'Mute').click();
  await asha.getByRole('img', { name: 'Ben, camera on, muted' }).waitFor();
  await button(ben, 'Camera off').click();
  await asha.getByRole('img', { name: 'Ben, camera off, muted' }).waitFor(); await shot(asha, '6-muted-camera-off');
  await button(ben, 'Unmute').click(); await button(ben, 'Camera on').click();
  await seesFaces(asha, 4);
  console.log('ok: mute and camera off/on reach the others');

  return async () => {
    await button(asha, 'End video').click();
    await cutout(chen, 'Asha').waitFor({ state: 'detached' });
    assert.equal(await asha.locator('.cutout, body > audio').count(), 0);
    livekit.stop();
    await chen.getByText('Video disconnected').waitFor({ timeout: 45_000 });
    assert.equal(await chen.locator('.in-hand').count(), 13, 'the game survives without LiveKit');
    await button(asha, 'Join video').click(); await button(asha, 'Join').click();
    await asha.getByText('Video is unavailable right now').waitFor({ timeout: 45_000 });
    console.log('ok: end video; losing LiveKit leaves the card game untouched');
  };
}

/** Moving and resizing: each video on its own, for this player only, and remembered. */
async function arranging(asha, chen) {
  const tile = (p, side) => p.locator(`.video-tile[data-side='${side}']`);
  const boxes = (p) => Promise.all([0, 1, 2, 3].map((s) => tile(p, s).boundingBox()));
  const mid = (b) => [b.x + b.width / 2, b.y + b.height / 2];
  const drag = async (p, from, dx, dy) => {
    await p.mouse.move(...from); await p.mouse.down();
    await p.mouse.move(from[0] + dx / 2, from[1] + dy / 2, { steps: 4 }); await p.mouse.move(from[0] + dx, from[1] + dy, { steps: 4 });
    await p.mouse.up();
  };
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 2, `${what}: ${a} is not ${b}`);
  const handle = async (p, side) => mid(await tile(p, side).locator('.resize').boundingBox());
  const same = (a, b, what) => { for (const k of ['x', 'y', 'width']) near(a[k], b[k], `${what} ${k}`); };

  assert.equal((await tile(asha, 1).innerText()).trim(), '', 'no name on a video');
  const start = await boxes(asha); const others = await boxes(chen);
  assert.ok(start[1].width >= 120, `bigger than before: ${start[1].width}`);
  await drag(asha, mid(start[1]), 90, 40);
  const moved = await boxes(asha);
  near(moved[1].x, start[1].x + 90, 'moved x'); near(moved[1].y, start[1].y + 40, 'moved y');
  for (const s of [0, 2, 3]) same(moved[s], start[s], `video ${s} stays`);
  await drag(asha, await handle(asha, 1), 30, 30);
  await drag(asha, await handle(asha, 3), -20, -20);
  const sized = await boxes(asha);
  assert.ok(sized[1].width > start[1].width + 60, 'enlarged'); assert.ok(sized[3].width < start[3].width - 40, 'reduced');
  near(mid(sized[1])[0], mid(moved[1])[0], 'grows from its centre'); same(sized[2], start[2], 'video 2 stays');
  await shot(asha, '9-arranged');
  await drag(asha, mid(sized[3]), 3000, -3000);
  const edge = await boxes(asha); const felt = await asha.locator('.felt').boundingBox();
  assert.ok(edge[3].x + edge[3].width <= felt.x + felt.width && edge[3].y >= felt.y, 'stays on the table');
  for (const [s, b] of (await boxes(chen)).entries()) same(b, others[s], 'other players’ screens');

  await tile(asha, 2).focus(); await asha.keyboard.press('ArrowDown'); await asha.keyboard.press('+');
  const keyed = await boxes(asha); near(keyed[2].width, start[2].width + 16, 'keyboard size');
  await asha.reload(); await joinVideo(asha); await seesFaces(asha, 4);
  for (const [s, b] of (await boxes(asha)).entries()) same(b, keyed[s], `remembered ${s}`);
  await button(asha, 'Reset layout').click();
  for (const [s, b] of (await boxes(asha)).entries()) same(b, start[s], `reset ${s}`);

  await drag(chen, mid(others[1]), 60, 40);                     // on the phone too
  await drag(chen, await handle(chen, 1), 20, 20);
  const phone = await boxes(chen); assert.ok(phone[1].width > others[1].width + 35, 'phone resize');
  await shot(chen, '10-phone-arranged');
  console.log('ok: videos move and resize one by one, stay on the table, are remembered, and reset');
}

/** Room B: reloading, a second window, refused permission, and leaving. */
async function comingAndGoing() {
  const { users, pages, open } = await openRoom();
  const [asha, ben, , dev] = pages;
  await Promise.all(pages.map(joinVideo));
  await button(asha, 'Shuffle and deal').click();
  await seesFaces(asha, 4);

  // Reload: the camera does not restart by itself.
  await dev.reload();
  await button(dev, 'Join video').waitFor(); await cutout(asha, 'Dev').waitFor({ state: 'detached' });
  assert.equal(await dev.locator('.cutout').count(), 0);
  await joinVideo(dev); await seesFaces(asha, 4);
  // The same seat in a second window replaces the first.
  const dev2 = await open(users[3]);
  await joinVideo(dev2);
  await dev.getByText('Your video is now on in another window').waitFor();
  await seesFaces(asha, 4);
  console.log('ok: reload needs a click; a second window replaces the first');

  // No camera or microphone: a message, and the player can still watch.
  await dev2.context().close();
  const dev3 = await open(users[3], false, () => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')); });
  await button(dev3, 'Join video').click();
  await dev3.getByText('No camera or microphone available').waitFor(); await shot(dev3, '7-refused');
  await button(dev3, 'Join').click();
  await seesFaces(dev3, 3); await asha.getByRole('img', { name: 'Dev, camera off, muted' }).waitFor();
  console.log('ok: refused permission is explained and the player can still watch');

  // Passes: only for seated players. A tab that ignores leaving is removed.
  const outsider = (await post('/session')).body;
  assert.equal((await post('/video', outsider, { action: 'join' })).body.message, 'not_member');
  await ben.route('**/__local/**', (r) => r.abort());          // Ben's tab no longer hears about anything
  await post('/rpc/leave_room', users[1]);
  assert.equal((await post('/video', users[1], { action: 'join' })).body.message, 'not_member');
  await cutout(asha, 'Ben').waitFor({ state: 'detached' });
  await button(ben, 'Join video').waitFor();                    // LiveKit put Ben's tab out of the call
  await asha.getByText('Game paused').waitFor(); await seesFaces(asha, 2); await shot(asha, '8-paused');
  await ben.unrouteAll();
  console.log('ok: outsiders and leavers get no pass; a leaver is removed; video continues while paused');

}

let failed = false;
try {
  const [loseLiveKit] = await Promise.all([calling(), comingAndGoing()]);
  await loseLiveKit();
} catch (e) {
  failed = true; console.error(e);
  let i = 0;
  for (const c of browser.contexts()) for (const p of c.pages()) await shot(p, `failure-${i++}`).catch(() => {});
}
await browser.close(); await server.close(); livekit.stop();
if (problems.length) { failed = true; console.error([...new Set(problems)].join('\n')); }
console.log(`screenshots: ${shots}`);
process.exit(failed ? 1 : 0);
