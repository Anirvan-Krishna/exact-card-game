import { useEffect, useState } from 'react';
import type { Game, Play } from '../game/types';
import { ROUND_HOLD, SWEEP } from './timing';

/**
 * Decides which cards to show in the middle. The server moves to the next round
 * as soon as the fourth card lands; players need a moment to see who won, so a
 * finished round is held, swept to the winner, and only then replaced.
 */
export function useMiddleCards(game: Game) {
  const winning = game.plays.filter((p) => p.winner).at(-1);
  const lastDone = winning?.round ?? 0;
  const [swept, setSwept] = useState(lastDone); // on page load, skip old rounds
  const [sweeping, setSweeping] = useState(false);
  const holding = lastDone > swept;

  useEffect(() => {
    if (lastDone <= swept) return;
    const a = setTimeout(() => setSweeping(true), ROUND_HOLD);
    const b = setTimeout(() => { setSwept(lastDone); setSweeping(false); }, ROUND_HOLD + SWEEP);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [lastDone, swept]);

  const cards: Play[] = game.plays.filter((p) => p.round === (holding ? lastDone : lastDone + 1));
  const winner = holding ? winning!.seat : null;
  return {
    cards, winner, sweeping, holding,
    /** Rounds won, not counting a round still on show. */
    roundsWon: game.roundsWon.map((n, seat) => (seat === winner ? n - 1 : n)),
  };
}
