/** The original, simple bot: the baseline that the strong bot is measured against. */
import type { View } from './strong.ts';

const suit = (c: number) => Math.floor(c / 13);
const rank = (c: number) => c % 13;

/** Counts likely winners, then avoids the one total the rules forbid. */
function bid(v: View): number {
  let n = v.hand.filter((c) => rank(c) >= 11).length; // aces and kings
  for (const s of [0, 1, 2, 3]) n += Math.max(0, v.hand.filter((c) => suit(c) === s).length - 4);
  const made = v.bids.filter((b) => b !== null);
  if (made.length === 3 && made.reduce((a, b) => a + b, 0) + n === 13) n += n > 0 ? -1 : 1;
  return n;
}
function longestSuit(hand: number[]): number {
  const size = (s: number) => hand.filter((c) => suit(c) === s).length;
  return [0, 1, 2, 3].reduce((a, b) => (size(b) > size(a) ? b : a));
}
/** Tries to win while short of its bid, and to lose once it is made. */
function card(v: View, seat: number): number {
  const middle = v.plays.filter((p) => p.round === v.roundNo);
  const led = middle.length ? suit(middle[0].card) : -1;
  const score = (c: number) => (suit(c) === v.trump ? 100 : middle.length && suit(c) !== led ? 0 : 50) + rank(c);
  const same = v.hand.filter((c) => suit(c) === led);
  const legal = [...(same.length ? same : v.hand)].sort((a, b) => score(a) - score(b));
  const best = Math.max(-1, ...middle.map((p) => score(p.card)));
  const winners = legal.filter((c) => score(c) > best);
  const losers = legal.filter((c) => score(c) < best);
  if (v.roundsWon[seat] < v.bids[seat]!) return winners.length ? winners.at(-1)! : legal[0];
  return losers.length ? losers.at(-1)! : legal[0];
}
export function simpleMove(v: View, seat: number): number {
  return v.phase === 'bidding' ? bid(v) : v.phase === 'trump' ? longestSuit(v.hand) : card(v, seat);
}
