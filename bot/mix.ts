/**
 * The bot's versions, and how often each is played. Drawing a new one for every game
 * makes the bot harder to predict. `npm run bot:mix` finds the
 * weights; until it has been run in full, only the standard version is played.
 */
import type { Settings } from './decide.ts';
import { rng } from './engine.ts';
import { StrongBot, type Decision, type View } from './strong.ts';

export interface Version { name: string; settings: Partial<Settings>; weight: number }
export const VERSIONS: Version[] = [
  { name: 'standard', settings: {}, weight: 1 },
  { name: 'gentle', settings: { spite: 0.05 }, weight: 0 },
  { name: 'hostile', settings: { spite: 0.3 }, weight: 0 },
  { name: 'fixed spite', settings: { fade: false }, weight: 0 },
  { name: 'cautious bids', settings: { lean: -0.04 }, weight: 0 },
  { name: 'bold bids', settings: { lean: 0.04 }, weight: 0 },
  { name: 'trusts bids', settings: { sigma: 0.9 }, weight: 0 },
  { name: 'doubts bids', settings: { sigma: 2.2 }, weight: 0 },
];

/** Picks a version from a random number in [0, 1). */
export function draw(u: number, versions = VERSIONS): Version {
  let left = u * versions.reduce((a, v) => a + v.weight, 0);
  return versions.find((v) => (left -= v.weight) < 0) ?? versions[0];
}

/** Plays like the strong bot, with a version drawn afresh for each game. */
export class MixedBot {
  private seed: number;
  private game = -1;
  private bot!: StrongBot;
  private version!: Version;
  constructor(seed: number) { this.seed = seed; }
  decide(v: View, seat: number): Decision & { version: string } {
    if (v.number !== this.game) {
      this.game = v.number;
      this.version = draw(rng(this.seed + Math.imul(v.number, 15_485_863))());
      this.bot = new StrongBot(this.seed, this.version.settings);
    }
    return { ...this.bot.decide(v, seat), version: this.version.name };
  }
}
