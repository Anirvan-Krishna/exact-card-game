import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { playBotTurn } from '../../supabase/functions/_shared/bot';
import { NAMES, PINS, count, createLocalDb, createUser, reset, rpc, silence, state, type Db } from './helpers';

let db: Db; let me: string; let code: string;
beforeAll(async () => { db = await createLocalDb(); });
beforeEach(async () => {
  await reset(db);
  me = await createUser(db);
  ({ code } = await rpc(db, me, 'create_room', { p_nickname: 'Zoe', p_pin: '1234' }));
});
const addBots = async (...seats: number[]) => { for (const s of seats) await rpc(db, me, 'add_bot', { p_seat: s }); };
const one = async (sql: string, args: unknown[]) => (await db.query<{ r: any }>(sql, args)).rows[0].r;
const view = (room: string) => one('select public.bot_view($1) r', [room]);
const turn = (room: string) => playBotTurn({
  view: () => view(room),
  move: (v, m) => one('select public.bot_move($1, $2, $3) r', [room, v, m]),
});

describe('adding bots', () => {
  it('fills the chosen seats, and only before the first game', async () => {
    await addBots(2, 1);
    let s = await state(db, me);
    expect(s.players.map((p: any) => [p.seat, p.nickname, p.isBot]))
      .toEqual([[0, 'Zoe', false], [1, 'Ben (bot)', true], [2, 'Asha (bot)', true]]);
    await expect(addBots(1)).rejects.toThrow('seat_taken');
    await expect(addBots(4)).rejects.toThrow('bad_seat');
    await rpc(db, me, 'remove_bot', { p_seat: 2 });
    await rpc(db, me, 'remove_bot', { p_seat: 0 });            // a person: nothing happens
    s = await state(db, me);
    expect(s.players.map((p: any) => p.seat)).toEqual([0, 1]);
    await addBots(2, 3);
    await rpc(db, me, 'start_game');
    await expect(addBots(1)).rejects.toThrow('game_in_progress');
    await expect(rpc(db, me, 'remove_bot', { p_seat: 1 })).rejects.toThrow('game_in_progress');
  });

  it('leaves room for friends, and nobody can log in as a bot', async () => {
    await addBots(1, 2);
    const friend = await createUser(db);
    expect(await rpc(db, friend, 'join_room', { p_code: code, p_nickname: 'Asha (bot)', p_pin: '0000' }))
      .toEqual({ ok: false, error: 'wrong_pin' });
    await rpc(db, friend, 'join_room', { p_code: code, p_nickname: NAMES[1], p_pin: PINS[1] });
    expect((await state(db, friend)).mySeat).toBe(3);
    await expect(rpc(db, await createUser(db), 'join_room', { p_code: code, p_nickname: 'Late', p_pin: '9999' }))
      .rejects.toThrow('room_full');
  });
});

describe('bot moves', () => {
  it('cannot be read or made by a browser', async () => {
    await addBots(1, 2, 3);
    await rpc(db, me, 'start_game');
    const { roomId, version } = await state(db, me);
    for (const user of [me, null]) {
      await expect(rpc(db, user, 'bot_view', { p_room: roomId })).rejects.toThrow('permission denied');
      await expect(rpc(db, user, 'bot_move', { p_room: roomId, p_version: version, p_move: 0 })).rejects.toThrow('permission denied');
    }
    await expect(rpc(db, await createUser(db), 'add_bot', { p_seat: 1 })).rejects.toThrow('not_member');
  });

  it('happen only on a bot’s turn, once, and not while paused', async () => {
    await addBots(1, 2, 3);
    await rpc(db, me, 'start_game');
    const { roomId } = await state(db, me);
    expect(await turn(roomId)).toEqual({ played: false });     // seat 0, a person, bids first
    await rpc(db, me, 'place_bid', { p_bid: 3 });
    const v = await view(roomId);
    expect([v.seat, v.game.hand.length]).toEqual([1, 13]);
    const moves = await Promise.all([turn(roomId), turn(roomId)]); // two browsers ask at once
    expect(moves.filter((m) => m.played).length).toBeGreaterThanOrEqual(1);
    expect(await one('select public.bot_move($1, $2, 1) r', [roomId, v.version])).toBe(false);
    await silence(db, 0, 30);
    await db.query('select private.refresh_presence($1)', [roomId]);
    expect(await turn(roomId)).toEqual({ played: false });
    await rpc(db, me, 'heartbeat');
    expect((await state(db, me)).players.every((p: any) => p.connected)).toBe(true);
  });

  it('play whole games with one person, remembering every earlier round', async () => {
    await addBots(1, 2, 3);
    for (let n = 1; n <= 3; n++) {
      await silence(db, null, 30);                              // bots never time out
      await rpc(db, me, 'heartbeat');
      await rpc(db, me, 'start_game');
      for (let moves = 0; moves < 60; moves++) {
        const s = await state(db, me), g = s.game;
        if (g.phase === 'finished') break;
        if (g.turnSeat !== s.mySeat) {
          if (g.phase === 'playing') expect((await view(s.roomId)).game.plays).toHaveLength(moves - 5);
          expect(await turn(s.roomId)).toEqual({ played: true });
        } else if (g.phase === 'bidding') {
          await rpc(db, me, 'place_bid', { p_bid: 3 }).catch(() => rpc(db, me, 'place_bid', { p_bid: 4 }));
        } else if (g.phase === 'trump') await rpc(db, me, 'choose_trump', { p_suit: 0 });
        else {
          const led = g.plays.find((p: any) => p.round === g.roundNo), same = g.hand.filter((c: number) => led && Math.floor(c / 13) === Math.floor(led.card / 13));
          await rpc(db, me, 'play_card', { p_card: (same.length ? same : g.hand)[0] });
        }
      }
      const s = await state(db, me);
      expect(s.game.phase).toBe('finished');
      expect(s.history).toHaveLength(n);
      expect(s.history[n - 1].roundsWon.reduce((a: number, b: number) => a + b)).toBe(13);
    }
  });
});

describe('a room with only bots left', () => {
  it('is deleted when the last person leaves', async () => {
    await addBots(1, 2, 3);
    await rpc(db, me, 'start_game');
    await rpc(db, me, 'leave_room');
    for (const t of ['rooms', 'players', 'games', 'hands']) expect(await count(db, t)).toBe(0);
  });
  it('is deleted by the clean-up when the last person goes quiet', async () => {
    await addBots(1, 2, 3);
    await silence(db, null, 130);
    await db.query('select private.sweep()');
    expect(await count(db, 'rooms')).toBe(0);
  });
});
