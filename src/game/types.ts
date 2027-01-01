/** Shapes returned by the database function `get_state`. */
export type Suit = 0 | 1 | 2 | 3;      // spades, hearts, clubs, diamonds
export type Phase = 'bidding' | 'trump' | 'playing' | 'finished';

export interface Player { seat: number; nickname: string; connected: boolean; hasLeft: boolean; isBot: boolean }
export interface Play { round: number; seat: number; card: number; winner: boolean }

export interface Game {
  number: number;
  phase: Phase;
  firstBidder: number;
  turnSeat: number | null;
  trumpSeat: number | null;
  trump: Suit | null;
  roundNo: number;
  hand: number[];                      // yours only
  handCounts: number[];                // by seat
  bids: (number | null)[];             // by seat
  roundsWon: number[];                 // by seat
  plays: Play[];                       // current and previous round
}
export interface FinishedGame { number: number; trump: Suit; bids: number[]; roundsWon: number[] }

export interface RoomState {
  roomId: string;
  code: string;
  version: number;
  mySeat: number;
  players: Player[];
  game: Game | null;
  history: FinishedGame[];
}
