/**
 * Finds the best spite value (lambda) by playing the same deals with several values.
 *   npm run bot:spite -- --estimate [games]   how long the full run would take
 *   npm run bot:spite -- [games]              the run; writes docs/bot/spite.json and plots
 *
 * Three settings: against three strong bots, against three simple bots, and four
 * identical bots at one table.
 *
 * The rule, fixed before running: among the values whose own win rate against strong
 * bots is not measurably below the highest one, take the value where opponents win
 * least. The pick is then checked on new deals that played no part in choosing it.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CORES, mean, play, type Lineup, type Row } from './pool.ts';
import { lineChart } from './plot.ts';

export const VALUES = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3]; // must stay below 1/3
const W = { worlds: 80 }, REFERENCE = 0.25;
const TABLES = {
  strong: (v: number): Lineup => ({ name: `strong ${v}`, me: { spite: v, ...W }, others: { spite: REFERENCE, ...W } }),
  simple: (v: number): Lineup => ({ name: `simple ${v}`, me: { spite: v, ...W }, others: 'simple' }),
  four: (v: number): Lineup => ({ name: `four ${v}`, me: { spite: v, ...W }, others: { spite: v, ...W }, table: true }),
};
type Setting = keyof typeof TABLES;
const SETTINGS = Object.keys(TABLES) as Setting[];
const folder = new URL('../../docs/bot/', import.meta.url);
const pct = (x: { mean: number; margin: number }) => `${(100 * x.mean).toFixed(1)} ± ${(100 * x.margin).toFixed(1)}`;

const args = process.argv.slice(2), games = Number(args.find((a) => /^\d+$/.test(a)) ?? 2000);
/** The strong setting decides, so it gets the most games; the other two are for context. */
const COUNT: Record<Setting, number> = { strong: games, simple: games / 2, four: games / 2 };
const lineups = (s: Setting) => VALUES.map(TABLES[s]);

if (args.includes('--estimate')) {
  const sample = 120, cost: number[] = [];
  for (const s of SETTINGS) {
    const t = performance.now();
    await play(lineups(s), 900_000, sample);
    cost.push((performance.now() - t) / 1000 / sample / VALUES.length); // seconds per game
  }
  const sweep = SETTINGS.reduce((a, s, i) => a + cost[i] * COUNT[s] * VALUES.length, 0);
  const [least, most] = [2, 4].map((n) => (sweep + n * games * cost[0]) / 60); // 2 to 4 values are re-checked
  console.log(`${CORES} games at a time, ${VALUES.length} values: about ${least.toFixed(0)} to ${most.toFixed(0)} minutes`);
  process.exit();
}
if (args.includes('--plot')) { draw(JSON.parse(readFileSync(new URL('spite.json', folder), 'utf8'))); process.exit(); }

const started = performance.now();
const rows = { strong: [], simple: [], four: [] } as Record<Setting, Row[][]>;
for (const s of SETTINGS) {
  rows[s] = VALUES.map(() => []);
  for (let done = 0; done < COUNT[s]; done += 500) { // in slices, to report progress
    (await play(lineups(s), done, Math.min(500, COUNT[s] - done))).forEach((p, i) => rows[s][i].push(...p));
    console.log(`${s}: ${Math.min(COUNT[s], done + 500)} of ${COUNT[s]} games per value, ${((performance.now() - started) / 1000).toFixed(0)} s`);
  }
}
const measures = {
  win: (r: Row) => r.win, opponent: (r: Row) => r.others / 3, allLose: (r: Row) => +(r.win + r.others === 0),
  winners: (r: Row) => r.win + r.others,
};
const get = (s: Setting, v: number) => rows[s][VALUES.indexOf(v)];
const group = (s: Setting) => (s === 'four' ? 1 : 4);
const summary = Object.fromEntries(SETTINGS.map((s) => [s, VALUES.map((v) => ({
  spite: v, ...Object.fromEntries(Object.entries(measures).map(([k, f]) => [k, mean(get(s, v).map(f), group(s))])),
}))])) as Summary['summary'];

