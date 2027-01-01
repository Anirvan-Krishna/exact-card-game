/**
 * Fits the hand-value weights in bot/quick.ts: deals random hands, lets four quick
 * players try to win every round they can, and regresses rounds won on the cards.
 *   node bot/tools/fit-value.ts
 */
import { Sim, count, rng, shuffle } from '../engine.ts';
import { finish, handValue, quickTrump } from '../quick.ts';

const random = rng(1), rows: number[][] = [], y: number[] = [];
for (let n = 0; n < 40000; n++) {
  const g = new Sim();
  shuffle([...Array(52).keys()], random).forEach((c, i) => { g.hands[(i & 3) * 4 + ((c / 13) | 0)] |= 1 << (c % 13); });
  const v = [0, 1, 2, 3].map((s) => handValue(g.hands, s * 4) + random() * 0.5);
  const chooser = v.indexOf(Math.max(...v));
  g.trump = quickTrump(g.hands, chooser * 4);
  for (let s = 0; s < 4; s++) {
    const f = [1, 0, 0, 0, 0, 0, 0];
    for (let x = 0; x < 4; x++) {
      const m = g.hands[s * 4 + x];
      for (let r = 8; r < 13; r++) f[r - 7] += (m >> r) & 1;
      f[6] += Math.max(0, count(m) - 3);
    }
    rows.push(f);
  }
  for (let s = 0; s < 4; s++) g.bids[s] = Math.round(v[s]);
  finish(g);
  y.push(...g.won);
}
const k = rows[0].length, a = Array.from({ length: k }, () => Array(k + 1).fill(0));
rows.forEach((f, i) => { for (let p = 0; p < k; p++) { for (let q = 0; q < k; q++) a[p][q] += f[p] * f[q]; a[p][k] += f[p] * y[i]; } });
for (let p = 0; p < k; p++) for (let q = 0; q < k; q++) if (q !== p) {
  const m = a[q][p] / a[p][p];
  for (let c = p; c <= k; c++) a[q][c] -= m * a[p][c];
}
const w = a.map((r, i) => r[k] / r[i]);
const residual = Math.sqrt(rows.reduce((s, f, i) => s + (y[i] - f.reduce((t, x, j) => t + x * w[j], 0)) ** 2, 0) / rows.length);
console.log('base', w[0].toFixed(2), '10 J Q K A', w.slice(1, 6).map((x) => x.toFixed(2)).join(' '), 'long', w[6].toFixed(2), 'residual', residual.toFixed(2));
