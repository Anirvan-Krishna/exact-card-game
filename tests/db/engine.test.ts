import { expect, it } from 'vitest';
import { Sim, rng, trumpChooser } from '../../bot/engine.ts';
import { createLocalDb, fullRoom, rpc, state } from './helpers';

it('the fast simulator and the database agree on thousands of random moves', async () => {
  const db = await createLocalDb();
  const { users } = await fullRoom(db);
  const random = rng(42);
  let moves = 0, refused = 0;
  for (let n = 1; n <= 40; n++) {
    await rpc(db, users[0], 'start_game');
    const g = new Sim();
    for (let s = 0; s < 4; s++)
      for (const c of (await state(db, users[s])).game.hand) g.hands[s * 4 + Math.floor(c / 13)] |= 1 << (c % 13);
    const first = (n - 1) % 4;
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const s = (first + i) % 4;
      let b = Math.floor(random() * 6);
      if (i === 3 && sum + b === 13) b++;
      await rpc(db, users[s], 'place_bid', { p_bid: b });
      g.bids[s] = b; sum += b;
    }
    g.trump = Math.floor(random() * 4);
    await rpc(db, users[trumpChooser(g.bids, first)], 'choose_trump', { p_suit: g.trump });
    g.turn = first;
    while (g.round <= 13) {
      const s = g.turn, legal = g.legal();
      if (random() < 0.1) { // a card the simulator calls illegal must be refused
        for (let c = 0; c < 52; c++) if (g.hands[s * 4 + Math.floor(c / 13)] & (1 << (c % 13)) && !legal.includes(c)) {
          await expect(rpc(db, users[s], 'play_card', { p_card: c })).rejects.toThrow('must_follow_suit');
          refused++;
          break;
        }
      }
      const c = legal[Math.floor(random() * legal.length)];
      await rpc(db, users[s], 'play_card', { p_card: c }); // also fails if it is not this seat's turn
      g.play(Math.floor(c / 13), c % 13);
      moves++;
    }
    const { game } = await state(db, users[0]);
    expect({ phase: game.phase, won: game.roundsWon, bids: game.bids }).toEqual({ phase: 'finished', won: [...g.won], bids: [...g.bids] });
  }
  expect(moves).toBe(2080);
  expect(refused).toBeGreaterThan(20);
}, 60_000);
