/**
 * The quick player: simple rules that finish a simulated game for any seat. It uses
 * only that seat's own cards and public facts (bids, rounds won, cards played).
 *   still needs rounds: win as cheaply as possible, keep sure winners
 *   has made its bid:   play the highest card that still loses
 *   cannot win:         take rounds from players who need them, feed those who are done
 */
import { ALL, Sim, above, count, low, top } from './engine.ts';

const WIN = 1, DUCK = 0;

/** Does this seat want to win rounds now? */
function aim(g: Sim, s: number, left: number): number {
  const need = g.bids[s] - g.won[s];
  if (need === 0) return DUCK;
  if (need > 0 && need <= left) return WIN;
  // Cannot win any more, so spoil.
  const wants = (j: number) => { const n = g.bids[j] - g.won[j]; return n === 0 ? -1 : n > 0 && n <= left ? 1 : 0; };
  if (g.played > 0) {
    const holder = wants(g.bestSeat);
    if (holder !== 0) return holder > 0 ? WIN : DUCK;
    for (let i = g.played; i < 3; i++) if (wants((s + i - g.played + 1) & 3) > 0) return WIN;
    return DUCK;
  }
  let sum = 0;
  for (let j = 0; j < 4; j++) if (j !== s) sum += wants(j);
  return sum >= 0 ? WIN : DUCK;
}

/** Plays one card for the seat to move. */
export function quickPlay(g: Sim): void {
  const s = g.turn, base = s * 4, t = g.trump, h = g.hands;
  const left = 14 - g.round;
  const want = aim(g, s, left);
  const out = (suit: number) => ALL & ~g.gone[suit] & ~h[base + suit];   // held by the others

  if (g.played === 0) {
    if (want === WIN) {
      const trumpsOut = count(out(t));
      let fallback = -1, longest = -1;
      for (let x = 0; x < 4; x++) {
        const m = h[base + x];
        if (!m || x === t) continue;
        const r = top(m);
        if (!(out(x) & above(r)) && (trumpsOut === 0 || count(out(x)) >= 4)) return g.play(x, r);
        if (count(m) > longest) { longest = count(m); fallback = x; }
      }
      const m = h[base + t];
      if (m && !(out(t) & above(top(m)))) return g.play(t, top(m));
      if (fallback < 0) return g.play(t, g.bids[s] - g.won[s] >= left ? top(m) : low(m));
      const f = h[base + fallback];
      return g.play(fallback, g.bids[s] - g.won[s] >= left ? top(f) : low(f));
    }
    // Lead the card most likely to be beaten.
    let bs = -1, br = 0, risk = -1;
    for (let x = 0; x < 4; x++) {
      const m = h[base + x];
      if (!m) continue;
      const r = low(m), beaters = count(out(x) & above(r)) * 2 - (x === t ? 1 : 0);
      if (beaters > risk) { risk = beaters; bs = x; br = r; }
    }
    return g.play(bs, br);
  }

  const last = g.played === 3;
  const follow = h[base + g.led];
  if (follow) {
    const x = g.led;
    const beat = g.bestKey >= 100 && x !== t ? 0
      : follow & above(g.bestKey >= 100 ? g.bestKey - 100 : g.bestKey - 50);
    if (want === WIN) {
      if (!beat) return g.play(x, low(follow));
      if (last) return g.play(x, low(beat));
      const r = top(beat), higher = count(out(x) & above(r));
      return g.play(x, higher <= 1 || g.bids[s] - g.won[s] >= left ? r : low(follow));
    }
    const lose = follow & ~beat;
    return g.play(x, lose ? top(lose) : last ? top(follow) : low(follow));
  }

  const trumps = h[base + t];
  const overTrump = trumps & (g.bestKey >= 100 ? above(g.bestKey - 100) : ALL);
  if (want === WIN && overTrump) return g.play(t, low(overTrump));
  const safeTrump = trumps & ~overTrump;
  if (want === DUCK && safeTrump) return g.play(t, top(safeTrump));
  // Throw away a side card: the lowest when rounds are wanted, the highest when not.
  let bs = -1, br = want === WIN ? 99 : -1;
  for (let x = 0; x < 4; x++) {
    const m = h[base + x];
    if (!m || x === t) continue;
    const r = want === WIN ? low(m) : top(m);
    if (want === WIN ? r < br : r > br) { br = r; bs = x; }
  }
  if (bs >= 0) return g.play(bs, br);
  return g.play(t, safeTrump ? low(safeTrump) : last && want === DUCK ? top(trumps) : low(trumps));
}

/** Finishes the game and returns the winners as bits. */
export function finish(g: Sim): number {
  while (g.round <= 13) quickPlay(g);
  return g.winners();
}

/*
 * Hand value: the rounds a 13-card hand should win before trump is known. The
 * weights were fitted to simulated deals; see bot/tools/fit-value.ts.
 */
export const VALUE = { rank: [0, 0, 0, 0, 0, 0, 0, 0, 0.13, 0.28, 0.57, 1.02, 1.49], long: 0.28, base: -1 };

/** `unknown` = cards of the hand the observer cannot name; each counts as average. */
export function handValue(hands: ArrayLike<number>, base = 0, unknown = 0): number {
  let v = VALUE.base + unknown * 0.32;
  for (let s = 0; s < 4; s++) {
    const m = hands[base + s];
    for (let x = m >> 8; x; x &= x - 1) v += VALUE.rank[8 + low(x)];
    v += Math.max(0, count(m) - 3) * VALUE.long;
  }
  return v;
}

/** The suit a quick player would choose as trump: long first, then strong. */
export function quickTrump(hands: ArrayLike<number>, base = 0): number {
  let best = 0, score = -1;
  for (let s = 0; s < 4; s++) {
    const v = count(hands[base + s]) * 16 + top(hands[base + s]) + 1;
    if (v > score) { score = v; best = s; }
  }
  return best;
}

/** The nearest allowed bid. `sum` and `made` describe the bids already entered. */
export function quickBid(value: number, made: number, sum: number): number {
  const b = Math.max(0, Math.min(13, Math.round(value)));
  if (made < 3 || sum + b !== 13) return b;
  return b > 0 && value < b ? b - 1 : b < 13 ? b + 1 : b - 1;
}
