import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bidAll, card, createLocalDb, fullRoom, reset, rpc, setHands, state, type Db } from './helpers';

let db: Db; let users: string[];
beforeAll(async () => { db = await createLocalDb(); });
beforeEach(async () => {
  await reset(db);
  ({ users } = await fullRoom(db));
  await rpc(db, users[2], 'start_game');
});
const bid = (seat: number, n: number) => rpc(db, users[seat], 'place_bid', { p_bid: n });
const trump = (seat: number, s: number) => rpc(db, users[seat], 'choose_trump', { p_suit: s });
const play = (seat: number, c: string) => rpc(db, users[seat], 'play_card', { p_card: card(c) });

describe('deal', () => {
  it('gives 13 unique cards each, sorted S H C D with ace high', async () => {
    const all: number[] = [];
    for (const u of users) {
      const { game } = await state(db, u);
      expect(game.hand).toHaveLength(13);
      const key = (c: number) => Math.floor(c / 13) * 100 - (c % 13);
      expect(game.hand).toEqual([...game.hand].sort((a, b) => key(a) - key(b)));
      all.push(...game.hand);
    }
    expect(new Set(all).size).toBe(52);
  });

  it('shuffles uniformly (each card is equally likely on top)', async () => {
    const { rows } = await db.query<{ top: number }>(
      'select (private.shuffled_deck())[1] as top from generate_series(1, 5200)');
    const n = Array(52).fill(0);
    rows.forEach((r) => n[r.top]++);
    const chi2 = n.reduce((s, x) => s + (x - 100) ** 2 / 100, 0);
    expect(chi2).toBeLessThan(110); // 51 degrees of freedom: p < 0.00001
  });

  it('refuses a second deal while a game is running', async () => {
    await expect(rpc(db, users[0], 'start_game')).rejects.toThrow('game_in_progress');
  });
});

describe('bidding', () => {
  it('goes clockwise and rejects bids out of turn or out of range', async () => {
    await expect(bid(1, 3)).rejects.toThrow('not_your_turn');
    await expect(bid(0, 14)).rejects.toThrow('bad_bid');
    await expect(bid(0, -1)).rejects.toThrow('bad_bid');
    await bid(0, 3);
    await expect(bid(0, 3)).rejects.toThrow('not_your_turn');
    await bid(1, 3);
  });

  it('stops only the last bidder from making the total 13', async () => {
    await bid(0, 5); await bid(1, 8); // 13 already: allowed, they are not last
    await bid(2, 0);
    await expect(bid(3, 0)).rejects.toThrow('bid_total_13');
    await bid(3, 1);
  });

  it('lets the highest bidder choose trump', async () => {
    await bidAll(db, users, [2, 3, 5, 4]);
    await expect(trump(0, 1)).rejects.toThrow('not_your_turn');
    await expect(trump(2, 4)).rejects.toThrow('bad_suit');
    await trump(2, 1);
    const { game } = await state(db, users[0]);
    expect(game).toMatchObject({ phase: 'playing', trump: 1, trumpSeat: 2, turnSeat: 0 });
  });

  it('gives a tie to whoever bid it first, in bidding order', async () => {
    await db.query('update public.games set first_bidder = 2, turn_seat = 2');
    await bidAll(db, users, [4, 1, 3, 4], 2); // order: 2, 3, 0, 1 -> seat 3 bid 4 first
    expect((await state(db, users[0])).game).toMatchObject({ phase: 'trump', turnSeat: 3 });
  });
});

describe('play', () => {
  const HANDS = [['KH', '2S'], ['3H', 'AD'], ['AC', '2D'], ['AH', '5S']];
  const setup = async (t: number, hands = HANDS) => {
    await bidAll(db, users, [5, 1, 1, 1]);
    await trump(0, t);
    await setHands(db, hands);
  };

  it('enforces turn, ownership and following suit', async () => {
    await setup(3);
    await expect(play(1, '3H')).rejects.toThrow('not_your_turn');
    await expect(play(0, 'AH')).rejects.toThrow('not_your_card');
    await play(0, 'KH');
    await expect(play(1, 'AD')).rejects.toThrow('must_follow_suit'); // even with a trump
    await play(1, '3H');
    await play(2, 'AC'); // has no hearts: anything goes
  });

  it('highest card of the suit led wins, not a higher card elsewhere', async () => {
    await setup(0, [['KH', '2S'], ['3H', 'AD'], ['AC', '2D'], ['QH', '5S']]);
    await play(0, 'KH'); await play(1, '3H'); await play(2, 'AC'); await play(3, 'QH');
    const { game } = await state(db, users[0]);
    expect(game).toMatchObject({ turnSeat: 0, roundNo: 2, roundsWon: [1, 0, 0, 0] });
  });

  it('any trump beats the suit led, and the highest trump wins', async () => {
    await setup(3, [['AH', '2S'], ['2D', '3S'], ['9D', '4S'], ['KH', '5S']]);
    await play(0, 'AH'); await play(1, '2D'); await play(2, '9D'); await play(3, 'KH');
    const { game } = await state(db, users[0]);
    expect(game).toMatchObject({ turnSeat: 2, roundsWon: [0, 0, 1, 0] }); // winner leads next
  });
});
