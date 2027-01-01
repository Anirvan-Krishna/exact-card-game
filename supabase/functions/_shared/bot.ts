/**
 * One bot move: read the bot's own view, decide, play. Used by the bot-turn function
 * and by the offline dev server. Nothing about the bot's cards is returned.
 *
 * The bot is rebuilt for every move from the cards played so far. What it has
 * forgotten depends only on the game's seed, so it forgets the same cards each time.
 */
import { MixedBot } from '../../../bot/mix.ts';
import type { View } from '../../../bot/strong.ts';

export interface BotView { version: number; seat: number; seed: number; game: View }
export interface BotDatabase {
  view(): Promise<BotView | null>;
  move(version: number, move: number): Promise<boolean>;
}

export async function playBotTurn(db: BotDatabase): Promise<{ played: boolean }> {
  const v = await db.view();
  if (!v) return { played: false };          // not a bot's turn, or the game is paused
  const { move } = new MixedBot(v.seed).decide(v.game, v.seat);
  return { played: await db.move(v.version, move) };
}
