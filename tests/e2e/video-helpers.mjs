/** Shared by the browser tests that use live video. */
import assert from 'node:assert/strict';

/** Edge and Chrome can stand in a moving test picture and beeps for real devices. */
export const FAKE_DEVICES = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];

export async function joinVideo(page) {
  await page.getByRole('button', { name: 'Join video', exact: true }).click();
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await page.getByRole('button', { name: /^(End video|Video)$/ }).first().waitFor();
}

/** Waits until exactly `n` seats show a picture that is really moving. */
export async function seesFaces(page, n) {
  const times = () => page.locator('.cutout video').evaluateAll((els) => els.map((v) => (v.videoWidth > 0 ? v.currentTime : -1)));
  for (let i = 0; i < 40; i++) {
    const before = await times();
    await page.waitForTimeout(400);
    const after = await times();
    if (after.length === n && before.length === n && after.every((t, k) => t > before[k] && before[k] >= 0)) return;
  }
  assert.fail(`expected ${n} moving pictures, got ${JSON.stringify(await times())}`);
}

/** No face may cover a card in the hand or the middle, or a bid button. */
export async function facesClearOfCards(page) {
  const hits = await page.evaluate(() => {
    const boxes = (s) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect());
    const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    return ['.in-hand', '.in-middle', '.felt > .panel button', '.video-controls button'].filter((s) =>
      boxes('.table-page .cutout').some((c) => boxes(s).some((b) => b.width && hit(c, b))));
  });
  assert.deepEqual(hits, [], 'faces overlap');
}
