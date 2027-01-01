/**
 * The videos, and bots' robot heads, floating over the table. Drag a picture to move it; drag its corner
 * handle to resize it. With the keyboard: arrows move, + and - resize.
 */
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { sideOf, type Table } from '../animations/layout';
import { isBot } from '../game/rules';
import type { Player } from '../game/types';
import { SeatVideo } from './SeatVideo';
import { fit, homeTile, type Tile } from './tiles';
import { useVideo } from './VideoContext';

export function VideoLayer({ table, players, mySeat }: { table: Table; players: Player[]; mySeat: number }) {
  const video = useVideo();
  if (!video) return null;
  return players.filter((p) => (video.people[p.seat] || isBot(p)) && !p.hasLeft).map((p) => {
    const side = sideOf(p.seat, mySeat);
    return <FloatingVideo key={p.seat} table={table} player={p} side={side}
      tile={fit(table, video.tiles[side] ?? homeTile(table, side))} onChange={(t) => video.moveTile(side, t)} />;
  });
}

function FloatingVideo({ table, player, side, tile, onChange }:
  { table: Table; player: Player; side: number; tile: Tile; onChange: (t: Tile) => void }) {
  const [held, setHeld] = useState<Tile | null>(null); // while a finger or mouse is down
  const now = held ?? tile;

  /** Follows the pointer until it is released, then remembers the result. */
  const track = (e: PointerEvent<HTMLElement>, next: (dx: number, dy: number) => Tile) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    const { clientX, clientY, pointerId } = e;
    let last = tile;
    const move = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== pointerId) return;
      last = fit(table, next(m.clientX - clientX, m.clientY - clientY));
      setHeld(last);
    };
    const end = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== pointerId) return;
      for (const [name, fn] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]] as const)
        el.removeEventListener(name, fn);
      setHeld(null);
      if (last !== tile) onChange(last);
    };
    el.setPointerCapture(pointerId);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };
  const moveBy = (dx: number, dy: number) => ({ ...tile, x: tile.x + dx / table.w, y: tile.y + dy / table.h });
  // The centre stays put, so the edge under the pointer moves half as fast as the size.
  const growBy = (px: number) => ({ ...tile, size: tile.size + px });

  const onKeyDown = (e: KeyboardEvent) => {
    const next = {
      ArrowLeft: moveBy(-16, 0), ArrowRight: moveBy(16, 0), ArrowUp: moveBy(0, -16), ArrowDown: moveBy(0, 16),
      '+': growBy(16), '=': growBy(16), '-': growBy(-16),
    }[e.key];
    if (!next) return;
    e.preventDefault();
    onChange(fit(table, next));
  };
  return (
    <div className="video-tile" role="group" tabIndex={0} data-side={side} data-held={held !== null || undefined}
      aria-label={`${side === 0 ? 'Your' : `${player.nickname}’s`} picture. Arrow keys move it, plus and minus resize it.`}
      style={{ left: now.x * table.w, top: now.y * table.h, '--cut': `${now.size}px` } as React.CSSProperties}
      onPointerDown={(e) => track(e, moveBy)} onKeyDown={onKeyDown}>
      <SeatVideo player={player} />
      <span className="resize" aria-hidden="true"
        onPointerDown={(e) => track(e, (dx, dy) => growBy((dx + dy) * Math.SQRT1_2 * 2))}>
        <svg viewBox="0 0 24 24"><path d="M8 8l8 8M8 13V8h5M16 11v5h-5" /></svg>
      </span>
    </div>
  );
}
