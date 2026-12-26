import { motion } from 'motion/react';
import { OPPONENT_SCALE, handSpot, middleSpot, opponentSpot, pileSpot, sideOf, type Table } from '../animations/layout';
import { SWEEP } from '../animations/timing';
import type { Play } from '../game/types';
import { Card } from './Card';

/** The cards in play. They fly in from each hand and turn face up as they land. */
export function Middle({ table, cards, mySeat, winner, sweeping }:
  { table: Table; cards: Play[]; mySeat: number; winner: number | null; sweeping: boolean }) {
  return cards.map((p, i) => {
    const side = sideOf(p.seat, mySeat);
    const from = side === 0
      ? { ...handSpot(table, 0, 1), scale: 1 }
      : { ...opponentSpot(table, side, 0, 1), scale: OPPONENT_SCALE };
    const to = middleSpot(table, side, p.card);
    if (side === 2) from.rotate = to.rotate - 180; // turn by the shorter way
    return (
      <motion.div
        key={p.card} className="table-card in-middle" data-winner={p.winner || undefined}
        style={{ zIndex: p.winner ? 60 : 50 + i }}
        initial={from}
        animate={sweeping && winner !== null
          ? { ...pileSpot(table, sideOf(winner, mySeat)), scale: 0.45, opacity: 0.9 }
          : { ...to, scale: p.winner ? 1.08 : 1, opacity: 1 }}
        transition={sweeping
          ? { duration: SWEEP / 1000, ease: 'easeInOut' }
          : { duration: 0.42, ease: [0.2, 0.8, 0.3, 1], scale: { delay: p.winner ? 0.5 : 0, duration: 0.3 } }}
      >
        <Card card={p.card} faceUp={!sweeping} startFaceDown={side !== 0} />
      </motion.div>
    );
  });
}
