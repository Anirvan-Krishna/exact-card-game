import { expect, it } from 'vitest';
import { createLocalDb, fullRoom, rpc, state } from './helpers';

/** Independent re-statement of the winner rule, to check the SQL against. */
function winner(plays: { seat: number; card: number }[], trump: number) {
  const suit = (c: number) => Math.floor(c / 13);
  const score = (c: number) =>
    (suit(c) === trump ? 100 : suit(c) === suit(plays[0].card) ? 50 : 0) + (c % 13);
  return plays.reduce((a, b) => (score(b.card) > score(a.card) ? b : a)).seat;
}
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

it('plays 5 complete random games correctly', async () => {
  const db = await createLocalDb();
  const { users } = await fullRoom(db);
  for (let game = 1; game <= 5; game++) {
    await rpc(db, users[pick([0, 1, 2, 3])], 'start_game');
    const first = (game - 1) % 4;
    const bids: number[] = [];
    for (let i = 0; i < 4; i++) {
      const sum = bids.reduce((a, b) => a + (b ?? 0), 0);
      const n = pick([0, 1, 2, 3, 4, 5].filter((b) => i < 3 || sum + b !== 13));
      bids[(first + i) % 4] = n;
      await rpc(db, users[(first + i) % 4], 'place_bid', { p_bid: n });
    }
    const order = [0, 1, 2, 3].map((i) => (first + i) % 4);
    const chooser = order.find((s) => bids[s] === Math.max(...bids))!;
    const trump = pick([0, 1, 2, 3]);
    await rpc(db, users[chooser], 'choose_trump', { p_suit: trump });

    const won = [0, 0, 0, 0];
    let leader = first;
    for (let round = 1; round <= 13; round++) {
      const plays: { seat: number; card: number }[] = [];
      for (let i = 0; i < 4; i++) {
        const seat = (leader + i) % 4;
        const { game: g } = await state(db, users[seat]);
        expect([g.turnSeat, g.roundNo]).toEqual([seat, round]);
        const same = g.hand.filter((c: number) =>
          plays.length && Math.floor(c / 13) === Math.floor(plays[0].card / 13));
        const c = pick<number>(same.length ? same : g.hand);
        await rpc(db, users[seat], 'play_card', { p_card: c });
        plays.push({ seat, card: c });
      }
      leader = winner(plays, trump);
      won[leader]++;
    }
    const s = await state(db, users[0]);
    expect(s.game.phase).toBe('finished');
    expect(s.game.roundsWon).toEqual(won);
    expect(s.history).toHaveLength(game);
    expect(s.history.at(-1)).toEqual({ number: game, trump, bids, roundsWon: won });
  }
}, 60_000);
