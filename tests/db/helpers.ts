import { createLocalDb, createUser, rpc } from '../../dev/local-db.mjs';

export type Db = Awaited<ReturnType<typeof createLocalDb>>;
export { asUser, createLocalDb, createUser, rpc } from '../../dev/local-db.mjs';

export const PINS = ['1111', '2222', '3333', '4444'];
export const NAMES = ['Asha', 'Ben', 'Chen', 'Dev'];
const SUITS = 'SHCD';
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

/** 'AS' -> 12, '2H' -> 13 */
export const card = (name: string) =>
  SUITS.indexOf(name.at(-1)!) * 13 + RANKS.indexOf(name.slice(0, -1));

export async function fullRoom(db: Db) {
  const users = [];
  for (let i = 0; i < 4; i++) users.push(await createUser(db));
  const { code } = await rpc(db, users[0], 'create_room', { p_nickname: NAMES[0], p_pin: PINS[0] });
  for (let i = 1; i < 4; i++)
    await rpc(db, users[i], 'join_room', { p_code: code, p_nickname: NAMES[i], p_pin: PINS[i] });
  return { users, code: code as string };
}

export const state = (db: Db, user: string) => rpc(db, user, 'get_state');

export async function bidAll(db: Db, users: string[], bids: number[], first = 0) {
  for (let i = 0; i < 4; i++) {
    const seat = (first + i) % 4;
    await rpc(db, users[seat], 'place_bid', { p_bid: bids[seat] });
  }
}

/** Replaces the dealt hands with known cards. `hands[seat]` lists card names. */
export async function setHands(db: Db, hands: string[][]) {
  await db.query('delete from public.hands');
  for (const [seat, names] of hands.entries())
    for (const n of names)
      await db.query(
        `insert into public.hands select id, $1, $2 from public.games where phase <> 'finished'`,
        [seat, card(n)]);
}

export const silence = (db: Db, seat: number | null, seconds: number) =>
  db.query(`update public.players set last_seen = now() - make_interval(secs => $1)
            where $2::int is null or seat = $2`, [seconds, seat]);

export const count = async (db: Db, table: string) =>
  Number((await db.query<{ n: number }>(`select count(*) n from ${table}`)).rows[0].n);

/** Empties the database between tests (much faster than building a new one). */
export const reset = (db: Db) =>
  db.exec('delete from public.rooms; delete from auth.users; delete from realtime.messages;');
