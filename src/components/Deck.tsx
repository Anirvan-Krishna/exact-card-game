import { motion } from 'motion/react';
import { centreY, type Table } from '../animations/layout';
import { DEAL, SHUFFLE } from '../animations/timing';

const LAYERS = 26; // each stands for two cards

/** The full deck: riffle-shuffled twice, then shrinking as it is dealt. */
export function Deck({ table, stage }: { table: Table; stage: 'shuffle' | 'deal' }) {
  const half = table.card * 0.62;
  return (
    <div className="deck" style={{ transform: `translateY(${centreY(table)}px)` }}>
      {Array.from({ length: LAYERS }, (_, i) => {
        const side = i % 2 ? 1 : -1;
        const rest = -i * 0.9;                   // height when squared up
        const split = -Math.floor(i / 2) * 0.9;  // height within its half
        const drop = 0.42 + (i / LAYERS) * 0.34; // the bottom cards fall first
        return stage === 'shuffle' ? (
          <motion.img
            key={i} src="/cards/back.svg" alt="" className="table-card layer" style={{ zIndex: i }}
            initial={{ x: 0, y: rest, rotate: 0 }}
            animate={{
              x: [0, side * half, side * half, side * half * 0.45, 0],
              y: [rest, split, split - 10, rest - 16, rest],
              rotate: [0, side * 5, side * 9, side * 3, 0],
            }}
            transition={{ duration: SHUFFLE / 2000, times: [0, 0.24, drop - 0.1, drop + 0.05, drop + 0.2], repeat: 1, ease: 'easeInOut' }}
          />
        ) : (
          <motion.img
            key={i} src="/cards/back.svg" alt="" className="table-card layer" style={{ zIndex: i, y: rest }}
            initial={{ opacity: 1 }} animate={{ opacity: 0 }}
            transition={{ duration: 0.01, delay: ((LAYERS - i) / LAYERS) * (DEAL / 1000) * 0.9 }}
          />
        );
      })}
    </div>
  );
}
