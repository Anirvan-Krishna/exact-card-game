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

  private tryDeal(): World | null {
    const { seat, handCounts, recall } = this.s;
    const quota = this.forgottenBySuit();
    let free = recall.forgotten - quota.reduce((a, q) => a + Math.max(0, q), 0);
    const loose = this.unplaced.reduce((n, c) => n + (quota[suitOf(c)] < 0 ? 1 : 0), 0);
    if (free < 0 || free > loose) return null;

    const hands = new Int32Array(16), gone = Int32Array.from(recall.gone);
    for (let x = 0; x < 4; x++) hands[seat * 4 + x] = this.mine[x];
    const room = handCounts.map((n, j) => (j === seat ? 0 : n));
    const held: number[][] = [[], [], [], []]; // by number of seats that may hold the card
    const nobody = [0, 1, 2, 3].map((x) => [0, 1, 2, 3].every((j) => j === seat || recall.empty[j * 4 + x]));
    const order = shuffle(this.unplaced, this.random);
    if (nobody.includes(true)) order.sort((a, b) => +nobody[suitOf(b)] - +nobody[suitOf(a)]); // must be forgotten ones
    for (const c of order) {
      const x = suitOf(c);
      if (quota[x] > 0) { quota[x]--; gone[x] |= 1 << (c % 13); continue; }
      if (quota[x] < 0 && free > 0) { free--; gone[x] |= 1 << (c % 13); continue; }
      let seats = 0;
      for (let j = 0; j < 4; j++) if (j !== seat && !recall.empty[j * 4 + x]) seats++;
      held[seats].push(c);
    }
    if (held[0].length) return null;
    // Cards with the fewest possible owners first.
    for (const group of [held[1], held[2], held[3]]) for (const c of group) {
      const x = suitOf(c);
      const can = (j: number) => room[j] > 0 && !recall.empty[j * 4 + x];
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

  /**
   * For tight positions, where random filling keeps failing. Places cards one by one
   * and, when a box is full, moves earlier cards along to make room (augmenting paths).
   * It cannot fail, because the real deal is one that fits.
   */
  private match(): World {
    const { seat, handCounts, recall } = this.s;
    // Boxes: 0-3 hands, 4-7 forgotten cards of a suit whose count is known, 8 other forgotten cards.
    const exact = recall.suits.map((k) => k.kind === 'exact');
    const size = [...handCounts.map((n, j) => (j === seat ? 0 : n)), 0, 0, 0, 0, recall.forgotten];
    recall.suits.forEach((k, x) => {
      if (k.kind === 'exact') { size[4 + x] = k.played - count(recall.gone[x]); size[8] -= size[4 + x]; }
    });
    const inside: number[][] = size.map(() => []);
    const options = (c: number) => {
      const x = suitOf(c), out = [exact[x] ? 4 + x : 8];
      for (let j = 0; j < 4; j++) if (j !== seat && !recall.empty[j * 4 + x]) out.push(j);
      return shuffle(out, this.random);
    };
    const place = (c: number, tried: Set<number>): boolean => {
      for (const b of options(c)) {
        if (tried.has(b)) continue;
        tried.add(b);
        if (inside[b].length < size[b]) { inside[b].push(c); return true; }
        for (let i = 0; i < inside[b].length; i++)
          if (place(inside[b][i], tried)) { inside[b][i] = c; return true; }
      }
      return false;
    };
    const hands = new Int32Array(16), gone = Int32Array.from(recall.gone);
    for (const c of shuffle(this.unplaced, this.random)) if (!place(c, new Set())) throw new Error('the bot\u2019s memory contradicts itself');
    for (let x = 0; x < 4; x++) hands[seat * 4 + x] = this.mine[x];
    inside.forEach((cards, b) => cards.forEach((c) => {
      if (b < 4) hands[b * 4 + suitOf(c)] |= 1 << (c % 13); else gone[suitOf(c)] |= 1 << (c % 13);
    }));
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
    for (let i = 0; i < 40; i++) { const w = this.tryDeal(); if (w) return w; }
    return this.match();
  }
}

/** All cards not in `gone` must be in a hand; used by the tests. */
export const isComplete = (w: World) => [0, 1, 2, 3].every((x) =>
  ((w.hands[x] | w.hands[4 + x] | w.hands[8 + x] | w.hands[12 + x]) ^ ALL) === w.gone[x]);
