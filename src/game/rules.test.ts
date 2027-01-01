import { expect, it } from 'vitest';
import { cardImage, cardName } from './cards';
import { forbiddenBid, isBot, legalCards, seatStats } from './rules';

it('names cards', () => {
  expect([cardName(12), cardImage(12), cardImage(21), cardName(39)])
    .toEqual(['Ace of spades', '/cards/AS.webp', '/cards/10H.webp', '2 of diamonds']);
});
it('limits play to the suit led, if held', () => {
  const led = [{ round: 1, seat: 0, card: 5, winner: false }];
  expect(legalCards([1, 14, 30], led)).toEqual([1]);
  expect(legalCards([14, 30], led)).toEqual([14, 30]);
  expect(legalCards([14, 30], [])).toEqual([14, 30]);
});
it('finds the forbidden last bid', () => {
  expect(forbiddenBid([3, 4, null, 2])).toBe(4);
  expect(forbiddenBid([3, null, null, 2])).toBeNull();
  expect(forbiddenBid([9, 9, null, 0])).toBeNull();
});
it('recognises bots by name', () => {
  const named = (nickname: string) => isBot({ seat: 0, nickname, connected: true, hasLeft: false, isBot: false });
  expect(['Ben (bot)', 'Ben', 'Abbott'].map(named)).toEqual([true, false, false]);
});
it('adds up stats', () => {
  const h = [{ number: 1, trump: 0 as const, bids: [3, 1, 1, 1], roundsWon: [3, 5, 5, 0] },
             { number: 2, trump: 1 as const, bids: [2, 1, 1, 1], roundsWon: [4, 1, 5, 3] }];
  expect(seatStats(h, 0)).toEqual({ won: 1, lost: 1, bid: 5, made: 7 });
});
