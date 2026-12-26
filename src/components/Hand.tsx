/** Your own cards: dealt face down, turned over, sorted, then played. */
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { centreY, handSpot, type Table } from '../animations/layout';
import { DEAL_FLIGHT, DEAL_STEP } from '../animations/timing';
import type { Intro } from '../animations/useDealIntro';
import { cardName } from '../game/cards';
import { Card } from './Card';

interface Props {
  table: Table; intro: Intro; cards: number[]; dealOffset: number;
  legal: number[] | null;              // null when it is not your turn to play
  onPlay: (card: number) => void;
}

/** On touch screens the first tap lifts a card and the second plays it. */
const touch = window.matchMedia('(hover: none)').matches;

export function Hand({ table, intro, cards, dealOffset, legal, onPlay }: Props) {
  const [lifted, setLifted] = useState<number | null>(null);
  // Cards arrive in a jumbled order, so sorting them is visible.
  const jumbled = useMemo(() => [...cards].sort((a, b) => ((a * 29) % 53) - ((b * 29) % 53)), [cards]);
  if (intro === 'shuffle') return null;

  return cards.map((card, sorted) => {
    const slot = intro === 'ready' ? sorted : jumbled.indexOf(card);
    const spot = handSpot(table, slot, cards.length);
    const playable = legal?.includes(card) ?? false;
    const up = lifted === card && playable;
    return (
      <motion.button
        key={card} type="button" className="table-card in-hand"
        data-playable={playable || undefined} data-dimmed={(legal && !playable) || undefined}
        aria-label={intro === 'deal' ? 'Face-down card' : `${cardName(card)}${playable ? ', play' : ''}`}
        disabled={!playable} style={{ zIndex: 20 + slot }}
        initial={intro === 'deal' ? { x: 0, y: centreY(table), rotate: 0 } : false}
        animate={{ ...spot, y: spot.y - (up ? table.card * 0.3 : 0) }}
        whileHover={playable && !touch ? { y: spot.y - table.card * 0.22 } : undefined}
        transition={intro === 'deal'
          ? { duration: DEAL_FLIGHT / 1000, delay: ((slot * 4 + dealOffset) * DEAL_STEP) / 1000, ease: 'easeOut' }
          : { type: 'spring', stiffness: 320, damping: 32 }}
        onClick={() => (touch && !up ? setLifted(card) : onPlay(card))}
      >
        <i className="shade" />
        <span className="turner">
          <CardFace card={card} intro={intro} slot={slot} />
        </span>
      </motion.button>
    );
  });
}

const CardFace = ({ card, intro, slot }: { card: number; intro: Intro; slot: number }) => (
  <Card card={card} faceUp={intro !== 'deal'} startFaceDown={intro === 'deal'}
    delay={intro === 'reveal' ? slot * 0.03 : 0} />
);
