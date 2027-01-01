/** Every call the app makes to its backend, in one place. */
import type { RoomState, Suit } from '../game/types';
import { ApiError, type Transport } from './transport';

export { ApiError } from './transport';

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_KEY: key } = import.meta.env;

/** False if the site was deployed without its Supabase settings. */
export const isConfigured = Boolean(url && key) || import.meta.env.DEV;

let transport: Promise<Transport> | undefined;
function connect(): Promise<Transport> {
  return (transport ??= url && key
    ? import('./supabaseTransport').then((m) => m.supabaseTransport(url, key))
    : import.meta.env.DEV
      ? import('./localTransport').then((m) => m.localTransport())
      : Promise.reject(new ApiError('not_configured')));
}

const call = async <T>(fn: string, args?: Record<string, unknown>) => (await connect()).rpc<T>(fn, args);

/** Signs in if necessary; if the saved login was deleted, gets a new one and retries. */
async function withLogin<T>(work: () => Promise<T>): Promise<T> {
  const t = await connect();
  await t.ensureSession();
  try {
    return await work();
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'stale_session') throw e;
    await t.dropSession();
    await t.ensureSession();
    return work();
  }
}

export const api = {
  createRoom: (nickname: string, pin: string) =>
    withLogin(() => call('create_room', { p_nickname: nickname, p_pin: pin })),

  async joinRoom(code: string, nickname: string, pin: string) {
    const r = await withLogin(() => call<{ ok: boolean; error?: string }>('join_room',
      { p_code: code, p_nickname: nickname, p_pin: pin }));
    if (!r.ok) throw new ApiError(r.error ?? 'unknown');
  },

  async leaveRoom() {
    await call('leave_room');
    await (await connect()).dropSession();
  },

  /** Null when this browser has no seat in any room. */
  async getState(): Promise<RoomState | null> {
    return (await (await connect()).hasSession()) ? call<RoomState | null>('get_state') : null;
  },

  /** Returns the room's version number, or null if the seat is gone. */
  heartbeat: () => call<number | null>('heartbeat'),
  startGame: () => call('start_game'),
  placeBid: (bid: number) => call('place_bid', { p_bid: bid }),
  chooseTrump: (suit: Suit) => call('choose_trump', { p_suit: suit }),
  playCard: (card: number) => call('play_card', { p_card: card }),

  /** Computer players can join or go only before the first game. */
  addBot: (seat: number) => call('add_bot', { p_seat: seat }),
  removeBot: (seat: number) => call('remove_bot', { p_seat: seat }),
  /** Safe to call at any time, from any player: does nothing unless it is a bot's turn. */
  botTurn: async () => (await connect()).botTurn(),

  /** A short-lived pass for the video call of the caller's own room and seat. */
  videoPass: async () => (await (await connect()).video<{ token: string }>('join')).token,
  /** Removes players from the call who have left the game. */
  tidyVideo: async () => { await (await connect()).video('tidy'); },

  subscribe(roomId: string, onChange: () => void): () => void {
    let stop = () => {};
    let cancelled = false;
    void connect().then((t) => { if (!cancelled) stop = t.subscribe(roomId, onChange); });
    return () => { cancelled = true; stop(); };
  },
};
