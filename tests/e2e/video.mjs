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
