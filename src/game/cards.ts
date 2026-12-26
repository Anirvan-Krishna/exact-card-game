import type { Suit } from './types';

/** A card is 0..51: suit = card / 13, rank = card % 13 (0 = two, 12 = ace). */
export const suitOf = (card: number) => Math.floor(card / 13) as Suit;
export const rankOf = (card: number) => card % 13;

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const RANK_NAMES = [...RANKS.slice(0, 9), 'Jack', 'Queen', 'King', 'Ace'];

export const SUITS = [
  { name: 'Spades', symbol: '♠', red: false },
  { name: 'Hearts', symbol: '♥', red: true },
  { name: 'Clubs', symbol: '♣', red: false },
  { name: 'Diamonds', symbol: '♦', red: true },
] as const;

export const cardName = (c: number) => `${RANK_NAMES[rankOf(c)]} of ${SUITS[suitOf(c)].name.toLowerCase()}`;
export const cardImage = (c: number) => `/cards/${RANKS[rankOf(c)]}${'SHCD'[suitOf(c)]}.webp`;
