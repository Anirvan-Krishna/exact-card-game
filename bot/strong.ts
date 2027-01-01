/**
 * The strong bot: give it exactly what get_state returns to its seat, and it returns
 * a move plus a record of how it decided. It has no other source of information.
 */
import { DEFAULTS, chooseBid, chooseCard, chooseTrump, type Choice, type Settings, type Table } from './decide.ts';
import { rng } from './engine.ts';
import { Memory } from './memory.ts';

/** The parts of a player's own view of the game that the bot uses. */
export interface View {
  number: number; phase: string; firstBidder: number; trump: number | null; roundNo: number;
  hand: number[]; handCounts: number[]; bids: (number | null)[]; roundsWon: number[];
  plays: { round: number; seat: number; card: number }[];
}
export interface Decision extends Choice {
  game: number; seat: number; phase: 'bid' | 'trump' | 'card'; round: number;
  need: number; left: number; seen: number; forgotten: number;
  turned: boolean;      // its chance to win has just jumped after a poor spell
  ms: number;
}

export class StrongBot {
  readonly settings: Settings;
  private seed: number;
  private game = -1;
  private memory!: Memory;
  private random!: () => number;
  private lastChance = 1;
  constructor(seed: number, settings: Partial<Settings> = {}) {
    this.seed = seed;
    this.settings = { ...DEFAULTS, ...settings };
  }

  decide(v: View, seat: number): Decision {
    if (v.number !== this.game) {
      this.game = v.number;
      const s = (this.seed + Math.imul(v.number, 7919) + seat * 104729) >>> 0;
      this.memory = new Memory(seat, this.settings.alpha, s);
      this.random = rng(s ^ 0x5bd1e995);
      this.lastChance = 1;
    }
    const started = performance.now();
    this.memory.watch(v.plays);
    const recall = this.memory.recall(v.roundNo, v.trump ?? -1);
    const t: Table = {
      seat, hand: v.hand, handCounts: v.handCounts, bids: v.bids, recall,
      sigma: this.settings.sigma, firstBidder: v.firstBidder, trump: v.trump ?? -1,
    };
    const middle = v.plays.filter((p) => p.round === v.roundNo);
    let phase: Decision['phase'] = 'card', choice: Choice;
    if (v.phase === 'bidding') { phase = 'bid'; choice = chooseBid(t, this.settings, this.random); }
    else if (v.phase === 'trump') { phase = 'trump'; choice = chooseTrump(t, this.settings, this.random); }
    else {
      const led = middle.length ? Math.floor(middle[0].card / 13) : -1;
      const same = v.hand.filter((c) => Math.floor(c / 13) === led);
      choice = chooseCard(t, v.roundsWon, v.roundNo, middle, same.length ? same : v.hand, this.settings, this.random);
    }
    const turned = phase === 'card' && this.lastChance < 0.3 && choice.best - this.lastChance >= 0.2;
    if (phase === 'card') this.lastChance = choice.best;
    return {
      ...choice, game: v.number, seat, phase, round: v.roundNo,
      need: (v.bids[seat] ?? 0) - v.roundsWon[seat], left: 14 - v.roundNo,
      seen: recall.cards.length + recall.forgotten, forgotten: recall.forgotten,
      turned, ms: performance.now() - started,
    };
  }
}
