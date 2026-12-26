import { motion } from 'motion/react';
import { OPPONENT_SCALE, centreY, opponentSpot, type Table } from '../animations/layout';
import { DEAL_FLIGHT, DEAL_STEP } from '../animations/timing';
import type { Intro } from '../animations/useDealIntro';

/** Face-down cards. The browser only knows how many there are. */
export function OpponentHand({ table, intro, side, count, dealOffset }:
  { table: Table; intro: Intro; side: number; count: number; dealOffset: number }) {
  if (intro === 'shuffle') return null;
  return Array.from({ length: count }, (_, i) => (
    <motion.img
      key={i} src="/cards/back.svg" alt="" className="table-card layer" style={{ zIndex: i }}
      initial={intro === 'deal' ? { x: 0, y: centreY(table), rotate: 0, scale: 1 } : false}
      animate={{ ...opponentSpot(table, side, i, count), scale: OPPONENT_SCALE }}
      transition={intro === 'deal'
        ? { duration: DEAL_FLIGHT / 1000, delay: ((i * 4 + dealOffset) * DEAL_STEP) / 1000, ease: 'easeOut' }
        : { type: 'spring', stiffness: 260, damping: 30 }}
    />
  ));
}
