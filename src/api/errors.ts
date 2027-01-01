import { ApiError } from './transport';

/** Plain-language text for each error code raised by the database functions. */
const MESSAGES: Record<string, string> = {
  room_not_found: 'No room has that code. Check it with whoever invited you.',
  room_full: 'That room is full. If you were playing in it, use the same nickname and PIN as before.',
  wrong_pin: 'That nickname is taken in this room, and the PIN doesn’t match it.',
  pin_locked: 'Too many wrong PINs. Try again in 5 minutes.',
  bad_nickname: 'Enter a nickname of up to 16 characters.',
  bad_pin_format: 'The PIN must be 4 to 8 digits.',
  already_in_room: 'You already have a seat in a room. Reload this page to return to it.',
  need_four_players: 'All four players must be here before you can deal.',
  game_paused: 'The game is paused until everyone is back.',
  not_your_turn: 'It isn’t your turn yet.',
  must_follow_suit: 'You must play a card of the suit that was led.',
  bid_total_13: 'That bid would make the total 13. Choose another number.',
  video_unavailable: 'Video is unavailable right now. The card game carries on as normal.',
  seat_taken: 'Someone has just taken that seat.',
  bot_unavailable: 'The bot isn’t answering. Trying again…',
  anon_disabled: 'Anonymous sign-ins are turned off in this Supabase project. See the README, setup step 2.',
  login_failed: 'Couldn’t sign in. Wait a minute and try again.',
};
/** Harmless races: two people pressing "Deal" together, or a double click. */
const IGNORED = new Set(['game_in_progress', 'wrong_phase', 'not_your_card']);

export function errorText(e: unknown): string | null {
  const code = e instanceof ApiError ? e.code : '';
  if (IGNORED.has(code)) return null;
  return MESSAGES[code] ?? 'Couldn’t reach the game server. Check your connection and try again.';
}
