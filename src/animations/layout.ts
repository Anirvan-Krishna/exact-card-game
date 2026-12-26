/**
 * Where everything sits on the table, in pixels from the table's centre.
 * "Side" is a seat as seen from your chair: 0 you, 1 left, 2 across, 3 right,
 * which is clockwise order.
 */
export interface Spot { x: number; y: number; rotate: number }
export interface Table { w: number; h: number; card: number }

export const RATIO = 488 / 336;
export const sideOf = (seat: number, mySeat: number) => (seat - mySeat + 4) % 4;

export const cardWidth = (w: number, h: number) =>
  Math.round(Math.max(54, Math.min(w * 0.155, h * 0.15, 112)));

/** Opponents' cards are drawn smaller. */
export const OPPONENT_SCALE = 0.62;

/** Card `i` of `n` in your own hand: a gentle fan, or two rows on narrow screens. */
export function handSpot(t: Table, i: number, n: number): Spot {
  const h = t.card * RATIO;
  const room = t.w - t.card - 24;
  const oneRow = Math.min(t.card * 0.62, room / Math.max(1, n - 1));
  const bottom = t.h / 2 - h / 2 - 12;
  if (oneRow < t.card * 0.42 && n > 7) {
    const top = Math.ceil(n / 2);
    const upper = i < top;
    const count = upper ? top : n - top;
    const gap = Math.min(t.card * 0.86, room / Math.max(1, count - 1));
    return { x: ((upper ? i : i - top) - (count - 1) / 2) * gap, y: bottom - (upper ? h * 0.56 : 0), rotate: 0 };
  }
  const k = i - (n - 1) / 2;
  return { x: k * oneRow, y: bottom - 16 + k * k * 0.5, rotate: k * 1.1 };
}

/** Card `i` of `n` in an opponent's face-down fan. */
export function opponentSpot(t: Table, side: number, i: number, n: number): Spot {
  const k = i - (n - 1) / 2;
  const size = t.card * OPPONENT_SCALE;
  if (side === 2) {
    const gap = Math.min(size * 0.36, (t.w * 0.5) / 13);
    return { x: -k * gap, y: -t.h / 2 + size * RATIO * 0.5 + 8, rotate: 180 + k * 1.1 };
  }
  const gap = Math.min(size * 0.3, (t.h * 0.36) / 13);
  const x = t.w / 2 - size * (t.w < 600 ? 0.25 : 0.85);
  return side === 1
    ? { x: -x, y: k * gap - t.h * 0.09, rotate: 90 + k * 1.1 }
    : { x, y: -k * gap - t.h * 0.09, rotate: -90 + k * 1.1 };
}

/** A card played to the middle. The tilt varies by card, but is the same for everyone. */
export function middleSpot(t: Table, side: number, card: number): Spot {
  const dx = t.card * 1.04;
  const dy = t.card * RATIO * 0.49; // far enough apart to read every corner
  const [x, y] = [[0, dy], [-dx, 0], [0, -dy], [dx, 0]][side];
  return { x, y: y + centreY(t), rotate: ((card * 37) % 9) - 4 };
}

/** The middle sits a little high, to clear your own hand. */
export const centreY = (t: Table) => -t.h * 0.065;

/** Where a side's won rounds are gathered. */
export function pileSpot(t: Table, side: number): Spot {
  const x = t.w / 2 - t.card * 0.6;
  return [
    { x: x * 0.8, y: t.h * 0.2, rotate: 8 },
    { x: t.card * 1.7 - t.w / 2, y: -t.h * 0.2, rotate: 84 },
    { x: t.w * 0.3, y: -t.h / 2 + t.card * 0.6, rotate: -6 },
    { x: t.w / 2 - t.card * 1.7, y: -t.h * 0.2, rotate: -84 },
  ][side];
}
