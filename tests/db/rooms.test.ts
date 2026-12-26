import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NAMES, PINS, asUser, bidAll, count, createLocalDb, createUser, fullRoom, reset, rpc, silence, state, type Db } from './helpers';

let db: Db; let users: string[]; let code: string;
beforeAll(async () => { db = await createLocalDb(); });
beforeEach(async () => { await reset(db); ({ users, code } = await fullRoom(db)); });
const join = (user: string, seat: number, pin = PINS[seat]) =>
  rpc(db, user, 'join_room', { p_code: code, p_nickname: NAMES[seat], p_pin: pin });
const bid = (seat: number, n = 1) => rpc(db, users[seat], 'place_bid', { p_bid: n });

describe('secrecy', () => {
  it('blocks browsers from every table and internal function', async () => {
    for (const t of ['rooms', 'players', 'games', 'hands', 'bids', 'plays'])
      for (const u of [users[0], null])
        await expect(asUser(db, u, (tx) => tx.query(`select * from public.${t}`)))
          .rejects.toThrow('permission denied');
    await expect(asUser(db, users[0], (tx) => tx.query('select private.sweep()')))
      .rejects.toThrow('permission denied');
    await expect(rpc(db, null, 'get_state')).rejects.toThrow('permission denied');
  });

  it('never sends one player another player\'s cards', async () => {
    await rpc(db, users[0], 'start_game');
    const s = await state(db, users[0]);
    const { rows } = await db.query<{ card: number }>('select card from public.hands where seat = 0');
    expect([...s.game.hand].sort()).toEqual(rows.map((r) => r.card).sort());
    expect(s.game.handCounts).toEqual([13, 13, 13, 13]);
    expect(s.game.plays).toEqual([]);
    expect(Object.keys(s.game).sort()).toEqual(['bids', 'firstBidder', 'hand', 'handCounts', 'number',
      'phase', 'plays', 'roundNo', 'roundsWon', 'trump', 'trumpSeat', 'turnSeat']);
    const msgs = await db.query<{ payload: object }>('select payload from realtime.messages');
    for (const m of msgs.rows) expect(Object.keys(m.payload)).toEqual(['version']);
  });

  it('lets only members listen to the room channel', async () => {
    const { roomId } = await state(db, users[0]);
    const listen = (u: string) => rpc(db, u, 'can_listen', { p_topic: `room:${roomId}` });
    expect(await listen(users[1])).toBe(true);
    expect(await listen(await createUser(db))).toBe(false);
  });
});

describe('login', () => {
  it('rejects a fifth player, bad codes, bad PINs and stale logins', async () => {
    const u = await createUser(db);
    const j = (c: string, n: string, p: string) =>
      rpc(db, u, 'join_room', { p_code: c, p_nickname: n, p_pin: p });
    await expect(j(code, 'Eve', '9999')).rejects.toThrow('room_full');
    await expect(j('NOPE22', 'Eve', '9999')).rejects.toThrow('room_not_found');
    await expect(j(code, 'Eve', '12')).rejects.toThrow('bad_pin_format');
    await expect(j(code, '   ', '9999')).rejects.toThrow('bad_nickname');
    await db.query('delete from auth.users where id = $1', [u]);
    await expect(j(code, 'Eve', '9999')).rejects.toThrow('stale_session');
  });

  it('locks a seat after 5 wrong PINs', async () => {
    const u = await createUser(db);
    for (let i = 0; i < 5; i++) expect(await join(u, 1, '0000')).toMatchObject({ error: 'wrong_pin' });
    expect(await join(u, 1)).toMatchObject({ ok: false, error: 'pin_locked' });
    await db.query(`update public.players set locked_until = now() - interval '1 second' where seat = 1`);
    expect(await join(u, 1)).toEqual({ ok: true });
  });

  it('moves the seat to a new device and drops the old one', async () => {
    const phone = await createUser(db);
    await join(phone, 1);
    expect((await state(db, phone)).mySeat).toBe(1);
    expect(await state(db, users[1])).toBeNull();
    expect(await count(db, 'auth.users')).toBe(4);
  });
});

describe('leaving', () => {
  it('pauses, holds the seat, and resumes with the same hand, bid and turn', async () => {
    await rpc(db, users[0], 'start_game');
    await bid(0, 2);
    const before = (await state(db, users[1])).game;
    await rpc(db, users[1], 'leave_room');

    await expect(bid(2)).rejects.toThrow('game_paused');
    expect((await state(db, users[0])).players[1]).toMatchObject({ hasLeft: true });
    const other = await createUser(db);
    await expect(rpc(db, other, 'join_room', { p_code: code, p_nickname: 'Eve', p_pin: '9999' }))
      .rejects.toThrow('room_full');

    await join(other, 1);
    const after = await state(db, other);
    expect(after.mySeat).toBe(1);
    expect(after.game).toEqual(before);
    await rpc(db, other, 'place_bid', { p_bid: 3 });
  });

  it('stays paused until everyone who left is back', async () => {
    await rpc(db, users[0], 'start_game');
    await rpc(db, users[2], 'leave_room'); await rpc(db, users[3], 'leave_room');
    await join(await createUser(db), 2);
    await expect(bid(0)).rejects.toThrow('game_paused');
    await join(await createUser(db), 3);
    await bid(0);
  });

  it('pauses after 20 s of silence, counts as left after 2 min, and recovers', async () => {
    await rpc(db, users[0], 'start_game');
    await silence(db, 1, 21);
    await rpc(db, users[0], 'heartbeat');
    expect((await state(db, users[0])).players[1]).toMatchObject({ connected: false, hasLeft: false });
    await expect(bid(0)).rejects.toThrow('game_paused');
    await silence(db, 1, 121);
    await rpc(db, users[0], 'heartbeat');
    expect((await state(db, users[0])).players[1]).toMatchObject({ hasLeft: true });
    await rpc(db, users[1], 'heartbeat'); // tab reopened
    expect((await state(db, users[0])).players[1]).toMatchObject({ connected: true, hasLeft: false });
    await bid(0);
  });

  it('frees the seat when someone leaves before the first game', async () => {
    await rpc(db, users[1], 'leave_room');
    expect((await state(db, users[0])).players).toHaveLength(3);
    const u = await createUser(db);
    await rpc(db, u, 'join_room', { p_code: code, p_nickname: 'Eve', p_pin: '9999' });
    expect((await state(db, u)).mySeat).toBe(1);
  });

  const expectNothingLeft = async () => {
    for (const t of ['public.rooms', 'public.players', 'public.games', 'public.hands', 'public.bids',
      'public.plays', 'auth.users']) expect([t, await count(db, t)]).toEqual([t, 0]);
  };

  it('deletes everything when the last player leaves', async () => {
    await rpc(db, users[0], 'start_game');
    await bidAll(db, users, [5, 1, 1, 1]);
    for (let i = 0; i < 3; i++) await rpc(db, users[i], 'leave_room');
    expect(await count(db, 'public.rooms')).toBe(1);
    await rpc(db, users[3], 'leave_room');
    await expectNothingLeft();
  });

  it('sweeps rooms where all tabs were closed, but keeps live ones', async () => {
    await rpc(db, users[0], 'start_game');
    await silence(db, null, 100);
    await db.exec('select private.sweep()');
    expect(await count(db, 'public.rooms')).toBe(1);
    await silence(db, null, 121);
    await silence(db, 2, 0); // one player still waiting
    await db.exec('select private.sweep()');
    expect(await count(db, 'public.rooms')).toBe(1);
    await silence(db, null, 121);
    await db.exec('select private.sweep()');
    await expectNothingLeft();
  });
});
