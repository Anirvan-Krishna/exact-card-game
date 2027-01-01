/**
 * Plays many games at once on several processor cores. Every line-up gets the same
 * deals and seats, so differences between line-ups are mostly skill, not luck.
 */
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { playGame, type Player } from '../arena.ts';
import { rng } from '../engine.ts';
import type { Settings } from '../decide.ts';
import { simpleMove } from '../simple.ts';
import { StrongBot } from '../strong.ts';

export type Kind = 'simple' | Partial<Settings>;
/** `table`: four identical bots, so one game per deal says it all. */
export interface Lineup { name: string; me: Kind; others: Kind; table?: boolean; draw?: Draw }
/** Opponents are drawn at random from these versions; `everyone` draws the bot itself too. */
export interface Draw { versions: Partial<Settings>[]; weights: number[]; everyone?: boolean }
export interface Row {
  win: number; others: number;        // did the bot win; how many opponents won
  locked: number;                     // round when winning became impossible, 0 = never
  low: number;                        // 1 if its chance fell below 20% while a win was possible
  turned: number; bid: number; slowest: number;
  seats: number[]; winners: number[]; // for drawn line-ups: each seat's version, and who won
}

const player = (k: Kind, seat: number): Player => {
  if (k === 'simple') return simpleMove;
  const bot = new StrongBot(1000 + seat, { timeLimitMs: Infinity, ...k });
  return (v, s, note) => { const d = bot.decide(v, s); note(d); return d.move; };
};

/** Game i uses deal i / 4 with the bot in seat i % 4, or deal i for a table of four. */
function one(l: Lineup, i: number): Row {
  const seat = i % 4, deal = l.table ? i : Math.floor(i / 4);
  const row: Row = { win: 0, others: 0, locked: 0, low: 0, turned: 0, bid: 0, slowest: 0, seats: [], winners: [] };
  const kinds: Kind[] = [0, 1, 2, 3].map((s) => (s === seat ? l.me : l.others));
  if (l.draw) {
    const random = rng(deal * 4 + seat + 77_000_000); // the same draw for every line-up
    const { versions, weights, everyone } = l.draw;
    for (let s = 0; s < 4; s++) {
      let u = random() * weights.reduce((a, b) => a + b, 0), v = 0;
      while (v < versions.length - 1 && (u -= weights[v]) >= 0) v++;
      row.seats.push(v);
      if (everyone || s !== seat) kinds[s] = versions[v];
    }
  }
  const r = playGame(deal + 1, kinds.map(player), deal % 4, (d) => {
    if (d.seat !== seat) return;
    row.slowest = Math.max(row.slowest, d.ms);
    if (d.phase !== 'card') return;
    if (d.need < 0 || d.need > d.left) row.locked ||= d.round;
    else if (d.best < 0.2) row.low = 1;
    if (d.turned) row.turned = 1;
  });
  row.winners = r.winners.map(Number);
  row.win = +r.winners[seat];
  row.others = r.winners.filter((w, s) => w && s !== seat).length;
  row.bid = r.bids[seat];
  return row;
}

if (!isMainThread) parentPort!.on('message', ({ lineup, from, to }: { lineup: Lineup; from: number; to: number }) => {
  const rows: Row[] = [];
  for (let i = from; i < to; i++) rows.push(one(lineup, i));
  parentPort!.postMessage(rows);
});

/** Leaves two cores free so the computer stays usable. */
export const CORES = Math.max(1, availableParallelism() - 2);

export async function play(lineups: Lineup[], from: number, games: number): Promise<Row[][]> {
  const out = lineups.map((): Row[] => Array(games)), jobs: { l: number; from: number; to: number }[] = [];
  for (let g = 0; g < games; g += 20) lineups.forEach((_, l) => jobs.push({ l, from: g, to: Math.min(games, g + 20) }));
  await Promise.all(Array.from({ length: Math.min(CORES, jobs.length) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url));
    let job = jobs.shift();
    const send = () => job ? w.postMessage({ lineup: lineups[job.l], from: from + job.from, to: from + job.to }) : void w.terminate().then(() => done());
    w.on('message', (rows: Row[]) => { rows.forEach((r, i) => { out[job!.l][job!.from + i] = r; }); job = jobs.shift(); send(); });
    w.on('error', fail);
    send();
  })));
  return out;
}

/** Mean and 95% margin. Games come in groups of 4 (same deal), treated as one sample. */
export function mean(values: number[], group = 4): { mean: number; margin: number } {
  const g: number[] = [];
  for (let i = 0; i + group <= values.length; i += group) g.push(values.slice(i, i + group).reduce((a, b) => a + b, 0) / group);
  const m = g.reduce((a, b) => a + b, 0) / g.length;
  const v = g.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, g.length - 1);
  return { mean: m, margin: 1.96 * Math.sqrt(v / g.length) };
}
