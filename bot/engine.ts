/**
 * A fast copy of the game rules, for simulation. The database stays the judge of
 * real games; tests/db/engine.test.ts checks that the two always agree.
 *
 * A card is 0..51 (suit = card / 13, rank = card % 13). Hands are bit masks: bit r
 * of hands[seat * 4 + suit] is set while that seat holds rank r of that suit.
 */
export const ALL = 0x1fff; // 13 ranks
export const suitOf = (c: number) => (c / 13) | 0;
export const rankOf = (c: number) => c % 13;
export const top = (mask: number) => 31 - Math.clz32(mask);              // highest rank, -1 if empty
export const low = (mask: number) => 31 - Math.clz32(mask & -mask);      // lowest rank
export const above = (rank: number) => ALL & ~((2 << rank) - 1);         // ranks higher than `rank`
export function count(m: number): number {
  m -= (m >> 1) & 0x55555555;
  m = (m & 0x33333333) + ((m >> 2) & 0x33333333);
  return (((m + (m >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24;
}

/** Small seeded random generator (mulberry32), so every game can be repeated. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle(cards: number[], random: () => number): number[] {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

export class Sim {
  hands = new Int32Array(16);
  gone = new Int32Array(4);     // ranks already played, by suit
  bids = new Int32Array(4);
  won = new Int32Array(4);
  trump = -1;
  round = 1;                    // 1..13; 14 once the game is over
  turn = 0;
  played = 0;                   // cards in the middle
  led = -1;
  bestKey = -1;                 // strength of the card now winning the round
  bestSeat = -1;

  copy(o: Sim): this {
    this.hands.set(o.hands); this.gone.set(o.gone); this.bids.set(o.bids); this.won.set(o.won);
    this.trump = o.trump; this.round = o.round; this.turn = o.turn; this.played = o.played;
    this.led = o.led; this.bestKey = o.bestKey; this.bestSeat = o.bestSeat;
    return this;
  }
  /** Trumps beat the suit led, which beats everything else. */
  key(suit: number, rank: number): number {
    return suit === this.trump ? 100 + rank : suit === this.led || this.played === 0 ? 50 + rank : -1;
  }
  play(suit: number, rank: number): void {
    const s = this.turn;
    if (this.played === 0) { this.led = suit; this.bestKey = -1; }
    this.hands[s * 4 + suit] &= ~(1 << rank);
    this.gone[suit] |= 1 << rank;
    const k = this.key(suit, rank);
    if (k > this.bestKey) { this.bestKey = k; this.bestSeat = s; }
    if (++this.played === 4) {
      this.won[this.bestSeat]++;
      this.turn = this.bestSeat;
      this.played = 0; this.led = -1; this.bestKey = -1;
      this.round++;
    } else this.turn = (s + 1) & 3;
  }
  /** Cards the player to move may play: the suit led if held, otherwise any. */
  legal(): number[] {
    const out: number[] = [];
    const base = this.turn * 4;
    const only = this.played > 0 && this.hands[base + this.led] ? this.led : -1;
    for (let s = 0; s < 4; s++) {
      if (only >= 0 && s !== only) continue;
      for (let m = this.hands[base + s]; m; m &= m - 1) out.push(s * 13 + low(m));
    }
    return out;
  }
  /** Winners at the end of the game, as bits (bit 2 set = seat 2 made its bid). */
  winners(): number {
    let w = 0;
    for (let s = 0; s < 4; s++) if (this.won[s] === this.bids[s]) w |= 1 << s;
    return w;
  }
}

/** Who chooses trump: the highest bid, and on a tie whoever bid it first. */
export function trumpChooser(bids: ArrayLike<number>, firstBidder: number): number {
  let best = firstBidder;
  for (let i = 1; i < 4; i++) {
    const s = (firstBidder + i) & 3;
    if (bids[s] > bids[best]) best = s;
  }
  return best;
}
