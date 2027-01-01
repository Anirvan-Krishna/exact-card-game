/**
 * Moves the bot towards equilibrium.   npm run bot:mix [random games] [check games]
 *
 * 1. Random tables of eight versions show how well each does against each other.
 * 2. From that, find a mix from which no version would gain by switching.
 * 3. Measure it directly on new deals: every version plays against three opponents
 *    drawn from the mix. epsilon = the best version's score minus the mix's own score.
 *
 * Everyone is judged by one score: own win - 0.15 x opponents who win.
 * This is an equilibrium among these versions only, not of the whole game.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { DEFAULTS } from '../decide.ts';
import { VERSIONS } from '../mix.ts';
import { CORES, mean, play, type Lineup, type Row } from './pool.ts';

const [games = 16000, check = 2000] = process.argv.slice(2).map(Number);
const W = { worlds: 80 }, n = VERSIONS.length;
const versions = VERSIONS.map((v) => ({ ...v.settings, ...W }));
const score = (win: number, others: number) => win - DEFAULTS.spite * others;
const started = performance.now(), secs = () => `${((performance.now() - started) / 1000).toFixed(0)} s`;
console.log(`${CORES} games at a time`);

// 1. u(s, o): average score of version s per opponent of version o.
const even = Array(n).fill(1 / n) as number[];
const random = (await play([{ name: 'random', me: {}, others: {}, table: true, draw: { versions, weights: even, everyone: true } }], 2_000_000, games))[0];
console.log(`random tables done, ${secs()}`);
const own = Array.from({ length: n }, () => [0, 0]), pair = own.map(() => Array.from({ length: n }, () => [0, 0]));
const all = [0, 0];
for (const r of random) for (let s = 0; s < 4; s++) {
  const total = r.winners.reduce((a, b) => a + b, 0), u = score(r.winners[s], total - r.winners[s]), v = r.seats[s];
  all[0] += u; all[1]++; own[v][0] += u; own[v][1]++;
  for (let o = 0; o < 4; o++) if (o !== s) { pair[v][r.seats[o]][0] += u; pair[v][r.seats[o]][1]++; }
}
const avg = all[0] / all[1], rows = own.map(([a, b]) => a / b - avg);
const versus = even.map((_, o) => pair.reduce((a, p) => a + p[o][0], 0) / pair.reduce((a, p) => a + p[o][1], 0) - avg);
// What is special about a pairing is mostly noise, so it is shrunk by how much of it is noise.
const extra = pair.map((p, s) => p.map(([a, b], o) => a / b - avg - rows[s] - versus[o]));
const noise = pair.flat().reduce((a, [, b]) => a + 0.25 / b, 0) / (n * n);
const seen = extra.flat().reduce((a, x) => a + x * x, 0) / (n * n);
const keep = Math.max(0, 1 - noise / seen);
// Three opponents each move the score, hence 3 x.
const payoff = extra.map((e, s) => e.map((x) => avg + rows[s] + 3 * keep * x));

// 2. Fictitious play: keep answering the mix so far; the history of answers becomes the mix.
const mix = [...even];
for (let t = 1; t <= 200_000; t++) {
  const u = payoff.map((p) => p.reduce((a, x, o) => a + x * mix[o], 0)), best = u.indexOf(Math.max(...u));
  for (let s = 0; s < n; s++) mix[s] += ((s === best ? 1 : 0) - mix[s]) / (t + 1);
}
const weights = mix.map((x) => (x < 0.02 ? 0 : x)), sum = weights.reduce((a, b) => a + b, 0);
const final = weights.map((x) => Math.round(100 * x / sum) / 100);
console.log(`signal kept in pairings: ${(100 * keep).toFixed(0)}%`);
VERSIONS.forEach((v, s) => console.log(`  ${v.name.padEnd(22)} score on random tables ${(avg + rows[s]).toFixed(3)}   in the mix ${(100 * final[s]).toFixed(0)}%`));

// 3. The honest test, on deals not used above.
const lineups: Lineup[] = versions.map((me, s) => ({ name: VERSIONS[s].name, me, others: {}, draw: { versions, weights: final } }));
const result = await play(lineups, 3_000_000, check);
const u = result.map((r) => r.map((x: Row) => score(x.win, x.others)));
const ofMix = u[0].map((_, i) => final.reduce((a, w, s) => a + w * u[s][i], 0));
const gains = u.map((x) => mean(x.map((y, i) => y - ofMix[i])));
const epsilon = Math.max(0, ...gains.map((g) => g.mean));
console.log(`\nmeasured gain from switching away from the mix, ${check} new games each, ${secs()}`);
gains.forEach((g, s) => console.log(`  ${VERSIONS[s].name.padEnd(22)} ${g.mean.toFixed(3)} ± ${g.margin.toFixed(3)}`));
console.log(`epsilon = ${epsilon.toFixed(3)} (target: 0.03 or less)`);
const folder = new URL('../../docs/bot/', import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL('mix.json', folder), `${JSON.stringify({
  games, check, worlds: W.worlds, epsilon, ofMix: mean(ofMix),
  versions: VERSIONS.map((v, s) => ({ name: v.name, settings: v.settings, random: avg + rows[s], weight: final[s], gain: gains[s] })),
}, null, 1)}\n`);
