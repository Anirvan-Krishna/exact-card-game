import { motion } from 'motion/react';
import { cardImage, cardName } from '../game/cards';

/** A two-sided card that turns over when `faceUp` changes. Fills its parent. */
export function Card({ card, faceUp, startFaceDown = false, delay = 0 }:
  { card: number | null; faceUp: boolean; startFaceDown?: boolean; delay?: number }) {
  return (
    <motion.div
      className="card"
      initial={startFaceDown ? { rotateY: 180 } : false}
      animate={{ rotateY: faceUp ? 0 : 180 }}
      transition={{ duration: 0.45, delay, ease: 'easeInOut' }}
    >
      {card !== null && <img className="face" src={cardImage(card)} alt={faceUp ? cardName(card) : ''} draggable={false} />}
      <img className="face back" src="/cards/back.svg" alt="" draggable={false} />
    </motion.div>
  );
}
