/**
 * Dev only: puts computer players on video. Each opens the real site in a hidden
 * browser, borrowing a bot's seat, with a drawn face in place of a camera.
 */
import { chromium } from 'playwright-core';

/** Runs inside the hidden page: replaces the camera with an animated drawing. */
function drawnCamera({ skin, hair, shirt }) {
  navigator.mediaDevices.getUserMedia = async (want) => {
    const stream = new MediaStream();
    if (want.video) {
      const c = Object.assign(document.createElement('canvas'), { width: 320, height: 240 });
      const g = c.getContext('2d');
      const disc = (x, y, rx, ry, fill) => { g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
      let t = Math.random() * 100;
      setInterval(() => {
        t += 0.06;
        const x = 160 + Math.sin(t) * 9;
        const y = 116 + Math.sin(t * 1.7) * 4;
        g.fillStyle = '#c9d6dc'; g.fillRect(0, 0, 320, 240);
        disc(160, 262, 104, 76, shirt); disc(x, y - 14, 63, 70, hair); disc(x, y, 53, 64, skin);
        g.fillStyle = hair; g.fillRect(x - 46, y - 58, 92, 20);
        const blink = t % 5 < 0.2 ? 1 : 7;
        for (const side of [-21, 21]) disc(x + side, y - 8, 6, blink, '#222');
        disc(x, y + 30, 17, 4 + Math.abs(Math.sin(t * 2)) * 5, '#8d3b3b');
      }, 60);
      stream.addTrack(c.captureStream(16).getVideoTracks()[0]);
    }
    if (want.audio) stream.addTrack(new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0]); // silent
    return stream;
  };
}
const LOOKS = [
  { skin: '#c98d62', hair: '#2b1b12', shirt: '#2f6f9f' },
  { skin: '#f0c9a4', hair: '#7a4a21', shirt: '#a8452f' },
  { skin: '#8a5a3c', hair: '#15110f', shirt: '#4d7a3a' },
];

export async function showFaces(base, users) {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
  await Promise.all(users.map(async (user, i) => {
    const context = await browser.newContext({ viewport: { width: 700, height: 600 }, reducedMotion: 'reduce' });
    await context.addInitScript(drawnCamera, LOOKS[i % LOOKS.length]);
    const page = await context.newPage();
    await page.goto(`${base}/#watch=${user}`);
    await page.getByRole('button', { name: 'Join video' }).click();
    await page.getByRole('button', { name: 'Join', exact: true }).click();
    await page.getByRole('button', { name: 'End video' }).waitFor();
  }));
  return () => browser.close();
}
