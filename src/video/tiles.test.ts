import { describe, expect, it } from 'vitest';
import { cardWidth } from '../animations/layout';
import { MIN_SIZE, fit, homeTile, maxSize } from './tiles';

const table = (w: number, h: number) => ({ w, h, card: cardWidth(w, h) });

describe('video tiles', () => {
  it.each([[1252, 692], [1000, 655], [1572, 832], [1892, 1000], [740, 960], [824, 332], [380, 724], [350, 600]])(
    'start apart from each other and on the table at %i x %i', (w, h) => {
      const t = table(w, h);
      const tiles = [0, 1, 2, 3].map((side) => homeTile(t, side));
      for (const [i, a] of tiles.entries()) {
        expect(fit(t, a)).toEqual(a);
        for (const b of tiles.slice(i + 1))
          expect(Math.hypot((a.x - b.x) * w, (a.y - b.y) * h)).toBeGreaterThanOrEqual((a.size + b.size) / 2);
      }
    });

  it('cannot be dragged off the table, or made too small or too big', () => {
    const t = table(1000, 600);
    expect(fit(t, { x: 5, y: -5, size: 100 })).toEqual({ x: 0.95, y: 50 / 600, size: 100 });
    expect(fit(t, { x: 0.5, y: 0.5, size: 1 }).size).toBe(MIN_SIZE);
    expect(fit(t, { x: 0.5, y: 0.5, size: 9999 }).size).toBe(maxSize(t));
  });
});
