/**
 * Where the floating videos sit. A tile is a circle: its centre as a fraction of
 * the table, so it keeps its place when the window changes, and its size in pixels.
 * Sides are as seen from your chair: 0 you, 1 left, 2 across, 3 right.
 */
import { RATIO, centreY, type Table } from '../animations/layout';

export interface Tile { x: number; y: number; size: number }
export type Tiles = Partial<Record<number, Tile>>;

export const MIN_SIZE = 56;
export const maxSize = (t: Table) => Math.max(MIN_SIZE, Math.round(Math.min(t.w, t.h) * 0.62));

const within = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));

/** Keeps a tile a sensible size and wholly on the table. */
export function fit(t: Table, tile: Tile): Tile {
  const size = Math.round(within(tile.size, MIN_SIZE, maxSize(t)));
  const r = size / 2;
  return { size, x: within(tile.x * t.w, r, t.w - r) / t.w, y: within(tile.y * t.h, r, t.h - r) / t.h };
}

/** Starting places, chosen to leave the cards, the piles and the labels clear. */
export function homeTile(t: Table, side: number): Tile {
  const at = (x: number, y: number, size: number) => fit(t, { x: x / t.w, y: y / t.h, size });
  const middle = t.h / 2 + centreY(t);
  const cardH = t.card * RATIO;
  if (t.w <= 620) {                                    // a phone held upright
    const size = 72;
    const low = middle + cardH / 2 + 10 + size / 2;    // under the left and right cards
    return [
      at(t.w / 2, middle + cardH * 0.99 + 12 + size / 2, size),
      at(46 + size / 2, low, size),
      at(8 + size / 2, 8 + size / 2, size),
      at(t.w - 46 - size / 2, low, size),
    ][side];
  }
  const flat = t.h < 420;                              // a phone on its side
  const size = Math.round(within(Math.min(t.w * 0.11, t.h * 0.19), 64, 150));
  const r = size / 2;
  const edge = t.card * 0.98 + 12 + r;                 // just inside the side players' cards
  const aboveMe = t.h - cardH - 46 - (flat ? 44 : 84) - r;
  const y = Math.min(t.h * 0.3 + 42 + r, aboveMe);
  return [
    at((flat ? 214 : 273) + r, t.h - cardH - 42 - r, size),
    at(edge, y, size),
    at(t.w / 2 + t.card * 1.75 + 10 + r, 8 + r, size),
    at(t.w - edge, y, size),
  ][side];
}

const KEY = 'video-tiles'; // this device only
export function loadTiles(): Tiles {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Tile>;
    return Object.fromEntries(Object.entries(saved).filter(([side, v]) =>
      /^[0-3]$/.test(side) && [v?.x, v?.y, v?.size].every(Number.isFinite)));
  } catch { return {}; }
}
export function saveTiles(tiles: Tiles) {
  try { localStorage.setItem(KEY, JSON.stringify(tiles)); } catch { /* private window: keep for this visit */ }
}
