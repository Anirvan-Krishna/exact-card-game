/** Plays complete games between bots, without a database. */
import { Sim, rng, shuffle, trumpChooser } from './engine.ts';
import type { Decision, View } from './strong.ts';

/** Returns the move; `note` receives the strong bot's record, if there is one. */
export type Player = (v: View, seat: number, note: (d: Decision) => void) => number;
export interface Result { bids: number[]; won: number[]; winners: boolean[]; trump: number }

/** What the player in `seat` sees: the same fields as the database's get_state. */
function view(g: Sim, phase: string, seat: number, first: number, number: number, bids: (number | null)[], plays: View['plays']): View {
  const hand: number[] = [];
  const size = [0, 0, 0, 0];
  for (let c = 0; c < 52; c++) for (let j = 0; j < 4; j++)
    if (g.hands[j * 4 + ((c / 13) | 0)] & (1 << (c % 13))) { size[j]++; if (j === seat) hand.push(c); }
  hand.sort((a, b) => ((a / 13) | 0) - ((b / 13) | 0) || b - a);
  return {
    number, phase, firstBidder: first, trump: g.trump < 0 ? null : g.trump, roundNo: g.round, hand, handCounts: size,
    bids: [...bids], roundsWon: [...g.won], plays: plays.filter((p) => p.round >= g.round - 1),
  };
}

/** The deal depends only on `seed`, so different players can be given the same cards. */
export function playGame(seed: number, players: Player[], first = 0, note: (d: Decision) => void = () => {}): Result {
  const g = new Sim();
  shuffle([...Array(52).keys()], rng(seed)).forEach((c, i) => {
    g.hands[((first + i) & 3) * 4 + ((c / 13) | 0)] |= 1 << (c % 13);
  });
  const bids: (number | null)[] = [null, null, null, null], plays: View['plays'] = [];
  const ask = (phase: string, s: number) => players[s](view(g, phase, s, first, seed, bids, plays), s, note);
  for (let i = 0; i < 4; i++) {
    const s = (first + i) & 3, b = ask('bidding', s);
    const sum = bids.reduce<number>((a, x) => a + (x ?? 0), 0);
    if (!Number.isInteger(b) || b < 0 || b > 13 || (i === 3 && sum + b === 13)) throw new Error(`illegal bid ${b}`);
    bids[s] = b;
  }
  bids.forEach((b, s) => { g.bids[s] = b!; });
  const trump = ask('trump', trumpChooser(g.bids, first));
  if (![0, 1, 2, 3].includes(trump)) throw new Error(`illegal trump ${trump}`);
  g.trump = trump;
  g.turn = first;
  while (g.round <= 13) {
    const s = g.turn, c = ask('playing', s);
    if (!g.legal().includes(c)) throw new Error(`illegal card ${c}`);
    plays.push({ round: g.round, seat: s, card: c });
    g.play((c / 13) | 0, c % 13);
  }
  return { bids: [...g.bids], won: [...g.won], winners: [0, 1, 2, 3].map((s) => g.won[s] === g.bids[s]), trump };
}