// The rule. Differences are taken game by game on the same deals, which is far more precise.
const highest = summary.strong.reduce((a, b) => (b.win.mean > a.win.mean ? b : a)).spite;
const behind = VALUES.map((v) => mean(get('strong', highest).map((r, i) => r.win - get('strong', v)[i].win)));
const fine = VALUES.filter((_, i) => behind[i].mean <= behind[i].margin);
const pick = fine.reduce((a, b) => {
  const at = (v: number) => summary.strong[VALUES.indexOf(v)].opponent.mean;
  return at(b) < at(a) ? b : a;
});
console.log(`\nhighest own win rate at ${highest}; not measurably worse: ${fine.join(', ')}; pick: ${pick}`);

// New deals, used only now.
const rivals = [...new Set([pick, 0, REFERENCE, highest])];
const fresh = await play(rivals.map(TABLES.strong), 1_000_000, games);
const check = rivals.slice(1).map((v, i) => ({
  against: v,
  win: mean(fresh[0].map((r, k) => r.win - fresh[i + 1][k].win)),
  opponent: mean(fresh[0].map((r, k) => (r.others - fresh[i + 1][k].others) / 3)),
}));
interface Stat { mean: number; margin: number }
interface Point { spite: number; win: Stat; opponent: Stat; allLose: Stat; winners: Stat }
interface Summary {
  games: Record<Setting, number>; worlds: number; seconds: number; reference: number; highest: number; notWorse: number[]; pick: number;
  summary: Record<Setting, Point[]>; checkGames: number; check: { against: number; win: Stat; opponent: Stat }[];
}
const result: Summary = {
  games: COUNT, worlds: W.worlds, seconds: Math.round((performance.now() - started) / 1000), reference: REFERENCE, highest, notWorse: fine, pick,
  summary, checkGames: games, check,
};
for (const s of SETTINGS) {
  console.log(`\n${s}`.padEnd(9), 'bot wins %'.padEnd(13), 'an opponent wins %'.padEnd(20), 'all lose %'.padEnd(13), 'winners per game');
  for (const p of summary[s]) console.log(String(p.spite).padEnd(8), pct(p.win).padEnd(13), pct(p.opponent).padEnd(20), pct(p.allLose).padEnd(13), `${p.winners.mean.toFixed(3)} ± ${p.winners.margin.toFixed(3)}`);
}
console.log(`\ncheck on ${games} new games per value, pick ${pick} minus:`);
for (const c of check) console.log(`  ${c.against}: own wins ${pct(c.win)}, an opponent's wins ${pct(c.opponent)} points`);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL('spite.json', folder), `${JSON.stringify(result, null, 1)}\n`);
draw(result);

function draw(r: Summary): void {
  const note = (s: Setting) => `${r.games[s].toLocaleString('en')} games per value on the same deals. Bars show the 95% margin.`;
  const points = (s: Setting, k: 'win' | 'opponent' | 'allLose') => r.summary[s].map((p) => ({ x: p.spite, y: 100 * p[k].mean, margin: 100 * p[k].margin }));
  const save = (name: string, svg: string) => writeFileSync(new URL(name, folder), svg);
  const both = (s: Setting) => [
    { title: 'The bot wins', points: points(s, 'win') },
    { title: 'An average opponent wins', points: points(s, 'opponent') },
  ];
  save('spite-strong.svg', lineChart('Spite against three strong bots', note('strong'), both('strong'), r.pick));
  save('spite-simple.svg', lineChart('Spite against three simple bots', note('simple'), both('simple'), r.pick));
  save('spite-four.svg', lineChart('Four identical strong bots', note('four'), [
    { title: 'Everyone loses', points: points('four', 'allLose') },
    { title: 'An average player wins', points: points('four', 'win') },
  ], r.pick));
}
