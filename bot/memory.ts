/**
 * What the bot remembers. It writes down every card it sees, but may only USE what
 * recall() returns, which fades as the design describes:
 *
 *   rho(n, r) = exp(-alpha * max(0, n - 3) * (n - r) / 12)
 *
 * is the chance that a card from round r is still remembered at round n. Each card
 * has one fixed random number u and is forgotten once rho < u, so nothing flickers.
 */
import { count, rankOf, suitOf } from './engine.ts';

export interface Seen { round: number; seat: number; card: number }

/** What is known about how many cards of a suit have been played. */
export type SuitCount = { kind: 'none' } | { kind: 'rough'; played: number } | { kind: 'exact'; played: number };

export interface Recall {
  cards: Seen[];                 // played cards it remembers, oldest first
  gone: Int32Array;              // the same as rank masks, by suit
  forgotten: number;             // how many played cards it can no longer name
  empty: boolean[];              // [seat * 4 + suit]: remembers that seat has none left
  suits: SuitCount[];
}

export const recallChance = (alpha: number, now: number, round: number) =>
  Math.exp(-alpha * Math.max(0, now - 3) * (now - round) / 12);

/** A fixed random number in [0, 1) for each (seed, item). */
function fixedRandom(seed: number, item: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(item + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class Memory {
  private log: Seen[] = [];
  private seen = new Set<number>();
  private seat: number;
  private alpha: number;
  private seed: number;
  constructor(seat: number, alpha: number, seed: number) {
    this.seat = seat; this.alpha = alpha; this.seed = seed;
  }

  /** Call with the visible plays, in order. Repeats are ignored. */
  watch(plays: Seen[]): void {
    for (const p of plays) {
      if (this.seen.has(p.card)) continue;
      this.seen.add(p.card);
      this.log.push({ round: p.round, seat: p.seat, card: p.card });
    }
  }

  recall(now: number, trump: number): Recall {
    const cards: Seen[] = [];
    const gone = new Int32Array(4);
    const played = [0, 0, 0, 0];
    const empty: boolean[] = Array(16).fill(false);
    let led = -1, round = 0;
    for (const p of this.log) {
      const s = suitOf(p.card);
      played[s]++;
      if (p.round !== round) { round = p.round; led = s; }
      const age = (a: number) => p.round === now ? 1 : recallChance(a, now, p.round);
      if (s !== led && p.seat !== this.seat // did not follow suit: has none of it
          && age(this.alpha) >= fixedRandom(this.seed, 100 + p.seat * 4 + led)) empty[p.seat * 4 + led] = true;
      const memorable = rankOf(p.card) >= 10 || s === trump; // queens and up, and trumps
      if (p.seat === this.seat || age(memorable ? this.alpha / 2 : this.alpha) >= fixedRandom(this.seed, p.card)) {
        cards.push(p);
        gone[s] |= 1 << rankOf(p.card);
      }
    }
    const perfect = this.alpha === 0;
    const suits = played.map((n): SuitCount =>
      n >= 10 || perfect ? { kind: 'exact', played: n } : n >= 7 ? { kind: 'rough', played: n } : { kind: 'none' });
    return { cards, gone, forgotten: this.log.length - gone.reduce((a, m) => a + count(m), 0), empty, suits };
  }
}
