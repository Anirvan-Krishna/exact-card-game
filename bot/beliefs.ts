/**
 * Imagined deals ("worlds"). Every card the bot cannot place goes into one of four
 * boxes: the three other hands, or "already played, but I forgot which". Worlds keep
 * to the empty suits it remembers and to the number of cards left in a suit that is
 * nearly used up, and count for more when they fit the bids.
 */
import { ALL, count, shuffle, suitOf } from './engine.ts';
import type { Recall } from './memory.ts';
import { handValue } from './quick.ts';

export interface World { hands: Int32Array; gone: Int32Array; weight: number }

export interface Situation {
  seat: number;
  hand: number[];
  handCounts: number[];
  bids: (number | null)[];
  recall: Recall;
  sigma: number;
}

export class Imagination {
  private unplaced: number[] = [];
  private mine = new Int32Array(4);
  private remembered = new Int32Array(16); // played cards it can name, by owner and suit
  private unknown = [0, 0, 0, 0];          // cards each seat played that it cannot name
  private s: Situation;
  private random: () => number;
  constructor(s: Situation, random: () => number) {
    this.s = s; this.random = random;
    for (const c of s.hand) this.mine[suitOf(c)] |= 1 << (c % 13);
    for (let c = 0; c < 52; c++)
      if (!((this.mine[suitOf(c)] | s.recall.gone[suitOf(c)]) & (1 << (c % 13)))) this.unplaced.push(c);
    for (const p of s.recall.cards) this.remembered[p.seat * 4 + suitOf(p.card)] |= 1 << (p.card % 13);
    for (let j = 0; j < 4; j++) {
      let known = s.handCounts[j];
      for (let x = 0; x < 4; x++) known += count(this.remembered[j * 4 + x]);
      this.unknown[j] = 13 - known;
    }
  }

  /** How many forgotten cards each suit has in this world; -1 = not known. */
  private forgottenBySuit(): number[] {
    return this.s.recall.suits.map((k, x) => {
      if (k.kind === 'none') return -1;
      const u = this.random();
      const played = k.kind === 'exact' ? k.played : k.played + (u < 0.25 ? -1 : u < 0.5 ? 1 : 0);
      const max = 13 - count(this.mine[x]) - count(this.s.recall.gone[x]);
      return Math.max(0, Math.min(max, played - count(this.s.recall.gone[x])));
    });
  }

  private tryDeal(strict: boolean): World | null {
    const { seat, handCounts, recall } = this.s;
    const quota = this.forgottenBySuit();
    if (!strict) recall.suits.forEach((k, x) => { if (k.kind === 'rough') quota[x] = -1; });
    let free = recall.forgotten - quota.reduce((a, q) => a + Math.max(0, q), 0);
    const loose = this.unplaced.reduce((n, c) => n + (quota[suitOf(c)] < 0 ? 1 : 0), 0);
    if (free < 0 || free > loose) return null;

    const hands = new Int32Array(16), gone = Int32Array.from(recall.gone);
    for (let x = 0; x < 4; x++) hands[seat * 4 + x] = this.mine[x];
    const room = handCounts.map((n, j) => (j === seat ? 0 : n));
    const held: number[][] = [[], [], [], []]; // by number of seats that may hold the card
    for (const c of shuffle(this.unplaced, this.random)) {
      const x = suitOf(c);
      if (quota[x] > 0) { quota[x]--; gone[x] |= 1 << (c % 13); continue; }
      if (quota[x] < 0 && free > 0) { free--; gone[x] |= 1 << (c % 13); continue; }
      let seats = 0;
      for (let j = 0; j < 4; j++) if (j !== seat && !recall.empty[j * 4 + x]) seats++;
      held[seats].push(c);
    }
    if (held[0].length && strict) return null;
    // Cards with the fewest possible owners first.
    for (const group of [held[1], held[2], held[3], held[0]]) for (const c of group) {
      const x = suitOf(c);
      const can = (j: number) => room[j] > 0 && (group === held[0] || !recall.empty[j * 4 + x]);
      let total = 0;
      for (let j = 0; j < 4; j++) if (can(j)) total += room[j];
      if (!total) return null;
      let pick = this.random() * total, owner = -1;
      for (let j = 0; j < 4; j++) if (can(j)) { owner = j; pick -= room[j]; if (pick < 0) break; }
      hands[owner * 4 + x] |= 1 << (c % 13);
      room[owner]--;
    }
    return { hands, gone, weight: this.fit(hands) };
  }

  /** Bids are evidence: w = product of exp(-(bid - value)^2 / (2 sigma^2)). */
  private fit(hands: Int32Array): number {
    const { seat, bids, sigma } = this.s;
    let e = 0;
    const full = [0, 0, 0, 0];
    for (let j = 0; j < 4; j++) {
      const b = bids[j];
      if (j === seat || b === null) continue;
      for (let x = 0; x < 4; x++) full[x] = hands[j * 4 + x] | this.remembered[j * 4 + x];
      e += (b - handValue(full, 0, this.unknown[j])) ** 2;
    }
    return Math.exp(-e / (2 * sigma * sigma));
  }

  next(): World {
    for (let i = 0; i < 40; i++) { const w = this.tryDeal(true); if (w) return w; }
    for (let i = 0; i < 200; i++) { const w = this.tryDeal(false); if (w) return w; }
    throw new Error('no deal fits what the bot remembers');
  }
}

/** All cards not in `gone` must be in a hand; used by the tests. */
export const isComplete = (w: World) => [0, 1, 2, 3].every((x) =>
  ((w.hands[x] | w.hands[4 + x] | w.hands[8 + x] | w.hands[12 + x]) ^ ALL) === w.gone[x]);
