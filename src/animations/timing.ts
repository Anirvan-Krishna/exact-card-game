/** Durations in milliseconds, so the whole feel can be tuned in one place. */
export const SHUFFLE = 2600;
export const DEAL_STEP = 60;             // between one dealt card and the next
export const DEAL_FLIGHT = 380;
export const DEAL = 52 * DEAL_STEP + DEAL_FLIGHT;
export const REVEAL = 900;               // your cards turn over, still unsorted
export const ROUND_HOLD = 1700;          // look at the finished round
export const SWEEP = 550;                // then it slides to the winner

export const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
