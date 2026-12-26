import { useEffect, useState } from 'react';
import { DEAL, REVEAL, SHUFFLE, prefersReducedMotion } from './timing';

/** shuffle -> deal (face down) -> reveal (face up, unsorted) -> ready (sorted) */
export type Intro = 'shuffle' | 'deal' | 'reveal' | 'ready';

export function useDealIntro(isNewGame: boolean): Intro {
  const [stage, setStage] = useState<Intro>(() =>
    isNewGame && !prefersReducedMotion() ? 'shuffle' : 'ready');
  useEffect(() => {
    if (stage === 'ready') return;
    const [next, after] = {
      shuffle: ['deal', SHUFFLE], deal: ['reveal', DEAL], reveal: ['ready', REVEAL],
    }[stage] as [Intro, number];
    const id = setTimeout(() => setStage(next), after);
    return () => clearTimeout(id);
  }, [stage]);
  return stage;
}
