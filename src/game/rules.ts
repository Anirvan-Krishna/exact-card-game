/**
 * Rule helpers for DISPLAY only (dimming illegal cards and bids, showing stats).
 * The database enforces the rules; see supabase/migrations/*_gameplay.sql.
 */
import { suitOf } from './cards';
import type { FinishedGame, Game, Play, Player } from './types';

/** Cards you may play now: the suit led if you have it, otherwise anything. */
export function legalCards(hand: number[], currentRound: Play[]): number[] {
  if (currentRound.length === 0) return hand;
  const same = hand.filter((c) => suitOf(c) === suitOf(currentRound[0].card));
  return same.length ? same : hand;
}

/** The one bid the last bidder may not make, or null. */
export function forbiddenBid(bids: Game['bids']): number | null {
  const made = bids.filter((b) => b !== null);
  if (made.length !== 3) return null;
  const n = 13 - made.reduce((a, b) => a + b, 0);
  return n >= 0 ? n : null;
}

/** Computer players never join the video call. (Those from `npm run bots` only have the name.) */
export const isBot = (p: Player) => p.isBot || p.nickname.endsWith('(bot)');

export const isMissing = (p: Player) => !p.connected || p.hasLeft;

export interface SeatStats { won: number; lost: number; bid: number; made: number }

export function seatStats(history: FinishedGame[], seat: number): SeatStats {
  const s = { won: 0, lost: 0, bid: 0, made: 0 };
  for (const g of history) {
    if (g.bids[seat] === g.roundsWon[seat]) s.won++; else s.lost++;
    s.bid += g.bids[seat];
    s.made += g.roundsWon[seat];
  }
  return s;
}
