/**
 * Checks the strong bot's behaviour over many games.  npm run bot:verify [games]
 * Each claim compares two versions on the same deals and seats. To save time these games
 * use 80 imagined deals per move, not 200, so the real bot is at least this careful.
 */
import { mean, play, type Lineup, type Row } from './pool.ts';

const games = Number(process.argv[2] ?? 2000);
const W = { worlds: 80 };
const lineups: Lineup[] = [
  { name: 'simple', me: 'simple', others: 'simple' },
  { name: 'strong', me: { ...W }, others: 'simple' },
  { name: 'strong, perfect memory', me: { alpha: 0, ...W }, others: 'simple' },
  { name: 'strong, no spite', me: { spite: 0, ...W }, others: 'simple' },
  { name: 'strong, fixed spite', me: { fade: false, ...W }, others: 'simple' },
  { name: 'strong v strong', me: { ...W }, others: { ...W } },
  { name: 'strong v strong, no spite', me: { spite: 0, ...W }, others: { ...W } },
  { name: 'strong v strong, fixed spite', me: { fade: false, ...W }, others: { ...W } },
  { name: 'simple v strong', me: 'simple', others: { ...W } },
];
const started = performance.now();
const rows = await play(lineups, 0, games);
const by = (name: string) => rows[lineups.findIndex((l) => l.name === name)];
const pct = (x: { mean: number; margin: number }, scale = 100) => `${(x.mean * scale).toFixed(1)} ± ${(x.margin * scale).toFixed(1)}`;

console.log(`${games} games each, ${((performance.now() - started) / 1000).toFixed(0)} s\n`);
console.log('line-up'.padEnd(30), 'bot wins %'.padEnd(14), 'an opponent wins %'.padEnd(20), 'all lose %');
lineups.forEach((l, i) => console.log(l.name.padEnd(30), pct(mean(rows[i].map((r) => r.win))).padEnd(14),
  pct(mean(rows[i].map((r) => r.others / 3))).padEnd(20), pct(mean(rows[i].map((r) => +(r.win + r.others === 0))))));

const four = by('strong v strong');
console.log('\nfour strong bots, winners per game:', [0, 1, 2, 3].map((k) => `${k}: ${(100 * four.filter((r) => r.win + r.others === k).length / games).toFixed(1)}%`).join('  '));

/** Paired difference a - b, over the games where `keep` holds for both. */
function diff(title: string, a: string, b: string, value: (r: Row) => number, keep: (r: Row) => boolean = () => true) {
  const A = by(a), B = by(b), d: number[] = [];
  A.forEach((r, i) => { if (keep(r) && keep(B[i])) d.push(value(r) - value(B[i])); });
  const m = mean(d, keep.length ? 1 : 4);
  console.log(`${title.padEnd(62)} ${pct(m)} points  (${d.length} games)`);
}
console.log('\ndifferences on the same deals');
diff('strength: wins, strong minus simple', 'strong', 'simple', (r) => r.win);
diff('memory: wins, perfect minus fading', 'strong, perfect memory', 'strong', (r) => r.win);
for (const [vs, full, none, fixed] of [['simple', 'strong', 'strong, no spite', 'strong, fixed spite'],
  ['strong', 'strong v strong', 'strong v strong, no spite', 'strong v strong, fixed spite']]) {
  diff(`spite v ${vs}: an opponent wins, once locked out`, full, none, (r) => r.others / 3, (r) => r.locked > 0);
  diff(`spite v ${vs}: own wins`, full, none, (r) => r.win);
  diff(`comeback v ${vs}: wins after falling below 20%, fading minus fixed`, full, fixed, (r) => r.win, (r) => r.low > 0);
  diff(`comeback v ${vs}: all wins, fading minus fixed`, full, fixed, (r) => r.win);
}
